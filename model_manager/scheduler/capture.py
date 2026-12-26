"""
Queue: what Generate would be sent, kept as a task to run later (#148, #149).

A Queue button is made beside each Generate (on_component) and wired while
our own tabs are built (wire_queue_buttons): by then Forge has wired
Generate, and the page is not yet launched. Its click is given the inputs of
Generate's own click - every value Generate would be sent, in its order -
and runs nothing: the values are named and stored as a task.

Generate's own click is the listener whose function is named for the tab
(`txt2img`, `img2img`). Other extensions listen on the same click:
ControlNet, three times a tab, to refresh its units' state just before
Generate reads it. Queue runs those listeners too, so what it keeps is what
Generate would get (#165).

How the values are named:
  fixed     the inputs before the scripts', by Forge's own signature for
            the tab (forge_host.generate_names) - the same in both WebUIs;
  script    the selected script's title, or None;
  scripts   per script title, each control in order: its elem_id, label
            and value - matched again by id, else by place, when it runs;
  loose     any script input no script claims, by its place.
A control that sends an index - the Script dropdown, X/Y/Z's axis types,
img2img's radios - is kept as its label ({"__label__": ...}): a list that
grows shifts an index, never a label. Images, arrays, objects and uploads
are kept by values.py, in a folder of the task's own.

Queue for N checkpoints (#400) is a second button beside Queue, in txt2img
alone, hidden until the page's several mode shows it: given the same inputs
and one hidden text box, which its page code fills with the mode's list - the
names and where they came from - read from the strip several mode draws. One
press is one task of several checkpoints (several.py decides its rows).
Generate for N checkpoints, a third, makes the same task and runs it next,
as the Queue tab's Run next does: the task alone, the queue not resumed.

The same names are kept for each generation you make (#7): a listener of
ours beside Generate's own names its inputs at the click, as Queue would,
and keeps them under Forge's id for the run until the recorder writes them
with the generation (generations.py). Its Send sets them back as Load to UI
sets a task's.
"""
import os
import shutil
import uuid
from datetime import datetime
from typing import Any, Callable, Dict, List, Optional, Tuple

from .. import generation_inputs, sent_from
from ..console import say, say_failure
from ..db import get_models_db
from ..forge_host import (forge_name, generate_names, page_blocks, script_runner,
                          selected_models, setting, webui_root)
from ..install import INSTALL_KEY
from ..remembered import Remembered
from . import queue_enabled
from .values import Keeper, NoFiles

TABS = ("txt2img", "img2img")
LABEL = "__label__"
INPUTS_SETTING = "model_manager_queue_inputs_dir"

# Per tab, as the UI is built: the Blocks it is built in, Generate, and the
# Queue button while the queue is on.
_found: Dict[str, Dict[str, Any]] = {}

# Each press of Generate's named inputs, by Forge's id for its run, until
# the recorder takes them. A run that saves nothing leaves its own here,
# until newer presses push them out.
_pressed = Remembered(most=32)

# The image each press was sent from (#108), by the same id.
_sent = Remembered(most=32)

# The canvases an img2img press's mode reads, as the press sent them (#34),
# by the same id: the recorder keeps them as files once it records, and
# takes them at the end of every run, recorded or not.
_held = Remembered(most=32)

# The page side of our listener on Generate. Forge's own submit() makes the
# run's id and hands it to Generate's listener alone; ours is sent an empty
# value in its place. submit() also writes the id to local storage, but
# after this code has started, on the same click: read at once, it was
# never there (0 of 8 on Neo). So this waits until the stored id changes -
# it holds the last run's, or nothing, when the click comes - and sends the
# new one. The time limit only says it never came: then no id goes, and
# the generation is recorded without its inputs (10 of 10 read their own).
_READ_RUN_ID = """async (...args) => {
    %s
    const key = '%s_task_id';
    const read = () => { try { return localStorage.getItem(key); } catch (e) { return null; } };
    const before = read();
    const until = Date.now() + 2000;
    while (read() === before && Date.now() < until) {
        await new Promise((done) => setTimeout(done, 5));
    }
    const id = read();
    args[0] = id !== before && id ? id : '';
    return args;
}"""


# Which image the tab was sent from (#108), asked of the page as the press is
# made (javascript/shared/sent_from.mjs), into a hidden text box: the last
# input, or the one before Queue for N checkpoints' list. Each of these
# listeners has no output, whose value Gradio would hand on after the inputs.
_ASK_SENT_FROM = """const sent = { tab: '%s' };
    window.dispatchEvent(new CustomEvent('mm-sent-from', { detail: sent }));
    args[args.length - %d] = sent.note || '';"""
