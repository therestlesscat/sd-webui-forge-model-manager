"""
The extension's settings, read one way (model_manager/forge_host.py, #82).

Each setting used to be read where it was used, with its default written
beside every read. DEFAULTS is the one list now: Settings -> Model Manager
registers from it, and setting() reads by it. What is checked: registration
registers every setting in the table and no other, each with the table's
default; setting() answers what Forge holds, else the table's default - also
where there is no WebUI to ask - and refuses a name the table does not have;
every name the extension asks for, by a literal or a constant, is in the table.
"""
import ast
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402

opts = webui_stub.install()

try:
    import gradio                                       # noqa: F401
except ImportError:
    print('gradio is not installed; run this with the WebUI\'s python')
    sys.exit(0)

from modules import shared                               # noqa: E402  (webui_stub's)
import model_manager.forge_host as host                  # noqa: E402
from model_manager.ui import settings as ui_settings     # noqa: E402

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


# --------------------------------------------------------------- registering
# Forge's option types, as far as registering needs them.
class Info(object):
    def __init__(self, default=None, **kwargs):
        self.default = default

    def info(self, *args, **kwargs):
        return self


class Registry(object):
    def __init__(self):
        self.data, self.options = {}, {}

    def add_option(self, key, info):
        self.options[key] = info


registry = Registry()
shared.opts, shared.OptionInfo, shared.OptionHTML = registry, Info, lambda *a, **k: Info()
try:
    ui_settings.on_ui_settings()
finally:
    shared.opts = opts
registered = {key: info.default for key, info in registry.options.items()
              if key != 'model_manager_modules_explanation'}       # text, not a setting
check('Settings -> Model Manager registers every setting in the table, and no other',
      sorted(registered), sorted(host.DEFAULTS))
check('each with the table\'s default',
      {key: value for key, value in registered.items() if value != host.DEFAULTS.get(key)}, {})
check('a file in parts (#282): on, over 4 connections, by default',
      [registered.get('model_manager_download_in_parts'), registered.get('model_manager_connections_per_file')],
      [True, 4])

# ------------------------------------------------------------------- reading
opts.__dict__.clear()
check('a setting Forge holds nothing for reads as its default, every one of them',
      {key: host.setting(key) for key in host.DEFAULTS}, host.DEFAULTS)
opts.model_manager_page_size = 35
opts.model_manager_civitai_sfw_fill_page = True
check('one it holds reads as held',
      (host.setting('model_manager_page_size'), host.setting('model_manager_civitai_sfw_fill_page')),
      (35, True))
check('and there is a WebUI to ask', host.available(), True)

try:
    host.setting('model_manager_page_sise')
    check('a name the table does not have is refused', 'answered', 'KeyError')
except KeyError:
    pass

held = sys.modules['modules']
sys.modules['modules'] = None                            # no WebUI: importing it fails
try:
    check('with no WebUI there is none to ask', host.available(), False)
    check('and every setting reads as its default',
          {key: host.setting(key) for key in host.DEFAULTS}, host.DEFAULTS)
finally:
    sys.modules['modules'] = held

# An upscaler is named as Forge lists it (#134): by its file name in both
# WebUIs, but for the original Forge's built-ins ("R-ESRGAN 4x+"), and only
# once Forge has read it - at startup. So Forge is asked, by the file.
class Scaler:
    def __init__(self, name, data_path):
        self.name, self.data_path = name, data_path


shared = sys.modules['modules.shared']
ultrasharp = os.path.join(TESTS, 'work', 'ESRGAN', '4x-UltraSharp.pth')
shared.sd_upscalers = [Scaler('None', None), Scaler('Lanczos', None),
                       Scaler('R-ESRGAN 4x+', 'https://github.com/xinntao/RealESRGAN_x4plus.pth'),
                       Scaler('4x-UltraSharp', ultrasharp)]
check('an upscaler is named as Forge lists it, found by its file, case aside',
      host.upscaler_name(ultrasharp.upper()), '4x-UltraSharp')
