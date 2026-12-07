"""
The queue's runner: model_manager/scheduler/replay.py and runner.py
(#150-#155), with Forge stood in - its lock, its id for the generation it
runs, Interrupt, the hooks, and what Generate's function gives back - into
the fixture library.

A task's inputs come back as Generate takes them now: by name, an index by
its label, a script's controls by id, an extension added since at its
defaults, a label no longer offered failing the task. The queue runs this
install's tasks in order, each through Generate's function under our own
id, until none is left; ends a task as failed, stopped or completed, and
goes on; sets each run up with its task's files, keeping a checkpoint a
script picks for an image (#393); never interrupts the
person's own Generate, and waits for it before each task (#170); pauses
between tasks; runs a task now, before the others (#169); asks before running tasks whose scripts are gone; and at
startup stops what a restart left running.
"""
import dataclasses
import enum
import json
import os
import sys
import threading
import time
import types

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402

WORK = os.path.join(TESTS, 'work', 'queue_runner')
VAE = os.path.join(WORK, 'models', 'VAE', 'vae.safetensors')
opts = webui_stub.install(model_manager_queue_inputs_dir=os.path.join(WORK, 'queue-inputs'),
                          sd_model_checkpoint='model.safetensors', forge_additional_modules=[VAE])

import fixtures                                          # noqa: E402
import model_manager.db.database as dbmod                # noqa: E402
from model_manager import console, forge_host, generations   # noqa: E402
from model_manager.install import INSTALL_KEY            # noqa: E402
from model_manager.jobs import jobs                      # noqa: E402
from model_manager.scheduler import capture, replay, runner   # noqa: E402

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


def wait_until(condition, seconds=5.0):
    end = time.time() + seconds
    while time.time() < end:
        if condition():
            return True
        time.sleep(0.02)
    return False


db, facts = fixtures.build(WORK)
dbmod._db_instance = db


# ------------------------------------------------------ Gradio, stood in
class Component(object):
    def __init__(self, label=None, elem_id=None, value=None, **attrs):
        self.label, self.elem_id, self.value = label, elem_id, value
        self.__dict__.update(attrs)

    def preprocess(self, value):
        return value

    def postprocess(self, value):
        return value


class Textbox(Component): pass
class Slider(Component): pass
class State(Component): pass


class Dropdown(Component):
    def preprocess(self, value):
        if getattr(self, 'type', None) == 'index':
            labels = [c[0] for c in self.choices]
            return labels.index(value) if value in labels else None
        return value


class Mode(enum.Enum):
    BALANCED = 'Balanced'
    PROMPT = 'My prompt is more important'


@dataclasses.dataclass
class Unit:
    enabled: bool = False
    weight: float = 1.0
    # ControlNet's default holds an enum; the page sends back its text.
    mode: object = Mode.BALANCED


def script(title, start, end):
    return types.SimpleNamespace(title=lambda: title, args_from=start, args_to=end)


SCRIPT_LIST = Dropdown('Script', 'script_list', value='None', type='index',
                       choices=[('None', 'None'), ('X/Y/Z plot', 'X/Y/Z plot')])
SEED = Slider('Seed', 'txt2img_seed', value=-1)
SUBSEED = Slider('Variation seed', None, value=-1)
UNIT = State(None, None, value=Unit())
XYZ_TYPE = Dropdown('X type', 'xyz_x_type', value='Seed', type='index',
                    choices=[('Nothing', 'Nothing'), ('Seed', 'Seed'), ('Steps', 'Steps')])
XYZ_VALUES = Textbox('X values', 'xyz_x_values', value='')
RUNNER = types.SimpleNamespace(
    inputs=[SCRIPT_LIST, SEED, SUBSEED, UNIT, XYZ_TYPE, XYZ_VALUES],
    scripts=[script('Seed', 1, 3), script('ControlNet', 3, 4), script('X/Y/Z plot', 4, 6)])

scripts_module = types.ModuleType('modules.scripts')
scripts_module.scripts_txt2img = RUNNER
txt2img_module = types.ModuleType('modules.txt2img')


def txt2img_create_processing(id_task, request, prompt, negative_prompt, n_iter, *args):
    pass


txt2img_module.txt2img_create_processing = txt2img_create_processing
modules = sys.modules['modules']
modules.scripts, modules.txt2img = scripts_module, txt2img_module
sys.modules.update({'modules.scripts': scripts_module, 'modules.txt2img': txt2img_module})

FIXED = [Textbox(None, None, value=''), Textbox('Prompt', 'txt2img_prompt', value=''),
         Textbox('Negative prompt', 'txt2img_neg_prompt', value=''), Slider('Batch count', 'txt2img_batch_count', value=1)]


# ------------------------------------------------------- Forge, stood in
class Forge(object):
    def __init__(self):
        self.job = None
        self.interrupted = False
        self.plan = []
        self.calls = []
        self.interrupts = []
        self.checkpoints = {'model.safetensors', 'other.safetensors'}
        self.modules = [VAE]
        # What a press brings beyond its inputs (#393): Override settings, the
        # images a script makes - each a shallow copy of one setup, with what
        # it writes into their shared override and the loading parameters it
        # sets - and what Forge will load next, a new object at each rebuild.
        self.pasted, self.images, self.loading = {}, [], {}
        self.neo = True
        # Whether the press's script is an X/Y/Z plot with a Checkpoint name
        # axis, and each checkpoint Forge is asked to load next (#393).
        self.axis, self.load_asked = False, []
        self.waiting = threading.Event()
        self.release = threading.Event()
        self.lock = threading.Lock()


forge = Forge()
forge_host.current_job = lambda: forge.job
forge_host.interrupt = lambda: (forge.interrupts.append(forge.job), setattr(forge, 'interrupted', True))
forge_host.stop_this_run = lambda: setattr(forge, 'interrupted', True)
forge_host.was_interrupted = lambda: forge.interrupted
forge_host.checkpoint_listed = lambda name: name in forge.checkpoints
forge_host.installed_modules = lambda: {os.path.basename(p): p for p in forge.modules}
forge_host.last_error = lambda: None
forge_host.loading_parameters = lambda: forge.loading
forge_host.is_neo = lambda: forge.neo
# A script's choice, as forge_host's own answers it (forge_host_test): what
# the loading parameters name, unless they are still those noted at the
# run's start. The stand-in's 'chosen' is a checkpoint other than the
# selection, kept; its 'selected' names the selection, kept only with
# selection_too - the run's X/Y/Z has a Checkpoint name axis.
forge_host.script_checkpoint = lambda since, selection_too=False: (
    None if forge.loading is since
    else forge.loading.get('chosen') or (forge.loading.get('selected') if selection_too else None))
forge_host.checkpoint_axis = lambda p: forge.axis
# When Forge really rebuilds is forge_host's own (forge_host_test, group 33).
forge_host.load_next = lambda name: forge.load_asked.append(name) or False


def txt2img(id_task, request, *values):
    """Generate's function: Forge's lock, its id for the run, the hooks, its outputs."""
    outcome = forge.plan.pop(0) if forge.plan else 'ok'
    if outcome == 'locked':
        # The person's own Generate holds the lock: ours waits.
        forge.job = 'task(person)'
        forge.waiting.set()
        forge.release.wait(5)
    with forge.lock:
        forge.job, forge.interrupted = id_task, False
        p = types.SimpleNamespace(override_settings=dict(forge.pasted))
        setup = getattr(runner, 'on_setup', None)      # the queue's script had no setup before #393
        if setup:
            setup(p)
        applied = []
        for image in forge.images or [{}]:
            if 'loading' in image:
                forge.loading = image['loading']
            image_p = types.SimpleNamespace(**vars(p))
            image_p.override_settings.update(image.get('override', {}))
            runner.on_before_process(image_p)
            applied.append(dict(image_p.override_settings))
            # Neo applies a VAE override and drops it from the override it was in;
            # the original Forge leaves it there.
            if forge.neo:
                image_p.override_settings.pop('sd_vae', None)
        call = {'job': id_task, 'username': request.username, 'values': list(values),
                'overrides': applied[0], 'images': applied, 'shared': dict(p.override_settings),
                'ended_at_start': forge.interrupted}
        forge.calls.append(call)
        if outcome == 'running':
            forge.waiting.set()
            forge.release.wait(5)
        if outcome == 'interrupt':
            forge.interrupted = True
        runner.on_postprocess(p, None)
        forge.job = None
    if outcome == 'error':
        return (None, None, '', '', "<div class='error'>RuntimeError: boom &amp; more</div><div class='performance'></div>")
    return ({'gallery': []}, None, json.dumps({'seed': 1000 + len(forge.calls), 'all_seeds': [1]}), '<p></p>', '<p></p>')


OUTPUTS = [Component(), Component(), Component(None, 'generation_info_txt2img'), Component(), Component()]
own = types.SimpleNamespace(fn=txt2img, inputs=FIXED + RUNNER.inputs, outputs=OUTPUTS, js='submit',
                            targets=[])
generate = Component('Generate', 'txt2img_generate', _id=1)
own.targets = [(1, 'click')]
capture._found['txt2img'] = {'root': types.SimpleNamespace(fns={0: own}), 'generate': generate,
                             'queue': Component('Queue', 'txt2img_queue')}


def queue_task(prompt, seed=7, unit=None, script_index=1, xyz=1, checkpoints=None):
    """Queue through the Queue button's own capture, as the page would - for several checkpoints, with their rows."""
    values = {FIXED[0]: '', FIXED[1]: prompt, FIXED[2]: 'blurry', FIXED[3]: 2,
              SCRIPT_LIST: script_index, SEED: seed, SUBSEED: -1, UNIT: unit or Unit(enabled=True, weight=0.5),
              XYZ_TYPE: xyz, XYZ_VALUES: '1,2'}
    inputs = list(own.inputs)
    task_id, _ = capture.capture('txt2img', own, [], inputs, [values[c] for c in inputs], 'sachi',
                                 checkpoints=checkpoints)
    return task_id, [values[c] for c in inputs]


def clear():
    jobs.join(5)
    if jobs.running('queue'):
        # A queue left paused - a check failed - would hold every wait after it: said, then stopped.
        fails.append('a queue was left running before the next section')
        runner.stop()
        jobs.join(5)
    with db._cursor() as cursor:
        cursor.execute('DELETE FROM tasks')
        cursor.execute('DELETE FROM task_generations')
        cursor.execute('DELETE FROM task_checkpoints')
    forge.plan, forge.calls, forge.interrupts = [], [], []
    forge.pasted, forge.images, forge.loading, forge.neo = {}, [], {}, True
    forge.axis, forge.load_asked = False, []
    forge.waiting.clear()
    forge.release.clear()
    runner._first.clear()
    runner._go.clear()


def run_queue(force=False):
    started = runner.start(force)
    jobs.join(10)
    return started


def status_of(task_id):
    return (db.get_task(task_id) or {}).get('status')


# ------------------------------------------------------------- rebuilding
task_id, sent = queue_task('a red apple')
values, notes = replay.rebuild('txt2img', own.inputs, db.get_task(task_id)['inputs'])
check('a task comes back as Generate took it, every input but the id', values[1:], sent[1:])
check('with nothing taken from a default', notes, [])

XYZ_TYPE.choices.insert(1, ('Steps (old)', 'Steps (old)'))
values, _ = replay.rebuild('txt2img', own.inputs, db.get_task(task_id)['inputs'])
check('an index follows its label when the list grows before it', values[len(FIXED) + 4], 2)
XYZ_TYPE.choices[:] = [('Nothing', 'Nothing'), ('Steps', 'Steps')]
try:
    replay.rebuild('txt2img', own.inputs, db.get_task(task_id)['inputs'])
    raised = None
except replay.TaskError as e:
    raised = str(e)
check('a label no longer offered fails the task, naming it', raised,
      'X/Y/Z plot: X type: "Seed" is no longer offered')
XYZ_TYPE.choices[:] = [('Nothing', 'Nothing'), ('Seed', 'Seed'), ('Steps', 'Steps')]

RUNNER.inputs[1], RUNNER.inputs[2] = SUBSEED, SEED
own.inputs = FIXED + RUNNER.inputs
values, notes = replay.rebuild('txt2img', own.inputs, db.get_task(task_id)['inputs'])
check("a script's moved control finds its value by id, and the rest in order",
      (values[len(FIXED) + 1], values[len(FIXED) + 2], notes), (-1, 7, []))
RUNNER.inputs[1], RUNNER.inputs[2] = SEED, SUBSEED

ADDED = Slider('Strength', 'new_ext_strength', value=0.3)
RUNNER.inputs.append(ADDED)
RUNNER.scripts.append(script('New Extension', 6, 7))
own.inputs = FIXED + RUNNER.inputs
values, notes = replay.rebuild('txt2img', own.inputs, db.get_task(task_id)['inputs'])
check('an extension added since runs at its defaults', values[-1], 0.3)
check('and the task says so', notes, ['New Extension: not in the task; its defaults were used'])
RUNNER.inputs.pop()
RUNNER.scripts.pop()
own.inputs = FIXED + RUNNER.inputs

kept = db.get_task(task_id)['inputs']
kept['scripts']['ControlNet'][0]['value'] = {'__missing__': 'Thing'}
values, notes = replay.rebuild('txt2img', own.inputs, kept)
check("a value that was not kept runs at its control's default", values[len(FIXED) + 3], Unit())
check('and says so', notes, ['ControlNet: 0: could not be restored; its default was used'])

# ------------------------------------------------- scripts that are gone
clear()
task_id, _ = queue_task('uses X/Y/Z')
saved = list(RUNNER.inputs), list(RUNNER.scripts), list(SCRIPT_LIST.choices)
del RUNNER.inputs[4:6]
del RUNNER.scripts[2]
SCRIPT_LIST.choices[:] = [('None', 'None')]
own.inputs = FIXED + RUNNER.inputs
check('a task whose scripts are gone is listed before the queue starts', runner.missing_extensions(),
      [{'task': task_id, 'prompt': 'uses X/Y/Z', 'missing': ['X/Y/Z plot']}])
check('and the queue does not start', runner.start(), {'started': False, 'missing': runner.missing_extensions()})
check('nothing ran', (forge.calls, status_of(task_id)), ([], 'pending'))
run_queue(force=True)
check('Run anyway runs it without them', status_of(task_id), 'completed')
RUNNER.inputs[:], RUNNER.scripts[:], SCRIPT_LIST.choices[:] = saved
own.inputs = FIXED + RUNNER.inputs

# ---------------------------------------------------------------- a run
clear()
first, _ = queue_task('first')
second, _ = queue_task('second')
elsewhere = db.add_task({'install': 'another-install', 'mode': 'txt2img', 'inputs': {'fixed': {}}})
check('the queue starts', run_queue(), {'started': True, 'missing': []})
check("this install's tasks ran, in the order queued",
      [c['job'].split('-')[1] for c in forge.calls], [str(first), str(second)])
