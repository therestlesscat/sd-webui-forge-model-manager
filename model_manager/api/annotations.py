"""
Marking up a Civitai search result with what we know locally.

A model listed by Civitai says nothing about whether it is already on this
disk, or whether it costs Buzz. These add that, in place, so the browser can
answer both without a second request.
"""
from typing import Any, Dict, List, Set

from ..civitai import paid_access_info
from ..model_dirs import held_here, ignored_because
from .. import newer_versions
from ..version_order import newest_first
from ..db import get_models_db
from ..nsfw import image_id, mark_of, stamp_levels
from ..send import stamp_readings
from ..comfy_graph import fill_images


def annotate_version_order(models: List[Dict[str, Any]]):
    """
    Stamp each model with `mm_version_order`: its versions' ids, newest
    published first (#463) - the pills' order, and its first the card's
    version. `modelVersions` stays in Civitai's order: the Only search's
    paid version is the first paid one in it (#437).
    """
    for model in models:
        model["mm_version_order"] = [version.get("id") for version in newest_first(model.get("modelVersions"))
                                     if isinstance(version, dict)]


def annotate_paid_access(models: List[Dict[str, Any]]):
    """
    Mark which versions Civitai charges Buzz for, in place.

    Adds `paid_access` to each version: None when it is free, otherwise
    {'permanent': bool, 'ends_at': str|None, 'owned': bool|None} - owned
    when the API key's account bought it (civitai/ownership.py). Downloading a paid version
    without buying it fails with 401/403, so the browser needs to say so
    before the user clicks.
    """
    from ..civitai.ownership import mark_owned
    for model in models:
        for version in model.get("modelVersions", []) or []:
            version["paid_access"] = paid_access_info(version)
    # Which of them the key's account bought, asked once for them all.
    mark_owned(v for model in models for v in model.get("modelVersions", []) or [])


def annotate_image_levels(models: List[Dict[str, Any]]):
    """Stamp every showcase image of these models with its level - see nsfw.stamp_levels() - and its
    card's sampler and schedule type (send.stamp_readings), its data filled from its ComfyUI graph
    (#232). Judged filled too: Civitai's live images are never stored, so nothing about them waits
    for the Fill notice. An image you rated is judged by your rating (#361), and one you hid is taken
    out (#440), so it is no card's picture - each by its id from its address (nsfw.image_id), and
    only where its record is stored (ImagesOps.ratings), as the Hidden pick lists it: one lookup for
    every image of the page."""
    versions = [version for model in models for version in model.get("modelVersions", []) or []]
    ids = {found for version in versions for found in map(image_id, version.get("images") or [])
           if found is not None}
    ratings = get_models_db().image_ratings(sorted(ids), stored=True) if ids else None
    for version in versions:
        images = version.get("images")
        if ratings and isinstance(images, list):
            version["images"] = images = [image for image in images if not mark_of(ratings, image)[1]]
        stamp_readings(fill_images(stamp_levels(images, filled=True, ratings=ratings)))


def ownership(db, model_ids, version_ids) -> Dict[str, Dict[int, Dict[str, Any]]]:
    """
    What the library holds of these models and versions, by the one meaning
    of held (model_dirs.held_here, #188): {"models": {id: {"owned", "listed",
    "ignored"}}, "versions": {id: {"owned", "files", "ignored"}}}. Owned is a
    held file; listed, any row - what the Model Manager lists, so what "Show
    in MM" can open. A version's files are the Civitai ids of its held files
    (#189). Ignored, for one not owned, is why this WebUI does not load the
    copy it has - the option that replaced its folder (#195) - or None.
    """
    models = {i: {"owned": False, "listed": False, "ignored": None} for i in model_ids if i}
    versions = {i: {"owned": False, "files": [], "ignored": None} for i in version_ids if i}
    for row in db.library_files(list(models), list(versions)):
        held = held_here(row["file_path"])
        ignored = None if held else ignored_because(row["file_path"])
        model = models.get(row["model_id"])
        if model is not None:
            model["listed"] = True
            model["owned"] = model["owned"] or held
            model["ignored"] = model["ignored"] or ignored
        version = versions.get(row["version_id"])
        if version is not None:
            version["ignored"] = version["ignored"] or ignored
        if version is not None and held:
            version["owned"] = True
            if row["civitai_file_id"] is not None and row["civitai_file_id"] not in version["files"]:
                version["files"].append(row["civitai_file_id"])
    for entry in list(models.values()) + list(versions.values()):
        if entry["owned"]:
            entry["ignored"] = None
    for version in versions.values():
        version["files"].sort()
    return {"models": models, "versions": versions}


def held_model_ids(db) -> Set[int]:
    """Every Civitai model the library holds a file of: what a draw leaves out (#191)."""
    return {row["model_id"] for row in db.library_files()
            if row["model_id"] is not None and held_here(row["file_path"])}


def held_versions(db) -> Dict[int, Set[int]]:
    """
    The versions the library holds a file of, by model - the same rows and
    the same rule as `held_model_ids`, with what the Hide box needs to keep
    a model Civitai has a newer version of (#386).
    """
    held: Dict[int, Set[int]] = {}
    for row in db.library_files():
        if row["model_id"] is not None and held_here(row["file_path"]):
            held.setdefault(row["model_id"], set()).add(row["version_id"])
    return held


def has_newer_version(model: Dict[str, Any], held_ids: Set[int]) -> bool:
    """
    Whether Civitai lists a version of this model before every one the
    library holds: the New version badge's rule (`newer_versions`, #218),
    asked of the search's own version list before the page is filled.
    `held_ids` is every version held, whatever model its row names, as the
    badge counts one held by its id (`ownership`): a version Civitai moved
    to this model since the last sync is still held.
    """
    return bool(newer_versions.newer_versions(model.get("modelVersions") or [], held_ids))


def annotate_local_ownership(db, models: List[Dict[str, Any]]):
    """
    Mark which of these models, versions and files the library holds, in
    place - and which models it lists, for "Show in MM". See ownership().
    An owned model also gets the versions Civitai lists before every one it
    holds here (`newer_versions`, #218), from its own `modelVersions`: a
    search answers every version, in Civitai's order.

    Args:
        db: Models database.
        models: Models from a Civitai search response.
    """
    if not models:
        return
    model_ids = {m.get("id") for m in models if m.get("id")}
    version_ids = {v.get("id") for m in models for v in (m.get("modelVersions") or []) if v.get("id")}
    held = ownership(db, model_ids, version_ids)
    for model in models:
        mine = held["models"].get(model.get("id"), {})
        model["owned_locally"] = bool(mine.get("owned"))
        model["listed_locally"] = bool(mine.get("listed"))
        model["ignored_because"] = mine.get("ignored")
        model["owned_versions"] = []
        for version in (model.get("modelVersions") or []):
            theirs = held["versions"].get(version.get("id"), {})
            version["owned_locally"] = bool(theirs.get("owned"))
            version["owned_files"] = list(theirs.get("files") or [])
            version["ignored_because"] = theirs.get("ignored")
            if version["owned_locally"]:
                model["owned_versions"].append(version.get("id"))
        model["newer_versions"] = newer_versions.describe(newer_versions.newer_versions(
            model.get("modelVersions") or [], model["owned_versions"]))