_READ_SENT_FROM = """(...args) => {
    %s
    return args;
}"""

# The page side of Queue for N checkpoints: the mode's list, from the strip
# several mode keeps it on (javascript/shared/several.mjs), into the hidden
# text box, the last input. No strip, no list: the press says so.
_READ_SEVERAL = """(...args) => {
    %s
    const strip = document.getElementById('mm_several_strip');
    args[args.length - 1] = (strip && strip.dataset.checkpoints) || '';
    return args;
}"""

# Queue for N checkpoints' elem_id, and its hidden text box's; Generate for N checkpoints'.
SEVERAL_BUTTON, SEVERAL_LIST = "txt2img_queue_several", "txt2img_queue_several_list"
SEVERAL_GO_BUTTON = "txt2img_generate_several"


# ------------------------------------------------------------- the buttons

def on_component(component, **kwargs) -> None:
    """
    Forge's after-component callback: where each Generate is - recording
    and Send's loader need it too - and a Queue button beside it, while the
    queue is on.
    """
    elem_id = kwargs.get("elem_id") or getattr(component, "elem_id", None)
    if elem_id not in (f"{tab}_generate" for tab in TABS):
        return
    for tab in TABS:
        if elem_id == f"{tab}_generate":
            import gradio as gr
            from gradio.context import Context
            queue = several = go = listing = None
            if queue_enabled():
                queue = gr.Button("Queue", elem_id=f"{tab}_queue", variant="secondary")
                if tab == "txt2img":
                    # Hidden by the stylesheet until several mode shows them (#400).
                    several = gr.Button("Queue for checkpoints", elem_id=SEVERAL_BUTTON, variant="secondary")
                    go = gr.Button("Generate for checkpoints", elem_id=SEVERAL_GO_BUTTON, variant="primary")
                    listing = gr.Textbox(visible=False, elem_id=SEVERAL_LIST)
            _found[tab] = {"root": Context.root_block, "generate": component, "queue": queue,
                           "several": several, "go": go, "listing": listing}


def generate_listeners(root, generate) -> Tuple[Optional[Any], List[Any]]:
    """
    The listeners on a Generate button's click: Generate's own - its
    function named for the tab - and every other one.
    """
    listeners = [dep for dep in root.fns.values()
                 if any(target[0] == generate._id and target[1] == "click" for target in dep.targets)]
    own = next((dep for dep in listeners if getattr(dep.fn, "__name__", None) in TABS), None)
    return own, [dep for dep in listeners if dep is not own]


def generate_click(tab: str):
    """Generate's own click on this tab, as the UI was last built; None if not found."""
    found = _found.get(tab)
    if not found or found.get("root") is None:
        return None
    return generate_listeners(found["root"], found["generate"])[0]


def queue_inputs(own, others) -> List[Any]:
    """Generate's inputs, then whatever else its other listeners read."""
    inputs = list(own.inputs)
    seen = {id(c) for c in inputs}
    for dep in others:
        for component in dep.inputs:
            if id(component) not in seen:
                seen.add(id(component))
                inputs.append(component)
    return inputs


def _sent_from_box():
    """The hidden text box a press names its image in (#108)."""
    import gradio as gr
    return gr.Textbox(visible=False)


def wire_queue_buttons(run_next: Optional[Callable] = None) -> None:
    """
    Give each Queue button Generate's inputs. Called inside a Blocks our
    tabs build, which renders into the page with them. `run_next` is the
    runner's (runner.run_next), handed in by the Queue tab: the runner
    imports this module.
    """
    for tab, found in _found.items():
        if found.get("root") is None or found.get("queue") is None:
            continue
        own, others = generate_listeners(found["root"], found["generate"])
        if own is None:
            say(f"Queue: {tab}'s Generate was not found; its Queue button does nothing")
            continue
        inputs = queue_inputs(own, others)
        sent = _sent_from_box()
        several_js = _READ_SEVERAL % (_ASK_SENT_FROM % (tab, 2))
        found["queue"].click(fn=_handler(tab, own, others, inputs), inputs=inputs + [sent], outputs=[],
                             js=_READ_SENT_FROM % (_ASK_SENT_FROM % (tab, 1)), show_progress="hidden")
        if found.get("several") is not None and found.get("listing") is not None:
            found["several"].click(fn=_several_handler(tab, own, others, inputs),
                                   inputs=inputs + [sent, found["listing"]], outputs=[], js=several_js,
                                   show_progress="hidden")
            if found.get("go") is not None and run_next is not None:
                found["go"].click(fn=_several_handler(tab, own, others, inputs, run_next=run_next),
                                  inputs=inputs + [sent, found["listing"]], outputs=[], js=several_js,
                                  show_progress="hidden")