check('each under an id of the queue\'s own', all(runner.queued_task(c['job']) is not None for c in forge.calls), True)
check('and completed', (status_of(first), status_of(second)), ('completed', 'completed'))
check("with the first run's seed, from its generation info",
      (db.get_task(first)['first_seed'], db.get_task(second)['first_seed']), (1001, 1002))
check('as who queued it', forge.calls[0]['username'], 'sachi')
check("another install's task is left pending", status_of(elsewhere), 'pending')
check("each run is given its task's checkpoint and modules", forge.calls[0]['overrides'],
      {'sd_model_checkpoint': 'model.safetensors', 'forge_additional_modules': [VAE]})
check('the queue stopped by itself when none was left', runner.status()['progress']['state'], 'stopped')
check('and counted', (runner.status()['progress']['completed'], runner.status()['counts']['completed']), (2, 2))

# A task with no checkpoint - its one row with none, as v49 moves a v48 task
# whose columns were both NULL (#400) - runs on what Forge has loaded: no
# checkpoint in the override, and no VAE / text encoders.
clear()
bare, _ = queue_task('no checkpoint')
with db._cursor() as cursor:
    cursor.execute("UPDATE task_checkpoints SET checkpoint = NULL, modules = NULL WHERE task_id = ?", (bare,))
run_queue()
check('a task saved with no checkpoint runs on what Forge has loaded', (status_of(bare), forge.calls[0]['overrides']),
      ('completed', {'forge_additional_modules': []}))

# ------------------------------------ a checkpoint a script picks (#393)
# The task's checkpoint is model.safetensors; a script asks for
# other.safetensors - Prompts from textbox and the original Forge's X/Y/Z in
# the override, Neo's X/Y/Z in Forge's loading parameters alone.
clear()
queue_task('a script writes its checkpoint into the override')
forge.images = [{'override': {'sd_model_checkpoint': 'other.safetensors'}}]
run_queue()
check("a checkpoint a script wrote into the image's override is kept, with the task's modules",
      forge.calls[0]['overrides'], {'sd_model_checkpoint': 'other.safetensors', 'forge_additional_modules': [VAE]})

clear()
queue_task('a script sets the loading parameters')
forge.images = [{'loading': {'chosen': 'other.safetensors'}}]
run_queue()
check("a checkpoint a script set Forge's loading parameters to is kept, with the task's modules",
      forge.calls[0]['overrides'], {'sd_model_checkpoint': 'other.safetensors', 'forge_additional_modules': [VAE]})

clear()
queue_task('loading parameters left from before the run')
forge.loading = {'chosen': 'other.safetensors'}
run_queue()
check("loading parameters left from before the run - an X/Y/Z plot whose run raised outside its images - are no script's choice",
      forge.calls[0]['overrides']['sd_model_checkpoint'], 'model.safetensors')

clear()
queue_task("two images of one script share an override")
forge.images = [{}, {'loading': {'chosen': 'other.safetensors'}}]
run_queue()
check("the task's checkpoint written for one image does not read as a script's at the next",
      [image['sd_model_checkpoint'] for image in forge.calls[0]['images']], ['model.safetensors', 'other.safetensors'])
check("and the override the images share stays as the script left it", forge.calls[0]['shared'], {})

clear()
queue_task('a VAE in Override settings, two images')
forge.pasted = {'sd_vae': 'vae.safetensors'}
forge.images = [{}, {}]
run_queue()
check('a VAE given in Override settings reaches the first image only, as under Neo\'s Generate',
      ['sd_vae' in image for image in forge.calls[0]['images']], [True, False])

clear()
queue_task('a VAE in Override settings, two images, the original Forge')
forge.neo = False
forge.pasted = {'sd_vae': 'vae.safetensors'}
forge.images = [{}, {}]
run_queue()
check('in the original Forge it reaches every image, as under its Generate',
      ['sd_vae' in image for image in forge.calls[0]['images']], [True, True])

clear()
queue_task('a checkpoint Forge does not list')
forge.images = [{'override': {'sd_model_checkpoint': 'missing.safetensors'}}]
run_queue()
check("a checkpoint in the override Forge does not list by that name gives way to the task's",
      forge.calls[0]['overrides']['sd_model_checkpoint'], 'model.safetensors')

# ------------------------------------------------- failures go on
clear()
failing, _ = queue_task('fails')
interrupted, _ = queue_task('interrupted')
last, _ = queue_task('last')
forge.plan = ['error', 'interrupt', 'ok']
run_queue()
check("an error fails the task, with Forge's text", (status_of(failing), db.get_task(failing)['error']),
      ('failed', 'RuntimeError: boom & more'))
check("Forge's own Interrupt stops the task", status_of(interrupted), 'stopped')
check('and the queue goes on to the next', status_of(last), 'completed')

# ------------------------------------------------------------- files
clear()
gone_model, _ = queue_task('model gone')
with db._cursor() as cursor:
    cursor.execute("UPDATE task_checkpoints SET checkpoint = 'missing.safetensors' WHERE task_id = ?",
                   (gone_model,))
gone_vae, _ = queue_task('vae gone')
forge.modules = []
run_queue()
forge.modules = [VAE]
check('a checkpoint not in this WebUI fails the task, naming it',
      (status_of(gone_model), db.get_task(gone_model)['error']),
      ('failed', 'The checkpoint is not in this WebUI: missing.safetensors'))
check('so does a VAE or text encoder', db.get_task(gone_vae)['error'],
      f'A VAE or text encoder is not in this WebUI: {VAE}')
check('neither ran on whatever was loaded', forge.calls, [])

# --------------------------------------------------- Stop while running
clear()
running, _ = queue_task('running')
after, _ = queue_task('after')
forge.plan = ['running']
runner.start()
check('the run starts', forge.waiting.wait(5), True)
runner.stop()
check('Stop interrupts the run, as it is the queue\'s', forge.interrupts, [forge.calls[0]['job']])
check('the queue says it is stopping', runner.status()['progress']['state'], 'stopping')
forge.release.set()
jobs.join(10)
check('the task is stopped', status_of(running), 'stopped')
check('and no other starts', status_of(after), 'pending')

# --------------------------------- Stop while the person's Generate runs
clear()
waiting, _ = queue_task('waiting')
after, _ = queue_task('after')
forge.plan = ['locked']
runner.start()
check("the queue's run waits for the person's Generate", forge.waiting.wait(5), True)
theirs = types.SimpleNamespace(override_settings={'CLIP_stop_at_last_layers': 2})
runner.on_before_process(theirs)
check("the person's own Generate is not set up as a task", theirs.override_settings,
      {'CLIP_stop_at_last_layers': 2})
runner.stop()
check("Stop does not interrupt the person's Generate", forge.interrupts, [])
forge.release.set()
jobs.join(10)
check('our run ends as it starts', forge.calls[0]['ended_at_start'], True)
check('the task is stopped', status_of(waiting), 'stopped')
check('and no other starts', status_of(after), 'pending')

# ----------------------------------------------------------------- Pause
clear()
one, _ = queue_task('one')
two, _ = queue_task('two')
forge.plan = ['running']
runner.start()
forge.waiting.wait(5)
runner.pause()
check('Pause lets the running task finish', runner.status()['progress']['state'], 'pausing')
forge.release.set()
check('then the queue is paused', wait_until(lambda: runner.status()['progress']['state'] == 'paused'), True)
check('the task finished', status_of(one), 'completed')
check('and a paused queue names no task', (runner.status()['progress']['task_id'], runner.status()['progress']['job']),
      (None, None))
time.sleep(0.6)
check('and no other started', status_of(two), 'pending')
runner.resume()
jobs.join(10)
check('Resume goes on with the next', status_of(two), 'completed')

# --------------------------------------------------------------- Run next
def ran():
    return [runner.queued_task(c['job']) for c in forge.calls]


def active():
    return [t['id'] for t in db.list_tasks(INSTALL_KEY, 'active', first=runner.first())[0]]


clear()
a, _ = queue_task('a')
b, _ = queue_task('b')
c, _ = queue_task('c')
check('stopped, Run next would move any task: it runs it alone', runner.unmoved(), set())
answer = runner.run_next([c])
jobs.join(10)
check('a stopped queue starts for the task alone', (answer['first'], answer['after'], ran()), ([c], None, [c]))
check('and stops after it, the rest left waiting',
      (runner.status()['progress']['state'], status_of(a), status_of(b)), ('stopped', 'pending', 'pending'))

clear()
a, _ = queue_task('a')
b, _ = queue_task('b')
c, _ = queue_task('c')
d, _ = queue_task('d')
e, _ = queue_task('e')
forge.plan = ['running']
runner.start()
forge.waiting.wait(5)
check('running, Run next would not move the next task', runner.unmoved(), {b})
answer = runner.run_next([d, c])
check('a running queue takes them next, in the order queued, after its task',
      (answer['first'], answer['after']), ([c, d], a))
check('Active shows them so', active(), [a, c, d, b, e])
check('nor them, nor the oldest left waiting, which runs after them anyway', runner.unmoved(), {c, d, b})
forge.release.set()
jobs.join(10)
check('and runs them so', ran(), [a, c, d, b, e])

clear()
a, _ = queue_task('a')
b, _ = queue_task('b')
c, _ = queue_task('c')
forge.plan = ['running']
runner.start()
forge.waiting.wait(5)
runner.run_next([c])
runner.pause()
forge.release.set()
check('Pause holds a task Run next asked for before it',
      wait_until(lambda: runner.status()['progress']['state'] == 'paused'), True)
time.sleep(0.6)
check('it waits', (ran(), status_of(c)), ([a], 'pending'))
check('paused, Run next would move it: it would run', runner.unmoved(), set())
answer = runner.run_next([b])
check('a paused queue runs one asked for since', wait_until(lambda: status_of(b) == 'completed'), True)
check('then is paused again', wait_until(lambda: runner.status()['progress']['state'] == 'paused'), True)
time.sleep(0.6)
check('the one held stays held', (answer['after'], ran(), status_of(c)), (None, [a, b], 'pending'))
runner.resume()
jobs.join(10)
check('Resume runs it', (ran(), status_of(c)), ([a, b, c], 'completed'))

clear()
a, _ = queue_task('a')
b, _ = queue_task('b')
forge.plan = ['running']
runner.run_next([a])
forge.waiting.wait(5)
check('Start, while a queue runs for Run next alone, has it go on with the rest', runner.start(),
      {'started': True, 'missing': []})
forge.release.set()
jobs.join(10)
check('and it does', ran(), [a, b])

clear()
a, _ = queue_task('a')
b, _ = queue_task('b')
forge.plan = ['running']
runner.start()
forge.waiting.wait(5)
runner.stop()
check('not while the queue is stopping: it would end first', runner.run_next([b]),
      {'first': [], 'after': None, 'skipped': [], 'missing': [], 'stopping': True})
forge.release.set()
jobs.join(10)
check('nothing was put first', (runner.first(), status_of(b)), ([], 'pending'))

clear()
a, _ = queue_task('a')
runner.run_next([a])
jobs.join(10)
gone = db.add_task({'install': 'another-install', 'mode': 'txt2img', 'inputs': {'fixed': {}}})
check('a task that ran, or is not this install\'s, is not run', runner.run_next([a, gone, 10 ** 9])['skipped'],
      [{'id': a, 'why': 'already completed'}, {'id': gone, 'why': 'not found'}, {'id': 10 ** 9, 'why': 'not found'}])

clear()
uses, _ = queue_task('uses X/Y/Z')
saved = list(RUNNER.inputs), list(RUNNER.scripts), list(SCRIPT_LIST.choices)
del RUNNER.inputs[4:6]
del RUNNER.scripts[2]
SCRIPT_LIST.choices[:] = [('None', 'None')]
own.inputs = FIXED + RUNNER.inputs
answer = runner.run_next([uses])
check('a task whose scripts are gone asks first, as Start does',
      (answer['missing'], answer['first'], status_of(uses)),
      ([{'task': uses, 'prompt': 'uses X/Y/Z', 'missing': ['X/Y/Z plot']}], [], 'pending'))
runner.run_next([uses], force=True)
jobs.join(10)
check('Run anyway runs it without them', status_of(uses), 'completed')
RUNNER.inputs[:], RUNNER.scripts[:], SCRIPT_LIST.choices[:] = saved
own.inputs = FIXED + RUNNER.inputs

# Generate for N checkpoints' Run next (#400), `alone`: a stopped queue runs
# the task asked for, and any asked while it runs - not one an earlier Run
# next left listed first, in a queue stopped before it.
def left_listed():
    """Run next asked for a task, then Stop before it ran: it stays listed first."""
    first, _ = queue_task('first')
    listed, _ = queue_task('listed')
    forge.plan = ['running']
    runner.start()
    forge.waiting.wait(5)
    runner.run_next([listed])
    runner.stop()
    forge.release.set()
    jobs.join(10)
    forge.waiting.clear()
    forge.release.clear()
    forge.calls.clear()
    return listed, first


clear()
listed, _ = left_listed()
check('Stop before a task Run next asked for leaves it listed first', (runner.first(), status_of(listed)),
      ([listed], 'pending'))
c, _ = queue_task('c')
answer = runner.run_next([c], alone=True)
jobs.join(10)
check('alone, a stopped queue runs the task asked for and no other, then stops',
      (answer['first'], ran(), status_of(listed), status_of(c), runner.status()['progress']['state']),
      ([c], [c], 'pending', 'completed', 'stopped'))
check('the one left listed stays first, for Run next or Start', runner.first(), [listed])
answer = runner.run_next([listed])
jobs.join(10)
check('and the Queue tab\'s own Run next runs it, as before', (ran(), status_of(listed)), ([c, listed], 'completed'))

clear()
listed, _ = left_listed()
c, _ = queue_task('c')
d, _ = queue_task('d')
forge.plan = ['running']
runner.run_next([c], alone=True)
forge.waiting.wait(5)
check('while it runs, Run next would move the one left listed: that queue would not take it',
      listed in runner.unmoved(), False)
runner.run_next([d])
forge.release.set()
jobs.join(10)
check('a task Run next asks for while it runs, it takes too; the one left listed it does not',
      (ran(), status_of(d), status_of(listed), runner.first()), ([c, d], 'completed', 'pending', [listed]))
check('and it ends, the one it does not take still listed', runner.status()['progress']['state'], 'stopped')

clear()
listed, older = left_listed()
# The task Stop ended, waiting again: older than the one left listed.
with db._cursor() as cursor:
    cursor.execute("UPDATE tasks SET status = 'pending' WHERE id = ?", (older,))