check('one Forge does not list has no name',
      host.upscaler_name(os.path.join(TESTS, 'work', 'ESRGAN', 'added-since.pth')), None)
shared.latent_upscale_modes = {'Latent': {}, 'Latent (nearest)': {}}
check('Hires fix\'s upscalers as its dropdown lists them: the latent modes, then every upscaler (#309)',
      host.hires_upscalers(), ['Latent', 'Latent (nearest)', 'None', 'Lanczos', 'R-ESRGAN 4x+', '4x-UltraSharp'])
del shared.latent_upscale_modes
del shared.sd_upscalers
check('nor does any, with no list to ask', host.upscaler_name(ultrasharp), None)

# A sampler and a schedule type by the other names Forge knows them by
# (#309): ComfyUI's name for a sampler is the k-diffusion function it runs,
# without `sample_`. Both WebUIs define them so.
import types                                             # noqa: E402
samplers_mod, schedulers_mod = sys.modules['modules.sd_samplers'], sys.modules['modules.sd_schedulers']
held_samplers, held_schedulers = samplers_mod.all_samplers, schedulers_mod.schedulers
class Entry(object):
    def __init__(self, name, aliases=None, label=None):
        self.name, self.aliases, self.label = name, aliases, label or name
samplers_mod.all_samplers = [Entry('Euler a', ['k_euler_a', 'k_euler_ancestral']), Entry('Euler a CFG++', ['euler_ancestral_cfg_pp']),
                             Entry('DPM++ 2M SDE', ['k_dpmpp_2m_sde']), Entry('DPM++ 2M SDE Heun', ['k_dpmpp_2m_sde_heun'])]
schedulers_mod.schedulers = [Entry('automatic', None, 'Automatic'), Entry('sgm_uniform', ['SGMUniform'], 'SGM Uniform')]
kdiffusion = types.ModuleType('modules.sd_samplers_kdiffusion')
kdiffusion.samplers_k_diffusion = [('Euler a', 'sample_euler_ancestral', ['k_euler_a', 'k_euler_ancestral'], {}),
                                   ('DPM++ 2M SDE', 'sample_dpmpp_2m_sde', ['k_dpmpp_2m_sde'], {}),
                                   ('DPM++ 2M SDE Heun', 'sample_dpmpp_2m_sde', ['k_dpmpp_2m_sde_heun'], {}),
                                   ('Restart', object(), ['restart'], {})]
sys.modules['modules.sd_samplers_kdiffusion'] = kdiffusion
check('each sampler with its aliases and its k-diffusion function without sample_',
      host.sampler_names(), [('Euler a', ['k_euler_a', 'k_euler_ancestral', 'euler_ancestral']),
                             ('Euler a CFG++', ['euler_ancestral_cfg_pp']), ('DPM++ 2M SDE', ['k_dpmpp_2m_sde', 'dpmpp_2m_sde']),
                             ('DPM++ 2M SDE Heun', ['k_dpmpp_2m_sde_heun', 'dpmpp_2m_sde'])])
check('each schedule type by its label, with its name and aliases', host.scheduler_names(),
      [('Automatic', ['automatic']), ('SGM Uniform', ['sgm_uniform', 'SGMUniform'])])
del sys.modules['modules.sd_samplers_kdiffusion']
check('no table of functions: the aliases alone', host.sampler_names()[0], ('Euler a', ['k_euler_a', 'k_euler_ancestral']))
samplers_mod.all_samplers, schedulers_mod.schedulers = held_samplers, held_schedulers

# ----------------------------------------------------- every name asked for
# setting(KEY) with KEY a literal, or a module constant holding one. A name
# built at run time (a preset's, a card size's) is checked where it is built.
PACKAGE = os.path.join(ROOT, 'model_manager')
trees, constants = {}, {}
for folder, _, files in os.walk(PACKAGE):
    for name in files:
        if name.endswith('.py'):
            path = os.path.join(folder, name)
            trees[path] = ast.parse(open(path, encoding='utf-8').read(), path)
            for node in trees[path].body:
                if isinstance(node, ast.Assign) and isinstance(node.value, ast.Constant):
                    for target in node.targets:
                        if isinstance(target, ast.Name):
                            constants.setdefault(target.id, set()).add(node.value.value)