def _handler(tab: str, own, others, inputs) -> Callable:
    import gradio as gr

    def queue(request: gr.Request, *values):
        try:
            _task_id, prompt = capture(tab, own, others, inputs, values[:-1],
                                       getattr(request, "username", None), source=sent_from.read(values[-1]))
        except Exception as e:
            say_failure(f"Queue: could not queue {tab}: {e}")
            gr.Warning(f"Could not queue: {e}")
            return
        prompt = " ".join(str(prompt or "").split())
        gr.Info(f"Queued: {prompt[:60] + '…' if len(prompt) > 60 else prompt or '(no prompt)'}")

    return queue


def paste_click(tab: str):
    """
    Forge's own paste on this tab's ↙ button, as the UI was last built:
    the listener whose function is its paste_func, reading the tab's
    prompt. Forge wires it after the extensions' tabs are built, in the
    page's whole Blocks, not the tab's - so it is looked for there, when
    asked, never at wiring. None if not found.
    """
    found = _found.get(tab)
    roots = [found.get("root") if found else None]
    try:
        roots.insert(0, page_blocks())
    except Exception:
        pass
    for root in roots:
        for dep in (getattr(root, "fns", None) or {}).values():
            inputs = list(getattr(dep, "inputs", None) or [])
            if (getattr(getattr(dep, "fn", None), "__name__", None) == "paste_func" and inputs
                    and getattr(inputs[0], "elem_id", None) == f"{tab}_prompt"):
                return dep
    return None


# ----------------------------------------------------- recording a press

def wire_generate_record() -> None:
    """
    Our listener on each Generate's click, while generations are recorded
    (#7): it names what Generate is sent and keeps it under the run's id.
    It runs outside Gradio's queue and shows nothing; Generate's own work
    does not wait for it. Called inside a Blocks our tabs build.
    """
    for tab, found in _found.items():
        if found.get("root") is None:
            continue
        own = generate_click(tab)
        if own is None:
            say(f"Generations: {tab}'s Generate was not found; its records keep no inputs")
            continue
        found["generate"].click(fn=_recorder(tab, own), inputs=list(own.inputs) + [_sent_from_box()], outputs=[],
                                js=_READ_RUN_ID % (_ASK_SENT_FROM % (tab, 1), tab), queue=False,
                                show_progress="hidden")


def _recorder(tab: str, own) -> Callable:
    def record(*values):
        *values, sent = values or (None,)
        job = values[0] if values else None
        if not job:
            return
        try:
            _sent[job] = sent_from.read(sent)
            _pressed[job] = name_inputs(tab, own.inputs, list(values), NoFiles())
        except Exception as e:
            say(f"Generations: could not name {tab}'s inputs for its record: {e}")
            return
        try:
            if generation_inputs.keeping():
                held = generation_inputs.held_images(tab, generate_names(tab), list(values))
                if held:
                    _held[job] = held
        except Exception as e:
            say(f"Generations: could not hold {tab}'s source image for its record: {e}")

    return record


def pressed_inputs(job: Optional[str]) -> Optional[Dict[str, Any]]:
    """The named inputs of the press that started this run, taken: None if
    none was kept for it."""
    return _pressed.pop(job) if job else None


def pressed_source(job: Optional[str]) -> Dict[str, Any]:
    """The image the press that started this run was sent from (#108): {} if none.
    Left for the press's next: a script - X/Y/Z plot, Prompts from file,
    Loopback - makes several generations of one press, under one id."""
    return (_sent.get(job) if job else None) or {}


def pressed_images(job: Optional[str]) -> Dict[str, Any]:
    """The canvases the press that started this run held (#34), taken:
    {input name: image}, empty if none."""
    return (_held.pop(job) if job else None) or {}


# ------------------------------------------------------------ the capture

def default_inputs_folder() -> str:
    """Where tasks keep their files when the setting names none: queue-inputs in the WebUI's folder."""
    return os.path.join(webui_root(), "queue-inputs")


def inputs_folder() -> str:
    """Where tasks keep their files: the setting, else the WebUI's queue-inputs."""
    return str(setting(INPUTS_SETTING) or "").strip() or default_inputs_folder()


