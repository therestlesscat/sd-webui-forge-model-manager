"""
Recording the images you generate.

Each press of Generate - txt2img or img2img - is recorded whole once Forge has
finished it: everything Forge had for it, each result saved to disk with the
infotext written into its file, and the model files every result used, so
each file's gallery can show it. scripts/model_manager_generations.py hands
Forge's hooks to the functions here; nothing else calls them.

What the hooks can see, and when - the same in Forge Neo and the original:

  before_process      the prompts as typed. Styles are merged in later, and
                      Dynamic Prompts overwrites p.prompt and p.main_prompt in
                      process; before either, they are what was typed.
  process             the files loaded: the checkpoint, and the text encoders
                      and VAE, once per-call settings have been applied.
  process_batch       the LoRAs each iteration loaded - wildcards can pick
                      different ones for each.
  postprocess_image_after_composite
                      each result, just before it is saved. Every script's
                      hook is handed the same object, and Forge saves the
                      image it holds once they are all done - which may not be
                      the image this hook sees: forge-helpers' hires cap
                      replaces it. So the object is kept, not the image.
  on_image_saved      every image Forge saves: results, and grids, masks and
                      the "before" copies. A save is a result's when its image
                      is the one a kept object holds; its path and the
                      infotext written into it are taken then.
  postprocess         the end: what was saved is written to the database,
                      with the named inputs of the press that made it (#7):
                      Generate's, kept by our listener under Forge's id for
                      the run (scheduler/capture.py), or the queued task's.

Any script may call these hooks itself, on a copy of p - ADetailer calls
every script's postprocess on one at each batch's first image - and a copy
carries the notes kept on p. So each hook acts only on the run its notes were
made for (_notes): a copy's end once wrote the press early, and again at the
real end (#241).

A script may also run a generation of its own inside the press - ADetailer's
face pass, a new run with saving off, carries every script when its "Apply
only selected scripts" is off - under the press's Forge id. The first run
started under an id owns the press (_owners): only it takes what the press
holds, its named inputs and the pictures it started from. A run inside it
once took the pictures at its own end, saved nothing, and dropped them
(#373).

Nothing is recorded when the setting is off, when Forge saved nothing ("Always
save all generated images" off), or for a video - Forge Neo's Wan writes one
file per iteration and says only where the last went.

A failure here is printed and swallowed: recording must never cost a
generation.
"""
import dataclasses
import enum
import os
import re
import sys
import threading
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

from . import generation_inputs, sent_from, thumbnails
from .db import database_state, get_models_db
from .forge_host import (available, closest_checkpoint, current_job, forge_name,
                         infotext_settings, installed_modules, loaded_model, loaded_modules,
                         main_infotext, parse_generation_parameters)
from .image_text import line_params
from .nsfw import generated_level
from .console import say
from .remembered import Remembered
from .scheduler.capture import pressed_images, pressed_inputs, pressed_source
from .scheduler import runner as queue_runner
from .scheduler.runner import queued_task
from .tabs import TABS, on

# Whether generations are recorded at all: the Generations tab's switch
# (tabs.py), registered in ui/settings.py.
RECORD_GENERATIONS = TABS["generations"]
# How the Generations tab opens: its explicit images hidden or shown. Its own:
# it used to follow the Model Manager's image gallery setting.
GENERATIONS_HIDE_NSFW = "model_manager_generations_hide_nsfw"
# Whether a delete of your own images ticks "Also delete the image files"
# to begin with (#107): every gallery of them asks the same question.
GENERATIONS_DELETE_FILES = "model_manager_generations_delete_files"

# What a generation's state is kept under on p, for the hooks that follow.
_ATTR = "_model_manager_generation"

# A JSON value kept this deep, and no deeper: script arguments are objects
# holding objects, and a cycle among them must not recurse forever.
_MAX_DEPTH = 6

# Fields of p that are the machinery of a run rather than a setting: the
# loaded model, conditionings, the random generator, latents, masks in
# tensor form. Forge rebuilds them from the settings.
_RUNTIME_FIELDS = frozenset({
    "sd_model", "c", "uc", "hr_c", "hr_uc", "rng", "sampler", "scripts",
    "scripts_value", "script_args_value", "scripts_setup_complete",
    "cached_c", "cached_uc", "cached_hr_c", "cached_hr_uc", "init_latent",
    "image_conditioning", "nmask", "mask_for_overlay", "latent_mask",
    "overlay_images", "color_corrections", "paste_to", "extra_result_images",
    "pixels_after_sampling", "extra_network_data", "hr_extra_network_data",
    "hr_checkpoint_info", "sd_model_hash", "sd_vae_hash",
})

