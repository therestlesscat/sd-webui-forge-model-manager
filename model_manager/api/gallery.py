"""
The Civitai Images tab's endpoints (#209, #283): the Civitai images stored for the
models in the library, in an order a seed picks, one by one or in groups, one
or two deep, and searched by their prompts.

The seed is kept in schema_info, as `gallery_seed`: shared by two WebUIs that
share the database, and made the first time it is asked for. The images'
order is the database's (db/gallery_ops.py); the groups' order is worked out
here, each group scored from the seed and the group itself, as SQLite cannot
hash a name. A grouping's list is kept in memory until its images change,
so a scroll does not pay for it again: 270 to 910 ms on 119,731 images.
"""
import asyncio
import hashlib
import json
import queue
import random
import threading
import time
from typing import Any, AsyncIterator, Callable, Dict, List, Optional, Tuple

from fastapi import FastAPI, Form
from fastapi.responses import JSONResponse, Response, StreamingResponse

from ..db import get_models_db
from ..db.gallery_ops import GROUPINGS, MEDIA, NUMBER_KEYS, ORDERS, SHUFFLED, Scope
from ..db.query import COMMERCIAL_NONE, COMMERCIAL_UNKNOWN
from ..db.images_ops import UnreadableRecord, resource_rows
from ..gallery import (IMAGES_PER_REQUEST, NSFW, SAFE, gallery_page_size, mm_images_page_size, nsfw_mode,
                       nsfw_shown)
from ..model_dirs import held_here
from ..nsfw import LEVEL_PICKS, stamp_levels, user_level
from ..send import _name_key, stamp_readings
from ..comfy_graph import fill_images
from ..console import say, say_failure
from ..civitai import period_starts, random_images
from ..civitai.client import CivitaiAuthError, CivitaiClient, CivitaiRateLimitError, telling
from ..civitai.prompt_filter import resolve_images
from . import levels
from .common import failed, gate
from .images import civitai_has_more, download_more, gallery_switches

SEED_KEY = "gallery_seed"
# Civitai mode's own seed (#481), beside Library mode's: its draw's, 1 to random_images.MOST_SEED.
CIVITAI_SEED_KEY = "gallery_civitai_seed"
# The Generations tab's own seed (#478), for its Shuffled order, apart from both.
GENERATIONS_SEED_KEY = "generations_seed"
MAX_SEED = 2 ** 31 - 1
# How many images a group's tile shows.
PREVIEWS = 4
# Group lists kept: one per grouping, seed and switch is plenty.
_KEPT = 8
# What an image's ⋯ menu offers of its resources, as the Generations tab's (#298).
MENU_ROLES = ("checkpoint", "lora")
# Version ids asked for at a time: the older SQLite takes 999 values a statement.
_CHUNK = 500
# The Commercial use filter's values (#444): Civitai's permissions, none, or no value.
COMMERCIAL = (COMMERCIAL_NONE, "Image", "RentCivit", "Rent", "Sell", "SellMerge", COMMERCIAL_UNKNOWN)

# How often a draw's lines look for the next one (draw_lines).
DRAW_LOOK_SECONDS = 0.05

_lock = threading.Lock()
_groups_kept: Dict[Tuple[Any, ...], List[Dict[str, Any]]] = {}


def _seed_place(civitai: bool, generations: bool) -> Tuple[str, int]:
    """Where a seed is kept, and its highest: Library mode's, Civitai mode's (#481) or the Generations tab's (#478)."""
    if generations:
        return GENERATIONS_SEED_KEY, MAX_SEED
    return (CIVITAI_SEED_KEY, random_images.MOST_SEED) if civitai else (SEED_KEY, MAX_SEED)


def gallery_seed(db, civitai: bool = False, generations: bool = False) -> int:
    """
    The seed kept, or a new one, kept, if there is none or it cannot be read:
    Library mode's, Civitai mode's (#481), or the Generations tab's (#478).
    """
    key, most = _seed_place(civitai, generations)
    try:
        seed = int(db.get_info(key))
        if 1 <= seed <= most:
            return seed
    except (TypeError, ValueError):
        pass
    return keep_seed(db, random.randint(1, most), civitai, generations)


def keep_seed(db, seed: int, civitai: bool = False, generations: bool = False) -> int:
    """Keep `seed`, held to 1 .. MAX_SEED - Civitai mode's to 1 .. random_images.MOST_SEED."""
    key, most = _seed_place(civitai, generations)
    seed = min(max(int(seed), 1), most)
    db.set_info(key, str(seed))
    return seed


def group_rank(seed: int, group: str, key: Any) -> bytes:
    """
    A group's place, from the seed and the group itself. Placed by its
    lowest-scoring image, a group of 45,389 images came first over one of 11
    for almost every seed (#209).
    """
    return hashlib.blake2b(f"{seed}:{group}:{key}".encode("utf-8"), digest_size=8).digest()


