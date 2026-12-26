"""
Your own generations: a model's gallery of them, the second tab beside its
Civitai images; and every one of them, in the Generations tab.

A gallery shows the generations that used any file of the open model's
version - as the Civitai tab shows one gallery per version - one card per
generation, a page of cards at a time, through the same two switches. What is
recorded, and how, is model_manager/generations.py's.

An image file is served by its record's id, never by a path the page sends:
only what was recorded can be opened.
"""
import dataclasses
import json
import os
import re
import random
import secrets
import threading
import time
import zipfile
from typing import Any, Dict, Iterator, List, Optional, Tuple

from fastapi import FastAPI, Form
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from starlette.concurrency import run_in_threadpool

from ..prompt_rules import MIN_PROMPT_LENGTH
from ..db import get_models_db
from ..db.generations_ops import NEWEST, ORDERS, PROMPT_GROUPINGS, SHUFFLED, Scope, group_id, group_key, lora_weight, tidy
from ..forge_host import setting
from ..nsfw import PG, SFW_MAX, user_level
from ..gallery import ALL, SAFE, gallery_page_size, generations_page_size, nsfw_mode, switch_counts
from ..tile_reading import SINGLE_PASS, reading
from .gallery import MAX_SEED, gallery_seed, keep_seed
from .images import gallery_switches
from . import levels
from .common import failed, gate
from ..console import say
# A generation's send plan is Send's, for every source (#302).
from ..send import stamp_readings
from .. import generation_inputs, sent_from, thumbnails

# The images a card shows before "Show images".
PREVIEW_IMAGES = 4


def generations_nsfw() -> str:
    """The NSFW switch's mode the Generations tab opens with: its own setting, hiding explicit images or not."""
    from ..generations import GENERATIONS_HIDE_NSFW
    return nsfw_mode(bool(setting(GENERATIONS_HIDE_NSFW)))


def _filtered(rows: List[Dict[str, Any]], nsfw: Any,
              hide_promptless: bool) -> Tuple[List[Dict[str, Any]], Dict[str, int]]:
    """Your generations through the switches: their stored level, their prompt's length."""
    return switch_counts(
        rows,
        [r["level"] is not None and r["level"] <= SFW_MAX for r in rows],
        [r["prompt_length"] >= MIN_PROMPT_LENGTH for r in rows],
        nsfw, hide_promptless)


def _hash_list(value: Any) -> Dict[str, str]:
    """Forge's "Lora hashes" / "TI hashes" line - "name: hash, name: hash" - by name."""
    found: Dict[str, str] = {}
    for part in str(value or "").strip().strip('"').split(","):
        name, _, hash_ = part.rpartition(":")
        if name.strip() and hash_.strip():
            found[name.strip()] = hash_.strip()
    return found


def image_resources(row: Dict[str, Any]) -> List[Dict[str, Any]]:
    """
    An image's LoRAs and embeddings as a Civitai image lists them - its meta's
    `resources`, each with a type, name, weight and hash - so Send shows their
    chips in txt2img as it does a Civitai image's, by the same code.

    The LoRAs are the record's - what Forge loaded for the image's own
    iteration, at the weight its batch's prompt gave each (#392; before
    0.78.9, recorded at 1) - each with its hash from the
    infotext's "Lora hashes"; the embeddings are the infotext's "TI hashes".
    """
    meta = row.get("meta") or {}
    loras = row.get("loras") or []
    # Its checkpoint too, by the infotext's own last line - Forge's parser
    # drops `Model` when it names the checkpoint loaded at the time - so the
    # Resources dialog a send stopped for it opens can offer it (#233).
    from ..image_text import line_params
    line = line_params(row.get("infotext"))
    checkpoint = [{"type": "Checkpoint", "name": line.get("Model") or "", "weight": None,
                   "hash": line.get("Model hash") or ""}] if (line.get("Model") or line.get("Model hash")) else []
    if isinstance(loras, str):
        try:
            loras = json.loads(loras)
        except ValueError:
            loras = []
    lora_hashes = _hash_list(meta.get("Lora hashes"))
    resources, seen = [], set()
    for lora in loras:
        name = isinstance(lora, dict) and lora.get("name")
        if not name or name in seen:
            continue
        seen.add(name)
        resources.append({"type": "lora", "name": name, "weight": lora_weight(lora),
                          "hash": lora_hashes.get(name, "")})
    for name, hash_ in lora_hashes.items():
        if name not in seen:
            resources.append({"type": "lora", "name": name, "weight": None, "hash": hash_})
    for name, hash_ in _hash_list(meta.get("TI hashes")).items():
        resources.append({"type": "embedding", "name": name, "weight": None, "hash": hash_})
    return checkpoint + resources


