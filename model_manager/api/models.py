"""
What the Model Manager grid asks about models.

Listing and filtering them, opening one, its versions, the values its filters
offer, bookmarking, deleting, and resolving a hash to a model. Anything that
answers "which models do I have, and what is this one".
"""
import json
import os
import shutil
import time
from dataclasses import replace
from typing import Dict, List, Optional, Tuple
from fastapi import Depends, FastAPI, Form
from fastapi.responses import JSONResponse

from ..db import GridQuery, get_models_db
from ..forge_host import setting
from ..nsfw import NAME_TO_LEVEL
from ..sync_service import SyncService, forget_orphans
from ..civitai import CivitaiClient, paid_access_info
from ..civitai.licensing import on_site_only
from .images import gallery_state, gallery_switches
from .common import card_size, failed, gate
from ..model_dirs import absence, absences, companions, file_modified, folder_of, ignored_because, loads_here
from ..download_service import template_folders
from .. import resources
from ..console import say
from .. import newer_versions
from ..version_order import newest_first


def mark_newer_versions(db, models, base_model: Optional[str] = None) -> None:
    """
    Each card's `newer_versions` (#218, #463): the versions published after
    every one the library holds of its model, from the stored list - asked of
    the page's models alone, two reads for the page - and when Civitai last
    gave that list (`versions_synced_at`). Whether each allows downloads is
    what the last sync's lookup by hash said; nothing is asked of Civitai.
    With a base model picked (#387), only its versions count, against the
    versions held on it (`newer_versions.newer_on`); `newer_for` names it
    and `newer_held_on_base` says a version is held on it, for the tooltip.
    `base_model` is the grid's, "All" already none: the raw "All" would
    filter every version away. A card is shown for a version its row puts on
    the picked base model; where Civitai's list puts every held version on
    another - a sync wrote the two at different moments - none is newer, as
    the Newer Version filter's `NEWER_ON_SQL` answers.
    """
    ids = {m.get("model_id") for m in models if m.get("model_id")}
    lists = db.civitai_versions_for(ids) if ids else {}
    held = db.held_version_ids(ids) if ids else {}
    picked = [base_model] if base_model else []
    newer = {model_id: (newer_versions.newer_on(listed, held.get(model_id, {}), picked)
                        if not picked or newer_versions.held_on_base(listed, held.get(model_id, {}), picked)
                        else [])
             for model_id, (listed, _) in lists.items()}
    words = db.version_usage_controls(v["id"] for found in newer.values() for v in found)
    for model in models:
        model_id = model.get("model_id")
        model["newer_versions"] = newer_versions.describe(newer.get(model_id) or [], words)
        model["versions_synced_at"] = lists.get(model_id, (None, None))[1]
        model["newer_for"] = base_model or None
        model["newer_held_on_base"] = (newer_versions.held_on_base(lists[model_id][0], held.get(model_id, {}), picked)
                                       if picked and model_id in lists else None)


