"""
A generation set back as it was made (#7): scheduler/capture.py, load.py,
generations.py and migration v36, with Forge and Gradio stood in, into the
fixture library.

Each press of Generate is named at the click, as Queue names a task, and
kept under Forge's id for the run until the recorder writes it with the
generation - or, for a run of the queue, the task's inputs are. Send on one
image sets every control back from that record, with the image's own seed
and prompts and a batch of one. An infotext - a Civitai image's, or a
generation recorded before - goes through Forge's own paste, run by the
hidden button, and what Neo's paste gets wrong is corrected: the hires
checkpoint, which it reads as `name [hash]` where the control lists paths;
the hires VAE / text encoders, whose keys it drops; the refiner's checkpoint;
and, from a record, the refiner's CFG scale, which no infotext carries.

Each check runs on its own: on code without these, it fails by name.
"""
import copy
import json
import os
import re
import sqlite3
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402

WORK = os.path.join(TESTS, 'work', 'generation_replay')
opts = webui_stub.install(model_manager_queue_inputs_dir=os.path.join(WORK, 'queue-inputs'),
                          model_manager_record_generations=True, model_manager_queue_enabled=False)

import fixtures                                          # noqa: E402
import model_manager.db.database as dbmod                # noqa: E402

fails = []


def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


def attempt(fn):
    """What fn gives, or the error it raised - so a check fails, not the suite."""
    try:
        return fn()
    except Exception as e:                               # noqa: BLE001
        return 'raised %s: %s' % (type(e).__name__, e)


db, facts = fixtures.build(WORK)
dbmod._db_instance = db


# ------------------------------------------------------ Gradio, stood in
class Component(object):
    _next = 1

    def __init__(self, label=None, elem_id=None, value=None, **attrs):
        self.label, self.elem_id, self.value = label, elem_id, value
        self._id = Component._next
        Component._next += 1
        self.__dict__.update(attrs)

    def preprocess(self, value):
        return value

    def postprocess(self, value):
        return value


class Textbox(Component): pass
class Slider(Component): pass
class Dropdown(Component): pass
class State(Component): pass


class Button(Component):
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self.wired = []

    def click(self, **wiring):
        self.wired.append(wiring)


def script(title, start, end):
    return types.SimpleNamespace(title=lambda: title, args_from=start, args_to=end)


SCRIPT_LIST = Dropdown('Script', 'script_list', value='None', type='index',
                       choices=[('None', 'None'), ('X/Y/Z plot', 'X/Y/Z plot')])
SEED = Slider('Seed', 'txt2img_seed', value=-1)
SUBSEED = Slider('Variation seed', 'txt2img_subseed', value=-1)
REFINER_ON = Slider('Refiner', 'txt2img_enable', value=False)
REFINER = Dropdown('Checkpoint', 'txt2img_checkpoint', value='', choices=[])
REFINER_SWITCH = Slider('Switch at', 'txt2img_switch_at', value=0.875)
REFINER_CFG = Slider('Refiner CFG Scale', 'txt2img_cfg', value=1.0)
# Forge's Sampler script (processing_scripts/sampler.py): the same ids in both WebUIs.
SAMPLING = Dropdown('Sampling method', 'txt2img_sampling', value='Euler a')
SCHEDULE = Dropdown('Schedule type', 'txt2img_scheduler', value='Automatic')
STEPS = Slider('Sampling steps', 'txt2img_steps', value=20)
RUNNER = types.SimpleNamespace(
    inputs=[SCRIPT_LIST, SEED, SUBSEED, REFINER_ON, REFINER, REFINER_SWITCH, REFINER_CFG, SAMPLING, SCHEDULE, STEPS],
    scripts=[script('Seed', 1, 3), script('Refiner', 3, 7), script('Sampler', 7, 10)])

PATHS = {'chill': r'F:\webui\models\Stable-diffusion\_SD_1_5\chilloutmix.safetensors',
         'rv': r'F:\webui\models\Stable-diffusion\_Hyper\realisticVision.safetensors'}
NEO_CHOICES = ['Use same checkpoint', r'_SD_1_5\chilloutmix.safetensors', r'_Hyper\realisticVision.safetensors']
HR_CHECKPOINT = Dropdown('Hires Checkpoint', 'hr_checkpoint', value='Use same checkpoint',
                         choices=[(c, c) for c in NEO_CHOICES])
HR_MODULES = Dropdown('Hires VAE / Text Encoder', 'hr_vae_te', value=['Use same choices'], multiselect=True)
REFINER.choices = [(c, c) for c in ['None'] + NEO_CHOICES[1:]]

FIXED = [Textbox(None, None, value=''), Textbox('Prompt', 'txt2img_prompt', value=''),
         Textbox('Negative prompt', 'txt2img_neg_prompt', value=''),
         Dropdown('Styles', 'txt2img_styles', value=[], multiselect=True),
         Slider('Batch count', 'txt2img_batch_count', value=1), Slider('Batch size', 'txt2img_batch_size', value=1),
         HR_CHECKPOINT, HR_MODULES, Textbox('Hires prompt', 'txt2img_hr_prompt', value=''),
         Slider('CFG Scale', 'txt2img_cfg_scale', value=7.0),
         Slider('Distilled CFG Scale', 'txt2img_distilled_cfg_scale', value=3.5)]


def txt2img_create_processing(id_task, request, prompt, negative_prompt, prompt_styles, n_iter, batch_size,
                              hr_checkpoint_name, hr_additional_modules, hr_prompt, cfg_scale, distilled_cfg_scale,
                              *args):
    pass


# ------------------------------------------------------- Forge, stood in
class Info(object):
    def __init__(self, key, short_hash):
        self.filename = PATHS[key]
        self.name = os.path.relpath(PATHS[key], r'F:\webui\models\Stable-diffusion')
        self.name_for_extra = os.path.splitext(os.path.basename(PATHS[key]))[0]
        self.short_title = f'{self.name_for_extra} [{short_hash}]'
        self.title = f'{self.name} [{short_hash}]'


INFOS = {'chill': Info('chill', 'fc2511737a'), 'rv': Info('rv', 'f47e942ad4')}
sd_models = types.ModuleType('modules.sd_models')
sd_models.checkpoints_list = {i.title: i for i in INFOS.values()}
sd_models.checkpoint_aliases = {}


def get_closet_checkpoint_match(name):
    for info in INFOS.values():
        if name in (info.title, info.short_title, info.name, info.name_for_extra) or name in info.title:
            return info
    return None


sd_models.get_closet_checkpoint_match = get_closet_checkpoint_match


def parse_generation_parameters(text):
    """Enough of Forge's parser: the prompt, then the settings line's keys. It
    reads the selected checkpoint's name, as Neo's does, and raises on None."""
    os.path.splitext(getattr(opts, 'data', {}).get('sd_model_checkpoint', ''))
    lines = text.strip().split('\n')
    params = {'Prompt': lines[0]}
    for part in lines[-1].split(', ') if len(lines) > 1 else []:
        key, _, value = part.partition(': ')
        params[key] = value
    # Neo's own quirk: every Hires Module key read is dropped.
    for key in [k for k in params if k.startswith('Hires Module ')]:
        params.pop(key)
    params.setdefault('Hires checkpoint', 'Use same checkpoint')
    return params


infotext_utils = types.ModuleType('modules.infotext_utils')
infotext_utils.parse_generation_parameters = parse_generation_parameters
OVERRIDE = Dropdown('Override settings', 'txt2img_override_settings', value=[])
infotext_utils.paste_fields = {'txt2img': {
    'fields': [(FIXED[1], 'Prompt'), (HR_CHECKPOINT, 'Hires checkpoint'), (HR_MODULES, 'Hires VAE/TE'),
               (REFINER, 'Refiner'), (SEED, 'Seed'), (REFINER_CFG, 'Refiner CFG scale')],
    'override_settings_component': OVERRIDE}}

main_entry = types.ModuleType('modules_forge.main_entry')
main_entry.module_list = {'clearvaeSD15_v23.safetensors': r'F:\vae\clearvaeSD15_v23.safetensors',
                          'ae.safetensors': r'F:\vae\ae.safetensors'}
modules_forge = types.ModuleType('modules_forge')
modules_forge.main_entry = main_entry

scripts_module = types.ModuleType('modules.scripts')
scripts_module.scripts_txt2img = RUNNER
txt2img_module = types.ModuleType('modules.txt2img')
txt2img_module.txt2img_create_processing = txt2img_create_processing
progress = types.ModuleType('modules.progress')
progress.current_task = None

modules = sys.modules['modules']
for name, module in (('scripts', scripts_module), ('txt2img', txt2img_module), ('sd_models', sd_models),
                     ('infotext_utils', infotext_utils), ('progress', progress)):
    setattr(modules, name, module)
    sys.modules['modules.' + name] = module
sys.modules.update({'modules_forge': modules_forge, 'modules_forge.main_entry': main_entry})

from model_manager.scheduler import capture, load, replay   # noqa: E402
from model_manager import generations                     # noqa: E402
from model_manager.db import migrations                   # noqa: E402


# ------------------------------------------ Generate, its paste, stood in
def txt2img(*args):
    pass


def paste_func(text):
    """Neo's paste, as it answers: a value per field, the two checkpoints
    blank - `name [hash]` is not among their choices - and the hires
    modules "Use same choices", whatever the text said."""
    params = parse_generation_parameters(text)
    return [{'__type__': 'update', 'value': params['Prompt']}, {'__type__': 'update', 'value': ''},
            {'__type__': 'update', 'value': ['Use same choices']}, {'__type__': 'update', 'value': ''},
            {'__type__': 'update', 'value': params.get('Seed')}, {'__type__': 'update'},
            {'__type__': 'update', 'value': []}]


GENERATE = Button('Generate', 'txt2img_generate')
PASTE_BUTTON = Button('\u2199', 'paste')
OWN = types.SimpleNamespace(fn=txt2img, inputs=FIXED + RUNNER.inputs, outputs=[],
                            targets=[(GENERATE._id, 'click')], js='submit')
