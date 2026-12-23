"""
What the extension asks of the WebUI it runs in.

The one module of the extension's package that imports Forge (`modules`,
`modules_forge`); ui/settings.py, which builds Forge's settings page, is the
other, and tests/tools/check_forge_imports.py keeps it so. Twenty files used
to ask Forge themselves, each with its own guard for a WebUI that was not
there, and where Neo and the original Forge keep a thing in different places
- the infotext parser, the detector's converter, the preset control - each
asker had to know.

The extension's settings live in Forge's options (shared.opts), registered
by ui/settings.py under Settings -> Model Manager. Each was read where it
was used, with its own default written beside the read and its own guard
for a WebUI that was not there - thirty-odd copies, which agreed only
because nobody had changed one yet. DEFAULTS is the one list of them;
registration takes its defaults from it, and setting() is how they are read.

Forge is imported only when something is asked, so the rest of the
extension, and its tests, work where it is not installed: a setting then
reads as its default, a list Forge keeps as empty, and a question only Forge
can answer raises, as it did where it was asked before.
"""
import importlib.util
import ipaddress
import os
import sys
from typing import Any, Callable, Dict, FrozenSet, List, Optional, Tuple
from urllib.parse import urlsplit
from .console import say

# Every setting the extension registers, and its default: what it reads as
# until a person saves it, and wherever Forge cannot be asked. In the order
# Settings -> Model Manager lists them.
DEFAULTS = {
    # Each tab's switch, first (tabs.py, #185): the queue, all of it (#156);
    # your generations, recorded and shown; the Civitai Images tab, off until asked for
    # (#209); the Model Manager; the Civitai Browser.
    "model_manager_queue_enabled": True,
    "model_manager_record_generations": True,
    "model_manager_gallery_tab": False,
    "model_manager_model_manager_enabled": True,
    "model_manager_civitai_browser_enabled": True,
    "model_manager_civitai_api_key": "",
    "model_manager_page_size": 20,
    "model_manager_database_path": "",
    "model_manager_preview_least_nsfw": True,
    "model_manager_gallery_hide_nsfw": True,
    "model_manager_civitai_page_size": 20,
    "model_manager_hide_promptless_images": True,
    "model_manager_generations_hide_nsfw": True,
    "model_manager_generations_delete_files": False,
    # How each tab places its grid (grids.py, #240): Fast, the tab's own.
    "model_manager_generations_grid": "Fast",
    # How the Generations tab reads a level's images (tile_reading.py, #259):
    # once per request, or again for each read as it always had.
    "model_manager_generations_reading": "Single pass",
    # Each tab with pages pages by its own, and a sync keeps its own (#230).
    "model_manager_mm_images_per_page": 100,
    "model_manager_cb_images_per_page": 100,
    "model_manager_mm_generations_per_page": 100,
    "model_manager_sync_images_per_version": 100,
    "model_manager_gallery_grid": "Fast",
    # Civitai's images loaded as uploaded, not as copies the size they are
    # drawn (#192): a card's copy was 54 KB on average, the upload 66 times that.
    "model_manager_gallery_originals": False,
    "model_manager_card_originals": False,
    # A model card's video plays by itself (#220); off, its still and a play button.
    "model_manager_card_videos_play": True,
    # The Type filter lists every kind of LoRA as one entry (#341); off, a
    # row per kind, as the filter always had.
    "model_manager_combine_lora_kinds": False,
    # The Civitai Browser marks versions allowed only for generating on
    # Civitai (#229): a lookup per page and per panel, often under a megabyte.
    "model_manager_civitai_on_site_marks": False,
    "model_manager_civitai_folder_template": "_{baseModel}/{modelName}",
    # The roots picked per type and each root's own numbers (#470), as JSON;
    # empty: nothing picked, every download where it always went.
    "model_manager_model_folders": "",
    "model_manager_civitai_requests_per_second": 6,
    # How many downloads the queue runs at once; the rest wait (#279).
    "model_manager_downloads_at_once": 2,
    # A large file fetched in parts, over this many connections (#282):
    # Civitai's storage holds each to about 60 MB/s; 4 were 3.1 times one.
    "model_manager_download_in_parts": True,
    "model_manager_connections_per_file": 4,
    # How many of Civitai's images a page loads at once; the rest wait their
    # turn (#213). Civitai queues past 10 to 16 a second, and hundreds asked
    # at once failed to load.
    "model_manager_civitai_images_at_once": 64,
    "model_manager_hash_threads": 4,
    "model_manager_civitai_min_prompt_images": 1,
    "model_manager_civitai_sfw_fill_page": False,
    "model_manager_civitai_nsfw_fill_page": False,
    "model_manager_civitai_paid_fill_page": False,
    "model_manager_card_size": "200x280",
    "model_manager_civitai_card_size": "200x280",
    "model_manager_nsfw_prompt_words": "",
    "model_manager_nsfw_detection": "model",
    "model_manager_nsfw_prompt_model_percent": 2.0,
    "model_manager_check_updates": True,
    # While the WebUI listens on this computer alone, a request addressed to
    # a name it does not know is refused; the switch turns that off.
    "model_manager_refuse_unknown_names": True,
    # Names this computer is reached by, beside localhost and its addresses:
    # a proxy of the user's own over plain http. They count in the Origin
    # comparison too, whatever the switch says.
    "model_manager_other_host_names": "",
    # Where the queue keeps the images a task needs to run, empty for the
    # WebUI's own queue-inputs folder (#149).
    "model_manager_queue_inputs_dir": "",
    # Generate asks whether to queue a run of more images than this; 0 never
    # (#166). Never, unless asked for: the question stood in front of every
    # batch of more than four.
    "model_manager_queue_ask_above": 0,
    # The text encoders and VAE named for each preset (forge_modules.MODULE_PRESETS).
    "model_manager_modules_flux": "",
    "model_manager_modules_klein": "",
    "model_manager_modules_lumina": "",
    "model_manager_modules_zit": "",
    "model_manager_modules_anima": "",
    "model_manager_modules_wan": "",
    "model_manager_modules_qwen": "",
    "model_manager_modules_qwen21": "",
    "model_manager_modules_krea": "",
    "model_manager_modules_ernie": "",
    "model_manager_modules_pid": "",
    "model_manager_modules_moss": "",
    # Sync images (#233): the folders a person added, one per line; Forge's
    # result folders left unticked, by their setting's key, one per line;
    # the level the dialog starts from for an image with no text; and
    # whether images with no text are grouped.
    "model_manager_image_folders": "",
    "model_manager_image_folders_off": "",
    "model_manager_image_sync_level": "Unknown",
    "model_manager_group_no_text": True,
    # Thumbnails of your generations (#5): off until asked for - whether
    # Sync images' dialog starts ticked and the recorder makes them; where
    # they are kept (thumbnails.PLACES); the folder, empty for one beside the
    # database; how many are made at once, 0 for every processor.
    "model_manager_thumbnails": True,
    "model_manager_thumbnails_place": "In a folder",
    "model_manager_thumbnails_folder": "",
    "model_manager_thumbnail_threads": 0,
    # The images an img2img generation started from (#34): kept unless
    # turned off; the folder, empty for generation-inputs beside the database.
    "model_manager_generations_keep_inputs": True,
    "model_manager_generations_inputs_dir": "",
    # Send puts the image's clip skip in Override settings (#318): on unless turned off;
    # none above this, where the picture comes out unusable (#339).
    "model_manager_send_clip_skip": True,
    "model_manager_send_clip_skip_max": 6,
    # Send, and a Resources dialog download, rename LoRA tags in the prompt
    # to the library's files (#205): on unless turned off.
    "model_manager_send_rename_loras": True,
    # What Send uses for a sampler or schedule type this WebUI lacks (#507),
    # as JSON (sampler_map.check_stand_ins); empty: none chosen.
    "model_manager_send_stand_ins": "",
    "model_manager_send_choose_checkpoint": False,
    # The Resources dialog's tick, Send with a pick's usual settings, starts
    # ticked at each pick (#378): on unless turned off.
    "model_manager_send_usual_settings": True,
    # A checkpoint picked in Forge's top bar sets its VAE / text encoders, and
    # its usual settings, as a press of several checkpoints gives them (#489);
    # a pick of another UI preset's asks before switching unless told not to:
    # each off unless turned on.
    "model_manager_pick_modules": False,
    "model_manager_pick_usual_settings": False,
    "model_manager_pick_switch_preset": False,
    # The notices in the page's corner kept to read again, Past notices
    # (#357): on unless turned off.
    "model_manager_keep_past_notices": True,
    # The Resources dialog's list takes several ticks, and txt2img a button
    # that queues one task with each (#400): off unless turned on.
    "model_manager_queue_several": False,
}