_lock = threading.Lock()

# Forge's id for a press, to the run that owns it: the first started under
# the id. A press that never reached its end stays until the bound drops
# it; ids are never used again, so it holds up no other press.
_owners = Remembered(most=32)


class _Generation(object):
    """What the hooks gather for one generation, kept on p."""

    def __init__(self, run):
        # The run these notes are for, by identity: holding p itself would
        # tie the two in a loop. A copy of p shares the notes and is not it.
        self.run = id(run)
        self.created_at = datetime.now().isoformat(timespec="seconds")
        self.job: Optional[str] = None               # Forge's id for the run
        self.owner = True                            # not a run inside another's press
        self.typed: Dict[str, Any] = {}
        self.loaded: Dict[str, Any] = {}
        self.loras: Dict[int, List[Dict[str, Any]]] = {}
        self.results: List[Any] = []                 # PostprocessImageArgs, as handed out
        self.saved: Dict[int, Dict[str, Any]] = {}   # by result index
        self.other_saves = 0


# ------------------------------------------------------------------- hooks

def before_process(p) -> None:
    """Start a generation, and keep the prompts as they were typed."""
    if not _recording():
        return
    generation = _Generation(p)
    generation.job = current_job()
    if generation.job is not None:
        generation.owner = generation.job not in _owners
        if generation.owner:
            _owners[generation.job] = generation.run
    generation.typed = {
        "prompt": _text(getattr(p, "prompt", None)),
        "negative_prompt": _text(getattr(p, "negative_prompt", None)),
        "styles": list(getattr(p, "styles", None) or []),
        "hr_prompt": _text(getattr(p, "hr_prompt", None)),
        "hr_negative_prompt": _text(getattr(p, "hr_negative_prompt", None)),
    }
    setattr(p, _ATTR, generation)


def _notes(p) -> Optional[_Generation]:
    """The notes kept on p, if they were made for p and not for the run it is a copy of."""
    generation = getattr(p, _ATTR, None)
    return generation if generation is not None and generation.run == id(p) else None


def process(p) -> None:
    """The files the generation loaded, now that per-call settings apply."""
    generation = _notes(p)
    if generation is None:
        return
    try:
        generation.loaded = _loaded_files(p)
    except Exception as e:
        _report("reading the files a generation loaded", e)


def process_batch(p) -> None:
    """The LoRAs this iteration loaded, and those its hires pass names."""
    generation = _notes(p)
    if generation is None:
        return
    try:
        generation.loras[int(getattr(p, "iteration", 0))] = _iteration_loras(p)
    except Exception as e:
        _report("reading an iteration's LoRAs", e)


def result_ready(p, pp) -> None:
    """A result, about to be saved. The object is kept; see the module's note."""
    generation = _notes(p)
    if generation is not None:
        generation.results.append(pp)


def image_saved(params) -> None:
    """on_image_saved: keep the save if it is one of this generation's results."""
    p = getattr(params, "p", None)
    generation = getattr(p, _ATTR, None) if p is not None else None
    if generation is None:
        return
    try:
        image = params.image
        for pp in generation.results:
            if pp.image is image:
                path = getattr(image, "already_saved_as", None) or params.filename
                generation.saved[int(pp.index)] = {
                    "path": os.path.normpath(os.path.abspath(path)),
                    "infotext": (params.pnginfo or {}).get("parameters"),
                    "width": image.width,
                    "height": image.height,
                }
                return
        generation.other_saves += 1
    except Exception as e:
        _report("reading a saved image", e)


_said_newer = False


def _newer_database() -> bool:
    """
    Whether the database is newer than this copy knows (#136): nothing is
    recorded, said once - not a failure with its trace, each generation.
    """
    global _said_newer
    newer = database_state()
    if newer and not _said_newer:
        _said_newer = True
        say(f"Generations not recorded: the database is at schema v{newer['schema']}, newer than this "
            f"copy knows (v{newer['known']}). Update this copy.")
    return bool(newer)