c, _ = queue_task('c')
forge.plan = ['running']
runner.run_next([c], alone=True)
forge.waiting.wait(5)
check('Start, while it runs, has it go on with every task', runner.start(), {'started': True, 'missing': []})
forge.release.set()
jobs.join(10)
check('the one left listed among them, first as Run next listed it, before an older one',
      (ran(), status_of(listed), status_of(older)), ([c, listed, older], 'completed', 'completed'))

# ------------------------------------- the person's own generation first
modules.progress = types.SimpleNamespace(current_task='task(abc)',
                                         pending_tasks={'task(mmq-3-1)': 1.0, 'task(def)': 2.0})
sys.modules['modules.progress'] = modules.progress
check("Forge's runs: the one holding its lock, then those waiting for it", forge_host.forge_jobs(),
      ['task(abc)', 'task(mmq-3-1)', 'task(def)'])
del sys.modules['modules.progress'], modules.progress
clear()
held, _ = queue_task('held')
real_jobs, real_grace = forge_host.forge_jobs, runner.HOLD_GRACE
forge_jobs_now = ['task(person-1)']
forge_host.forge_jobs = lambda: list(forge_jobs_now)
runner.HOLD_GRACE = 0.3
runner.start()
time.sleep(0.6)
check("while the person's own generation runs, the queue waits before its task",
      (ran(), status_of(held), runner.status()['progress']['holding']), ([], 'pending', True))
forge_jobs_now[:] = ['task(mmq-99-1)']
check("the queue's own runs do not hold it: a moment after, it goes on",
      wait_until(lambda: status_of(held) == 'completed'), True)
jobs.join(10)
check('and no longer says it waits', runner.status()['progress']['holding'], False)
forge_host.forge_jobs, runner.HOLD_GRACE = real_jobs, real_grace

# --------------------------------------------------------------- startup
clear()
left, _ = queue_task('left running')
db.start_task(left)
check('at startup, a task a restart left running is stopped', (runner.recover(), status_of(left)),
      (1, 'stopped'))
blocked, _ = queue_task('blocked')
forge.plan = ['running']
runner.start()
forge.waiting.wait(5)
check('not while a queue runs: Reload UI keeps the process', runner.recover(), 0)
forge.release.set()
jobs.join(10)

# ------------------------------------------------- linking generations
check('a run of the queue is known by its id', runner.queued_task('task(mmq-12-1700000000000)'), 12)
check("the person's own Generate is not", runner.queued_task('task(abc123)'), None)
clear()
linked, _ = queue_task('linked')
generation_id = db.record_generation({'created_at': '2026-01-01T00:00:00', 'mode': 'txt2img', 'image_count': 1},
                                     [{'position': 0, 'path': os.path.join(WORK, 'x.png')}], [[]])
forge.job = f'task(mmq-{linked}-1)'
generations._link_to_task(db, generation_id)
forge.job = 'task(person)'
generations._link_to_task(db, generation_id + 1)
forge.job = None
check('the recorder links a generation to the task whose run made it', db.get_task(linked)['generations'],
      [generation_id])

# ------------------------------------------- a batch a call (#168)
# A task that can stop between batches is made one call of Generate's
# function a batch, each starting at the seeds the whole run would have
# given it; a run under another checkpoint keeps it across its calls, and
# the extension's reads of the selection answer the selection meanwhile.
# The stand-in runs Forge's order at each process (processing.process_images):
# the scripts' before_process; a copy of each override key Forge's settings
# hold; an override naming a checkpoint Forge does not list dropped; the
# override applied key by key, an unchanged key skipped; the batches, each
# with postprocess_batch; postprocess; and the copy put back in a finally
# while the flag is on. Its settings are kept in `data`, as Forge keeps
# them (webui_stub.DataOptions).
# What the code before #168 lacks is reached through these, so a check
# there fails on what it asserts rather than the suite crashing.
run_record = lambda: getattr(forge_host, 'run_record', lambda: None)()
drop_record = lambda: getattr(forge_host, 'drop_run_record', lambda: None)()
A_VAE, B_VAE, C_VAE = (os.path.join(WORK, 'models', 'VAE', n) for n in ('a.safetensors', 'b.safetensors',
                                                                     'c.safetensors'))
OPTS = webui_stub.DataOptions({'sd_model_checkpoint': 'model.safetensors', 'forge_additional_modules': [A_VAE],
                               'CLIP_stop_at_last_layers': 1})
kept_opts = modules.shared.opts
saved_host = {name: getattr(forge_host, name, None) for name in (
    'put_option_back', 'forge_lock', 'stopping', 'checkpoint_file')}
saved_fn, saved_sub_id, saved_seed_value = own.fn, SUBSEED.elem_id, SEED.value
SUBSEED.elem_id = 'txt2img_subseed'


class Calls(object):
    def __init__(self):
        self.batch_size, self.strength, self.one_seed, self.two_batches = 1, 0, False, False
        self.stop_flag_at = None      # (call, batch) where Forge's first Interrupt sets its stop flag
        self.during, self.after = {}, {}   # callbacks: during call N's batch 0, after call N returns
        self.after_postprocess = {}
        self.raise_at, self.late_key, self.face = None, None, False
        self.refuse, self.put_backs, self.changes, self.sent = set(), [], 0, []
        self.stopping = False
        # X/Y/Z's cells, each a process of its own; a late key from this call on;
        # modules respelt and sorted as Forge's modules_change stores them; a seed
        # list starting this far from the seed sent.
        self.cells, self.late_from, self.respell, self.seed_shift = 0, 0, False, 0
        # What each call found named, and whether the recorder makes generations.
        self.named, self.records, self.generations = [], True, 0


calls = Calls()


def apply_options(values):
    """sysinfo.set_config as the stand-in has it: an unchanged key skipped, a checkpoint Forge does not list refused."""
    for key, value in values.items():
        if value == OPTS.data.get(key):
            continue
        if key == 'sd_model_checkpoint':
            if value not in forge.checkpoints:
                raise RuntimeError('Model %r not found' % value)
            calls.changes += 1
        if key == 'forge_additional_modules' and calls.respell:
            value = sorted(os.path.join(WORK, 'models', 'VAE', 'listed', os.path.basename(v)) for v in value)
        OPTS.data[key] = value


def put_option_back(key, value):
    time.sleep(0.02)
    calls.put_backs.append((key, value, forge.lock.locked()))
    if key in calls.refuse:
        raise RuntimeError('Model %r not found' % value)
    apply_options({key: value})


def process(p, call_no):
    """process_images, as Forge runs it."""
    runner.on_before_process(p)
    if calls.late_key and call_no >= calls.late_from:
        p.override_settings[calls.late_key[0]] = calls.late_key[1]
    stored = {k: OPTS.data[k] for k in p.override_settings if k in OPTS.data}
    if p.override_settings.get('sd_model_checkpoint') not in forge.checkpoints:
        p.override_settings.pop('sd_model_checkpoint', None)
    apply_options(p.override_settings)
    try:
        for n in range(p.n_iter):
            p.iteration = n
            if forge.interrupted or calls.stopping:
                break
            if call_no >= 0 and calls.stop_flag_at == (call_no, n):
                calls.stopping = True
            if call_no >= 0 and n == 0 and call_no in calls.during:
                calls.during[call_no]()
            if call_no >= 0 and calls.face:
                face = types.SimpleNamespace(override_settings={'sd_model_checkpoint': 'face.safetensors'},
                                             n_iter=1, override_settings_restore_afterwards=True)
                process(face, -1)
            getattr(runner, 'on_postprocess_batch', lambda p: None)(p)
        runner.on_postprocess(p, None)
        if call_no in calls.after_postprocess:
            calls.after_postprocess[call_no]()
        if call_no >= 0 and calls.raise_at == call_no:
            raise RuntimeError('boom')
    finally:
        if p.override_settings_restore_afterwards:
            apply_options(stored)


def forge_generate(id_task, request, *values):
    """Generate's function, the call's process run as Forge runs it; the generation info Forge gives back."""
    n_iter, seed, subseed = int(values[2]), values[4], values[5]
    call_no = len(calls.sent)
    with forge.lock:
        forge.job, forge.interrupted, calls.stopping = id_task, False, False
        calls.sent.append({'job': id_task, 'n_iter': n_iter, 'seed': seed, 'subseed': subseed,
                           'checkpoint_at_start': OPTS.data.get('sd_model_checkpoint')})
        p = types.SimpleNamespace(override_settings=dict(forge.pasted), n_iter=n_iter,
                                  override_settings_restore_afterwards=True)
        runner.on_setup(p)
        try:
            if calls.cells:
                for cell in range(calls.cells):
                    process(types.SimpleNamespace(override_settings=dict(forge.pasted), n_iter=1,
                                                  override_settings_restore_afterwards=True), call_no)
            else:
                process(p, call_no)
        finally:
            forge.job = None
    # The recorder's part of the hand-over (#168): a batch into the run's
    # generation where one is named, else a generation of its own, noted.
    named = getattr(runner, 'generation_for', lambda job: None)(id_task)
    calls.named.append(named)
    if (named is None or named[0] is None) and calls.records:
        calls.generations += 1
        getattr(runner, 'note_made', lambda job, g: None)(id_task, 700 + calls.generations)
    if call_no in calls.after:
        calls.after[call_no]()
    first = 5000 + call_no if runner._random_seed(seed) else int(seed)
    sub = 9000 if runner._random_seed(subseed) else int(subseed)
    size = n_iter * calls.batch_size * (2 if calls.two_batches else 1)
    seeds = [first + (0 if calls.strength else at) for at in range(size)]
    if calls.one_seed:
        seeds = [first] * size
    seeds = [seed_ + calls.seed_shift for seed_ in seeds]
    info = {'seed': seeds[0], 'all_seeds': seeds, 'subseed': sub, 'all_subseeds': [sub + at for at in range(size)],
            'subseed_strength': calls.strength, 'batch_size': calls.batch_size}
    return ({'gallery': []}, None, json.dumps(info), '<p></p>', '<p></p>')


forge_generate.__name__ = 'txt2img'   # Generate's own function is found by its name (capture.generate_listeners)


def person_press(pick=None, read=None):
    """The person's own Generate: Forge's lock, their job, the queue's hook; what it was made with."""
    with forge.lock:
        forge.job = 'task(person)'
        if pick:
            OPTS.data['sd_model_checkpoint'] = pick
        p = types.SimpleNamespace(override_settings={}, n_iter=1, override_settings_restore_afterwards=True)
        runner.on_before_process(p)
        made_with = OPTS.data.get('sd_model_checkpoint')
        if read:
            read()
        forge.job = None
    return made_with


def batch_task(prompt='a batch a call', seed=1000, count=4, checkpoint='other.safetensors', modules_=None):
    """A task of one checkpoint, no script: one that can stop between batches."""
    task_id, _ = queue_task(prompt, seed=seed, script_index=0)
    with db._cursor() as cursor:
        cursor.execute('UPDATE task_checkpoints SET checkpoint = ?, modules = ? WHERE task_id = ?',
                       (checkpoint, json.dumps(modules_ if modules_ is not None else [A_VAE]), task_id))
    if count != 2:
        task = db.get_task(task_id)
        task['inputs']['fixed']['n_iter'] = count
        with db._cursor() as cursor:
            cursor.execute('UPDATE tasks SET inputs = ? WHERE id = ?', (json.dumps(task['inputs']), task_id))
    return task_id


def calls_clear():
    global calls
    clear()
    calls = Calls()
    OPTS.data.clear()
    OPTS.data.update({'sd_model_checkpoint': 'model.safetensors', 'forge_additional_modules': [A_VAE],
                      'CLIP_stop_at_last_layers': 1})
    drop_record()
    forge.checkpoints = {'model.safetensors', 'other.safetensors', 'third.safetensors', 'face.safetensors'}
    forge.modules = [VAE, A_VAE, B_VAE, C_VAE]


def seeds_sent():
    return [(c['n_iter'], c['seed']) for c in calls.sent]


modules.shared.opts = OPTS
forge_host.put_option_back = put_option_back
forge_host.forge_lock = lambda: forge.lock
forge_host.stopping = lambda: calls.stopping
forge_host.checkpoint_file = lambda name: name if name in forge.checkpoints else None
own.fn = forge_generate

calls_clear()
batched = batch_task()
run_queue()
check('a task of Batch count 4 is four calls of Batch count 1, each starting at the seed the run gave it',
      seeds_sent(), [(1, 1000), (1, 1001), (1, 1002), (1, 1003)])
check('and completes, with its first seed', (status_of(batched), db.get_task(batched)['first_seed']),
      ('completed', 1000))
check("168. one generation per run: calls 2 to 4 find the run's generation, the first call's, named",
      (calls.named, calls.generations), ([None, (701, 1), (701, 2), (701, 3)], 1))

calls_clear()
calls.records = False
batched = batch_task()
calls.after[1] = lambda: setattr(calls, 'records', True)
run_queue()
check("168. a run whose first calls recorded nothing: the first call that records makes its generation, the "
      "next is named to it, each after the batches made", (calls.named, calls.generations),
      ([None, (None, 1), (None, 2), (701, 3)], 1))

check('each call under an id of its own, the queue\'s pattern for the task',
      (len({c['job'] for c in calls.sent}), {runner.queued_task(c['job']) for c in calls.sent}), (4, {batched}))

calls_clear()
calls.batch_size = 2
batched = batch_task()
run_queue()
check('Batch size 2: seeds 1000, 1002, 1004, 1006', seeds_sent(), [(1, 1000), (1, 1002), (1, 1004), (1, 1006)])

calls_clear()
calls.batch_size, calls.strength = 2, 0.3
batched = batch_task()
with db._cursor() as cursor:
    task = db.get_task(batched)
    for entry in task['inputs']['scripts']['Seed']:
        if entry['id'] == 'txt2img_subseed':
            entry['value'] = 500
    cursor.execute('UPDATE tasks SET inputs = ? WHERE id = ?', (json.dumps(task['inputs']), batched))
run_queue()
check('a variation seed applied: each call seed 1000, the variation seeds 500, 502, 504, 506',
      [(c['seed'], c['subseed']) for c in calls.sent], [(1000, 500), (1000, 502), (1000, 504), (1000, 506)])

calls_clear()
calls.batch_size = 2
batched = batch_task(seed=-1)
run_queue()
drawn = calls.sent[0]['seed']
check('a seed of -1 is drawn once, and the calls count up from it',
      (runner._random_seed(drawn), [c['seed'] for c in calls.sent]),
      (False, [drawn, drawn + 2, drawn + 4, drawn + 6]))

calls_clear()
SEED.value = '-1'
batched = batch_task(seed='1000')
run_queue()
check("a seed kept as text (Neo's Seed textbox) is sent as text at each call",
      [c['seed'] for c in calls.sent], ['1000', '1001', '1002', '1003'])
SEED.value = saved_seed_value