def available() -> bool:
    """Whether there is a WebUI to ask - none where a tool imports the extension."""
    try:
        from modules import shared  # noqa: F401
    except ImportError:
        return False
    return True


def setting(key: str) -> Any:
    """
    One of the extension's settings: what Forge holds, else its default.

    A key not in DEFAULTS raises KeyError - a misspelt name read as a
    default would never be noticed.
    """
    default = DEFAULTS[key]
    try:
        from modules import shared
    except ImportError:
        return default
    return getattr(shared.opts, key, default)


# ------------------------------------------------------- Forge's own settings

def forge_setting(key: str) -> Any:
    """
    One of the WebUI's own settings, not the extension's - the ControlNet
    folder its Settings page names (#197): what it holds, or None outside a
    WebUI. The original Forge's ControlNet reads opts.data, Neo's the option.
    """
    try:
        from modules import shared
    except ImportError:
        return None
    opts = getattr(shared, "opts", None)
    data = getattr(opts, "data", None)
    if isinstance(data, dict) and key in data:
        return data[key]
    return getattr(opts, key, None)


def adetailer_tabs() -> int:
    """
    How many tabs ADetailer draws (#311): its "Max Tabs" as both ADetailers
    read it to draw them - the saved value, else 2
    (`opts.data.get("ad_max_models", 2)`), not the 4 they register, which
    counts only once Forge has saved its settings. A change counts at the
    next Reload UI.
    """
    try:
        from modules import shared
    except ImportError:
        return 2
    data = getattr(getattr(shared, "opts", None), "data", None)
    try:
        return int((data if isinstance(data, dict) else {}).get("ad_max_models", 2))
    except (TypeError, ValueError):
        return 2


def registered_options() -> Dict[str, Any]:
    """Every setting registered with the WebUI, the extension's and everyone
    else's: key -> its OptionInfo, in the order they were registered."""
    from modules import shared
    return shared.opts.data_labels


def store_settings(values: Dict[str, Any]) -> List[str]:
    """Set settings, and write Forge's config file if any changed - the keys
    that did."""
    from modules import shared
    changed = [key for key, value in values.items() if shared.opts.set(key, value)]
    if changed:
        shared.opts.save(shared.config_filename)
    return changed


def infotext_settings() -> Dict[str, Any]:
    """The settings Forge marks as belonging in an infotext, as they are now."""
    from modules import shared
    data = getattr(shared.opts, "data", None) or {}
    found: Dict[str, Any] = {}
    for key, info in (getattr(shared.opts, "data_labels", None) or {}).items():
        if getattr(info, "infotext", None):
            found[key] = data.get(key, getattr(info, "default", None))
    for key in ("sd_model_checkpoint", "forge_additional_modules", "sd_vae"):
        if key in data:
            found[key] = data[key]
    return found


# --------------------------------------------------------- where models live

def model_folders():
    """The WebUI's command-line options and models path; empty outside it."""
    try:
        from modules import paths, shared
        return getattr(shared, "cmd_opts", None), getattr(paths, "models_path", "") or ""
    except ImportError:
        return None, ""


def cors_origins() -> Tuple[List[str], Optional[str]]:
    """
    The origins the WebUI lets read its answers, as it reads them: the
    --cors-allow-origins list split on commas with nothing stripped, and the
    --cors-allow-origins-regex pattern; none outside the WebUI.
    """
    options, _ = model_folders()
    listed = getattr(options, "cors_allow_origins", None)
    pattern = getattr(options, "cors_allow_origins_regex", None)
    return (listed.split(",") if listed else []), (pattern or None)


def listens_on_this_computer_alone() -> bool:
    """
    Whether the WebUI listens on a loopback address alone, read as it
    chooses the address: --server-name, else 0.0.0.0 with --listen, else
    every address under --nowebui, else Gradio's GRADIO_SERVER_NAME, else
    127.0.0.1. --share and --ngrok tunnel to that address and do not change
    it. False outside the WebUI.
    """
    options, _ = model_folders()
    if options is None:
        return False
    address = getattr(options, "server_name", None)
    if not address:
        if getattr(options, "listen", False):
            address = "0.0.0.0"
        elif getattr(options, "nowebui", False):
            # The API alone is handed no address, and uvicorn then listens
            # on every one.
            return False
        else:
            # Gradio's own reading: set but empty is no address, every one.
            address = os.environ.get("GRADIO_SERVER_NAME", "127.0.0.1")
    address = str(address).strip().strip("[]").lower()
    if address == "localhost":
        return True
    try:
        return ipaddress.ip_address(address).is_loopback
    except ValueError:
        return False