def postprocess(p, processed) -> Optional[int]:
    """Write the generation to the database. Returns its id, if one was written."""
    generation = _notes(p)
    if generation is None:
        return None
    try:
        delattr(p, _ATTR)
    except AttributeError:
        pass
    # Taken by the owner whether or not this run is recorded: a run that
    # saves nothing holds no images after it (#34).
    held: Dict[str, Any] = {}
    source: Dict[str, Any] = {}
    if generation.owner:
        source = pressed_source(generation.job)
        _owners.pop(generation.job)
        held = pressed_images(generation.job)
    try:
        if getattr(processed, "video_path", None):
            say("Generation not recorded: videos are not, yet")
            return None
        if not generation.saved:
            if not generation.owner:
                return None     # a face pass, say: nothing the user pressed for
            say(f"Generation not recorded: none of its "
                  f"{len(generation.results)} results was saved to disk")
            return None
        if _newer_database():
            return None
        return _write(p, processed, generation, held, source)
    except Exception as e:
        _report("recording a generation", e)
        return None


# ----------------------------------------------------------------- reading

def _recording() -> bool:
    # Outside a WebUI nothing is generated, and nothing is recorded.
    return available() and on("generations")


def generations_enabled() -> bool:
    """
    Whether "Your generations" is on - one switch for all of it: off, nothing
    is recorded (_recording), the Generations tab is not created at the next
    start, and the page hides it and each model's "Your generations" at once.
    What was recorded is kept either way. For the UI, a setting that cannot
    be read is on, as by default.
    """
    return on("generations")


def _text(value: Any) -> Optional[str]:
    if isinstance(value, list):
        value = value[0] if value else None
    return value if isinstance(value, str) else None


def _path(path: Any) -> Optional[str]:
    if not path or not isinstance(path, str):
        return None
    return os.path.normpath(os.path.abspath(path))


def _checkpoint_path(name: Any) -> Optional[str]:
    """A checkpoint named as Forge's UI names it, as a file."""
    if not name or not isinstance(name, str) or name.startswith("Use same"):
        return None
    try:
        info = closest_checkpoint(name)
        return _path(info.filename) if info else None
    except Exception:
        return None


def _module_paths(values: Any) -> List[str]:
    """Text encoders and VAE, named by path or by file name, as files."""
    if not isinstance(values, (list, tuple)):
        return []
    known = installed_modules()
    paths = []
    for value in values:
        if not isinstance(value, str) or value in ("Use same choices", "Built-in"):
            continue
        path = value if os.path.isabs(value) else known.get(os.path.basename(value))
        if path:
            paths.append(_path(path))
    return paths


def _loaded_files(p) -> Dict[str, Any]:
    loaded: Dict[str, Any] = {}
    model = loaded_model() or getattr(p, "sd_model", None)
    info = getattr(model, "sd_checkpoint_info", None)
    if info is not None:
        loaded["checkpoint_path"] = _path(getattr(info, "filename", None))
        loaded["checkpoint_hash"] = getattr(info, "sha256", None) or getattr(info, "shorthash", None)
    loaded["modules"] = _module_paths(list(loaded_modules()))
    if getattr(p, "enable_hr", False):
        loaded["hr_checkpoint_path"] = _checkpoint_path(getattr(p, "hr_checkpoint_name", None))
        hr_modules = getattr(p, "hr_additional_modules", None)
        loaded["hr_modules"] = (None if hr_modules is None or "Use same choices" in hr_modules
                                else _module_paths(hr_modules))
    loaded["refiner_path"] = _checkpoint_path(getattr(p, "refiner_checkpoint", None))
    return loaded


# A prompt's extra-network tags, matched as Forge matches them
# (modules/extra_networks.py, re_extra_net): "<lora:x:0.7>" and no other
# spelling - "<LORA:x>" reaches no network.
_EXTRA_NETWORK_TAG = re.compile(r"<(\w+):([^>]+)>")

Weights = Tuple[Optional[float], Optional[float]]


