"""
Names other tools give a sampler or a schedule type of this WebUI's (#507).

Forge knows each of its samplers and schedule types by its label, its aliases
and, for a sampler, its k-diffusion function's name (forge_host.sampler_names),
and Send matches an image's names by those (#309). The exact matches here are
names it knows by none of them. A pair is in the list only where the code
behind both names was read and does the same: a name that is only close would
be another sampler, used with nothing said. Left out so: ComfyUI's
`gradient_estimation_cfg_pp` and `res_multistep_ancestral_cfg_pp`, which Neo's
extra samplers extension runs another way under those names; its
`dpmpp_2s_ancestral`, which is Neo's DPM++ 2s a RF for flow models alone; and
RES4LYF's `linear/euler` and the like, which add noise at each step.

And the names the person chose a stand-in for, as the setting keeps them
(`read_stand_ins`): JSON text, a sampler's and a schedule type's apart, each
name as the image writes it - a sampler's whole, any schedule type at its end
included - with this WebUI's name to use, or "" for an exact match turned off;
and, beside a sampler's, the schedule type for an image that gives none this
WebUI has (`sampler_types`). How names are compared, and what a stand-in does
to a Send, is send.py's (`_with_exact`, `_sent_as`).
"""
import json
from typing import Any, Dict, Optional, Tuple

STAND_INS_SETTING = "model_manager_send_stand_ins"
# In the order the text holds them, sorted as its names are.
GROUPS = ("sampler_types", "samplers", "schedule_types")

# The names of one sampler, this WebUI's label among them.
EXACT_SAMPLERS = (
    # The original Forge's: `dpmpp_2m_sde` run with the solver type heun, as
    # ComfyUI's is. Forge names both it and DPM++ 2M SDE by that one function.
    ("DPM++ 2M SDE Heun", "dpmpp_2m_sde_heun"),
    # reForge's label. Its eta and s_noise can be changed there; the same at their defaults.
    ("Euler a CFG++", "Euler Ancestral CFG++"),
    # One entry of Neo's, whose label its setting Forbidden Knowledge switches.
    ("DPM++ 2s a RF", "Flux Realistic"),
)
EXACT_SCHEDULERS = (
    ("DDIM", "ddim_uniform"),
    # Neo's extra samplers extension and RES4LYF: beta with alpha 0.5 and beta 0.7.
    ("Beta 57", "Beta57 (RES4LYF)"),
)

# Schedule types ComfyUI, RES4LYF and other add-ons of ComfyUI's write at the end
# of a sampler's name, known as one also where this WebUI has none of them:
# `er_sde_beta57` is ER SDE. A name in common use for something else is left
# out: `custom`, which also ends the names of samplers.
KNOWN_SCHEDULERS = ("ddim_uniform", "linear_quadratic", "kl_optimal", "beta57", "bong_tangent",
                    "FlowMatchEulerDiscreteScheduler", "MOSS Shift Scheduler", "beta_1_1", "capitanZiT", "ays_30+",
                    "sigmoid_offset")


def check_stand_ins(text: Any) -> Tuple[Optional[str], Any]:
    """
    Whether a value may be saved to the setting, as check_value asks. Returns
    (the reason it may not, None) or (None, the text to save): its names
    sorted, with no spaces, as the window's JSON.stringify writes it - and
    empty when nothing is chosen, so a save of what was there is no change.
    A stand-in this WebUI does not have is saved: its extension may come back.
    """
    if not isinstance(text, str):
        return "must be text", None
    if not text.strip():
        return None, ""
    try:
        data = json.loads(text)
    except (ValueError, RecursionError):
        # RecursionError: edited by hand, nested thousands deep.
        return "must be JSON text", None
    if not isinstance(data, dict) or set(data) - set(GROUPS):
        return "must hold samplers, sampler_types and schedule_types alone", None
    kept = {}
    for group in GROUPS:
        names = data.get(group) or {}
        if not isinstance(names, dict) or not all(n.strip() and isinstance(v, str) for n, v in names.items()):
            return f"must give each name in {group} one name to use, or none", None
        if names:
            kept[group] = {n: names[n] for n in sorted(names)}
    return None, json.dumps(kept, ensure_ascii=False, separators=(",", ":")) if kept else ""


def read_stand_ins(text: Any) -> Dict[str, Dict[str, str]]:
    """The setting's names by group; none where its text is not of that shape."""
    reason, checked = check_stand_ins(text)
    data = json.loads(checked) if not reason and checked else {}
    return {group: data.get(group) or {} for group in GROUPS}