def ordered_groups(seed: int, group: str, scope: Scope, level, signature: Tuple[Any, ...]) -> List[Dict[str, Any]]:
    """
    A grouping's groups within a level (read by `level`), in the seed's order
    - or, under another order (#444), each placed by its first image under it,
    as the level hands them - kept until the images change: until
    `signature`, read before the level, does. Read after it, a list made
    before images were added or judged again was kept under the signature of
    the store with them (#434).
    """
    # Every part of the scope, by hand: a request differing only in one left
    # out would be answered with the groups kept for another.
    kept = (group, seed, nsfw_mode(scope.nsfw), tuple(scope.words), tuple(scope.opened), tuple(scope.images),
            tuple(scope.versions), tuple(scope.models), scope.samplers, scope.schedulers,
            None if scope.levels is None else tuple(scope.levels), scope.mine_hidden, scope.filters(), scope.order,
            signature)
    with _lock:
        if kept in _groups_kept:
            return _groups_kept[kept]
    groups = level.groups(group)
    if scope.order == SHUFFLED:
        groups.sort(key=lambda g: (group_rank(seed, group, g["key"]), str(g["key"])))
    with _lock:
        if len(_groups_kept) >= _KEPT:
            _groups_kept.pop(next(iter(_groups_kept)))
        _groups_kept[kept] = groups
    return groups


def _held_files(db, version_ids) -> Dict[int, str]:
    """
    Each version's file, as Send takes one - a file this WebUI loads first,
    else any - for the versions the library holds. Asked 500 ids at a time:
    the older SQLite takes 999 values a statement, and one image can name
    hundreds of LoRAs (#298).
    """
    wanted = sorted({version_id for version_id in version_ids if version_id is not None})
    chosen: Dict[int, str] = {}
    for start in range(0, len(wanted), _CHUNK):
        for row in db.library_files(version_ids=wanted[start:start + _CHUNK]):
            version_id, path = row.get("version_id"), row.get("file_path")
            if version_id is None or not path:
                continue
            if version_id not in chosen or (held_here(path) and not held_here(chosen[version_id])):
                chosen[version_id] = path
    return chosen


def _library_entries(db, version_ids) -> Dict[int, Dict[str, Any]]:
    """
    Each version's file, as Send needs it, with what the file is: Send sets
    Forge up for the gallery's file as it does from a model's gallery.
    """
    entries = {}
    for version_id, path in _held_files(db, version_ids).items():
        entries[version_id] = db.get_version(path) or {"file_path": path}
    return entries


def _menu_resources(image: Dict[str, Any], own: Optional[int]) -> List[tuple]:
    """
    What an image's ⋯ menu offers (#298): each checkpoint and LoRA its record
    names, in the record's order, by the rule that fills image_resources -
    each version once, and not the version whose gallery the image is of,
    which the tile's Model button opens already.
    """
    seen = set()
    rows = []
    for row in resource_rows(image):
        version_id = row[4]
        if row[1] not in MENU_ROLES or version_id is None or version_id == own or version_id in seen:
            continue
        seen.add(version_id)
        rows.append(row)
    return rows


def image_menu(db, image_id: int, version_id: int) -> Optional[List[Dict[str, Any]]]:
    """
    An image's ⋯ menu items, read when ⋯ is pressed (#298): each resource
    with the file the library holds of it - None when it holds none. None
    for an image no longer stored under that version.
    """
    found = db.gallery_images([(image_id, version_id)])
    if not found:
        return None
    resources = _menu_resources(found[0]["image"], version_id)
    files = _held_files(db, [row[4] for row in resources])
    return [{"role": role, "type": kind, "model_id": model_id, "version_id": version,
             "name": name or "", "version_name": version_name or "", "file_path": files.get(version)}
            for _, role, kind, model_id, version, _, name, version_name in resources]


def image_tiles(db, keys) -> List[Dict[str, Any]]:
    """
    The tiles of images: each image, stamped, with its model and version for
    Send, and whether it has a ⋯ menu - its items are asked for when pressed.
    """
    found = db.gallery_images(keys)
    files = _library_entries(db, {entry["version_id"] for entry in found})
    # Judged by Civitai's data, your rating first (#361), then filled from
    # its graph to show (#232).
    images = [entry["image"] for entry in found]
    ratings = db.image_ratings([image.get("id") for image in images])
    stamp_readings(fill_images(stamp_levels(images, ratings=ratings)))
    tiles = []
    for entry in found:
        file = files.get(entry["version_id"]) or {}
        file_type = file.get("file_type")
        tiles.append({
            "kind": "image",
            "image": entry["image"],
            "model": {"id": entry["model_id"], "name": entry["model_name"] or "",
                      "civitai_type": entry["model_type"], "model_type": file_type or entry["model_type"],
                      "base_model": entry["base_model"]},
            "version": {"id": entry["version_id"], "name": entry["version_name"] or "",
                        "file_path": file.get("file_path"), "file_type": file_type,
                        "base_model": entry["base_model"]},
            "menu": bool(_menu_resources(entry["image"], entry["version_id"])),
        })
    return tiles


def group_id(key: Any) -> str:
    """
    A group as a request names it: its key after a "v", so a group whose key
    is empty - no LoRAs, no base model - is a group still, where an empty
    in_group means none is opened. As the Generations tab names its groups.
    """
    return f"v{'' if key is None else key}"


def group_key(grouping: str, text: str) -> Any:
    """The key a group id names (group_id): a number for a model or a prompt; None for no group."""
    if not str(text).startswith("v"):
        return None
    value = str(text)[1:]
    if grouping in NUMBER_KEYS:
        try:
            return int(value)
        except ValueError:
            return None
    return value