PASTE_OUTPUTS = [f[0] for f in infotext_utils.paste_fields['txt2img']['fields']] + [OVERRIDE]
PASTE = types.SimpleNamespace(fn=paste_func, inputs=[FIXED[1]], outputs=PASTE_OUTPUTS,
                              targets=[(PASTE_BUTTON._id, 'click')])
ROOT_BLOCK = types.SimpleNamespace(fns={0: OWN})


def found(queue=None):
    capture._found.clear()
    capture._found['txt2img'] = {'root': ROOT_BLOCK, 'generate': GENERATE, 'queue': queue}


# =============================================================== a press
# Neo hides every Queue button with the queue off; Generate's place is
# kept all the same, for recording and Send.
capture._found.clear()
attempt(lambda: capture.on_component(GENERATE, elem_id='txt2img_generate'))
check('with the queue off, Generate\'s place is kept, with no Queue button',
      attempt(lambda: (list(capture._found), capture._found['txt2img']['queue'])), (['txt2img'], None))

found()
GENERATE.wired.clear()
attempt(lambda: capture.wire_generate_record())
wiring = GENERATE.wired[0] if GENERATE.wired else {}
check('recording wires a listener of ours on Generate\'s click, with Generate\'s inputs, outside the queue',
      (len(GENERATE.wired), (wiring.get('inputs') or [])[:-1] == OWN.inputs, wiring.get('outputs'), wiring.get('queue')),
      (1, True, [], False))
check('its page code waits for the run id Forge stores for the tab, and sends it',
      all(part in (wiring.get('js') or '') for part in ("'txt2img_task_id'", 'args[0] =', 'before')), True)
check('and asks the page, for this tab, which image it was sent from (#108)',
      ("tab: 'txt2img'" in (wiring.get('js') or ''), 'args[args.length - 1] = sent.note' in (wiring.get('js') or '')), (True, True))
check("and Generate's own listener is still told apart from it",
      attempt(lambda: capture.generate_click('txt2img') is OWN), True)

# The listener's server side: the press named, as Queue names a task, and
# kept under the run's id, without its files.
pressed = wiring.get('fn') or (lambda *a: None)
record = lambda *values: pressed(*values, '')
press = ['task(abc)', 'a red apple', 'blurry', ['Style one'], 2, 3, r'_Hyper\realisticVision.safetensors',
         ['clearvaeSD15_v23.safetensors'], '', 6.5, 3.0, 0, -1, -1, True, r'_Hyper\realisticVision.safetensors', 0.6,
         3.0, 'Euler a', 'Karras', 25]
attempt(lambda: record(*press))
kept = attempt(lambda: capture.pressed_inputs('task(abc)'))
check('a press is kept under its run\'s id, named as a task is',
      attempt(lambda: (kept['fixed']['prompt'], kept['fixed']['hr_checkpoint_name'], kept['scripts']['Refiner'][3]['value'])),
      ('a red apple', r'_Hyper\realisticVision.safetensors', 3.0))
check('and taken once: asked again, nothing', attempt(lambda: capture.pressed_inputs('task(abc)')), None)
attempt(lambda: record('', 'no id'))
check('a press whose id never came keeps nothing', attempt(lambda: len(capture._pressed)), 0)

from PIL import Image                                    # noqa: E402
image_press = list(press)
image_press[0] = 'task(img)'
image_press[8] = Image.new('RGB', (4, 4))
attempt(lambda: record(*image_press))
check('an image it was sent is not written to disk: kept as what it was',
      attempt(lambda: capture.pressed_inputs('task(img)')['fixed']['hr_prompt']), {'__missing__': 'Image'})
check('and no folder is made for it', os.path.isdir(os.path.join(WORK, 'queue-inputs')), False)
for n in range(40):
    attempt(lambda n=n: record(*(['task(%d)' % n] + press[1:])))
check('presses whose runs saved nothing are dropped, the oldest first: at most 32 kept',
      attempt(lambda: (len(capture._pressed), capture.pressed_inputs('task(0)'), bool(capture.pressed_inputs('task(39)')))),
      (32, None, True))

# The recorder writes the press its run came from: the listener's, or a
# queued task's own inputs.
attempt(lambda: record(*(['task(mine)'] + press[1:])))
task_id = db.add_task({'install': 'x', 'mode': 'txt2img', 'inputs': {'fixed': {'prompt': 'queued'}}})
check('a run of the queue is recorded with its task\'s inputs',
      attempt(lambda: generations._named_inputs(db, 'task(mmq-%d-1)' % task_id)), {'fixed': {'prompt': 'queued'}})
check('a press of Generate with what our listener kept',
      attempt(lambda: generations._named_inputs(db, 'task(mine)')['fixed']['prompt']), 'a red apple')
check('a run from elsewhere, Forge\'s API say, with none', attempt(lambda: generations._named_inputs(db, None)), None)

# ======================================================== the record
# A record's inputs, named as the listener names them: Queue's own naming.
from model_manager.scheduler.values import Keeper   # noqa: E402
generation_inputs = capture.name_inputs('txt2img', OWN.inputs, ['task(rec)'] + press[1:],
                                        Keeper(os.path.join(WORK, 'unused')))
generation_id = db.record_generation(
    {'created_at': '2026-10-09T12:00:00', 'mode': 'txt2img', 'prompt': 'a red apple', 'n_iter': 2,
     'batch_size': 3, 'image_count': 2, 'inputs': generation_inputs, 'refiner_path': PATHS['rv'],
     'params': {'refiner_cfg': 3.0}},
    [{'position': 0, 'iteration': 0, 'path': 'a.png', 'prompt': 'a red apple, style one', 'seed': 101,
      'subseed': 7, 'negative_prompt': 'blurry, bad', 'infotext': 'a red apple\nSteps: 20'},
     {'position': 1, 'iteration': 0, 'path': 'b.png', 'prompt': 'a green apple, style one', 'seed': 102,
      'subseed': 8, 'negative_prompt': 'blurry, bad', 'infotext': 'a green apple\nSteps: 20'}],
    [[], []])
stored = db.get_generation(generation_id)
check('a generation keeps the named inputs of its press', attempt(lambda: stored['inputs'] == generation_inputs), True)
second = stored['images'][1]
# One recorded with no press kept: Send pastes its infotext.
pasted_id = db.record_generation(
    {'created_at': '2026-10-09T12:05:00', 'mode': 'txt2img', 'prompt': 'x', 'n_iter': 1, 'batch_size': 1,
     'image_count': 1},
    [{'position': 0, 'iteration': 0, 'path': 'c.png', 'prompt': 'x', 'seed': 1, 'subseed': 1,
      'negative_prompt': '', 'infotext': 'x\nSteps: 1, Sampler: DPM2 a, Clip skip: 1, Hires checkpoint: gone [1]'}], [[]])

# ===================================================== Send, for one image
one = attempt(lambda: load.for_image('txt2img', generation_inputs, second))
check('one image is set back as it was made: its prompts, styles cleared, a batch of one',
      attempt(lambda: (one['fixed']['prompt'], one['fixed']['negative_prompt'], one['fixed']['prompt_styles'],
                       one['fixed']['n_iter'], one['fixed']['batch_size'])),
      ('a green apple, style one', 'blurry, bad', [], 1, 1))
check('with its own seed and subseed',
      attempt(lambda: [c['value'] for c in one['scripts']['Seed']]), [102, 8])
check('and the record itself is not changed', generation_inputs['fixed']['n_iter'], 2)

SKIP = object()
values = attempt(lambda: load.generation_values('txt2img', generation_id, second['id'], skip=SKIP))
check('the hidden button hands each of Generate\'s inputs its value: the hires checkpoint and VAE, the refiner',
      attempt(lambda: (values[0][5], values[0][6], values[0][14], values[0][15], values[0][16])),
      (r'_Hyper\realisticVision.safetensors', ['clearvaeSD15_v23.safetensors'], r'_Hyper\realisticVision.safetensors',
       0.6, 3.0))
check('   its refiner on, as pressed', attempt(lambda: values[0][13]), True)
# Sent with a checkpoint of another model, picked in the Resources dialog
# (#377): the press's hires checkpoint, Hires Module and refiner are of the
# image's family, and would load beside the pick.
values = attempt(lambda: load.generation_values('txt2img', generation_id, second['id'], skip=SKIP, other_model=True))
check('9. a pick of another model: the hires checkpoint and modules "Use same", the refiner off, the rest as pressed',
      attempt(lambda: (values[0][5], values[0][6], values[0][13], values[0][15])),
      ('Use same checkpoint', ['Use same choices'], False, 0.6))
# Sent with the pick's usual settings, ticked (#378): the press's Sampler
# script and CFG sliders set to them, every other input as pressed.
PRESS = {'fixed': {'prompt': 'p', 'cfg_scale': 7.0, 'distilled_cfg_scale': 3.5, 'hr_cfg': 1.0},
         'scripts': {'Sampler': [{'id': 'txt2img_sampling', 'value': 'Euler a'},
                                 {'id': 'txt2img_scheduler', 'value': 'Karras'},
                                 {'id': 'txt2img_steps', 'value': 20}],
                     'Seed': [{'id': 'txt2img_seed', 'value': 5}]}}
with_usual = getattr(load, 'with_usual', lambda tab, named, usual: named)
USUAL = {'sampler': 'DPM++ 2M', 'schedule_type': 'Simple', 'steps': 30, 'cfg': 5, 'distilled_cfg': 4.0}
done = attempt(lambda: with_usual('txt2img', PRESS, USUAL))
check('13. a replay with the usual ones: the press\'s sampler, schedule type, steps, CFG and Distilled CFG Scale',
      attempt(lambda: ([c['value'] for c in done['scripts']['Sampler']], done['fixed']['cfg_scale'],
                       done['fixed']['distilled_cfg_scale'])), (['DPM++ 2M', 'Simple', 30], 5, 4.0))
check('    every other input as pressed, and the press itself not changed',
      attempt(lambda: (done['fixed']['prompt'], done['fixed']['hr_cfg'], done['scripts']['Seed'],
                       PRESS['fixed']['cfg_scale'], PRESS['scripts']['Sampler'][0]['value'])),
      ('p', 1.0, [{'id': 'txt2img_seed', 'value': 5}], 7.0, 'Euler a'))
