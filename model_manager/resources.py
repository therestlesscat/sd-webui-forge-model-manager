"""
Which file in the library, or which version on Civitai, an image's resources
are.

An image names the resources it was made with twice: Civitai's list, by
version id, and the infotext's, by hash and by the name its maker had on
disk. Three questions are asked of them: which local file each is - the
chips under a prompt, from the library alone (image_files); what a hash is
on Civitai - the Resources dialog (resolve_hashes); and what a missing one
will be called once downloaded - the chips again, drawn with that name from
the start (missing_files). They were answered inside api/models.py, the
hash lookup twice; the endpoints there now read the request and answer it.

Civitai is asked through `civitai`, a callable the endpoint hands in that
makes the client on first use (lazy_client), so a question the library
answers asks Civitai nothing.
"""
import contextlib
import os
import re
from typing import Any, Callable, Dict, Iterator, List, Optional, Tuple

from .architecture import preset_for_base_model
from .file_identity import LORA_FAMILY, NAMED_IN_PROMPTS
from .hashing import names_this_file
from .model_dirs import embedding_folders, folder_of, lora_folders
from .remembered import Remembered
from .version_order import newest_first
from .console import say

# What a missing resource's file will be called once downloaded, by version
# id, as Civitai answered: the 2,000 most recent, so sending the same image
# again does not ask again.
_MISSING_FILES = Remembered(most=2000)


# The file types a resource can be found by name among: what a chip is for.
# What a prompt names by file name - and a file not read yet, which may be one.
_NAMED_TYPES = set(NAMED_IN_PROMPTS) | {None}


_NUMBERS = re.compile(r"([0-9]+)")


def _natural(text: str) -> list:
    """Forge's natural_sort_key (modules/util.py): numbers as numbers, the
    rest ignoring case - the file's name and its extension apart, as Neo's does."""
    return [[int(part) if part.isdigit() else part.lower() for part in _NUMBERS.split(piece)]
            for piece in os.path.splitext(text)]


def _forge_walk_order(row) -> tuple:
    """
    Where Forge's walk of its LoRA folders reaches a file: folders in natural
    order, then the files in each. networks.py indexes every file by its name
    as it goes, each overwriting the last with that name, so of several files
    named alike the one reached last is the one <lora:name> loads - a
    .safetensors after a .pt of the same name, a later folder after an
    earlier one.
    """
    path = str(row.get("file_path") or "")
    return (_natural(os.path.dirname(path)), _natural(os.path.basename(path)))


def files_by_name(db, named, by_hash, loadable=None) -> dict:
    """
    The library's file for each resource an image names, by the file's name,
    where the resource's hash - if the image gives one - found nothing.

    A file with that name is taken only if it is a LoRA, an embedding, or not
    yet read by a sync; and, where the image gives a hash, only if that hash
    is the file's - so a file that merely shares a name is not taken for the
    one the image used. With no hash, the name alone decides, as it does for
    Forge's <lora:name>: the whole name, never a part of one, and of several
    files with it, the one Forge would load.

    No file has the name, a LoRA whose alias it is: Forge indexes a LoRA by
    its alias too, and puts it in a prompt so. Exactly, as Forge matches one,
    and only an alias one file has: Forge forbids one two files share, and
    looks the name up by file name alone.

    Args:
        named: [{name, hash}], from the image.
        by_hash: what the hashes already found, lower-case hash -> row.
        loadable: (path, file type) -> whether the running WebUI would load
            the file (_loadable_here); None for every file.
    """
    here = (lambda r: loadable(r.get("file_path"), r.get("file_type"))) if loadable else (lambda r: True)
    wanted = [(str(n.get("name") or "").strip(), str(n.get("hash") or "").strip().lower())
              for n in named if isinstance(n, dict)]
    wanted = [(name, h) for name, h in wanted if name and not (h and h in by_hash)]
    rows = db.local_versions_by_name([name for name, _ in wanted])
    aliased = db.local_versions_by_alias([name for name, _ in wanted])
    found = {}
    for name, image_hash in wanted:
        candidates = [r for r in rows.get(name.lower(), []) if r.get("file_type") in _NAMED_TYPES and here(r)]
        if not candidates:
            by_alias = [r for r in aliased.get(name, []) if r.get("file_type") in LORA_FAMILY and here(r)]
            candidates = by_alias if len(by_alias) == 1 else []
        if image_hash:
            match = next((r for r in candidates
                          if names_this_file(r.get("file_hashes"), r.get("file_path"), image_hash)), None)
        else:
            # Several files can have the name: the same LoRA as .safetensors
            # and .pt, or two models in two folders. Forge loads one of them
            # for <lora:name> - the last its walk of the folders reaches - so
            # that is the one taken. It used to take none, and the chip said
            # the image's LoRA was missing with the file right there.
            match = max(candidates, key=_forge_walk_order) if candidates else None
        if match:
            found[name.lower()] = match
    return found