def no_web_ui() -> bool:
    """Whether the WebUI runs as an API alone (--nowebui): no page, no Gradio login."""
    options, _ = model_folders()
    return bool(getattr(options, "nowebui", False))


def gradio_login_named() -> bool:
    """Whether the command line names a Gradio login: --gradio-auth or --gradio-auth-path."""
    options, _ = model_folders()
    return bool(getattr(options, "gradio_auth", None) or getattr(options, "gradio_auth_path", None))


def api_credentials() -> Dict[str, str]:
    """
    --api-auth's users and passwords, where it counts: while Forge's API is
    on (--api or --nowebui), as Forge reads it only then. Split on commas,
    each on its first colon, spaces kept as Forge keeps them; an entry with no
    colon is skipped - Forge's own split raises on it. Empty outside the WebUI.
    """
    options, _ = model_folders()
    if not (getattr(options, "api", False) or getattr(options, "nowebui", False)):
        return {}
    pairs = {}
    for entry in str(getattr(options, "api_auth", None) or "").split(","):
        user, separator, password = entry.partition(":")
        if separator:
            pairs[user] = password
    return pairs


def refuses_unknown_names() -> bool:
    """Whether the user's switch for the name check is on; it is by default."""
    return bool(setting("model_manager_refuse_unknown_names"))


def other_host_names() -> FrozenSet[str]:
    """
    The names the user says this computer is reached by, from the setting:
    separated by commas, spaces taken off, lower-cased; an entry written as
    an address counts by its name, its port and path dropped. No wildcards.
    """
    names = set()
    for entry in str(setting("model_manager_other_host_names") or "").split(","):
        entry = entry.strip()
        if not entry:
            continue
        try:
            name = urlsplit(entry if "://" in entry else "//" + entry).hostname
        except ValueError:
            continue
        if name:
            names.add(name)
    return frozenset(names)


def webui_root() -> str:
    """The WebUI's own folder, which the pages show paths from; empty outside it."""
    try:
        from modules import paths
        return getattr(paths, "script_path", "") or ""
    except ImportError:
        return ""


# ---------------------------------------------------------------- checkpoints

def checkpoint_name(path: str) -> Optional[str]:
    """
    The name Forge lists a checkpoint file under, for its selectCheckpoint(),
    or None if Forge does not list it - it is gone, or outside every folder
    Forge looks in. Found by the file, not guessed from its folders.
    """
    if not path:
        return None
    try:
        from modules import sd_models
        wanted = os.path.normcase(os.path.abspath(path))
        for info in sd_models.checkpoints_list.values():
            if os.path.normcase(os.path.abspath(info.filename)) == wanted:
                return info.title
    except Exception as e:
        say(f"Could not ask Forge for its checkpoints: {e}")
    return None


def upscaler_name(path: str) -> Optional[str]:
    """
    The name Forge lists an upscaler file under, for txt2img's Hires
    "Upscaler", or None if it does not list it (#134). Both WebUIs name a
    file by its name less its extension, the original Forge's built-ins
    apart ("R-ESRGAN 4x+"), and read their upscalers once, at startup: one
    added since is not offered until a restart. Found by the file.
    """
    if not path:
        return None
    try:
        from modules import shared
        wanted = os.path.normcase(os.path.abspath(path))
        for scaler in getattr(shared, "sd_upscalers", None) or []:
            listed = getattr(scaler, "data_path", None)
            if listed and not str(listed).startswith("http") \
                    and os.path.normcase(os.path.abspath(listed)) == wanted:
                return scaler.name
    except Exception as e:
        say(f"Could not ask Forge for its upscalers: {e}")
    return None


def checkpoint_choice(choices: List[Any], name: Optional[str] = None,
                      path: Optional[str] = None) -> Optional[str]:
    """
    How a checkpoint control lists a checkpoint - known by its file, or by a
    name as an infotext writes one - or None if Forge has no such file.

    Neo's hires and refiner controls list a checkpoint by its folder and file
    name; the original Forge's by `name [hash]`; an infotext says the second
    (#7). The spelling the control's choices use is taken: a file listed
    since they were made, by the spelling the others use. A name the other
    WebUI spelt by its own folders is found by the file's name alone, which
    both register as an alias.
    """
    from modules import sd_models
    info = None
    if path:
        wanted = os.path.normcase(os.path.abspath(path))
        info = next((i for i in sd_models.checkpoints_list.values()
                     if os.path.normcase(os.path.abspath(i.filename)) == wanted), None)
    elif name:
        info = sd_models.get_closet_checkpoint_match(name)
        if info is None:
            stem = os.path.splitext(os.path.basename(name.replace("\\", "/")))[0]
            info = sd_models.checkpoint_aliases.get(stem) if stem and stem != name else None
    if info is None:
        return None
    listed = {c[1] if isinstance(c, (tuple, list)) else c for c in (choices or [])}
    spellings = ("name", "short_title", "title")
    for attr in spellings:
        if getattr(info, attr, None) in listed:
            return getattr(info, attr)
    for attr in spellings:
        if any(getattr(other, attr, None) in listed for other in sd_models.checkpoints_list.values()):
            return getattr(info, attr, None)
    return info.name


def page_blocks():
    """
    The WebUI's whole page, as Gradio built it - every listener of every tab,
    and those Forge wires once the tabs are built - or None before it is.
    """
    from modules import shared
    return getattr(shared, "demo", None)


def paste_outputs(tab: str) -> List[Any]:
    """
    The controls Forge's paste sets on a tab, in its order: its paste fields,
    then the override-settings control. Registered as each tab is built,
    before the extensions' tabs; the paste itself is wired after them.
    """
    try:
        from modules.infotext_utils import paste_fields
    except ImportError:
        from modules.generation_parameters_copypaste import paste_fields
    entry = paste_fields.get(tab) or {}
    outputs = [field[0] for field in entry.get("fields") or []]
    if entry.get("override_settings_component") is not None:
        outputs.append(entry["override_settings_component"])
    return outputs


def closest_checkpoint(name: str):
    """The checkpoint Forge means by a name as its UI writes one - with a
    hash, or without its folder - or None."""
    from modules import sd_models
    return sd_models.get_closet_checkpoint_match(name)


def loaded_model():
    """The model Forge has loaded, or None."""
    from modules import shared
    return getattr(shared, "sd_model", None)


# ---------------------------------------------------- text encoders and VAE