some = attempt(lambda: with_usual('txt2img', PRESS, {'steps': 30}))
check('14. a setting the usual ones leave out keeps the press\'s',
      attempt(lambda: ([c['value'] for c in some['scripts']['Sampler']], some['fixed']['cfg_scale'],
                       some['fixed']['distilled_cfg_scale'])), (['Euler a', 'Karras', 30], 7.0, 3.5))
check('32. a usual Shift goes in the one slider Neo fills for either',
      attempt(lambda: with_usual('txt2img', PRESS, {'shift': 9})['fixed']['distilled_cfg_scale']), 9)
check('    another tab\'s controls are not this tab\'s',
      attempt(lambda: [c['value'] for c in with_usual('img2img', PRESS, USUAL)['scripts']['Sampler']]),
      ['Euler a', 'Karras', 20])
plain = attempt(lambda: load.generation_values('txt2img', generation_id, second['id'], skip=SKIP))
rebuilt = []
real_with_usual = getattr(load, 'with_usual', None)
load.with_usual = lambda tab, named, usual: (rebuilt.append((tab, usual)), (real_with_usual or with_usual)(tab, named, usual))[1]
replayed = attempt(lambda: load.generation_values('txt2img', generation_id, second['id'], skip=SKIP, usual=USUAL))
# Generate's inputs, the run's id left out: CFG Scale 8, Distilled CFG Scale 9, the Sampler script 17-19.
USUAL_AT = {8: 5, 9: 4.0, 17: 'DPM++ 2M', 18: 'Simple', 19: 30}
check('13. a real replay with the usual ones: its CFG Scale, Distilled CFG Scale, sampler, schedule type and steps',
      attempt(lambda: {n: replayed[0][n] for n in USUAL_AT}), USUAL_AT)
check('    every other input as the replay without them sets it, the press as pressed',
      attempt(lambda: ([v for n, v in enumerate(replayed[0]) if n not in USUAL_AT],
                       [v for n, v in enumerate(plain[0]) if n not in USUAL_AT], [plain[0][n] for n in USUAL_AT])),
      attempt(lambda: ([v for n, v in enumerate(plain[0]) if n not in USUAL_AT],
                       [v for n, v in enumerate(plain[0]) if n not in USUAL_AT], [6.5, 3.0, 'Euler a', 'Karras', 25])))
check('13. the replay rebuilds its press with the usual ones, after the pick\'s own changes; without, not at all',
      rebuilt, [('txt2img', USUAL)])
if real_with_usual:
    load.with_usual = real_with_usual
other = db.record_generation({'created_at': '2026-10-09T12:00:01', 'mode': 'img2img', 'image_count': 1,
                              'inputs': generation_inputs}, [{'position': 0, 'path': 'c.png'}], [[]])
bare = db.record_generation({'created_at': '2026-10-09T12:00:02', 'mode': 'txt2img', 'image_count': 1},
                            [{'position': 0, 'path': 'd.png'}], [[]])
check('a generation of the other tab is not loaded here',
      attempt(lambda: load.generation_values('txt2img', other, None)), 'raised TaskError: Generation #%d is an img2img generation' % other)
check('nor one recorded without its press', attempt(lambda: load.generation_values('txt2img', bare, None)),
      'raised TaskError: Generation #%d kept no inputs' % bare)

# A generation the other WebUI made, through a shared database: its
# checkpoints spelt by its own folders. The original Forge lists them by
# `name [hash]`; both find a file by its name alone, an alias.
for info in INFOS.values():
    sd_models.checkpoint_aliases[info.name_for_extra] = info
SHORT_CHOICES = [('Use same checkpoint', 'Use same checkpoint'),
                 ('chilloutmix [fc2511737a]', 'chilloutmix [fc2511737a]'),
                 ('realisticVision [f47e942ad4]', 'realisticVision [f47e942ad4]')]
neo_choices, refiner_choices = HR_CHECKPOINT.choices, REFINER.choices
HR_CHECKPOINT.choices, REFINER.choices = SHORT_CHOICES, [('', '')] + SHORT_CHOICES[1:]
theirs = list(press)
theirs[0] = 'task(theirs)'
theirs[6] = r'_Their_Folder\realisticVision.safetensors'
theirs[15] = r'_Their_Folder\chilloutmix.safetensors'
their_id = db.record_generation({'created_at': '2026-10-09T12:00:03', 'mode': 'txt2img', 'image_count': 1,
                                 'inputs': capture.name_inputs('txt2img', OWN.inputs, theirs,
                                                               Keeper(os.path.join(WORK, 'unused')))},
                                [{'position': 0, 'path': 'e.png', 'seed': 9}], [[]])
values = attempt(lambda: load.generation_values('txt2img', their_id, None, skip=SKIP))
check("the other WebUI's generation: its hires and refiner checkpoints as this WebUI lists them",
      attempt(lambda: (values[0][5], values[0][14])), ('realisticVision [f47e942ad4]', 'chilloutmix [fc2511737a]'))
gone = list(theirs)
gone[0], gone[6] = 'task(gone)', r'_Their_Folder\notHere.safetensors'
gone_id = db.record_generation({'created_at': '2026-10-09T12:00:04', 'mode': 'txt2img', 'image_count': 1,
                                'inputs': capture.name_inputs('txt2img', OWN.inputs, gone,
                                                              Keeper(os.path.join(WORK, 'unused')))},
                               [{'position': 0, 'path': 'f.png', 'seed': 9}], [[]])
values = attempt(lambda: load.generation_values('txt2img', gone_id, None, skip=SKIP))
check('one this WebUI lacks keeps what is on screen, and is named',
      attempt(lambda: (values[0][5] is SKIP, values[1])),
      (True, [r'Hires Checkpoint: _Their_Folder\notHere.safetensors is not in this WebUI']))
HR_CHECKPOINT.choices, REFINER.choices = neo_choices, refiner_choices

# ------------------ a press naming a sampler this WebUI lacks (#507)
# Made in the other WebUI: the names its own box offered, set back in this
# one's lists. The Sampler script's controls are inputs 17 to 19.
import forge_names                                                      # noqa: E402
from model_manager import forge_host                                    # noqa: E402
real_setting, stand_ins = forge_host.setting, ['']
forge_host.setting = lambda key: stand_ins[0] if key == 'model_manager_send_stand_ins' else real_setting(key)
forge_host.hidden_samplers = lambda: ['Heun']


def pressed_there(sampler, schedule_type):
    there = list(press)
    there[0], there[18], there[19] = 'task(there)', sampler, schedule_type
    return db.record_generation({'created_at': '2026-10-09T12:00:05', 'mode': 'txt2img', 'image_count': 1,
                                 'inputs': capture.name_inputs('txt2img', OWN.inputs, there,
                                                               Keeper(os.path.join(WORK, 'unused')))},
                                [{'position': 0, 'path': 'g.png', 'seed': 9}], [[]])


def set_back(sampler, schedule_type, usual=None, **stood):
    """What the two boxes get - SKIP: what is on screen - and what the notice is told."""
    restore = forge_names.install(forge_host, forge_names.neo())
    try:
        values = load.generation_values('txt2img', pressed_there(sampler, schedule_type), None, skip=SKIP, usual=usual, **stood)
        said = values[3] if len(values) > 3 else {}
        return [*('on screen' if v is SKIP else v for v in values[0][17:19]), said.get('stand_ins'), said.get('lacking')]
    finally:
        restore()


LACKS = [{'name': 'DPM2 a', 'kind': 'sampler'}, {'name': 'beta57', 'kind': 'schedule type'}]
stand_ins[0] = json.dumps({'samplers': {'DPM2 a': 'Euler a'}, 'schedule_types': {'beta57': 'Beta'}})
check('11. a kept press naming a sampler and a schedule type this WebUI lacks, chosen for: the stand-ins, and said',
      attempt(lambda: set_back('DPM2 a', 'beta57')), ['Euler a', 'Beta', [{**LACKS[0], 'as': 'Euler a'}, {**LACKS[1], 'as': 'Beta'}], []])
check('    the usual settings replaced them: nothing said',
      attempt(lambda: set_back('DPM2 a', 'beta57', {'sampler': 'UniPC', 'schedule_type': 'Simple'})), ['UniPC', 'Simple', [], []])
check('29. the usual sampler one this WebUI lacks, chosen for: its stand-in, and said (guard)',
      attempt(lambda: set_back('Euler', 'Simple', {'sampler': 'DPM2 a', 'steps': 30})), ['Euler a', 'Simple', [{**LACKS[0], 'as': 'Euler a'}], []])
THERE = {'scripts': {'Sampler': [{'id': 'img2img_sampling', 'value': 'DPM2 a'}, {'id': 'img2img_scheduler', 'value': 'beta57'},
                                 {'id': 'img2img_steps', 'value': 20}]}}


def set_back_img2img():
    restore = forge_names.install(forge_host, forge_names.neo())
    try:
        named, said, kept = load.with_names_here('img2img', THERE)
        return [[c['value'] for c in named['scripts']['Sampler']], said['stand_ins'], said['lacking'], kept]
    finally:
        restore()


check('    an img2img press the same', attempt(set_back_img2img),
      [['Euler a', 'Beta', 20], [{**LACKS[0], 'as': 'Euler a'}, {**LACKS[1], 'as': 'Beta'}], [], []])
# The schedule type picked beside a sampler, where the press gives none this WebUI has.
stand_ins[0] = json.dumps({'samplers': {'DPM2 a': 'Euler a'}, 'sampler_types': {'DPM2 a': 'Beta', 'Euler': 'Beta'}})
A_WITH = [{**LACKS[0], 'as': 'Euler a', 'with': 'Beta'}]
for given, want in (('Automatic', ['Euler a', 'Beta', A_WITH, []]),
                    ('beta57', ['Euler a', 'Beta', [{**LACKS[0], 'as': 'Euler a'}, {**LACKS[1], 'as': 'Beta'}], []]),
                    ('Simple', ['Euler a', 'Simple', [{**LACKS[0], 'as': 'Euler a'}], []])):
    check('34. a kept press, the schedule type beside its sampler, where it gives %s' % given, attempt(lambda: set_back('DPM2 a', given)), want)