calls_clear()
calls.two_batches = True
batched = batch_task()
run_queue()
check('a call that made two batches - an extension changed its Batch count - ends the run',
      (len(calls.sent), status_of(batched)), (1, 'completed'))

calls_clear()
calls.one_seed, calls.batch_size = True, 2
batched = batch_task()
run_queue()
check("a call whose seed list is not the one Forge builds: the rest of the run is one call, from that call's first seed",
      seeds_sent(), [(1, 1000), (3, 1000)])

calls_clear()
calls.seed_shift = 7
batched = batch_task()
run_queue()
check("a seed list that starts elsewhere than the seed sent: the rest of the run is one call, from that list's first",
      seeds_sent(), [(1, 1000), (3, 1007)])

calls_clear()
batched = batch_task()
task = db.get_task(batched)
for entry in task['inputs']['scripts']['Seed']:
    if entry['id'] == 'txt2img_subseed':
        entry['value'] = 500
with db._cursor() as cursor:
    cursor.execute('UPDATE tasks SET inputs = ? WHERE id = ?', (json.dumps(task['inputs']), batched))
run_queue()
check('a variation seed the task holds but Forge did not apply (Extra unticked): the seeds count up, as Forge applied',
      [c['seed'] for c in calls.sent], [1000, 1001, 1002, 1003])

calls_clear()
batched = batch_task()
events, person_waiting = [], []


def person_later():
    events.append(('press', person_press()))
    person_waiting.clear()


real_jobs, real_grace = forge_host.forge_jobs, runner.HOLD_GRACE
forge_host.forge_jobs = lambda: list(person_waiting)
runner.HOLD_GRACE = 0.2
calls.after[0] = lambda: (person_waiting.append('task(person-2)'), threading.Timer(0.3, person_later).start())
calls.during[1] = lambda: events.append(('call 2',))
run_queue()
forge_host.forge_jobs, runner.HOLD_GRACE = real_jobs, real_grace
check("the person's own Generate between two calls goes first, then the next call",
      (events, len(calls.sent), status_of(batched)), ([('press', 'model.safetensors'), ('call 2',)], 4, 'completed'))

for label, change, want in (
        ('a task with a script (X/Y/Z) is one call', lambda t: t.update(script='X/Y/Z plot'), 1),
        ('Batch count 1 is one call', lambda t: t['fixed'].update(n_iter=1), 1),
        ('a task with no Seed control is one call',
         lambda t: t['scripts']['Seed'].__setitem__(0, dict(t['scripts']['Seed'][0], id='gone')), 1),
        ('a prompt holding {a|b} is one call', lambda t: t['fixed'].update(prompt='a {red|blue} apple'), 1),
        ('a prompt holding __name__ is one call', lambda t: t['fixed'].update(prompt='a __colours__ apple'), 1)):
    calls_clear()
    batched = batch_task()
    task = db.get_task(batched)
    change(task['inputs'])
    with db._cursor() as cursor:
        cursor.execute('UPDATE tasks SET inputs = ? WHERE id = ?', (json.dumps(task['inputs']), batched))
    run_queue()
    check(label, (len(calls.sent), status_of(batched)), (want, 'completed'))
check("img2img's Batch tab runs whole", getattr(runner, 'runs_whole', lambda *a: None)('img2img', {'fixed': {'mode': 5, 'n_iter': 4}}), 'batch tab')

calls_clear()
forge.checkpoints.discard('face.safetensors')
batched = batch_task()
calls.during[0] = lambda: setattr(forge, 'interrupted', True)
run_queue()
check("Forge's Interrupt during a call: the task Stopped, no call after it", (len(calls.sent), status_of(batched)),
      (1, 'stopped'))

calls_clear()
batched = batch_task()
calls.stop_flag_at = (1, 0)
run_queue()
check("Forge's stop flag set during call 2 (its first Interrupt): the task Stopped, no call 3",
      (len(calls.sent), status_of(batched)), (2, 'stopped'))
calls_clear()
batched = batch_task()
calls.stop_flag_at = (3, 0)
run_queue()
check('the same during the last call: Completed', (len(calls.sent), status_of(batched)), (4, 'completed'))
calls_clear()
batched = batch_task(prompt='a {red|blue} apple')
calls.stop_flag_at = (0, 1)
run_queue()
check("a task that runs whole, Forge's stop flag set with batches left: Stopped (Question 3)",
      (len(calls.sent), status_of(batched)), (1, 'stopped'))
calls_clear()
batched = batch_task(prompt='a {red|blue} apple')
calls.stop_flag_at = (0, 3)
run_queue()
check('the same, set during its last batch: Completed', status_of(batched), 'completed')

calls_clear()
batched = batch_task()
seen = []
calls.during[1] = lambda: seen.append({k: runner.status()['progress'].get(k) for k in ('run', 'runs', 'batch', 'batches')})
run_queue()
check("the queue's progress during call 2: run 1 of 1, batch 2 of 4", seen,
      [{'run': 1, 'runs': 1, 'batch': 2, 'batches': 4}])
check('and none once the task ends', (runner.status()['progress'].get('batch'), runner.status()['progress'].get('batches')),
      (0, 0))

# ------------------------- the task's checkpoint across a run's calls (Question 16)
calls_clear()
batched = batch_task(count=3)
run_queue()
check("Batch count 3 under other.safetensors: applied at call 1, held between calls, model.safetensors put back "
      "once after call 3: 2 changes",
      ([c['checkpoint_at_start'] for c in calls.sent], calls.changes, OPTS.data['sd_model_checkpoint']),
      (['model.safetensors', 'other.safetensors', 'other.safetensors'], 2, 'model.safetensors'))
check('and nothing is left recorded', run_record(), None)

calls_clear()
batched = batch_task(count=3, checkpoint='model.safetensors')
run_queue()
check("the task's checkpoint and modules the selected ones: nothing changed, nothing put back",
      (calls.changes, calls.put_backs), (0, []))

calls_clear()
batched = batch_task(count=1)
run_queue()
check("Batch count 1: Forge's own put-back, the selection back after it", (calls.changes, calls.put_backs,
      OPTS.data['sd_model_checkpoint']), (2, [], 'model.safetensors'))

calls_clear()
batched = batch_task(count=1)
calls.cells = 3
task = db.get_task(batched)
task['inputs']['script'] = 'X/Y/Z plot'
with db._cursor() as cursor:
    cursor.execute('UPDATE tasks SET inputs = ? WHERE id = ?', (json.dumps(task['inputs']), batched))
run_queue()
check("a task that runs whole (X/Y/Z, a process a cell): Forge puts the selection back after each cell",
      (calls.changes, OPTS.data['sd_model_checkpoint']), (6, 'model.safetensors'))

calls_clear()
OPTS.data['late_setting'] = 'mine'
calls.late_key, calls.late_from = ('late_setting', 'its'), 1
batched = batch_task(count=3)
run_queue()
check("a script's hook adds a key from call 2 on: the run handed back there, the selection put back after it, "
      "call 3 switching again", ([c['checkpoint_at_start'] for c in calls.sent], OPTS.data['sd_model_checkpoint'],
                                 OPTS.data['late_setting']),
      (['model.safetensors', 'other.safetensors', 'model.safetensors'], 'model.safetensors', 'mine'))

calls_clear()
calls.respell = True
batched = batch_task(count=3, modules_=[B_VAE])
run_queue()
check("modules Forge respells and sorts as it stores them are still the run's: the selection's put back",
      [os.path.basename(m) for m in OPTS.data['forge_additional_modules']], ['a.safetensors'])

calls_clear()
batched = batch_task(count=3)
calls.raise_at = 1
run_queue()
check("call 2 raises: model.safetensors put back, under Forge's lock; the task Failed",
      (calls.put_backs, OPTS.data['sd_model_checkpoint'], status_of(batched)),
      ([('sd_model_checkpoint', 'model.safetensors', True)], 'model.safetensors', 'failed'))

calls_clear()
batched = batch_task(count=3)
calls.during[1] = lambda: runner.stop()
run_queue()
check('Stop during call 2: put back as the task stops', (OPTS.data['sd_model_checkpoint'], status_of(batched)),
      ('model.safetensors', 'stopped'))

calls_clear()
batched = batch_task(count=3, modules_=[B_VAE])
calls.during[2] = lambda: (forge.checkpoints.discard('model.safetensors'), calls.refuse.add('sd_model_checkpoint'))
run_queue()
check('the recorded checkpoint refused at the put-back: the modules still put back, nothing left recorded',
      ([k for k, _, _ in calls.put_backs], OPTS.data['forge_additional_modules'], run_record()),
      (['sd_model_checkpoint', 'forge_additional_modules'], [A_VAE], None))

calls_clear()
batched = batch_task(count=3)
made_with = []
calls.after[0] = lambda: made_with.append(person_press())
run_queue()
check("a press of the person's own between calls 1 and 2: made with model.safetensors; call 2 sets "
      "other.safetensors again; one put-back after call 3",
      (made_with, [c['checkpoint_at_start'] for c in calls.sent], OPTS.data['sd_model_checkpoint']),
      (['model.safetensors'], ['model.safetensors', 'model.safetensors', 'other.safetensors'],
       'model.safetensors'))

calls_clear()
batched = batch_task(count=3)
made_with = []
calls.after[0] = lambda: made_with.append(person_press(pick='third.safetensors'))
run_queue()
check('the same, the dropdown set to third.safetensors before the press: the press made with it, and it left '
      'after call 3', (made_with, OPTS.data['sd_model_checkpoint']),
      (['third.safetensors'], 'third.safetensors'))

calls_clear()
OPTS.data['CLIP_stop_at_last_layers'] = 1
forge.pasted = {'CLIP_stop_at_last_layers': 2}
batched = batch_task(count=3)
run_queue()
check("CLIP skip 2 in the task's Override settings: 1 put back once, after the run",
      ([(k, v) for k, v, _ in calls.put_backs if k == 'CLIP_stop_at_last_layers'],
       OPTS.data['CLIP_stop_at_last_layers']), ([('CLIP_stop_at_last_layers', 1)], 1))

calls_clear()
OPTS.data['late_setting'] = 'mine'
calls.late_key = ('late_setting', 'its')
batched = batch_task(count=3)
between = []
calls.after_postprocess[0] = lambda: between.append(forge_host.selected_models()['checkpoint'])
run_queue()
check("a script's hook after ours adds a key: Forge's put-back on for that call and the rest - every key back, "
      "a switch at each call", (OPTS.data['late_setting'], OPTS.data['sd_model_checkpoint'], calls.changes),
      ('mine', 'model.safetensors', 6))
check('read between its on_postprocess and Forge\'s put-back: the selection', between, ['model.safetensors'])

calls_clear()
calls.face = True
batched = batch_task(count=3)
run_queue()
check("a face pass's p under the same job, its own checkpoint: it keeps Forge's put-back - its checkpoint not left, "
      "the task's held between calls", ([c['checkpoint_at_start'] for c in calls.sent],
                                         OPTS.data['sd_model_checkpoint']),
      (['model.safetensors', 'other.safetensors', 'other.safetensors'], 'model.safetensors'))

calls_clear()
getattr(forge_host, 'set_run_record', lambda r: None)({'sd_model_checkpoint': ('model.safetensors', 'other.safetensors')})
OPTS.data['sd_model_checkpoint'] = 'other.safetensors'
put_back = getattr(runner, 'put_back', lambda *a: None)
both = [threading.Thread(target=put_back), threading.Thread(target=put_back, args=(False,))]
for thread in both:
    thread.start()
for thread in both:
    thread.join(5)
check("the queue's put-back and a press's hook at once: done once", len(calls.put_backs), 1)

# --------------------------------------- the selection read during a run (Question 17)
calls_clear()
batched = batch_task(count=3)
reads = []
calls.during[1] = lambda: reads.append(('during', forge_host.selected_models()))
calls.after[0] = lambda: reads.append(('between', forge_host.selected_models()))
run_queue()
check('read during call 2 of 3, and between calls 1 and 2: the selection',
      reads, [('between', {'checkpoint': 'model.safetensors', 'modules': [A_VAE]}),
              ('during', {'checkpoint': 'model.safetensors', 'modules': [A_VAE]})])

calls_clear()
batched = batch_task(count=1)
reads = []
calls.during[0] = lambda: reads.append(forge_host.selected_models()['checkpoint'])
run_queue()
check('read during a run of one call: the selection', reads, ['model.safetensors'])

calls_clear()
batched = batch_task(count=3, modules_=[B_VAE])
reads = []
calls.during[1] = lambda: reads.append((forge_host.selected_models()['modules'], forge_host.current_modules()))
run_queue()
check("the task's own modules, read during call 2 through both reads: the selection's",
      reads, [([A_VAE], ['a.safetensors'])])

calls_clear()
batched = batch_task(count=3)
reads = []
calls.during[0] = lambda: (OPTS.data.update(sd_model_checkpoint='third.safetensors'),
                           reads.append(forge_host.selected_models()['checkpoint']))
calls.after[0] = lambda: reads.append(forge_host.selected_models()['checkpoint'])
calls.during[1] = lambda: reads.append(forge_host.selected_models()['checkpoint'])
run_queue()
check('the dropdown set to third.safetensors during call 1: read so then, between calls and during call 2, and '
      'left at the run\'s end', (reads, OPTS.data['sd_model_checkpoint']),
      (['third.safetensors'] * 3, 'third.safetensors'))

calls_clear()
batched = batch_task(count=3)
reads = []
calls.after[0] = lambda: (OPTS.data.update(forge_additional_modules=[C_VAE]),
                          reads.append(forge_host.current_modules()))
calls.during[1] = lambda: reads.append(forge_host.current_modules())
run_queue()
check("a Send's modules written between calls 1 and 2: read so before call 2 and during it, and left at the end",
      (reads, OPTS.data['forge_additional_modules']), ([['c.safetensors']] * 2, [C_VAE]))

calls_clear()
OPTS.data.pop('forge_additional_modules')
batched = batch_task(count=3, modules_=[B_VAE])
reads = []
calls.during[1] = lambda: reads.append(forge_host.selected_models()['modules'])
run_queue()
check("modules Forge's settings do not hold: no record for them, Forge's answered, nothing put back for them",
      (reads, [k for k, _, _ in calls.put_backs], OPTS.data['forge_additional_modules']),
      ([[B_VAE]], ['sd_model_checkpoint'], [B_VAE]))

calls_clear()
batched = batch_task(count=3)
run_queue()
OPTS.data['sd_model_checkpoint'] = 'other.safetensors'
check("read after the run ends, the selection then set to the task's checkpoint: that one; no record held",
      (forge_host.selected_models()['checkpoint'], run_record()), ('other.safetensors', None))
check('read with no queued run: Forge\'s options', forge_host.selected_models()['checkpoint'], 'other.safetensors')