def installed_modules() -> Dict[str, str]:
    """
    The modules Forge offers in its VAE / Text Encoder control: label -> path.

    Forge's own list (modules_forge.main_entry.module_list), keyed by the
    file name it shows. Empty where Forge is not there to ask.
    """
    try:
        from modules_forge import main_entry
        return dict(main_entry.module_list)
    except Exception:
        return {}


def saved_modules(preset: str) -> List[str]:
    """The modules Forge remembers for a UI preset, as the labels it shows."""
    try:
        from modules import shared
        paths = getattr(shared.opts, f"forge_additional_modules_{preset}", None) or []
        return [os.path.basename(p) for p in paths]
    except Exception:
        return []


def current_modules() -> Optional[List[str]]:
    """
    The modules Forge holds now, as the labels it shows - what it will load,
    whatever its control shows; during a queued run the selection the run
    found (selected()). None where Forge is not there to ask.
    """
    try:
        from modules import shared
        held = selected("forge_additional_modules", shared.opts.forge_additional_modules)
        return sorted(os.path.basename(p) for p in held or [])
    except Exception:
        return None


def loaded_modules() -> List[str]:
    """
    The text encoders and VAE a generation runs with, as Forge names them.
    Neo keeps a per-call override apart from the setting, and writes its
    infotext from it.
    """
    from modules import shared
    overridden = getattr(sys.modules.get("modules.processing"), "_overridden_modules", None)
    return overridden or getattr(shared.opts, "forge_additional_modules", None) or []


# ---------------------------------------- presets, samplers and schedulers

def available_presets() -> Optional[List[str]]:
    """
    The UI presets this WebUI has, from its own preset control - Forge Neo's
    dozen, or the original Forge's sd, xl, flux and all. None where it cannot
    be asked.
    """
    try:
        from modules_forge import main_entry
        choices = getattr(getattr(main_entry, "ui_forge_preset", None), "choices", None)
        if choices:
            return [c[1] if isinstance(c, (tuple, list)) else c for c in choices]
    except Exception:
        pass
    try:
        from modules_forge.presets import PresetArch
        return PresetArch.choices()
    except Exception:
        return None


def selected_preset() -> Optional[str]:
    """The UI preset selected now (Forge's `forge_preset`), None where it cannot be asked."""
    try:
        from modules import shared
        return getattr(shared.opts, "forge_preset", None) or None
    except Exception:
        return None


def selected_checkpoint() -> Optional[str]:
    """
    The checkpoint Forge's Checkpoint box is set to as a page loads - its
    option `sd_model_checkpoint` as it stands, a queued run's included -
    None where it cannot be asked (#489).
    """
    try:
        from modules import shared
        return getattr(shared.opts, "sd_model_checkpoint", None) or None
    except Exception:
        return None


def samplers() -> List[str]:
    """The samplers Forge offers, by name."""
    from modules import sd_samplers
    return [s.name for s in sd_samplers.all_samplers]


def schedulers() -> List[str]:
    """The schedulers Forge offers, by label."""
    from modules import sd_schedulers
    return [s.label for s in sd_schedulers.schedulers]


def sampler_names() -> List[Tuple[str, List[str]]]:
    """
    Each sampler Forge offers, by name, with the other names it is known by
    (#309): its aliases (`k_euler_a`), and the k-diffusion function it runs
    without `sample_` - ComfyUI's name for the same sampler
    (`euler_ancestral`). Both WebUIs define them in
    sd_samplers_kdiffusion.samplers_k_diffusion; two samplers running one
    function both name it, and a match takes the first.
    """
    from modules import sd_samplers
    functions: Dict[str, str] = {}
    try:
        from modules import sd_samplers_kdiffusion
        for entry in sd_samplers_kdiffusion.samplers_k_diffusion:
            label, function = entry[0], entry[1]
            if isinstance(function, str) and function.startswith("sample_"):
                functions.setdefault(label, function[len("sample_"):])
    except Exception:
        pass
    return [(s.name, [*(getattr(s, "aliases", None) or []), *([functions[s.name]] if s.name in functions else [])])
            for s in sd_samplers.all_samplers]


def hidden_samplers() -> List[str]:
    """The samplers left out of the Sampling method box by Forge's setting
    "Hide samplers in user interface", which still run."""
    from modules import sd_samplers
    return list(getattr(sd_samplers, "samplers_hidden", None) or [])


def scheduler_names() -> List[Tuple[str, List[str]]]:
    """Each schedule type Forge offers, by label, with its name and aliases
    (`SGM Uniform`: `sgm_uniform`, `SGMUniform`) - #309."""
    from modules import sd_schedulers
    return [(s.label, [n for n in (getattr(s, "name", None), *(getattr(s, "aliases", None) or [])) if n])
            for s in sd_schedulers.schedulers]


def hires_upscalers() -> List[str]:
    """Hires fix's upscalers, as its dropdown lists them in both WebUIs
    (ui.py): the latent modes, then every upscaler Forge read at startup."""
    from modules import shared
    return [*shared.latent_upscale_modes, *[x.name for x in shared.sd_upscalers]]


# ------------------------------------------------------- the generation queue

def generate_names(tab: str) -> List[str]:
    """
    The names of the inputs Generate sends before the scripts', in order:
    the parameters of Forge's own function for the tab, but the request,
    which Gradio adds and is not an input. The same in both WebUIs (#148).
    """
    import inspect
    if tab == "txt2img":
        from modules.txt2img import txt2img_create_processing as function
    else:
        from modules.img2img import img2img_function as function
    return [p.name for p in inspect.signature(function).parameters.values()
            if p.kind == p.POSITIONAL_OR_KEYWORD and p.name != "request"]


def script_runner(tab: str):
    """The tab's scripts: their inputs, and each script's place among them."""
    from modules import scripts
    return scripts.scripts_txt2img if tab == "txt2img" else scripts.scripts_img2img


def selected_models() -> Dict[str, Any]:
    """
    The checkpoint and modules Forge has selected: what Generate would load.
    During a queued run Forge's options hold the task's, so a key the run
    set answers the selection the run found (selected(), #168).
    """
    from modules import shared
    checkpoint = selected("sd_model_checkpoint", getattr(shared.opts, "sd_model_checkpoint", None))
    modules = selected("forge_additional_modules", getattr(shared.opts, "forge_additional_modules", None))
    return {"checkpoint": checkpoint or None, "modules": list(modules or [])}


# ------------------------------------ the selection during a queued run (#168)