asked, unknown = 0, []
for path, tree in sorted(trees.items()):
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and getattr(node.func, 'id', None) == 'setting' and node.args:
            arg = node.args[0]
            if isinstance(arg, ast.Constant):
                names = {arg.value}
            elif isinstance(arg, ast.Name) and arg.id in constants:
                names = constants[arg.id]
            else:
                continue
            asked += 1
            unknown += ['%s:%d %s' % (os.path.relpath(path, ROOT), node.lineno, n)
                        for n in names if n not in host.DEFAULTS]
check('every setting the extension asks for by name is in the table', unknown, [])
check('and it asks for them that way (a count that cannot be zero)', asked > 20, True)

# ---------------------------------------- which embeddings a model loads
# Forge loads an embedding only if it is made for the model's kind, and skips
# the rest without a word (#179): each engine's embedding_expected_shape. The
# two WebUIs run different engines, read from their own code.
real_is_neo = host.is_neo
# Asked by name, so code without it fails these checks rather than the suite.
embedding_kind = getattr(host, 'embedding_kind', lambda *a: 'missing')
kinds = {}
for neo in (True, False):
    host.is_neo = lambda neo=neo: neo
    kinds[neo] = [embedding_kind(c) for c in ('SD15', 'SDXL', 'Flux', 'Chroma', 'QwenImage', 'Mugen', 'SD20', 'SD3')]
host.is_neo = real_is_neo
check('Neo: SD 1.5 and Flux load SD 1.x embeddings, SDXL and Mugen SDXL ones, the rest none',
      kinds[True], ['sd', 'xl', 'sd', 'none', 'none', 'xl', 'none', 'none'])
check('the original Forge: SD 2.x its own kind, SD 3 SD 1.x ones, and no Mugen',
      kinds[False], ['sd', 'xl', 'sd', 'none', 'none', 'none', 'sd2', 'sd'])
check('with no model class, the UI preset says it for SD and SDXL alone, else not known',
      [embedding_kind(None, p) for p in ('sd', 'xl', 'flux', None)], ['sd', 'xl', None, None])

# -------------------------------- what a preset takes beside CFG (#378)
# Neo says by its presets module (`use_distill`, `use_shift`, over its
# DISTILL and SHIFT tables); the original Forge has Distilled CFG Scale for
# its flux preset alone, and no Shift.
presets = types.ModuleType('modules_forge.presets')
presets.use_distill = lambda arch: arch in ('flux',)
presets.use_shift = lambda arch: arch in ('xl', 'lumina', 'zit', 'wan', 'anima', 'ernie', 'pid', 'krea', 'moss')
held_presets = sys.modules.get('modules_forge.presets')
sys.modules['modules_forge.presets'] = presets
extra_cfg = getattr(host, 'extra_cfg', lambda preset: 'missing')
ALL = ('sd', 'xl', 'flux', 'klein', 'qwen', 'lumina', 'zit', 'wan', 'anima', 'ernie', 'pid', 'krea', 'qwen21', 'moss', 'unheard', None, '')
answers = {}
for neo in (True, False):
    host.is_neo = lambda neo=neo: neo
    answers[neo] = {p: extra_cfg(p) for p in ALL}
presets.use_distill = lambda arch: 1 / 0
host.is_neo = lambda: True
broken = extra_cfg('flux')
host.is_neo = real_is_neo
if held_presets is None:
    del sys.modules['modules_forge.presets']
else:
    sys.modules['modules_forge.presets'] = held_presets
check('31. Neo: Distilled CFG Scale for flux, Shift for its nine shift presets, nothing for the rest',
      answers[True], {'sd': None, 'xl': 'shift', 'flux': 'distilled', 'klein': None, 'qwen': None,
                      'lumina': 'shift', 'zit': 'shift', 'wan': 'shift', 'anima': 'shift', 'ernie': 'shift',
                      'pid': 'shift', 'krea': 'shift', 'qwen21': None, 'moss': 'shift', 'unheard': None, None: None, '': None})