def grid_filters(
    search: str = "",
    type: str = "",
    base_model: str = "",
    nsfw_max: str = "",
    nsfw_levels: str = "",  # Comma-separated list of levels (PG, PG-13, R, X, XXX, Unknown)
    nsfw_mode: str = "max",  # "max" = up to selected level, "contains" = has any selected level
    has_civitai: str = "",
    is_bookmarked: Optional[bool] = None,  # None = all, True = bookmarked only
    min_versions: str = "",  # Minimum number of local versions
    # The file's size, in GB (1024^3 bytes); either may be left empty
    min_size_gb: str = "",
    max_size_gb: str = "",
    preview_least_nsfw: Optional[bool] = None,  # None = use setting, True/False = override
    commercial_use: str = "",  # Filter by commercial use: None, Image, Rent, RentCivit, Sell, SellMerge
    # "" = any, "true"/"false" = that value, "unknown" = no Civitai licence
    allow_derivatives: str = "",
    allow_different_license: str = "",
    # "", "Trained", "Merge", or "unknown" - only checkpoints have one
    checkpoint_type: str = "",
    # Only models with no image in the library above PG-13
    sfw_only: bool = False,
    # "available": only models Civitai lists a newer version of (#218)
    newer_version: str = "",
    # The grid's tabs: True the pinned cards, False the rest, None all.
    # The response says how many each tab holds under these filters.
    pinned: Optional[bool] = None,
    sort_by: str = "downloaded_at",
    sort_order: str = "desc",
) -> GridQuery:
    """
    The grid's filters and sort, read from the address into a GridQuery -
    a dependency of every route that takes them: the grid, and the sync and
    its estimate over "these results" (#355), so they cannot be read one
    way in one and another way in another. The page is the route's own.
    """
    # Valid sort columns in DB
    valid_sort_columns = {
        "name", "display_name", "file_name", "file_size", "file_modified",
        "model_type", "base_model", "nsfw_level", "rating",
        "download_count", "published_at",
        # offered by the sort dropdown; without these they silently
        # fell through to sorting by name
        "downloaded_at", "scanned_at", "updated_at",
        "image_count",
    }

    # Map short aliases to DB columns
    sort_aliases = {
        "name": "display_name",
        "size": "file_size",
        "date": "file_modified",
        "downloads": "download_count",
        "type": "model_type",
    }

    # Use alias if exists, otherwise use directly if valid, else default
    if sort_by in sort_aliases:
        db_sort_by = sort_aliases[sort_by]
    elif sort_by in valid_sort_columns:
        db_sort_by = sort_by
    else:
        db_sort_by = "name"

    # Convert NSFW level names to integers
    nsfw_level_ints = None
    if nsfw_levels:
        level_names = [l.strip() for l in nsfw_levels.split(",") if l.strip()]
        nsfw_level_ints = []
        for name in level_names:
            if name in NAME_TO_LEVEL:
                nsfw_level_ints.append(NAME_TO_LEVEL[name])
        # Remove duplicates and ensure we have at least some levels
        if nsfw_level_ints:
            nsfw_level_ints = list(set(nsfw_level_ints))

    # Parse min_versions
    min_versions_int = None
    if min_versions:
        try:
            min_versions_int = int(min_versions)
        except ValueError:
            pass

    def size_bound(value: str) -> Optional[float]:
        try:
            number = float(value)
        except (TypeError, ValueError):
            return None
        return number if number > 0 else None

    # Get preview setting - use parameter if provided, otherwise use setting
    if preview_least_nsfw is None:
        preview_least_nsfw = setting('model_manager_preview_least_nsfw')
    preview_least_nsfw = bool(preview_least_nsfw)

    return GridQuery(
        search=search if search else None,
        # Comma-joined: any of them (#341).
        model_types=tuple(t.strip() for t in (type or "").split(",")
                          if t.strip() not in ("", "All")) or None,
        base_model=base_model if base_model and base_model != "All" else None,
        nsfw_levels=nsfw_level_ints,
        nsfw_mode=nsfw_mode if nsfw_mode in ("max", "contains") else "max",
        has_civitai=True if has_civitai == "Yes" else (False if has_civitai == "No" else None),
        is_bookmarked=is_bookmarked,
        min_versions=min_versions_int,
        min_size_gb=size_bound(min_size_gb),
        max_size_gb=size_bound(max_size_gb),
        commercial_use=commercial_use if commercial_use else None,
        allow_derivatives=allow_derivatives or None,
        allow_different_license=allow_different_license or None,
        checkpoint_type=checkpoint_type or None,
        sort_by=db_sort_by,
        sort_order=sort_order,
        preview_least_nsfw=preview_least_nsfw,
        sfw_only=sfw_only,
        newer_only=newer_version == "available",
        pinned=pinned,
    )


def filter_files(db, grid: GridQuery) -> Tuple[List[str], int]:
    """
    Every file the grid's filters select, whatever its tab or page, and how
    many cards they match: what "these results" means to the sync dialog -
    its count, its cost and its sync (#355).
    """
    models, total_count = db.query_models_grouped(replace(grid, limit=1000000, offset=0, pinned=None))
    # Grouped rows carry one version each; a sync works on models,
    # so every local version of a matched model belongs in scope.
    model_ids = {m["model_id"] for m in models if m.get("model_id")}
    paths = {m["file_path"] for m in models if m.get("file_path")}
    for version in db.get_linked_versions():
        if version["model_id"] in model_ids:
            paths.add(version["file_path"])
    return sorted(paths), total_count



def _why(error: OSError) -> str:
    """Why a removal was refused, without the path the message would add: the page names the file."""
    if getattr(error, "winerror", None):
        return f"[WinError {error.winerror}] {error.strerror}"
    return error.strerror or str(error)


def _absent_words(why: str) -> str:
    """Why a file not there was left alone, as the page says it (#418): it was "File not found" either way."""
    if why == "unseen":
        return "its drive or folder is not there now"
    return "it is no longer on disk, and the next sync from the dialog forgets it"


