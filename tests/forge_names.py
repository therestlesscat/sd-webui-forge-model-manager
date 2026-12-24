"""
The samplers and schedule types each WebUI has, as `forge_host.sampler_names`
and `scheduler_names` give them (#507): the label, then the other names Forge
knows it by. Copied from both WebUIs' tables, not whole: the ones the checks
need. `EXTRA` is what Neo's extra samplers extension adds, as far as they do.

`install(host, neo())` puts them into `forge_host`, under `send.forge_lists`:
a suite that replaces `forge_lists` itself skips the exact matches it adds.
It returns what puts the stub's back.

`parsed` and `pasted` are Forge's own two steps of a paste, for what the two
boxes end up holding.
"""
import json
import re

# Both WebUIs' `re_param` (modules/infotext_utils.py).
_PARAM = re.compile(r'\s*([\w\s\-\/]+):\s*("(?:\\.|[^\\"])+"|[^,]*)(?:,|$)')

_NEO_SAMPLERS = [
    ("DPM++ 2M", ["k_dpmpp_2m", "dpmpp_2m"]), ("DPM++ SDE", ["k_dpmpp_sde", "dpmpp_sde"]),
    ("DPM++ 2M SDE", ["k_dpmpp_2m_sde", "dpmpp_2m_sde"]), ("DPM++ 3M SDE", ["k_dpmpp_3m_sde", "dpmpp_3m_sde"]),
    ("DPM++ 2s a RF", ["sample_dpmpp_2s_ancestral_RF", "dpmpp_2s_ancestral_RF"]),
    ("Euler a", ["k_euler_a", "k_euler_ancestral", "euler_ancestral"]), ("Euler", ["k_euler", "euler"]),
    ("ER SDE", ["er_sde"]), ("LCM", ["k_lcm", "lcm"]), ("LMS", ["k_lms", "lms"]), ("Heun", ["k_heun", "heun"]),
    ("DPM2", ["k_dpm_2", "dpm_2"]), ("Res Multistep", ["res_multistep"]), ("Restart", ["restart"]),
    ("UniPC", ["unipc"]), ("DDIM", ["ddim"]), ("PLMS", ["plms"]), ("DPM++ 2M CFG++", ["dpmpp_2m_cfg_pp"]),
    ("Euler a CFG++", ["euler_ancestral_cfg_pp"]), ("Euler CFG++", ["euler_cfg_pp"])]
_NEO_SCHEDULERS = [
    ("Automatic", ["automatic"]), ("Karras", ["karras"]), ("Exponential", ["exponential"]), ("Normal", ["normal"]),
    ("Simple", ["simple"]), ("Uniform", ["uniform"]), ("SGM Uniform", ["sgm_uniform", "SGMUniform"]),
    ("Linear Quadratic", ["linear_quadratic"]), ("KL Optimal", ["kl_optimal"]), ("DDIM", ["ddim"]),
    ("Beta", ["beta"]), ("Turbo", ["turbo"]), ("Bong Tangent", ["bong_tangent"])]
_ORIGINAL_SAMPLERS = [
    ("DPM++ 2M", ["k_dpmpp_2m", "dpmpp_2m"]), ("DPM++ SDE", ["k_dpmpp_sde", "dpmpp_sde"]),
    ("DPM++ 2M SDE", ["k_dpmpp_2m_sde", "dpmpp_2m_sde"]), ("DPM++ 2M SDE Heun", ["k_dpmpp_2m_sde_heun", "dpmpp_2m_sde"]),
    ("DPM++ 2S a", ["k_dpmpp_2s_a", "dpmpp_2s_ancestral"]), ("Euler a", ["k_euler_a", "k_euler_ancestral", "euler_ancestral"]),
    ("Euler", ["k_euler", "euler"]), ("Heun", ["k_heun", "heun"]), ("DPM2", ["k_dpm_2", "dpm_2"]),
    ("DPM2 a", ["k_dpm_2_a", "dpm_2_ancestral"]), ("HeunPP2", ["heunpp2"]), ("DDIM", ["ddim"]), ("UniPC", ["unipc"])]
_ORIGINAL_SCHEDULERS = [
    ("Automatic", ["automatic"]), ("Uniform", ["uniform"]), ("Karras", ["karras"]), ("Exponential", ["exponential"]),
    ("SGM Uniform", ["sgm_uniform", "SGMUniform"]), ("KL Optimal", ["kl_optimal"]), ("Simple", ["simple"]),
    ("Normal", ["normal"]), ("DDIM", ["ddim"]), ("Beta", ["beta"])]
EXTRA = ([("Gradient Estimation CFG++", ["gradient_estimation_cfg++"])], [("Beta 57", ["beta_57"])])


def neo(extra=False, forbidden=False):
    """Forge Neo's lists; `extra`: with its extra samplers extension;
    `forbidden`: its setting Forbidden Knowledge on, which renames one sampler."""
    samplers = [("Flux Realistic" if forbidden and label == "DPM++ 2s a RF" else label, names)
                for label, names in _NEO_SAMPLERS]
    return (samplers + EXTRA[0], _NEO_SCHEDULERS + EXTRA[1]) if extra else (samplers, list(_NEO_SCHEDULERS))


def original():
    """The original Forge's lists."""
    return list(_ORIGINAL_SAMPLERS), list(_ORIGINAL_SCHEDULERS)


def install(host, lists):
    before = host.sampler_names, host.scheduler_names
    host.sampler_names, host.scheduler_names = lambda: lists[0], lambda: lists[1]

    def restore():
        host.sampler_names, host.scheduler_names = before
    return restore


def parsed(text, lists):
    """A text's settings line as each WebUI's parse_generation_parameters gives
    it, unquoted, with what it fills in: Neo a sampler and Simple, the original Automatic.
    Civitai's Undefined is Euler and Simple to both."""
    last = text.strip().split('\n')[-1].replace('Sampler: Undefined,', 'Sampler: Euler, Schedule type: Simple,')
    fields = {k.strip(): v.strip() for k, v in _PARAM.findall(last)}
    fields = {k: json.loads(v) if len(v) > 1 and v[0] == v[-1] == '"' else v for k, v in fields.items()}
    original_forge = ('HeunPP2', ['heunpp2']) in lists[0]
    filled = {'Schedule type': 'Automatic'} if original_forge else {'Sampler': 'Euler', 'Schedule type': 'Simple'}
    return {**filled, **fields}


def pasted(fields, lists):
    """What a paste of those fields sets the two boxes to: get_sampler_and_scheduler,
    the same in both WebUIs (modules/sd_samplers.py). A sampler it does not know is the first."""
    name, found = fields.get('Sampler') or lists[0][0][0], lists[1][0][0]
    for label, others in lists[1]:
        if fields.get('Schedule type') in (label, others[0]):
            found = label
    for label, others in lists[1]:
        for option in (label, *others):
            if name.endswith(' ' + option):
                name, found = name[:-len(option) - 1], label
                break
    return [name if name in [s for s, _ in lists[0]] else lists[0][0][0], found]