# The queue's run, while it holds the task's checkpoint in Forge's options:
# for each key its override named that Forge's settings hold, (the selection
# it found, the value the run set). Set and dropped by the runner, replaced
# whole, never changed in place, so a read needs no lock.
_run_record: Optional[Dict[str, Tuple[Any, Any]]] = None


def set_run_record(record: Optional[Dict[str, Tuple[Any, Any]]]) -> None:
    global _run_record
    _run_record = dict(record) if record else None


def drop_run_record() -> None:
    global _run_record
    _run_record = None


def run_record() -> Optional[Dict[str, Tuple[Any, Any]]]:
    return _run_record


def same_option(key: str, one: Any, other: Any) -> bool:
    """
    Whether two values of a setting are the same to Forge: a checkpoint by its
    file - Forge keeps the name it was handed, an alias of the same file
    changes nothing (main_entry.checkpoint_change) - and modules by their
    file names, in any order, as Forge sorts and respells them.
    """
    if key == "sd_model_checkpoint":
        if one == other:
            return True
        try:
            first, second = checkpoint_file(one or ""), checkpoint_file(other or "")
        except Exception:
            return False
        return first is not None and second is not None and \
            os.path.normcase(os.path.abspath(first)) == os.path.normcase(os.path.abspath(second))
    if key == "forge_additional_modules":
        return sorted(os.path.basename(p) for p in one or []) == sorted(os.path.basename(p) for p in other or [])
    return one == other


def selected(key: str, now: Any) -> Any:
    """
    What a key is selected as: the selection a queued run found while Forge
    still holds the value the run set; else what Forge holds now - a pick
    made during the run included.
    """
    record = _run_record
    if record and key in record:
        selection, set_to = record[key]
        if same_option(key, now, set_to):
            return selection
    return now


def option_values(keys) -> Dict[str, Any]:
    """Forge's values of these settings, for those its settings hold: the keys Forge's own copy takes."""
    from modules import shared
    data = getattr(shared.opts, "data", None)
    if not isinstance(data, dict):
        return {}
    return {key: data[key] for key in keys if key in data}


def put_option_back(key: str, value: Any) -> None:
    """
    Put one setting back, as Forge puts an override's back after a run
    (processing.process_images: sysinfo.set_config, not saved). Raises
    what Forge raises - RuntimeError for a checkpoint it no longer lists.
    """
    from modules import sysinfo
    sysinfo.set_config({key: value}, save_config=False)


def forge_lock():
    """The lock Generate's wrapper runs under (call_queue.queue_lock), in both WebUIs."""
    from modules import call_queue
    return call_queue.queue_lock


def stopping() -> bool:
    """
    Whether Forge's stop flag is set: its first Interrupt with "Don't
    Interrupt in the middle" on (shared.state.stopping_generation). Read
    from inside a hook: the next run's start clears it.
    """
    try:
        from modules import shared
    except ImportError:
        return False
    return bool(getattr(shared.state, "stopping_generation", False))


def no_checkpoint() -> bool:
    """
    Whether Forge's selected checkpoint is None, as Neo sets it on a switch to
    a UI preset never used (#441): its paste raises on it. Read from the
    settings kept, not by attribute: the original Forge's default is None
    too. An empty name is not None, and its paste reads it.
    """
    try:
        from modules import shared
    except ImportError:
        return False
    data = getattr(getattr(shared, "opts", None), "data", None)
    return isinstance(data, dict) and "sd_model_checkpoint" in data and data["sd_model_checkpoint"] is None


def checkpoint_file(name: str) -> Optional[str]:
    """
    The file Forge lists a checkpoint under by exactly this name, or None.
    Never by part of it, as get_closet_checkpoint_match would: `flux1-dev`
    is not `flux1-dev-fp8` (#154). Forge's own override takes only these
    names.
    """
    if not name:
        return None
    from modules import sd_models
    info = sd_models.checkpoint_aliases.get(name)
    return getattr(info, "filename", None) if info is not None else None


def listed_checkpoints() -> List[Tuple[str, str]]:
    """
    Every checkpoint Forge lists, (its name, its file), in Forge's order: the
    Resources dialog's list (#377). Both WebUIs keep them in
    `sd_models.checkpoints_list`. Empty where Forge is not there to ask.
    """
    try:
        from modules import sd_models
        return [(title, info.filename) for title, info in sd_models.checkpoints_list.items()]
    except Exception as e:
        say(f"Could not ask Forge for its checkpoints: {e}")
        return []


def checkpoint_listed(name: Optional[str]) -> bool:
    """Whether Forge lists a checkpoint by exactly this name: checkpoint_file()."""
    return checkpoint_file(name) is not None


# What could not be asked of Forge, said once: the queue's hook asks at
# every image.
_said: set = set()


def _say_once(message: str) -> None:
    if message not in _said:
        _said.add(message)
        say(message)


def _same_path(one: str, other: str) -> bool:
    return os.path.normcase(os.path.abspath(one)) == os.path.normcase(os.path.abspath(other))


def repoint_saved_modules(old: str, new: str) -> List[str]:
    """
    Forge's saved VAE / text encoder choice pointed at a module's new path
    (#470): `forge_additional_modules`, and in Neo each UI preset's copy
    (`forge_additional_modules_<preset>`), each entry naming the old path.
    Written into Forge's options and saved to this WebUI's config.json at
    once, so a restart keeps it. The keys changed; none where Forge cannot
    be asked, said once.
    """
    changed: List[str] = []
    try:
        from modules import shared
        for key in [k for k in list(shared.opts.data) if k.startswith("forge_additional_modules")]:
            value = shared.opts.data.get(key)
            if not isinstance(value, list) or not any(isinstance(p, str) and _same_path(p, old) for p in value):
                continue
            shared.opts.data[key] = [new if isinstance(p, str) and _same_path(p, old) else p for p in value]
            changed.append(key)
    except Exception as e:
        _say_once(f"Could not point Forge's saved modules at a moved file: {type(e).__name__}: {e}")
        return []
    if changed:
        try:
            shared.opts.save(shared.config_filename)
        except Exception as e:
            # Pointed for this run, not saved: --freeze-settings, say, refuses the save.
            say(f"Forge's saved modules point at {new}, but config.json could not be saved: {type(e).__name__}: {e}")
    return changed