def lora_tag_weights(items: List[Any]) -> Tuple[Optional[str], Weights]:
    """
    One LoRA tag's name and two weights - text encoder, UNet - from its
    parts, "x:0.7:0.4" split at the colons, as Forge's LoRA extension reads
    them (extra_networks_lora.py, activate; parts as ExtraNetworkParams
    splits them): the text encoder's is the first number or te=, else 1; the
    UNet's the second or unet=, else the text encoder's.

    Forge's LoRA objects keep 1.0 whatever the tag says (#392): the tag is
    the only record of the weight. Any part that is not a number leaves both
    None, whatever else the tag gives: Neo's weight schedule, "1.25@0,0@0.5",
    which Neo applies as 0 while it changes over the steps, and text Forge
    cannot read, which fails the batch's LoRAs.
    """
    positional, named = [], {}
    for item in items:
        parts = item.split("=", 2) if isinstance(item, str) else [item]
        if len(parts) == 2:
            named[parts[0]] = parts[1]
        else:
            positional.append(item)
    if not positional:
        return None, (None, None)
    try:
        te = float(positional[1]) if len(positional) > 1 else 1.0
        if "te" in named:
            te = float(named["te"])
        unet = float(positional[2]) if len(positional) > 2 else te
        if "unet" in named:
            unet = float(named["unet"])
    except (TypeError, ValueError):
        return str(positional[0]), (None, None)
    return str(positional[0]), (te, unet)


def prompt_lora_tags(prompt: Any) -> List[Tuple[str, Weights]]:
    """A prompt's LoRA tags in order, each its name - as written, which is
    how Forge names the LoRA it loads - and its two weights."""
    tags = []
    for match in _EXTRA_NETWORK_TAG.finditer(prompt if isinstance(prompt, str) else ""):
        if match.group(1) != "lora":
            continue
        name, weights = lora_tag_weights(match.group(2).split(":"))
        if name is not None:
            tags.append((name, weights))
    return tags


def pair_lora_weights(names: List[Any], tags: List[Tuple[str, Weights]]) -> List[Optional[Weights]]:
    """
    The weights of each loaded LoRA, in Forge's order, from the tags it was
    loaded from: each takes the next tag of exactly its name. A tag whose
    LoRA did not load is passed over. A LoRA no tag names - one Forge left
    loaded from an earlier batch - is None, told apart from a tag that gives
    no fixed weight, (None, None): the repair of rows written before (#392)
    leaves the first as it is.
    """
    weights: List[Optional[Weights]] = []
    start = 0
    for name in names:
        found = next((i for i in range(start, len(tags)) if tags[i][0] == name), None)
        if found is None:
            weights.append(None)
        else:
            weights.append(tags[found][1])
            start = found + 1
    return weights


def _networks_module():
    # The built-in LoRA extension's module; absent when it is disabled.
    return sys.modules.get("networks")


def _iteration_loras(p) -> List[Dict[str, Any]]:
    networks = _networks_module()
    if networks is None:
        return []
    loaded = list(getattr(networks, "loaded_networks", None) or [])
    # Forge loads a batch's LoRAs from its first prompt, as the run holds it:
    # styles applied, and the "Add network to prompt" setting's tag written
    # in - which Forge's parsed list for the batch lacks on the first batch.
    first = int(getattr(p, "iteration", 0) or 0) * int(getattr(p, "batch_size", 1) or 1)
    weights = pair_lora_weights([getattr(net, "name", None) for net in loaded],
                                prompt_lora_tags(_at(getattr(p, "all_prompts", None), first)))
    loras = []
    for net, paired in zip(loaded, weights):
        te, unet = paired or (None, None)
        on_disk = getattr(net, "network_on_disk", None)
        loras.append({
            "name": getattr(net, "name", None),
            "path": _path(getattr(on_disk, "filename", None)),
            "te_multiplier": te,
            "unet_multiplier": unet,
            "pass": "base",
        })
    # The hires pass loads its own when its prompt names them, during
    # sampling and after this hook; they are found by name, as Forge does.
    if getattr(p, "enable_hr", False):
        by_name = getattr(networks, "available_networks", {}) or {}
        by_alias = getattr(networks, "available_network_aliases", {}) or {}
        for entry in (getattr(p, "hr_extra_network_data", None) or {}).get("lora", []) or []:
            items = getattr(entry, "items", None) or []
            if not items:
                continue
            on_disk = by_name.get(items[0]) or by_alias.get(items[0])
            loras.append({
                "name": items[0],
                "path": _path(getattr(on_disk, "filename", None)),
                # The text encoder's weight, by the base pass's rule.
                "weight": lora_tag_weights(items)[1][0],
                "pass": "hires",
            })
    return loras