def file_ref(path: Optional[str], known: Dict[str, Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """
    A model file as the page's menus name it: by version and model where
    Civitai knows it, so another tab is asked for those, not a path - the
    path is kept only for a file it does not know, which has nothing else.
    `in_library` is False for a file the library no longer has.
    """
    if not path:
        return None
    entry = known.get(path)
    return {"path": path, "name": os.path.splitext(os.path.basename(path))[0],
            "in_library": entry is not None,
            "version_id": (entry or {}).get("version_id"), "model_id": (entry or {}).get("model_id"),
            "model_name": (entry or {}).get("model_name")}


def _kept_views(db, generation_ids) -> Dict[int, Dict[str, Any]]:
    """
    For each of these generations that kept the images its press started
    from (#34), what the viewer's switch shows: the source's address, its
    layer's if one was painted, and what the layer is - strokes drawn in
    colour, or a mask - so the page draws it over the source fitly.
    """
    views = {}
    for generation_id, files in db.generation_input_files_of(generation_ids).items():
        names = next((n for n in generation_inputs.MODE_IMAGES.values() if n[0] in files), None)
        if not names:
            continue
        layer = names[1] if len(names) > 1 and names[1] in files else None
        views[generation_id] = {
            "source": f"/model-manager/generations/{generation_id}/input/{names[0]}",
            "layer": f"/model-manager/generations/{generation_id}/input/{layer}" if layer else None,
            "layer_kind": generation_inputs.LAYER_KINDS.get(layer),
        }
    return views


def _sent_views(db, generation_ids) -> Dict[int, Dict[str, Any]]:
    """
    The image each of these generations was sent from (#108), as the viewers
    and the menu name it: its kind and id; of a Civitai image whether the
    Civitai Images tab can show it (`shown`); of one of your own its file's
    name, None once it is deleted. Read once each, for a page of images.
    """
    named = db.generation_sent_from(generation_ids)
    ids = {kind: {i for k, i in named.values() if k == kind} for kind in (sent_from.CIVITAI, sent_from.OWN)}
    shown = db.civitai_images_shown(ids[sent_from.CIVITAI]) if ids[sent_from.CIVITAI] else set()
    paths = db.paths_of_generation_images(ids[sent_from.OWN]) if ids[sent_from.OWN] else {}
    return {generation: {"kind": kind, "image": image,
                         **({"shown": image in shown} if kind == sent_from.CIVITAI
                            else {"name": os.path.basename(paths[image].replace("\\", "/")) if image in paths else None})}
            for generation, (kind, image) in named.items()}


def _image(row: Dict[str, Any], kept: Optional[Dict[int, Dict[str, Any]]] = None,
           sent: Optional[Dict[int, Dict[str, Any]]] = None) -> Dict[str, Any]:
    """An image as the page draws one: its generation data as a Civitai
    image's meta, its level stamped as every image the page gets is; with
    `kept` (_kept_views), what its generation's press started from, and
    `sent` (_sent_views), the image it was sent from."""
    level = row.get("user_nsfw_level")
    from_prompt = level is None
    try:
        stat = os.stat(row["path"]) if row.get("path") else None
    except (OSError, ValueError):
        stat = None
    thumb = row.get("thumbnail")
    if level is None:
        level = row.get("prompt_nsfw_level")
    return {
        "id": row["id"],
        "generation_id": row["generation_id"],
        "position": row["position"],
        "iteration": row.get("iteration"),
        "seed": row.get("seed"),
        "width": row.get("width"),
        "height": row.get("height"),
        "meta": {**(row.get("meta") or {}), "resources": image_resources(row)},
        "infotext": row.get("infotext"),
        "url": f"/model-manager/generations/images/{row['id']}/file",
        "exists": stat is not None,
        # Its thumbnail's (#5), while it serves the file as it is: the
        # address names the file's size and time, so the browser may keep it.
        "thumb": (f"/model-manager/generations/images/{row['id']}/thumb?v={stat.st_size}-{stat.st_mtime_ns}"
                  if stat is not None and (thumb or {}).get("thumbnail")
                  and thumbnails.current(thumb, stat.st_size, stat.st_mtime_ns) else None),
        "mm_level": level,
        # The rating a person gave it, or None: it wins over the prompt's.
        "user_level": row.get("user_nsfw_level"),
        # What set the level, for the badge's "X · prompt": nobody rates
        # these images, so it is the prompt unless the user has.
        "mm_level_from_prompt": from_prompt and level != PG,
        # Only where its generation kept them: every other image's answer
        # stays as it was.
        **({"inputs": (kept or {})[row["generation_id"]]} if row["generation_id"] in (kept or {}) else {}),
        **({"sent_from": (sent or {})[row["generation_id"]]} if row["generation_id"] in (sent or {}) else {}),
    }


def _cards(db, by_generation: Dict[int, List[Dict[str, Any]]], whole: bool = False) -> List[Dict[str, Any]]:
    """
    A gallery's cards, one for each generation of `by_generation`, in its order
    - the images its switches let through - each with its first images; and,
    `whole`, every one, as "Show images" shows them (`all`).
    """
    drawn = list(by_generation)
    generations = db.get_generations(drawn)
    end = None if whole else PREVIEW_IMAGES
    images = db.get_generation_images([r["id"] for rows in by_generation.values() for r in rows[:end]])
    kept = _kept_views(db, drawn)
    sent = _sent_views(db, drawn)
    cards = []
    for generation_id, rows in by_generation.items():
        card = dict(generations.get(generation_id) or {"id": generation_id})
        card["matching_count"] = len(rows)
        card.update(shared_levels(rows))
        made = stamp_readings([_image(images[r["id"]], kept, sent) for r in rows[:end] if r["id"] in images])
        card["images"] = made[:PREVIEW_IMAGES]
        if whole:
            card["all"] = made
        cards.append(card)
    return cards


def _gallery_state(db, files: List[str], nsfw: Any, hide_promptless: bool, total: int) -> Dict[str, Any]:
    """A gallery's totals, over every page, for the banner and the tab's label; `total`, its generations."""
    counts = _switches(db.generation_scope_counts(Scope(files=files), nsfw, hide_promptless))
    return {
        "generation_count": total,
        # Every generation filed here, filtered or not: the tab's label.
        "stored_generations": db.count_generations(files),
        "nsfw_images": nsfw_mode(nsfw),
        "hide_promptless_images": hide_promptless,
        **counts,
    }


def rated_card(db, files: List[str], generation: int, nsfw: Any, hide_promptless: bool,
               whole: bool = False) -> Dict[str, Any]:
    """
    After a rating in a model's "Your generations" (#257): the card as its page
    now draws it - none, if the switches now hide every image of it - and the
    gallery's totals, so the page swaps that card alone and asks for nothing.
    """
    rows = db.generation_scope_rows(Scope(files=files, generation=generation))
    shown, _ = _filtered(rows, nsfw, hide_promptless)
    cards = _cards(db, {generation: shown}, whole) if shown else []
    _, total = db.generation_scope_generations(Scope(files=files), 0, 1)
    return {"card": cards[0] if cards else None, "state": _gallery_state(db, files, nsfw, hide_promptless, total)}


def generation_page(db, path: str, nsfw: Any, hide_promptless: bool,
                    page: int = 1) -> Dict[str, Any]:
    """
    Page `page` of a gallery's generations, as every gallery pages
    (model_manager/gallery.py): the generations filed under the gallery's
    files at places (page - 1) * size + 1 to page * size, newest first,
    before the switches - which only decide which of their images are drawn.
    A generation with none left to draw has no card, and is still counted in
    its page's note. The page is picked in SQL, and only its images read.

    Returns:
        generations: the page's cards, each with its first images;
        page: its number and size, how many generations and images it holds,
            how many images are shown, what each switch hid, and whether
            more come after it;
        state: the gallery's totals, over every page, for the banner.
    """
    size = generations_page_size()
    page = max(1, int(page or 1))
    files = db.generation_gallery_files(path)
    on_page, total = db.generation_scope_generations(Scope(files=files), (page - 1) * size, size)
    page_rows = db.generation_scope_rows(Scope(files=files, generations=on_page)) if on_page else []
    shown, page_counts = _filtered(page_rows, nsfw, hide_promptless)

    by_generation: Dict[int, List[Dict[str, Any]]] = {}
    for row in shown:
        by_generation.setdefault(row["generation_id"], []).append(row)

    return {
        "generations": _cards(db, {g: by_generation[g] for g in on_page if g in by_generation}),
        "page": {
            "number": page,
            "size": size,
            "generations": len(on_page),
            "count": len(page_rows),
            "shown": page_counts["filtered"],
            "hidden_nsfw": page_counts["hidden_nsfw"],
            "hidden_safe": page_counts["hidden_safe"],
            "hidden_promptless": page_counts["hidden_promptless"],
            "hidden_both": page_counts["hidden_both"],
            "more": total > page * size,
            "error": None,
        },
        "state": _gallery_state(db, files, nsfw, hide_promptless, total),
    }


# The counts gallery.switch_counts() gives, of a scope's counts.
_SWITCH_COUNTS = ("total", "filtered", "hidden_nsfw", "hidden_safe", "hidden_both", "hidden_promptless",
                  "hidden", "nsfw_count", "safe_count", "promptless_count", "promptless_total")


def _switches(counts: Dict[str, Any]) -> Dict[str, int]:
    return {k: counts[k] for k in _SWITCH_COUNTS}


def shared_levels(rows: List[Dict[str, Any]]) -> Dict[str, Optional[int]]:
    """
    The level every one of these images has, if they share one - what a folded
    tile or card shows selected when rating - and the rating a person gave
    them all, if they share that; else None for either.
    """
    levels = {r.get("level") for r in rows}
    users = {r.get("user_level") for r in rows}
    return {"level": next(iter(levels)) if len(levels) == 1 else None,
            "user_level": next(iter(users)) if len(users) == 1 else None}


def _delete_files(paths: List[str]) -> Tuple[List[str], List[Dict[str, str]]]:
    """Delete these image files - the ones a record's delete handed back -
    and say which went, and which could not, with why."""
    deleted, failed = [], []
    for path in paths:
        if not os.path.isfile(path):
            continue
        try:
            os.remove(path)
            deleted.append(path)
        except OSError as e:
            failed.append({"path": path, "error": str(e)})
    return deleted, failed


def remember_kept(db, paths: List[str]) -> int:
    """
    Put each file a delete handed back and left on disk on the removed list -
    asked to keep it, or it could not be deleted - so Sync images does not
    bring its row back (#233). A file deleted needs no entry.

    Returns:
        How many went on the list.
    """
    entries = []
    for path in dict.fromkeys(paths):
        try:
            stat = os.stat(path)
        except OSError:
            continue
        entries.append((path, stat.st_size, stat.st_mtime_ns))
    if entries:
        db.remember_removed_images(entries)
    return len(entries)


# What a tile needs of its generation, besides its images.
TILE_FIELDS = ("id", "created_at", "mode", "image_count", "width", "height", "checkpoint_path")


# What the Generations tab can group images by, and what each is called; what
# each groups on is GROUP_KEYS' (db/generations_ops.py). An image is in
# exactly one group of each.
GROUPINGS = {
    "prompt_written": "Prompt, as written",
    "prompt": "Prompt, as generated",
    # The checkpoint's, as the library holds it - the Model Manager's Base Model filter's.
    "base_model": "Base model",
    "model": "Model",
    "loras": "LoRA combination",
    "size": "Size",
    "day": "Day",
}


def grouping_chain(group: str) -> List[str]:
    """What `group` groups by, of the Generations tab's groupings (api/levels.py)."""
    return levels.grouping_chain(group, GROUPINGS)


def search_terms(text: str) -> levels.Search:
    """What a Generations search asks for: its words, its ids and task:<number> (api/levels.py)."""
    return levels.search_terms(text, tasks=True)


def _scope(group: str = "", in_group: str = "", generation: Optional[int] = None,
           in_subgroup: str = "", search: str = "", task: Optional[int] = None,
           order: str = NEWEST, seed: int = 0) -> Scope:
    """
    The images a level of the Generations tab holds - inside a group, one of
    its groups when grouped twice, a task (#401), a generation, or these
    together - that the search finds, in the Order menu's order (#478). A
    batch opened keeps press order under every order: shuffled, its images
    would come as the seed placed them.
    """
    chain = grouping_chain(group)
    terms = search_terms(search)
    if generation is not None and order == SHUFFLED:
        order = NEWEST
    return Scope(generation=generation, words=terms.words, task=terms.task, images=terms.images,
                 versions=terms.versions, models=terms.models, named_generations=terms.generations,
                 opened=[(k, g) for k, g in zip(chain, (in_group, in_subgroup)) if g], in_task=task,
                 order=order, seed=seed)


def _group_values(db, grouping: str, keys) -> Dict[Any, str]:
    """What each group of a grouping is called: a prompt group's tidied text,
    or the value itself."""
    if grouping in PROMPT_GROUPINGS:
        texts = db.prompt_texts(k for k in keys if k)
        return {k: tidy(texts.get(k, "")) if k else "" for k in keys}
    return {k: str(k) for k in keys}


def _tiles(db, level, kind: str, by: Optional[str], section: Optional[str],
           units: List[Dict[str, Any]], in_task: bool = False) -> List[Dict[str, Any]]:
    """
    The tiles of `units` - a part's, or one batch's after its rating (#239) -
    as the tab draws them: each its first images, its level and rating, how
    many images it holds, and the checkpoint and LoRAs its menu names. The
    part's own reads come from `level` (db.generation_scope_level).

    On a level of generations keyed by task (#401), a unit below 0 is a
    task's runs: a tile of kind "task", with the task, its generations on
    the level, and each of its images' own generation's date and mode.
    Inside a task (`in_task`), each tile carries its checkpoint's name.
    """
    part = [((u["s"],) if section else ()) + (u["u"],) for u in units]
    tasks = [key for key in part if kind == "generation" and key[-1] < 0]
    runs = level.unit_generations(tasks) if tasks else {}
    held = db.task_checkpoint_counts([-key[-1] for key in tasks]) if tasks else {}
    previews: Dict[Tuple[Any, ...], List[Dict[str, Any]]] = {key: [] for key in part}
    for row in level.previews(part, PREVIEW_IMAGES):
        previews[((row["s"],) if section else ()) + (row["u"],)].append(row)
    unit_loras = level.unit_loras(part)
    unit_checkpoints = level.unit_checkpoints(part)
    preview_ids = [r["id"] for rows in previews.values() for r in rows]
    images = db.get_generation_images(preview_ids)
    image_loras = db.generation_image_loras(preview_ids)
    # The files the menus name - each checkpoint and LoRA these tiles used -
    # looked up in the library once each.
    known = db.generation_library_files(
        set(unit_checkpoints.values()) | {r["checkpoint_path"] for rows in previews.values() for r in rows}
        | {p for paths in unit_loras.values() for p in paths})
    # A task tile's images carry their own generation's date and mode: its
    # previews' generations are read, and its runs' image counts alone.
    generations = db.get_generations(list(dict.fromkeys(
        [rows[0]["generation_id"] for rows in previews.values() if rows]
        + [r["generation_id"] for key in tasks for r in previews.get(key, [])])))
    counts = db.generation_image_counts([g for key in tasks for g in runs.get(key, [])]) if tasks else {}
    names = db.generation_checkpoint_names([rows[0]["generation_id"] for rows in previews.values() if rows]) \
        if in_task else {}
    values = _group_values(db, by, [u["u"] for u in units]) if by else {}
    sections = _group_values(db, section, [u["s"] for u in units]) if section else {}

    drawn = {r["generation_id"] for rows in previews.values() for r in rows}
    kept, sent = _kept_views(db, drawn), _sent_views(db, drawn)
    tiles = []
    for key, entry in zip(part, units):
        rows = previews.get(key) or []
        if not rows:
            continue
        first = rows[0]
        generation_row = generations.get(first["generation_id"]) or {"id": first["generation_id"]}
        tile = {
            "kind": kind,
            "generation": {k: generation_row.get(k) for k in TILE_FIELDS},
            "images": [{**_image(images[r["id"]], kept, sent), "checkpoint_path": r["checkpoint_path"],
                        "checkpoint": file_ref(r["checkpoint_path"], known),
                        "loras": [file_ref(p, known) for p in image_loras.get(r["id"], [])]}
                       for r in rows if r["id"] in images],
            "matching_count": entry["n"],
            # The checkpoint its images were made with, if one: a group can span several.
            "checkpoint_path": unit_checkpoints.get(key),
            # For its ⋯ menu: the checkpoint, if its images share one, and every LoRA they used.
            "checkpoint": file_ref(unit_checkpoints.get(key), known),
            "loras": [file_ref(p, known) for p in unit_loras.get(key, [])],
            "level": entry["level"],
            "user_level": entry["user_level"],
        }
        if key in runs:
            # A task's runs, each image with its own generation's date and mode.
            made = runs[key]
            tile["kind"] = "task"
            tile["task"] = {"id": -key[-1], "checkpoints": held.get(-key[-1], 0), "generations": made,
                            "images": sum(counts.get(g, 0) for g in made)}
            for image in tile["images"]:
                own = generations.get(image["generation_id"]) or {}
                image.update({"created_at": own.get("created_at"), "mode": own.get("mode")})
        if in_task:
            # A run's checkpoint by name, where no file was recorded for it.
            tile["checkpoint_name"] = names.get(first["generation_id"])
        if kind == "group":
            tile["group"] = {"id": group_id(by, entry["u"]), "value": values.get(entry["u"], ""), "by": by,
                             "latest": entry["latest"], "generations": entry["generations"]}
            if section:
                tile["section"] = {"id": group_id(section, entry["s"]), "value": sections.get(entry["s"], ""),
                                   "by": section, "count": entry["section_count"],
                                   "groups": entry["section_groups"]}
        tiles.append(tile)
    return tiles


def _level_info(db, scope: Scope, chain: List[str], generation: Optional[int],
                nsfw: Any) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """The banner's totals and the level's header, for `scope`: (state, scope)."""
    # A count needs no order: Checkpoint, A to Z's numbering would run once more (#478).
    counts = db.generation_scope_counts(dataclasses.replace(scope, order=NEWEST), nsfw, False)
    scope_info: Dict[str, Any] = {"count": counts["filtered"], "first": counts["oldest"],
                                  "last": counts["newest"]}
    if chain:
        scope_info["grouping"] = " › ".join(GROUPINGS[k] for k in chain)
        # What each group opened is: [{"by", "name", "value"}], outermost first.
        if scope.opened and counts["filtered"]:
            scope_info["values"] = []
            for k, opened in scope.opened:
                key = group_key(k, opened)
                scope_info["values"].append({"by": k, "name": GROUPINGS[k],
                                             "value": _group_values(db, k, [key]).get(key, "")})
            scope_info["value"] = scope_info["values"][-1]["value"]
    if generation is not None:
        generation_row = db.get_generations([generation]).get(generation) or {}
        scope_info["generation"] = {k: generation_row.get(k) for k in TILE_FIELDS}
    # A task opened (#401) is named in the header, as a batch is.
    if scope.in_task is not None:
        scope_info["task"] = {"id": scope.in_task,
                              "checkpoints": db.task_checkpoint_counts([scope.in_task]).get(scope.in_task, 0)}

    state = {
        "generation_count": counts["generation_count"],
        "stored_generations": db.count_generations(None),
        "nsfw_images": nsfw_mode(nsfw),
        **_switches(counts),
    }
    return state, scope_info


def rated_batch(db, nsfw: Any, generation: int, group: str = "", in_group: str = "",
                in_subgroup: str = "", search: str = "", task: Optional[int] = None,
                order: str = NEWEST, seed: int = 0) -> Dict[str, Any]:
    """
    After a batch's rating in the Generations tab (#239): its tile as the level
    it is on now draws it - none, if the NSFW switch now hides every image of
    it - and the level's totals, so the tab swaps that one tile and asks for
    no part again. The level's scope, limited to the one batch, builds it with
    a part's own code. A batch tile is never in a section: sections hold groups.
    """
    chain = grouping_chain(group)
    # Inside a task (#401), the level is the task's: its header counts it.
    level = _scope(group, in_group, None, in_subgroup, search, task, order, seed)
    one = dataclasses.replace(level, generations=[generation])
    # Classic, whatever the setting: one batch is found by index in about a
    # millisecond, and a table of it would cost more than it saves.
    with db.generation_scope_level(one, "generation", None, nsfw, single_pass=False) as batch:
        tiles = _tiles(db, batch, "generation", None, None, batch.units(0, 1), in_task=task is not None)
    state, scope_info = _level_info(db, level, chain, None, nsfw)
    return {"tile": tiles[0] if tiles else None, "state": state, "scope": scope_info}


def _ids(text: str) -> List[int]:
    """A comma-joined list of ids, each once, in order; anything but digits left out."""
    return list(dict.fromkeys(int(v) for v in (text or "").split(",") if v.strip().isdigit()))


def rated_task(db, nsfw: Any, generations: List[int], group: str = "", in_group: str = "",
               in_subgroup: str = "", search: str = "", order: str = NEWEST, seed: int = 0) -> Dict[str, Any]:
    """
    After a task tile's rating (#401): the level narrowed to the tile's
    generations, as it now draws them, keyed by task - `tiles`, one task's
    tile while its runs shown are of two checkpoints or more; none, if the
    NSFW switch hides them all; else a batch each, which the tab takes as a
    reason to ask the level again - and the level's totals. Classic, as for
    a batch: the generations are found by index.
    """
    chain = grouping_chain(group)
    level = _scope(group, in_group, None, in_subgroup, search, None, order, seed)
    narrowed = dataclasses.replace(level, only_generations=list(generations), task_key=True)
    with db.generation_scope_level(narrowed, "run", None, nsfw, single_pass=False) as those:
        tiles = _tiles(db, those, "generation", None, None, those.units(0, len(generations) + 1))
    state, scope_info = _level_info(db, level, chain, None, nsfw)
    return {"tiles": tiles, "state": state, "scope": scope_info}


def browse_page(db, nsfw: Any, page: int = 1, group: str = "",
                in_group: str = "", generation: Optional[int] = None,
                in_subgroup: str = "", search: str = "", expand: bool = False,
                task: Optional[int] = None, tasks: bool = False, removed: int = 0,
                order: str = NEWEST, seed: int = 0) -> Dict[str, Any]:
    """
    Part `page` of a level of the Generations tab, in `order` (ORDERS, #478;
    `seed` Shuffled's), newest first unless said. The top level
    is a tile per generation - its first images and how many it has - or, with
    `group`, a tile per group of images (GROUPINGS), whatever generations they
    are of. A level inside one, `in_group` (a group's id) or `generation`, is
    what that holds: a group's generations, and a generation's images, each a
    tile - so a group opens onto its batches, and a batch onto its images.
    Grouped twice ("model>prompt_written", grouping_chain()), the top level
    is the second grouping's groups in sections of the first - each tile
    carries its `section`, the page heads each with a row - so a prompt under
    its model is one click from its batches: `in_group` the section,
    `in_subgroup` the group. `in_group` alone is a section's groups.
    With `expand` (#252), a level that would list generations lists their
    images instead, a tile each; a level of groups, and a batch, are as they
    were. With `tasks`, asked by a page that draws a task's tile (#401), a
    level of generations shows a task's runs of two or more of its
    checkpoints as one tile; `task` is the level of a task opened, its runs.

    The tab scrolls rather than pages, so there is no page note to count what
    the NSFW switch hid on each: images are filtered first and the parts cut
    from what is left, and no part comes back emptied. The prompt switch is
    not offered here; nothing is hidden for a prompt. The part is picked in
    SQL, and only its tiles' images read (#231).

    Returns:
        tiles: each {"kind": "group" | "generation" | "image", "group",
        "generation", "images", "matching_count"}; more: whether another part
        follows; state: the level's totals, for the banner; scope: what the
        level is, for its header - how many images, from when to when, and
        the group's value or the generation's.
    """
    size = gallery_page_size()
    page = max(1, int(page or 1))
    chain = grouping_chain(group)
    scope = _scope(group, in_group, generation, in_subgroup, search, task, order, seed)

    # The grouping this level's groups are by, if it is a level of groups:
    # the first at the top - or, grouped twice, the second, in sections of the
    # first - and the second inside a group of the first.
    by = None
    sectioned = generation is None and len(chain) == 2 and not in_group
    if generation is None:
        if sectioned:
            by = chain[1]
        elif chain and not in_group:
            by = chain[0]
        elif len(chain) == 2 and in_group and not in_subgroup:
            by = chain[1]
    if generation is not None or (expand and not by):
        kind, unit = "image", "image"
    elif by:
        kind, unit = "group", by
    else:
        kind, unit = "generation", "generation"
        # Keyed by task only where a task's tile can be (#401): asked once,
        # and a library with no such task reads as it always has.
        if tasks and task is None and db.generation_several_runs():
            unit = "run"
            scope = dataclasses.replace(scope, task_key=True)
    section = chain[0] if sectioned else None

    # A tile the page took off since the level's first part - a batch or an
    # image rated where the NSFW switch hides it, or deleted (#361) - moved
    # every later one up a place: the part starts as many places earlier, or
    # the one moved into the part before would never show. A level of groups
    # loses no tile: nothing is rated or deleted there.
    offset = (page - 1) * size - (max(int(removed or 0), 0) if kind != "group" else 0)
    with db.generation_scope_level(scope, unit, section, nsfw, reading() == SINGLE_PASS) as level:
        units = level.units(max(offset, 0), size + 1)
        more = len(units) > size
        units = units[:size]
        tiles = _tiles(db, level, kind, by, section, units, in_task=task is not None)
    state, scope_info = _level_info(db, scope, chain, generation, nsfw)
    return {"tiles": tiles, "more": more, "state": state, "scope": scope_info}


# ------------------------------------------------ several images, one zip
# Saving a batch, a task or a selection (#130): the page names what was
# ticked in a POST - a list of any length, which an address past 64 KB would
# not carry - and the server keeps the files found under a token; the
# browser's own download then asks for the token's address, and the zip is
# written as the files are read, so neither the server nor the page holds it.

# How long a token answers, so a resumed download can ask again. Tokens past
# it are dropped as a new one is kept: no other bound, as only this page's own
# presses of Save make them, each waiting for the one before.
SAVE_TOKEN_SECONDS = 600
SAVE_CHUNK = 1 << 16
_save_tokens: Dict[str, Dict[str, Any]] = {}
# The routes run on a thread pool: one lock for the map.
_save_tokens_lock = threading.Lock()


def saved_files(db, image_ids: List[int], generation_ids: List[int]) -> Tuple[List[Tuple[int, str]], int]:
    """
    The files these picks come to - each image itself, each generation every
    image of it, an image of a picked generation once - as (image id, path),
    and how many of them are not on disk: an image id with no record, an
    image deleted since the page was drawn, counts as gone. One file two
    records name - two generations saving over one file - goes in once.
    """
    found: Dict[int, Optional[str]] = {}
    for image_id in image_ids:
        found.setdefault(image_id, db.get_generation_image_path(image_id))
    for generation_id in generation_ids:
        for image in (db.get_generation(generation_id) or {}).get("images") or []:
            found.setdefault(int(image["id"]), image.get("path"))
    files, seen, gone = [], set(), 0
    for image_id, path in found.items():
        if not path or not os.path.isfile(path):
            gone += 1
            continue
        same = os.path.normcase(os.path.abspath(path))
        if same not in seen:
            seen.add(same)
            files.append((image_id, path))
    return files, gone


def zip_name(image_ids: List[int], generation_ids: List[int], task_id: Optional[int], now: Optional[float] = None) -> str:
    """
    What a zip is saved as, said by the server alone: a task's when the page
    names one, a batch's when one generation alone was picked, else the
    selection's moment by the server's clock.
    """
    if task_id:
        return f"task-{int(task_id)}.zip"
    if len(generation_ids) == 1 and not image_ids:
        return f"generation-{generation_ids[0]}.zip"
    return time.strftime("generations-%Y-%m-%d-%H%M.zip", time.localtime(now))


def keep_save(files: List[Tuple[int, str]], name: str, now: Optional[float] = None) -> str:
    """
    The files kept under a new token for SAVE_TOKEN_SECONDS, by the monotonic
    clock, which a change of the computer's time does not move; the tokens
    past theirs dropped first. A zip already streaming holds its own list,
    and is not cut short when its token goes.
    """
    now = time.monotonic() if now is None else now
    token = secrets.token_urlsafe(18)
    with _save_tokens_lock:
        for old in [t for t, kept in _save_tokens.items() if now - kept["at"] > SAVE_TOKEN_SECONDS]:
            del _save_tokens[old]
        _save_tokens[token] = {"files": [path for _, path in files], "name": name, "at": now}
    return token


def kept_save(token: str, now: Optional[float] = None) -> Optional[Dict[str, Any]]:
    """What a token holds while it answers - again and again for its SAVE_TOKEN_SECONDS - else None."""
    now = time.monotonic() if now is None else now
    with _save_tokens_lock:
        kept = _save_tokens.get(token)
        if kept and now - kept["at"] > SAVE_TOKEN_SECONDS:
            del _save_tokens[token]
            kept = None
        return kept


# What a name in the zip may not hold: a folder's separator, or what Windows
# refuses in a file name, which would make an extractor fail or make folders.
_ZIP_NAME_REFUSED = re.compile(r'[\\/:*?"<>|\x00-\x1f]')


def zip_entry_names(paths: List[str]) -> List[str]:
    """
    Each file's own name in the zip, what Windows refuses in a name made
    `_`; a second of the same name, compared without case as Windows
    compares names, gets " (2)".
    """
    taken, names = set(), []
    for path in paths:
        stem, ext = os.path.splitext(_ZIP_NAME_REFUSED.sub("_", os.path.basename(path)))
        name, n = stem + ext, 1
        while name.casefold() in taken:
            n += 1
            name = f"{stem} ({n}){ext}"
        taken.add(name.casefold())
        names.append(name)
    return names


class _Sink:
    """Where zipfile writes, a stream it cannot seek: what it wrote, taken away as it is sent."""
    def __init__(self):
        self.parts: List[bytes] = []

    def write(self, data) -> int:
        self.parts.append(bytes(data))
        return len(data)

    def flush(self):
        pass

    def take(self) -> bytes:
        data, self.parts = b"".join(self.parts), []
        return data


def zip_chunks(paths: List[str]) -> Iterator[bytes]:
    """
    A zip of these files, stored without compression - PNG, JPEG and WebP are
    compressed already - as it is written. Each file is opened before its
    entry is written, and one that cannot be opened is left out; a file dated
    before 1980 is written as 1980.
    """
    sink = _Sink()
    with zipfile.ZipFile(sink, "w", compression=zipfile.ZIP_STORED) as archive:
        for path, name in zip(paths, zip_entry_names(paths)):
            try:
                source = open(path, "rb")
            except OSError as e:
                say(f"Left out of the zip: {name} ({e})")
                continue
            try:
                info = zipfile.ZipInfo.from_file(path, name, strict_timestamps=False)
            except OSError as e:
                source.close()
                say(f"Left out of the zip: {name} ({e})")
                continue
            info.compress_type = zipfile.ZIP_STORED
            with source, archive.open(info, "w") as entry:
                while True:
                    chunk = source.read(SAVE_CHUNK)
                    if not chunk:
                        break
                    entry.write(chunk)
                    yield sink.take()
            yield sink.take()
    yield sink.take()


async def stream_zip(paths: List[str], name: str):
    """
    The zip's bytes as they are written. Each step waits in a worker thread,
    the generator itself on the event loop, so a browser stopping cancels it
    there and the open file is let go at once. A failure once the bytes have
    started is said, and ends the download cut short.
    """
    chunks = zip_chunks(paths)
    try:
        while True:
            chunk = await run_in_threadpool(next, chunks, None)
            if chunk is None:
                return
            if chunk:
                yield chunk
    except Exception as e:
        say(f"Saving {name} stopped partway: {e}")
        raise
    finally:
        try:
            chunks.close()
        except ValueError:
            # Still inside its worker thread's step: nothing asks it for more, and its file is closed when it is collected.
            pass


def register(app: FastAPI):
    """Attach this module's endpoints to the app."""
    _register_sync(app)
    _register(app)


def _register_sync(app: FastAPI):
    """Sync images (#233): the folders, what is new in them, and the long job."""
    from ..forge_host import store_settings
    from ..image_sync import (FOLDERS_OFF_SETTING, GROUP_SETTING, KIND, LEVEL_SETTING, ImageSync, add_folder,
                              level_of, remove_folder, unticked)
    from ..image_sync import folders as image_folders
    from ..jobs import jobs
    from ..nsfw import LEVEL_TO_NAME, UNKNOWN, USER_LEVELS
    from .jobs import _cancel, _progress, _start, _yes

    # Start reads the folder list, then registers its job as running; Remove
    # checks for a running job, then deletes. Each holds this throughout, or
    # a Remove landing between Start's two steps takes off the list a folder
    # the sync is about to write - seen on 7880: 54 generations left under
    # no listed folder, which no Remove could reach again.
    folders_lock = threading.Lock()

    @app.get("/model-manager/generations/sync/folders")
    @gate("generations")
    def sync_folders():
        """
        The folders Sync images can read - Forge's result folders, read from
        its settings now, and the ones added - with whether each is ticked;
        the level an image with no text gets to begin with, the levels to
        choose from, and whether images with no text are grouped. Each
        folder says how many generations its syncs brought (`synced`), which
        Remove would take.
        """
        try:
            synced = get_models_db().synced_counts()
            return JSONResponse({
                "success": True,
                "folders": [{**f, "synced": synced.get(f["path"].lower(), 0)} for f in image_folders()],
                "level": setting(LEVEL_SETTING),
                "levels": [LEVEL_TO_NAME[level] for level in (*USER_LEVELS, UNKNOWN)],
                "group": bool(setting(GROUP_SETTING)),
                # Thumbnails (#5): whether the box starts ticked, where they
                # go, the folder named (empty: the default) and that default.
                "thumbnails": thumbnails.enabled(),
                "thumbnails_place": thumbnails.place(),
                "thumbnails_folder": str(setting(thumbnails.FOLDER_SETTING) or ""),
                "thumbnails_default_folder": thumbnails.default_folder(),
            })
        except Exception as e:
            return failed(e)

    @app.post("/model-manager/generations/sync")
    @gate("generations")
    def start_sync(folders: str = Form(default="[]"), level: str = Form(default=""),
                   group: str = Form(default="true"), force: str = Form(default="false"),
                   make_thumbnails: str = Form(default=""), place: str = Form(default=""),
                   folder: Optional[str] = Form(default=None)):
        """
        Start Sync images over the ticked folders, by path - JSON. Forge's
        folders left unticked are remembered, as is the level the dialog had
        and whether it grouped images with no text: the next dialog starts
        from them. With `force`, the folders' synced images are read again
        too (#246); the box itself is not remembered. With `make_thumbnails`,
        every image the library holds without a thumbnail gets one after (#5),
        kept where `place` says - in a folder (`folder`, empty for the
        default) or beside each image (thumbnails.PLACES); the box and the place are remembered, in the
        settings window too.
        """
        try:
            ticked = {str(p).lower() for p in json.loads(folders or "[]")}
        except ValueError:
            return JSONResponse({"success": False, "error": "Folders not understood"}, status_code=400)
        grouped = _yes(group)
        # Not sent - by a page from before #5 - none are made, and the setting stands.
        making = _yes(make_thumbnails) if make_thumbnails else False
        kept = {}
        if make_thumbnails:
            kept[thumbnails.ENABLED_SETTING] = making
        if place in thumbnails.PLACES:
            kept[thumbnails.PLACE_SETTING] = place
        if folder is not None:
            named = folder.strip().strip('"').strip()
            if named and not os.path.isabs(named):
                return JSONResponse({"success": False, "error": "Give the thumbnail folder's full path, "
                                     "from its drive - or leave it empty for the default."}, status_code=400)
            kept[thumbnails.FOLDER_SETTING] = os.path.normpath(named) if named else ""
        with folders_lock:
            listed = image_folders()
            entries = [f for f in listed if f["path"].lower() in ticked]
            try:
                store_settings({FOLDERS_OFF_SETTING: "\n".join(unticked(listed, ticked)),
                                LEVEL_SETTING: level or setting(LEVEL_SETTING),
                                GROUP_SETTING: grouped, **kept})
            except Exception as e:
                say(f"Sync images: could not keep the dialog's choices: {e}")
            if not entries and not making:
                return JSONResponse({"success": False, "error": "No folder ticked"}, status_code=400)
            return _start(KIND,
                          lambda: ImageSync(entries, level_of(level), grouped, _yes(force), making),
                          lambda sync: sync.run(), "Sync images started")

    @app.post("/model-manager/generations/sync/folders/add")
    @gate("generations")
    def add_sync_folder(path: str = Form(default="")):
        """Add a folder for Sync images to read, kept in this WebUI's settings."""
        try:
            added, why = add_folder(path)
            if why:
                return JSONResponse({"success": False, "error": why}, status_code=400)
            return JSONResponse({"success": True, "path": added})
        except Exception as e:
            return failed(e)

    @app.post("/model-manager/generations/sync/folders/remove")
    @gate("generations")
    def remove_sync_folder(path: str = Form(default="")):
        """
        Take an added folder off the list, and remove the generations its
        syncs brought - never a file. Refused while Sync images runs: it
        could be writing that folder's generations.
        """
        try:
            with folders_lock:
                if jobs.running(KIND):
                    return JSONResponse({"success": False, "error": "Sync images is running: remove the folder "
                                         "once it has finished."}, status_code=409)
                removed, why = remove_folder(get_models_db(), path)
            if why:
                return JSONResponse({"success": False, "error": why}, status_code=400)
            say(f"Sync images: removed a folder, and the {removed} generation(s) it brought")
            return JSONResponse({"success": True, "removed": removed})
        except Exception as e:
            return failed(e)

    @app.get("/model-manager/generations/sync/progress")
    @gate("generations")
    def sync_progress():
        """How far Sync images has got; null before one has run."""
        return _progress(KIND)

    @app.post("/model-manager/generations/sync/cancel")
    @gate("generations")
    def cancel_sync():
        """Stop Sync images: what it has written stays."""
        return _cancel(KIND)


def _register(app: FastAPI):
    """Your generations' galleries, the Generations tab, and what changes them."""

    @app.get("/model-manager/generations/browse")
    @gate("generations")
    def get_browse_page(page: int = 1, nsfw_images: Optional[str] = None,
                              group: str = "", in_group: str = "",
                              generation: Optional[int] = None, in_subgroup: str = "",
                              search: str = "", expand: bool = False, task: Optional[int] = None,
                              tasks: bool = False, removed: int = 0, order: str = ""):
        """
        Part `page` of a level of the Generations tab, through the NSFW switch's
        mode (gallery.NSFW_MODES) - the tab's own setting decides it when not
        sent. See browse_page().

        Args:
            group: what images are grouped by (GROUPINGS), or two of them
                joined by ">" (grouping_chain()), or none.
            in_group: the group opened, by its id.
            in_subgroup: grouped twice, the group opened inside that one.
            generation: the generation opened.
            search: what the images must match (search_terms()).
            expand: a tile per image where the level lists generations (#252).
            task: the task opened (#401), its runs a tile each.
            tasks: the page draws a task's tile (#401): a page that does not
                say so gets none, as it would draw one as a batch.
            removed: the tiles the page took off since the level's first part
                (browse_page).
            order: the Order menu's (#478, generations_ops.ORDERS); none,
                Newest first. Shuffled answers its seed, the tab's own.
        """
        try:
            if order and order not in ORDERS:
                raise ValueError("order is one of " + ", ".join(ORDERS))
            db = get_models_db()
            nsfw = generations_nsfw() if nsfw_images is None else nsfw_mode(nsfw_images)
            seed = gallery_seed(db, generations=True) if order == SHUFFLED else 0
            return JSONResponse({"success": True, **browse_page(
                db, nsfw, page, group, in_group, generation, in_subgroup, search, expand,
                task, tasks, removed, order or NEWEST, seed), **({"seed": seed} if seed else {})})
        except Exception as e:
            return failed(e, "Generations page error")

    @app.post("/model-manager/generations/seed")
    @gate("generations")
    def post_generations_seed(seed: Optional[int] = Form(default=None)):
        """
        Keep the Generations tab's seed (#478), its Shuffled order's: the one
        given, or, given none, a new one. Answers the seed kept, from 1 to
        2,147,483,647, apart from the Civitai Images tab's.
        """
        try:
            kept = keep_seed(get_models_db(), seed if seed is not None else random.randint(1, MAX_SEED),
                             generations=True)
            return JSONResponse({"success": True, "seed": kept})
        except Exception as e:
            return failed(e, "Generations seed error")

    @app.get("/model-manager/generations/page")
    @gate("generations")
    def get_generation_page(path: str, page: int = 1,
                                  nsfw_images: Optional[str] = None,
                                  hide_promptless_images: Optional[bool] = None):
        """
        Page `page` of the open model's generations, through the gallery's
        two switches - the NSFW switch's mode, and the prompt switch; the
        settings decide either one not sent. See generation_page().

        Args:
            path: The open model's file; its version's files make the gallery.
            page: Which page, from 1.
        """
        try:
            nsfw, hide_promptless = gallery_switches(nsfw_images, hide_promptless_images)
            return JSONResponse({"success": True, **generation_page(
                get_models_db(), path, nsfw, hide_promptless, page)})
        except Exception as e:
            return failed(e, "Generation page error")

    @app.get("/model-manager/generations/{generation_id}/images")
    @gate("generations")
    def get_generation_all_images(generation_id: int, path: str = "",
                                        nsfw_images: Optional[str] = None,
                                        hide_promptless_images: Optional[bool] = None):
        """
        Every image of one generation a gallery shows, for "Show images" - or,
        with no path, as the Generations tab shows it, for expanding its tile.
        """
        try:
            db = get_models_db()
            nsfw, hide_promptless = gallery_switches(nsfw_images, hide_promptless_images)
            files = db.generation_gallery_files(path) if path else None
            rows = db.generation_scope_rows(Scope(files=files, generation=generation_id))
            shown, _ = _filtered(rows, nsfw, hide_promptless)
            images = db.get_generation_images([r["id"] for r in shown])
            kept, sent = _kept_views(db, [generation_id]), _sent_views(db, [generation_id])
            return JSONResponse({"success": True,
                                 "images": stamp_readings([_image(images[r["id"]], kept, sent) for r in shown
                                                           if r["id"] in images])})
        except Exception as e:
            say(f"Generation images error: {e}")
            return JSONResponse({"success": False, "error": str(e)}, status_code=500)

    @app.get("/model-manager/generations/images/{image_id}/file")
    @gate("generations")
    def get_generation_image_file(image_id: int, download: bool = False):
        """
        A generated image, by its record: only what was recorded is served.
        With `download`, as an attachment under the file's own name - Save
        image (#130) - saying `Content-Encoding: identity`, so Forge's GZip
        middleware, first in both WebUIs, passes it whole, its length kept.
        """
        path = get_models_db().get_generation_image_path(image_id)
        if not path or not os.path.isfile(path):
            return JSONResponse({"success": False, "error": "Image not found"}, status_code=404)
        if download:
            return FileResponse(path, filename=os.path.basename(path), headers={"Content-Encoding": "identity"})
        return FileResponse(path)

    @app.get("/model-manager/generations/{generation_id}/input/{name}")
    @gate("generations")
    def get_generation_input(generation_id: int, name: str):
        """
        A file kept of the images a generation's press started from (#34) -
        its source or its layer, by Forge's input name. Found only through
        the generation's own rows: no path comes from the page.
        """
        path = get_models_db().generation_input_files(generation_id).get(name)
        if not path or not os.path.isfile(path):
            return JSONResponse({"success": False, "error": "Not kept"}, status_code=404)
        return FileResponse(path, media_type="image/png")

    @app.get("/model-manager/generations/images/{image_id}/thumb")
    @gate("generations")
    def get_generation_image_thumb(image_id: int):
        """
        A generated image's thumbnail (#5), as recorded - the browser may keep
        it a year: the page's address for it names the file's size and time,
        and changes with them. The full file when it has none that serves the
        file as it is, so a tile always gets its image.
        """
        db = get_models_db()
        path = db.get_generation_image_path(image_id)
        if not path or not os.path.isfile(path):
            return JSONResponse({"success": False, "error": "Image not found"}, status_code=404)
        stat = os.stat(path)
        row = db.thumbnail_rows([path]).get(path.lower())
        if row and row.get("thumbnail") and thumbnails.current(row, stat.st_size, stat.st_mtime_ns):
            return FileResponse(row["thumbnail"], media_type="image/webp",
                                headers={"Cache-Control": "public, max-age=31536000, immutable"})
        return FileResponse(path)

    @app.post("/model-manager/generations/images/{image_id}/delete")
    @gate("generations")
    def delete_generation_image(image_id: int, delete_files: bool = Form(default=False)):
        """
        Remove one generated image's record - its generation's too, when it
        was the last - and with delete_files its file, if no other record
        names it. Only the file it was saved to is touched.

        Returns:
            deleted_files, failed (as delete_generation), and
            generation_deleted: the generation's id when it went with it.
        """
        try:
            db = get_models_db()
            paths, gone = db.delete_generation_image(image_id)
            deleted, failed = _delete_files(paths) if delete_files else ([], [])
            remember_kept(db, paths)
            thumbnails.forget(db, paths)
            generation_inputs.forget(db)
            say(f"Deleted generated image {image_id}"
                  + (" and its file" if deleted else ""))
            return JSONResponse({"success": True, "deleted_files": len(deleted), "failed": failed,
                                 "generation_deleted": gone})
        except Exception as e:
            say(f"Delete generated image error: {e}")
            return JSONResponse({"success": False, "error": str(e)}, status_code=500)

    @app.post("/model-manager/generations/rate")
    @gate("generations")
    def rate_generated_images(level: str = Form(default=""), image_id: Optional[int] = Form(default=None),
                              group: str = Form(default=""), in_group: str = Form(default=""),
                              in_subgroup: str = Form(default=""),
                              generation: Optional[int] = Form(default=None), path: str = Form(default=""),
                              nsfw_images: str = Form(default=SAFE),
                              hide_promptless_images: bool = Form(default=False),
                              search: str = Form(default=""), task: Optional[int] = Form(default=None),
                              generations: str = Form(default=""), order: str = Form(default=""),
                              whole: bool = Form(default=False)):
        """
        Rate your own images' NSFW level - `level` one of nsfw.USER_LEVELS, or
        empty to clear the rating, back to what the prompt gives. Which images:

        - `image_id`: that one;
        - `path` and `generation`: a model's "Your generations" card - its
          images that gallery shows, through both its switches;
        - `generation`: a batch of the Generations tab - within the group
          `in_group` (and `in_subgroup`), if opened from one, and the task
          `task` (#401), if inside one - its images the tab shows, through
          its search and the NSFW switch;
        - `generations`, comma-joined: a task's tile (#401) - the generations
          it stood for when drawn, their images the tab shows, the same way.
          Sent with no `generation`, so a server before it rates nothing.

        A batch's or a task's tile is drawn again in `order`, the level's (#478).
        With `path` and `generation`, `image_id` too or not, the answer is that
        gallery's card, with every image of it if `whole` (#257; rated_card).

        Only what the page showed is rated: an image a switch hid, nobody saw.
        A group is not rated whole: its images are of any number of prompts
        and settings, and one click would misrate many.

        Returns:
            rated: how many; and for one image, image: it as the page draws
            one, and visible: whether the switches still let it through. In a
            model's gallery, card: the generation's, None with every image of
            it hidden, and state: the gallery's totals.
        """
        try:
            db = get_models_db()
            nsfw = nsfw_mode(nsfw_images)
            try:
                chosen = user_level(level)
            except ValueError as e:
                return JSONResponse({"success": False, "error": str(e)}, status_code=400)
            files = db.generation_gallery_files(path) if path and generation is not None else None
            if image_id is not None:
                ids = [image_id]
            elif files is not None:
                rows = db.generation_scope_rows(Scope(files=files, generation=generation))
                ids = [r["id"] for r in _filtered(rows, nsfw, hide_promptless_images)[0]]
            elif generation is not None:
                rows = db.generation_scope_rows(_scope(group, in_group, generation, in_subgroup, search, task))
                ids = [r["id"] for r in _filtered(rows, nsfw, False)[0]]
            elif _ids(generations):
                # A list holding no id is nothing to rate, as a server before it answers.
                tile_generations = _ids(generations)
                rows = db.generation_scope_rows(dataclasses.replace(
                    _scope(group, in_group, None, in_subgroup, search), only_generations=tile_generations))
                ids = [r["id"] for r in _filtered(rows, nsfw, False)[0]]
            else:
                return JSONResponse({"success": False, "error": "Nothing to rate"}, status_code=400)
            rated = db.set_generation_image_levels(ids, chosen)
            answer = {"success": True, "rated": rated}
            order = order if order in ORDERS else NEWEST
            seed = gallery_seed(db, generations=True) if order == SHUFFLED else 0
            if image_id is None and not path and generation is None:
                # A task's tile (#401): the level's tiles of its generations, as it now draws them.
                answer.update(rated_task(db, nsfw, tile_generations, group, in_group, in_subgroup, search,
                                         order, seed))
            elif image_id is None and not path:
                # A Generations batch: its tile, as the level now draws it (#239).
                answer.update(rated_batch(db, nsfw, generation, group, in_group, in_subgroup, search, task,
                                          order, seed))
            if files is not None:
                answer.update(rated_card(db, files, generation, nsfw, hide_promptless_images, whole))
            if image_id is not None:
                row = db.get_generation_images([image_id]).get(image_id)
                if row:
                    answer["image"] = stamp_readings([_image(row)])[0]
                    level_now = answer["image"]["mm_level"]
                    safe_now = level_now is not None and level_now <= SFW_MAX
                    answer["visible"] = nsfw == ALL or safe_now == (nsfw == SAFE)
            return JSONResponse(answer)
        except Exception as e:
            say(f"Rate images error: {e}")
            return JSONResponse({"success": False, "error": str(e)}, status_code=500)

    @app.post("/model-manager/generations/save")
    @gate("generations")
    def save_many(generation_ids: str = Form(default=""), image_ids: str = Form(default=""),
                  task_id: str = Form(default="")):
        """
        Several of your images saved as one zip (#130): these generations -
        every image of each - and these images, as Delete takes them; a
        task's tile sends its generations as drawn, and its task's id to name
        the zip. The files on disk are kept under a token the browser's
        download then asks for. No limit on how many, or on the zip's size.

        Returns:
            token, name, files (how many the zip holds), gone (how many are
            not on disk); for a pick that comes to one file, `single` - its
            image id - and no token, as the page saves it alone.
        """
        try:
            images, generations = _ids(image_ids), _ids(generation_ids)
            files, gone = saved_files(get_models_db(), images, generations)
            if not files:
                error = ("The image file is not on disk: deleted or moved" if gone == 1
                         else f"None of these {gone} image files is on disk" if gone else "Nothing to save")
                return JSONResponse({"success": False, "gone": gone, "error": error})
            if len(files) == 1:
                return JSONResponse({"success": True, "single": files[0][0], "files": 1, "gone": gone})
            task = int(task_id) if task_id.strip().isdecimal() else None
            name = zip_name(images, generations, task)
            return JSONResponse({"success": True, "token": keep_save(files, name), "name": name,
                                 "files": len(files), "gone": gone})
        except Exception as e:
            return failed(e, "Save images error")

    @app.get("/model-manager/generations/save/{token}")
    @gate("generations")
    def saved_zip(token: str):
        """
        The zip a save's token holds, streamed as an attachment as it is
        written, saying `Content-Encoding: identity` so Forge's GZip
        middleware passes it untouched. A token answers again until its
        10 minutes are up; an unknown or old one, 404.
        """
        kept = kept_save(token)
        if not kept:
            return JSONResponse({"success": False, "error": "This save has expired: press Save again"},
                                status_code=404)
        return StreamingResponse(stream_zip(kept["files"], kept["name"]), media_type="application/zip",
                                 headers={"Content-Disposition": f'attachment; filename="{kept["name"]}"',
                                          "Content-Encoding": "identity"})

    @app.post("/model-manager/generations/delete-many")
    @gate("generations")
    def delete_many(generation_ids: str = Form(default=""), image_ids: str = Form(default=""),
                    delete_files: bool = Form(default=False)):
        """
        Select's one Delete: these generations whole - every image, as a
        batch's own Delete - and these images, with delete_files their files.
        Each as the single deletes do it: a file only if no other record names
        it. The images first, as one may be of a generation also chosen.

        Returns:
            images: how many image records went; deleted_files, failed (as
            delete_generation); and missing: ids already gone.
        """
        try:
            db = get_models_db()
            paths, missing, images = [], [], 0
            for image_id in _ids(image_ids):
                try:
                    found, _ = db.delete_generation_image(image_id)
                    paths += found
                    images += 1
                except Exception as e:
                    missing.append({"image": image_id, "error": str(e)})
            for generation_id in _ids(generation_ids):
                try:
                    count = db.count_generation_images(generation_id)
                    paths += db.delete_generation(generation_id)
                    images += count
                except Exception as e:
                    missing.append({"generation": generation_id, "error": str(e)})
            deleted, failed = _delete_files(list(dict.fromkeys(paths))) if delete_files else ([], [])
            remember_kept(db, paths)
            thumbnails.forget(db, paths)
            generation_inputs.forget(db)
            say(f"Deleted {images} generated image record(s)"
                  + (f" and {len(deleted)} file(s)" if delete_files else ""))
            return JSONResponse({"success": True, "images": images, "deleted_files": len(deleted),
                                 "failed": failed, "missing": missing})
        except Exception as e:
            say(f"Delete generations error: {e}")
            return JSONResponse({"success": False, "error": str(e)}, status_code=500)

    @app.post("/model-manager/generations/{generation_id}/delete")
    @gate("generations")
    def delete_generation(generation_id: int, delete_files: bool = Form(default=False)):
        """
        Remove a generation's records, and with delete_files its image files.

        Only the files its images were saved to are touched - nothing a path
        from the page names - and of those, only ones no other record names.

        Returns:
            deleted_files, and failed: the files that could not be removed,
            with why.
        """
        try:
            db = get_models_db()
            paths = db.delete_generation(generation_id)
            deleted, failed = _delete_files(paths) if delete_files else ([], [])
            remember_kept(db, paths)
            thumbnails.forget(db, paths)
            generation_inputs.forget(db)
            say(f"Deleted generation {generation_id}"
                  + (f" and {len(deleted)} of its image files" if delete_files else ""))
            return JSONResponse({"success": True, "deleted_files": len(deleted),
                                 "failed": failed})
        except Exception as e:
            say(f"Delete generation error: {e}")
            return JSONResponse({"success": False, "error": str(e)}, status_code=500)