def rebuild_model_lists(moved: List[str]) -> Dict[str, bool]:
    """
    After a move (#470): Forge's checkpoint list and its VAE / text encoder
    list rebuilt (`main_entry.refresh_models`, both WebUIs), so a queued
    task run in the background and Send find the moved files; and where
    Forge's next load names a moved file - the checkpoint or a module - its
    loading parameters rebuilt from the selection, which loads the model
    again at the next generation. What it did; nothing where Forge cannot be
    asked, said once.
    """
    done = {"lists": False, "next_load": False}
    try:
        from modules_forge import main_entry
        main_entry.refresh_models()
        done["lists"] = True
        params = loading_parameters() or {}
        named = [getattr(params.get("checkpoint_info"), "filename", None)] + list(params.get("additional_modules") or [])
        if any(isinstance(p, str) and any(_same_path(p, m) for m in moved) for p in named):
            main_entry.refresh_model_loading_parameters()
            done["next_load"] = True
    except Exception as e:
        _say_once(f"Could not have Forge list the moved files again: {type(e).__name__}: {e}")
    return done


def loading_parameters():
    """
    What Forge will load for the next image: its loading parameters,
    `sd_models.model_data.forge_loading_parameters` in both WebUIs, a new
    object each time Forge rebuilds them. None where Forge cannot be asked,
    said once.
    """
    try:
        from modules import sd_models
        return sd_models.model_data.forge_loading_parameters
    except Exception as e:
        _say_once(f"Could not ask Forge what it will load next: {type(e).__name__}: {e}")
        return None


def _same_file(one, other) -> bool:
    """Whether two of Forge's checkpoint entries are one file on disk."""
    return os.path.normcase(os.path.abspath(one.filename)) == os.path.normcase(os.path.abspath(other.filename))


def script_checkpoint(since, selection_too: bool = False) -> Optional[str]:
    """
    The checkpoint a script chose for the next image by setting Forge's
    loading parameters itself, as Neo's X/Y/Z plot does (#393): theirs, by
    the name Forge's override takes, when they were rebuilt since `since` -
    another object than the one noted then - Forge lists that name, and its
    file is not the selected checkpoint's.

    None otherwise: parameters left over from before (`since` itself), the
    selection's own, a name Forge no longer lists, or a selection Forge
    cannot find - Forge then loads its first listed checkpoint, a fallback,
    no script's choice. Never raises.

    With `selection_too` - the run's script is an X/Y/Z plot with a
    Checkpoint name axis (checkpoint_axis), whose every cell sets them just
    before its image - a rebuilt set naming the selection's file is that
    cell's choice too, and answers its name.
    """
    params = loading_parameters()
    if params is None or params is since:
        return None
    try:
        from modules import sd_models, shared
        name = getattr(params.get("checkpoint_info"), "name", None)
        chosen = sd_models.checkpoint_aliases.get(name) if name else None
        selected = sd_models.checkpoint_aliases.get(getattr(shared.opts, "sd_model_checkpoint", None))
        if chosen is None or selected is None:
            return None
        return name if selection_too or not _same_file(chosen, selected) else None
    except Exception as e:
        _say_once(f"Could not ask Forge which checkpoint it will load next: {type(e).__name__}: {e}")
        return None


def checkpoint_axis(p) -> bool:
    """
    Whether the script this press chose is an X/Y/Z plot with a Checkpoint
    name axis (#393). Forge keeps on the press the chosen script's number
    (0: none) and then each script's own arguments; X/Y/Z's X, Y and Z
    types are its arguments 0, 3 and 6, numbers into its list of axis kinds
    (`run` in both Forges' scripts/xyz_grid.py). An axis is a Checkpoint
    name axis when its kind applies X/Y/Z's `apply_checkpoint`, a name both
    Forges give it; the label is not read. Never raises: when the scripts
    cannot be read, says so once and answers False.
    """
    try:
        args = list(getattr(p, "script_args", None) or [])
        runner = getattr(p, "scripts", None)
        index = args[0] if args else None
        if runner is None or isinstance(index, bool) or not isinstance(index, int) or index < 1:
            return False
        script = runner.selectable_scripts[index - 1]
        if script is None:      # Forge's own run skips such an entry too
            return False
        options = list(getattr(script, "current_axis_options", None) or [])
        own = args[script.args_from:script.args_to]
        for at in (0, 3, 6):
            kind = own[at] if at < len(own) else None
            if isinstance(kind, int) and not isinstance(kind, bool) and 0 <= kind < len(options) \
                    and getattr(getattr(options[kind], "apply", None), "__name__", "") == "apply_checkpoint":
                return True
        return False
    except Exception as e:
        _say_once(f"Could not read the script this press chose: {type(e).__name__}: {e}")
        return False


def load_next(name: Optional[str]) -> bool:
    """
    Have Forge load the checkpoint `name` for the next image where its
    override will not (#393). An override naming the selected checkpoint
    changes nothing in Forge, so loading parameters a script set to another
    file - or left from before - would stay. When `name` is the selection's
    file and the loading parameters name another, Forge rebuilds them from
    the selection with its own function, as at every change of checkpoint;
    unless the image then reloads the model, that also has Forge unload the
    models from the graphics card before it. Nothing puts the rebuild back:
    over parameters left from before the run, the person's next Generate
    loads the selection too. Returns whether it did. Never raises; says once
    when Forge cannot be asked.
    """
    params = loading_parameters()
    if params is None or not name:
        return False
    try:
        from modules import sd_models, shared
        wanted = sd_models.checkpoint_aliases.get(name)
        selected = sd_models.checkpoint_aliases.get(getattr(shared.opts, "sd_model_checkpoint", None))
        loading = params.get("checkpoint_info")
        if wanted is None or selected is None or loading is None:
            return False
        if not _same_file(wanted, selected) or _same_file(wanted, loading):
            return False
        from modules_forge import main_entry
        main_entry.refresh_model_loading_parameters()
        return True
    except Exception as e:
        _say_once(f"Could not have Forge load {name} next: {type(e).__name__}: {e}")
        return False


def current_job() -> Optional[str]:
    """
    The id of the generation Forge is running - Generate's `task(...)`, or
    the queue's - from when it takes its lock until it ends. None between.
    """
    try:
        from modules import progress
    except ImportError:
        return None
    return getattr(progress, "current_task", None)


def forge_jobs() -> List[str]:
    """
    The ids of every generation Forge is running or holding for its lock -
    the person's own Generate, another tool's, or the queue's (#170).
    """
    try:
        from modules import progress
    except ImportError:
        return []
    running = getattr(progress, "current_task", None)
    waiting = list(getattr(progress, "pending_tasks", None) or [])
    return [job for job in [running, *waiting] if job]


def interrupt() -> None:
    """Forge's Interrupt, for the generation running now."""
    from modules import shared
    shared.state.interrupt()


def stop_this_run() -> None:
    """From inside a generation's hook: end it, as Interrupt would."""
    from modules import shared
    shared.state.interrupted = True