def _several_handler(tab: str, own, others, inputs, run_next: Optional[Callable] = None) -> Callable:
    """
    Queue for N checkpoints' press; with `run_next`, Generate for N
    checkpoints': the same task, then run next (_started).
    """
    import gradio as gr

    from . import several

    def queue_several(request: gr.Request, *values):
        names, source = several.read_asked(values[-1])
        try:
            db = get_models_db()
            rows = several.checkpoint_rows(db, names, source, selected_models())
            if len(rows) < 2:
                # As the page refuses it: a task of one row would run as a task of
                # one checkpoint, a script's choice over the row's (#393).
                raise several.Refused("Tick two checkpoints or more. To generate with one, use Queue or Generate.")
            gone = several.gone_task(db, source)
            task_id, prompt = capture(tab, own, others, inputs, values[:-2],
                                      getattr(request, "username", None), checkpoints=rows,
                                      source=sent_from.read(values[-2]))
        except several.Refused as e:
            gr.Warning(str(e))
            return
        except Exception as e:
            say_failure(f"Queue: could not queue {tab} for several checkpoints: {e}")
            gr.Warning(f"Could not queue: {e}")
            return
        prompt = " ".join(str(prompt or "").split())
        shown = prompt[:60] + '…' if len(prompt) > 60 else prompt or '(no prompt)'
        count = f"{len(rows)} checkpoints"
        if run_next is None:
            gr.Info(f"Queued for {count}: {shown}")
        else:
            _started(gr, run_next, task_id, count, shown)
        if gone is not None:
            # The list came from a task deleted since: what each ran with there went with it.
            gr.Info(f"Task #{gone} is deleted, so each checkpoint runs with its usual settings where it has them.")

    return queue_several


def _started(gr, run_next: Callable, task_id: int, count: str, shown: str) -> None:
    """
    Generate for N checkpoints, the task queued: run next, as the Queue tab's
    Run next does - after the running task, or now, a stopped queue started
    for it alone (`alone`: not for tasks an earlier Run next left listed) and
    a paused one left paused - and said. A task whose script is gone, or a
    queue stopping, is left queued: Start it from the Queue tab.
    """
    try:
        answer = run_next([task_id], alone=True)
    except Exception as e:
        say_failure(f"Queue: could not start task #{task_id}: {e}")
        gr.Warning(f"Queued for {count}, but it could not start: {e}. Start it from the Queue tab.")
        return
    if task_id in (answer.get("first") or []):
        after = answer.get("after")
        gr.Info(f"Generating for {count}: {shown}" if after is None
                else f"Queued for {count}, to run once task #{after} ends: {shown}")
        return
    missing = sorted({name for found in answer.get("missing") or [] for name in found.get("missing") or []})
    why = (f"it uses {', '.join(missing)}, which this WebUI no longer has" if missing
           else "the queue is stopping" if answer.get("stopping")
           else "the Queue is off" if answer.get("off")
           else "it could not be put first")
    gr.Warning(f"Queued for {count}, not started: {why}. Start it from the Queue tab.")


def capture(tab: str, own, others, inputs: List[Any], values, username: Optional[str],
            checkpoints: Optional[List[Dict[str, Any]]] = None,
            source: Optional[Dict[str, Any]] = None) -> Tuple[int, str]:
    """
    Store what Generate would be sent as a pending task: with the checkpoint
    and VAE / text encoders Forge has selected, or with `checkpoints`, the
    rows of a task of several (#400).

    Returns:
        (the task's id, its prompt)
    """
    by_component = {id(c): v for c, v in zip(inputs, values)}
    _refresh(others, by_component)
    keeper = Keeper(os.path.join(inputs_folder(), datetime.now().strftime("%Y%m%d-%H%M%S-")
                                 + uuid.uuid4().hex[:8]))
    try:
        named = name_inputs(tab, own.inputs, [by_component[id(c)] for c in own.inputs], keeper)
        if checkpoints is None:
            models = selected_models()
            checkpoints = [{"checkpoint": models["checkpoint"], "modules": models["modules"]}]
        task_id = get_models_db().add_task({
            "install": INSTALL_KEY, "forge": forge_name(), "mode": tab, "inputs": named,
            "checkpoints": checkpoints,
            "username": username,
            **(source or {}),
        })
    except Exception:
        shutil.rmtree(keeper.folder, ignore_errors=True)
        raise
    return task_id, named["fixed"].get("prompt") or ""