check('    the original Forge: Distilled CFG Scale for flux alone, never a Shift',
      answers[False], {p: 'distilled' if p == 'flux' else None for p in ALL})
check('    Neo\'s module failing to answer: nothing, not an error', broken, None)

# ------------------------------------ what Forge will load next (#393)
# A script's choice of checkpoint for one image, as Neo's X/Y/Z plot makes it:
# Forge's loading parameters rebuilt - a new object - naming another file than
# the selection. Forge stood in: its model data and its checkpoint names.
def ckpt(name, filename):
    return types.SimpleNamespace(name=name, filename=filename)


ALPHA = ckpt('alpha.safetensors [aaaa1111]', os.path.join('models', 'alpha.safetensors'))
GAMMA = ckpt('gamma.safetensors', os.path.join('models', 'gamma.safetensors'))
model_data = types.SimpleNamespace(forge_loading_parameters={'checkpoint_info': GAMMA})
sd_models = types.ModuleType('modules.sd_models')
sd_models.model_data = model_data
sd_models.checkpoint_aliases = {ALPHA.name: ALPHA, 'alpha.safetensors': ALPHA, GAMMA.name: GAMMA,
                                'gamma.safetensors [cccc3333]': GAMMA}
held_sd_models = sys.modules.get('modules.sd_models')
sys.modules['modules.sd_models'] = sd_models
held_selected = shared.opts.__dict__.get('sd_model_checkpoint', 'unset')
shared.opts.sd_model_checkpoint = 'gamma.safetensors'
said, real_say = [], host.say
host.say = said.append
loading_parameters = getattr(host, 'loading_parameters', lambda: 'missing')
script_checkpoint = getattr(host, 'script_checkpoint', lambda since: 'missing')
try:
    noted = loading_parameters()
    check('32. what Forge will load next: its loading parameters, the very object',
          noted is model_data.forge_loading_parameters, True)
    model_data.forge_loading_parameters = {'checkpoint_info': ALPHA}
    check("    rebuilt since the note and naming another file than the selection: that checkpoint, by Forge's name",
          script_checkpoint(noted), 'alpha.safetensors [aaaa1111]')
    check('    the noted object itself, whatever it names: none',
          script_checkpoint(model_data.forge_loading_parameters), None)
    model_data.forge_loading_parameters = {'checkpoint_info': ckpt('gamma.safetensors [cccc3333]', GAMMA.filename)}
    check("    rebuilt, naming the selection's own file by another name: none", script_checkpoint(noted), None)
    model_data.forge_loading_parameters = {'checkpoint_info': ALPHA}
    shared.opts.sd_model_checkpoint = 'renamed.safetensors'
    check("    a selection Forge cannot find: none, not the first checkpoint Forge falls back on",
          script_checkpoint(noted), None)
    shared.opts.sd_model_checkpoint = 'gamma.safetensors'
    model_data.forge_loading_parameters = {'checkpoint_info': ckpt('gone.safetensors', 'gone.safetensors')}
    check('    naming a checkpoint Forge no longer lists: none', script_checkpoint(noted), None)
    model_data.forge_loading_parameters = {}
    check('    none built yet: none', script_checkpoint(noted), None)
    check('    nothing said while Forge answers', said, [])
    del sys.modules['modules.sd_models']
    check('    no model data to ask: none, every time',
          (loading_parameters(), script_checkpoint(noted), loading_parameters()), (None, None, None))
    check('    and said once', len(said), 1)
finally:
    host.say = real_say
    if held_sd_models is None:
        sys.modules.pop('modules.sd_models', None)
    else:
        sys.modules['modules.sd_models'] = held_sd_models
    if held_selected == 'unset':
        shared.opts.__dict__.pop('sd_model_checkpoint', None)
    else:
        shared.opts.sd_model_checkpoint = held_selected