def was_interrupted() -> bool:
    """
    Whether the generation running now was interrupted. Read it from inside
    a hook: Generate's wrapper clears it when the generation ends.
    """
    from modules import shared
    return bool(getattr(shared.state, "interrupted", False))


def last_error() -> Optional[str]:
    """
    The error the last generation ended with, as Generate reports it: Neo
    keeps its text, the original Forge the exception.
    """
    from modules_forge import main_thread
    error = getattr(main_thread, "last_exception", None)
    if error is None or isinstance(error, str):
        return error
    return f"{type(error).__name__}: {error}"


def restartable() -> bool:
    """
    Whether the WebUI comes back after restart_webui(): its own start script
    (webui.bat, webui.sh) sets SD_WEBUI_RESTART and starts it again. Started
    any other way, a restart would leave it shut down.
    """
    try:
        from modules import restart
    except ImportError:
        return False
    return bool(restart.is_restartable())


def restart_webui() -> None:
    """
    End the WebUI's process for its start script to start afresh, as the
    Extensions tab's Apply and restart UI does - without that button, which
    applies the tab's own checkboxes too. Only once restartable() says so.
    """
    from modules import restart
    restart.restart_program()


# ------------------------------------- which Forge, and where the two differ

def is_neo() -> bool:
    """Whether this is Forge Neo, not the original Forge. False outside a WebUI."""
    try:
        # Neo keeps Forge's own packages there; the original Forge does not.
        return importlib.util.find_spec("modules_forge.packages") is not None
    except ImportError:
        return False


def extra_cfg(preset: Optional[str]) -> Optional[str]:
    """
    The fifth setting a UI preset takes beside the CFG scale (#378):
    "distilled" (Distilled CFG Scale) or "shift" (Shift), or None. Neo says
    by its presets module, where one slider is either (`use_distill`,
    `use_shift`); the original Forge has Distilled CFG Scale for its flux
    preset alone, and no Shift.
    """
    if not preset:
        return None
    if is_neo():
        try:
            from modules_forge.presets import use_distill, use_shift
            return "distilled" if use_distill(preset) else "shift" if use_shift(preset) else None
        except Exception:
            return None
    return "distilled" if preset == "flux" else None


def short_name() -> str:
    """What the pages call this WebUI: "Neo" or "Forge" - "Ignored by Neo" (#195)."""
    return "Neo" if is_neo() else "Forge"


# The embeddings each of Forge's model classes loads, by the kind
# file_identity gives an embedding: an engine loads only those whose width is
# its `embedding_expected_shape` (backend/diffusion_engine/*.py) - 768 an SD
# 1.x one ("sd"), 1024 SD 2.x ("sd2"), 2048 SDXL's two together ("xl") - and
# skips the rest without a word. A class missing here has no text encoder
# that takes embeddings: it loads none.
_EMBEDDINGS_NEO = {"SD15": "sd", "SDXL": "xl", "SDXLRefiner": "xl", "Mugen": "xl",
                   "Flux": "sd", "FluxSchnell": "sd"}
_EMBEDDINGS_FORGE = {"SD15": "sd", "SD20": "sd2", "SDXL": "xl", "SDXLRefiner": "xl",
                     "Flux": "sd", "FluxSchnell": "sd", "SD3": "sd"}


def embedding_kind(model_class: Optional[str], preset: Optional[str] = None) -> Optional[str]:
    """
    The kind of embedding this WebUI loads with a checkpoint: "sd", "sd2",
    "xl", or "none" when it loads none - or None, not known: no model class,
    and a UI preset that does not say (#179). The two WebUIs run different
    engines: SD 2.x and SD 3 only the original Forge, Mugen only Neo.
    """
    table = _EMBEDDINGS_NEO if is_neo() else _EMBEDDINGS_FORGE
    if model_class:
        return table.get(model_class, "none")
    return preset if preset in ("sd", "xl") else None


def forge_name() -> str:
    """Which Forge made it, and its version."""
    neo = is_neo()
    version = ""
    try:
        from modules import launch_utils
        version = launch_utils.git_tag()
    except Exception:
        pass
    # Neo's tag names it already - "neo 2.29" - which read "Forge Neo neo 2.29".
    if neo and version.lower().startswith("neo"):
        version = version[3:].strip()
    return ("Forge Neo" if neo else "Forge") + (f" {version}" if version else "")


# Forge's result folders, by the setting that names each, in the order a sync
# lists them (#233). Every result, when set, in place of the next three;
# Hires fix's when set, Neo only.
RESULT_FOLDERS = ("outdir_samples", "outdir_txt2img_samples", "outdir_img2img_samples",
                  "outdir_hires_samples")


def result_folders() -> List[Dict[str, str]]:
    """
    The folders Forge saves results into, as its settings say now: [{key,
    path}], each path whole. `outdir_samples`, when set, takes every result,
    in place of the txt2img and img2img folders. A relative path is the
    WebUI's folder's, as Forge resolves it. Empty outside a WebUI.
    """
    if not available():
        return []
    root = webui_root()
    values = {key: forge_setting(key) for key in RESULT_FOLDERS}
    keys = (["outdir_samples"] if values.get("outdir_samples")
            else ["outdir_txt2img_samples", "outdir_img2img_samples"])
    keys.append("outdir_hires_samples")
    found, seen = [], set()
    for key in keys:
        value = values.get(key)
        if not value or not isinstance(value, str):
            continue
        path = os.path.normpath(value if os.path.isabs(value) else os.path.join(root, value))
        if path.lower() not in seen:
            seen.add(path.lower())
            found.append({"key": key, "path": path})
    return found


def naming_patterns() -> Dict[str, Any]:
    """How Forge names what it saves, as its settings say now (#233): the file
    and folder patterns, and whether it numbers files and saves into folders."""
    return {"file": forge_setting("samples_filename_pattern") or "",
            "folder": forge_setting("directories_filename_pattern") or "",
            "numbered": forge_setting("save_images_add_number") is not False,
            "in_folders": forge_setting("save_to_dirs") is not False}


# The pattern of an infotext's last line, as the original Forge writes it:
# where the WebUI's own cannot be asked.
_PARAM_LINE = r'\s*(\w[\w \-/]+):\s*("(?:\\.|[^\\"])+"|[^,]*)(?:,|$)'


def infotext_line_pattern():
    """Forge's own pattern for an infotext's last line, `Key: value, ...` -
    the one its parser reads that line with."""
    try:
        from modules.infotext_utils import re_param
        return re_param
    except Exception:
        try:
            from modules.generation_parameters_copypaste import re_param
            return re_param
        except Exception:
            import re
            return re.compile(_PARAM_LINE)