calls_clear()
batched = batch_task(count=3)
during_press = []
calls.after[0] = lambda: person_press(pick='third.safetensors', read=lambda: during_press.append(
    (forge_host.selected_models()['checkpoint'], run_record())))
run_queue()
check("a press of the person's own between calls 1 and 2, the dropdown set to third.safetensors first: read during "
      "the press, third.safetensors and no record", during_press, [('third.safetensors', None)])

calls_clear()
batched = batch_task(count=3)
queued = []
calls.during[0] = lambda: queued.append(queue_task('queued meanwhile')[0])
run_queue()
row = db.get_task(queued[0])['checkpoints'][0]
check('the Queue press during a call: the new task takes the selected checkpoint and modules, not the running '
      "task's", (row['checkpoint'], row['modules']), ('model.safetensors', [A_VAE]))

# ------------------------------------------- Pause between two batches (#168)
# Pause during a call stops after it: the task Paused at its place, the queue
# paused; Resume carries the Paused tasks on, oldest first, at their place.
def state():
    return runner.status()['progress']['state']


def paused_now(task_id):
    return wait_until(lambda: status_of(task_id) == 'paused' and state() == 'paused', 2)


def ended():
    runner.stop()
    jobs.join(10)


calls_clear()
calls.batch_size = 2
paused_task = batch_task()
calls.during[1] = lambda: runner.pause()
runner.start()
check('168. Pause during call 2: the task Paused after it, the queue paused', paused_now(paused_task), True)
place = getattr(runner._queue, 'places', {}).get(paused_task, {})
check('168. two calls made; its place: 2 of 4 batches, seed 1004 next',
      (seeds_sent(), place.get('done'), place.get('seed')), ([(1, 1000), (1, 1002)], 2, 1004))
runner.resume()
check('168. Resume carries it on at its place: calls 3 and 4, seeds 1004 and 1006, Completed, its first seed 1000',
      (wait_until(lambda: status_of(paused_task) == 'completed'), seeds_sent()[2:],
       db.get_task(paused_task)['first_seed']), (True, [(1, 1004), (1, 1006)], 1000))
ended()

calls_clear()
first_task = batch_task('paused first')
calls.during[1] = lambda: runner.pause()
runner.start()
paused_now(first_task)
calls.during.clear()
next_task = batch_task('run next while paused')
runner.run_next([next_task])
check('168. Run next while a task is paused: its task makes every batch at once; the paused task stays Paused',
      (wait_until(lambda: status_of(next_task) == 'completed'), status_of(first_task), len(calls.sent)),
      (True, 'paused', 6))
runner.resume()
check('168. Resume carries the paused task on', wait_until(lambda: status_of(first_task) == 'completed'), True)
ended()

calls_clear()
older = batch_task('older')
calls.during[1] = lambda: runner.pause()
runner.start()
paused_now(older)
newer = batch_task('newer, run next')
calls.during[len(calls.sent) + 1] = lambda: runner.pause()
runner.run_next([newer])
two_paused = wait_until(lambda: status_of(newer) == 'paused' and status_of(older) == 'paused')
check('168. Pause in a task Run next ran while paused: two tasks Paused', two_paused, True)
waiting = batch_task('still pending')
active = [t['id'] for t in db.list_tasks(INSTALL_KEY, 'active')[0]]
check('168. Active lists the Paused tasks oldest first, before a pending one; the counts count them',
      (active[:3], runner.status()['counts'].get('paused')), ([older, newer, waiting], 2))
if not two_paused:
    ended()      # what follows waits on two paused tasks: end here, not after every wait has run out
calls.during.clear()
order = []
calls.after.update({n: (lambda: order.append(runner.status()['progress']['task_id'])) for n in range(4, 16)})
runner.resume()
wait_until(lambda: status_of(waiting) == 'completed')
check('168. Resume carries them on by task number, the older first, then the pending one',
      [t for i, t in enumerate(order) if not i or order[i - 1] != t], [older, newer, waiting])
ended()

calls_clear()
one = batch_task('one')
calls.during[1] = lambda: runner.pause()
runner.start()
paused_now(one)
two = batch_task('two')
calls.during[3] = lambda: runner.pause()
runner.run_next([two])
wait_until(lambda: status_of(two) == 'paused')
three = batch_task('three')
listed = []
calls.during[5] = lambda: (listed.append([(t['id'], t['status']) for t in db.list_tasks(INSTALL_KEY, 'active')[0]]),
                           runner.stop())
runner.run_next([three])
jobs.join(10)
check('168. while one runs, Active lists it first, then the Paused tasks oldest first',
      listed[0][:3] if listed else None, [(three, 'running'), (one, 'paused'), (two, 'paused')])
check('168. Stop with two Paused tasks and one running: all three Stopped, the queue stopped',
      ([status_of(t) for t in (one, two, three)], state()), (['stopped'] * 3, 'stopped'))

calls_clear()
alone = batch_task('stopped while paused')
calls.during[1] = lambda: runner.pause()
runner.start()
paused_now(alone)
made = len(calls.sent)
runner.stop()
jobs.join(10)
check('168. Stop while paused: no call more, the task Stopped with its first seed, the queue stopped',
      (len(calls.sent) - made, status_of(alone), db.get_task(alone)['first_seed'], state()),
      (0, 'stopped', 1000, 'stopped'))

calls_clear()
held_task = batch_task('paused while the queue waits for the person')
person_waiting = []
real_jobs, real_grace = forge_host.forge_jobs, runner.HOLD_GRACE
forge_host.forge_jobs = lambda: list(person_waiting)
runner.HOLD_GRACE = 0.2
calls.after[0] = lambda: (person_waiting.append('task(person-3)'),
                          threading.Timer(0.2, runner.pause).start(),
                          threading.Timer(0.6, person_waiting.clear).start())
runner.start()
check("168. Pause pressed while the queue waits for the person's Generate between two calls: no call more, the task "
      'Paused', (paused_now(held_task), len(calls.sent)), (True, 1))
forge_host.forge_jobs, runner.HOLD_GRACE = real_jobs, real_grace
ended()

calls_clear()
calls.batch_size, calls.strength = 2, 0.3
varied_task = batch_task('a variation seed, paused')
task = db.get_task(varied_task)
for entry in task['inputs']['scripts']['Seed']:
    if entry['id'] == 'txt2img_subseed':
        entry['value'] = 500
with db._cursor() as cursor:
    cursor.execute('UPDATE tasks SET inputs = ? WHERE id = ?', (json.dumps(task['inputs']), varied_task))
calls.during[1] = lambda: runner.pause()
runner.start()
paused_now(varied_task)
runner.resume()
wait_until(lambda: status_of(varied_task) == 'completed')
check('168. Resume with a variation seed applied: seed 1000 at every call, the variation seeds 500 to 506 in order',
      [(c['seed'], c['subseed']) for c in calls.sent], [(1000, 500), (1000, 502), (1000, 504), (1000, 506)])
ended()

calls_clear()
named_task = batch_task('one generation across a pause')
calls.during[1] = lambda: runner.pause()
runner.start()
paused_now(named_task)
runner.resume()
wait_until(lambda: status_of(named_task) == 'completed')
check("168. Resume after a pause: the rest named to the run's generation, after the batches made",
      (calls.named, calls.generations), ([None, (701, 1), (701, 2), (701, 3)], 1))
ended()

calls_clear()
whole_task = batch_task('resumed while pausing')
calls.during[1] = lambda: (runner.pause(), runner.resume())
said_from = console.said()
run_queue()
check('168. Resume while Pausing: every call made, the task never paused (guard)',
      (len(calls.sent), status_of(whole_task),
       any('paused after' in line['text'] for line in console.since(said_from)[0])), (4, 'completed', False))

calls_clear()
script_task = batch_task('a script runs whole')
task = db.get_task(script_task)
task['inputs']['script'] = 'X/Y/Z plot'
with db._cursor() as cursor:
    cursor.execute('UPDATE tasks SET inputs = ? WHERE id = ?', (json.dumps(task['inputs']), script_task))
calls.during[0] = lambda: runner.pause()
runner.start()
check('168. Pause during a task with a script: it runs whole, then the queue is paused between tasks (guard)',
      (wait_until(lambda: status_of(script_task) == 'completed' and state() == 'paused'), len(calls.sent)), (True, 1))
ended()

calls_clear()
last_task = batch_task('paused in its last batch')
calls.during[3] = lambda: runner.pause()
runner.start()
check('168. Pause during the last batch: the task Completed, then the queue paused between tasks (guard)',
      wait_until(lambda: status_of(last_task) == 'completed' and state() == 'paused'), True)
ended()

calls_clear()
kept_task = batch_task('Delete refused')
calls.during[1] = lambda: runner.pause()
runner.start()
paused_now(kept_task)
from model_manager.api import scheduler as scheduler_api   # noqa: E402
refused = scheduler_api.delete(db, [kept_task], False)
check("168. Delete of a Paused task: refused, the reason Paused", (refused.get('skipped'), status_of(kept_task)),
      ([{'id': kept_task, 'why': 'paused'}], 'paused'))
ended()

calls_clear()
left_paused = batch_task('left paused by a restart')
with db._cursor() as cursor:
    cursor.execute("UPDATE tasks SET status = 'paused' WHERE id = ?", (left_paused,))
check('168. a restart, a Paused task with no place - paused by a version before 0.96.5: Stopped at startup (#155)',
      (runner.recover(), status_of(left_paused)), (1, 'stopped'))

calls_clear()
switched = batch_task(count=3)
calls.during[0] = lambda: runner.pause()
runner.start()
paused_now(switched)
at_pause = (OPTS.data['sd_model_checkpoint'], run_record())
runner.resume()
wait_until(lambda: status_of(switched) == 'completed')
check('168. Pause during call 1 of 3: the selection put back as the task pauses; Resume\'s call sets the task\'s '
      'again; put back after call 3',
      (at_pause, [c['checkpoint_at_start'] for c in calls.sent], OPTS.data['sd_model_checkpoint']),
      (('model.safetensors', None), ['model.safetensors', 'model.safetensors', 'other.safetensors'],
       'model.safetensors'))
ended()

# ------------------------------------- the queue's state across a restart (#168)
# Kept per install in task_queue at each change; at startup a queue kept
# running or paused comes back Paused. A restart is stood in for by recover()
# with no queue running, over the same database.
def kept_state(install=INSTALL_KEY):
    return (getattr(db, 'queue_state', lambda i: None)(install) or {}).get('state')


calls_clear()
watched = batch_task('its state kept')
seen = []
calls.during[0] = lambda: seen.append(kept_state())
calls.during[1] = lambda: runner.pause()
runner.start()
paused_now(watched)
seen.append(kept_state())
calls.during[2] = lambda: (wait_until(lambda: kept_state() == 'running', 2), seen.append(kept_state()))
runner.resume()
wait_until(lambda: status_of(watched) == 'completed')
jobs.join(10)
seen.append(kept_state())
check("168. the queue's state kept at each change: Start, Pause, Resume, its end", seen,
      ['running', 'paused', 'running', 'stopped'])

calls_clear()
stopped_task = batch_task('stopped, kept')
calls.during[1] = lambda: runner.pause()
runner.start()
paused_now(stopped_task)
runner.stop()
jobs.join(10)
check('168. Stop: the state kept stopped, the paused task Stopped', (kept_state(), status_of(stopped_task)),
      ('stopped', 'stopped'))

calls_clear()
real_next = runner.Queue._next
runner.Queue._next = lambda self, db: (_ for _ in ()).throw(RuntimeError('the thread raises'))
try:
    runner.start()
    jobs.join(10)
finally:
    runner.Queue._next = real_next
check("168. the queue's thread raising: the state reads stopped", kept_state(), 'stopped')

calls_clear()
held_back = batch_task('paused, then Stop, then Run next')
calls.during[1] = lambda: runner.pause()
runner.start()
paused_now(held_back)
after_stop = batch_task('Run next right after Stop')
read_in_new = []
new_running = threading.Event()
held_end = getattr(runner.Queue, '_kept_end', None)
stopped_queue = runner._queue


def end_after_the_new_queue(self):
    if self is stopped_queue:
        new_running.wait(5)      # the old queue's end lands while the new one runs
        time.sleep(0.1)
    return held_end(self)


if held_end:
    runner.Queue._kept_end = end_after_the_new_queue
calls.during[2] = lambda: new_running.set()
calls.during[3] = lambda: (time.sleep(0.4), read_in_new.append((kept_state(), status_of(held_back))))
try:
    runner.stop()
    runner.run_next([after_stop])
    wait_until(lambda: status_of(after_stop) == 'completed')
    jobs.join(10)
finally:
    if held_end:
        runner.Queue._kept_end = held_end
    new_running.set()
check("168. Stop on a paused queue, then Run next: the new queue's state stands while it runs; the paused task "
      'Stopped at once', (read_in_new, status_of(held_back)), ([('running', 'stopped')], 'stopped'))

calls_clear()
ending_task = batch_task('the queue decides it is done')
release, blocked = threading.Event(), threading.Event()
real_end = getattr(runner.Queue, '_kept_end', None)
first_queue = []


def slow_end(self):
    if not first_queue:
        first_queue.append(self)
        blocked.set()
        release.wait(5)
    return real_end(self)


if real_end:
    runner.Queue._kept_end = slow_end
try:
    runner.start()
    blocked.wait(5)
    late_task = batch_task('Run next as the old queue ends')
    read_late = []
    calls.during[len(calls.sent)] = lambda: (release.set(), time.sleep(0.3), read_late.append(kept_state()))
    runner.run_next([late_task])
    wait_until(lambda: status_of(late_task) == 'completed')
    jobs.join(10)
finally:
    if real_end:
        runner.Queue._kept_end = real_end
    release.set()
check("168. Run next starting a queue as the old one ends: the old queue's end, landing after, leaves the new "
      "queue's state", read_late, ['running'])

calls_clear()
slow_stop = batch_task('Stop held behind a compact, then Resume')
calls.during[1] = lambda: runner.pause()
runner.start()
paused_now(slow_stop)
real_stop_queue = getattr(db, 'stop_queue', None)
if real_stop_queue:
    db.stop_queue = lambda *a, **k: (time.sleep(0.5), real_stop_queue(*a, **k))[1]
try:
    runner.stop()
    runner.resume()
    jobs.join(10)
finally:
    if real_stop_queue:
        db.stop_queue = real_stop_queue
check('168. Resume pressed after Stop, while its write waits behind a compact: the state kept stopped, no queue',
      (kept_state(), jobs.running('queue')), ('stopped', False))

calls_clear()
only_task = batch_task('Run next alone, then Start')
only_seen = []
calls.during[1] = lambda: (only_seen.append((getattr(db, 'queue_state', lambda i: None)(INSTALL_KEY) or {}).get('only')),
                           runner.start(),
                           only_seen.append((getattr(db, 'queue_state', lambda i: None)(INSTALL_KEY) or {}).get('only')))
