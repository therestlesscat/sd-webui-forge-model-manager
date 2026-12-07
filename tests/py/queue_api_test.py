"""
The queue's endpoints: model_manager/api/scheduler.py and scheduler/tasks.py
(#151-#164), through FastAPI's test client, on the fixture library.

The queue's controls reach the runner; the Active and History lists come in
order, a page at a time, each row saying what its task asks for and how
many images its run made - never the images, which the Generations tab
shows; a task's details show everything it holds, readably; its send plan
sets Forge up as a generation's Send does; Retry queues a copy with the
first run's seed or a random one; Run next reaches the runner, and Active
lists its tasks first (#169); Cancel takes a pending task into History
(#177); hidden tasks are counted, listed when asked, and unhidden (#178); Delete removes a task, with its data or without, and its own files -
but those a copy still names; Clear history hides. Only this install's tasks
are listed or acted on.
"""
import dataclasses
import json
import os
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402

WORK = os.path.join(TESTS, 'work', 'queue_api')
INPUTS = os.path.join(WORK, 'queue-inputs')
OUTPUTS = os.path.join(WORK, 'outputs')
opts = webui_stub.install(model_manager_queue_inputs_dir=INPUTS)

try:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from PIL import Image
except ImportError:
    print('fastapi or PIL is not installed; run this with the WebUI\'s python')
    sys.exit(0)

import fixtures                                          # noqa: E402
import model_manager.db.database as dbmod                # noqa: E402
from model_manager import forge_host                     # noqa: E402
from model_manager.api import scheduler as api           # noqa: E402
from model_manager.db.tasks_ops import HISTORY          # noqa: E402
from model_manager.install import INSTALL_KEY            # noqa: E402
from model_manager.nsfw import PG, PG13, X               # noqa: E402
from model_manager.scheduler import load, runner         # noqa: E402
from model_manager.scheduler.values import Keeper        # noqa: E402

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, facts = fixtures.build(WORK)
dbmod._db_instance = db
os.makedirs(OUTPUTS, exist_ok=True)
app = FastAPI()
api.register(app)
# The one route for every Send's plan (#302), beside the Queue's own.
from model_manager.api import webui as webui_api  # noqa: E402
webui_api.register(app)
client = TestClient(app)


@dataclasses.dataclass
class Unit:
    enabled: bool = True
    weight: float = 0.5


def picture(path):
    Image.new('RGB', (8, 8), (200, 10, 10)).save(path)
    return path


def inputs(prompt, seed=-1, steps=30, hires=None, image=None):
    fixed = {'prompt': prompt, 'negative_prompt': 'blurry', 'n_iter': 2, 'batch_size': 1, 'width': 832,
             'height': 1216, 'enable_hr': False, 'hr_scale': 2, 'hr_resize_x': 0, 'hr_resize_y': 0,
             'cfg_scale': 7, 'distilled_cfg_scale': 3.5, 'denoising_strength': 0.7}
    fixed.update(hires or {})
    if image:
        fixed['init_img'] = Keeper(os.path.join(INPUTS, 'task-' + image)).keep(
            Image.new('RGB', (8, 8)), image)
    return {'fixed': fixed, 'script': 'X/Y/Z plot', 'scripts': {
        'Seed': [{'id': 'txt2img_seed', 'label': 'Seed', 'value': seed},
                 {'id': 'txt2img_subseed', 'label': 'Variation seed', 'value': -1}],
        'Sampler': [{'id': 'txt2img_steps', 'label': 'Sampling Steps', 'value': steps},
                    {'id': 'txt2img_sampling', 'label': 'Sampling Method', 'value': 'Euler a'},
                    {'id': 'txt2img_scheduler', 'label': 'Schedule Type', 'value': 'Karras'}],
        'X/Y/Z plot': [{'id': 'script_txt2img_xyz_plot_x_type', 'label': 'X type', 'value': {'__label__': 'Seed'}}],
        'ControlNet': [{'id': None, 'label': None,
                        'value': {'__dataclass__': 'cn:Unit', 'fields': {'enabled': True, 'weight': 0.5}}},
                       {'id': None, 'label': None, 'value': {'__missing__': 'Thing'}}]}}


