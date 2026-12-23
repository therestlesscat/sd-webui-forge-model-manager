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

Data alone, with nothing imported: the matching is send.py's (`_with_exact`).
"""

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

# Schedule types ComfyUI and RES4LYF write at the end of a sampler's name, known
# as one also where this WebUI has none of them: `er_sde_beta57` is ER SDE.
KNOWN_SCHEDULERS = ("ddim_uniform", "linear_quadratic", "kl_optimal", "beta57", "bong_tangent")