runner.run_next([only_task])
wait_until(lambda: status_of(only_task) == 'completed')
jobs.join(10)
check('168. Start on a queue Run next started alone: the kept state no longer says alone', only_seen, [True, False])

calls_clear()
own_task, widened = batch_task('Generate for several started it'), batch_task('Run next while it runs')
alone_seen = []
calls.during[1] = lambda: (runner.run_next([widened], alone=True),
                           alone_seen.append((getattr(db, 'queue_state', lambda i: None)(INSTALL_KEY) or {}).get('alone')))
runner.run_next([own_task], alone=True)
wait_until(lambda: status_of(widened) == 'completed')
jobs.join(10)
check('168. Run next while a queue started for its own tasks runs: the kept state names both', alone_seen,
      [sorted([own_task, widened])])

calls_clear()
waiting_task = batch_task('waits for Resume after a restart')
getattr(db, 'save_queue_state', lambda *a: None)(INSTALL_KEY, 'running')
runner.recover()
time.sleep(0.5)
check('168. a restart, the queue kept running: it comes back Paused, no call until Resume',
      (jobs.running('queue'), state(), len(calls.sent), status_of(waiting_task)), (True, 'paused', 0, 'pending'))
runner.resume()
check('168. Resume: it goes on', wait_until(lambda: status_of(waiting_task) == 'completed'), True)
jobs.join(10)

calls_clear()
getattr(db, 'save_queue_state', lambda *a: None)(INSTALL_KEY, 'paused')
again = batch_task('paused kept, then Stop')
runner.recover()
wait_until(lambda: state() == 'paused')
runner.stop()
jobs.join(10)
check('168. Stop on a queue brought back Paused: the state kept stopped, its pending task untouched',
      (kept_state(), jobs.running('queue'), status_of(again)), ('stopped', False, 'pending'))

calls_clear()
idle = batch_task('a queue kept stopped')
getattr(db, 'save_queue_state', lambda *a: None)(INSTALL_KEY, 'stopped')
runner.recover()
time.sleep(0.3)
check('168. a restart, the queue kept stopped: it stays stopped (guard)', (jobs.running('queue'), status_of(idle)),
      (False, 'pending'))
if jobs.running('queue'):
    ended()      # a queue brought back by mistake would hold the suite open

calls_clear()
its_own, other_pending = batch_task('Generate for several started it'), batch_task('not its own')
getattr(db, 'save_queue_state', lambda *a: None)(INSTALL_KEY, 'running', True, [its_own])
runner.recover()
wait_until(lambda: state() == 'paused')
runner.resume()
wait_until(lambda: status_of(its_own) == 'completed')
jobs.join(10)
check('168. a restart, a queue started for its own tasks alone: Paused; once resumed, it runs those and stops',
      (status_of(its_own), status_of(other_pending), jobs.running('queue')), ('completed', 'pending', False))

calls_clear()
getattr(db, 'save_queue_state', lambda *a: None)('another-install', 'running')
getattr(db, 'save_queue_state', lambda *a: None)(INSTALL_KEY, 'stopped')
runner.recover()
check("168. another install's state row: untouched by this install's restart, and no queue started from it",
      (kept_state('another-install'), kept_state(), jobs.running('queue')), ('running', 'stopped', False))
if jobs.running('queue'):
    ended()

# ---------------------------------------------- a task's place kept (#168)
# Written on the run's row after each call another follows; a restart with the
# queue kept running or paused finds the task Paused at it.
def place_now(task_id):
    return getattr(db, 'task_place', lambda t: None)(task_id)


def set_status(task_id, status):
    with db._cursor() as cursor:
        cursor.execute('UPDATE tasks SET status = ? WHERE id = ?', (status, task_id))


def keep_at(task_id, done, seed, generation=None):
    """A place as the queue writes it after a call, with the first seed 1000 (set apart: HEAD's write takes none)."""
    db.keep_task_place(task_id, 0, done, seed, None, generation)
    with db._cursor() as cursor:
        cursor.execute('UPDATE tasks SET first_seed = COALESCE(first_seed, 1000) WHERE id = ?', (task_id,))


calls_clear()
calls.batch_size = 2
placed = batch_task('its place kept')
seen_place = []
calls.during[2] = lambda: seen_place.append((place_now(placed), db.get_task(placed)['first_seed'],
                                             len(calls.named)))
run_queue()
check('168. the place after call 2, read during call 3 - as a crash there would leave it: 2 done, seed 1004 next; '
      'the first seed written with it; calls 1 and 2 recorded by then',
      [((p or {}).get('done'), (p or {}).get('seed'), first, rec) for p, first, rec in seen_place],
      [(2, 1004, 1000, 2)])
check('168. and none once the run is finished: its row\'s place columns cleared',
      [tuple(r) for r in db._get_connection().execute(
          'SELECT done, next_seed, next_subseed, generation_id FROM task_checkpoints WHERE task_id = ?', (placed,))],
      [(None, None, None, None)])

calls_clear()
whole = batch_task('a {red|blue} apple, a task that runs whole: no place')
real_keep_whole = getattr(db, 'keep_task_place', None)
places_written = []
if real_keep_whole:
    db.keep_task_place = lambda task_id, *a: places_written.append(task_id) or real_keep_whole(task_id, *a)
try:
    run_queue()
finally:
    if real_keep_whole:
        db.keep_task_place = real_keep_whole
check('168. a task that runs whole: one call, no place ever written for it',
      (len(calls.sent), places_written, status_of(whole)), (1, [], 'completed'))

calls_clear()
failing = batch_task('a place write fails')
real_keep = getattr(db, 'keep_task_place', None)
if real_keep:
    db.keep_task_place = lambda task_id, place, done, *a: (
        (_ for _ in ()).throw(OSError('disk full')) if done == 2 else real_keep(task_id, place, done, *a))
said_from = console.said()
failed_place = []
calls.during[2] = lambda: failed_place.append((place_now(failing) or {}).get('done'))
try:
    run_queue()
finally:
    if real_keep:
        db.keep_task_place = real_keep
check('168. a place write that fails: said in the console, the queue goes on, the place stays at the last written',
      (any('could not keep its place' in l['text'] for l in console.since(said_from)[0]), status_of(failing),
       failed_place), (True, 'completed', [1]))


def restart():
    """A restart, stood in: no queue running, recover() over the same database."""
    jobs.join(5)
    if jobs.running('queue'):
        runner.stop()
        jobs.join(5)
    return runner.recover()


calls_clear()
kept_paused = batch_task('paused at a restart')
running_placed = batch_task('running with a place at a restart')
running_bare = batch_task('running with no place at a restart')
whole_running = batch_task('a {red|blue} apple, a task that runs whole, running at a restart')
for t in (kept_paused, running_placed, running_bare, whole_running):
    db.start_task(t)
set_status(kept_paused, 'paused')
keep_at(kept_paused, 2, 1002, None)
keep_at(running_placed, 1, 1001, None)
getattr(db, 'save_queue_state', lambda *a: None)(INSTALL_KEY, 'running')
restart()
check('168. a restart, the queue kept running: a Paused task stays Paused, a Running one with a place is Paused at '
      'it, one with none and one that runs whole Stopped',
      [status_of(t) for t in (kept_paused, running_placed, running_bare, whole_running)],
      ['paused', 'paused', 'stopped', 'stopped'])
check('168. the queue brought back Paused: nothing made', (state(), len(calls.sent)), ('paused', 0))
later = batch_task('Run next while one is Paused, after a restart')
runner.run_next([later])
check('168. Run next on the queue brought back paused: its task runs at once, the Paused ones wait',
      (wait_until(lambda: status_of(later) == 'completed'), status_of(kept_paused), status_of(running_placed)),
      (True, 'paused', 'paused'))
calls.sent.clear()
calls.named.clear()
runner.resume()
wait_until(lambda: status_of(running_placed) == 'completed')
check('168. Resume carries them on first, oldest first, each at its place: the first from seed 1002 after 2 batches, '
      'the second from 1001 after 1; each first seed kept',
      ([(c['n_iter'], c['seed']) for c in calls.sent][:5],
       db.get_task(kept_paused)['first_seed'], db.get_task(running_placed)['first_seed']),
      ([(1, 1002), (1, 1003), (1, 1001), (1, 1002), (1, 1003)], 1000, 1000))
jobs.join(10)

calls_clear()
named_after = batch_task('its generation kept across a restart')
db.start_task(named_after)
set_status(named_after, 'paused')
keep_at(named_after, 2, 1002, 777)
getattr(db, 'save_queue_state', lambda *a: None)(INSTALL_KEY, 'paused')
restart()
runner.resume()
wait_until(lambda: status_of(named_after) == 'completed')
check("168. Resume after a restart: the rest named to the place's generation, after the batches made",
      calls.named, [(777, 2), (777, 3)])
jobs.join(10)

calls_clear()
stopped_kept = batch_task('a queue kept stopped')
db.start_task(stopped_kept)
set_status(stopped_kept, 'paused')
keep_at(stopped_kept, 2, 1002, None)
getattr(db, 'save_queue_state', lambda *a: None)(INSTALL_KEY, 'stopped')
restart()
check('168. a restart, the queue kept stopped: a Paused task with a place Stopped, its place cleared',
      (status_of(stopped_kept), jobs.running('queue'), place_now(stopped_kept),
       db._get_connection().execute('SELECT done FROM task_checkpoints WHERE task_id = ?',
                                    (stopped_kept,)).fetchone()[0]), ('stopped', False, None, None))

calls_clear()
found_paused = batch_task('found Paused at startup, then Stop')
db.start_task(found_paused)
set_status(found_paused, 'paused')
keep_at(found_paused, 2, 1002, None)
getattr(db, 'save_queue_state', lambda *a: None)(INSTALL_KEY, 'paused')
restart()
runner.stop()
jobs.join(10)
check('168. Stop on a queue brought back Paused: the Paused task it found Stopped, the state stopped',
      (status_of(found_paused), kept_state()), ('stopped', 'stopped'))
check('168. and its row ended Stopped, its place cleared', [tuple(r) for r in db._get_connection().execute(
    'SELECT status, done, next_seed, generation_id FROM task_checkpoints WHERE task_id = ?', (found_paused,))],
      [('stopped', None, None, None)])

calls_clear()
gone_script = batch_task('its script is gone since the restart')
task = db.get_task(gone_script)
task['inputs']['script'] = 'An extension that is gone'
with db._cursor() as cursor:
    cursor.execute('UPDATE tasks SET inputs = ? WHERE id = ?', (json.dumps(task['inputs']), gone_script))
db.start_task(gone_script)
set_status(gone_script, 'paused')
keep_at(gone_script, 2, 1002, None)
getattr(db, 'save_queue_state', lambda *a: None)(INSTALL_KEY, 'paused')
restart()
resume_queue = getattr(runner, 'resume_queue', lambda force=False: {'acted': runner.resume(), 'missing': []})
asked = resume_queue()
time.sleep(0.3)
check('168. Resume with a Paused task whose script is gone: answered missing, nothing runs',
      ([m['task'] for m in asked.get('missing', [])], len(calls.sent), status_of(gone_script)),
      ([gone_script], 0, 'paused'))
resume_queue(True)
check('168. asked again, forced, it carries it on', wait_until(lambda: status_of(gone_script) == 'completed'), True)
jobs.join(10)

calls_clear()
pending_gone = batch_task('pending, its script gone since the restart')
task = db.get_task(pending_gone)
task['inputs']['script'] = 'An extension that is gone'
with db._cursor() as cursor:
    cursor.execute('UPDATE tasks SET inputs = ? WHERE id = ?', (json.dumps(task['inputs']), pending_gone))
getattr(db, 'save_queue_state', lambda *a: None)(INSTALL_KEY, 'running')
restart()
asked = resume_queue()
time.sleep(0.3)
check('168. the first Resume of a queue a restart brought back asks about its pending tasks too, as Start does',
      ([m['task'] for m in asked.get('missing', [])], len(calls.sent), status_of(pending_gone)),
      ([pending_gone], 0, 'pending'))
resume_queue(True)
wait_until(lambda: status_of(pending_gone) == 'completed')
jobs.join(10)

# ------------------------- a task of several checkpoints, a batch a call (#168)
def several_batches(prompt, seed=1000, count=2, checkpoints=('other.safetensors', 'third.safetensors')):
    """A task of several checkpoints, no script, Batch count `count`: each run made a batch a call."""
    task_id, _ = queue_task(prompt, seed=seed, script_index=0,
                            checkpoints=[{'checkpoint': c, 'modules': [A_VAE]} for c in checkpoints])
    task = db.get_task(task_id)
    task['inputs']['fixed']['n_iter'] = count
    with db._cursor() as cursor:
        cursor.execute('UPDATE tasks SET inputs = ? WHERE id = ?', (json.dumps(task['inputs']), task_id))
    return task_id


def statuses(task_id):
    return [r['status'] for r in db.get_task(task_id)['checkpoints']]


def rows_of(task_id):
    return [tuple(r) for r in db._get_connection().execute(
        'SELECT status, done, next_seed FROM task_checkpoints WHERE task_id = ? ORDER BY place', (task_id,))]


calls_clear()
two_runs = several_batches('two checkpoints, two batches each')
run_queue()
check('168. a task of two checkpoints, Batch count 2 each: each run a batch a call, each from the seed',
      [(c['checkpoint_at_start'] if i % 2 else None, c['n_iter'], c['seed']) for i, c in enumerate(calls.sent)],
      [(None, 1, 1000), ('other.safetensors', 1, 1001), (None, 1, 1000), ('third.safetensors', 1, 1001)])
check("168. each run one generation: its second call's batch named to the run's first",
      calls.named, [None, (701, 1), None, (702, 1)])
check('168. the task and both rows completed, no place left', (status_of(two_runs), rows_of(two_runs)),
      ('completed', [('completed', None, None), ('completed', None, None)]))
check('168. the selection put back after each run, under the lock; run 2 set its own',
      ([(k, v, locked) for k, v, locked in calls.put_backs if k == 'sd_model_checkpoint'],
       [c['checkpoint_at_start'] for c in calls.sent], OPTS.data['sd_model_checkpoint']),
      ([('sd_model_checkpoint', 'model.safetensors', True)] * 2,
       ['model.safetensors', 'other.safetensors', 'model.safetensors', 'third.safetensors'], 'model.safetensors'))

calls_clear()
drawn_task = several_batches('two checkpoints, seed -1', seed=-1)
kept_rows = []
calls.during[0] = lambda: kept_rows.append(rows_of(drawn_task))
run_queue()
first_seeds = [c['seed'] for c in calls.sent[0:3:2]] + [None] * (2 - len(calls.sent[0:3:2]))
check('168. seed -1: drawn once, both runs start from it, each run\'s calls count up',
      ([c['seed'] for c in calls.sent], first_seeds[0] == first_seeds[1], first_seeds[0] != -1),
      ([first_seeds[0], first_seeds[0] + 1, first_seeds[0], first_seeds[0] + 1], True, True))
