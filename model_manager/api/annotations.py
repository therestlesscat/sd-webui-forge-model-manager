"""
Marking up a Civitai search result with what we know locally.

A model listed by Civitai says nothing about whether it is already on this
disk, or whether it costs Buzz. These add that, in place, so the browser can
answer both without a second request.
"""
from typing import Any, Dict, Iterable, List, Mapping, Optional, Set, Tuple

from ..civitai import paid_access_info
from ..hashing import changed_since_read, read_hashes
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
    {'permanent': bool, 'ends_at': str|None}. Downloading a paid version
    without buying it fails with 403, so the browser says so before the user
    clicks. Whether the account bought it is not asked: no public route says
    (#474).
    """
    for model in models:
        for version in model.get("modelVersions", []) or []:
            version["paid_access"] = paid_access_info(version)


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


def ownership(db, model_ids, version_ids, shown=None) -> Dict[str, Dict[int, Any]]:
    """
    What the library holds of these models and versions, by the one meaning
    of held (model_dirs.held_here, #188): {"models": {id: {"owned", "listed",
    "ignored"}}, "versions": {id: {"owned", "files", "ignored", "judged"}},
    "held": {model id: {each version held under a row naming the model, one
    the search did not list included: (its row's base model, published
    date)}}} - the last for New version with a base model picked (#387),
    kept apart so the routes that hand the first two to the page hand the
    same.
    Owned is a held file; listed, any row - what the Model Manager lists, so
    what "Show in MM" can open. A version's files are the Civitai ids of its
    held files (#189). Ignored, for one not owned, is why this WebUI does not
    load the copy it has - the option that replaced its folder (#195) - or
    None.

    `shown`: {version id: its files, as the Civitai answer the page draws
    lists them, each with its `hashes`}. A version given so is judged file by
    file (`judged`, #460): a held file with no Civitai id adds the listed file
    it has the bytes of, and every listed file nothing can tell it from
    (`_by_bytes`). Without it a version held through such a file says nothing
    per file, and the page takes every file as held.
    """
    models = {i: {"owned": False, "listed": False, "ignored": None} for i in model_ids if i}
    versions = {i: {"owned": False, "files": [], "ignored": None, "judged": False} for i in version_ids if i}
    by_model: Dict[int, Dict[int, Tuple[Optional[str], Optional[str]]]] = {}
    for row in db.library_files(list(models), list(versions)):
        held = held_here(row["file_path"])
        ignored = None if held else ignored_because(row["file_path"])
        model = models.get(row["model_id"])
        if model is not None:
            model["listed"] = True
            model["owned"] = model["owned"] or held
            model["ignored"] = model["ignored"] or ignored
            if held:
                by_model.setdefault(row["model_id"], {})[row["version_id"]] = (row["base_model"], row["published_at"])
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
    if shown:
        _by_bytes(db, versions, shown)
    for version in versions.values():
        version["files"].sort()
    return {"models": models, "versions": versions, "held": by_model}


# A hash of every byte of a file, the kind compared first first: AutoV1 reads
# 64 KB of it, AutoV2 is SHA-256's first ten characters, AutoV3 its tensors
# alone, CRC32 32 bits - none tells one file's bytes from another's (#460).
WHOLE_FILE = ("sha256", "blake3")


def _whole_file(hashes: Dict[str, str]) -> Dict[str, str]:
    return {kind: hashes[kind] for kind in WHOLE_FILE if hashes.get(kind)}


def _same_bytes(held: Dict[str, str], listed: Dict[str, str]) -> Optional[bool]:
    """Whether two files' whole-file hashes say they are the same bytes, in the
    first kind both have; None where they have none in common."""
    kind = next((k for k in WHOLE_FILE if k in held and k in listed), None)
    return None if kind is None else held[kind] == listed[kind]


def _by_bytes(db, versions: Dict[int, Dict[str, Any]], shown: Dict[int, List[Dict[str, Any]]]) -> None:
    """
    Each version of `shown` judged file by file (#460). The library's held
    files of the version with no Civitai id - matched by no sync to a file
    Civitai lists for it - are compared with the listed files by a hash of
    their whole bytes, read from the file itself and the file unchanged
    since (`hashes_checked`): a listed file one of them has the bytes of is
    held; one any of them cannot be compared with - no trusted hash, or no
    kind both have - may be, and is taken as held, as the page took every
    file before; any other is not.
    """
    judged = {vid: files for vid, files in shown.items() if vid in versions and isinstance(files, list)}
    if not judged:
        return
    held: Dict[int, List[Dict[str, str]]] = {}
    for row in db.files_without_id(list(judged)):
        if not held_here(row["file_path"]):
            continue
        mark = row["hashes_checked"]
        trusted = bool(mark) and not changed_since_read(mark, row["file_path"])
        held.setdefault(row["version_id"], []).append(_whole_file(row["hashes"]) if trusted else {})
    for version_id, listed in judged.items():
        entry = versions[version_id]
        entry["judged"] = True
        rows = held.get(version_id)
        if not rows:
            continue
        for listed_file in listed:
            file_id = listed_file.get("id") if isinstance(listed_file, dict) else None
            if file_id is None or file_id in entry["files"]:
                continue
            theirs = _whole_file(read_hashes(listed_file.get("hashes")))
            answers = [_same_bytes(row, theirs) for row in rows]
            if True in answers or None in answers:
                entry["files"].append(file_id)


def held_model_ids(db) -> Set[int]:
    """Every Civitai model the library holds a file of: what a draw leaves out (#191)."""
    return {row["model_id"] for row in db.library_files()
            if row["model_id"] is not None and held_here(row["file_path"])}


Held = Dict[int, Tuple[Optional[str], Optional[str]]]   # as newer_versions.Held reads it, by version id


def held_versions(db) -> Dict[int, Held]:
    """
    The versions the library holds a file of, by model, each with its row's
    base model and published date - the same rows and the same rule as
    `held_model_ids`, with what the Hide box needs to keep a model Civitai
    has a newer version of (#386), for a base model picked too (#387).
    """
    held: Dict[int, Held] = {}
    for row in db.library_files():
        if row["model_id"] is not None and held_here(row["file_path"]):
            held.setdefault(row["model_id"], {})[row["version_id"]] = (row["base_model"], row["published_at"])
    return held


def held_of(model: Dict[str, Any], by_model: Mapping[int, Held], every_held: Held) -> Held:
    """
    Which versions of this model are held, the badge's and Hide's alike
    (#387): those held under a row naming the model - with a base model
    picked, the search lists none of another base model, yet they are held -
    and any version its list names that is held under another model's row,
    as the badge counts one held by its id (`ownership`): a version Civitai
    moved to this model since the last sync is still held. `every_held` is
    every version held, whatever model its row names.
    """
    mine = dict(by_model.get(model.get("id"), {}))
    for version in model.get("modelVersions") or []:
        vid = version.get("id") if isinstance(version, dict) else None
        if vid in every_held:
            mine[vid] = every_held[vid]
    return mine


def has_newer_version(model: Dict[str, Any], held: Held, base_models: Optional[Iterable[str]] = None) -> bool:
    """
    Whether a version of this model was published after every one the
    library holds: the New version badge's rule (`newer_versions`, #218, #463),
    asked of the search's own version list before the page is filled -
    with a base model picked, its rule for that base model (`newer_on`,
    #387). `held` is the model's held versions (`held_of`).
    """
    return bool(newer_versions.newer_on(model.get("modelVersions") or [], held, list(base_models or [])))


def annotate_local_ownership(db, models: List[Dict[str, Any]], base_models: Optional[Iterable[str]] = None):
    """
    Mark which of these models, versions and files the library holds, in
    place - and which models it lists, for "Show in MM". See ownership().
    An owned model also gets the versions published after every one it
    holds here (`newer_versions`, #218, #463), from its own `modelVersions`:
    a search answers every version. With base models picked - the search's
    own, which then answers only their versions (#387) - its rule for them
    (`newer_on`), its held versions by `held_of`; `newer_for` names them and
    `newer_held_on_base` says a version is held on one, for the tooltip.

    Args:
        db: Models database.
        models: Models from a Civitai search response.
        base_models: the search's base models; none for a card opened by
            its id, which no filter of the page narrowed.
    """
    if not models:
        return
    model_ids = {m.get("id") for m in models if m.get("id")}
    version_ids = {v.get("id") for m in models for v in (m.get("modelVersions") or []) if v.get("id")}
    # Each version's files as this answer lists them, with their hashes: the
    # page draws this list, so a held file is judged against it (#460).
    shown = {v["id"]: v["files"] for m in models for v in (m.get("modelVersions") or [])
             if v.get("id") and isinstance(v.get("files"), list)}
    held = ownership(db, model_ids, version_ids, shown)
    picked = list(base_models or [])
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
            version["owned_files_judged"] = bool(theirs.get("judged"))
            version["ignored_because"] = theirs.get("ignored")
            if version["owned_locally"]:
                model["owned_versions"].append(version.get("id"))
        if picked:
            # The listed versions held, whatever model their rows name, and
            # those held under this model's rows the search did not list.
            mine = held_of(model, held["held"], {vid: (None, None) for vid in model["owned_versions"]})
            listed = model.get("modelVersions") or []
            model["newer_versions"] = newer_versions.describe(newer_versions.newer_on(listed, mine, picked))
            model["newer_for"] = ", ".join(picked)
            model["newer_held_on_base"] = newer_versions.held_on_base(listed, mine, picked)
        else:
            model["newer_versions"] = newer_versions.describe(newer_versions.newer_versions(
                model.get("modelVersions") or [], model["owned_versions"]))