def queue(prompt, install=INSTALL_KEY, **kw):
    return db.add_task({'install': install, 'forge': 'neo', 'mode': 'txt2img', 'inputs': inputs(prompt, **kw),
                        'checkpoints': [{'checkpoint': 'sdxl\\model.safetensors',
                                         'modules': ['F:\\vae\\sdxl_vae.safetensors']}],
                        'username': 'sachi'})


def run(task_id, status='completed', seed=None, generations=()):
    """End a task as the queue would, with generations of images at these levels."""
    db.start_task(task_id)
    made = []
    for n, levels in enumerate(generations):
        images = [{'position': i, 'path': picture(os.path.join(OUTPUTS, f'{task_id}-{n}-{i}.png')),
                   'prompt': 'a long enough prompt for the switch', 'prompt_nsfw_level': level}
                  for i, level in enumerate(levels)]
        generation_id = db.record_generation({'created_at': '2026-10-05T12:00:00', 'mode': 'txt2img',
                                              'image_count': len(images)}, images, [[] for _ in images])
        db.link_task_generation(task_id, generation_id)
        made.append(generation_id)
    db.finish_task(task_id, status, 'boom' if status == 'failed' else None, seed)
    return made


def post(path, **data):
    return client.post(path, data=data).json()


def listed(which, **params):
    return client.get('/model-manager/queue/tasks', params={'which': which, **params}).json()


# ------------------------------------------------------------- the queue
calls = []
runner.start = lambda force=False: calls.append(('start', force)) or {'started': force, 'missing': [] if force else [{'task': 1}]}
for action in ('stop', 'pause', 'resume'):
    setattr(runner, action, (lambda a: lambda: calls.append((a,)) or a != 'resume')(action))
# Resume asks first for a paused task whose script is gone (#168).
runner.resume_queue = lambda force=False: calls.append(('resume',) if not force else ('resume', True)) or {
    'acted': False, 'missing': []}
check('Start asks the runner, not forced', client.post('/model-manager/queue/start').json(),
      {'success': True, 'started': False, 'missing': [{'task': 1}]})
check('Run anyway forces it', client.post('/model-manager/queue/start', params={'force': 'true'}).json()['started'], True)
check('Stop, Pause and Resume reach the runner',
      [post(f'/model-manager/queue/{a}')['acted'] for a in ('stop', 'pause', 'resume')], [True, True, False])
check('in that order', calls, [('start', False), ('start', True), ('stop',), ('pause',), ('resume',)])
client.post('/model-manager/queue/resume', params={'force': 'true'})
check('168. Run anyway on Resume forces it', calls[-1], ('resume', True))
real_run_next = runner.run_next
runner.run_next = lambda ids, force=False: calls.append(('run_next', ids, force)) or {
    'first': ids, 'after': None, 'skipped': [], 'missing': []}
calls.clear()
check('Run next reaches the runner',
      [post('/model-manager/queue/run-next', ids='3,1,x,3')['first'],
       post('/model-manager/queue/run-next', ids='2', force='true')['first']], [[3, 1], [2]])
check('with each task once, and whether forced', calls, [('run_next', [3, 1], False), ('run_next', [2], True)])
runner.run_next = real_run_next

# ------------------------------------------------------------- the lists
pending = queue('a red apple', image='apple')
done = queue('a lighthouse at dusk', image='lighthouse', seed=7)
broken = queue('a broken clock', image='clock')
theirs = queue('another install\'s task', install='another-install')
made = run(done, 'completed', seed=1234, generations=[[PG, X], [PG, PG13, None, PG]])
run(broken, 'failed', generations=[[PG]])

status = client.get('/model-manager/queue/status').json()
check("the status counts this install's tasks", (status['success'], status['counts']['pending'],
                                                 status['counts']['completed'], status['counts']['failed']),
      (True, 1, 1, 1))
active = listed('active')
check("Active holds this install's pending tasks", [t['id'] for t in active['tasks']], [pending])
history = listed('history')
check('History holds the ended ones, newest first', [t['id'] for t in history['tasks']], [broken, done])
check('a list says its size', (history['total'], history['page'], history['pages']), (2, 1, 1))
check('an unknown list is refused', client.get('/model-manager/queue/tasks', params={'which': 'all'}).status_code, 404)

