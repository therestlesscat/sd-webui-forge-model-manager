"""
A checkpoint picked by hand in Forge's top bar (#489): what the server
answers for it (checkpoint_pick.py, GET /model-manager/send/checkpoint-pick),
the hidden button that sets its usual settings (scheduler/load.py), and the
three settings behind the page's boxes and the preset popup.

The VAE / text encoders are decided as a press of several checkpoints decides
them, against the checkpoint the pick replaced: the same family and the same
needs keep the control; the same family with other needs gets Send's pick
with the control's modules handed on; another family gets Send's pick alone.
A kind this WebUI lacks is said, never refused. The usual settings are those
usual_settings.applied keeps; the button sets those values, hands every other
control back what it held, and sets the fifth setting only where the UI
preset selected takes it.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402

webui_stub.install()

import fixtures                                          # noqa: E402
import model_manager.db.database as dbmod                # noqa: E402
from model_manager import checkpoint_pick, forge_host, send, send_plan, usual_settings  # noqa: E402
from model_manager.scheduler import load                 # noqa: E402

WORK = os.path.join(TESTS, 'work', 'checkpoint_pick')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, _facts = fixtures.build(WORK)
dbmod._db_instance = db

# Forge, stood in: its checkpoints by name, what each file is, the modules it
# offers and has selected, and the UI preset selected.
FILES = {'sdxl-a.safetensors': r'F:\m\sdxl-a.safetensors', 'sdxl-b.safetensors': r'F:\m\sdxl-b.safetensors',
         'flux-unet.safetensors': r'F:\m\flux-unet.safetensors', 'flux-aio.safetensors': r'F:\m\flux-aio.safetensors',
         'flux-unet-2.safetensors': r'F:\m\flux-unet-2.safetensors', 'unread.safetensors': r'F:\m\unread.safetensors'}
MODELS = {
    r'F:\m\sdxl-a.safetensors': send_plan.SendModel(preset='xl', source='picked'),
    r'F:\m\sdxl-b.safetensors': send_plan.SendModel(preset='xl', source='picked'),
    r'F:\m\flux-unet.safetensors': send_plan.SendModel(preset='flux', model_class='Flux', source='picked'),
    r'F:\m\flux-unet-2.safetensors': send_plan.SendModel(preset='flux', model_class='Flux', source='picked'),
    r'F:\m\flux-aio.safetensors': send_plan.SendModel(preset='flux', model_class='Flux', bundled_text_encoder=True,
                                                      bundled_vae=True, source='picked'),
    r'F:\m\unread.safetensors': send_plan.SendModel(source='picked'),
}
INSTALLED = {'ae.safetensors': r'F:\m\VAE\ae.safetensors', 't5xxl.safetensors': r'F:\m\TE\t5xxl.safetensors',
             'clip_l.safetensors': r'F:\m\TE\clip_l.safetensors', 'sdxl_vae.safetensors': r'F:\m\VAE\sdxl_vae.safetensors'}
SCREEN = {'modules': [r'F:\m\VAE\sdxl_vae.safetensors']}
PRESET = {'now': 'xl'}
NEO = {'is': True}
read = []

forge_host.checkpoint_listed = lambda name: name in FILES
forge_host.checkpoint_file = lambda name: FILES.get(name)
forge_host.installed_modules = lambda: dict(INSTALLED)
forge_host.selected_models = lambda: {'checkpoint': None, 'modules': list(SCREEN['modules'])}
REAL_SELECTED_PRESET = forge_host.selected_preset
forge_host.selected_preset = lambda: PRESET['now']
forge_host.is_neo = lambda: NEO['is']
# The presets this WebUI's UI Preset control offers.
OFFERED = {'presets': ['sd', 'xl', 'flux']}
forge_host.available_presets = lambda: OFFERED['presets']
# Neo's word for each preset's slider beside CFG, and the original Forge's (flux alone).
forge_host.extra_cfg = lambda preset: (({'flux': 'distilled', 'xl': 'shift'} if NEO['is'] else {'flux': 'distilled'})
                                       .get(preset or ''))


def picked_model(db_, path):
    read.append(path)
    return MODELS.get(path) or send_plan.SendModel(source='picked')


send_plan.picked_model = picked_model

# Send's pick for a file, stood in: what it was handed, and the answer
# family_plan gives - the Flux files' text encoders and VAE, and for the
# all-in-one file nothing, its own kinds said.
handed = []


def family_plan(db_, path, found=None, named=()):
    handed.append((path, list(named)))
    if (found or MODELS[path]).preset in (None, 'sd', 'xl'):
        return {'target': [], 'missing': [], 'not_found': [], 'bundled': []}
    if MODELS[path].bundled_vae:
        return {'target': [], 'missing': [], 'not_found': [], 'bundled': ['clip_l', 't5xxl', 'vae_ae']}
    return {'target': ['ae.safetensors', 'clip_l.safetensors'], 'missing': ['t5xxl'], 'not_found': [],
            'bundled': []}


send.family_plan = family_plan

# usual_settings.usual, stood in by checkpoint: rows as it answers them, so the
# real applied() decides what a pick sets.
def row(key, value, thin=False, missing=False):
    return {'key': key, 'value': value, 'count': 5, 'of': 5, 'thin': thin, 'missing': missing}


USUAL = {
    'flux-unet.safetensors': {'applies': True, 'kind': 'model', 'source': 'yours', 'uses': 37, 'extra': 'distilled',
                              'settings': [row('sampler', 'Euler'), row('schedule_type', 'Simple'), row('steps', 25),
                                           row('cfg', 1.0), row('distilled_cfg', 3.5)]},
    'sdxl-b.safetensors': {'applies': True, 'kind': 'model', 'source': 'civitai', 'uses': 7, 'extra': 'shift',
                           'settings': [row('sampler', 'DPM++ 2M SDE'), row('schedule_type', 'Karras', thin=True),
                                        row('steps', None), row('cfg', 4.5, thin=True), row('shift', None)]},
    'flux-unet-2.safetensors': {'applies': True, 'kind': 'model', 'source': 'yours', 'uses': 9, 'extra': 'distilled',
                                'settings': [row('sampler', 'Restart', missing=True), row('cfg', 1.0)]},
    'flux-aio.safetensors': {'applies': True, 'kind': 'model', 'source': None, 'uses': 4, 'extra': 'distilled',
                             'settings': []},
}
usual_asked = []


def usual(db_, checkpoint, source, own=True):
    usual_asked.append((checkpoint, dict(source), own))
    return USUAL.get(checkpoint, {'applies': True, 'kind': 'model', 'source': None, 'uses': 0, 'settings': []})


usual_settings.usual = usual

pick = checkpoint_pick.pick_answer

# ------------------------------------------------------ 1. the route's answer, a UNet-only Flux
answer = pick(db, 'flux-unet.safetensors', 'sdxl-a.safetensors', modules=True, usual=True)
check('1: listed, its preset, offered by this WebUI, and its slider',
      (answer['listed'], answer['preset'], answer.get('offered'), answer['extra']), (True, 'flux', True, 'distilled'))
OFFERED['presets'] = ['sd', 'xl']
check('1: a preset this WebUI\'s control does not offer: not offered, so never asked to switch to',
      pick(db, 'flux-unet.safetensors').get('offered'), False)
OFFERED['presets'] = None
check('1: the control\'s presets not known: taken as offered', pick(db, 'flux-unet.safetensors').get('offered'), True)
check('1: no preset read: never offered', pick(db, 'unread.safetensors').get('offered'), False)
OFFERED['presets'] = ['sd', 'xl', 'flux']
check('1: another family: Send\'s pick for it, nothing of the screen handed on',
      handed, [(r'F:\m\flux-unet.safetensors', [])])
check('1: its labels, and the kind this WebUI lacks said, not refused',
      answer['modules'], {'keep': False, 'target': ['ae.safetensors', 'clip_l.safetensors'],
                          'missing': ['t5xxl'], 'not_found': [], 'bundled': []})
check('1: its usual settings, their source and count',
      answer['usual'], {'values': {'sampler': 'Euler', 'schedule_type': 'Simple', 'steps': 25, 'cfg': 1.0,
                                   'distilled_cfg': 3.5}, 'source': 'yours', 'uses': 37, 'extra': 'distilled',
                        'unset': [], 'not_listed': [], 'in_place_of': {}})
check('1: asked as the press asks for a list with no image', usual_asked,
      [('flux-unet.safetensors', {'use_checkpoint': 'flux-unet.safetensors'}, False)])

# ------------------------------------------------------ 2. the several press's rule
handed.clear()
answer = pick(db, 'sdxl-b.safetensors', 'sdxl-a.safetensors', modules=True)
check('2: an SDXL after an SDXL: the control kept, Send not asked', (answer['modules'], handed), ({'keep': True}, []))
check('2: no usual settings asked for when that box is not ticked', 'usual' in answer, False)
answer = pick(db, 'sdxl-b.safetensors', 'flux-unet.safetensors', modules=True)
check('2: an SDXL after a UNet-only Flux: Send\'s pick for it, nothing handed on',
      handed, [(r'F:\m\sdxl-b.safetensors', [])])
check('2: and no modules, the Flux ones to go', answer['modules'],
      {'keep': False, 'target': [], 'missing': [], 'not_found': [], 'bundled': []})
handed.clear()
answer = pick(db, 'flux-aio.safetensors', 'flux-unet.safetensors', modules=True)
check('2: an all-in-one after a UNet-only Flux, the same family with other needs: the screen\'s modules handed on',
      handed, [(r'F:\m\flux-aio.safetensors', ['sdxl_vae.safetensors'])])
check('2: and none to select, the file\'s own kinds said', answer['modules'],
      {'keep': False, 'target': [], 'missing': [], 'not_found': [], 'bundled': ['clip_l', 't5xxl', 'vae_ae']})
handed.clear()
answer = pick(db, 'flux-unet-2.safetensors', 'flux-unet.safetensors', modules=True)
check('2: a UNet-only Flux after another: the control kept', (answer['modules'], handed), ({'keep': True}, []))
answer = pick(db, 'unread.safetensors', 'sdxl-a.safetensors', modules=True)
check('2: a file whose family is not known: the control kept, and said', answer['modules'],
      {'keep': True, 'unknown': True})
answer = pick(db, 'flux-unet.safetensors', '', modules=True)
check('2: no checkpoint before it: Send\'s pick', answer['modules']['keep'], False)

# ------------------------------------------------------ 3. what the usual settings answer
answer = pick(db, 'sdxl-b.safetensors', 'sdxl-a.safetensors', usual=True)
check('3: some settings only: the sampler alone, the thin and unrecorded ones named',
      answer['usual'], {'values': {'sampler': 'DPM++ 2M SDE'}, 'source': 'civitai', 'uses': 7, 'extra': 'shift',
                        'unset': ['schedule_type', 'steps', 'cfg', 'shift'], 'not_listed': [], 'in_place_of': {}})
answer = pick(db, 'flux-unet-2.safetensors', 'sdxl-a.safetensors', usual=True)
check('3: a sampler this WebUI does not list, recorded by every use: said apart, with its value, not as too few',
      (answer['usual']['values'], answer['usual']['unset'], answer['usual']['not_listed']),
      ({'cfg': 1.0}, [], [{'key': 'sampler', 'value': 'Restart'}]))
answer = pick(db, 'flux-aio.safetensors', 'sdxl-a.safetensors', usual=True)
check('3: 4 uses: no usual settings, no source', (answer['usual']['values'], answer['usual']['source']), ({}, None))

# ------------------------------------------------------ 4. a name Forge does not list
read.clear()
usual_asked.clear()
check('4: not listed: nothing to do', pick(db, 'gone.safetensors', 'sdxl-a.safetensors', True, True),
      {'listed': False})
check('4: and nothing read or asked', (read, usual_asked), ([], []))

# ------------------------------------------------------ 5. the hidden button
KEYS = ['sampler', 'schedule_type', 'steps', 'cfg', 'fifth']
GIVEN = ['DPM++ 2M', 'Karras', 30, 5.0, -9.0]


def press(checkpoint, nonce=7):
    values, said = load.usual_values(KEYS, json.dumps({'checkpoint': checkpoint, 'nonce': nonce}), list(GIVEN))
    return dict(zip(KEYS, values)), said


PRESET['now'] = 'flux'
values, said = press('flux-unet.safetensors')
check('5: under flux every usual setting is set, the fifth too',
      values, {'sampler': 'Euler', 'schedule_type': 'Simple', 'steps': 25, 'cfg': 1.0, 'fifth': 3.5})
check('5: the answer names what was set, with the page\'s nonce',
      said, {'nonce': 7, 'set': ['sampler', 'schedule_type', 'steps', 'cfg', 'distilled_cfg'], 'not_taken': None})
PRESET['now'] = 'xl'
values, said = press('flux-unet.safetensors')
check('5: kept on Neo\'s xl, whose slider is Shift: the Distilled CFG Scale not written into it',
      (values['fifth'], said['not_taken']), (-9.0, 'distilled_cfg'))
NEO['is'] = False
PRESET['now'] = 'all'
values, said = press('flux-unet.safetensors')
check('5: under the original Forge\'s all, which shows the slider, it is set', values['fifth'], 3.5)
NEO['is'] = True
values, said = press('sdxl-b.safetensors')
check('5: some settings only: the sampler set, every other control handed back what it held',
      values, {'sampler': 'DPM++ 2M SDE', 'schedule_type': 'Karras', 'steps': 30, 'cfg': 5.0, 'fifth': -9.0})
values, said = press('flux-aio.safetensors')
check('5: no usual settings: every control handed back', (values, said['set']), (dict(zip(KEYS, GIVEN)), []))
# A usual sampler this WebUI lacks, with a stand-in chosen (#507): the button sets it itself.
import forge_names                                       # noqa: E402
restore_lists, real_setting = forge_names.install(forge_host, forge_names.neo()), forge_host.setting
forge_host.setting = lambda key: json.dumps({'samplers': {'DDPM': 'Euler a'}, 'schedule_types': {'beta57': 'Beta'}}) \
    if key == 'model_manager_send_stand_ins' else real_setting(key)
USUAL['mapped.safetensors'] = {'applies': True, 'kind': 'model', 'source': 'yours', 'uses': 6, 'extra': None,
                               'settings': [row('sampler', 'DDPM'), row('schedule_type', 'beta57'), row('steps', 22)],
                               'stand_ins': {'as': {'sampler': 'Euler a', 'schedule_type': 'Beta'}, 'whole': 'DDPM'}}
values, said = press('mapped.safetensors')
check('29. the button sets the stand-ins, not the names the images give', [values[k] for k in KEYS[:3]], ['Euler a', 'Beta', 22])
FILES['mapped.safetensors'] = FILES['sdxl-b.safetensors']
answer = pick(db, 'mapped.safetensors', 'sdxl-a.safetensors', usual=True)['usual']
check('29. and the route\'s answer has both, for the message', [answer['values'], answer.get('in_place_of'), answer['not_listed']],
      [{'sampler': 'Euler a', 'schedule_type': 'Beta', 'steps': 22}, {'sampler': 'DDPM', 'schedule_type': 'beta57'}, []])
# Too few uses record its schedule type: the one chosen beside the sampler, which replaces none.
USUAL['mapped.safetensors'].update(settings=[row('sampler', 'DDPM'), row('schedule_type', 'Karras', thin=True), row('steps', 22)],
                                   stand_ins={'as': {'sampler': 'Euler a', 'schedule_type': 'Beta'}, 'whole': 'DDPM Karras'})
values, said = press('mapped.safetensors')
answer = pick(db, 'mapped.safetensors', 'sdxl-a.safetensors', usual=True)['usual']
check('35. the schedule type chosen beside the usual sampler, where too few uses record one: set, and not said to stay',
      [[values[k] for k in KEYS[:3]], list(answer['values']), answer.get('in_place_of'), answer['unset']],
      [['Euler a', 'Beta', 22], ['sampler', 'schedule_type', 'steps'], {'sampler': 'DDPM', 'schedule_type': None}, []])
restore_lists()
forge_host.setting = real_setting
real_usual = usual_settings.usual
usual_settings.usual = lambda *a, **k: (_ for _ in ()).throw(RuntimeError('no library'))
values, said = press('flux-unet.safetensors')
check('5: a failure sets nothing, and says why', (values, said['set'], said.get('error')),
      (dict(zip(KEYS, GIVEN)), [], 'no library'))
usual_settings.usual = real_usual
forge_host.selected_preset = lambda: (_ for _ in ()).throw(RuntimeError('no preset'))
values, said = press('flux-unet.safetensors')
check('5: a failure after four settings were worked out sets none of them', (values, said['set'], said.get('error')),
      (dict(zip(KEYS, GIVEN)), [], 'no preset'))
forge_host.selected_preset = lambda: PRESET['now']


class Control:
    def __init__(self, elem_id=None):
        self.elem_id = elem_id


inputs = [Control('txt2img_prompt'), Control(), Control(), Control('txt2img_sampling'), Control('txt2img_scheduler'),
          Control('txt2img_steps')]
names = ['prompt', 'cfg_scale', 'distilled_cfg_scale', None, None, None]
found = load.usual_controls('txt2img', inputs, names)
check('5: the controls, by the usual settings\' keys: the Sampler script\'s by id, CFG and the slider by name',
      {key: inputs.index(control) for key, control in found.items()},
      {'sampler': 3, 'schedule_type': 4, 'steps': 5, 'cfg': 1, 'fifth': 2})
check('5: a tab without the slider has no fifth',
      sorted(load.usual_controls('txt2img', inputs[:2] + inputs[3:], names[:2] + names[3:])),
      ['cfg', 'sampler', 'schedule_type', 'steps'])

# ------------------------------------------------------ 5b. the route, and the selected preset
from fastapi import FastAPI                               # noqa: E402
from fastapi.testclient import TestClient                 # noqa: E402
from model_manager.api import setup_api                   # noqa: E402
client = TestClient((lambda app: (setup_api(app), app)[1])(FastAPI()), raise_server_exceptions=False)
routed = client.get('/model-manager/send/checkpoint-pick',
                    params={'checkpoint': 'flux-unet.safetensors', 'replaced': 'sdxl-a.safetensors', 'modules': 1})
body = routed.json()
check('5b: the route answers, with the modules asked for and no usual settings',
      (routed.status_code, body.get('success'), body.get('preset'), 'modules' in body, 'usual' in body),
      (200, True, 'flux', True, False))
body = client.get('/model-manager/send/checkpoint-pick',
                  params={'checkpoint': 'flux-unet.safetensors', 'usual': 1}).json()
check('5b: and the usual settings alone when only they are asked for', ('modules' in body, 'usual' in body),
      (False, True))
real_answer = checkpoint_pick.pick_answer
checkpoint_pick.pick_answer = lambda *a, **k: 1 / 0
routed = client.get('/model-manager/send/checkpoint-pick', params={'checkpoint': 'flux-unet.safetensors'})
check('5b: a failure answers 500, saying so', (routed.status_code, routed.json().get('success')), (500, False))
checkpoint_pick.pick_answer = real_answer
from modules import shared                                # noqa: E402
shared.opts.forge_preset = 'krea'
check('5b: the selected preset read from Forge\'s forge_preset', REAL_SELECTED_PRESET(), 'krea')
shared.opts.sd_model_checkpoint = 'sdxl-a.safetensors [1234abcd]'
check('5b: the checkpoint the box is set to, read from Forge\'s sd_model_checkpoint',
      forge_host.selected_checkpoint(), 'sdxl-a.safetensors [1234abcd]')
shared.opts.model_manager_pick_usual_settings = True
options = client.get('/model-manager/ui-options').json()
check('5b: ui-options says the three settings and the checkpoint held, for the boxes at load',
      options.get('checkpoint_pick'), {'modules': False, 'usual_settings': True, 'switch_preset': False,
                                       'checkpoint': 'sdxl-a.safetensors [1234abcd]'})
shared.opts.model_manager_pick_usual_settings = False

# ------------------------------------------------------ 6. the three settings
from model_manager import settings_registry as registry   # noqa: E402
NEW = ('model_manager_pick_modules', 'model_manager_pick_usual_settings', 'model_manager_pick_switch_preset')
by_key = {s.key: s for s in registry.SETTINGS}
check('6: each registered, in Send\'s group, acting through Send',
      [(key in by_key, by_key[key].group, by_key[key].tags) for key in NEW if key in by_key],
      [(True, 'send', (registry.SEND,))] * 3)
check('6: each off unless turned on', [forge_host.DEFAULTS.get(key) for key in NEW], [False, False, False])
check('6: each named by the rules', [registry.naming_problems(by_key[key]) for key in NEW if key in by_key],
      [[], [], []])

if fails:
    print('\n'.join('FAIL ' + f for f in fails))
    sys.exit(1)
print('All checks passed')
