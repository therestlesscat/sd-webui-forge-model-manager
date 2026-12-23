"""
A checkpoint picked by hand in Forge's top bar (#489): what the page sets for
it when the boxes beside the Checkpoint box are ticked - its VAE / text
encoders and its usual settings - and the UI preset it belongs to.

The VAE / text encoders are decided as a press of several checkpoints decides
them for one of its runs (scheduler/several.py, `_decide`), against the
checkpoint the pick replaced in place of the one Forge had selected: a
checkpoint of the same family that needs from outside what that one needed
keeps the control as it is; one of the same family that needs other kinds
gets Send's pick for its own file, the control's modules first where it needs
their kind (#464); one of another family gets Send's pick for it. Unlike the
press, a kind this WebUI lacks is said, not refused: the pick has happened.

The usual settings are #378's, asked as the press asks them for a list ticked
in txt2img: a pick with no image behind it is another model's to the image
it does not have, so its usual settings apply. The page asks for them here
to say what will be set; the tab's hidden button (scheduler/load.py,
`usual_values`) works them out again and sets them, as the page sends the
tick, never the values.
"""
from typing import Any, Dict, List, Optional

from . import forge_host

# The fifth setting's key in the usual settings, by what forge_host.extra_cfg names.
FIFTH_KEYS = {"distilled": "distilled_cfg", "shift": "shift"}


def pick_answer(db, checkpoint: str, replaced: str = "", modules: bool = False,
                usual: bool = False) -> Dict[str, Any]:
    """
    For a checkpoint Forge lists by `checkpoint`, picked in place of
    `replaced`: {listed, checkpoint, preset, offered, extra} - `offered`
    whether this WebUI's UI Preset control offers that preset, which only
    then is asked to be switched to - and with `modules` its
    VAE / text encoders (module_answer), with `usual` its usual settings
    (usual_answer). A name Forge does not list answers {listed: False}, and
    nothing is read.
    """
    from .scheduler.several import _found
    from .send_plan import picked_model
    if not forge_host.checkpoint_listed(checkpoint):
        return {"listed": False}
    path = forge_host.checkpoint_file(checkpoint) or ""
    found = _found(db, picked_model, path)
    presets = forge_host.available_presets()
    answer: Dict[str, Any] = {"listed": True, "checkpoint": checkpoint, "preset": found.preset or None,
                              "offered": bool(found.preset) and (presets is None or found.preset in presets),
                              "extra": forge_host.extra_cfg(found.preset)}
    if modules:
        answer["modules"] = module_answer(db, path, found, replaced)
    if usual:
        answer["usual"] = usual_answer(db, checkpoint)
    return answer


def module_answer(db, path: str, found: Any, replaced: str) -> Dict[str, Any]:
    """
    What the VAE / Text Encoder control gets: {keep: True} to leave it as it
    is - and `unknown` where the file's family could not be read, which the
    press refuses - or {keep: False, target, missing, not_found, bundled}, as
    send.family_plan answers: the labels to select, the kinds this WebUI
    offers none of, the files the settings name that Forge does not list, and
    the kinds the file holds itself.
    """
    from .scheduler.several import _found, _labels, _needs
    from .send import family_plan
    from .send_plan import picked_model
    if not found.preset:
        return {"keep": True, "unknown": True}
    replaced_path = forge_host.checkpoint_file(replaced) if replaced else None
    before = _found(db, picked_model, replaced_path) if replaced_path else None
    same = bool(before is not None and before.preset == found.preset)
    if same and _needs(before) == _needs(found):
        return {"keep": True}
    on_screen = _labels(forge_host.selected_models().get("modules") or []) if same else []
    plan = family_plan(db, path, found, on_screen)
    return {"keep": False, "target": list(plan["target"]), "missing": list(plan["missing"]),
            "not_found": list(plan["not_found"]), "bundled": list(plan["bundled"])}


def usual_answer(db, checkpoint: str) -> Dict[str, Any]:
    """
    A checkpoint's usual settings as a pick sets them: {values, in_place_of,
    source, uses, extra, unset, not_listed} - the values usual_settings.applied
    keeps, by key, with the person's stand-ins, and the names those replace (#507); "yours", "civitai" or None; how many uses record a setting; the fifth
    setting its preset takes; the keys too few uses record, or none; and the
    settings this WebUI does not list, {key, value} - a sampler it lacks -
    each of which stays as it is, said apart.
    """
    from .usual_settings import applied, usual, with_stand_ins
    found = usual(db, checkpoint, {"use_checkpoint": checkpoint}, own=False)
    values, in_place_of = with_stand_ins(applied(found) or {})
    rows: List[Dict[str, Any]] = found.get("settings") or []
    return {"values": values, "in_place_of": in_place_of, "source": found.get("source"), "uses": int(found.get("uses") or 0),
            "extra": found.get("extra"),
            "unset": [row["key"] for row in rows if row.get("key") not in values and not row.get("missing")],
            "not_listed": [{"key": row["key"], "value": row.get("value")} for row in rows
                           if row.get("key") not in values and row.get("missing")]}


def fifth_taken(extra: Optional[str], preset: Optional[str]) -> bool:
    """
    Whether the UI preset selected now takes the checkpoint's fifth setting
    (`extra`, forge_host.extra_cfg's word): Neo has one slider for both, so a
    Flux Distilled CFG Scale under xl, whose slider is Shift, is not set. The
    original Forge's `all` shows the slider, as Distilled CFG Scale.
    """
    if not extra:
        return False
    if forge_host.extra_cfg(preset) == extra:
        return True
    return extra == "distilled" and preset == "all" and not forge_host.is_neo()