check('    a sampler this WebUI has: never used (guard)', attempt(lambda: set_back('Euler', 'Automatic')), ['Euler', 'Automatic', [], []])
check('    the usual settings\' own not replaced; their Automatic is none given',
      [attempt(lambda: set_back('DPM2 a', 'beta57', {'schedule_type': given})) for given in ('Karras', 'Automatic')],
      [['Euler a', 'Karras', [{**LACKS[0], 'as': 'Euler a'}], []], ['Euler a', 'Beta', A_WITH, []]])
# The usual sampler, found by a whole name its checkpoint's images give (send.usual_here): that row's boxes.
stand_ins[0] = json.dumps({'samplers': {'DPM2 a': 'Euler a', 'DPM2 a Karras': 'UniPC', 'euler_x_beta57': 'UniPC'},
                           'sampler_types': {'DPM2 a': 'Beta', 'DPM2 a Karras': 'Simple'}})
KARRAS_ROW = {'as': {'sampler': 'UniPC'}, 'whole': 'DPM2 a Karras'}
for given, want in (('Karras', ['UniPC', 'Karras', [{'name': 'DPM2 a Karras', 'kind': 'sampler', 'as': 'UniPC'}], []]),
                    ('Automatic', ['UniPC', 'Simple', [{'name': 'DPM2 a Karras', 'kind': 'sampler', 'as': 'UniPC', 'with': 'Simple'}], []])):
    check('35. a kept press with a usual sampler found by a whole name, its schedule type %s: that row\'s boxes, and named' % given,
          attempt(lambda: set_back('Euler', 'Simple', {'sampler': 'DPM2 a', 'schedule_type': given}, stood=KARRAS_ROW)), want)
check('35. one this WebUI has, another chosen for the whole name: the one chosen',
      attempt(lambda: set_back('Euler a', 'Simple', {'sampler': 'Euler'}, stood={'as': {'sampler': 'UniPC'}, 'whole': 'euler_x_beta57'})),
      ['UniPC', 'Simple', [{'name': 'euler_x_beta57', 'kind': 'sampler', 'as': 'UniPC'}], []])
check('    without the usual settings, the press\'s own sampler by its own row',
      attempt(lambda: set_back('DPM2 a', 'Simple', None, stood=KARRAS_ROW))[0], 'Euler a')
stand_ins[0] = json.dumps({'samplers': {'DPM2 a': 'Euler a'}, 'schedule_types': {'beta57': 'Simple'}, 'sampler_types': {'DPM2 a': 'Beta'}})
check('    one chosen for in the other list: that first', attempt(lambda: set_back('DPM2 a', 'beta57'))[:2], ['Euler a', 'Simple'])
stand_ins[0] = json.dumps({'sampler_types': {'DPM2 a': 'Beta'}})
check('    with no sampler to go with: not used', attempt(lambda: set_back('DPM2 a', 'beta57')), ['on screen', 'on screen', [], LACKS])
stand_ins[0] = ''
check('27. not chosen for: the boxes keep what is on screen, and both are named',
      attempt(lambda: set_back('DPM2 a', 'beta57')), ['on screen', 'on screen', [], LACKS])
check('    an img2img press the same', attempt(set_back_img2img),
      [['DPM2 a', 'beta57', 20], [], LACKS, ['img2img_sampling', 'img2img_scheduler']])
check('    one of two missing: the other is set', attempt(lambda: set_back('DPM2 a', 'Simple')), ['on screen', 'Simple', [], LACKS[:1]])
check('    one this WebUI has under another name is set by its own',
      attempt(lambda: set_back('Flux Realistic', 'Beta')), ['DPM++ 2s a RF', 'Beta', [], []])
check('28. a sampler hidden in Forge\'s settings, and Automatic, are set as pressed (guard)',
      attempt(lambda: set_back('Heun', 'Automatic'))[:2], ['Heun', 'Automatic'])
restore = forge_names.install(forge_host, ([], []))
check('    and any name where Forge\'s lists cannot be read (guard)',
      attempt(lambda: load.generation_values('txt2img', pressed_there('DPM2 a', 'beta57'), None, skip=SKIP)[0][17:19]), ['DPM2 a', 'beta57'])
restore()

# ================================================ an infotext, corrected
CIVITAI = ('a lighthouse\nSteps: 20, Seed: 5, Hires checkpoint: realisticVision [f47e942ad4], '
           'Hires Module 1: clearvaeSD15_v23, Refiner: chilloutmix [fc2511737a], Refiner switch at: 0.6')
controls = {'hr_checkpoint': HR_CHECKPOINT, 'hr_vae_te': HR_MODULES, 'txt2img_checkpoint': REFINER,
            'txt2img_cfg': REFINER_CFG}
check('Neo\'s paste is corrected: each name to the path its control lists, the hires modules read',
      attempt(lambda: load.corrections('txt2img', CIVITAI, None, controls)),
      ({'hr_checkpoint': r'_Hyper\realisticVision.safetensors', 'txt2img_checkpoint': r'_SD_1_5\chilloutmix.safetensors',
        'hr_vae_te': ['clearvaeSD15_v23.safetensors']}, []))
SHORT = ['Use same checkpoint', 'chilloutmix [fc2511737a]', 'realisticVision [f47e942ad4]']
short_hr = Dropdown('Hires Checkpoint', 'hr_checkpoint', choices=[(c, c) for c in SHORT])
check('the original Forge lists `name [hash]`: what its paste set is right, and stays',
      attempt(lambda: load.corrections('txt2img', CIVITAI, None, {'hr_checkpoint': short_hr})[0]),
      {'hr_checkpoint': 'realisticVision [f47e942ad4]'})
check('a hires module "Use same choices", or "Built-in", is said as Forge means it',
      attempt(lambda: (load.corrections('txt2img', 'x\nSteps: 1, Hires Module 1: Use same choices', None, controls)[0],
                       load.corrections('txt2img', 'x\nSteps: 1, Hires Module 1: Built-in', None, controls)[0])),
      ({'hr_vae_te': ['Use same choices']}, {'hr_vae_te': []}))
from model_manager.send import without_second_models   # noqa: E402
check('9. pasted with a pick of another model: the text loses the image\'s hires checkpoint, modules and refiner',
      without_second_models(CIVITAI), 'a lighthouse\nSteps: 20, Seed: 5')
check('   and Hires fix\'s two "Use same", nothing of the image\'s - the record\'s paths neither',
      attempt(lambda: load.corrections('txt2img', without_second_models(CIVITAI), stored, controls, True)),
      ({'hr_checkpoint': 'Use same checkpoint', 'hr_vae_te': ['Use same choices']}, []))
check('a file this WebUI lacks keeps what is on screen, and is named',
      attempt(lambda: load.corrections('txt2img', 'x\nSteps: 1, Hires checkpoint: gone [123], Hires Module 1: nope',
                                       None, controls)),
      ({'hr_checkpoint': None, 'hr_vae_te': []}, ['gone [123]', 'nope']))
check('an infotext with none of them corrects nothing',
      attempt(lambda: load.corrections('txt2img', 'x\nSteps: 1, Seed: 2', None, controls)), ({}, []))
# What a pasted text names that this WebUI does not offer is said, each with
# its kind, and nothing is set for it: Forge's paste stays as it is (#307).
from model_manager import send                             # noqa: E402
held_lists = send.forge_lists
send.forge_lists = lambda: ([('Euler a', ['euler_ancestral']), ('DPM++ 2M', [])], [('Karras', ['karras']), ('Simple', ['simple'])])
OFFER = [(c, c) for c in ('None', 'face_yolov8n.pt')]
OFFERED = {'txt2img_hr_upscaler': Dropdown('Upscaler', 'txt2img_hr_upscaler', choices=[(c, c) for c in ('Latent', '4x-UltraSharp')]),
           'script_txt2img_adetailer_ad_model': Dropdown('ADetailer Detector', 'script_txt2img_adetailer_ad_model', choices=OFFER),
           'script_txt2img_adetailer_ad_model_2nd': Dropdown('ADetailer Detector 2nd', 'script_txt2img_adetailer_ad_model_2nd',
                                                             choices=OFFER)}
check('each name the text gives that this WebUI does not offer, with its kind',
      attempt(lambda: load.unavailable('txt2img', 'x\nSteps: 20, Sampler: DPM2 a, Schedule type: beta57, Hires upscaler: '
                                       '4x-UltraSharpV2, ADetailer model: face_yolov9c.pt, ADetailer model 2nd: eyes.pt', OFFERED)),
      [{'name': 'DPM2 a', 'kind': 'sampler'}, {'name': 'beta57', 'kind': 'schedule type'},
       {'name': '4x-UltraSharpV2', 'kind': 'Hires upscaler'}, {'name': 'face_yolov9c.pt', 'kind': 'ADetailer detector'},
       {'name': 'eyes.pt', 'kind': 'ADetailer 2nd detector'}])
check('names it offers - a sampler and schedule type by Send\'s matching (#309) - none',
      attempt(lambda: load.unavailable('txt2img', 'x\nSteps: 20, Sampler: euler_ancestral, Schedule type: karras, Hires upscaler: '
                                       '4x-UltraSharp, ADetailer model: face_yolov8n.pt, ADetailer model 2nd: None', OFFERED)), [])
check('the original Forge\'s Automatic is no schedule type given: an old-style sampler name splits, and a scheduler '
      'Civitai\'s data gave is read',
      attempt(lambda: [load.unavailable('txt2img', 'x\nSteps: 20, Sampler: DPM++ 2M Karras, Schedule type: Automatic', {}),
                       load.unavailable('txt2img', 'x\nSteps: 20, Sampler: DPM++ 2M, Schedule type: Automatic, scheduler: beta57', {})]),
      [[], [{'name': 'beta57', 'kind': 'schedule type'}]])
CLASSES = Dropdown('Detector Classes', 'script_txt2img_adetailer_ad_model_classes', choices=[])
THIRD = Dropdown('ADetailer Detector 3rd', 'script_txt2img_adetailer_ad_model_3rd', choices=OFFER)
check('every ADetailer tab by its ordinal - and its detector\'s classes are no detector',
      attempt(lambda: load.unavailable('txt2img', 'x\nSteps: 20, Sampler: Euler a, ADetailer model classes: face, '
                                       'ADetailer model 3rd: hand_yolov9c.pt', {**OFFERED, CLASSES.elem_id: CLASSES, THIRD.elem_id: THIRD})),
      [{'name': 'hand_yolov9c.pt', 'kind': 'ADetailer 3rd detector'}])