# ---------------- an X/Y/Z Checkpoint name axis, and Forge's load (#393)
# The press's script and its arguments as Forge keeps them: the chosen
# script's number, then each script's own arguments - X/Y/Z's X, Y and Z
# types numbers into its list of axis kinds. Stood in after both Forges'
# scripts.py and xyz_grid.py; only a live run checks this reading.
def apply_checkpoint(p, x, xs):
    pass


def apply_seed(p, x, xs):
    pass


AXES = [types.SimpleNamespace(label='Nothing', apply=lambda p, x, xs: None),
        types.SimpleNamespace(label='Seed', apply=apply_seed),
        types.SimpleNamespace(label='Checkpoint name', apply=apply_checkpoint),
        # A kind is known by the function it applies, never by its label.
        types.SimpleNamespace(label='Checkpoint name', apply=apply_seed)]
XYZ = types.SimpleNamespace(current_axis_options=AXES, args_from=3, args_to=12)
PLAIN = types.SimpleNamespace(args_from=12, args_to=14)        # a script with no axes
SCRIPTS = types.SimpleNamespace(selectable_scripts=[PLAIN, XYZ, None])    # Forge's own run skips a None


def press(index, x=0, y=0, z=0):
    return types.SimpleNamespace(scripts=SCRIPTS, script_args=[index, 'a', 'b', x, '', None, y, '', None, z, '', None,
                                                               'p', 'q'])


checkpoint_axis = getattr(host, 'checkpoint_axis', lambda p: 'missing')
load_next = getattr(host, 'load_next', lambda name: 'missing')


def cell_choice(since):
    """script_checkpoint with an X/Y/Z Checkpoint name axis noted; before #393's
    second commit it took no such word, and fails a check rather than the suite."""
    try:
        return host.script_checkpoint(since, True)
    except TypeError:
        return 'takes no axis'


said, real_say = [], host.say
host.say = said.append
check('33. the press\'s script is an X/Y/Z plot with a Checkpoint name axis: at X, at Y, at Z',
      [checkpoint_axis(press(2, x=2)), checkpoint_axis(press(2, y=2)), checkpoint_axis(press(2, z=2))],
      [True, True, True])
check('    no script, another script, an axis of another kind, one only labelled so, a kind out of range,'
      ' short arguments, an empty entry: no',
      [checkpoint_axis(press(0, x=2)), checkpoint_axis(press(1, x=2)), checkpoint_axis(press(2, x=1, y=1)),
       checkpoint_axis(press(2, x=3)), checkpoint_axis(press(2, x=9)),
       checkpoint_axis(types.SimpleNamespace(scripts=SCRIPTS, script_args=[2, 'a'])), checkpoint_axis(press(3, x=2))],
      [False] * 7)
check('    nothing said while it reads', said, [])
unreadable = types.SimpleNamespace(scripts=types.SimpleNamespace(), script_args=[2])
check('    scripts it cannot read: no, every time, and said once',
      (checkpoint_axis(unreadable), checkpoint_axis(unreadable), len(said)), (False, False, 1))

refreshed = []
main_entry = types.ModuleType('modules_forge.main_entry')
main_entry.refresh_model_loading_parameters = lambda: refreshed.append('rebuilt')
held_entry = sys.modules.get('modules_forge.main_entry')
held_forge = sys.modules.get('modules_forge')
forge_package = held_forge or types.ModuleType('modules_forge')
held_attr = getattr(forge_package, 'main_entry', 'unset')
forge_package.main_entry = main_entry
sys.modules['modules_forge'] = forge_package
sys.modules['modules_forge.main_entry'] = main_entry
model_data = types.SimpleNamespace(forge_loading_parameters={'checkpoint_info': GAMMA})
sd_models = types.ModuleType('modules.sd_models')
sd_models.model_data = model_data
sd_models.checkpoint_aliases = {ALPHA.name: ALPHA, 'alpha.safetensors': ALPHA, GAMMA.name: GAMMA,
                                'gamma.safetensors [cccc3333]': GAMMA}