def fixed_line_pattern():
    """The original Forge's pattern for an infotext's last line, whichever
    WebUI asks: a generation's settings are stored read with it (#378), so a
    row reads the same whichever of two WebUIs sharing a database wrote it."""
    import re
    return re.compile(_PARAM_LINE)


def parse_generation_parameters(infotext: str) -> Dict[str, Any]:
    """Forge's own infotext parser - the one its paste uses."""
    try:
        from modules.infotext_utils import parse_generation_parameters
    except ImportError:
        from modules.generation_parameters_copypaste import parse_generation_parameters
    return parse_generation_parameters(infotext)


# ----------------------------------- weights Forge's reader refuses (#315)

def _attention():
    """The module whose prompt parser Forge's paste reads with: the
    original Forge's `modules.prompt_parser`, Neo's
    `backend.text_processing.parsing`. The original Forge has a `parsing`
    module of its own too, for Generate, which the paste never reads."""
    if is_neo():
        from backend.text_processing import parsing
        return parsing
    from modules import prompt_parser
    return prompt_parser


def _readable(weight: str) -> bool:
    try:
        float(weight)
        return True
    except ValueError:
        return False


def _refused_in(prompt: str, pattern: Any) -> List[Dict[str, Any]]:
    """The weights `parse_prompt_attention` would refuse in one prompt, each
    with its bracket: walked as Forge walks it - one bracket stack for the
    prompt, a weight converted only where it closes an open round bracket -
    but going on past the first, to name them all."""
    found: List[Dict[str, Any]] = []
    round_brackets: List[int] = []
    square_brackets: List[int] = []
    for m in pattern.finditer(prompt):
        text, weight = m.group(0), m.group(1)
        if text.startswith("\\"):
            continue
        if text == "(":
            round_brackets.append(m.start())
        elif text == "[":
            square_brackets.append(m.start())
        elif weight is not None and round_brackets:
            start = round_brackets.pop()
            if not _readable(weight):
                found.append({"start": start, "end": m.end(), "weight_start": m.start(1),
                              "weight_end": m.end(1), "weight": weight})
        elif text == ")" and round_brackets:
            round_brackets.pop()
        elif text == "]" and square_brackets:
            square_brackets.pop()
    return found


def mended_weight(weight: str) -> str:
    """The closest number to a weight Forge cannot read (#315): runs of dots
    made one and trailing dots dropped; if that is not yet a number, a
    leading dot dropped; if still not, every dot after the first; and 1
    where what is left is still not a number. `.1.1` becomes 1.1, `.5.` .5."""
    sign = weight[0] if weight[:1] in ("+", "-") else ""
    body = weight[len(sign):]
    while ".." in body:
        body = body.replace("..", ".")
    body = body.rstrip(".")
    if not _readable(body) and body.startswith("."):
        body = body[1:]
    if not _readable(body) and "." in body:
        head, _, tail = body.partition(".")
        body = head + "." + tail.replace(".", "")
    return sign + body if _readable(body) else "1"


def refused_weights(text: str, prompt: Any, negative_prompt: Any) -> Optional[Dict[str, Any]]:
    """
    Whether Forge's paste would refuse an infotext for a weight it cannot
    read as a number (#315), and which. Forge's own reader is asked first:
    a text it reads, or fails on in any other way than a ValueError -
    Neo's raises TypeError while no checkpoint is selected, which the
    paste waits out - is no refusal, and outside a WebUI there is none.

    `prompt` and `negative_prompt`: the two prompts as the reader takes
    them out of the text (a Civitai record's, a generation's stored
    reading), each walked on its own, as Forge parses them.

    Returns:
        None, or {error: Forge's message, weights: [{was, now, negative,
        start, end, weight_start, weight_end, weight}]}, each bracket as
        written and with its closest number; none named where the walk
        finds none.
    """
    try:
        parse_generation_parameters(text)
        return None
    except ValueError as e:
        error = str(e)
    except Exception:
        return None
    weights: List[Dict[str, Any]] = []
    try:
        pattern = _attention().re_attention
        for negative, words in ((False, prompt), (True, negative_prompt)):
            if not isinstance(words, str) or not words:
                continue
            for found in _refused_in(words, pattern):
                was = words[found["start"]:found["end"]]
                at = found["weight_start"] - found["start"]
                now = was[:at] + mended_weight(found["weight"]) + was[at + len(found["weight"]):]
                weights.append({**found, "was": was, "now": now, "negative": negative})
    except Exception:
        # A refusal all the same: none named, and the page says so.
        weights = []
    return {"error": error, "weights": weights}


def mended(text: str, weights: List[Dict[str, Any]]) -> str:
    """
    The text with each refused weight replaced by its closest number: the
    text itself walked as Forge walks a prompt - the prompt's part, then
    from its "Negative prompt:" line on - and each refused bracket found
    there that is one of `weights` (by its words as written, in order) has
    only its digits replaced. An escaped copy, or one closing no bracket, is
    never one; a weight not found is left as it is.
    """
    negative_at = text.find("\nNegative prompt:")
    if negative_at < 0:
        negative_at = len(text)
    spans = []
    try:
        pattern = _attention().re_attention
        for negative, low, high in ((False, 0, negative_at), (True, negative_at, len(text))):
            left = [w["was"] for w in weights if w["negative"] == negative]
            part = text[low:high]
            for found in _refused_in(part, pattern):
                was = part[found["start"]:found["end"]]
                if was in left:
                    left.remove(was)
                    spans.append((low + found["weight_start"], low + found["weight_end"],
                                  mended_weight(found["weight"])))
    except Exception:
        return text
    for start, end, number in sorted(spans, reverse=True):
        text = text[:start] + number + text[end:]
    return text


def main_infotext(p, first: Optional[str]) -> Optional[str]:
    """The generation's infotext, as Forge writes it for a grid; the first
    result's when Forge cannot say."""
    try:
        from modules import processing
        return processing.create_infotext(p, p.all_prompts, p.all_seeds, p.all_subseeds,
                                          use_main_prompt=True)
    except Exception:
        return first


def diffusers_converter() -> Callable:
    """
    Forge's converter from diffusers' layout to its own, which its loader
    tries when the detector does not recognise a state dict.
    """
    try:
        from modules_forge.packages.comfy.utils import convert_diffusers_mmdit
    except ImportError:
        # The original Forge keeps it with the detector. Without this every
        # checkpoint scanned there was recorded as unrecognised.
        from huggingface_guess.detection import convert_diffusers_mmdit
    return convert_diffusers_mmdit