def _clear_beside(path: str, made: List[str], deleted_files: List[str], not_removed: List[dict],
                  kept: Dict[str, List[str]]) -> None:
    """
    What lies beside a deleted model file under its name - its own side
    files, the ones a move takes with it (model_dirs.companions) - and the
    folders its download made, deepest first, each only once empty: one
    still holding anything keeps every folder above it. A refusal is kept in
    `not_removed`; a side file another model file shares, or an embedding,
    is left, by why, in `kept` (#388).
    """
    sides = companions(path)
    for side, why in sides.kept:
        kept.setdefault(why, []).append(os.path.basename(side))
    for side in sides.own:
        try:
            if os.path.isdir(side):
                shutil.rmtree(side)      # CiviMeta's `<name>.safetensors.civitai` folder (#470)
            else:
                os.remove(side)
            deleted_files.append(side)
            say(f"Deleted: {side}")
        except OSError as e:
            say(f"Failed to delete {side}: {e}")
            not_removed.append({"file": os.path.basename(side), "reason": _why(e)})

    for folder in made:
        try:
            remaining = os.listdir(folder)
        except OSError as e:
            say(f"Failed to read folder {folder}: {e}")
            not_removed.append({"file": f"{os.path.basename(folder)}/", "reason": _why(e)})
            break
        if remaining:
            say(f"Folder not empty, keeping: {folder} ({len(remaining)} files remaining)")
            break
        try:
            os.rmdir(folder)
        except OSError as e:
            say(f"Failed to delete folder {folder}: {e}")
            not_removed.append({"file": f"{os.path.basename(folder)}/", "reason": _why(e)})
            break
        deleted_files.append(f"[folder] {folder}/")
        say(f"Deleted empty folder: {folder}")