check('Civitai\'s Undefined sampler is Euler to both Forges: not missing',
      attempt(lambda: load.unavailable('txt2img', 'x\nSteps: 20, Sampler: Undefined, Schedule type: Karras', {})), [])
check('a control this WebUI does not draw - no ADetailer here - says nothing for it',
      attempt(lambda: load.unavailable('txt2img', 'x\nSteps: 20, Sampler: Euler a, ADetailer model: face_yolov9c.pt', {})), [])
send.forge_lists = lambda: ([], [])
check('no samplers to read: nothing said of them',
      attempt(lambda: load.unavailable('txt2img', 'x\nSteps: 20, Sampler: DPM2 a, Schedule type: beta57', {})), [])
send.forge_lists = held_lists
# Each ADetailer detector under this WebUI's name for it (#328): the two
# ADetailers name their MediaPipe detectors differently, and Forge's paste
# sets a dropdown only to a choice it offers.
NEO_DETECTORS = ['None', 'face_yolov8n.pt', 'mediapipe_face_full.tflite', 'mediapipe_face_short.tflite',
                 'face_landmarker.task']
ORIGINAL_DETECTORS = ['None', 'face_yolov8n.pt', 'mediapipe_face_full', 'mediapipe_face_short',
                      'mediapipe_face_mesh', 'mediapipe_face_mesh_eyes_only']
check("each pair both ways: the original Forge's names where the tab offers Neo's, Neo's where it offers the original's",
      [attempt(lambda: send.match_detectors(
          'x\nSteps: 20, ADetailer model: mediapipe_face_full, ADetailer model 2nd: mediapipe_face_short, '
          'ADetailer model 3rd: mediapipe_face_mesh', {'': NEO_DETECTORS, '2nd': NEO_DETECTORS, '3rd': NEO_DETECTORS})),
       attempt(lambda: send.match_detectors(
           'x\nSteps: 20, ADetailer model: mediapipe_face_full.tflite, ADetailer model 2nd: mediapipe_face_short.tflite, '
           'ADetailer model 3rd: face_landmarker.task',
           {'': ORIGINAL_DETECTORS, '2nd': ORIGINAL_DETECTORS, '3rd': ORIGINAL_DETECTORS}))],
      ['x\nSteps: 20, ADetailer model: mediapipe_face_full.tflite, ADetailer model 2nd: mediapipe_face_short.tflite, '
       'ADetailer model 3rd: face_landmarker.task',
       'x\nSteps: 20, ADetailer model: mediapipe_face_full, ADetailer model 2nd: mediapipe_face_short, '
       'ADetailer model 3rd: mediapipe_face_mesh'])
check('a tab offering neither name keeps the name given, as does eyes only, which Neo lacks - the notice names both',
      attempt(lambda: send.match_detectors(
          'x\nSteps: 20, ADetailer model: mediapipe_face_full, ADetailer model 2nd: mediapipe_face_mesh_eyes_only',
          {'': ['None', 'face_yolov8n.pt'], '2nd': NEO_DETECTORS})),
      'x\nSteps: 20, ADetailer model: mediapipe_face_full, ADetailer model 2nd: mediapipe_face_mesh_eyes_only')
check('a name the tab offers is kept, though its pair is offered too',
      attempt(lambda: send.match_detectors('x\nSteps: 20, ADetailer model: mediapipe_face_full, Seed: 1',
                                           {'': NEO_DETECTORS + ['mediapipe_face_full']})),
      'x\nSteps: 20, ADetailer model: mediapipe_face_full, Seed: 1')
check("only a tab's detector field: its classes, the prompt, and a tab this WebUI does not draw stay as they are",
      attempt(lambda: send.match_detectors(
          'mediapipe_face_full\nNegative prompt: ADetailer model: mediapipe_face_full\nSteps: 20, '
          'ADetailer model classes: mediapipe_face_full, ADetailer model 5th: mediapipe_face_full, '
          'ADetailer prompt: mediapipe_face_full', {'': NEO_DETECTORS})),
      'mediapipe_face_full\nNegative prompt: ADetailer model: mediapipe_face_full\nSteps: 20, '
      'ADetailer model classes: mediapipe_face_full, ADetailer model 5th: mediapipe_face_full, '
      'ADetailer prompt: mediapipe_face_full')
check('no ADetailer drawn: the text as it is',
      attempt(lambda: send.match_detectors('x\nSteps: 20, ADetailer model: mediapipe_face_full', {})),
      'x\nSteps: 20, ADetailer model: mediapipe_face_full')

# The image's clip skip as an entry of the tab's Override settings, where
# Send's setting asks it and it differs from Forge's Clip Skip: for the
# generations made while it is there; the setting itself never changed (#318).
from model_manager import forge_host                       # noqa: E402
held_host = (forge_host.forge_setting, forge_host.store_settings)
clip_state = {'CLIP_stop_at_last_layers': 2}
stored = []
forge_host.forge_setting = lambda key: clip_state.get(key)
forge_host.store_settings = lambda values: stored.append(dict(values)) or list(values)
BOX = Dropdown('Override settings', 'txt2img_override_settings', value=[])
OTHER = Dropdown('Sampler', 'txt2img_sampling', value='Euler')
def override(value, pasted, outputs=None):
    outputs = outputs or [OTHER, BOX]
    values = ['Euler', pasted][:len(outputs)]
    answer = load.clip_skip_override('txt2img', values, outputs, value)
    shown = values[-1] if outputs[-1] is BOX else None
    return answer, (shown.get('value'), shown.get('choices'), shown.get('visible')) if isinstance(shown, dict) else shown
check('the image\'s clip skip added to what the paste put in Override settings, shown; the setting never set',
      [attempt(lambda: override(1, {'__type__': 'update', 'value': ['VAE/TE: []'], 'choices': ['VAE/TE: []'], 'visible': True})), stored],
      [({'clip_skip': {'value': 1, 'yours': 2}}, (['VAE/TE: []', 'Clip skip: 1'], ['VAE/TE: []', 'Clip skip: 1'], True)), []])
check('a Clip skip entry already there is replaced, not doubled; a paste that left the box as it was gets one',
      [attempt(lambda: override(3, {'__type__': 'update', 'value': ['Clip skip: 1'], 'choices': ['Clip skip: 1']}))[1],
       attempt(lambda: override(1, {'__type__': 'update'}))[1]],
      [(['Clip skip: 3'], ['Clip skip: 3'], True), (['Clip skip: 1'], ['Clip skip: 1'], True)])
check('your setting already the image\'s, or none to add: the box as the paste left it, nothing said',
      [attempt(lambda: override(2, {'__type__': 'update', 'value': []})), attempt(lambda: override(None, {'__type__': 'update', 'value': []}))],
      [({}, ([], None, None)), ({}, ([], None, None))])
check('no Override settings among the outputs: nothing', attempt(lambda: override(1, 'x', [OTHER]))[0], {})
opts.model_manager_send_clip_skip = False
check('Send\'s setting off: nothing', attempt(lambda: override(1, {'__type__': 'update', 'value': []}))[0], {})
opts.model_manager_send_clip_skip = True
# Above the setting's highest, 6 unless changed, none is added (#339): from 8
# up the picture comes out unusable.
check('above the highest: nothing added, the box as the paste left it; the answer names the highest',
      attempt(lambda: override(10, {'__type__': 'update', 'value': ['VAE/TE: []'], 'choices': ['VAE/TE: []']})),
      ({'clip_skip': {'value': 10, 'yours': 2, 'highest': 6}}, (['VAE/TE: []'], ['VAE/TE: []'], None)))
check("the original Forge's paste made its own entry above the highest: taken out, the rest kept; alone, the box hidden",
      [attempt(lambda: override(10, {'__type__': 'update', 'value': ['VAE/TE: []', 'Clip skip: 10']}))[1],
       attempt(lambda: override(11, {'__type__': 'update', 'value': ['Clip skip: 11']}))[1]],
      [(['VAE/TE: []'], ['VAE/TE: []'], True), ([], [], False)])
check('at the highest it is added; set to 12, so is 10',
      [attempt(lambda: override(6, {'__type__': 'update', 'value': []})),
       [setattr(opts, 'model_manager_send_clip_skip_max', 12), attempt(lambda: override(10, {'__type__': 'update', 'value': []}))][1]],
      [({'clip_skip': {'value': 6, 'yours': 2}}, (['Clip skip: 6'], ['Clip skip: 6'], True)),
       ({'clip_skip': {'value': 10, 'yours': 2}}, (['Clip skip: 10'], ['Clip skip: 10'], True))])
del opts.model_manager_send_clip_skip_max
OLD = {'hr_checkpoint_path': PATHS['chill'], 'hr_modules': [r'F:\vae\ae.safetensors'], 'refiner_path': PATHS['rv'],
       'params': {'refiner_cfg': 3.0}}
check('a record\'s own paths win, and its refiner CFG comes back, which no infotext carries',
      attempt(lambda: load.corrections('txt2img', CIVITAI, OLD, controls)),
      ({'hr_checkpoint': r'_SD_1_5\chilloutmix.safetensors', 'txt2img_checkpoint': r'_Hyper\realisticVision.safetensors',
        'hr_vae_te': ['ae.safetensors'], 'txt2img_cfg': 3.0}, []))

# Forge's own paste, run by the hidden button: found when asked, its answer
# corrected in the same event.
OUTPUTS = FIXED[1:] + RUNNER.inputs + [OVERRIDE]
found()
check('without Forge\'s paste the button says so, for the page to paste itself',
      attempt(lambda: load.paste_values('txt2img', CIVITAI, None, OUTPUTS, skip=SKIP)),
      "raised NoPaste: Forge's paste for txt2img was not found")
# Forge wires its paste once the tabs are built, in the page's whole Blocks
# (shared.demo), not the tab's: found there.
PAGE = types.SimpleNamespace(fns={0: OWN, 1: PASTE})
sys.modules['modules.shared'].demo = PAGE
check("Forge's paste is found in the page's whole Blocks, where Forge wires it",
      attempt(lambda: capture.paste_click('txt2img') is PASTE), True)