held_sd_models = sys.modules.get('modules.sd_models')
sys.modules['modules.sd_models'] = sd_models
held_selected = shared.opts.__dict__.get('sd_model_checkpoint', 'unset')
shared.opts.sd_model_checkpoint = 'gamma.safetensors'
said.clear()
try:
    noted = host.loading_parameters()
    model_data.forge_loading_parameters = {'checkpoint_info': ckpt('gamma.safetensors [cccc3333]', GAMMA.filename)}
    check("    with that axis, loading parameters rebuilt naming the selection: that cell's choice",
          cell_choice(noted), 'gamma.safetensors [cccc3333]')
    check('    and the noted object still none', cell_choice(model_data.forge_loading_parameters), None)
    model_data.forge_loading_parameters = {'checkpoint_info': ckpt('gone.safetensors', 'gone.safetensors')}
    unlisted = cell_choice(noted)
    model_data.forge_loading_parameters = {'checkpoint_info': GAMMA}
    shared.opts.sd_model_checkpoint = 'renamed.safetensors'
    unfound = cell_choice(noted)
    shared.opts.sd_model_checkpoint = 'gamma.safetensors'
    check('    nor a checkpoint Forge no longer lists, nor a selection it cannot find', (unlisted, unfound), (None, None))

    model_data.forge_loading_parameters = {'checkpoint_info': ALPHA}
    asked = [load_next('gamma.safetensors'), load_next('gamma.safetensors [cccc3333]')]
    check("    the selection's file asked for while the loading parameters name another: Forge rebuilds them,"
          " by either of its names", (asked, refreshed), ([True, True], ['rebuilt', 'rebuilt']))
    refreshed.clear()
    model_data.forge_loading_parameters = {'checkpoint_info': ckpt('gamma.safetensors [cccc3333]', GAMMA.filename)}
    no_need = [load_next('gamma.safetensors')]
    model_data.forge_loading_parameters = {'checkpoint_info': GAMMA}
    no_need += [load_next('alpha.safetensors'), load_next('missing.safetensors'), load_next(None)]
    model_data.forge_loading_parameters = {}
    no_need.append(load_next('gamma.safetensors'))
    model_data.forge_loading_parameters = None
    no_need.append(load_next('gamma.safetensors'))
    check('    not when they name its file already, under another name; not for another checkpoint than the'
          ' selection - Forge\'s override loads that - one Forge does not list, none, or nothing built yet',
          (no_need, refreshed), ([False] * 6, []))
    check('    nothing said while Forge answers', said, [])
    model_data.forge_loading_parameters = {'checkpoint_info': ALPHA}
    del sys.modules['modules_forge.main_entry']
    del forge_package.main_entry
    check("    Forge's rebuild not there: no, every time, and said once",
          (load_next('gamma.safetensors'), load_next('gamma.safetensors'), refreshed, len(said)), (False, False, [], 1))
finally:
    host.say = real_say
    if held_entry is None:
        sys.modules.pop('modules_forge.main_entry', None)
    else:
        sys.modules['modules_forge.main_entry'] = held_entry
    if held_forge is None:
        sys.modules.pop('modules_forge', None)
    elif held_attr == 'unset':
        forge_package.__dict__.pop('main_entry', None)
    else:
        forge_package.main_entry = held_attr
    if held_sd_models is None:
        sys.modules.pop('modules.sd_models', None)
    else:
        sys.modules['modules.sd_models'] = held_sd_models
    if held_selected == 'unset':
        shared.opts.__dict__.pop('sd_model_checkpoint', None)
    else:
        shared.opts.sd_model_checkpoint = held_selected

# No checkpoint selected (#441): None in the settings Forge keeps, and nothing else.


def look():
    try:
        return host.no_checkpoint()
    except Exception as e:                               # noqa: BLE001
        return 'raised %s' % type(e).__name__


said = {}
held_data = shared.opts.__dict__.get('data', 'unset')
for name, kept in (('none', {'sd_model_checkpoint': None}), ('a name', {'sd_model_checkpoint': 'a.safetensors'}),
                   ('an empty name', {'sd_model_checkpoint': ''}), ('no key', {}), ('not a dictionary', None)):
    shared.opts.data = kept
    said[name] = look()