row = history['tasks'][1]
check("a row says what its task asks for",
      {k: row[k] for k in ('prompt', 'mode', 'status', 'sampler', 'scheduler', 'steps', 'width', 'height',
                           'hires', 'batch_size', 'n_iter', 'script', 'checkpoint', 'modules', 'first_seed')},
      {'prompt': 'a lighthouse at dusk', 'mode': 'txt2img', 'status': 'completed', 'sampler': 'Euler a',
       'scheduler': 'Karras', 'steps': 30, 'width': 832, 'height': 1216, 'hires': None, 'batch_size': 1,
       'n_iter': 2, 'script': 'X/Y/Z plot', 'checkpoint': 'sdxl\\model.safetensors',
       'modules': ['F:\\vae\\sdxl_vae.safetensors'], 'first_seed': 1234})
check('a failed one, its error', history['tasks'][0]['error'], 'boom')
# #432: its CFG scale - not its Distilled CFG Scale, kept with every task
# and used only where the loaded model takes one; txt2img's denoising is
# Hires fix's, and it has no img2img tab.
check("a row says its CFG scale; a txt2img one no img2img tab nor denoising, and no Distilled CFG Scale",
      {k: row.get(k, 'not sent') for k in ('cfg', 'distilled_cfg', 'img2img_tab', 'denoising')},
      {'cfg': 7, 'distilled_cfg': 'not sent', 'img2img_tab': None, 'denoising': None})
check("a row says how many images its run made, and sends none", (row.get('image_count'), 'images' in row),
      (6, False))

hires = queue('hires', hires={'enable_hr': True, 'hr_scale': 1.5})
resized = queue('resized', hires={'enable_hr': True, 'hr_resize_x': 2048})
rows = {t['id']: t for t in listed('active')['tasks']}
check("hires fix as it was set: a scale, or a resize", (rows[hires]['hires'], rows[resized]['hires']),
      ({'scale': 1.5}, {'resize': [2048, 0]}))
runner._first[:] = [resized, hires]
check("Active lists Run next's tasks first, in the order asked", [t['id'] for t in listed('active')['tasks']],
      [resized, hires, pending])
runner._first.clear()
real_unmoved = runner.unmoved
runner.unmoved = lambda: {resized}
check('a row says whether Run next would move it', {t['id']: t['ahead'] for t in listed('active')['tasks']},
      {resized: True, hires: False, pending: False})
check("so do a task's details", client.get(f'/model-manager/queue/tasks/{resized}').json()['task']['ahead'], True)
runner.unmoved = real_unmoved

many = [queue(f'page filler {n}') for n in range(api.PAGE_SIZE)]
second = listed('active', page=2)
# Three were pending before them: page 2 holds the last three.
check('a list comes a page at a time', ([t['id'] for t in second['tasks']], second['pages'], second['total']),
      (many[-3:], 2, api.PAGE_SIZE + 3))
post('/model-manager/queue/delete', ids=','.join(map(str, many + [hires, resized])))

# ------------------------------------------------------------- details
details = client.get(f'/model-manager/queue/tasks/{done}').json()
check('details have the row, with no images', (details['task'].get('image_count'), 'images' in details['task']),
      (6, False))
fixed = {f['name']: f['value'] for f in details['inputs']['fixed']}
check("and Generate's inputs, by name", (fixed['prompt'], fixed['negative_prompt'], fixed['width']),
      ('a lighthouse at dusk', 'blurry', 832))
check('a kept image by its name', fixed['init_img'], {'__kind__': 'image', 'name': 'lighthouse.png'})
scripts = {s['title']: s['controls'] for s in details['inputs']['scripts']}
check('each script under its title, a label as itself', scripts['X/Y/Z plot'],
      [{'id': 'script_txt2img_xyz_plot_x_type', 'label': 'X type', 'value': 'Seed'}])
check('an object by its class and fields, a value not kept as such',
      [c['value'] for c in scripts['ControlNet']],
      [{'__kind__': 'object', 'name': 'Unit', 'fields': {'enabled': True, 'weight': 0.5}},
       {'__kind__': 'missing', 'name': 'Thing'}])
check("another install's task is not shown", client.get(f'/model-manager/queue/tasks/{theirs}').status_code, 404)
check('nor one that is not there', client.get('/model-manager/queue/tasks/999999').status_code, 404)