pasted = attempt(lambda: load.paste_values('txt2img', CIVITAI, None, OUTPUTS, skip=SKIP))
at = {id(c): n for n, c in enumerate(OUTPUTS)}
check("Forge's paste is run, and what it gets wrong set right",
      attempt(lambda: (pasted[0][at[id(FIXED[1])]]['value'], pasted[0][at[id(HR_CHECKPOINT)]],
                       pasted[0][at[id(HR_MODULES)]], pasted[0][at[id(REFINER)]], pasted[1])),
      ('a lighthouse', r'_Hyper\realisticVision.safetensors', ['clearvaeSD15_v23.safetensors'],
       r'_SD_1_5\chilloutmix.safetensors', []))
check('a control the paste does not set keeps what is on screen',
      attempt(lambda: pasted[0][at[id(SUBSEED)]] is SKIP), True)
def short_answer(text):
    return [{'__type__': 'update'}]


short_answer.__name__ = 'paste_func'
PASTE.fn = short_answer
check('a paste that answers otherwise than a value per control is not trusted',
      attempt(lambda: load.paste_values('txt2img', CIVITAI, None, OUTPUTS, skip=SKIP)),
      "raised NoPaste: Forge's paste for txt2img answered list, not a value for each of its 7 controls")
PASTE.fn = paste_func
check("with a generation named, its record corrects the paste: its refiner's CFG too",
      attempt(lambda: load.paste_values('txt2img', 'a\nSteps: 1', generation_id, OUTPUTS, skip=SKIP)[0][at[id(REFINER_CFG)]]),
      3.0)

# =============================================================== the button
import gradio as gr                                      # noqa: E402
generate_count = len(OWN.inputs) - 1
extras = [OVERRIDE]
# The page names the source (#302): the server pastes a generation's text, or
# sets its kept press back.
answer = attempt(lambda: load._loader('txt2img', list(range(generate_count)), extras)(
    json.dumps({'source': {'kind': 'generation', 'generation': pasted_id}, 'nonce': 'p1'})))
check('an infotext is answered for every output, the files missing named, what else it lacks (#307), '
      'and the clip skip set (#318)',
      attempt(lambda: (len(answer), {k: v for k, v in json.loads(answer[-1]).items()
                                     if k in ('nonce', 'pasted', 'missing', 'replayed', 'unavailable', 'clip_skip')})),
      (generate_count + len(extras) + 1, {'nonce': 'p1', 'pasted': True, 'missing': ['gone [1]'],
                                         'unavailable': [{'name': 'DPM2 a', 'kind': 'sampler'}],
                                         'clip_skip': {'value': 1, 'yours': 2}}))
check('its Override settings - after Generate\'s own inputs, the first extra - hold the image\'s clip skip, and no other output does',
      attempt(lambda: [n for n, v in enumerate(answer[:-1]) if 'Clip skip: 1' in json.dumps(v, default=str)]), [generate_count])
forge_host.forge_setting, forge_host.store_settings = held_host
answer = attempt(lambda: load._loader('txt2img', list(range(generate_count)), extras)(
    json.dumps({'source': {'kind': 'generation', 'generation': generation_id, 'image': second['id']}, 'nonce': 'g1'})))
check('a generation\'s image is answered as a task is',
      attempt(lambda: json.loads(answer[-1])),
      {'nonce': 'g1', 'replayed': True, 'generation': generation_id, 'skipped': [], 'notes': [],
       'sent_from': {'sent_from': 'generation_image', 'sent_image_id': second['id']}})


# The same two answers with a stand-in chosen (#507): the notice's words, to the page.
def told(asked):
    restore = forge_names.install(forge_host, forge_names.neo())
    try:
        got = json.loads(load._loader('txt2img', list(range(generate_count)), extras)(
            json.dumps({'source': {'kind': 'generation', 'generation': asked}, 'nonce': 'n'}))[-1])
        return {k: got.get(k) for k in ('pasted', 'replayed', 'stand_ins', 'unavailable', 'lacking', 'rows') if k != 'rows' or k in got}
    finally:
        restore()


there = pressed_there('DPM2 a', 'beta57')
check('32. a paste\'s answer holds the table\'s rows for what is missing, for the notice\'s link', attempt(lambda: told(pasted_id)).get('rows'),
      [{'name': 'DPM2 a', 'kind': 'sampler'}])
stand_ins[0] = '{"samplers":{"DPM2 a":"Euler a"}}'
check('10. a paste\'s answer holds the stand-in used, and nothing is missing', attempt(lambda: told(pasted_id)),
      {'pasted': True, 'replayed': None, 'stand_ins': [{**LACKS[0], 'as': 'Euler a'}], 'unavailable': [], 'lacking': None})
check('11. a kept press\'s holds the stand-in used and the name with none', attempt(lambda: told(there)),
      {'pasted': None, 'replayed': True, 'stand_ins': [{**LACKS[0], 'as': 'Euler a'}], 'unavailable': None, 'lacking': LACKS[1:]})
stand_ins[0] = ''
# An image that names no sampler (#508): the answer says what the tab was set
# to instead, read off the paste - each WebUI's own, as its paste gives it.
import model_manager.usual_settings as usual_settings    # noqa: E402
db.store_images(facts['version_ids'][0], page=3, images=[
    {'id': 990010 + n, 'url': 'https://example.invalid/i/%d.jpeg' % (990010 + n), 'width': 512, 'height': 768,
     'browsingLevel': 1, 'createdAt': '2026-01-01T00:00:00.000Z',
     'meta': {'prompt': 'a lighthouse', 'steps': 8, 'cfgScale': 1, 'seed': 1, **more}}
    for n, more in enumerate(({}, {'scheduler': 'simple'}, {'sampler': 'Euler a'}, {'sampler': 'DPM2 a'},
                              {'sampler': 'Undefined'}, {'scheduler': 'my_own'}, {'Schedule type': 'Automatic'}, {'sampler': '_simple'}))])
BARE, TYPED, NAMED, LACKED, UNDEFINED, OWN_TYPE, AUTOMATIC, TYPE_ALONE = range(990010, 990018)


def instead(lists, image, usual=None):
    """What a Send's answer says of no sampler, and what it names as missing."""
    def paste_both(text):
        return paste_func(text) + [{'__type__': 'update', 'value': v}
                                   for v in forge_names.pasted(forge_names.parsed(text, lists), lists)]

    paste_both.__name__ = 'paste_func'
    fields = infotext_utils.paste_fields['txt2img']['fields']
    held, chosen = (list(fields), PASTE.outputs, PASTE.fn), usual_settings.chosen
    fields += [(SAMPLING, 'Sampler'), (SCHEDULE, 'Schedule type')]
    PASTE.outputs, PASTE.fn = PASTE_OUTPUTS + [SAMPLING, SCHEDULE], paste_both
    SCHEDULE.choices = [(label, label) for label, _ in lists[1]]
    usual_settings.chosen = lambda *a: usual
    restore = forge_names.install(forge_host, lists)
    try:
        got = json.loads(load._loader('txt2img', list(range(generate_count)), extras)(
            json.dumps({'source': {'kind': 'civitai', 'image': image}, 'nonce': 'n'}))[-1])
        return got.get('no_sampler'), [m['name'] for m in got.get('unavailable', ['not pasted'])]
    except Exception as e:                               # noqa: BLE001
        return 'raised %s: %s' % (type(e).__name__, e)
    finally:
        restore()
        fields[:], PASTE.outputs, PASTE.fn = held
        usual_settings.chosen = chosen
        del SCHEDULE.choices


def was(sampler, schedule_type, typed):
    return {'typed': typed, 'sampler': sampler, 'schedule_type': schedule_type}


NEO_LISTS, ORIGINAL_LISTS = forge_names.neo(), forge_names.original()
check('508. an image with no sampler and no schedule type: the answer names the Euler and Automatic the tab was set to',
      instead(NEO_LISTS, BARE), (was('Euler', 'Automatic', False), []))
check('     with a schedule type: that it gave one, and which was set', instead(NEO_LISTS, TYPED), (was('Euler', 'Simple', True), []))
check('     the original Forge\'s paste: its own first sampler, DPM++ 2M', instead(ORIGINAL_LISTS, BARE), (was('DPM++ 2M', 'Automatic', False), []))
check('     a schedule type this WebUI lacks: what was set for it, beside the name that is missing',
      instead(NEO_LISTS, OWN_TYPE), (was('Euler', 'Automatic', True), ['my_own']))
check('     Automatic is no schedule type given', instead(NEO_LISTS, AUTOMATIC), (was('Euler', 'Automatic', False), []))
check('     a sampler\'s name that holds a schedule type alone', instead(NEO_LISTS, TYPE_ALONE), (was('Euler', 'Simple', True), []))
check('     the pick\'s usual settings give a schedule type alone: still no sampler',
      instead(NEO_LISTS, BARE, {'schedule_type': 'Beta'}), (was('Euler', 'Beta', True), []))
check('     they give the sampler: nothing said (guard)', instead(NEO_LISTS, BARE, {'sampler': 'Euler a'}), (None, []))
check('     a sampler and no schedule type: nothing said (guard)', instead(NEO_LISTS, NAMED), (None, []))
check('     a sampler this WebUI lacks: named as missing, and nothing more (guard)', instead(NEO_LISTS, LACKED), (None, ['DPM2 a']))
check('     Undefined, Civitai\'s word for one it does not know: no sampler', instead(NEO_LISTS, UNDEFINED), (was('Euler', 'Automatic', False), []))

# Before either paste reads the text, each ADetailer detector is given this
# WebUI's name for it (#328): a Civitai image's text and a generation's own.
# ADetailer's detector boxes are among the fields Forge's paste sets, and the
# loader's extra outputs - not Generate's inputs, which get one State per tab.
AD_FIRST = Dropdown('ADetailer detector', 'script_txt2img_adetailer_ad_model', value='None',
                    choices=[(c, c) for c in NEO_DETECTORS])