def _lora_name(key: str, images: List[Dict[str, Any]]) -> str:
    """A LoRA group's name: its LoRAs as one of its images lists them, by name and version."""
    wanted = {part for part in str(key or "").split(",") if part}
    for image in images:
        meta = image.get("meta") if isinstance(image.get("meta"), dict) else {}
        names = {}
        for entry in meta.get("civitaiResources") or []:
            if isinstance(entry, dict) and str(entry.get("modelVersionId")) in wanted:
                name = " ".join(str(x) for x in (entry.get("name"), entry.get("modelVersionName")) if x)
                names[str(entry.get("modelVersionId"))] = name or str(entry.get("modelVersionId"))
        if len(names) == len(wanted):
            return ", ".join(sorted(names.values(), key=str.lower))
    return ", ".join(sorted(wanted))


def level_picks(levels: str, mine_hidden: str) -> Optional[Tuple[List[int], bool]]:
    """
    The level filter's picks as a request sends them (#440): `levels`, the
    levels picked, comma-joined (nsfw.LEVEL_PICKS), and `mine_hidden`, 1
    where Hidden is picked. None where neither is given: the mode decides.
    Raises ValueError on anything else, a filter with nothing picked
    included: the page keeps the last pick.
    """
    if not levels and mine_hidden in ("", "0"):
        return None
    if mine_hidden not in ("", "0", "1"):
        raise ValueError("Hidden is 1 or 0")
    picked = [int(part) for part in levels.split(",") if part.strip()] if levels else []
    if any(level not in LEVEL_PICKS for level in picked):
        raise ValueError("A level is one of " + ", ".join(str(level) for level in LEVEL_PICKS))
    if not picked and mine_hidden != "1":
        raise ValueError("Pick a level, or Hidden")
    return sorted(set(picked)), mine_hidden == "1"


def filter_picks(base_models: str = "", commercial: str = "", types: str = "",
                 media: str = "", model_ids: str = "") -> Dict[str, List[Any]]:
    """
    The Filters menu's picks as a request sends them (#444): each a JSON list
    of strings - a base model or a type as Group by groups by it, "" for
    none; a commercial use of COMMERCIAL; a kind of MEDIA - or, `model_ids`,
    of the ids of the models picked by name: any of which lets an image
    through. Missing or empty, no filter. Raises ValueError on anything else.
    """
    picked = {}
    for name, text, allowed in (("base_models", base_models, None), ("commercial", commercial, COMMERCIAL),
                                ("types", types, None), ("media", media, MEDIA)):
        try:
            values = json.loads(text) if text else []
        except ValueError:
            raise ValueError(f"{name} is a JSON list") from None
        if not isinstance(values, list) or not all(isinstance(value, str) for value in values):
            raise ValueError(f"{name} is a JSON list of text")
        if allowed is not None and any(value not in allowed for value in values):
            raise ValueError(f"{name} holds only " + ", ".join(allowed))
        picked[name] = values
    # The models picked in the typed box: a JSON list of their ids.
    try:
        ids = json.loads(model_ids) if model_ids else []
    except ValueError:
        raise ValueError("model_ids is a JSON list") from None
    if not isinstance(ids, list) or not all(isinstance(i, int) and not isinstance(i, bool) for i in ids):
        raise ValueError("model_ids is a JSON list of model ids")
    picked["model_ids"] = ids
    return picked


def _as_written(names: List[str], given: Callable) -> Optional[Tuple[str, ...]]:
    """The names searched for as the images write them, among `given()`: compared
    as the settings' list of missing names compares them (#507). None for none."""
    keys = {_name_key(name) for name in names}
    return tuple(sorted(name for name in given() if _name_key(name) in keys)) if keys else None


def _level_scope(db, nsfw: Any, group: str, in_group: str, in_subgroup: str, search: str,
                 picks: Optional[Tuple[List[int], bool]] = None,
                 filters: Optional[Dict[str, List[str]]] = None, order: str = SHUFFLED) -> Tuple[Scope, Optional[str]]:
    """
    A level as a request names it: its scope - the search's images, inside
    the groups opened, through the NSFW switch's mode or the level filter's
    picks, and the Filters menu's (filter_picks), in its order (ORDERS) -
    and the grouping its tiles are, or None where they are images.
    """
    chain = levels.grouping_chain(group, GROUPINGS)
    terms = levels.search_terms(search, tasks=False)
    opened = []
    for grouping, text in zip(chain, (in_group, in_subgroup)):
        if text == "":
            break
        opened.append((grouping, group_key(grouping, text)))
    scope = Scope(nsfw_mode(nsfw), terms.words, opened, images=terms.images,
                  versions=terms.versions, models=terms.models,
                  samplers=_as_written(terms.samplers, db.image_samplers),
                  schedulers=_as_written(terms.schedulers, db.image_schedule_types),
                  levels=picks[0] if picks else None, mine_hidden=bool(picks and picks[1]), **(filters or {}),
                  order=order)
    return scope, (chain[len(opened)] if len(opened) < len(chain) else None)


def versions_with_more(db, scope: Scope) -> List[Dict[str, Any]]:
    """The versions a search names that may have images on Civitai not stored yet (#502), by Load More's own rule."""
    return [version for version in db.gallery_searched_versions(scope) if civitai_has_more(version)]