def _jsonable(value: Any, depth: int = 0) -> Any:
    """A value as JSON can hold it. Images are left out, and say so."""
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if depth >= _MAX_DEPTH:
        return {"omitted": "too deep"}
    kind = type(value).__name__
    module = type(value).__module__ or ""
    # Images - PIL's, and arrays and tensors of pixels - are not kept: a
    # ControlNet unit carries its input image, and storing files for inputs
    # was left out on purpose. The key stays, saying what was there.
    if (module.startswith("PIL.") or callable(getattr(value, "getpixel", None))
            or kind == "ndarray" or module.startswith("torch")):
        return {"omitted": kind}
    if isinstance(value, dict):
        return {str(k): _jsonable(v, depth + 1) for k, v in value.items()}
    if isinstance(value, (list, tuple, set, frozenset)):
        return [_jsonable(v, depth + 1) for v in value]
    if dataclasses.is_dataclass(value) and not isinstance(value, type):
        return {f.name: _jsonable(getattr(value, f.name, None), depth + 1)
                for f in dataclasses.fields(value)}
    if isinstance(value, enum.Enum):
        return _jsonable(value.value, depth + 1)
    if hasattr(value, "__dict__"):
        return {k: _jsonable(v, depth + 1) for k, v in vars(value).items()
                if not k.startswith("_")}
    return {"omitted": kind}


def _params(p) -> Dict[str, Any]:
    """Every field of p, under Forge's own names, but the run's machinery."""
    if dataclasses.is_dataclass(p):
        names = [f.name for f in dataclasses.fields(p)]
    else:
        names = [k for k in vars(p) if not k.startswith("_")]
    return {name: _jsonable(getattr(p, name, None)) for name in names
            if name not in _RUNTIME_FIELDS and name != _ATTR}


def _extra_params(p) -> Dict[str, Any]:
    """extra_generation_params with one value for the whole generation.
    Those that differ per image - lists, callables - are in each infotext."""
    extra = getattr(p, "extra_generation_params", None) or {}
    return {k: v for k, v in extra.items() if v is None or isinstance(v, (str, int, float, bool))}


def _script_args(p) -> Dict[str, Any]:
    """Each always-on script's arguments, by its title."""
    runner = getattr(p, "scripts", None)
    args = list(getattr(p, "script_args", None) or [])
    found: Dict[str, Any] = {}
    for script in getattr(runner, "alwayson_scripts", None) or []:
        start, end = getattr(script, "args_from", None), getattr(script, "args_to", None)
        if start is None or end is None or start >= end:
            continue
        try:
            title = script.title()
        except Exception:
            title = type(script).__name__
        found[title] = _jsonable(args[start:end])
    return found


# An infotext's names for what a Civitai image's meta calls otherwise; the
# gallery's cards and the NSFW rule read those.
_META_NAMES = {"Prompt": "prompt", "Negative prompt": "negativePrompt", "Steps": "steps",
               "Sampler": "sampler", "CFG scale": "cfgScale", "Seed": "seed"}


def read_as_written(infotext: str) -> Dict[str, Any]:
    """
    An infotext Forge's reader refuses - a prompt weight it cannot read as a
    number, (sky:.1.1) (#315) - read straight from its own lines, nothing in
    it changed: the prompt's lines up to the "Negative prompt:" line, the
    negative prompt's from there, each as written, and the last line's
    settings where Forge's pattern reads it as one (image_text.line_params).
    Forge's reader's other work - a saved style taken out of the prompt,
    spaces trimmed - is not done here.
    """
    lines = infotext.strip().split("\n")
    params = line_params(infotext)
    if params:
        lines = lines[:-1]
    prompt, negative = [], []
    into = prompt
    for line in lines:
        if into is prompt and line.lstrip().startswith("Negative prompt:"):
            into = negative
            line = line.lstrip()[len("Negative prompt:"):].lstrip()
        into.append(line)
    return {"Prompt": "\n".join(prompt), "Negative prompt": "\n".join(negative), **params}


def infotext_meta(infotext: Optional[str], width: Optional[int] = None,
                  height: Optional[int] = None) -> Dict[str, Any]:
    """
    An infotext as a Civitai image's meta: its prompt as `prompt`, its steps as
    `steps` and so on, the rest under the infotext's own names. Derived from
    the infotext, which is kept as written; this can be made again from it.
    A text Forge's reader refuses for a weight it cannot read as a number is
    read from its own lines instead (#315, read_as_written): an image is
    stored whatever the case, and nothing of it is changed.
    """
    if not infotext:
        return {}
    try:
        parsed = parse_generation_parameters(infotext)
    except ValueError as e:
        say(f"Forge's reader refused an image's text ({e}): its prompts are read as written")
        parsed = read_as_written(infotext)
    meta = {}
    for key, value in parsed.items():
        meta[_META_NAMES.get(key, key)] = value
    if "Size" not in meta and meta.get("Size-1") and meta.get("Size-2"):
        meta["Size"] = f"{meta['Size-1']}x{meta['Size-2']}"
    if "Size" not in meta and width and height:
        meta["Size"] = f"{width}x{height}"
    return meta