AD_THIRD = Dropdown('ADetailer detector 3rd', 'script_txt2img_adetailer_ad_model_3rd', value='None',
                    choices=[(c, c) for c in NEO_DETECTORS])
held_paste = (list(infotext_utils.paste_fields['txt2img']['fields']), PASTE.outputs, PASTE.fn)
infotext_utils.paste_fields['txt2img']['fields'] += [(AD_FIRST, 'ADetailer model'), (AD_THIRD, 'ADetailer model 3rd')]
PASTE.outputs = PASTE_OUTPUTS + [AD_FIRST, AD_THIRD]
ad_extras = extras + [AD_FIRST, AD_THIRD]
pasted_texts = []


def ad_paste(text):
    pasted_texts.append(text)
    return paste_func(text) + [{'__type__': 'update'}, {'__type__': 'update'}]


ad_paste.__name__ = 'paste_func'
PASTE.fn = ad_paste
db.store_images(facts['version_ids'][0], page=2, images=[
    {'id': 990001, 'url': 'https://example.invalid/i/990001.jpeg', 'width': 512, 'height': 768, 'browsingLevel': 1,
     'createdAt': '2026-01-01T00:00:00.000Z',
     'meta': {'prompt': 'a face', 'Steps': 20, 'Seed': 3, 'ADetailer model': 'mediapipe_face_full'}}])
ad_generation = db.record_generation(
    {'created_at': '2026-10-27T12:00:00', 'mode': 'txt2img', 'prompt': 'y', 'n_iter': 1, 'batch_size': 1,
     'image_count': 1},
    [{'position': 0, 'iteration': 0, 'path': 'ad.png', 'prompt': 'y', 'seed': 2, 'subseed': 2, 'negative_prompt': '',
      'infotext': 'y\nSteps: 1, Seed: 2, ADetailer model: face_yolov8n.pt, ADetailer model 3rd: mediapipe_face_mesh'}],
    [[]])


def ad_send(source, nonce):
    del pasted_texts[:]
    answer = attempt(lambda: load._loader('txt2img', list(range(generate_count)), ad_extras)(
        json.dumps({'source': source, 'nonce': nonce})))
    return attempt(lambda: (pasted_texts[-1].split('\n')[-1] if pasted_texts else None,
                            json.loads(answer[-1]).get('unavailable')))


check("a Civitai image's mediapipe_face_full reaches Forge's paste as Neo's name, and the notice does not name it",
      attempt(lambda: (lambda line, said: ('ADetailer model: mediapipe_face_full.tflite' in line, said))(
          *ad_send({'kind': 'civitai', 'image': 990001}, 'ad1'))),
      (True, []))
check("a generation's own text: its 3rd tab's face mesh reaches the paste as Neo's Face Landmarker, its 1st tab as it was",
      attempt(lambda: (lambda line, said: ('ADetailer model 3rd: face_landmarker.task' in line,
                                           'ADetailer model: face_yolov8n.pt' in line, said))(
          *ad_send({'kind': 'generation', 'generation': ad_generation}, 'ad2'))),
      (True, True, []))
eyes_generation = db.record_generation(
    {'created_at': '2026-10-27T12:01:00', 'mode': 'txt2img', 'prompt': 'z', 'n_iter': 1, 'batch_size': 1,
     'image_count': 1},
    [{'position': 0, 'iteration': 0, 'path': 'eyes.png', 'prompt': 'z', 'seed': 4, 'subseed': 4, 'negative_prompt': '',
      'infotext': 'z\nSteps: 1, Seed: 4, ADetailer model: mediapipe_face_mesh_eyes_only'}], [[]])
check('eyes only, which Neo lacks under any name, reaches the paste as given, and the notice names it',
      attempt(lambda: (lambda line, said: ('ADetailer model: mediapipe_face_mesh_eyes_only' in line, said))(
          *ad_send({'kind': 'generation', 'generation': eyes_generation}, 'ad4'))),
      (True, [{'name': 'mediapipe_face_mesh_eyes_only', 'kind': 'ADetailer detector'}]))
del PAGE.fns[1]
check("with Forge's paste not found, the text the page pastes itself carries Neo's name too",
      attempt(lambda: 'ADetailer model: mediapipe_face_full.tflite' in json.loads(load._loader(
          'txt2img', list(range(generate_count)), ad_extras)(json.dumps({'source': {'kind': 'civitai', 'image': 990001},
                                                               'nonce': 'ad3'}))[-1]).get('text', '')),
      True)
infotext_utils.paste_fields['txt2img']['fields'][:], PASTE.outputs, PASTE.fn = held_paste
PAGE.fns[1] = PASTE

# ================================================ no checkpoint selected yet
# Neo has None selected on a switch to a UI preset never used, until Send's
# pick arrives, and its paste raises on it (#441): the loader waits for one.
import threading                                         # noqa: E402
import time                                              # noqa: E402
from model_manager.install import INSTALL_KEY            # noqa: E402

check('a paste waits 10 s at most, looking every 50 ms',
      (getattr(load, 'CHECKPOINT_SECONDS', None), getattr(load, 'CHECKPOINT_STEP', None)), (10, 0.05))
looks, pastes, console = [], [], []
real_look, real_say = getattr(load, 'no_checkpoint', lambda: False), load.say
load.no_checkpoint = lambda: (looks.append(1), real_look())[1]
load.say = console.append


def seen_paste(text):
    pastes.append(opts.data.get('sd_model_checkpoint', 'no such key'))
    return paste_func(text)


def lenient_paste(text):
    """The original Forge's, on a text that names no model: None is never read."""
    pastes.append(opts.data['sd_model_checkpoint'])
    return [{'__type__': 'update', 'value': text.split('\n')[0]}] + [{'__type__': 'update'}] * 6


seen_paste.__name__ = lenient_paste.__name__ = 'paste_func'
PASTE.fn = seen_paste


def ask_loader(source, nonce):
    return load._loader('txt2img', list(range(generate_count)), extras, [None] * generate_count)(
        json.dumps({'source': source, 'nonce': nonce}))


def with_checkpoint(value, fn, later=None, limit=10):
    """fn's answer with this checkpoint held, set to `later` after 200 ms where given, and how long it took."""
    del looks[:], pastes[:], console[:]
    opts.data = {} if value == 'no such key' else {'sd_model_checkpoint': value}
    load.CHECKPOINT_SECONDS = limit
    started = time.monotonic()
    if later is not None:
        timer = threading.Timer(0.2, lambda: opts.data.update(sd_model_checkpoint=later))
        timer.start()
    try:
        return attempt(fn), time.monotonic() - started
    finally:
        if later is not None:
            timer.join()


PASTED = {'kind': 'generation', 'generation': pasted_id}
before, _ = with_checkpoint('model.safetensors', lambda: ask_loader(PASTED, 'w'))
check('a checkpoint selected: pasted, no wait made, nothing said of one',
      (pastes, len(looks) <= 1, [c for c in console if 'checkpoint' in c]), (['model.safetensors'], True, []))
late, took = with_checkpoint(None, lambda: ask_loader(PASTED, 'w'), later='model.safetensors')
check('none yet, selected 200 ms later: pasted once, with it selected, short of the limit; every value as with it before',
      (pastes, late == before, 0.15 < took < 5), (['model.safetensors'], True, True))
check('looked for every 50 ms: some times, not all the time', 4 <= len(looks) <= 12, True)
check('and the wait is said in the console, with its length',
      [bool(re.fullmatch(r'Send: waited \d+ ms for Forge to select the checkpoint', c)) for c in console if 'waited' in c],
      [True])
never, took = with_checkpoint(None, lambda: ask_loader(PASTED, 'w'), limit=0.15)
check('none at all: said in plain words, not as no paste, the setting untouched',
      (attempt(lambda: {k: json.loads(never[-1]).get(k) for k in ('error', 'no_paste', 'pasted')}), opts.data),
      ({'error': 'no checkpoint is selected in Forge', 'no_paste': None, 'pasted': None}, {'sd_model_checkpoint': None}))
check('at the limit set, not later; the console says the wait and what Forge\'s paste raised',
      (took < 5, [c for c in console if 'no checkpoint selected' in c], any('NoneType' in c for c in console)),
      (True, ['Send: no checkpoint selected in Forge after 0.15 s; pasting without one'], True))
check('and every control left as it is on screen',
      attempt(lambda: [n for n, v in enumerate(never[:-1]) if v != gr.update()]), [])
held_reader, infotext_utils.parse_generation_parameters = infotext_utils.parse_generation_parameters, lambda t: {}
PASTE.fn = lenient_paste
lenient, _ = with_checkpoint(None, lambda: load.paste_values('txt2img', 'a lighthouse', None, OUTPUTS, skip=SKIP), limit=0.15)
check('none at all, and a paste that does not read it: pasted, as before',
      attempt(lambda: (pastes, lenient[0][at[id(FIXED[1])]]['value'])), ([None], 'a lighthouse'))
infotext_utils.parse_generation_parameters = held_reader


def wrong_paste(text):
    raise TypeError('another fault')


wrong_paste.__name__ = 'paste_func'
PASTE.fn = wrong_paste
check('a TypeError of another cause, a checkpoint selected, keeps its own words',
      with_checkpoint('model.safetensors', lambda: load.paste_values('txt2img', CIVITAI, None, OUTPUTS, skip=SKIP))[0],
      'raised TypeError: another fault')


def unread_paste(text):
    raise ValueError('another fault')


unread_paste.__name__ = 'paste_func'
PASTE.fn = unread_paste
check('and an error of another kind keeps its own, with none selected too',
      with_checkpoint(None, lambda: load.paste_values('txt2img', CIVITAI, None, OUTPUTS, skip=SKIP), limit=0.15)[0],
      'raised ValueError: another fault')
del PAGE.fns[1]
check("Forge's paste not found: said at once, with none selected and no look for one",
      (with_checkpoint(None, lambda: load.paste_values('txt2img', CIVITAI, None, OUTPUTS, skip=SKIP), limit=0.15)[0], looks),
      ("raised NoPaste: Forge's paste for txt2img was not found", []))