def browse_page(db, seed: int, nsfw: Any, page: int, group: str = "",
                in_group: str = "", in_subgroup: str = "", search: str = "", removed: int = 0,
                picks: Optional[Tuple[List[int], bool]] = None,
                filters: Optional[Dict[str, List[str]]] = None, order: str = SHUFFLED) -> Dict[str, Any]:
    """
    Part `page` of a level: every image, a grouping's groups, or one group's
    images - one or two groupings deep, only what the search finds, in the
    seed's order or `order`'s (ORDERS, #444). With what the banner counts,
    whether there is more, and `on_civitai`: how many of the versions the
    search names may have more on Civitai (#502). At a level of images,
    `removed` is how many tiles the page took off since the level's first
    part, rated where the NSFW switch hides them (#361): every image after
    each moved up a place, so the part starts as many places earlier, or the
    one moved into the part before would never show. A grouping's tiles are
    never taken off: nothing is rated there.
    """
    size = gallery_page_size()
    page = max(int(page or 1), 1)
    offset = (page - 1) * size
    scope, grouping = _level_scope(db, nsfw, group, in_group, in_subgroup, search, picks, filters, order)
    # Before the level: what is kept is worked out again when it changed since.
    signature = db.gallery_signature(scope.order) if grouping else ()
    # The level read once, its counts and its page or groups from it (#283).
    with db.gallery_level(seed, scope) as read:
        counts = read.counts()
        if grouping:
            groups = ordered_groups(seed, grouping, scope, read, signature)
        else:
            keys = read.image_keys(max(offset - max(int(removed or 0), 0), 0), size + 1)

    on_civitai = len(versions_with_more(db, scope))
    if grouping:
        level = groups[offset:offset + size]
        previews = image_tiles(db, [pair for g in level for pair in g["previews"]])
        by_key = {}
        for tile in previews:
            by_key.setdefault((tile["image"]["id"], tile["version"]["id"]), tile)
        names = db.gallery_prompt_names([g["key"] for g in level]) if grouping == "prompt" else {}
        tiles = []
        for g in level:
            images = [by_key[pair]["image"] for pair in g["previews"] if pair in by_key]
            name = (names.get(g["key"], "") if grouping == "prompt"
                    else _lora_name(g["key"], images) if grouping == "loras" else g["name"])
            tiles.append({
                "kind": "group",
                "group": {"key": group_id(g["key"]), "value": name, "by": grouping, "count": g["count"]},
                "images": images,
                "matching_count": g["shown"] if picks else nsfw_shown(g["count"], g["nsfw"], nsfw),
            })
        return {"seed": seed, "tiles": tiles, "more": offset + size < len(groups), "on_civitai": on_civitai,
                "state": _state(counts, nsfw, picks), "scope": {"count": _visible(counts), "groups": len(groups)}}

    # The level's count is what it shows, as its group's tile says it.
    return {"seed": seed, "tiles": image_tiles(db, keys[:size]), "more": len(keys) > size, "on_civitai": on_civitai,
            "state": _state(counts, nsfw, picks), "scope": {"count": _shown(counts, nsfw)}}


def rated_tile(db, seed: int, nsfw: Any, image_id: int, group: str = "",
               in_group: str = "", in_subgroup: str = "", search: str = "",
               picks: Optional[Tuple[List[int], bool]] = None,
               filters: Optional[Dict[str, List[str]]] = None) -> Dict[str, Any]:
    """
    A rated or hidden image's tile, as its level of images now draws it
    (#361, #440) - None where it is not shown now, by the NSFW switch or as
    hidden by you - with what the banner and the path count, as a part of
    the level says them: the page puts that one tile in its place, or takes
    it away, as the Generations tab does (#239). And the image itself as it
    is now, shown or not, where the level holds it: the viewer keeps showing
    it until it moves on (#440's decision 8). At a grouping's level, where
    nothing is rated - a group's tile has no row, and the viewer opens only
    from an image's - no tile: the page asks the level again. Its level is
    filled by the seed's score whatever the page's order (#444): it finds one
    image, which no order changes.
    """
    scope, grouping = _level_scope(db, nsfw, group, in_group, in_subgroup, search, picks, filters)
    with db.gallery_level(seed, scope) as read:
        counts = read.counts()
        found = None if grouping else read.find(image_id)
    answer = {"state": _state(counts, nsfw, picks)}
    if grouping:
        return {**answer, "scope": {"count": _visible(counts)}}
    drawn = image_tiles(db, [found[0]]) if found else []
    if drawn:
        answer["image"] = drawn[0]["image"]
    return {**answer, "tile": drawn[0] if drawn and found[1] else None, "scope": {"count": _shown(counts, nsfw)}}


def _visible(counts: Dict[str, int]) -> int:
    """A level's images but those you hid (#440): what every count but "stored" is taken over."""
    return counts["total"] - counts.get("hidden_mine", 0)


def _shown(counts: Dict[str, int], nsfw: Any) -> int:
    """What a level shows: its images not hidden by you, through the NSFW
    switch's mode - or what the level filter's picks show, where it is on."""
    return counts["shown"] if "shown" in counts else nsfw_shown(_visible(counts), counts["nsfw"], nsfw)