check('168. the draw kept on every run not begun as the task starts, none done',
      kept_rows, [[(None, None, str(first_seeds[0])), (None, None, str(first_seeds[0]))]])

calls_clear()
stopped_early = several_batches('stopped in run 1, seed -1', seed=-1)
calls.during[0] = lambda: runner.stop()
run_queue()
check("168. Stop in run 1: the task Stopped, run 2 never begun keeps no drawn seed",
      (status_of(stopped_early), rows_of(stopped_early)), ('stopped', [('stopped', None, None), (None, None, None)]))

calls_clear()
in_run = several_batches('paused in run 1 of 2', count=3)
calls.during[0] = lambda: runner.pause()
runner.start()
paused_now(in_run)
check("168. Pause in run 1 of 2: one call, the task Paused, run 1's row unfinished at its place",
      (len(calls.sent), rows_of(in_run)), (1, [(None, 1, '1001'), (None, None, '1000')]))
runner.resume()
wait_until(lambda: status_of(in_run) == 'completed')
check("168. Resume: run 1's rest - the selection put back at the Pause - then run 2 from the seed, each one generation",
      ([(c['checkpoint_at_start'] if i not in (0, 3) else None, c['seed']) for i, c in enumerate(calls.sent)],
       calls.named),
      ([(None, 1000), ('model.safetensors', 1001), ('other.safetensors', 1002),
        (None, 1000), ('third.safetensors', 1001), ('third.safetensors', 1002)],
       [None, (701, 1), (701, 2), None, (702, 1), (702, 2)]))
check('168. and both rows completed', rows_of(in_run), [('completed', None, None), ('completed', None, None)])
ended()

calls_clear()
between = several_batches('paused between runs')
calls.during[1] = lambda: runner.pause()
runner.start()
paused_now(between)
check('168. Pause in run 1\'s last batch: run 1 completed, the task Paused before run 2, its place none done',
      (len(calls.sent), rows_of(between)), (2, [('completed', None, None), (None, 0, '1000')]))
runner.resume()
wait_until(lambda: status_of(between) == 'completed')
check('168. Resume: run 2, a batch a call from the seed', [(c['n_iter'], c['seed']) for c in calls.sent[2:]],
      [(1, 1000), (1, 1001)])
ended()

calls_clear()
restarted = several_batches('two checkpoints, seed -1, paused in run 1, restarted', seed=-1)
# As a restart leaves it: run 1 paused after its batch 1, the draw (4321) kept on run 2.
db.start_task(restarted)
set_status(restarted, 'paused')
keep_at(restarted, 1, 4322)
getattr(db, 'keep_drawn_seeds', lambda *a: None)(restarted, 4321, None)
getattr(db, 'save_queue_state', lambda *a: None)(INSTALL_KEY, 'paused')
restart()
check('168. a restart with a task of two checkpoints paused in run 1: Paused, at its place',
      (status_of(restarted), state()), ('paused', 'paused'))
runner.resume()
wait_until(lambda: status_of(restarted) == 'completed')
check("168. Resume after the restart: run 1's rest at its place, then run 2 from the draw kept, not a new one",
      [(c['checkpoint_at_start'], c['seed']) for c in calls.sent][1:] + [calls.sent[0]['seed']],
      [('model.safetensors', 4321), ('third.safetensors', 4322), 4322])
jobs.join(10)

calls_clear()
gone_run = several_batches('paused in run 1, its checkpoint gone by Resume', count=3)
calls.during[0] = lambda: runner.pause()
runner.start()
paused_now(gone_run)
forge.checkpoints.discard('other.safetensors')
runner.resume()
wait_until(lambda: status_of(gone_run) == 'failed')
jobs.join(10)
check("168. paused in run 1, its checkpoint gone by Resume: run 1 Failed, run 2 from its first batch, a generation "
      "of its own",
      ([c['seed'] for c in calls.sent], calls.named, statuses(gone_run)),
      ([1000, 1000, 1001, 1002], [None, None, (702, 1), (702, 2)], ['failed', 'completed']))
forge.checkpoints.add('other.safetensors')
ended()

calls_clear()
in_run2 = several_batches('paused in run 2 of 2', count=3)
calls.during[3] = lambda: runner.pause()
runner.start()
paused_now(in_run2)
runner.resume()
wait_until(lambda: status_of(in_run2) == 'completed')
check("168. Pause in run 2 of 2, Resume: run 2's rest only, into run 2's generation",
      ([c['seed'] for c in calls.sent], calls.named),
      ([1000, 1001, 1002, 1000, 1001, 1002], [None, (701, 1), (701, 2), None, (702, 1), (702, 2)]))
ended()

calls_clear()
failed_first = several_batches('run 1 fails, then a Pause before run 2')
calls.during[1] = lambda: runner.pause()
calls.raise_at = 1
runner.start()
paused_now(failed_first)
calls.raise_at = None
runner.resume()
wait_until(lambda: status_of(failed_first) == 'failed')
check('168. run 1 failed before the Pause: once run 2 is made, the task ends Failed, naming run 1',
      (status_of(failed_first), db.get_task(failed_first)['error'], statuses(failed_first)),
      ('failed', '1 of 2 failed: other.safetensors: RuntimeError: boom', ['failed', 'completed']))
ended()

calls_clear()
held_pause = several_batches('a Pause while the queue holds between runs')
real_jobs, real_grace = forge_host.forge_jobs, runner.HOLD_GRACE
forge_host.forge_jobs = lambda: ['task(person-between)'] if len(calls.sent) >= 2 else []
runner.HOLD_GRACE = 0.3
calls.during[1] = lambda: runner.pause()
try:
    runner.start()
    check('168. Pause pressed while the queue waits for your own Generate between runs: paused before run 2 at once',
          (paused_now(held_pause), len(calls.sent)), (True, 2))
finally:
    forge_host.forge_jobs, runner.HOLD_GRACE = real_jobs, real_grace
ended()

calls_clear()
picked_between = several_batches('the dropdown changed while the queue waits between runs',
                                 checkpoints=('other.safetensors', 'face.safetensors'))
real_jobs = forge_host.forge_jobs
picked = []


def pick_between():
    # As the queue waits between runs - run 1 put back - the person picks a checkpoint.
    if len(calls.sent) == 2 and not picked:
        picked.append(OPTS.data['sd_model_checkpoint'])
        OPTS.data['sd_model_checkpoint'] = 'third.safetensors'
    return []


forge_host.forge_jobs = pick_between
read_run2 = []
calls.during[2] = lambda: read_run2.append(forge_host.selected_models()['checkpoint'])
try:
    run_queue()
finally:
    forge_host.forge_jobs = real_jobs
check('168. the dropdown set to third.safetensors while the queue waits between runs: read during run 2, and left '
      'at the end',
      (picked, read_run2, OPTS.data['sd_model_checkpoint']),
      (['model.safetensors'], ['third.safetensors'], 'third.safetensors'))

# --------------------------------------- Run next's order across a restart (#168)
def tasks_run():
    """The tasks of the calls sent, in the order each first ran."""
    seen = []
    for c in calls.sent:
        task_id = runner.queued_task(c['job'])
        if task_id not in seen:
            seen.append(task_id)
    return seen


calls_clear()
held_up = batch_task('running as Run next is asked twice')
queued_a, queued_b, queued_c = batch_task('A'), batch_task('B'), batch_task('C')
calls.during[0] = lambda: (runner.run_next([queued_c]), runner.run_next([queued_b]), runner.stop())
run_queue()
check("168. Run next's order kept as asked, C then B, as the queue stops",
      (runner.first(), getattr(db, 'run_next_order', lambda i: [])(INSTALL_KEY)),
      ([queued_c, queued_b], [queued_c, queued_b]))
# A restart: the process's memory gone, the queue kept paused.
with runner._first_lock:
    runner._first.clear()
    runner._go.clear()
getattr(db, 'save_queue_state', lambda *a: None)(INSTALL_KEY, 'paused')
calls.sent.clear()
calls.during.clear()
restart()
check("168. Run next's order across a restart: read back as asked; Active lists it so; nothing made until Resume",
      (runner.first(), [t['id'] for t in db.list_tasks(INSTALL_KEY, 'active', first=runner.first())[0]],
       len(calls.sent)), ([queued_c, queued_b], [queued_c, queued_b, queued_a], 0))
runner.resume()
wait_until(lambda: status_of(queued_a) == 'completed')
jobs.join(10)
check('168. Resume runs them in that order, then the rest', tasks_run(), [queued_c, queued_b, queued_a])
check("168. and each start took its place on its row: none kept",
      [db._get_connection().execute('SELECT run_next FROM tasks WHERE id = ?', (t,)).fetchone()[0]
       for t in (queued_c, queued_b)], [None, None])

calls_clear()
behind = batch_task('Run next, its order write held as behind a compact')
real_set_run_next = getattr(db, 'set_run_next', None)
entered, let_go = threading.Event(), threading.Event()
if real_set_run_next:
    db.set_run_next = lambda install, ids: (entered.set(), let_go.wait(5), real_set_run_next(install, ids))
asking = threading.Thread(target=lambda: runner.run_next([behind]))
asking.start()
try:
    entered.wait(5)
    started = time.time()
    listed = runner.first()
    took = time.time() - started
finally:
    let_go.set()
    asking.join(10)
    if real_set_run_next:
        db.set_run_next = real_set_run_next
check("168. Run next's order write held: the page's list of Run next's tasks answers meanwhile, the lock let go",
      (entered.is_set(), listed, took < 0.5), (True, [behind], True))
wait_until(lambda: status_of(behind) == 'completed')
jobs.join(10)

# Two Run next presses, the first numbered first but reaching the write last:
# its older list is dropped - the order kept names both.
calls_clear()
running_long = batch_task('running while Run next is pressed twice')
later_one, later_two = batch_task('pressed first'), batch_task('pressed second')
real_write_order = getattr(runner, '_write_order', None)
first_in, first_go = threading.Event(), threading.Event()


def held_first(numbered):
    if numbered and later_one in numbered[1] and later_two not in numbered[1] and not first_in.is_set():
        first_in.set()
        first_go.wait(5)
    real_write_order(numbered)


kept_both = []


def two_presses():
    pressing = threading.Thread(target=lambda: runner.run_next([later_one]))
    pressing.start()
    first_in.wait(5)
    runner.run_next([later_two])
    first_go.set()
    pressing.join(10)
    kept_both.append(getattr(db, 'run_next_order', lambda install: [])(INSTALL_KEY))
    runner.stop()


if real_write_order:
    runner._write_order = held_first
calls.during[0] = two_presses
try:
    run_queue()
finally:
    first_go.set()
    if real_write_order:
        runner._write_order = real_write_order
check("168. two Run next presses, the first one's write landing last: the older list dropped, both kept in order",
      (first_in.is_set(), kept_both), (True, [[later_one, later_two]]))

# ---------------------------------- why a run is made in one call, said (#168)
calls_clear()
drawn_whole = batch_task('a {red|blue} apple: why it runs whole is said')
split_one = batch_task('one that can stop between batches')
whys = []
calls.during[0] = lambda: whys.append(runner.status()['progress'].get('whole'))
calls.during[1] = lambda: whys.append(runner.status()['progress'].get('whole'))
run_queue()
check("168. the queue's progress says why a run is made in one call - none for one made a batch a call - and "
      "none once the task ends",
      (whys, runner.status()['progress'].get('whole', 'absent')), (['drawn prompt', None], None))
calls_clear()
batch_task('a {red|blue} pear, a task made whole, run last')
run_queue()
check('168. and none once a task made whole ends, run last', runner.status()['progress'].get('whole', 'absent'), None)

# Paused: the run's Pause mark goes with the state's change, never before it -
# read between, a task just paused read as one Run next runs while paused.
calls_clear()
gap_task = batch_task('read as it pauses')
real_pause_task = db.pause_task
read_in_gap = []
db.pause_task = lambda task_id, first_seed=None: (
    read_in_gap.append((runner.status()['progress']['state'], runner.status()['progress']['run_pausing'])),
    real_pause_task(task_id, first_seed))[1]
calls.during[1] = lambda: runner.pause()
try:
    runner.start()
    paused_now(gap_task)
finally:
    db.pause_task = real_pause_task
check('168. read as the task pauses, before its state turns Paused: still Pausing, its Pause mark kept',
      read_in_gap, [('pausing', True)])
ended()

# What the rest of the suite stands on, put back.
modules.shared.opts = kept_opts
for name, value in saved_host.items():
    if value is None:
        delattr(forge_host, name)
    else:
        setattr(forge_host, name, value)
own.fn, SUBSEED.elem_id, SEED.value = saved_fn, saved_sub_id, saved_seed_value
forge.checkpoints = {'model.safetensors', 'other.safetensors'}
forge.modules = [VAE]
drop_record()

# ------------------------------------------------------------ Load to UI
from model_manager.scheduler import load                 # noqa: E402

clear()
loaded, sent = queue_task('to load', unit=Unit(enabled=True, weight=0.7))
SKIP = object()
values, skipped, notes = load.task_values('txt2img', loaded, skip=SKIP)
# Generate's inputs but the first: prompt, negative, batch count, then the scripts'.
check("Load to UI hands each of Generate's inputs but the first its value",
      (values[:3], values[4:6], values[8]), (sent[1:4], sent[5:7], sent[9]))
check('an index as its choice, not its number', (values[3], values[7]), ('X/Y/Z plot', 'Seed'))
check("a state - ControlNet's units - keeps what is on screen, and is named",
      (values[6] is SKIP, skipped, notes), (True, ['ControlNet: 0'], []))
plain, _ = queue_task('units left off', unit=Unit(mode='Balanced'))
check("a state at its default keeps what is on screen, and is not named",
      load.task_values('txt2img', plain, skip=SKIP)[1:], ([], []))
SEED.postprocess = lambda value: (_ for _ in ()).throw(ValueError('not a seed'))
values, skipped, _ = load.task_values('txt2img', loaded, skip=SKIP)
del SEED.postprocess
check('a value its control does not take is skipped too', (values[4] is SKIP, skipped),
      (True, ['Seed: Seed', 'ControlNet: 0']))

theirs = db.add_task({'install': 'another-install', 'mode': 'txt2img', 'inputs': {'fixed': {}}})
other_tab = db.add_task({'install': INSTALL_KEY, 'mode': 'img2img', 'inputs': {'fixed': {}}})
for task_id, why in ((theirs, 'No task #%d in this WebUI' % theirs), (other_tab, 'Task #%d is an img2img task' % other_tab)):
    try:
        load.task_values('txt2img', task_id)
        raised = None
    except replay.TaskError as e:
        raised = str(e)
    check('only this install\'s tasks of this tab are loaded', raised, why)