# ------------------------------------------------------------- send plan
LISTED = {'sdxl\\model.safetensors': os.path.join(WORK, 'models', 'model.safetensors')}
forge_host.checkpoint_file = lambda name: LISTED.get(name)
forge_host.checkpoint_name = lambda path: 'sdxl\\model.safetensors' if path in LISTED.values() else None
forge_host.installed_modules = lambda: {'sdxl_vae.safetensors': 'F:\\vae\\sdxl_vae.safetensors'}
task_plan_of = lambda tid: client.get('/model-manager/send/plan', params={'kind': 'task', 'task': tid})
plan = task_plan_of(done).json()
check("a task's send plan: its mode, checkpoint and modules, as Send sets them",
      {k: plan.get(k) for k in ('mode', 'checkpoint', 'checkpoint_missing', 'target', 'modules_missing')},
      {'mode': 'txt2img', 'checkpoint': 'sdxl\\model.safetensors', 'checkpoint_missing': None,
       'target': ['sdxl_vae.safetensors'], 'modules_missing': []})
check('on Send\'s one route, with its kind (#302)', plan['kind'], 'task')
check('and its checkpoint by name, the one of a task of one (#400)', plan.get('checkpoints'), ['sdxl\\model.safetensors'])
LISTED.clear()
forge_host.installed_modules = lambda: {}
plan = task_plan_of(done).json()
check('a checkpoint or a module this WebUI does not list is named',
      (plan['checkpoint'], plan['checkpoint_missing'], plan['target'], plan['modules_missing']),
      (None, 'sdxl\\model.safetensors', [], ['sdxl_vae.safetensors']))
check("another install's task has none", task_plan_of(theirs).status_code, 404)

# ------------------------------------------------------------- Retry
textbox = queue('a textbox seed', seed='-1')
run(textbox, 'stopped', seed=55)
seedless = queue('failed before its first image', seed=77)
run(seedless, 'failed')
answer = post('/model-manager/queue/retry', ids=f'{done},{textbox},{seedless},{pending},{theirs}')
copies = answer['queued']
check('Retry copies each ended task', len(copies), 3)
check('but none still to run, nor another install\'s', answer['skipped'],
      [{'id': pending, 'why': 'still pending'}, {'id': theirs, 'why': 'not found'}])
seeds = [db.get_task(c)['inputs']['scripts']['Seed'][0]['value'] for c in copies]
check("with the first run's seed; a textbox's as text; none, the queued one", seeds, [1234, '55', 77])
copy = db.get_task(copies[0])
check('the copy is pending, at the end of the queue, naming its original',
      (copy['status'], copy['retry_of'], listed('active')['tasks'][-1]['id']), ('pending', done, copies[-1]))
check('the original names its copy', [t['retried_as'] for t in listed('history')['tasks'] if t['id'] == done],
      [copies[0]])
check('the copy is the task as it was queued',
      (copy['inputs']['fixed'], [(r['checkpoint'], r['modules']) for r in copy['checkpoints']], copy['username']),
      (db.get_task(done)['inputs']['fixed'], [('sdxl\\model.safetensors', ['F:\\vae\\sdxl_vae.safetensors'])],
       'sachi'))
random_copy = post('/model-manager/queue/retry', ids=str(done), seed='random')['queued'][0]
check('or with a random seed', db.get_task(random_copy)['inputs']['scripts']['Seed'][0]['value'], -1)
check('an unknown seed choice is refused',
      client.post('/model-manager/queue/retry', data={'ids': str(done), 'seed': 'lucky'}).status_code, 400)

# ------------------------------------------------------------- Cancel
waiting, also_waiting, racing = queue('cancel me'), queue('cancel me too'), queue('started meanwhile')
db.start_task(racing)
answer = post('/model-manager/queue/cancel', ids=f'{waiting},{also_waiting},{done},{racing},{theirs}')
check('Cancel takes each pending task out of the queue', answer['cancelled'], [waiting, also_waiting])
check("but not one that ended, one the queue started meanwhile, nor another install's", answer['skipped'],
      [{'id': done, 'why': 'already completed'}, {'id': racing, 'why': 'already running'},
       {'id': theirs, 'why': 'not found'}])