def _state(counts: Dict[str, int], nsfw: Any, picks: Optional[Tuple[List[int], bool]] = None) -> Dict[str, Any]:
    """
    What the banner counts, in the meanings every gallery's switch keeps
    (gallery.switch_counts). `total` is every image stored, hidden by you
    or not, and `hidden_mine` those you hid, said once: the rest is taken
    over the images not hidden, so stored = what matches + each clause.
    With the level filter on (#440), what matches is what the picks show -
    the images you hid among it where Hidden is picked - `hidden_levels`
    those of the rest the picks leave out, and `level_counts` each pick's
    own number: the images of its level not hidden. Hidden picked, the
    images you hid are among what matches, and said in no clause.
    """
    if picks is not None:
        visible, mine = _visible(counts), counts.get("hidden_mine", 0)
        shown = counts.get("shown", 0)
        return {"total": counts["total"], "filtered": shown,
                "hidden_nsfw": 0, "hidden_safe": 0,
                "hidden_levels": visible - (shown - (mine if picks[1] else 0)),
                "nsfw_count": counts["nsfw"], "safe_count": visible - counts["nsfw"],
                "hidden_mine": mine, "level_counts": {str(k): v for k, v in counts.get("levels", {}).items()},
                "levels": picks[0], "mine_hidden": picks[1]}
    mode = nsfw_mode(nsfw)
    visible, explicit = _visible(counts), counts["nsfw"]
    shown = nsfw_shown(visible, explicit, mode)
    return {"total": counts["total"], "filtered": shown,
            "hidden_nsfw": visible - shown if mode == SAFE else 0,
            "hidden_safe": visible - shown if mode == NSFW else 0,
            "nsfw_count": explicit, "safe_count": visible - explicit,
            "hidden_mine": counts.get("hidden_mine", 0)}


def more_from_civitai(stop: threading.Event, send: Callable[[Dict[str, Any]], None], db, nsfw: Any,
                      group: str = "", in_group: str = "", in_subgroup: str = "", search: str = "",
                      picks: Optional[Tuple[List[int], bool]] = None,
                      filters: Optional[Dict[str, List[str]]] = None, order: str = SHUFFLED) -> Dict[str, Any]:
    """
    One press of Load more from Civitai (#502): for each version the search
    names that has more, as many images as Load More adds in the Model
    Manager (Civitai images per page, read once), fetched and stored as Load
    More stores them - 100 at a time, the most Civitai gives to one request.
    The version asked longest ago goes first. `stop` is looked at before
    each batch: one being fetched as the page drops the press is finished,
    and stored.

    Sends a line as a version's turn comes, its number and of how many; and
    one for each batch stored: the counts so far, what the banner counts, how
    many versions still have more and, where the level is of images, the
    tiles it shows of the batch in its order - one may be in the grid
    already, through its resources.

    Civitai's 429 ends the press with its wait, never sat out; so does a
    refused key. One version refused (403), or failing otherwise, is passed
    over. A 429 only the resources' lookup meets ends nothing: those images
    keep their resources unnamed, as Load More leaves them.

    Returns:
        came, shown: how many images came, each counted once, and how many
            of them this level shows - in its groups, where it is of groups;
        ended: "", "rate" - with `wait`, Civitai's seconds or None - or
            "refused"; and `error`, why;
        failed: why each version passed over failed;
        on_civitai: how many versions have more now.
    """
    scope, grouping = _level_scope(db, nsfw, group, in_group, in_subgroup, search, picks, filters, order)
    seed = gallery_seed(db)
    versions = versions_with_more(db, scope)
    count = mm_images_page_size()
    sizes = [min(IMAGES_PER_REQUEST, count - start) for start in range(0, count, IMAGES_PER_REQUEST)]
    came, shown, failed = set(), set(), []
    answer: Dict[str, Any] = {"success": True, "ended": "", "wait": None, "error": ""}
    client = CivitaiClient.from_settings()
    client.wait_on_rate_limit = False
    try:
        for number, version in enumerate(versions, 1):
            send({"type": "version", "number": number, "of": len(versions)})
            try:
                for size in sizes:
                    row = db.get_version_by_id(version["id"])
                    if stop.is_set() or not civitai_has_more(row):
                        break
                    fresh = {image.get("id") for image in download_more(db, row, client, size)["images"]} - {None}
                    came |= fresh
                    with db.gallery_level(seed, scope) as read:
                        counts, keys = read.counts(), read.shown_among(fresh)
                    shown.update(image_id for image_id, _ in keys)
                    line = {"type": "images", "came": len(came), "shown": len(shown),
                            "state": _state(counts, nsfw, picks), "on_civitai": len(versions_with_more(db, scope))}
                    if not grouping:
                        line.update(tiles=image_tiles(db, keys), scope={"count": _shown(counts, nsfw)})
                    send(line)
            except Exception as e:  # noqa: BLE001 - one version's failure is not the others'
                say(f"Loading more images of version {version['id']} failed: {e}")
                if isinstance(e, CivitaiRateLimitError):
                    answer.update(ended="rate", wait=e.retry_after, error=str(e))
                    break
                if isinstance(e, CivitaiAuthError) and e.status == 401:
                    answer.update(ended="refused", error=str(e))
                    break
                failed.append(str(e))
    finally:
        client.close()
    return {**answer, "came": len(came), "shown": len(shown), "failed": failed,
            "on_civitai": len(versions_with_more(db, scope))}


