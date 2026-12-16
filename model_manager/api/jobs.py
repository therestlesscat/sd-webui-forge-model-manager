"""
Work that takes long enough to need watching.

Syncing with Civitai - a force sync, which hashes, or one that refreshes by id,
each after a walk of the library - starts on a background thread and reports
progress until it finishes or is cancelled. Which job runs, and how far along
it is, is model_manager.jobs': both are the "sync", one at a time.
"""
from typing import Any, Optional
from fastapi import Depends, FastAPI, Form
from fastapi.responses import JSONResponse

from ..db import GridQuery, get_models_db
from ..jobs import jobs
from ..model_dirs import misplaced_files
from ..sync_estimates import (estimate_metadata_sync, gallery_refresh_options, sync_window_counts,
                              window_cutoff)
from ..sync_service import SyncService
from .common import failed, gate
from .models import filter_files, grid_filters
from .. import console
from ..console import say

#: What progress and cancel answer before a job of the kind has run.
NOT_STARTED = {"sync": "No sync in progress", "images": "No image sync in progress", "move": "No move in progress"}


# The jobs a move keeps out, and that keep a move out, in this WebUI and the other (#470).
SYNCS = ("sync", "images")


def _start(kind: str, make, run, started: str) -> JSONResponse:
    if kind in SYNCS:
        from ..folder_move import sync_refusal
        why = sync_refusal()
        if why:
            return JSONResponse({"success": False, "error": why}, status_code=409)
        run = _while_syncing(run)
    if not jobs.start(kind, make, run):
        return JSONResponse({"success": False, "error": f"{kind.capitalize()} already in progress"},
                            status_code=409)
    return JSONResponse({"success": True, "message": started})


def _while_syncing(run):
    """A sync's run, holding the marker's read for its length: a move, here or in the other WebUI, waits."""
    def holding(service):
        from ..folder_move import Busy, database_path, syncing
        try:
            with syncing(database_path()):
                return run(service)
        except Busy as error:
            service.progress.fail(f"{error}: syncs wait for it to end.")
    return holding


def _run_move(move):
    """A move's run, holding the marker; then the downloads it held back are started."""
    from ..folder_move import Busy, busy_now, database_path, moving
    try:
        with moving(database_path()):
            # Asked again now the queue is held: a download or a task that started between the route's
            # check and this moment would be writing into a folder being moved.
            why = busy_now(move.source, move.target)
            if why:
                move.progress.fail(why)
                return
            move.run()
    except Busy as error:
        move.progress.fail(str(error))
    finally:
        from ..download_service import get_download_service
        get_download_service()._pump()


def _progress_body(kind: str) -> dict:
    progress = jobs.progress(kind)
    if progress is None:
        return {"success": True, "progress": None, "message": NOT_STARTED[kind]}
    return {"success": True, "progress": progress.to_dict()}


def _progress(kind: str) -> JSONResponse:
    return JSONResponse(_progress_body(kind))


def _cancel(kind: str) -> JSONResponse:
    if not jobs.cancel(kind):
        return JSONResponse({"success": False, "error": NOT_STARTED[kind]})
    return JSONResponse({"success": True, "message": "Cancel requested"})


def _yes(value: Any) -> bool:
    """A form's "true" - it sends strings."""
    return str(value).lower() in ("true", "1", "yes")


def _old_page() -> JSONResponse:
    """
    The answer to a request naming files by path. The page names what was
    picked instead - the grid's filters, a model's id (#355) - and a page
    loaded before that sends paths: ignored, its scoped sync would run over
    every file.
    """
    return JSONResponse({"success": False, "error": "This page is older than the extension: reload it."},
                        status_code=400)


def _scoped(scope: str) -> bool:
    """A sync or an estimate over "these results": the grid's filters' files."""
    return scope == "results"


def move_refusal(kind: str, source: str, target: str):
    """
    Why a move of a type's files from one root to another cannot start, in
    words, and None; or None and the two roots as the start file spells
    them, which the move and the library's rows then use (#470).
    """
    import os
    from ..model_dirs import KIND_LABELS, _same, download_roots
    if kind not in KIND_LABELS:
        return f"There is no type of model called {kind}.", None
    roots = [p for p, _ in download_roots(kind)]
    label = KIND_LABELS[kind]
    matched = []
    for folder in (source, target):
        root = next((r for r in roots if _same(folder, r)), None)
        if root is None:
            return f"{folder} is not a folder this WebUI loads {label} from.", None
        matched.append(root)
    if _same(source, target):
        return "The folder to move to is the folder to move from.", None
    for folder in matched:
        if not os.path.isdir(folder):
            return f"{folder} is not there: its drive may not be connected.", None
    return None, tuple(matched)