del shared.opts.data
said['no data'] = look()
held_shared = sys.modules.pop('modules.shared')
held_modules = sys.modules['modules']
sys.modules['modules'] = types.ModuleType('modules')
said['outside a WebUI'] = look()
sys.modules['modules'], sys.modules['modules.shared'] = held_modules, held_shared
if held_data != 'unset':
    shared.opts.data = held_data
check('no checkpoint is selected where the setting kept is None, and only there', said,
      {'none': True, 'a name': False, 'an empty name': False, 'no key': False, 'not a dictionary': False,
       'no data': False, 'outside a WebUI': False})

# ------------------------------- weights Forge's reader refuses (#315)
# Forge's paste reads an infotext's two prompts with parse_prompt_attention,
# which raises ValueError on a weight float() refuses. The reader is stood in
# (weight_reader); the pattern the weights are named by is Forge's own, from
# the module the paste uses - in Neo `backend.text_processing.parsing`, in the
# original Forge `modules.prompt_parser`, though it has a `parsing` too.
import re                                                # noqa: E402
import weight_reader                                     # noqa: E402

refused_weights = getattr(host, 'refused_weights', None)
mended_weight = getattr(host, 'mended_weight', None)
mended = getattr(host, 'mended', None)


def ask(prompt, negative=''):
    if refused_weights is None:
        return 'missing'
    text = prompt + '\nNegative prompt: ' + negative + '\nSteps: 20, Sampler: Euler, CFG scale: 7'
    found = refused_weights(text, prompt, negative)
    return None if found is None else [(w['was'], w['now'], w['negative']) for w in found['weights']]


def stand_in(name, pattern):
    module = types.ModuleType(name)
    module.re_attention = pattern
    return module


NEVER = re.compile(r'(?:(\b\B))?[^\n]+')                # names no weight; its group 1, as Forge's, never matches
held_reader = host.parse_generation_parameters
host.parse_generation_parameters = weight_reader.parse_generation_parameters
held_modules_315 = {k: sys.modules.get(k) for k in ('backend', 'backend.text_processing', 'backend.text_processing.parsing',
                                                    'modules.prompt_parser')}
held_prompt_parser = getattr(sys.modules['modules'], 'prompt_parser', None)
by_shape = {}
for neo in (True, False):
    neo_parsing = stand_in('backend.text_processing.parsing', weight_reader.RE_ATTENTION if neo else NEVER)
    prompt_parser = stand_in('modules.prompt_parser', NEVER if neo else weight_reader.RE_ATTENTION)
    backend, text_processing = types.ModuleType('backend'), types.ModuleType('backend.text_processing')
    backend.text_processing, text_processing.parsing = text_processing, neo_parsing
    sys.modules.update({'backend': backend, 'backend.text_processing': text_processing,
                        'backend.text_processing.parsing': neo_parsing, 'modules.prompt_parser': prompt_parser})
    sys.modules['modules'].prompt_parser = prompt_parser
    host.is_neo = lambda neo=neo: neo
    by_shape[neo] = [ask('a lighthouse, (sky:.1.1), waves'), ask('(red hat:1.2.)'), ask('(a:.)'), ask('(a [b:1.2.)'),
                     ask('(x:.0.4) and (y:.1.6)')]
host.is_neo = real_is_neo
host.parse_generation_parameters = held_reader
for name, module in held_modules_315.items():
    if module is None:
        sys.modules.pop(name, None)
    else:
        sys.modules[name] = module
if held_prompt_parser is None:
    delattr(sys.modules['modules'], 'prompt_parser')
else:
    sys.modules['modules'].prompt_parser = held_prompt_parser
named = [[('(sky:.1.1)', '(sky:1.1)', False)], [('(red hat:1.2.)', '(red hat:1.2)', False)], [('(a:.)', '(a:1)', False)],
         [('(a [b:1.2.)', '(a [b:1.2)', False)], [('(x:.0.4)', '(x:0.4)', False), ('(y:.1.6)', '(y:1.6)', False)]]