def draw_part(stop: threading.Event, seed: int, place: int, count: int, nsfw: Any,
              picks: Optional[List[int]], base_models: List[str], media: List[str],
              hide_promptless: bool, clock: Callable[[], float] = time.monotonic,
              send: Optional[Callable[[Dict[str, Any]], None]] = None, days: int = 0) -> Dict[str, Any]:
    """
    One part of Civitai mode's draw (#481, civitai/random_images.py): the
    images the seed's next ids bring that the switches show - under a period,
    only ids from its start (#485, civitai/period_starts.py) - at least `count`
    of them unless it had to stop, stamped as a model's live gallery is - with
    no rating, as Civitai mode reads nothing of the library. Their resources
    are not filled: no request of the draw's goes on them; Send, which fetches
    the image again, fills it and hands the list back (#481's follow-up).
    Nothing is stored. With `send`, each batch's images go as they are found,
    in a line of their own with the part's counts so far, and the answer
    holds none of them; without it, the answer holds them all.
    """
    client = CivitaiClient.from_settings()
    client.wait_on_rate_limit = False
    try:
        part = random_images.Part(client, seed, place, count, nsfw=nsfw, picks=picks,
                                  base_models=base_models, media=media[0] if len(media) == 1 else "",
                                  hide_promptless=hide_promptless, clock=clock, days=days,
                                  start_for=period_starts.start_for if days else None)
        def found(batch: List[Dict[str, Any]]) -> None:
            # A part the page dropped sends nothing more.
            if stop.is_set():
                return
            send({"type": "images", "draw": part.summary(),
                  "images": stamp_readings(fill_images(stamp_levels(resolve_images(batch), filled=True)))})

        part.run(stop, on_batch=found if send else None)
        if part.ended == "stopped":
            # The page dropped it: nothing more is asked of Civitai for it.
            return {"success": True, "images": [], "draw": part.summary(), "ended": ""}
        # A 429 is no failure: the draw goes on after Civitai's wait, which the summary says.
        if not part.images and part.ended in ("refused", "error"):
            return {"success": False, "error": random_images.ended_text(part), "draw": part.summary()}
        images = [] if send else stamp_readings(fill_images(stamp_levels(resolve_images(part.images), filled=True)))
        return {"success": True, "images": images, "draw": part.summary(),
                "ended": random_images.ended_text(part)}
    finally:
        client.close()


def draw_lines(work: Callable[[threading.Event, Callable[[Dict[str, Any]], None]], Any],
               what: str = "Civitai draw") -> AsyncIterator[str]:
    """
    `work` on a thread of its own, its waits and counts as status lines, the
    lines it sends itself (`send`: a part's images as they are found, #481's
    follow-up), then its answer - the lines streams_status sends
    (api/common.py), so the page reads them alike. Each is made into its
    text on the worker thread, as it is sent: a dict changed after it was
    sent cannot change its line. When the page drops the request the stream
    is cancelled, and its end sets the stop flag `work` is handed: a part the
    page dropped stops at its next batch. A generator read on a worker
    thread, as streams_status reads its lines, is never closed when the
    browser hangs up - on a real server its work ran on, probed - so these
    lines are read here, waiting a moment between looks. `what` the work is,
    for the console, where it fails: Load more from Civitai streams here too.
    """
    events: "queue.Queue" = queue.Queue()
    stop = threading.Event()

    def put(event: Dict[str, Any], last: bool = False) -> None:
        events.put((json.dumps(event) + "\n", last))

    def run():
        with telling(lambda said: put({"type": "status", **said})):
            try:
                reply = work(stop, put)
            except Exception as e:
                reply = failed(e, what)
        try:
            put({"type": "result", "result": json.loads(reply.body) if isinstance(reply, Response) else reply},
                last=True)
        except Exception as e:  # noqa: BLE001 - an answer that cannot be a line still ends the stream
            put({"type": "result", "result": json.loads(failed(e, what).body)}, last=True)

    async def lines():
        threading.Thread(target=run, daemon=True, name="mm-civitai-draw").start()
        try:
            while True:
                try:
                    line, last = events.get_nowait()
                except queue.Empty:
                    await asyncio.sleep(DRAW_LOOK_SECONDS)
                    continue
                yield line
                if last:
                    return
        finally:
            stop.set()

    return lines()