def _at(values: Any, index: int) -> Any:
    try:
        return values[index]
    except (TypeError, IndexError):
        return None


# ----------------------------------------------------------------- writing

def _write(p, processed, generation: _Generation, held: Optional[Dict[str, Any]] = None,
           source: Optional[Dict[str, Any]] = None) -> int:
    db = get_models_db()

    batch_size = int(getattr(p, "batch_size", 1) or 1)
    hires = bool(getattr(p, "enable_hr", False))
    loaded = generation.loaded
    # A queued run's later call: its batch goes into the run's generation,
    # placed after the batches made before it (#168). The owner alone - not
    # ADetailer's face pass under the same id.
    into = queue_runner.generation_for(generation.job) if generation.owner else None
    done = into[1] if into else 0

    images: List[Dict[str, Any]] = []
    used: List[List[str]] = []
    for index in sorted(generation.saved):
        saved = generation.saved[index]
        iteration = index // batch_size
        loras = generation.loras.get(iteration, [])
        meta = infotext_meta(saved["infotext"], saved["width"], saved["height"])
        images.append({
            "position": done * batch_size + index,
            "iteration": done + iteration,
            "path": saved["path"],
            "infotext": saved["infotext"],
            "meta": meta,
            "prompt": _at(getattr(p, "all_prompts", None), index),
            "negative_prompt": _at(getattr(p, "all_negative_prompts", None), index),
            "seed": _at(getattr(p, "all_seeds", None), index),
            "subseed": _at(getattr(p, "all_subseeds", None), index),
            "hr_prompt": _at(getattr(p, "all_hr_prompts", None), index) if hires else None,
            "hr_negative_prompt": (_at(getattr(p, "all_hr_negative_prompts", None), index)
                                   if hires else None),
            "loras": loras,
            "width": saved["width"],
            "height": saved["height"],
            "prompt_nsfw_level": generated_level(meta),
        })
        files = [loaded.get("checkpoint_path"), loaded.get("hr_checkpoint_path"),
                 loaded.get("refiner_path")]
        files += loaded.get("modules") or []
        files += loaded.get("hr_modules") or []
        files += [lora.get("path") for lora in loras]
        used.append([f for f in files if f])

    # Each file as the library spells it, so a gallery joins on equality; a
    # file the library does not hold keeps Forge's spelling, normalised.
    spelled = db.library_spelling({f for files in used for f in files})
    used = [[spelled.get(f, f) for f in files] for files in used]

    row = dict(generation.typed)
    row.update({
        "created_at": generation.created_at,
        "mode": "img2img" if hasattr(p, "init_images") else "txt2img",
        "forge": forge_name(),
        "n_iter": getattr(p, "n_iter", None),
        "batch_size": batch_size,
        "width": getattr(p, "width", None),
        "height": getattr(p, "height", None),
        "checkpoint_path": loaded.get("checkpoint_path"),
        "checkpoint_hash": loaded.get("checkpoint_hash"),
        "modules": loaded.get("modules"),
        "hr_checkpoint_path": loaded.get("hr_checkpoint_path"),
        "hr_modules": loaded.get("hr_modules"),
        "refiner_path": loaded.get("refiner_path"),
        "params": _params(p),
        "extra_params": _extra_params(p),
        "script_args": _script_args(p),
        "settings": {key: _jsonable(value) for key, value in infotext_settings().items()},
        "inputs": None,
        "infotext": main_infotext(p, images[0]["infotext"]),
        "image_count": len(images),
        "prompt_nsfw_level": max(image["prompt_nsfw_level"] for image in images),
    })
    # The image it was sent from (#108): the queued task's, or the press's own.
    if generation.owner:
        task_id = queued_task(generation.job)
        row.update(sent_from.kept_on(db.get_task(task_id)) if task_id is not None else source or {})

    replaced_first = 0
    if into is not None and into[0] is not None:
        added, replaced_first = _add(db, into[0], row, images, used, done + int(getattr(p, "n_iter", 1) or 1))
        if added is not None:
            return added
        # Its images keep the run's numbering, as the next batch's will.
        say(f"The generation {into[0]} a queued run's batches went into is gone: "
            f"this batch is recorded as a generation of its own")
    inputs, sources = (_inputs_and_sources(db, row["mode"], generation.job, held)
                       if generation.owner else (None, {}))
    with generation_inputs.LOCK, _lock:
        # The images the press started from (#34): a file already in the
        # store is not written again, and none is deleted until this row
        # names it - forget() waits on the same lock.
        kept = generation_inputs.save(sources) if sources else {}
        row["inputs"] = generation_inputs.with_kept(inputs, kept) if kept else inputs
        # A sync may have brought these files in from their folder (#233):
        # the full record replaces what it read from the file.
        replaced = replaced_first + db.replace_imported_images([image["path"] for image in images])
        generation_id = db.record_generation(row, images, used, kept)
        _link_to_task(db, generation_id)
    if generation.owner:
        queue_runner.note_made(generation.job, generation_id)
    files = {f for files in used for f in files}
    say(f"Recorded generation {generation_id} ({row['mode']}): "
          f"{len(images)} of {len(generation.results)} results saved, "
          f"{generation.other_saves} other images saved and not recorded, "
          f"{len(files)} model files, {len(spelled)} of them in the library"
          + (f", {len(kept)} source image(s) kept" if kept else "")
          + (f", replacing {replaced} image(s) a sync had added" if replaced else ""))
    # With the setting on, its thumbnails now (#5): the newest images are the
    # ones looked at most.
    try:
        thumbnails.for_recorded(db, [image["path"] for image in images])
    except Exception as e:
        _report("making thumbnails", e)
    return generation_id