PAGE.fns[1] = PASTE
PASTE.fn = seen_paste
for held in ('', 'no such key'):
    out, took = with_checkpoint(held, lambda: ask_loader(PASTED, 'w'))
    check('%s: pasted, no wait made' % (repr(held) if held == '' else held),
          (pastes, len(looks) <= 1, out == before, took < 5), ([held], True, True, True))
del opts.data, looks[:]
PASTE.fn = paste_func
check('Forge keeps no such dictionary: pasted, no wait made',
      (attempt(lambda: load.paste_values('txt2img', CIVITAI, None, OUTPUTS, skip=SKIP)) == pasted, len(looks) <= 1),
      (True, True))
PASTE.fn = seen_paste
out, took = with_checkpoint(None, lambda: ask_loader({'kind': 'generation', 'generation': generation_id,
                                                     'image': second['id']}, 'w'), limit=0.15)
check('a kept press set back: with none selected, no look, no wait, no paste',
      (attempt(lambda: json.loads(out[-1]).get('replayed')), looks, pastes), (True, [], []))
own_task = db.add_task({'install': INSTALL_KEY, 'mode': 'txt2img', 'inputs': generation_inputs})
out, took = with_checkpoint(None, lambda: ask_loader({'kind': 'task', 'task': own_task}, 'w'), limit=0.15)
check('a task loaded: the same',
      (attempt(lambda: (json.loads(out[-1]).get('task'), json.loads(out[-1]).get('error'))), looks, pastes),
      ((own_task, None), [], []))
empty_id = db.record_generation(
    {'created_at': '2026-10-27T12:02:00', 'mode': 'txt2img', 'prompt': '', 'n_iter': 1, 'batch_size': 1, 'image_count': 1},
    [{'position': 0, 'iteration': 0, 'path': 'n.png', 'prompt': '', 'seed': 1, 'subseed': 1, 'negative_prompt': '',
      'infotext': ''}], [[]])
out, took = with_checkpoint(None, lambda: ask_loader({'kind': 'generation', 'generation': empty_id}, 'w'), limit=0.15)
check('an image with no data: the same', (attempt(lambda: json.loads(out[-1]).get('empty')), looks, pastes), (True, [], []))
held_values, load.generation_values = load.generation_values, lambda *a, **k: 1 / 0
out, took = with_checkpoint(None, lambda: ask_loader({'kind': 'generation', 'generation': generation_id,
                                                     'image': second['id']}, 'w'), later='model.safetensors')
load.generation_values = held_values
check('a kept press that cannot be set back is pasted, the checkpoint waited for',
      (attempt(lambda: json.loads(out[-1]).get('pasted')), pastes), (True, ['model.safetensors']))
load.no_checkpoint, load.say, PASTE.fn = real_look, real_say, paste_func
load.CHECKPOINT_SECONDS = 10
del opts.data, PAGE.fns[1]
answer = attempt(lambda: load._loader('txt2img', list(range(generate_count)), extras)(
    json.dumps({'source': {'kind': 'generation', 'generation': pasted_id}, 'nonce': 'p2'})))
check('with Forge\'s paste not found, nothing is set and the page is told to paste itself',
      attempt(lambda: (answer[:-1] == [gr.update()] * (generate_count + 1), json.loads(answer[-1]).get('no_paste'))),
      (True, True))

# Built once per build of the UI, with the first of our tabs: the queue off
# needs them too.
built = []
real_textbox, real_button = gr.Textbox, gr.Button
gr.Textbox = lambda **k: Textbox(None, k.get('elem_id'))


def a_button(**k):
    button = Button(None, k.get('elem_id'))
    built.append(button)
    return button


gr.Button = a_button
GENERATE.wired.clear()
attempt(lambda: load.new_build())
attempt(lambda: load.wire_send_buttons())
attempt(lambda: load.wire_send_buttons())
gr.Textbox, gr.Button = real_textbox, real_button
check('the hidden buttons are built once per build, named for Send', [b.elem_id for b in built], ['mm_load_txt2img', 'mm_usual_txt2img'])
wired = built[0].wired[0] if built and built[0].wired else {}
check("their outputs: Generate's inputs, then the paste's other controls, then the answer",
      attempt(lambda: (wired['outputs'][:-1] == OWN.inputs[1:] + [OVERRIDE], wired['outputs'][-1].elem_id)),
      (True, 'mm_load_txt2img_answer'))
check('and, generations being recorded, our listener on Generate', len(GENERATE.wired), 1)
# The usual settings button of a checkpoint picked in the top bar (#489): its
# outputs are its inputs, the same controls in the same order, those five
# alone - an output out of order would write the sampler into the steps.
usual_wired = built[1].wired[0] if len(built) > 1 and built[1].wired else {}
check('the usual settings button: its outputs its inputs, in order, then its answer',
      attempt(lambda: (usual_wired['outputs'][:-1] == usual_wired['inputs'][1:],
                       usual_wired['inputs'][0].elem_id, usual_wired['outputs'][-1].elem_id)),
      (True, 'mm_usual_txt2img_asked', 'mm_usual_txt2img_answer'))
check('and those controls the five a pick\'s usual settings set',
      attempt(lambda: [c.elem_id for c in usual_wired['inputs'][1:]]),
      ['txt2img_sampling', 'txt2img_scheduler', 'txt2img_steps', 'txt2img_cfg_scale', 'txt2img_distilled_cfg_scale'])
held_values = ['DPM++ 2M', 'Karras', 31, 6.0, 2.5]
check('pressed for a checkpoint with no usual settings: each control handed back its own value, in order',
      attempt(lambda: usual_wired['fn'](json.dumps({'checkpoint': 'none.safetensors', 'nonce': 'u1'}),
                                        *held_values)[:-1]), held_values)

# ============================================= the image a press was sent from (#108)
from model_manager import send as send_module, sent_from              # noqa: E402
PASTE.fn = paste_func
PAGE.fns[1] = PASTE
real_settings = send_module.settings
send_module.settings = lambda db, source, into=False, usual=None: (
    {'text': 'x\nSteps: 1', 'scheduler': None, 'hires': False} if source.get('kind') == 'civitai'
    else real_settings(db, source, into, usual))


def told_from(source):
    return attempt(lambda: json.loads(ask_loader(source, 's')[-1]).get('sent_from', 'no word'))


SENT = {'sent_from': 'civitai_image', 'sent_image_id': 4101}
own = {'sent_from': 'generation_image', 'sent_image_id': second['id']}
check('a Civitai image fills the tab: the answer names it', told_from({'kind': 'civitai', 'image': 4101}), SENT)
check('one of your images: the one asked for, not the first',
      told_from({'kind': 'generation', 'generation': generation_id, 'image': second['id']}), own)


def press_with(text, job='task(sent)'):
    attempt(lambda: pressed(*([job] + press[1:]), text))
    return attempt(lambda: (capture.pressed_source(job), capture.pressed_inputs(job)))


check('Generate pressed with it: kept for the run', attempt(lambda: press_with(json.dumps(SENT))[0]), SENT)
check('    what the press was sent, as without it',
      attempt(lambda: press_with(json.dumps(SENT))[1] == press_with('')[1] and bool(press_with('')[1])), True)
check('    with none: none', attempt(lambda: press_with('')[0]), {})
check('one of your images', attempt(lambda: press_with(json.dumps(own))[0]), own)
for name, odd in {'not JSON': '{', 'a number': '5', 'an image that is no number': json.dumps({**SENT, 'sent_image_id': 'x'}),
                  'another kind': json.dumps({**SENT, 'sent_from': 'task'}), 'no kind': json.dumps({'sent_image_id': 1}),
                  'an image below 1': json.dumps({**SENT, 'sent_image_id': 0}),
                  'a number past what the database holds': json.dumps({**SENT, 'sent_image_id': 2 ** 63}),
                  'a number past any': '{"sent_from": "civitai_image", "sent_image_id": 1e999}', 'a text nested too deep': '[' * 100000}.items():
    check('the page hands back what the server never made (%s): the press kept without it' % name,
          attempt(lambda: (press_with(odd)[0], bool(press_with(odd)[1]))), ({}, True))
real_selected, capture.selected_models = capture.selected_models, lambda: {'checkpoint': 'm.safetensors', 'modules': []}
gr.Info = gr.Warning = lambda *a, **k: None
queue_press = attempt(lambda: capture._handler('txt2img', OWN, [], list(OWN.inputs)))
attempt(lambda: queue_press(types.SimpleNamespace(username=None), *(['', 'queued'] + press[2:]), json.dumps(SENT)))
queued = max(r[0] for r in sqlite3.connect(db.db_path).execute('SELECT id FROM tasks'))
check('Queue pressed: the task keeps it, in its own columns', attempt(lambda: sent_from.kept_on(db.get_task(queued))), SENT)
check('    and nothing of it among its inputs', attempt(lambda: 'sent_from' in json.dumps(db.get_task(queued)['inputs'])), False)
check('the task loaded into the tab: the answer names its image', told_from({'kind': 'task', 'task': queued}), SENT)
from model_manager.scheduler import tasks as queue_tasks             # noqa: E402
check('    Retry copies it with the task', attempt(lambda: sent_from.kept_on(queue_tasks.retried(db.get_task(queued), 'random'))), SENT)
plain = db.add_task({'install': INSTALL_KEY, 'mode': 'txt2img', 'inputs': db.get_task(queued)['inputs']})
check('    one that names none: no word of one', told_from({'kind': 'task', 'task': plain}), 'no word')
send_module.settings, capture.selected_models = real_settings, real_selected

# ============================================================ migration v36
memory = sqlite3.connect(':memory:')
cursor = memory.cursor()
cursor.execute('CREATE TABLE generations (id INTEGER PRIMARY KEY, prompt TEXT)')
cursor.execute("INSERT INTO generations (prompt) VALUES ('kept')")
attempt(lambda: migrations._migrate_to_v36(cursor))
attempt(lambda: migrations._migrate_to_v36(cursor))
cursor.execute('PRAGMA table_info(generations)')
check('v36 adds the inputs column, once, and touches no row',
      ([r[1] for r in cursor.fetchall()], attempt(lambda: cursor.execute('SELECT prompt, inputs FROM generations').fetchall())),
      (['id', 'prompt', 'inputs'], [('kept', None)]))
memory.close()

db.close()
print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