def register(app: FastAPI):
    """Attach this module's endpoints to the app.

    The ones that wait on Civitai, or on a sync, are plain `def`, not `async
    def`. This app is the WebUI's own, and it serves every request from one
    event loop: an async handler runs on that loop, and one that blocks in
    `requests` holds it, so every other request in the WebUI - Gradio's
    included - waits until Civitai answers. FastAPI runs a plain `def` handler
    on a worker thread instead. tests/py/loop_test.py holds this in place.
    """
    @app.get("/model-manager/models")
    @gate("model_manager")
    def get_models(
        grid: GridQuery = Depends(grid_filters),
        page: int = 1,
        page_size: int = 0,  # 0 = use setting
    ):
        """
        Get models with optional filters and pagination using database.
        Returns models grouped by Civitai model ID (latest version per group).
        """
        try:
            request_start = time.perf_counter()

            # Use setting for page size if not specified
            if page_size <= 0:
                page_size = int(setting('model_manager_page_size'))

            # Parse card size setting (format: WIDTHxHEIGHT)
            card_width, card_height = card_size('model_manager_card_size')

            # Calculate offset
            offset = (page - 1) * page_size

            # Query database with grouped query
            db = get_models_db()
            query_start = time.perf_counter()
            tab_counts = {}
            grid = replace(grid, limit=page_size, offset=offset)
            models, total_count = db.query_models_grouped(grid, counts=tab_counts)
            query_ms = (time.perf_counter() - query_start) * 1000
            # A file in a folder this WebUI does not load says why (#195).
            for model in models:
                model["ignored_because"] = ignored_because(model.get("file_path") or "")
            mark_newer_versions(db, models, grid.base_model)

            # Get the setting value for JS to initialize checkbox
            preview_least_nsfw_setting = setting('model_manager_preview_least_nsfw')

            response = JSONResponse({
                "success": True,
                "models": models,
                "total": total_count,
                "page": page,
                "page_size": page_size,
                "card_width": card_width,
                "card_height": card_height,
                "has_more": offset + len(models) < total_count,
                "tab_counts": tab_counts,
                "preview_least_nsfw_setting": preview_least_nsfw_setting,
            })
            total_ms = (time.perf_counter() - request_start) * 1000
            say(
                f"/models page={page} size={page_size} returned={len(models)} total={total_count} "
                f"query_ms={query_ms:.1f} total_ms={total_ms:.1f}"
            )
            return response

        except Exception as e:
            return failed(e, "API error")

    @app.get("/model-manager/filter-defaults")
    @gate("model_manager")
    async def get_filter_defaults():
        """Get default filter values needed before first model load."""
        try:
            card_width, card_height = card_size('model_manager_card_size')
            page_size = int(setting('model_manager_page_size'))

            return JSONResponse({
                "success": True,
                "preview_least_nsfw": setting('model_manager_preview_least_nsfw'),
                "page_size": page_size,
                "card_width": card_width,
                "card_height": card_height,
            })
        except Exception as e:
            return failed(e, "Filter defaults error")

    @app.get("/model-manager/models/details")
    @gate("model_manager")
    def get_model_details(path: str, nsfw_images: Optional[str] = None,
                                hide_promptless_images: Optional[bool] = None):
        """
        Get detailed info for a specific model by file path, with its
        gallery's totals; the gallery's pages are asked for on their own.
        """
        try:
            import os

            db = get_models_db()
            db_version = db.get_version(path)
            # A file not there is answered from the library while it keeps
            # the row (#418): its drive away, or deleted and not yet
            # forgotten - said which, for the panel. Each of the model's
            # files is asked once; its other files' answer marks the Files
            # list and the Delete buttons.
            if not db_version and not os.path.exists(path):
                return JSONResponse(
                    {"success": False, "error": "Model file not found"},
                    status_code=404
                )
            others = []
            if db_version and db_version.get("model_id"):
                others = [v["file_path"] for v in db.get_versions_for_model(db_version["model_id"])
                          if v.get("file_path") and v["file_path"] != db_version.get("file_path")]
            absent = absences([path] + others)
            # One look decides: a drive back between two looks once made a
            # file there read as deleted.
            on_disk = path not in absent

            if on_disk:
                stat = os.stat(path)
                result = {
                    "file_path": path,
                    "file_name": os.path.basename(path),
                    "file_size": stat.st_size,
                    "file_modified": file_modified(path),
                }
            else:
                # As the sync last saw it.
                result = {
                    "file_path": path,
                    "file_name": os.path.basename(path),
                    "file_size": db_version.get("file_size"),
                    "file_modified": db_version.get("file_modified"),
                    "absent": absent.pop(path),
                    # The other WebUI's file, sharing the database: the
                    # panel does not tell to connect a drive for it.
                    "loads_here": loads_here(path),
                }
            if absent:
                result["files_absent"] = absent

            # The database alone: a sidecar is no source for a file Civitai
            # has not identified - a sync reads one only for a model Civitai
            # does not have (SyncService._identify_by_sidecar).
            version_id = None

            if db_version and db_version.get("id"):
                version_id = db_version["id"]
                result["civitai_version"] = {
                    "id": version_id,
                    "name": db_version.get("version_name"),
                    "base_model": db_version.get("base_model"),
                    "trained_words": db_version.get("trained_words", []),
                    "published_at": db_version.get("published_at"),
                }

                # Get model info from database if available
                model_id = db_version.get("model_id")
                if model_id:
                    db_model = db.get_civitai_model(model_id)
                    if db_model:
                        result["civitai_model"] = {
                            "id": db_model["id"],
                            "name": db_model.get("name"),
                            "description": db_model.get("description"),
                            "type": db_model.get("type"),
                            "nsfw": db_model.get("nsfw_level"),
                            "tags": db_model.get("tags", []),
                            "creator": db_model.get("creator_username"),
                            "rating": db_model.get("stats_rating", 0),
                            "thumbs_up": db_model.get("stats_thumbs_up", 0),
                            "thumbs_down": db_model.get("stats_thumbs_down", 0),
                            "download_count": db_model.get("stats_download_count", 0),
                        }

            # The gallery's totals, for its banner. Its pages come from
            # /model-manager/images/gallery-page, after: page 1 may have to
            # be fetched from Civitai, and the details must not wait on it.
            if version_id:
                nsfw, hide_promptless_images = gallery_switches(nsfw_images, hide_promptless_images)
                result["images_state"] = gallery_state(
                    get_models_db(), version_id, nsfw, hide_promptless_images)

            # For the label of the gallery's other tab: your generations.
            result["generations_count"] = db.count_generations(db.generation_gallery_files(path))

            return JSONResponse({"success": True, "model": result})

        except Exception as e:
            return failed(e, "API error")

    @app.get("/model-manager/models/versions")
    @gate("model_manager")
    def get_model_versions(model_id: int):
        """
        The versions of a Civitai model: the local ones, and every one Civitai
        lists, as last recorded. Civitai is not asked.

        A plain def: it may ask Civitai for the list, once, when nothing has
        recorded it yet - a library synced before the list was kept. Never
        the model's sidecars: Civitai has the model.

        Args:
            model_id: Civitai model ID.

        Returns:
            versions: the local files, newest version first, each with its
                version's data and `send_uses`: whether Send uses that file.
            civitai_versions: Civitai's, newest published first (#463: the
                pills' order), each with `local` and `paid_access`; empty
                when none are known.
            versions_synced_at: when Civitai itself last listed them; null
                when it was not asked - or not answering - and the list came
                from elsewhere, or there is none.
        """
        try:
            db = get_models_db()
            versions = db.get_versions_for_model(model_id)
            listed, synced_at = db.get_civitai_versions(model_id)
            if listed is None and versions:
                try:
                    with resources.lazy_client(CivitaiClient.from_settings) as civitai:
                        payload = civitai().get_model(model_id)
                    if payload:
                        db.store_civitai_versions(model_id, payload.get("modelVersions") or [],
                                                  from_civitai=True)
                except Exception as e:
                    # The local versions alone, until it answers.
                    say(f"Could not ask Civitai for model {model_id}'s versions: {e}")
                listed, synced_at = db.get_civitai_versions(model_id)

            # Which of a version's files Send uses, shown in its Files list,
            # and why one in a folder this WebUI does not load is ignored (#195).
            from ..send_plan import send_files
            sent = send_files(versions)
            for version in versions:
                version["send_uses"] = version["file_path"] in sent
                version["ignored_because"] = ignored_because(version["file_path"])

            local_ids = {v["id"] for v in versions if v.get("id")}
            # Whether each allows downloads, as the last sync's lookup by hash
            # said (#229): nothing is asked here. Unknown is None, never False.
            words = db.version_usage_controls(v["id"] for v in listed or [])
            civitai_versions = [
                {**v, "local": v["id"] in local_ids, "paid_access": paid_access_info(v),
                 "on_site_only": on_site_only(words.get(v["id"]))}
                for v in newest_first(listed)
            ]

            return JSONResponse({
                "success": True,
                "model_id": model_id,
                "versions": versions,
                "count": len(versions),
                "civitai_versions": civitai_versions,
                "versions_synced_at": synced_at,
            })

        except Exception as e:
            return failed(e, "Get versions error")

    @app.get("/model-manager/filters")
    @gate("model_manager")
    def get_filter_options():
        """Get distinct values for filter dropdowns."""
        try:
            db = get_models_db()

            return JSONResponse({
                "success": True,
                "model_types": db.get_distinct_values("model_type"),
                "base_models": db.get_distinct_values("base_model"),
                "nsfw_levels": db.get_distinct_values("nsfw_level"),
                "creators": db.get_distinct_values("creator"),
            })

        except Exception as e:
            return failed(e, "Filters error")

    @app.post("/model-manager/models/force-sync")
    @gate("model_manager")
    def force_sync_model(model_id: int = Form(...), keep_image_count: str = Form(default="false")):
        """A model's own Sync: refused while a move of a folder's models runs, and holding the move's
        marker for its run, as every sync does (#470)."""
        from ..folder_move import Busy, database_path, sync_refusal, syncing
        why = sync_refusal()
        if why:
            return JSONResponse({"success": False, "error": why}, status_code=409)
        try:
            with syncing(database_path()):
                return _force_sync_model(model_id, keep_image_count)
        except Busy as error:
            return JSONResponse({"success": False, "error": f"{error}: syncs wait for it to end."}, status_code=409)

    def _force_sync_model(model_id: int, keep_image_count: str = "false"):
        """
        Force sync a model and all its local versions.

        Fetches fresh data from Civitai for the model and all versions
        that exist locally.

        Args:
            model_id: Civitai model ID.
            keep_image_count: "true" to refetch as many images as each
                version's gallery has stored, rather than its first page
                - the question the Sync button asks first (#103).

        Returns:
            Success status and count of synced versions.
        """
        try:
            db = get_models_db()

            # Find all local versions of this model
            versions = db.get_versions_for_model(model_id)

            if not versions:
                return JSONResponse({
                    "success": False,
                    "error": "No local versions found for this model"
                }, status_code=404)

            # Create sync service and sync each file, each version's
            # gallery once
            sync_service = SyncService()
            sync_service.keep_image_count = str(keep_image_count).lower() in ("true", "1", "yes")
            sync_service.galleries_fetched = set()
            synced_count = 0
            errors = []

            # Each file not there, asked at once: one look at the library's folders.
            absent = absences([v.get("file_path") for v in versions])
            for version in versions:
                file_path = version.get("file_path")
                if not file_path:
                    continue

                import os
                if file_path in absent:
                    errors.append(f"{file_path}: {_absent_words(absent[file_path])}")
                    continue

                # Forced, but with the hashes read from the file before if
                # it has not changed: a force sync is what reads it again.
                result = sync_service.sync_model(file_path, force=True, look_up=False)
                if result.success:
                    synced_count += 1
                elif result.error:
                    errors.append(f"{os.path.basename(file_path)}: {result.error}")
            # Once, after every file: one identified again leaves what it was (#200).
            forget_orphans(db)
            # And its versions asked about by hash once, not per file (#229).
            sync_service.look_up_listed_versions()

            return JSONResponse({
                "success": True,
                "synced_count": synced_count,
                "total_versions": len(versions),
                "errors": errors if errors else None
            })

        except Exception as e:
            return failed(e, "Force sync error")

    @app.post("/model-manager/models/delete")
    @gate("model_manager")
    def delete_model(path: str = Form(...)):
        """
        Delete a model and all related files.

        Deletes:
        - The model file itself
        - Associated metadata files (.civitai.info, .preview.png, etc.)
        - The folder its download made, once empty

        Args:
            path: Full path to the model file.

        Returns:
            Success status and the files deleted, with what stayed and why
            (`not_removed`, `notes`); a 409, nothing removed, when the model
            file itself could not be - or while a move of a folder's models
            runs (#470): the file could be moving.
        """
        from ..folder_move import MOVING_HERE
        from ..jobs import jobs
        if jobs.running("move"):
            return JSONResponse({"success": False, "error": f"{MOVING_HERE}: Delete waits for it to end."},
                                status_code=409)
        try:
            # Only ever a file the library itself recorded. This used to delete
            # whatever path it was sent - plus its .png/.jpg/.civitai.info
            # siblings - and the request is a plain form POST, so another page
            # or a script in this one could name any file the WebUI can write.
            # The UI only sends paths it read from the database, so it cannot
            # tell the difference. Checked before touching the disk, so this is
            # not a way to ask whether an arbitrary file exists either.
            db = get_models_db()
            row = db.get_version(path)
            if not row:
                return JSONResponse(
                    {"success": False, "error": "Not a model in the library"},
                    status_code=403
                )

            why = absence(path)
            if why:
                return JSONResponse(
                    {"success": False, "error": f"Nothing was removed: {_absent_words(why)}"},
                    status_code=404
                )

            deleted_files = []
            # What stayed, each with why, for the page to say (#388).
            not_removed = []
            notes = []
            kept = {}
            # The folders its download made (#196), read before the row goes:
            # deleting it can take the model's row with it.
            model = db.get_civitai_model(row["model_id"]) if row.get("model_id") else None
            made = template_folders(path, folder_of(path)[1], model, row,
                                    setting('model_manager_civitai_folder_template'))

            # The model file first, alone (#388). Refused - Windows will not
            # delete a file another program holds or a read-only one - and
            # nothing else is touched: its side files, its folder and its
            # rows stay with it, where they went before whatever happened.
            try:
                os.remove(path)
            except OSError as e:
                say(f"Failed to delete {path}: {e}")
                return JSONResponse(
                    {"success": False,
                     "error": f"Could not delete {os.path.basename(path)}: {_why(e)}. Nothing was removed."},
                    status_code=409
                )
            deleted_files.append(path)
            say(f"Deleted: {path}")

            # From here the file is gone, and the answer is a success: what
            # cannot follow it is said, never a failure for a file deleted.
            # Its rows next, at once, even if a side file or a folder below
            # cannot go; its version, model and gallery too, if no other
            # file names them (#200).
            try:
                db.delete_version(path)
            except Exception as e:
                say(f"Failed to forget {path}: {e}")
                notes.append(f"The library's record of {os.path.basename(path)} could not be removed ({e}); "
                             "the next sync forgets it")
            else:
                try:
                    forget_orphans(db)
                except Exception as e:
                    say(f"Failed to forget what only {path} named: {e}")
                    notes.append(f"The details of {os.path.basename(path)}'s model could not be cleared "
                                 f"from the library ({e}); the next sync clears them")
            try:
                _clear_beside(path, made, deleted_files, not_removed, kept)
            except Exception as e:
                say(f"Failed to clear what lay beside {path}: {e}")
                notes.append(f"What lay beside {os.path.basename(path)} could not all be checked ({e})")

            answer = {
                "success": True,
                "deleted": deleted_files,
                "message": f"Deleted {len(deleted_files)} files"
            }
            if not_removed:
                answer["not_removed"] = not_removed
            if notes:
                answer["notes"] = notes
            # Left where they are, and not refused: the page says nothing of
            # a side file another model file uses, and names an embedding.
            if kept.get("shared"):
                answer["shared"] = kept["shared"]
            if kept.get("embedding"):
                answer["embeddings"] = kept["embedding"]
            return JSONResponse(answer)

        except Exception as e:
            return failed(e, "Delete error")

    @app.post("/model-manager/pin")
    @gate("model_manager")
    def set_pin(
        pinned: bool = Form(...),
        model_id: Optional[int] = Form(None),
        file_path: Optional[str] = Form(None),
    ):
        """
        Pin a card to the front of the grid, or unpin it: a Civitai model by
        its id, a file Civitai does not know by its path. A pinned card comes
        first whenever it matches the filters; what is shown does not change.
        """
        try:
            if not get_models_db().set_pin(model_id, file_path, pinned):
                return JSONResponse({"success": False, "error": "Nothing to pin: no model id or file path"},
                                    status_code=400)
            return JSONResponse({"success": True, "is_pinned": pinned})
        except Exception as e:
            say(f"Pin error: {e}")
            return JSONResponse({"success": False, "error": str(e)}, status_code=500)

    @app.post("/model-manager/bookmark")
    @gate("model_manager")
    def toggle_bookmark(
        model_id: int = Form(...),
        bookmarked: bool = Form(...)
    ):
        """
        Set bookmark status for a model.

        Args:
            model_id: Civitai model ID.
            bookmarked: True to bookmark, False to remove bookmark.

        Returns:
            Success status.
        """
        try:
            db = get_models_db()
            success = db.set_bookmark(model_id, bookmarked)

            if not success:
                return JSONResponse(
                    {"success": False, "error": "Model not found"},
                    status_code=404
                )

            return JSONResponse({
                "success": True,
                "model_id": model_id,
                "is_bookmarked": bookmarked
            })

        except Exception as e:
            return failed(e, "Bookmark error")

    @app.post("/model-manager/resolve-hashes")
    @gate("send")
    def resolve_hashes(hashes: str = Form(default=""),
                       local_only: bool = Form(default=False)):
        """
        Resolve several resource hashes at once, for the resources panel.

        An image names its resources twice - Civitai's list, which carries
        modelVersionId, and the legacy infotext list, which carries an AutoV2
        hash. The two share no key, so merging them exactly means turning the
        hashes into version ids.

        Answered from three places in order, cheapest first: this library's own
        rows, where a version id and an AutoV2 hash already sit together; what
        a previous lookup recorded; and finally Civitai, one request per hash,
        because it has no batch endpoint for them. Everything Civitai says is
        written down, including that it has never heard of a hash, so the same
        dead hash is not asked about again.

        Args:
            hashes: Comma-separated AutoV2 hashes.
            local_only: Answer from the library and past lookups only, never
                Civitai - for labelling a whole gallery's buttons at once,
                where asking Civitai about every hash would be one request
                per hash for a label.

        Returns:
            resolved: hash -> {version_id, model_id, name, version_name,
                model_type, view_url, download_url}. A hash Civitai does not
                know is present with a null version_id, so the caller can tell
                "unknown" from "not asked".
            deferred: hashes not asked about this time, past
                resources.MAX_HASH_LOOKUPS.
                Send them again for the rest.
        """
        try:
            wanted = []
            for value in (hashes or "").split(","):
                value = value.strip().lower()
                if value and value not in wanted:
                    wanted.append(value)

            if not wanted:
                return JSONResponse({"success": True, "resolved": {}, "deferred": []})

            # Civitai is asked about at most resources.MAX_HASH_LOOKUPS of them
            # per request; anything past that comes back as `deferred`, to be
            # asked again. Answers from the library or the cache are free and
            # never deferred, so a big image whose hashes are mostly known
            # still resolves in one go.
            with resources.lazy_client(CivitaiClient.from_settings) as civitai:
                known, deferred = resources.resolve_hashes(
                    get_models_db(), wanted, civitai,
                    limit=0 if local_only else resources.MAX_HASH_LOOKUPS)

            resolved = {}
            for value, row in known.items():
                version_id = row.get("version_id")
                resolved[value] = {
                    "version_id": version_id,
                    "model_id": row.get("model_id"),
                    "name": row.get("name"),
                    "version_name": row.get("version_name"),
                    "model_type": row.get("model_type"),
                    "view_url": f"https://civitai.com/model-versions/{version_id}" if version_id else None,
                    "download_url": f"https://civitai.com/api/download/models/{version_id}" if version_id else None,
                }

            return JSONResponse({"success": True, "resolved": resolved,
                                 "deferred": deferred})

        except Exception as e:
            return failed(e, "Resolve hashes error")

    @app.post("/model-manager/missing-resources")
    @gate("send")
    def missing_resources(versions: str = Form(default="[]"), hashes: str = Form(default="")):
        """
        What the resources an image names, and the library lacks, will be
        called once downloaded - for the chips under the prompts, which are
        drawn with that name from the start, so a download does not rename
        (and resize) one. Asked after a Send, never waited on by it: Civitai
        can take any time.

        A version's name is its file's, as a download names it: the file
        download_service.pick_file_index() would take, from Civitai's model
        payload - one request per hundred models (/models?ids), where nearly
        every resource of Civitai's list carries its model id. A resource the
        infotext names by hash alone is turned into a version first: from the
        library, from an earlier lookup, else one request to Civitai each.

        Args:
            versions: JSON list of {version_id, model_id, hash}; model_id may be
                null; hash, where given, the image's own file's (#379).
            hashes: comma-separated AutoV2 hashes of resources known by no version.

        Returns:
            versions: version id -> {file_stem, file_type, model_id, name,
                version_name, base_model, size_kb}; {gone: true} when Civitai no longer has the
                model, {version_gone: true, ...} when it has the model but not
                that version - a download then takes the newest, its size its
                `newest.size_kb`. Each with `family` where one is known, the UI
                preset. `size_kb` is of the file the item's hash names, else of
                the file a download takes; it and `newest.size_kb` are absent
                where Civitai gave no size. Absent when Civitai could not be asked.
            hashes: hash -> version id, or null when Civitai does not know it.
                Absent when it could not be asked, or was not this time: at
                most resources.MAX_HASH_LOOKUPS are asked of Civitai per
                request, and the page asks /resolve-hashes about the rest.
        """
        try:
            wanted = [item for item in json.loads(versions or "[]") if isinstance(item, dict)]
            hash_list = []
            for value in (hashes or "").split(","):
                value = value.strip().lower()
                if value and value not in hash_list:
                    hash_list.append(value)
            with resources.lazy_client(CivitaiClient.from_settings) as civitai:
                answer = resources.missing_files(get_models_db(), wanted, hash_list, civitai)
            return JSONResponse({"success": True, **answer})
        except Exception as e:
            say(f"Missing resources error: {e}")
            return JSONResponse({"success": False, "error": str(e)}, status_code=500)

    @app.get("/model-manager/image-resources")
    @gate("send")
    def image_resources(version_ids: str = "", hashes: str = "", names: str = "", model_ids: Optional[str] = None):
        """
        Which local file each of an image's resources is, for the resource
        chips a send puts under the prompts.

        From this library alone - never Civitai: a send should not wait on
        it, and a resource with no file here is one the chips can only show
        as missing anyway.

        Args:
            version_ids: Comma-separated Civitai version ids (civitaiResources).
            hashes: Comma-separated hashes (the infotext's resources).
            names: A JSON list of {name, hash}: the resources the infotext
                names, for any that neither an id nor a hash finds - a file
                Civitai does not know - and the LoRAs its prompts name in
                a <lora:...> tag alone, with no hash (#179). `hash`, if the
                image gives one, has to be the file's.
            model_ids: Comma-separated Civitai model ids of the resources:
                the Resources dialog's, which asks what to open in the
                Model Manager (#268). Not sent: `listed` is not answered.

        Returns:
            versions: version id -> file; hashes: hash (lower case) -> file;
            names: name (lower case) -> file, found by its file name;
            embeddings: every embedding this WebUI loads, for the page to
            find a prompt naming one no resource lists (#179);
            listed: {versions, models}, the ids among those asked that the
            library has a file of, one this WebUI does not load included.
            A file is {version_id, file_stem, file_type, architecture}:
            file_stem is the name Forge knows it by in a prompt, file_type
            what the file itself is (file_identity.py), or null before a sync
            has read it, architecture the model it is for ("sd", "xl").
        """
        def split(values):
            return [v.strip() for v in (values or "").split(",") if v.strip()]

        try:
            def ids(values):
                return [int(v) for v in split(values) if v.isdigit()]
            answer = resources.image_files(get_models_db(), ids(version_ids), split(hashes),
                                           json.loads(names) if names else [],
                                           None if model_ids is None else ids(model_ids))
            return JSONResponse({"success": True, **answer})
        except Exception as e:
            say(f"Image resources error: {e}")
            return JSONResponse({"success": False, "error": str(e)}, status_code=500)