gone = db.get_task(waiting)
check('it ends as cancelled, never having started',
      (gone['status'], bool(gone['finished_at']), gone['started_at']), ('cancelled', True, None))
check('it leaves Active for History',
      ([t['id'] for t in listed('active')['tasks'] if t['id'] in (waiting, also_waiting)],
       [t['id'] for t in listed('history')['tasks'][:2]]), ([], [also_waiting, waiting]))
check('the status line counts it', client.get('/model-manager/queue/status').json()['counts']['cancelled'], 2)
again = post('/model-manager/queue/retry', ids=str(waiting))
check('Retry queues it again, with the seed it was queued with',
      (again['skipped'], db.get_task(again['queued'][0])['inputs']['scripts']['Seed'][0]['value']), ([], -1))
check("History's statuses are the ones Retry copies", api.tasks.ENDED, HISTORY)
db.finish_task(racing, 'stopped')
post('/model-manager/queue/delete', ids=','.join(map(str, [waiting, also_waiting, racing] + again['queued'])))

# ------------------------------------------------------------- Delete
clock_file =db.get_task(broken)['inputs']['fixed']['init_img']['__image__']
clock_generation = db.get_task(broken)['generations'][0]
answer = post('/model-manager/queue/delete', ids=str(broken))
check('Delete removes the task', (answer['deleted'], db.get_task(broken)), ([broken], None))
check('without its data, its generations stay', db.get_generation(clock_generation) is not None, True)
check('its own files go, and their folder',
      (answer['deleted_inputs'], os.path.exists(clock_file), os.path.exists(os.path.dirname(clock_file))),
      (1, False, False))

lighthouse_file = db.get_task(done)['inputs']['fixed']['init_img']['__image__']
image_paths = [db.get_generation_image_path(i['id']) for i in db.task_images([done])[done]]
answer = post('/model-manager/queue/delete', ids=str(done), with_data='true')
check('with its data, its generations go', [db.get_generation(g) for g in made], [None, None])
check('their image files too', (answer['deleted_files'], [os.path.exists(p) for p in image_paths]),
      (6, [False] * 6))
check("but not files a copy still names", (answer['deleted_inputs'], os.path.exists(lighthouse_file)), (0, True))
post('/model-manager/queue/delete', ids=f'{copies[0]},{random_copy}')
check('they go with the last task that names them', os.path.exists(lighthouse_file), False)

db.start_task(pending)
answer = post('/model-manager/queue/delete', ids=f'{pending},{theirs}')
check("a running task is not deleted, nor another install's",
      (answer['skipped'], db.get_task(pending)['status'], db.get_task(theirs) is not None),
      ([{'id': pending, 'why': 'running'}, {'id': theirs, 'why': 'not found'}], 'running', True))

# ------------------------------------------------------- Clear history
ended = listed('history')['total']
answer = post('/model-manager/queue/history/clear')
check('Clear history hides every ended task', (answer['hidden'], listed('history')['total']), (ended, 0))
check('and nothing else', [t['id'] for t in listed('active')['tasks']], [pending] + copies[1:])
check('nothing is deleted', db.get_task(textbox)['status'], 'stopped')

# ------------------------------------------------------- the hidden tasks
check('the status says how many are hidden', client.get('/model-manager/queue/status').json()['counts']['hidden'],
      ended)
shown = listed('history', hidden='true')
check('History shows them when asked, each marked hidden',
      (shown['total'], {t['hidden'] for t in shown['tasks']}), (ended, {1}))
answer = post('/model-manager/queue/unhide', ids=f'{textbox},{pending},{theirs}')
check('Unhide shows a hidden task in History again', (answer['unhidden'], [t['id'] for t in listed('history')['tasks']]),
      ([textbox], [textbox]))
check("not one that is not hidden, nor another install's", answer['skipped'],
      [{'id': pending, 'why': 'not hidden'}, {'id': theirs, 'why': 'not found'}])
check('and the count follows', client.get('/model-manager/queue/status').json()['counts']['hidden'], ended - 1)