def _refresh(others, by_component: Dict[int, Any]) -> None:
    """
    Run Generate's other listeners whose outputs are states Generate reads,
    as its click would - ControlNet's units are refreshed so (#165). A
    listener that fails leaves the state as it was.
    """
    for dep in others:
        outputs = list(dep.outputs or [])
        if getattr(dep, "js", None) or not outputs \
                or any(type(c).__name__ != "State" for c in outputs) \
                or not any(id(c) in by_component for c in outputs):
            continue
        try:
            result = dep.fn(*[by_component[id(c)] for c in dep.inputs])
        except Exception as e:
            say(f"Queue: a listener on Generate failed ({getattr(dep.fn, '__name__', dep.fn)}): {e}")
            continue
        results = [result] if len(outputs) == 1 else list(result)
        for component, value in zip(outputs, results):
            if id(component) in by_component:
                by_component[id(component)] = value


def name_inputs(tab: str, components: List[Any], values: List[Any], keeper: Keeper) -> Dict[str, Any]:
    """Generate's values by name, as a task keeps them."""
    names = generate_names(tab)
    runner = script_runner(tab)
    first_script = len(components) - len(runner.inputs)
    if first_script != len(names):
        raise RuntimeError(f"{tab}'s Generate sends {first_script} inputs before the scripts', "
                           f"and Forge's signature names {len(names)}")
    if any(a is not b for a, b in zip(components[first_script:], runner.inputs)):
        raise RuntimeError(f"{tab}'s Generate does not send its scripts' inputs in their order")

    fixed = {name: _keep(component, value, keeper, name)
             for name, component, value in zip(names, components, values) if name != "id_task"}

    script_values = values[first_script:]
    selected = _keep(runner.inputs[0], script_values[0], keeper, "script")
    title = selected.get(LABEL) if isinstance(selected, dict) else None

    scripts: Dict[str, List[Dict[str, Any]]] = {}
    claimed = {0}
    for script in sorted(runner.scripts, key=lambda s: getattr(s, "args_from", None) or 0):
        start, end = getattr(script, "args_from", None), getattr(script, "args_to", None)
        if start is None or end is None or start >= end:
            continue
        key = unique_key(script_title(script), scripts)
        controls = []
        for at in range(start, end):
            component = runner.inputs[at]
            controls.append({"id": getattr(component, "elem_id", None) or None,
                             "label": getattr(component, "label", None) or None,
                             "value": _keep(component, script_values[at], keeper, f"{key}-{at - start}")})
            claimed.add(at)
        scripts[key] = controls
    loose = [{"at": at, "value": _keep(runner.inputs[at], script_values[at], keeper, f"input-{at}")}
             for at in range(len(runner.inputs)) if at not in claimed]

    named = {"fixed": fixed, "script": None if title in (None, "None") else title, "scripts": scripts}
    if loose:
        named["loose"] = loose
    return named


def script_title(script) -> str:
    try:
        return str(script.title())
    except Exception:
        return type(script).__name__


def unique_key(title: str, taken: Dict[str, Any]) -> str:
    key, n = title, 2
    while key in taken:
        key, n = f"{title} ({n})", n + 1
    return key


# Controls whose value can be a file Gradio uploaded - by any class a control
# is made from, so an extension's own File is one too (#396).
_UPLOADS = ("File", "Files", "UploadButton", "Gallery", "Video", "Audio", "Model3D", "Image")


def _keep(component, value: Any, keeper: Keeper, name: str) -> Any:
    """A value as a task keeps it, by what its control is."""
    if getattr(component, "type", None) == "index" and getattr(component, "choices", None) is not None:
        return _label(component.choices, value)
    if any(cls.__name__ in _UPLOADS for cls in type(component).__mro__):
        return _keep_uploads(value, keeper, name)
    return keeper.keep(value, name)


def _label(choices, value: Any) -> Any:
    """The label an index points at, or the index itself if it is out of range."""
    if value is None:
        return None
    if isinstance(value, list):
        return [_label(choices, v) for v in value]
    if isinstance(value, int) and 0 <= value < len(choices):
        choice = choices[value]
        return {LABEL: choice[0] if isinstance(choice, (tuple, list)) else choice}
    return {LABEL: None, "index": value}


def _keep_uploads(value: Any, keeper: Keeper, name: str) -> Any:
    """Files Gradio uploaded are copied: its own copies do not outlive it."""
    if isinstance(value, str) and os.path.isfile(value):
        return keeper.keep_file(value)
    if isinstance(value, (list, tuple)):
        kept = [_keep_uploads(v, keeper, f"{name}-{i}") for i, v in enumerate(value)]
        return kept if isinstance(value, list) else {"__tuple__": kept}
    return keeper.keep(value, name)