def _as_file(row: Dict[str, Any]) -> Dict[str, Any]:
    """A local file as a chip knows it: its version, the name Forge knows it by
    in a prompt, what the file itself is (null before a sync has read it), and
    which model it is for - an embedding's "sd" or "xl", which decides whether
    Forge loads it with the send's checkpoint (#179)."""
    name = os.path.basename(row.get("file_path") or "")
    return {"version_id": row.get("id"),
            "file_stem": os.path.splitext(name)[0],
            "file_type": row.get("file_type"),
            "architecture": row.get("architecture")}


def _loadable_here(folders: Optional[List[str]],
                   embeddings: Optional[List[str]] = None) -> Callable[[str, Optional[str]], bool]:
    """
    Whether the running WebUI would load a file a prompt names, by its path
    and what it is: a chip says "in library" only for one it would (#11). A
    LoRA - or a file no scan has read, unless it sits with the embeddings -
    only in the folders Forge walks for <lora:name>; an embedding only in its
    embeddings folder, where any folder counted, the other WebUI's too
    (#179); anything else, as before. With a kind's folders not known, every
    file of it.
    """
    def as_roots(found):
        return [os.path.normcase(f).rstrip("\\/") + os.sep for f in found or ()]
    roots, embedding_roots = as_roots(folders), as_roots(embeddings)

    def loadable(path: str, file_type: Optional[str] = None) -> bool:
        where = os.path.normcase(os.path.abspath(path or ""))
        if file_type == "TextualInversion":
            return not embedding_roots or any(where.startswith(root) for root in embedding_roots)
        if not roots or (file_type is not None and file_type not in LORA_FAMILY):
            return True
        if any(where.startswith(root) for root in roots):
            return True
        return file_type is None and folder_of(path)[0] == "TextualInversion"
    return loadable


def listed_here(db, version_ids: List[int], model_ids: List[int]) -> Dict[str, List[int]]:
    """
    Which of these versions, and of these models, the library has a file of:
    what the Resources dialog's MM button opens in the Model Manager (#268).
    Any file on record, as the Civitai Browser's Show in Model Manager goes by
    (annotations.ownership, `listed`): the Model Manager lists one whose drive
    is away and the other WebUI's too, which are not Installed here.
    """
    rows = db.library_files(model_ids=model_ids, version_ids=version_ids)
    return {"versions": sorted({row["version_id"] for row in rows} & set(version_ids)),
            "models": sorted({row["model_id"] for row in rows} & set(model_ids))}