# A task of three checkpoints (#400): its copy holds all three, in order, with
# what each takes, and none of how the original's runs ended.
three = db.add_task({'install': INSTALL_KEY, 'forge': 'neo', 'mode': 'txt2img', 'inputs': inputs('three'),
                     'checkpoints': [{'checkpoint': 'a.safetensors', 'modules': [], 'settings': {'another_family': True}},
                                     {'checkpoint': 'b.safetensors', 'modules': ['F:\\vae\\b_vae.safetensors'],
                                      'settings': {'usual': {'steps': 40}, 'another_family': True}},
                                     {'checkpoint': 'c.safetensors', 'modules': None,
                                      'settings': {'usual': {'sampler': 'DPM++ 2M', 'schedule_type': 'Beta',
                                                             'steps': 25, 'cfg': 1, 'distilled_cfg': 3}}}]})
run(three)
with db._cursor() as cursor:
    cursor.execute("UPDATE task_checkpoints SET status = 'completed' WHERE task_id = ?", (three,))
    cursor.execute("UPDATE task_checkpoints SET status = 'failed', error = 'gone' WHERE task_id = ? AND place = 1",
                   (three,))
copy_of_three = db.get_task(post('/model-manager/queue/retry', ids=str(three), seed='first')['queued'][0])
check('Retry of a task of three checkpoints copies all three, in order, statuses cleared',
      [(r['place'], r['checkpoint'], r['modules'], r['settings'], r['status'], r['error'])
       for r in copy_of_three['checkpoints']],
      [(0, 'a.safetensors', [], {'another_family': True}, None, None),
       (1, 'b.safetensors', ['F:\\vae\\b_vae.safetensors'], {'usual': {'steps': 40}, 'another_family': True},
        None, None),
       (2, 'c.safetensors', None, {'usual': {'sampler': 'DPM++ 2M', 'schedule_type': 'Beta', 'steps': 25,
                                             'cfg': 1, 'distilled_cfg': 3}}, None, None)])
# What each run ran with (#403): the press with the run's usual settings
# applied, each one they leave out the press's - b's usual steps alone take
# the press's sampler, schedule type and CFG; a's, none, the press's whole:
# another family changes Hires fix and the refiner, none of these. c's usual
# Distilled CFG Scale is not said: whether a run used one is its model's.
PRESS = {'sampler': 'Euler a', 'schedule_type': 'Karras', 'steps': 30, 'cfg': 7}
check("a task's row lists each checkpoint, what its run ran with and how it ended, for the Queue tab",
      next(t for t in listed('history')['tasks'] if t['id'] == three).get('checkpoints'),
      [{'checkpoint': 'a.safetensors', 'modules': [], 'status': 'completed', 'error': None, 'done': None,
        'ran_with': PRESS},
       {'checkpoint': 'b.safetensors', 'modules': ['F:\\vae\\b_vae.safetensors'], 'status': 'failed', 'error': 'gone',
        'done': None, 'ran_with': {**PRESS, 'steps': 40}},
       {'checkpoint': 'c.safetensors', 'modules': None, 'status': 'completed', 'error': None, 'done': None,
        'ran_with': {'sampler': 'DPM++ 2M', 'schedule_type': 'Beta', 'steps': 25, 'cfg': 1}}])

# What the rows copy of a press (#435): for a run with usual settings, the CFG
# and the Sampler script's three entries, once - not the whole press.
real_copy, copied = load.copy, []
load.copy = types.SimpleNamespace(deepcopy=lambda value: (copied.append(value), real_copy.deepcopy(value))[1])
try:
    listed('history')
finally:
    load.copy = real_copy
FOUR = {'fixed': {'cfg_scale': 7}, 'scripts': {'Sampler': inputs('three')['scripts']['Sampler']}}
check("a run's row copies the four settings it says, not the whole press", copied, [FOUR, FOUR])

# And what it says is with_usual's own answer on the whole press, read back.
KEYS = {'sampler': 'sampling', 'schedule_type': 'scheduler', 'steps': 'steps'}


def read_back(tab, press, usual):
    applied = load.with_usual(tab, press, usual)
    found = {}
    for controls in (applied.get('scripts') or {}).values():
        for entry in controls:
            for key, control in KEYS.items():
                if entry.get('id') == f'{tab}_{control}':
                    found.setdefault(key, entry.get('value'))
    return {**found, 'cfg': (applied.get('fixed') or {}).get('cfg_scale')}


def said(tab, press, settings):
    try:
        return load.ran_with(tab, press, settings)
    except Exception as e:
        return repr(e)