def draw_stream(work: Callable[[threading.Event, Callable[[Dict[str, Any]], None]], Any],
                what: str = "Civitai draw") -> StreamingResponse:
    """draw_lines() as the answer, unbuffered: proxies would otherwise hold the lines back."""
    return StreamingResponse(draw_lines(work, what), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


def register(app: FastAPI) -> None:
    """Register the Civitai Images tab's endpoints."""

    @app.get("/model-manager/gallery/draw")
    @gate("gallery")
    def get_gallery_draw(seed: int = 0, place: int = 0, count: int = 20, nsfw_images: Optional[str] = None,
                         levels: str = "", base_models: str = "", media: str = "",
                         hide_promptless_images: bool = False, days: int = 0):
        """
        A part of Civitai mode's draw (#481): images from all of Civitai - or,
        with `days`, those posted in that period (#485) - at random by `seed`,
        from `place` in its sequence (0 for the first part),
        until `count` are shown - as many as fill the page's view - or the
        part has to stop. Streamed: status lines between batches, then the
        answer, whose `draw.place` is where the next part starts.

        Args:
            nsfw_images: the NSFW switch's mode (gallery.NSFW_MODES).
            levels: the level filter's picks, comma-joined, PG to XXX alone;
                given, they decide in place of the mode.
            base_models, media: Filters' picks, each a JSON list, as browse takes them.
            days: the Uploaded menu's period: 0 (All time), 30, 91, 182, 365, 548 or 730.
        """
        try:
            if days and days not in period_starts.PERIODS:
                raise ValueError("days is one of 0, " + ", ".join(str(d) for d in period_starts.PERIODS))
            picked = [int(part) for part in levels.split(",") if part.strip()] if levels else []
            if any(level not in random_images.PICKS for level in picked):
                raise ValueError("A level is one of " + ", ".join(str(level) for level in random_images.PICKS))
            filters = filter_picks(base_models=base_models, media=media)
            if not 1 <= count <= 500:
                raise ValueError("count is 1 to 500")
            # None asked: Civitai mode's seed as kept (#481), made the first time.
            seed = seed or gallery_seed(get_models_db(), civitai=True)
            random_images.start_of(seed)
            # The mode the page sends, or until it has, as the settings start every gallery's.
            nsfw, _ = gallery_switches(nsfw_images, None)
        except ValueError as e:
            return JSONResponse({"success": False, "error": str(e)}, status_code=400)
        return draw_stream(lambda stop, send: draw_part(stop, seed, place, count, nsfw, picked or None,
                                                        [b for b in filters["base_models"] if b],
                                                        filters["media"], hide_promptless_images, send=send,
                                                        days=days))

    @app.get("/model-manager/gallery/browse")
    @gate("gallery")
    def get_gallery_page(page: int = 1, group: str = "", in_group: str = "", in_subgroup: str = "",
                         search: str = "", nsfw_images: Optional[str] = None, removed: int = 0,
                         levels: str = "", mine_hidden: str = "", base_models: str = "",
                         commercial: str = "", types: str = "", media: str = "", order: str = "",
                         model_ids: str = ""):
        """
        Part `page` of a level of the Civitai Images tab, in the seed's order, through
        the NSFW switch's mode (gallery.NSFW_MODES) - which starts as the Model
        Manager gallery's setting says, as every gallery of Civitai's images does.

        Args:
            group: what the images are grouped by (db/gallery_ops.GROUPINGS), one
                grouping or two, as "model>day"; or none.
            in_group: the group opened, by its id (group_id); in_subgroup, the
                group opened inside it, when grouped two deep.
            search: the words an image's prompt or negative prompt must hold.
            removed: the tiles the page took off since the level's first part (browse_page).
            levels, mine_hidden: the level filter's picks (#440, level_picks): given,
                they decide what is shown in place of the mode.
            base_models, commercial, types, media, model_ids: the Filters menu's
                picks (#444, filter_picks), each a JSON list.
            order: the Order menu's (#444, db/gallery_ops.ORDERS); none, Shuffled -
                the seed's order.
        """
        try:
            try:
                picks = level_picks(levels, mine_hidden)
                filters = filter_picks(base_models, commercial, types, media, model_ids)
                if order and order not in ORDERS:
                    raise ValueError("order is one of " + ", ".join(ORDERS))
            except ValueError as e:
                return JSONResponse({"success": False, "error": str(e)}, status_code=400)
            db = get_models_db()
            nsfw, _ = gallery_switches(nsfw_images, None)
            return JSONResponse({"success": True, **browse_page(
                db, gallery_seed(db), nsfw, page, group, in_group, in_subgroup, search, removed, picks,
                filters, order or SHUFFLED)})
        except Exception as e:
            return failed(e, "Gallery page error")

    @app.get("/model-manager/gallery/filters")
    @gate("gallery")
    def get_gallery_filters():
        """
        What the Filters menu lists (#444): the base models and the types of the
        versions the library has a file of, as Group by groups by them. The
        Model Manager's /model-manager/filters is that tab's, and refused
        while it is off.
        """
        try:
            return JSONResponse({"success": True, **get_models_db().gallery_filter_lists(),
                                 "commercial": list(COMMERCIAL), "media": list(MEDIA)})
        except Exception as e:
            return failed(e, "Gallery filters error")

    @app.get("/model-manager/gallery/models")
    @gate("gallery")
    def get_gallery_models(search: str = ""):
        """
        The Filters menu's typed box (#444): the library's models whose name
        holds `search`, by name, the first 50 - each with its id, which
        browse and rate take as model_ids.
        """
        try:
            return JSONResponse({"success": True, "models": get_models_db().gallery_models_named(search)})
        except Exception as e:
            return failed(e, "Gallery models error")

    @app.get("/model-manager/gallery/menu")
    @gate("gallery")
    def get_gallery_menu(image_id: int, version_id: int):
        """
        An image's ⋯ menu (#298): its checkpoints and LoRAs, each with the
        file the library holds of it, if any - asked when ⋯ is pressed, so
        what the library holds is as of the press.
        """
        try:
            items = image_menu(get_models_db(), image_id, version_id)
            if items is None:
                return JSONResponse({"success": False, "error": "This image is no longer stored"})
            return JSONResponse({"success": True, "items": items})
        except Exception as e:
            return failed(e, "Gallery menu error")

    @app.post("/model-manager/gallery/rate")
    @gate("gallery")
    def post_gallery_rate(image: Optional[int] = Form(default=None), level: str = Form(default=""),
                          hidden: str = Form(default=""),
                          nsfw_images: Optional[str] = Form(default=None), group: str = Form(default=""),
                          in_group: str = Form(default=""), in_subgroup: str = Form(default=""),
                          search: str = Form(default=""), levels: str = Form(default=""),
                          mine_hidden: str = Form(default=""), base_models: str = Form(default=""),
                          commercial: str = Form(default=""), types: str = Form(default=""),
                          media: str = Form(default=""), model_ids: str = Form(default="")):
        """
        Rate one Civitai image (#361): `level` one of nsfw.USER_LEVELS, or
        empty to clear your rating, back to the level judged from its record.
        Kept by the image's id, whatever galleries show it, and stamped on
        each of its gallery rows (ImagesOps.rate). Or, given `hidden` - 1 or
        0 - hide it or show it again (#440), its rating as it is
        (ImagesOps.hide): a level and `hidden` together are refused. Form fields, as
        generations/rate's: a JSON body is parsed before the gate. The tab's
        level comes with it, as browse takes it: the mode or the level
        filter's picks, the grouping, the groups opened, the search and the
        Filters menu's picks.

        Returns:
            level: the level its gallery rows now hold, or None where nothing
            of it is stored; for `hidden`, hidden: whether it now is.
            tile, image, state, scope: the tile it is on as that level now
            draws it, or None; the image as it now is, where the level holds
            it; and what the banner and the path count (rated_tile).
            No tile where none can be said - a grouping's level, or the level
            not read after the rating was kept: the page asks the level again.
        """
        try:
            # Every field has a default: a missing one would be answered 422
            # by FastAPI, before the gate could say the tab is off.
            if image is None:
                return JSONResponse({"success": False, "error": "No image to rate"}, status_code=400)
            if hidden != "" and (hidden not in ("0", "1") or level != ""):
                return JSONResponse({"success": False, "error": "Hidden is 1 or 0, without a level"},
                                    status_code=400)
            try:
                chosen = user_level(level)
                picks = level_picks(levels, mine_hidden)
                filters = filter_picks(base_models, commercial, types, media, model_ids)
            except ValueError as e:
                return JSONResponse({"success": False, "error": str(e)}, status_code=400)
            db = get_models_db()
            if hidden != "":
                kept = {"hidden": db.hide_image(image, hidden == "1")}
            else:
                try:
                    kept = {"level": db.rate_image(image, chosen)}
                except UnreadableRecord as e:
                    return JSONResponse({"success": False, "error": str(e)}, status_code=409)
            # Kept: a failure from here on is no failure to rate.
            try:
                nsfw, _ = gallery_switches(nsfw_images, None)
                drawn = rated_tile(db, gallery_seed(db), nsfw, image, group, in_group, in_subgroup, search, picks,
                                   filters)
            except Exception as e:
                say_failure(f"Gallery rate: the rating is kept; its tile could not be read: {e}")
                drawn = {}
            return JSONResponse({"success": True, **kept, **drawn})
        except Exception as e:
            return failed(e, "Gallery rate error")

    @app.post("/model-manager/gallery/more")
    @gate("gallery")
    def post_gallery_more(nsfw_images: Optional[str] = Form(default=None), group: str = Form(default=""),
                          in_group: str = Form(default=""), in_subgroup: str = Form(default=""),
                          search: str = Form(default=""), levels: str = Form(default=""),
                          mine_hidden: str = Form(default=""), base_models: str = Form(default=""),
                          commercial: str = Form(default=""), types: str = Form(default=""),
                          media: str = Form(default=""), model_ids: str = Form(default=""),
                          order: str = Form(default="")):
        """
        Load more from Civitai (#502): a batch of each version the search
        names that has more, stored, and drawn as this level shows it -
        more_from_civitai(), streamed as the draw is (draw_stream), so a
        page that drops it stops it. The level comes as rate takes it, with
        the order, as browse takes that: the search, never the versions,
        which are worked out here.
        """
        try:
            picks = level_picks(levels, mine_hidden)
            filters = filter_picks(base_models, commercial, types, media, model_ids)
            if order and order not in ORDERS:
                raise ValueError("order is one of " + ", ".join(ORDERS))
            nsfw, _ = gallery_switches(nsfw_images, None)
        except ValueError as e:
            return JSONResponse({"success": False, "error": str(e)}, status_code=400)
        return draw_stream(lambda stop, send: more_from_civitai(
            stop, send, get_models_db(), nsfw, group, in_group, in_subgroup, search, picks, filters,
            order or SHUFFLED), "Load more from Civitai")

    @app.post("/model-manager/gallery/seed")
    @gate("gallery")
    def post_gallery_seed(seed: Optional[int] = Form(default=None), mode: str = Form(default="")):
        """
        Keep a seed: the one given, or, given none, a new one. Answers the
        seed kept, from 1 to 2,147,483,647 - Civitai mode's (`mode` civitai,
        #481) from 1 to 2,147,483,646, kept apart from Library mode's.
        """
        try:
            if mode not in ("", "library", "civitai"):
                return JSONResponse({"success": False, "error": "mode is library or civitai"}, status_code=400)
            civitai = mode == "civitai"
            most = random_images.MOST_SEED if civitai else MAX_SEED
            db = get_models_db()
            kept = keep_seed(db, seed if seed is not None else random.randint(1, most), civitai)
            return JSONResponse({"success": True, "seed": kept})
        except Exception as e:
            return failed(e, "Gallery seed error")