def image_files(db, version_ids: List[int], hashes: List[str],
                named: List[Dict[str, Any]], model_ids: Optional[List[int]] = None) -> Dict[str, Any]:
    """
    Which local file each of an image's resources is, from the library alone:
    {versions: version id -> file, hashes: hash (lower case) -> file,
    names: name (lower case) -> file, found by its file name or its alias,
    embeddings: [file]}. Only files the running WebUI would load
    (_loadable_here). `embeddings` is every embedding it loads: a prompt can
    name one no resource lists, as a word, and the page looks for each (#179).
    And {away: version id -> why, away_hashes: hash -> why} (#418): of the
    checkpoints the library holds no usable file for, those whose file is in
    this WebUI's folders but not there - "unseen", its drive or folder away,
    or "gone" - so their row offers no Download: the file is there again
    once its drive is. Other kinds keep their row as before.
    With `model_ids`, the resources' models, also {listed: {versions, models}}
    (listed_here): the Resources dialog's question, not the chips'.
    """
    from .hashing import hash_key
    from .model_dirs import absences, held_here, loads_here
    loadable = _loadable_here(lora_folders(), embedding_folders())
    types = {}

    def kind_of(path: str) -> Optional[str]:
        if path not in types:
            types[path] = (db.get_version(path) or {}).get("file_type")
        return types[path]

    def held_kind(kind: Optional[str]) -> bool:
        return kind is not None and kind != "TextualInversion" and kind not in LORA_FAMILY

    def away_here(path: str) -> bool:
        return bool(path) and kind_of(path) == "Checkpoint" and loads_here(path) and not os.path.exists(path)
    # Whether the lookup met a checkpoint here, not on disk (#418): only then
    # is the library asked again for them.
    met_away = []

    def usable(path: str) -> bool:
        # The key lookup knows paths; what each file is, its row says. A
        # checkpoint, VAE, text encoder or upscaler is Installed only where it
        # is held here (#377): the other WebUI's copy, sharing the database,
        # read Installed with no Download while Send said this WebUI could not
        # load it. LoRAs and embeddings keep their own folders' rule.
        kind = kind_of(path)
        if held_kind(kind):
            if held_here(path):
                return True
            if away_here(path):
                met_away.append(path)
            return False
        return loadable(path, kind)
    by_id, by_hash = db.local_versions_by_key(version_ids, hashes, usable)

    away_by_id, away_by_hash = {}, {}
    if met_away:
        away_by_id, away_by_hash = db.local_versions_by_key(
            [v for v in version_ids if v not in by_id],
            [h for h in hashes if h and hash_key(h) not in by_hash], away_here)
    why = absences([row.get("file_path") for row in list(away_by_id.values()) + list(away_by_hash.values())])
    by_name = files_by_name(db, named, by_hash, loadable)
    embeddings = [row for row in db.local_embeddings() if loadable(row.get("file_path"), "TextualInversion")]
    return {"versions": {str(k): _as_file(v) for k, v in by_id.items()},
            "hashes": {k: _as_file(v) for k, v in by_hash.items()},
            "names": {k: _as_file(v) for k, v in by_name.items()},
            "embeddings": [_as_file(row) for row in embeddings],
            "other_files": other_files(db, hashes, by_hash),
            "away": {str(k): why[v["file_path"]] for k, v in away_by_id.items() if v.get("file_path") in why},
            "away_hashes": {k: why[v["file_path"]] for k, v in away_by_hash.items() if v.get("file_path") in why},
            **({} if model_ids is None else {"listed": listed_here(db, version_ids, model_ids)})}