whole = inputs('whole', image='whole')
no_cfg, no_scripts, twice = inputs('a'), inputs('b'), inputs('c')
del no_cfg['fixed']['cfg_scale']
del no_scripts['scripts']
# First, so its entries are the ones read: the first found wins.
twice['scripts'] = {'Another': [{'id': 'txt2img_steps', 'value': 99}, {'id': 'txt2img_sampling'}],
                    **twice['scripts']}
other_tab = inputs('d')
other_tab['scripts']['Sampler'] = [{**e, 'id': e['id'].replace('txt2img', 'img2img')}
                                   for e in other_tab['scripts']['Sampler']]
ALL = {'sampler': 'DPM++ 2M', 'schedule_type': 'Beta', 'steps': 25, 'cfg': 1, 'distilled_cfg': 3, 'shift': 9}
USUALS = [{}, ALL, *({key: value} for key, value in ALL.items()), *({**ALL, key: None} for key in ALL)]
TRIED = [(tab, name, usual) for tab, name in
         [('txt2img', 'whole'), ('txt2img', 'no_cfg'), ('txt2img', 'no_scripts'), ('txt2img', 'twice'),
          ('img2img', 'other_tab'), ('img2img', 'whole')] for usual in USUALS]
presses = {'whole': whole, 'no_cfg': no_cfg, 'no_scripts': no_scripts, 'twice': twice, 'other_tab': other_tab}
before = json.dumps(presses)
check("what a run ran with is with_usual's answer on its whole press, each usual setting alone, all, none or unset",
      [(t, n, u) for t, n, u in TRIED
       if said(t, presses[n], {'usual': u}) != read_back(t, presses[n], u)], [])
check('and no settings kept with a run is the press as it is',
      [said(t, presses[n], none) == read_back(t, presses[n], {}) for t, n, none in
       [('txt2img', 'whole', None), ('txt2img', 'whole', {}), ('txt2img', 'twice', {'another_family': True})]],
      [True] * 3)
check('the press itself is not changed', json.dumps(presses), before)

# An img2img task's row names the tab it was queued from, by Forge's number
# - kept as a number field gives it, 2.0 - and its denoising strength (#432).
kept = inputs('inpaint')
kept['fixed'].update({'mode': 2.0, 'denoising_strength': 0.75})
inpaint = db.add_task({'install': INSTALL_KEY, 'forge': 'neo', 'mode': 'img2img', 'inputs': kept,
                       'checkpoints': [{'checkpoint': 'a.safetensors', 'modules': []}]})
run(inpaint)
row = next(t for t in listed('history')['tasks'] if t['id'] == inpaint)
check("an img2img row says its tab and its denoising strength",
      {k: row.get(k, 'not sent') for k in ('img2img_tab', 'denoising', 'cfg')},
      {'img2img_tab': 2, 'denoising': 0.75, 'cfg': 7})
# Load to UI's plan names every checkpoint, in order: the page enters several
# mode with them where there are more than one; a task of one names its one.
check("Load to UI's plan names each of a task's checkpoints, in order",
      task_plan_of(three).json().get('checkpoints'), ['a.safetensors', 'b.safetensors', 'c.safetensors'])
# Forge adds a file's hash to its name the first time it loads it: the plan
# names each file as Forge lists it now, so Change's list shows it once. One
# Forge does not list keeps the name it was queued with.
real_file, real_name = forge_host.checkpoint_file, forge_host.checkpoint_name
FILES = {'a.safetensors': 'F:\\m\\a.safetensors', 'b.safetensors': 'F:\\m\\b.safetensors'}
NOW = {'F:\\m\\a.safetensors': 'a.safetensors [abcd1234]', 'F:\\m\\b.safetensors': 'b.safetensors'}
forge_host.checkpoint_file = lambda name: FILES.get(name)
forge_host.checkpoint_name = lambda path: NOW.get(path)
check("a checkpoint renamed by Forge since is named as Forge lists it now; one it does not list, as queued",
      task_plan_of(three).json().get('checkpoints'), ['a.safetensors [abcd1234]', 'b.safetensors', 'c.safetensors'])
forge_host.checkpoint_file, forge_host.checkpoint_name = real_file, real_name

db.close()

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