check('315. Neo: each refused weight named from its round bracket, with its closest number', by_shape[True], named)
check('    the original Forge: the same, by its prompt_parser\'s pattern, not its own parsing module\'s', by_shape[False], named)

restore = weight_reader.install(host)
check('    only a weight that closes an open round bracket counts: the rest stay plain words (guard)',
      ask(r'(sky:.1.1) a:1.2.) \(b:1.2.\) [c:1.2.) (d:1.2)'), [('(sky:.1.1)', '(sky:1.1)', False)])
check('    a text Forge reads is no refusal', [ask('(d:1.2), [e]'), ask('')], [None, None])
check('    each prompt has its own bracket stack: an open ( in the prompt takes no weight of the negative\'s',
      ask('(z:.1.1) (a, b', 'c:1.2.)'), [('(z:.1.1)', '(z:1.1)', False)])
check('    the negative prompt\'s are named as its', ask('x', '(blurry:.0.4), lowres'), [('(blurry:.0.4)', '(blurry:0.4)', True)])
check('    spaces around the weight stay', ask('(sky: .1.1 )'), [('(sky: .1.1 )', '(sky: 1.1 )', False)])
host.parse_generation_parameters = lambda text: (_ for _ in ()).throw(TypeError('no checkpoint selected'))
check('    a reader failing another way - TypeError while no checkpoint is selected - is no refusal',
      ask('(sky:.1.1)'), None)
host.parse_generation_parameters = held_reader
check('    nor is a reader that cannot be imported, outside a WebUI', ask('(sky:.1.1)'), None)
host.parse_generation_parameters = weight_reader.parse_generation_parameters

check('    the closest number of each shape', None if mended_weight is None else
      [mended_weight(w) for w in ('.1.1', '.0.4', '.1.6', '1.2.', '.5.', '.75.', '..5', '1..2', '1.2.3', '.', '-.', '-.1.1')],
      ['1.1', '0.4', '1.6', '1.2', '.5', '.75', '.5', '1.2', '1.23', '1', '1', '-1.1'])
TEXT = ('a lighthouse, ((sky:.1.1) clouds:.2.2), (gold:1.2)\nNegative prompt: (sky:.1.1), lowres\n'
        'Steps: 20, Sampler: Euler, CFG scale: 7, ADetailer prompt: "(face:.5.)"')
found = refused_weights(TEXT, 'a lighthouse, ((sky:.1.1) clouds:.2.2), (gold:1.2)', '(sky:.1.1), lowres') \
    if refused_weights else None
check('    mended: each weight\'s digits replaced where its bracket stands, one inside another too, the settings '
      'line untouched', mended(TEXT, found['weights']) if found and mended else None,
      'a lighthouse, ((sky:1.1) clouds:2.2), (gold:1.2)\nNegative prompt: (sky:1.1), lowres\n'
      'Steps: 20, Sampler: Euler, CFG scale: 7, ADetailer prompt: "(face:.5.)"')
ESCAPED = '\\(sky:.1.1) (sky:.1.1)\nNegative prompt: lowres\nSteps: 20, Sampler: Euler, CFG scale: 7'
found = refused_weights(ESCAPED, '\\(sky:.1.1) (sky:.1.1)', 'lowres') if refused_weights else None
check('    an escaped copy of the bracket before it is no bracket: only the real one is mended',
      mended(ESCAPED, found['weights']).split('\n')[0] if found and mended else None, '\\(sky:.1.1) (sky:1.1)')
host._attention = lambda: 1 / 0


def safely(fn):
    try:
        return fn()
    except Exception as e:                               # noqa: BLE001
        return 'raised %s' % type(e).__name__


check('    the walk failing: a refusal all the same, none named; and the text left as it was',
      [safely(lambda: ask('(sky:.1.1)')),
       safely(lambda: mended(TEXT, [{'was': '(sky:.1.1)', 'negative': False}]) if mended else None)],
      [[], TEXT])
restore()
check('    install() put the stub\'s reader back', host.parse_generation_parameters is held_reader)

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