def register(app: FastAPI):
    """Attach this module's endpoints to the app."""
    @app.post("/model-manager/folders/move")
    @gate("downloads")
    def start_move(kind: str = Form(default=""), source: str = Form(default=""), target: str = Form(default="")):
        """Move every model file under one root of a type to another of its roots (#470)."""
        from ..folder_move import FolderMove
        from ..folder_move import move_busy
        why, roots = move_refusal(kind, source, target)
        if why:
            return JSONResponse({"success": False, "error": why}, status_code=400)
        source, target = roots
        busy = move_busy(source, target)
        if busy:
            return JSONResponse({"success": False, "error": busy}, status_code=409)
        return _start("move", lambda: FolderMove(get_models_db(), source, target), _run_move,
                      f"Moving the files of {source} to {target}")

    @app.get("/model-manager/folders/move/progress")
    @gate("downloads")
    def move_progress():
        """How far the move has got: what was found, both bars, and what became of each file."""
        return _progress("move")

    @app.post("/model-manager/folders/move/cancel")
    @gate("downloads")
    def cancel_move():
        """Stop the move: the file being copied stays where it was."""
        return _cancel("move")

    @app.post("/model-manager/sync")
    @gate("model_manager")
    async def start_sync(
        force: str = Form(default="false"),  # Form data comes as string
        targets: str = Form(default="all"),
        paths: str = Form(default=""),  # Refused: see _old_page
        keep_image_count: str = Form(default="false"),
        reread_headers: str = Form(default="false"),
        move_misplaced: str = Form(default="false"),
        forget_unseen: str = Form(default="false"),
    ):
        """
        Start syncing models with Civitai, identifying each file by its hash.

        Args:
            force: Re-sync even if civitai data exists ("true" or "false").
            targets: "all", "identified", or "unidentified" - which of the
                files on disk to work on. Anything but "all" implies force,
                since picking a set is the point of asking.
            paths: Refused (_old_page): a sync names its files by `targets`.
            keep_image_count: "true" to refetch as many images as each
                gallery has stored, rather than its first page (#103).
            reread_headers: "true" to read every file's header again in the
                walk the sync starts with, not only new or changed files.
            move_misplaced: "true" to move each file in another type's
                folder into its own (see /model-manager/sync/misplaced). Only
                ever asked for by its own box in the dialog.
            forget_unseen: "true" to forget the files not on disk whose drive
                or folder cannot be seen, which a sync keeps (#389). Only
                ever asked for by its own box in the dialog.

        Returns immediately. Poll /model-manager/sync/progress for status.
        """
        if paths:
            return _old_page()
        # Parse force as boolean (form data sends strings)
        target_set = targets if targets in ("all", "identified", "unidentified") else "all"
        # Choosing a set is itself a request to re-read them, so it forces.
        force_bool = (str(force).lower() in ('true', '1', 'yes')
                      or target_set != "all")
        say(f"Sync requested: targets={target_set} force={force_bool}")

        return _start("sync", SyncService,
                      lambda sync: sync.sync_all(force=force_bool,
                                                 targets=target_set,
                                                 keep_image_count=_yes(keep_image_count),
                                                 reread_headers=_yes(reread_headers),
                                                 move_misplaced=_yes(move_misplaced),
                                                 forget_unseen=_yes(forget_unseen)),
                      "Sync started")

    @app.post("/model-manager/sync/metadata")
    @gate("model_manager")
    async def start_metadata_sync(
        include_images: str = Form(default="false"),
        stale_days: int = Form(default=0),
        downloaded_days: int = Form(default=0),
        scope: str = Form(default=""),
        grid: GridQuery = Depends(grid_filters),
        paths: str = Form(default=""),  # Refused: see _old_page
        keep_image_count: str = Form(default="false"),
        reread_headers: str = Form(default="false"),
        move_misplaced: str = Form(default="false"),
        forget_unseen: str = Form(default="false"),
    ):
        """
        Refresh Civitai data for models that already resolve, without hashing.

        /model-manager/sync identifies files: it reads every byte to hash them
        and asks Civitai what they are. Once that has happened the answer is
        stored, so refreshing descriptions, tags, stats and licences needs only
        the ids we hold - fetched a hundred models per request.

        Args:
            include_images: Also refetch each version's gallery ("true"/"false"),
                each image with its prompt and settings. A page from before
                0.94.1 also sends include_prompts, which nothing reads (#459).
            stale_days: Only models last refreshed longer ago than this many
                days. 0 means every model, however recently it was refreshed.
            downloaded_days: Only versions downloaded within this many days.
                0 means every version, however long ago it arrived.
            scope: "results" for the files the grid's filters select - the
                filters in the address, as the grid is asked (`grid_filters`)
                - read on the sync's own thread; "new" refreshes none, for the
                walk and what it finds new or changed alone (#466); else
                every file.
            paths: Refused (_old_page).
            keep_image_count: With images, "true" to refetch as many as each
                gallery has stored, rather than its first page (#103).
            reread_headers, move_misplaced, forget_unseen: the walk's, as
                /model-manager/sync.

        It starts with a walk of the library, and ends identifying the files
        Civitai has never been asked about (SyncService.sync_metadata).
        Shares the progress and cancel endpoints with the full sync. Returns
        immediately; poll /model-manager/sync/progress.
        """
        if paths:
            return _old_page()
        with_images = str(include_images).lower() in ('true', '1', 'yes')
        synced_before = window_cutoff(stale_days) if stale_days > 0 else None
        downloaded_after = window_cutoff(downloaded_days) if downloaded_days > 0 else None
        scoped = _scoped(scope)

        return _start("sync", SyncService,
                      lambda sync: sync.sync_metadata(model_paths=([] if scope == "new" else
                                                                   filter_files(get_models_db(), grid)[0]
                                                                   if scoped else None),
                                                      include_images=with_images,
                                                      synced_before=synced_before,
                                                      downloaded_after=downloaded_after,
                                                      keep_image_count=_yes(keep_image_count),
                                                      reread_headers=_yes(reread_headers),
                                                      move_misplaced=_yes(move_misplaced),
                                                      forget_unseen=_yes(forget_unseen)),
                      "Metadata sync started" + (" (with images)" if with_images else ""))

    @app.get("/model-manager/sync/estimate")
    @gate("model_manager")
    def get_sync_estimate(
        include_images: str = "false",
        stale_days: int = 0,
        downloaded_days: int = 0,
        scope: str = "",
        grid: GridQuery = Depends(grid_filters),
        model_id: Optional[int] = None,
        paths: str = "",  # Refused: see _old_page
        keep_image_count: str = "false",
        force_mode: str = "",
    ):
        """
        What a metadata sync would cost, before anyone starts one.

        The dialog asks for this as its controls change, so the choice between
        "metadata only" and "with images" is made against minutes
        and requests rather than against a guess. Counts come out of the same
        code that does the batching, so they cannot drift from it.

        Returns the estimate for the current selection, plus how many versions
        each staleness window would take - the numbers shown beside them.
        `force_mode` - all, identified, unidentified - costs a force sync's
        galleries instead (`force_images`): its files are counted, not its
        requests, but either way of refetching the images is (#103).

        Over the files the grid's filters select with `scope` "results", as
        the sync it costs; over a model's local files with `model_id` - those
        /models/force-sync refreshes, by the same read; else every file.
        """
        if paths:
            return _old_page()
        try:
            with_images = str(include_images).lower() in ('true', '1', 'yes')
            db = get_models_db()
            if _scoped(scope):
                model_paths = filter_files(db, grid)[0]
            elif model_id is not None:
                model_paths = [v["file_path"] for v in db.get_versions_for_model(model_id)
                               if v.get("file_path")]
            else:
                model_paths = None

            estimate = estimate_metadata_sync(
                model_paths=model_paths,
                synced_before=window_cutoff(stale_days) if stale_days > 0 else None,
                downloaded_after=window_cutoff(downloaded_days) if downloaded_days > 0 else None,
                include_images=with_images,
                keep_image_count=_yes(keep_image_count),
            )
            unidentified = get_models_db().count_unidentified()
            force_images = None
            if force_mode in ("all", "identified", "unidentified"):
                db = get_models_db()
                ids = ([v["id"] for v in db.get_linked_versions() if v.get("id")]
                       if force_mode != "unidentified" else [])
                force_images = gallery_refresh_options(db, ids)
                # A file not identified yet has no gallery stored: its first
                # page, either way.
                extra = unidentified.get("unidentified", 0) if force_mode != "identified" else 0
                for option in ("first", "kept"):
                    force_images[option]["requests"] += extra
            return JSONResponse({
                "success": True,
                "estimate": estimate,
                "windows": sync_window_counts(model_paths),
                "download_windows": sync_window_counts(model_paths, basis="downloaded"),
                # For the hashing option, which is costed in files rather than
                # in requests. From the database, so the estimate, asked at
                # every change, does not walk the disk.
                "unidentified": unidentified,
                "force_images": force_images,
            })
        except Exception as e:
            return failed(e)

    @app.get("/model-manager/sync/misplaced")
    @gate("model_manager")
    def get_sync_misplaced():
        """The files in another type's folder, for the sync dialog to show before it moves any."""
        try:
            return JSONResponse({"success": True, "files": misplaced_files(get_models_db())})
        except Exception as e:
            return failed(e)

    @app.get("/model-manager/sync/progress")
    @gate("model_manager")
    async def get_sync_progress(since: Optional[int] = None):
        """
        Get current sync progress - and, with `since`, the console's lines
        said after that one (`log`), and the number to ask from next
        (`log_next`): what the sync's log panel shows. -1 asks from where the
        sync began (the progress's `log_from`).
        """
        body = _progress_body("sync")
        if since is not None:
            # -1: from where this sync began - a page that has read none yet.
            if since < 0:
                since = (body["progress"] or {}).get("log_from", console.said())
            body["log"], body["log_next"] = console.since(since)
        return JSONResponse(body)

    @app.post("/model-manager/sync/cancel")
    @gate("model_manager")
    async def cancel_sync():
        """Cancel active sync operation."""
        return _cancel("sync")