def _add(db, generation_id: int, row: Dict[str, Any], images: List[Dict[str, Any]],
         used: List[List[str]], batches: int) -> Tuple[Optional[int], int]:
    """
    A queued run's later batch into its generation (#168): no inputs and no
    kept starting images - the first call's, written once. A sync's copies of
    the same files are replaced, and thumbnails made, as for any press.
    The generation's id, or None when it is gone; and how many of a sync's
    rows were replaced.
    """
    with _lock:
        replaced = db.replace_imported_images([image["path"] for image in images])
        if not db.add_generation_images(generation_id, row, images, used, batches):
            return None, replaced
    say(f"Recorded a batch of {len(images)} into generation {generation_id} ({row['mode']}), "
        f"batch {batches} of its queued run"
        + (f", replacing {replaced} image(s) a sync had added" if replaced else ""))
    try:
        thumbnails.for_recorded(db, [image["path"] for image in images])
    except Exception as e:
        _report("making thumbnails", e)
    return generation_id, replaced


def _named_inputs(db, job: Optional[str]) -> Optional[Dict[str, Any]]:
    """
    What the press that made this run was sent, named as a task keeps it
    (#7): the queued task's, copied - clearing the queue's history must not
    take it - or the Generate press our listener kept. None for a run that
    came another way, Forge's API say: its Send uses the paste.
    """
    task_id = queued_task(job)
    if task_id is not None:
        return (db.get_task(task_id) or {}).get("inputs")
    return pressed_inputs(job)


def _inputs_and_sources(db, mode: str, job: Optional[str],
                        held: Optional[Dict[str, Any]]) -> Tuple[Optional[Dict[str, Any]], Dict[str, Any]]:
    """
    A run's named inputs, and the images to keep of what its press started
    from (#34): the canvases the press held, or a queued task's own files for
    its mode - each copied into the store, every other file the task names
    said missing, so deleting the task takes nothing of the generation's.
    With keeping off, the inputs as they were, and nothing to keep.
    """
    inputs = _named_inputs(db, job)
    if not inputs or not generation_inputs.keeping():
        return inputs, {}
    if queued_task(job) is not None:
        names = generation_inputs.mode_images(mode, inputs.get("fixed") or {})
        sources = generation_inputs.from_files(inputs.get("fixed") or {}, names)
        return generation_inputs.drop_files(inputs), sources
    return inputs, dict(held or {})


def _link_to_task(db, generation_id: int) -> None:
    """A generation a queued task's run made is linked to the task (#150):
    known by Forge's id for the run, which is the queue's own."""
    task_id = queued_task()
    if task_id is not None:
        db.link_task_generation(task_id, generation_id)


def _report(what: str, error: Exception) -> None:
    say(f"Error {what}: {error}")