import gradio as gr                                      # noqa: E402
answered = load._loader('txt2img', list(range(9)))(json.dumps({'task': loaded, 'nonce': 'n1'}))
check('the hidden button answers every output, and its own nonce, with what it skipped',
      (len(answered), answered[0], json.loads(answered[-1])),
      (10, 'to load', {'nonce': 'n1', 'task': loaded, 'skipped': ['ControlNet: 0'], 'notes': []}))
failed_load = load._loader('txt2img', list(range(9)))(json.dumps({'task': theirs, 'nonce': 'n2'}))
check('a task it cannot load changes nothing, and says why',
      (failed_load[:9] == [gr.update()] * 9, json.loads(failed_load[-1])),
      (True, {'nonce': 'n2', 'task': theirs, 'error': 'No task #%d in this WebUI' % theirs}))

# ------------------------------------- a task of several checkpoints (#400)
from model_manager.scheduler import tasks as task_rows   # noqa: E402

OTHER_VAE = os.path.join(WORK, 'models', 'VAE', 'other_vae.safetensors')
forge.checkpoints.add('third.safetensors')
forge.modules = [VAE, OTHER_VAE]
ROWS = [{'checkpoint': 'model.safetensors', 'modules': [VAE]},
        {'checkpoint': 'other.safetensors', 'modules': [OTHER_VAE], 'settings': {'usual': {'steps': 30}}},
        {'checkpoint': 'third.safetensors', 'modules': [], 'settings': {'another_family': True}}]
AT_SEED = own.inputs.index(SEED) - 1     # Generate's function is sent every input but the first


def several(prompt, seed=-1):
    return queue_task(prompt, seed=seed, checkpoints=ROWS)[0]


def statuses(task_id):
    return [r['status'] for r in db.get_task(task_id)['checkpoints']]


clear()
three = several('three checkpoints')
given = []
real_for_run = load.for_run
runner.load.for_run = lambda tab, named, settings: (given.append((id(named), settings)), real_for_run(tab, named, settings))[1]
run_queue()
runner.load.for_run = real_for_run
check("each run is given its own row's settings, from one copy of the task's inputs",
      ([settings for _, settings in given], len({named for named, _ in given})),
      ([None, {'usual': {'steps': 30}}, {'another_family': True}], 1))
check('a task of three checkpoints runs Generate three times, each run given its own checkpoint and VAE',
      [c['overrides'] for c in forge.calls],
      [{'sd_model_checkpoint': 'model.safetensors', 'forge_additional_modules': [VAE]},
       {'sd_model_checkpoint': 'other.safetensors', 'forge_additional_modules': [OTHER_VAE]},
       {'sd_model_checkpoint': 'third.safetensors', 'forge_additional_modules': []}])
check("each under an id of its own that names the task, so the recorder links every image to it",
      (ran(), len({c['job'] for c in forge.calls})), ([three] * 3, 3))
check('a seed of -1 is drawn once, and every run has it',
      (len({c['values'][AT_SEED] for c in forge.calls}), forge.calls[0]['values'][AT_SEED] != -1), (1, True))
check('the task completes, each row too, its first seed the first run\'s',
      (status_of(three), statuses(three), db.get_task(three)['first_seed']),
      ('completed', ['completed'] * 3, 1001))
check('the task itself keeps -1, for a Retry to draw again',
      db.get_task(three)['inputs']['scripts']['Seed'][0]['value'], -1)
check("and the queue's progress no longer names a run", (runner.status()['progress']['run'],
                                                         runner.status()['progress']['runs']), (0, 0))

clear()
boxed = several('an empty seed box', seed='')
run_queue()
seeds = {c['values'][AT_SEED] for c in forge.calls}
check("an empty seed box is drawn once too, kept as text as the box sends it",
      (len(seeds), all(isinstance(v, str) and v.isdigit() for v in seeds)), (1, True))

clear()
again = several('retried')
run_queue()
copy_id = db.add_task(task_rows.retried(db.get_task(again), 'random'))
forge.calls.clear()
run_queue()
check('Retry with a random seed of a task of three: one seed across its three runs',
      (len(forge.calls), len({c['values'][AT_SEED] for c in forge.calls})), (3, 1))

clear()
two_gone = several('rows 1 and 3 gone')
forge.checkpoints.difference_update({'model.safetensors', 'third.safetensors'})
run_queue()
forge.checkpoints.update({'model.safetensors', 'third.safetensors'})
check('two runs failing are each named, the error once each',
      db.get_task(two_gone)['error'],
      '2 of 3 failed: The checkpoint is not in this WebUI: model.safetensors; '
      'The checkpoint is not in this WebUI: third.safetensors')

clear()
gone = several('row 2 gone')
forge.checkpoints.discard('other.safetensors')
run_queue()
forge.checkpoints.add('other.safetensors')
check("row 2's checkpoint gone: rows 1 and 3 run", [c['overrides']['sd_model_checkpoint'] for c in forge.calls],
      ['model.safetensors', 'third.safetensors'])
check('the task ends Failed, its error naming row 2', (status_of(gone), db.get_task(gone)['error']),
      ('failed', '1 of 3 failed: The checkpoint is not in this WebUI: other.safetensors'))
check('each row as its run ended', statuses(gone), ['completed', 'failed', 'completed'])

# A row's modules and settings are for its own model family: a script's
# checkpoint does not take its place (#393).
clear()
several('a script picks its checkpoint in each run')
forge.images = [{'override': {'sd_model_checkpoint': 'third.safetensors'}, 'loading': {'chosen': 'third.safetensors'}}]
run_queue()
check("in a task of several checkpoints each run keeps its row's checkpoint, whatever a script picks",
      [c['overrides']['sd_model_checkpoint'] for c in forge.calls],
      ['model.safetensors', 'other.safetensors', 'third.safetensors'])
# An override naming the selected checkpoint changes nothing in Forge, so
# loading parameters a script set stay: each row's checkpoint is handed to
# Forge to load (#393).
check("and each row's checkpoint is handed to Forge to load",
      forge.load_asked, ['model.safetensors', 'other.safetensors', 'third.safetensors'])

# Neo's X/Y/Z with a Checkpoint name axis sets only the loading parameters;
# a cell naming the selected checkpoint looks as Forge's own put-back after
# an image leaves them. The axis, noted as the run began, tells them apart.
clear()
queue_task('an X/Y/Z Checkpoint name axis, a cell naming the selection')
forge.axis = True
forge.images = [{'loading': {'chosen': 'other.safetensors'}}, {'loading': {'selected': 'delta.safetensors'}}]
run_queue()
check("with a Checkpoint name axis, a cell naming the selected checkpoint keeps it",
      [image['sd_model_checkpoint'] for image in forge.calls[0]['images']],
      ['other.safetensors', 'delta.safetensors'])
check("and each image hands Forge the checkpoint it was given, the script's, to load",
      forge.load_asked, ['other.safetensors', 'delta.safetensors'])

clear()
queue_task('no axis, loading parameters naming the selection')
forge.images = [{}, {'loading': {'selected': 'delta.safetensors'}}]
run_queue()
check("with no such axis, loading parameters naming the selection are no script's choice",
      [image['sd_model_checkpoint'] for image in forge.calls[0]['images']],
      ['model.safetensors', 'model.safetensors'])

clear()
queue_task('a plain task')
forge.loading = {'chosen': 'other.safetensors'}
forge.images = [{}, {}]
run_queue()
check("a task of one checkpoint hands Forge the checkpoint each image was given, to load",
      forge.load_asked, ['model.safetensors', 'model.safetensors'])

clear()
stopped = several('stopped in run 2')
forge.plan = ['ok', 'running']
runner.start()
check('run 2 starts', wait_until(lambda: forge.waiting.is_set() and len(forge.calls) == 2), True)
runner.stop()
check('Stop interrupts run 2, the one going', forge.interrupts, [forge.calls[1]['job']])
forge.release.set()
jobs.join(10)
check('run 3 never starts, and the task ends Stopped', (len(forge.calls), status_of(stopped)), (2, 'stopped'))
check("run 1's row completed, run 2's stopped, run 3's never reached", statuses(stopped),
      ['completed', 'stopped', None])

clear()
interrupted = several('interrupted in run 2')
next_one, _ = queue_task('next')
forge.plan = ['ok', 'interrupt']
run_queue()
check("Forge's own Interrupt in run 2 ends the task Stopped, run 3 not run",
      (status_of(interrupted), statuses(interrupted)), ('stopped', ['completed', 'stopped', None]))
check('and the queue goes on to the next task', status_of(next_one), 'completed')

clear()
held_between = several('held between runs')
real_jobs, real_grace = forge_host.forge_jobs, runner.HOLD_GRACE
forge_jobs_now = []
forge_host.forge_jobs = lambda: list(forge_jobs_now)
runner.HOLD_GRACE = 0.3
forge.plan = ['running']
runner.start()
forge.waiting.wait(5)
forge_jobs_now[:] = ['task(person-2)']
forge.release.set()
time.sleep(0.6)
check("the person's own Generate waiting as run 1 ends: run 2 waits for it",
      (len(forge.calls), runner.status()['progress']['holding'], runner.status()['progress']['run']), (1, True, 1))
forge_jobs_now[:] = []
check('then runs 2 and 3 run', wait_until(lambda: status_of(held_between) == 'completed'), True)
jobs.join(10)

clear()
stopped_waiting = several('stopped while run 2 waits')
forge.plan = ['running']
runner.start()
forge.waiting.wait(5)
forge_jobs_now[:] = ['task(person-3)']
forge.release.set()
check('run 2 waits for the person', wait_until(lambda: runner.status()['progress']['holding']), True)
runner.stop()
jobs.join(10)
forge_jobs_now[:] = []
check('Stop while run 2 waits: no other run, the task ends Stopped, not Completed',
      (len(forge.calls), status_of(stopped_waiting), statuses(stopped_waiting)),
      (1, 'stopped', ['completed', None, None]))
forge_host.forge_jobs, runner.HOLD_GRACE = real_jobs, real_grace

clear()
paused = several('paused in run 1')
after_pause, _ = queue_task('after the pause')
forge.plan = ['running']
runner.start()
forge.waiting.wait(5)
runner.pause()
forge.release.set()
check('Pause during a task of three: the queue pauses', wait_until(lambda: runner.status()['progress']['state'] == 'paused'),
      True)
check('168. the task paused before run 2, the next not started (each run of one batch)',
      (len(forge.calls), status_of(paused), statuses(paused), status_of(after_pause)),
      (1, 'paused', ['completed', None, None], 'pending'))
runner.resume()
jobs.join(10)

# The variation seed of a task of several, as fixed_seeds draws it (#400):
# drawn once where its strength is above 0, left alone where it is 0.
SEEDED = {'fixed': {}, 'scripts': {'Seed': [{'id': 'txt2img_seed', 'value': 5},
                                            {'id': 'txt2img_subseed', 'value': -1},
                                            {'id': 'txt2img_subseed_strength', 'value': 0.5}]}}
varied = runner.fixed_seeds('txt2img', SEEDED)['scripts']['Seed']
check('a variation seed of -1 with a strength above 0 is drawn; a seed set stays',
      (varied[0]['value'], varied[1]['value'] != -1, SEEDED['scripts']['Seed'][1]['value']), (5, True, -1))
SEEDED['scripts']['Seed'][2]['value'] = 0
check('with a strength of 0 the variation seed stays -1',
      runner.fixed_seeds('txt2img', SEEDED)['scripts']['Seed'][1]['value'], -1)

# A run's inputs as its row takes them (#400): its usual settings, Hires fix
# following what they set and no more; another family's run Hires fix's
# checkpoint "Use same" and the refiner off; a run of the selected one's family
# picked for its own needs (#464) Hires fix's VAE / text encoders "Use same"
# alone. The press itself is never changed.
PRESS = {'fixed': {'prompt': 'p', 'cfg_scale': 7.0, 'distilled_cfg_scale': 3.5, 'hr_cfg': 6.0, 'hr_distilled_cfg': 3.0,
                   'hr_sampler_name': 'Euler', 'hr_scheduler': 'Karras', 'hr_checkpoint_name': 'hires.safetensors',
                   'hr_additional_modules': ['sdxl_vae.safetensors']},
         'scripts': {'Sampler': [{'id': 'txt2img_sampling', 'value': 'Euler a'},
                                 {'id': 'txt2img_scheduler', 'value': 'Karras'},
                                 {'id': 'txt2img_steps', 'value': 20}],
                     'Refiner': [{'id': 'txt2img_enable', 'value': True}]}}


def hires(named):
    f = named['fixed']
    return (f['hr_sampler_name'], f['hr_scheduler'], f['hr_cfg'], f['hr_distilled_cfg'], f['hr_checkpoint_name'],
            named['scripts']['Refiner'][0]['value'])


every = load.for_run('txt2img', PRESS, {'usual': {'sampler': 'DPM++ 2M', 'schedule_type': 'Simple', 'cfg': 4,
                                                  'distilled_cfg': 2.5}})
check("a run takes its usual settings, Hires fix following: its sampler and schedule type Use same, its CFG the run's",
      (every['fixed']['cfg_scale'], hires(every)),
      (4, ('Use same sampler', 'Use same scheduler', 4, 2.5, 'hires.safetensors', True)))
some = load.for_run('txt2img', PRESS, {'usual': {'steps': 30}})
check('a Hires setting the usual ones leave alone stays as pressed', hires(some),
      ('Euler', 'Karras', 6.0, 3.0, 'hires.safetensors', True))
check('a usual Shift goes to Hires fix\'s one slider for either',
      load.for_run('txt2img', PRESS, {'usual': {'shift': 6}})['fixed']['hr_distilled_cfg'], 6)
other = load.for_run('txt2img', PRESS, {'another_family': True})
check("another family's run: Hires fix's checkpoint Use same and the refiner off, the rest as pressed",
      hires(other), ('Euler', 'Karras', 6.0, 3.0, 'Use same checkpoint', False))
own = load.for_run('txt2img', PRESS, {'own_modules': True})
check("464.16 a row of the selected one's family picked for its own needs: Hires fix's VAE / text encoders Use same, "
      "its checkpoint, sampler, CFG and the refiner as pressed",
      (own['fixed']['hr_additional_modules'], hires(own)),
      (['Use same choices'], ('Euler', 'Karras', 6.0, 3.0, 'hires.safetensors', True)))
check('a row with no settings runs the press as it is', load.for_run('txt2img', PRESS, None), PRESS)
check('and the press itself is never changed', hires(PRESS), ('Euler', 'Karras', 6.0, 3.0, 'hires.safetensors', True))

db.close()
print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