def other_files(db, hashes: List[str], by_hash: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    """
    The hashes, of those no library file has, whose version the library holds
    as another file - provably (#233) - each with the file it holds: {hash:
    {name, fp, size, file_size}}, as Civitai's list described it. A version
    can hold an fp16 pruned and an fp32 full file; an image made with one
    names its hash.

    Proven only for an AutoV2 - the first ten digits of a file's SHA256, as an
    infotext's `Model hash` is - and only where every library file of the
    version has its SHA256 stored, none starting so. Any other hash a library
    file may simply not have had read - an AutoV3, which images name LoRAs by -
    and the version's file is taken for the image's, as before.
    """
    from .hashing import hash_key, read_hashes
    unheld = [h for h in dict.fromkeys(hash_key(h) for h in hashes) if len(h) == 10 and h not in by_hash]
    if not unheld:
        return {}
    known = db.resolved_hashes(unheld)
    found = {}
    for digest in unheld:
        version_id = (known.get(digest) or {}).get("version_id")
        files = [db.get_version(r["file_path"]) or {}
                 for r in (db.library_files(version_ids=[version_id]) if version_id else [])]
        stored = [read_hashes(f.get("file_hashes")).get("sha256", "") for f in files]
        if stored and all(stored) and not any(s.startswith(digest) for s in stored):
            held = files[0]
            found[digest] = {"name": os.path.basename(held.get("file_path") or ""), "fp": held.get("fp"),
                             "size": held.get("size"), "file_size": held.get("file_size")}
    return found


def other_versions(db, version_id: int, model_id: int) -> List[Dict[str, Any]]:
    """
    The versions of the image's checkpoint's model the library holds here,
    other than the image's own (#278): a stopped Send can go with one of
    them, picked in the Resources dialog. Any base model - each says its own,
    since one model can hold an SD 1.5 and an SDXL version. Newest published
    first (#463), from the list as last synced; a version Civitai no longer
    lists, last.

    Returns:
        [{version_id, version_name, base_model, file_name}], one per version:
        its first checkpoint file held here.
    """
    from .model_dirs import held_here
    listed, _ = db.get_civitai_versions(int(model_id))
    place = {v.get("id"): n for n, v in enumerate(newest_first(listed))}
    found: Dict[int, Dict[str, Any]] = {}
    for row in db.get_versions_for_model(int(model_id)):
        held = row.get("id")
        if (not held or held == int(version_id) or held in found or row.get("file_type") != "Checkpoint"
                or not held_here(row.get("file_path"))):
            continue
        found[held] = {"version_id": held, "version_name": row.get("version_name") or "",
                       "base_model": row.get("base_model") or "",
                       "file_name": os.path.basename(row.get("file_path") or "")}
    # Stable: what Civitai does not list keeps the library's newest-published order, after the rest.
    return sorted(found.values(), key=lambda v: place.get(v["version_id"], len(place)))


def file_matching(files: List[Dict[str, Any]], file_hash: str) -> Optional[Dict[str, Any]]:
    """
    The file of a version's Civitai list that a hash names: any hash Civitai
    lists for it equal to the hash, or the start of its SHA256 for 10
    characters or more - an AutoV2 is its first ten. The match a press by hash
    makes (file_for_hash), and the size the Resources dialog shows for it
    (missing_files, #379). None where no file lists it.
    """
    from .hashing import hash_key, read_hashes
    wanted = hash_key(file_hash)
    if not wanted:
        return None
    for listed in files or []:
        hashes = read_hashes(listed.get("hashes"))
        if wanted in hashes.values() or (len(wanted) >= 10 and hashes.get("sha256", "").startswith(wanted)):
            return listed
    return None


def file_for_hash(client, file_hash: str) -> Optional[Dict[str, Any]]:
    """
    The file on Civitai whose hash an image names - not only its version: a
    version can hold several files, an fp16 pruned and an fp32 full, each its
    own hash, and an image made with one cannot be made again with the other
    (#233). Found among the version's files by file_matching.

    Returns:
        {file_id, name, size_kb, fp, size, version_id, model_id} - file_id
        None if no file of the version lists the hash - or None if Civitai
        knows no version by it.
    """
    from .hashing import hash_key
    wanted = hash_key(file_hash)
    version = client.get_model_by_hash(file_hash) if wanted else None
    if not version:
        return None
    found = {"file_id": None, "name": None, "size_kb": None, "fp": None, "size": None,
             "version_id": version.get("id"), "model_id": version.get("modelId")}
    listed = file_matching(version.get("files") or [], wanted)
    if listed is not None:
        meta = listed.get("metadata") or {}
        found.update(file_id=listed.get("id"), name=listed.get("name"), size_kb=listed.get("sizeKB"),
                     fp=meta.get("fp"), size=meta.get("size"))
    return found


@contextlib.contextmanager
def lazy_client(make: Callable[[], Any]) -> Iterator[Callable[[], Any]]:
    """A callable giving a Civitai client, made on first use and closed after."""
    made = []

    def civitai():
        if not made:
            made.append(make())
        return made[0]
    try:
        yield civitai
    finally:
        if made:
            made[0].close()


# The most hashes one lookup asks Civitai about. Each is its own request, with
# no batch endpoint behind it, and without an API key the rate limit makes each
# one about two seconds: uncapped, one image's 234 hashes took minutes, and held
# the rate every other Civitai request shares. A caller asks again for the rest.
MAX_HASH_LOOKUPS = 20


def resolve_hashes(db, hashes: List[str], civitai: Callable[[], Any],
                   limit: Optional[int] = MAX_HASH_LOOKUPS) -> Tuple[Dict[str, Dict[str, Any]], List[str]]:
    """
    What each hash is: {hash: {hash, version_id, model_id, name, version_name,
    model_type}}, and the hashes not asked about this time.

    Answered cheapest first: this library's own rows, where a version id and
    an AutoV2 hash already sit together; what an earlier lookup recorded; and
    last Civitai, one request per hash - it has no batch endpoint for them -
    and at most `limit` of them (0: none; None: every one). Everything
    Civitai says is recorded, that it has never heard of a hash included, so
    a dead hash is asked about once. A hash Civitai could not be asked about
    is left out.

    Args:
        hashes: lower-case hashes, each once.
    """
    known = db.hashes_from_local_models(hashes)
    known.update({k: v for k, v in db.resolved_hashes(hashes).items() if k not in known})
    missing = [h for h in hashes if h not in known]
    deferred = [] if limit is None else missing[limit:]
    for value in missing if limit is None else missing[:limit]:
        try:
            version = civitai().get_model_by_hash(value)
        except Exception as e:
            # One hash failing must not lose the rest; leave it
            # unresolved rather than recording a wrong answer.
            say(f"Resolve {value} failed: {e}")
            continue
        db.remember_hash(value, version)
        model = (version or {}).get("model") or {}
        known[value] = {
            "hash": value,
            "version_id": (version or {}).get("id"),
            "model_id": (version or {}).get("modelId"),
            "name": model.get("name"),
            "version_name": (version or {}).get("name"),
            "model_type": model.get("type"),
        }
    return known, deferred


def same_file(db, file_hash: str) -> Optional[Dict[str, Any]]:
    """
    The library's checkpoint that is this very file - its SHA-256, else its
    AutoV2, stored for the file - held here, filed under whatever Civitai
    model (#304): one checkpoint uploaded twice. Never by name: a file of the
    same name can be another file. None for none.
    """
    from .model_dirs import held_here
    for row in db.versions_named_by([], [str(file_hash).lower()]):
        if row.get("file_type") == "Checkpoint" and row.get("id") and held_here(row.get("file_path")):
            model = db.get_civitai_model(int(row["model_id"])) if row.get("model_id") else None
            return {"version_id": row["id"], "file_name": os.path.basename(row.get("file_path") or ""),
                    "version_name": row.get("version_name") or "", "model_name": (model or {}).get("name") or ""}
    return None


def held_newest(db, version_ids: List[int]) -> Dict[int, Dict[str, Any]]:
    """
    Of these versions - the newest of models whose image's version Civitai
    deleted - which the library holds here, as a press on Download newest
    would find it (#402): a library file of the version that held_usable takes,
    on disk in a folder this WebUI loads, whatever its kind - the route's own
    "already installed" (api/civitai.py, newer_if_gone). {version id: {file}}
    with the file as a chip knows one, and `in_prompt`: whether a prompt can
    name it here by the chips' own rule (_loadable_here); or, for a checkpoint
    whose file is in this WebUI's folders and not there now, {version id:
    {away: "unseen" | "gone"}} (#418) - a press would download it back there.
    """
    from .download_service import held_usable
    from .model_dirs import absences, loads_here
    found: Dict[int, Dict[str, Any]] = {}
    missing: Dict[int, str] = {}
    loadable = None
    for row in db.library_files(version_ids=[v for v in version_ids if v and v < 2 ** 63]):
        version_id, path = row.get("version_id"), row.get("file_path")
        if not version_id or not path or "file" in found.get(version_id, {}):
            continue
        if held_usable(path, row.get("file_type")):
            held = db.get_version(path) or {"id": version_id, "file_path": path}
            loadable = loadable or _loadable_here(lora_folders(), embedding_folders())
            found[version_id] = {"file": {**_as_file(held),
                                          "in_prompt": loadable(path, held.get("file_type"))}}
        elif version_id not in missing and loads_here(path) and not os.path.exists(path) \
                and (db.get_version(path) or {}).get("file_type") == "Checkpoint":
            missing[version_id] = path
    why = absences(list(missing.values())) if missing else {}
    for version_id, path in missing.items():
        if version_id not in found and path in why:
            found[version_id] = {"away": why[path]}
    return found


def version_file_hashes(version_ids) -> List[str]:
    """
    The hash Civitai gave for each version's file, as the Resources dialog's
    lookup asked it (missing_files, kept in memory): what a pick of the same
    file under another model is matched by (#304). [] for a version not asked.
    """
    found = []
    for version_id in version_ids:
        answer = _MISSING_FILES.get(int(version_id)) or {}
        if answer.get("file_hash"):
            found.append(str(answer["file_hash"]).lower())
    return found


def missing_files(db, wanted: List[Dict[str, Any]], hash_list: List[str],
                  civitai: Callable[[], Any]) -> Dict[str, Dict[str, Any]]:
    """
    What the resources an image names, and the library lacks, will be called
    once downloaded: {versions: version id -> {file_stem, file_type, model_id,
    name, version_name, base_model, size_kb}, or {gone: true}, or {version_gone: true, ..., newest:
    {version_id, version_name, file_stem, size_kb, and `file` or `away` where the library holds
    it here (held_newest)} or null};
    hashes: hash -> version id, or None when Civitai does not know it}.

    A version's `size_kb` is of the file its item's `hash` names, where a file
    of the version lists it (file_matching, the press's own match), else of
    the file a download takes by default; the newest's, of the file its
    download takes. Each is absent where Civitai gave no size (#379). Every
    file's size and hashes are kept with the version, never answered, so a
    later request naming another file is answered from memory.

    A version's name is its file's, as a download names it: the file
    download_service.pick_file_index() would take, from Civitai's model
    payload - one request per hundred models (/models?ids), where nearly every
    resource of Civitai's list carries its model id. A resource named by hash
    alone is turned into a version first (resolve_hashes), at most
    MAX_HASH_LOOKUPS of them asked of Civitai. What could not be asked, or was
    not this time, is absent. A model is gone only on a 404 for it alone
    (CivitaiClient.get_models_or_gone): a batch leaves out models that exist.
    A version's answer also says `family`, where there is one: the UI preset
    read from the library's checkpoint file of it, else its base model's (#439)
    - a LoRA's too; the page says a checkpoint's alone.

    Args:
        wanted: [{version_id, model_id, hash}]; model_id may be None, hash
            absent - of two items of one version, the first's hash counts.
        hash_list: lower-case hashes of resources known by no version, each once.
    """
    from .download_service import pick_file_index

    known, _ = resolve_hashes(db, hash_list, civitai)
    wanted = list(wanted)
    by_hash = {}
    for value in hash_list:
        row = known.get(value)
        if row is None:
            continue
        by_hash[value] = row.get("version_id")
        if row.get("version_id"):
            wanted.append({"version_id": row["version_id"], "model_id": row.get("model_id")})

    model_of = {}
    hash_of: Dict[str, str] = {}
    for item in wanted:
        try:
            version_id = int(item.get("version_id") or 0)
        except (TypeError, ValueError):
            continue
        if version_id:
            model_of[version_id] = model_of.get(version_id) or item.get("model_id") or None
            hash_of.setdefault(str(version_id), str(item.get("hash") or ""))

    ask = [v for v in model_of if v not in _MISSING_FILES]
    model_ids = sorted({int(model_of[v]) for v in ask if model_of[v]})
    models, gone = civitai().get_models_or_gone(model_ids) if model_ids else ({}, set())
    for version_id in ask:
        model_id = model_of[version_id]
        if model_id:
            model = models.get(int(model_id))
            if model is None:
                if int(model_id) in gone:
                    _MISSING_FILES[version_id] = {"gone": True}
                continue
            version = next((v for v in model.get("modelVersions") or []
                            if v.get("id") == version_id), None)
            model_type, model_name = model.get("type"), model.get("name")
        else:
            try:
                version = civitai().get_model_version(version_id)
            except Exception as e:
                say(f"Version {version_id} could not be asked: {e}")
                continue
            if version is None:
                _MISSING_FILES[version_id] = {"gone": True}
                continue
            model_id = version.get("modelId")
            model_type = (version.get("model") or {}).get("type")
            model_name = (version.get("model") or {}).get("name")
        if version is None:
            # What a Download fetches in its place - the model's newest
            # published (#463), not Civitai's first - said before the press
            # (#205, #372), from the payload in hand; newer_if_gone
            # (api/civitai.py) takes the same.
            newest = None
            for listed in newest_first(model.get("modelVersions"))[:1]:
                listed_files = listed.get("files") or []
                picked = listed_files[pick_file_index(listed_files)] if listed_files else {}
                newest = {"version_id": listed.get("id"), "version_name": listed.get("name"),
                          "file_stem": os.path.splitext(picked.get("name") or "")[0] or None,
                          **({"size_kb": picked["sizeKB"]} if picked.get("sizeKB") is not None else {})}
            _MISSING_FILES[version_id] = {"version_gone": True, "model_id": model_id,
                                          "name": model_name, "file_type": model_type, "newest": newest}
            continue
        files = version.get("files") or []
        chosen = files[pick_file_index(files)] if files else {}
        hashes = {str(k).lower(): str(v) for k, v in (chosen.get("hashes") or {}).items() if v}
        _MISSING_FILES[version_id] = {
            "file_stem": os.path.splitext(chosen.get("name") or "")[0] or None,
            "file_type": model_type, "model_id": model_id,
            "name": model_name, "version_name": version.get("name"),
            # What the Resources dialog's list suggests by (#377): the same
            # base model first in its family's tab; and a checkpoint's row says it (#439).
            "base_model": version.get("baseModel") or None,
            # Its SHA-256, else its AutoV2: what the library's own file is
            # matched by (#304).
            "file_hash": hashes.get("sha256") or hashes.get("autov2"),
            # The default file's size, and every file's size and hashes: a row
            # named by its image's file hash says that file's size (#379).
            "size_kb": chosen.get("sizeKB"),
            "files": [{"sizeKB": f.get("sizeKB"), "hashes": dict(f.get("hashes") or {})} for f in files],
        }

    # What a sync read from the library's checkpoint of each version, which is
    # what the list's tabs go by (#439): read with no preset, it is under no
    # family's tab. Asked each time, as a file can come after Civitai's answer;
    # an id past SQLite's largest integer would fail the whole answer.
    read: Dict[str, Optional[str]] = {}
    for row in db.versions_named_by([v for v in model_of if v < 2 ** 63], []):
        if row.get("file_type") == "Checkpoint":
            read[str(row["id"])] = read.get(str(row["id"])) or row.get("architecture")

    # Read once each: another request may drop one between asking and reading.
    answers = {str(v): _MISSING_FILES.get(v) for v in model_of}
    # A deleted version's newest the library holds here stands in before any
    # press (#402): looked up at each answer, as a file comes and goes after
    # Civitai's, and added to a copy - the kept answer never holds it.
    newest_ids = {int(a["newest"]["version_id"]) for a in answers.values()
                  if a and a.get("version_gone") and (a.get("newest") or {}).get("version_id")}
    held = held_newest(db, sorted(newest_ids)) if newest_ids else {}
    for key, answer in answers.items():
        if answer and answer.get("version_gone") and (answer.get("newest") or {}).get("version_id"):
            here = held.get(int(answer["newest"]["version_id"]))
            if here:
                answers[key] = {**answer, "newest": {**answer["newest"], **here}}
    for key, answer in answers.items():
        if not answer:
            continue
        # The hash is the server's, to match by; the page gets what it found.
        same = same_file(db, answer["file_hash"]) \
            if answer.get("file_type") == "Checkpoint" and answer.get("file_hash") else None
        # The library holding the version asked about is its own file, not one under another model.
        if same and str(same.get("version_id")) == key:
            same = None
        family = read[key] if key in read else preset_for_base_model(answer.get("base_model"))
        # The size of the file the item's hash names, else the default's; a
        # file named whose size Civitai did not give has none, never another's.
        size = answer.get("size_kb")
        if hash_of.get(key) and answer.get("files"):
            named = file_matching(answer["files"], hash_of[key])
            if named is not None:
                size = named.get("sizeKB")
        answers[key] = {**{k: v for k, v in answer.items() if k not in ("file_hash", "files", "size_kb")},
                        **({"size_kb": size} if size is not None else {}),
                        **({"same_file": same} if same else {}), **({"family": family} if family else {})}
    return {"versions": {v: answer for v, answer in answers.items() if answer is not None},
            "hashes": by_hash}
