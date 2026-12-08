"""
Move (#470): every model file under one root of a type, to another root of
the same type - on one drive a rename, across drives a copy under a temporary
name - each with its side files, its subfolders kept, and its row, pin and
generations' links following it. Nothing written over; a file that cannot
move stays where it was, with its row. The plan's Move checks for its first
commit: the job itself, its files, its copy and its Cancel.
"""
import io
import os
import shutil
import sqlite3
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
from modules import paths                                # noqa: E402  (webui_stub's)
from model_manager import folder_move as fm              # noqa: E402

WORK = os.path.join(TESTS, 'work', 'folder_move')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


for _folder, _, _names in os.walk(WORK):              # a read-only file an earlier run left would stop the rmtree
    for _name in _names:
        os.chmod(os.path.join(_folder, _name), 0o666)
shutil.rmtree(WORK, ignore_errors=True)
db, facts = fixtures.build(WORK)
dbmod._db_instance = db
models = facts['models_dir']
paths.models_path = models
shared = sys.modules['modules'].shared
OWN = os.path.join(models, 'Lora')                       # the WebUI's own LoRA folder
OTHER = os.path.join(WORK, 'drive_e', 'loras')           # a root the start file gives
shutil.rmtree(OWN, ignore_errors=True)            # the fixture's own LoRAs: each check starts from empty roots
os.makedirs(OWN, exist_ok=True)
os.makedirs(OTHER, exist_ok=True)
shared.cmd_opts.lora_dirs = [OTHER]


def fresh():
    """Both roots emptied, a read-only file too - one a move left behind must not crash the next check."""
    import stat
    for root in (OWN, OTHER):
        for folder, _, names in os.walk(root):
            for name in names:
                os.chmod(os.path.join(folder, name), stat.S_IREAD | stat.S_IWRITE)
        shutil.rmtree(root, ignore_errors=True)
        os.makedirs(root, exist_ok=True)


def place(folder, name, body=b'\0' * 32, sidecars=('.civitai.info', '.preview.png'), row=True):
    path = os.path.join(folder, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    io.open(path, 'wb').write(body)
    os.utime(path, (1_700_000_000, 1_700_000_000))
    for suffix in sidecars:
        io.open(os.path.splitext(path)[0] + suffix, 'w').write('beside it')
    if row:
        db.upsert_version({'file_path': path, 'file_name': name, 'file_extension': os.path.splitext(name)[1]})
    return path


def names_of(path):
    """What names `path`: its row, its pin, the generations that used it."""
    raw = sqlite3.connect(facts['db_path'])
    try:
        return (raw.execute('SELECT COUNT(*) FROM files WHERE file_path = ?', (path,)).fetchone()[0],
                raw.execute('SELECT COUNT(*) FROM pins WHERE file_path = ?', (path,)).fetchone()[0],
                raw.execute('SELECT COUNT(*) FROM generation_resources WHERE file_path = ?', (path,)).fetchone()[0])
    finally:
        raw.close()


uses = []


def used(path):
    db.set_pin(None, path, True)
    uses.append(path)
    raw = sqlite3.connect(facts['db_path'])
    raw.execute("INSERT INTO generation_resources (image_id, generation_id, role, position, name, file_path) "
                "VALUES (1, 1, 'lora', ?, 'x', ?)", (len(uses), path))
    raw.commit()
    raw.close()


def run(source, target, **named):
    move = fm.FolderMove(db, source, target, **named)
    return move, move.run()


# ---------------------------------------------- 33. on one drive, and across
for across, label in ((False, 'on one drive'), (True, 'across drives (the copy forced)')):
    fresh()
    source, target = (OWN, OTHER) if not across else (OTHER, OWN)
    n = 'b' if across else 'a'
    a = place(os.path.join(source, '_SDXL'), f'style_{n}.safetensors')
    b = place(source, f'no_row_{n}.safetensors', row=False)
    used(a)
    move, p = run(source, target, across=across, chunk=8)
    moved_a = os.path.join(target, '_SDXL', f'style_{n}.safetensors')
    moved_b = os.path.join(target, f'no_row_{n}.safetensors')
    check(f'33. {label}: every model file moves, its subfolders kept, the one with no row too',
          (p.phase, sorted(p.moved), os.path.isfile(moved_a), os.path.isfile(moved_b),
           os.path.exists(a), os.path.exists(b)), ('done', sorted([a, b]), True, True, False, False))
    folder_a = os.path.dirname(moved_a)
    check(f'33. {label}: its side files with it', sorted(os.listdir(folder_a)) if os.path.isdir(folder_a) else None,
          [f'style_{n}.civitai.info', f'style_{n}.preview.png', f'style_{n}.safetensors'])
    check(f'33. {label}: its modified time kept', int(os.path.getmtime(moved_a)) if os.path.exists(moved_a) else None,
          1_700_000_000)
    check(f'33. {label}: its row, pin and generations\' link follow', (names_of(a), names_of(moved_a)),
          ((0, 0, 0), (1, 1, 1)))
    check(f'33. {label}: both bars whole at the end', (p.done_files, p.done_bytes, p.total_bytes),
          (2, 64, 64))
    check(f'33. {label}: no temporary copy left', [n for _, _, fs in os.walk(target) for n in fs
                                                     if n.endswith(fm.TEMPORARY)], [])

# ---------------------------------------- 34. a name taken, a file held, a row that cannot follow
for across in (False, True):
    fresh()
    taken = place(OWN, 'taken.safetensors')
    io.open(os.path.join(OTHER, 'taken.safetensors'), 'wb').write(b'other')
    move, p = run(OWN, OTHER, across=across)
    check(f'34. across={across}: a name taken at the target: it stays, its row unchanged, listed',
          (os.path.exists(taken), names_of(taken)[0], [x[0] for x in p.left],
           io.open(os.path.join(OTHER, 'taken.safetensors'), 'rb').read()), (True, 1, [taken], b'other'))
    os.remove(os.path.join(OTHER, 'taken.safetensors'))
    held = place(OWN, 'held.safetensors')
    os.remove(taken)
    with open(held, 'rb'):                             # Python's open shares no deletion: held, as by another program
        move, p = run(OWN, OTHER, across=across)
    check(f'34. across={across}: a file held open stays with all its side files, its row, listed',
          (os.path.exists(held), os.path.exists(os.path.splitext(held)[0] + '.civitai.info'),
           os.path.exists(os.path.join(OTHER, 'held.safetensors')),
           os.path.exists(os.path.join(OTHER, 'held.civitai.info')), names_of(held)[0], [x[0] for x in p.failed]),
          (True, True, False, False, 1, [held]))
    real_move = db.move_version

    def locked(old, new):
        raise sqlite3.OperationalError('database is locked')
    db.move_version = locked
    try:
        move, p = run(OWN, OTHER, across=across)
    finally:
        db.move_version = real_move
    check(f'34. across={across}: the row cannot follow (the database locked): the file goes back',
          (os.path.exists(held), os.path.exists(os.path.join(OTHER, 'held.safetensors')), names_of(held)[0],
           [x[0] for x in p.failed], 'library row' in (p.failed[0][1] if p.failed else '')),
          (True, False, 1, [held], True))

# ---------------------------------------- 35. a root nested inside keeps its files
fresh()
NESTED = os.path.join(OWN, 'inner_root')
shared.cmd_opts.lora_dirs = [OTHER, NESTED]
outer = place(OWN, 'outer.safetensors')
inner = place(NESTED, 'inner.safetensors')
move, p = run(OWN, OTHER)
check('35. a root nested inside the moved one keeps its files', (p.moved, os.path.exists(inner)), ([outer], True))
shared.cmd_opts.lora_dirs = [OTHER]

# ---------------------------------------- 36. Cancel mid-copy, and a copy cut short
fresh()
big = place(OWN, 'big.safetensors', body=b'x' * 4096)
progress_inside = []
move = fm.FolderMove(db, OWN, OTHER, across=True, chunk=64)


def counting_open(file, mode='r', *args, **kwargs):
    handle = open(file, mode, *args, **kwargs)
    if mode == 'rb' and file == big:
        class Slow:
            def __enter__(s):
                return s
            def __exit__(s, *exc):
                handle.close()
            def read(s, n):
                progress_inside.append(move.progress.file_done)
                if move.progress.file_done >= 2048:
                    move.cancel()
                return handle.read(n)
        return Slow()
    return handle


fm.open = counting_open
try:
    p = move.run()
finally:
    del fm.open
check('36. the bar\'s bytes grow inside one large file',
      len({x for x in progress_inside if 0 < x < 4096}) > 3, True)
check('36. Cancel mid-copy: the original and its row as they were, no copy under its name, the move cancelled',
      (p.phase, os.path.exists(big), names_of(big)[0], os.path.exists(os.path.join(OTHER, 'big.safetensors')),
       [n for n in os.listdir(OTHER) if n.endswith(fm.TEMPORARY)]), ('cancelled', True, 1, False, []))
# A crash mid-copy leaves a temporary copy: no walk takes it for a model, and the next move removes it.
leftover = os.path.join(OTHER, 'big.safetensors' + fm.TEMPORARY)
io.open(leftover, 'wb').write(b'x' * 100)
check('36. a leftover copy is no model file to a walk',
      [f for f in fm.find_model_files([OTHER]) if f.endswith(fm.TEMPORARY)], [])
move, p = run(OWN, OTHER, across=True)
check('36. the next move removes it, and moves the file', (os.path.exists(leftover), p.moved), (False, [big]))

# ---------------------------------------- 37. not enough room
fresh()
roomy = place(OWN, 'roomy.safetensors')
real_usage = fm.shutil.disk_usage
fm.shutil.disk_usage = lambda path: type('U', (), {'free': 10, 'total': 10, 'used': 0})()
try:
    move, p = run(OWN, OTHER, across=True)
finally:
    fm.shutil.disk_usage = real_usage
check('37. not enough room on the target drive: not started, saying so',
      (p.phase, p.moved, os.path.exists(roomy), 'Not enough room' in (p.error or '')), ('failed', [], True, True))

# ---------------------------------------- 0.97.5's review: the edges of the copy across drives
import stat                                              # noqa: E402
fresh()
read_only = place(OWN, 'read_only.safetensors')
os.chmod(read_only, stat.S_IREAD)
move, p = run(OWN, OTHER, across=True)
moved_ro = os.path.join(OTHER, 'read_only.safetensors')
check('34. across: a read-only file moves, in one place only, its row with it',
      (p.moved, os.path.exists(read_only), os.path.exists(moved_ro), names_of(moved_ro)[0]), ([read_only], False, True, 1))

# A file held open, across: its bytes counted once, not past the total.
fresh()
held2 = place(OWN, 'held2.safetensors')
with open(held2, 'rb'):
    move, p = run(OWN, OTHER, across=True)
check('34. across: a held file failed, the bars at their totals, not past them',
      (len(p.failed), p.done_files, p.done_bytes, p.total_bytes), (1, 1, 32, 32))

# A side file's name taken at the target, across: the file stays with all its side files.
fresh()
side_taken = place(OWN, 'side_taken.safetensors')
io.open(os.path.join(OTHER, 'side_taken.preview.png'), 'w').write('another')
move, p = run(OWN, OTHER, across=True)
check('34. across: a side file\'s name taken at the target: the file stays, listed, nothing written over',
      ([x[0] for x in p.left], os.path.exists(side_taken), os.path.exists(os.path.join(OTHER, 'side_taken.safetensors')),
       io.open(os.path.join(OTHER, 'side_taken.preview.png')).read()), ([side_taken], True, False, 'another'))

# A side file's move failing partway: the others taken back, the copy gone, nothing left at the target.
fresh()
side_fails = place(OWN, 'side_fails.safetensors')
real_shutil_move = shutil.move


def failing_preview(source, destination, *args, **kwargs):
    # As a full disk would: the copy of this side file fails, after it was begun.
    if str(destination).endswith('.preview.png'):
        io.open(destination, 'wb').write(b'half')
        raise OSError(28, 'No space left on device')
    return real_shutil_move(source, destination, *args, **kwargs)


shutil.move = failing_preview
try:
    move, p = run(OWN, OTHER, across=True)
finally:
    shutil.move = real_shutil_move
check('34. across: a side file\'s move failing: the file and every side file where they were, nothing at the target',
      (len(p.failed), sorted(os.listdir(OWN)), os.listdir(OTHER)),
      (1, ['side_fails.civitai.info', 'side_fails.preview.png', 'side_fails.safetensors'], []))

# A file put at the target while the copy runs: never written over at the rename.
fresh()
raced = place(OWN, 'raced.safetensors', sidecars=())
raced_to = os.path.join(OTHER, 'raced.safetensors')


def racing_open(file, mode='r', *args, **kwargs):
    if mode == 'rb' and file == raced and not os.path.exists(raced_to):
        io.open(raced_to, 'wb').write(b'put there meanwhile')
    return open(file, mode, *args, **kwargs)


fm.open = racing_open
try:
    move, p = run(OWN, OTHER, across=True)
finally:
    del fm.open
check('34. across: a file put at the target during the copy is not written over; the original stays',
      (len(p.failed), os.path.exists(raced), io.open(raced_to, 'rb').read(),
       [n for n in os.listdir(OTHER) if n.endswith(fm.TEMPORARY)]), (1, True, b'put there meanwhile', []))

# Cancel on the first of two files: neither counted as done.
fresh()
first = place(OWN, 'a_first.safetensors', body=b'x' * 4096, sidecars=())
second = place(OWN, 'b_second.safetensors', sidecars=())
move = fm.FolderMove(db, OWN, OTHER, across=True, chunk=64)


def cancelling_open(file, mode='r', *args, **kwargs):
    handle = open(file, mode, *args, **kwargs)
    if mode == 'rb' and file == first:
        class Cancelling:
            def __enter__(s):
                return s
            def __exit__(s, *exc):
                handle.close()
            def read(s, n):
                if move.progress.file_done >= 2048:
                    move.cancel()
                return handle.read(n)
        return Cancelling()
    return handle


fm.open = cancelling_open
try:
    p = move.run()
finally:
    del fm.open
check('36. cancelled on the first of two files: none counted as done, the bars back at 0',
      (p.phase, p.done_files, p.done_bytes, p.moved, os.path.exists(first), os.path.exists(second)),
      ('cancelled', 0, 0, [], True, True))

# The compact waits for a move; and the route's refusals, and the roots as the start file spells them.
from model_manager.db import upkeep                      # noqa: E402
from model_manager.api.jobs import move_refusal          # noqa: E402
check('a compact waits for a move', 'move' in [k for k, _ in upkeep._JOBS])
check('the route refuses a folder that is no root of the type, saying which',
      move_refusal('LORA', os.path.join(WORK, 'elsewhere'), OTHER)[0],
      f"{os.path.join(WORK, 'elsewhere')} is not a folder this WebUI loads LoRA, LoCon, DoRA from.")
check('the route refuses the same folder', move_refusal('LORA', OTHER, OTHER.upper())[0],
      'The folder to move to is the folder to move from.')
gone_root = os.path.join(WORK, 'gone_root')
shared.cmd_opts.lora_dirs = [OTHER, gone_root]
check('the route refuses a root that is not there', move_refusal('LORA', OTHER, gone_root)[0],
      f'{gone_root} is not there: its drive may not be connected.')
shared.cmd_opts.lora_dirs = [OTHER]
check('the route hands the move the roots as the start file spells them',
      move_refusal('LORA', OWN.upper() + os.sep, OTHER.upper()), (None, (OWN, OTHER)))

# ---------------------------------------- 38. what refuses a move (the plan's 28), 39. what holds while one runs (29)
import threading                                         # noqa: E402
import types                                             # noqa: E402
from model_manager.jobs import jobs                      # noqa: E402
import model_manager.download_service as ds              # noqa: E402
import model_manager.forge_host as forge_host            # noqa: E402
import model_manager.scheduler.runner as runner          # noqa: E402
from model_manager.api import jobs as jobs_api           # noqa: E402

fresh()
DB_PATH = db.db_path


class Recording(ds.DownloadService):
    """Starts no thread: records what the queue would start."""
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self.started = []

    def _start_thread(self, key):
        self.started.append(key)


service = Recording(max_concurrent=2)
real_service, real_forge_jobs, real_working = ds.get_download_service, forge_host.forge_jobs, runner.working
ds.get_download_service = lambda: service
forge_host.forge_jobs = lambda: []
runner.working = lambda: False


def until(cond, seconds=5.0):
    """Waits for a state, for a time at most: a break must fail a check, not hang the suite."""
    import time
    end = time.time() + seconds
    while time.time() < end and not cond():
        time.sleep(0.01)
    return cond()


def held(kind):
    """A job of this kind running until its event is set."""
    gate = threading.Event()
    jobs.start(kind, lambda: types.SimpleNamespace(progress=types.SimpleNamespace(fail=lambda m: None),
                                                   cancel=gate.set),
               lambda s: gate.wait(10))
    return gate


try:
    check('38. nothing in the way: a move may start', fm.move_busy(OWN, OTHER), None)
    for kind, name in (('sync', 'Sync with Civitai'), ('images', 'Sync images'), ('move', 'Another move')):
        gate = held(kind)
        check(f'38. refused while {name} runs here, saying so', fm.move_busy(OWN, OTHER),
              f'{name} is running: a move waits for it to end.')
        gate.set()
        until(lambda: not jobs.running(kind))
    # The other WebUI: its move holds the marker; its sync holds a read on it.
    for what, ctx in (('a move', fm.moving), ('a sync', fm.syncing)):
        with ctx(DB_PATH):
            other = fm.move_busy(OWN, OTHER)
        check(f'38. refused while {what} runs in the other WebUI, by the marker', other,
              f'{fm.MOVING_THERE}, or running a sync: a move waits for it to end.')
    paused = ds.DownloadProgress(version_id=901, file_id=100901)
    paused.status, paused.file_name = 'paused', 'paused_lora.safetensors'
    service._active_downloads[100901] = paused
    service._jobs[100901] = {'partial_path': os.path.join(OWN, 'paused_lora.safetensors.partial')}
    check('38. refused while a download into one of the folders is paused, naming it',
          'paused_lora.safetensors' in (fm.move_busy(OWN, OTHER) or ''), True)
    elsewhere = os.path.join(WORK, 'elsewhere_lora.safetensors.partial')
    service._jobs[100901] = {'partial_path': elsewhere}
    check('38. a download into another folder does not refuse it', fm.move_busy(OWN, OTHER), None)
    del service._active_downloads[100901], service._jobs[100901]
    forge_host.forge_jobs = lambda: ['task(abc)']
    check('38. refused while Forge generates', (fm.move_busy(OWN, OTHER) or '').startswith('Forge is generating'), True)
    forge_host.forge_jobs = lambda: []
    runner.working = lambda: True
    check('38. refused while the queue runs a task', (fm.move_busy(OWN, OTHER) or '').startswith('The queue is running'),
          True)
    runner.working = lambda: False

    # 39. While a move runs (the real run, holding the marker): no download starts, Start now and Restart
    # are refused, no queued task starts, syncs are refused here and in the other WebUI; all go on after.
    release = threading.Event()
    move_failed = []
    stand_in = types.SimpleNamespace(progress=types.SimpleNamespace(fail=move_failed.append), cancel=release.set,
                                     run=lambda: release.wait(10), source=OWN, target=OTHER)
    service.max_concurrent = 0                           # queued, not started: it waits for its turn
    service.queue_download(902, None, None, file_id=100902, model_id=42)
    jobs.start('move', lambda: stand_in, jobs_api._run_move)
    until(lambda: fm.ACTIVE.is_set() or move_failed)    # the move holds the marker and has told the queue
    check('39. the move took the marker', move_failed, [])
    service.max_concurrent = 2
    service._pump()
    check('39. while a move runs: no download starts', service.started, [])
    check('39. Start now is refused', service.start_now(100902), False)
    check('39. Restart is refused, saying why', (fm.restart_refusal() or '').startswith(fm.MOVING_HERE), True)
    check('39. a sync is refused here, saying why', fm.sync_refusal(), f'{fm.MOVING_HERE}: syncs wait for it to end.')
    other_sync = None
    try:
        with fm.syncing(DB_PATH):
            other_sync = 'started'
    except fm.Busy as e:
        other_sync = 'refused'
    check('39. and in the other WebUI, by the marker', other_sync, 'refused')
    refused = jobs_api._start('sync', lambda: None, lambda s: None, 'Sync started')
    check('39. the sync routes\' start refuses with 409, saying why',
          (refused.status_code, fm.MOVING_HERE.encode() in refused.body), (409, True))
    release.set()
    until(lambda: not jobs.running('move'))
    # The marker file stays when the move ends (the owner's choice, round 9): removed on Linux under the other
    # WebUI's open read, the next move ran beside that sync.
    check('39. the marker file stays beside the database after a move', os.path.isfile(DB_PATH + fm.MARKER), True)
    check('39. once it ends, the waiting download starts, and syncs may run again',
          (service.started, fm.sync_refusal(), fm.marker_busy(DB_PATH, 'sync')), ([100902], None, False))
    # A sync started through the routes holds the marker's read for its run: a move in the other WebUI waits.
    sync_gate = threading.Event()
    sync_service = types.SimpleNamespace(progress=types.SimpleNamespace(fail=lambda m: None))
    syncing_thread = threading.Thread(target=jobs_api._while_syncing(lambda s: sync_gate.wait(10)),
                                      args=(sync_service,), daemon=True)
    syncing_thread.start()
    check('39. a sync run through the routes holds the marker: a move is refused by it',
          until(lambda: fm.marker_busy(DB_PATH, 'move')), True)
    sync_gate.set()
    syncing_thread.join(5)
    # A marker a crash left: the operating system let go of it with the process - nothing holds.
    crashed = fm._marker(DB_PATH)
    crashed.execute('BEGIN EXCLUSIVE')
    crashed.execute('PRAGMA user_version = 1')
    crashed.close()
    check('39. a marker left by a crash holds nothing: a move and a sync may start',
          (os.path.isfile(DB_PATH + fm.MARKER), fm.marker_busy(DB_PATH, 'move'), fm.marker_busy(DB_PATH, 'sync')),
          (True, False, False))
    # A crash for real: a process holding the marker as a move does, killed - nothing holds after it.
    import subprocess                                    # noqa: E402
    holder = subprocess.Popen([sys.executable, '-c',
                               'import sqlite3,sys,time; c=sqlite3.connect(sys.argv[1], isolation_level=None); '
                               'c.execute("BEGIN EXCLUSIVE"); c.execute("PRAGMA user_version = 1"); '
                               'print("held", flush=True); time.sleep(30)', DB_PATH + fm.MARKER],
                              stdout=subprocess.PIPE, text=True)
    try:
        holder.stdout.readline()
        busy_while_held = fm.marker_busy(DB_PATH, 'move')
    finally:
        holder.kill()
        holder.wait(10)
    check('39. a WebUI killed while it moves holds nothing after: a move and a sync may start',
          (busy_while_held, fm.marker_busy(DB_PATH, 'move'), fm.marker_busy(DB_PATH, 'sync')), (True, False, False))

    # Two syncs, one in each WebUI, keep each other out of nothing: a sync takes a read alone.
    with fm.syncing(DB_PATH):
        both = 'refused'
        try:
            with fm.syncing(DB_PATH):
                both = 'both run'
        except fm.Busy:
            pass
    check('39. two syncs at once, here and in the other WebUI: both run', both, 'both run')

    # busy_in finds a running download by its folder alone, or by its file alone.
    for found_by, job, file_path in (('its folder', {'folder': OWN}, None),
                                     ('its file', {}, os.path.join(OWN, 'landing.safetensors'))):
        running = ds.DownloadProgress(version_id=903, file_id=100903)
        running.status, running.file_name, running.file_path = 'downloading', 'landing.safetensors', file_path
        service._active_downloads[100903], service._jobs[100903] = running, job
        check(f'38. a running download known by {found_by} alone refuses a move',
              'landing.safetensors' in (fm.move_busy(OWN, OTHER) or ''), True)
        del service._active_downloads[100903], service._jobs[100903]

    # A download asking Civitai when the move begins: at its claim it goes back to waiting, its folder kept.
    service._running.add(100904)
    asking_job = {}
    fm.ACTIVE.set()
    try:
        claimed = service._claim(100904, OWN, asking_job)
    finally:
        fm.ACTIVE.clear()
        service._running.discard(100904)
    check('39. a download reaching its claim during a move goes back to waiting, its folder kept',
          (claimed, asking_job.get('folder')), (False, OWN))

    # Once the move holds the marker it asks again: a download begun in between keeps it from moving.
    started_between = ds.DownloadProgress(version_id=905, file_id=100905)
    started_between.status, started_between.file_name = 'downloading', 'between.safetensors'
    service._active_downloads[100905] = started_between
    service._jobs[100905] = {'partial_path': os.path.join(OTHER, 'between.safetensors.partial')}
    between_failed, between_ran = [], []
    jobs_api._run_move(types.SimpleNamespace(progress=types.SimpleNamespace(fail=between_failed.append),
                                             run=lambda: between_ran.append(1), source=OWN, target=OTHER))
    check('39. a download begun between the check and the move: the move does not run, saying why',
          (between_ran, 'between.safetensors' in (between_failed or [''])[0]), ([], True))
    del service._active_downloads[100905], service._jobs[100905]

    # The task queue asks for no task while a move runs - paused too, where Run next hands it its tasks.
    for paused in (False, True):
        nexts = []
        stop = threading.Event()
        fake_queue = types.SimpleNamespace(_stop=stop, _paused=paused, _wake=threading.Event(),
                                           _next=lambda db_: nexts.append(1), _hold=lambda: False,
                                           _end=lambda: True, progress=types.SimpleNamespace(state=''),
                                           _pauses=0, _run_task=lambda *a: None)
        gate = held('move')
        threading.Timer(0.3, stop.set).start()
        runner.Queue._loop(fake_queue, db)
        gate.set()
        until(lambda: not jobs.running('move'))
        check(f'39. the task queue{" paused" if paused else ""} asks for no task while a move runs', nexts, [])

    # The routes themselves: the move refused while the queue runs a task; Restart and Start now while a move runs.
    from fastapi import FastAPI                          # noqa: E402
    from fastapi.testclient import TestClient            # noqa: E402
    from model_manager.api import setup_api              # noqa: E402
    app = FastAPI()
    setup_api(app)
    client = TestClient(app)
    runner.working = lambda: True
    answer = client.post('/model-manager/folders/move', data={'kind': 'LORA', 'source': OWN, 'target': OTHER})
    check('38. the move route refuses while the queue runs a task, with 409 and why',
          (answer.status_code, 'The queue is running a task' in answer.json().get('error', '')), (409, True))
    runner.working = lambda: False
    gate = held('move')
    restart = client.post('/model-manager/restart')
    start_now = client.post('/model-manager/civitai/download/control', data={'action': 'start_now', 'file_id': 1})
    gate.set()
    until(lambda: not jobs.running('move'))
    check('39. the Restart and Start now routes refuse while a move runs, with 409, saying a move runs',
          (restart.status_code, fm.MOVING_HERE in restart.json().get('error', ''),
           start_now.status_code, fm.MOVING_HERE in start_now.json().get('error', '')), (409, True, 409, True))
    # A model's own Sync and Delete are refused too while a move runs (the owner's choice, round 9).
    gate = held('move')
    model_sync = client.post('/model-manager/models/force-sync', data={'model_id': 1})
    delete = client.post('/model-manager/models/delete', data={'path': os.path.join(OWN, 'x.safetensors')})
    gate.set()
    until(lambda: not jobs.running('move'))
    check('39. a model\'s own Sync and Delete refused while a move runs, with 409 and why',
          (model_sync.status_code, fm.MOVING_HERE in model_sync.json().get('error', ''),
           delete.status_code, fm.MOVING_HERE in delete.json().get('error', '')), (409, True, 409, True))

finally:
    ds.get_download_service, forge_host.forge_jobs, runner.working = real_service, real_forge_jobs, real_working

# ---------------------------------------- 40. what a move points at the new place (the plan's 30)
import json as _json                                     # noqa: E402
import webui_stub as _stub                               # noqa: E402
fresh()
VAE_A, VAE_B = os.path.join(WORK, 'vae_a'), os.path.join(WORK, 'vae_b')
for folder in (VAE_A, VAE_B):
    os.makedirs(folder, exist_ok=True)
shared.cmd_opts.vae_dirs = [VAE_A, VAE_B]
from model_manager.install import INSTALL_KEY           # noqa: E402
vae = place(VAE_A, 'ae.safetensors', sidecars=())
# The library's and Forge's spellings of one path differ in case and separators: matched all the same.
vae_spelled = vae.upper().replace('\\', '/')
elsewhere_vae = os.path.join(WORK, 'kept', 'clip_l.safetensors')


def task(install=INSTALL_KEY, modules=None):
    return db.add_task({'install': install, 'mode': 'txt2img', 'inputs': {'fixed': {}},
                        'checkpoints': [{'checkpoint': 'c', 'modules': modules or [vae_spelled, elsewhere_vae]}]})


task_open, task_paused, task_other, task_done = task(), task(), task(install='the other WebUI'), task(modules=[vae])
db.finish_task(task_done, 'completed')
raw_ = sqlite3.connect(facts['db_path'])
raw_.execute("UPDATE tasks SET status = 'paused' WHERE id = ?", (task_paused,))
raw_.commit()
raw_.close()
saves, forge_calls = [], []


class SavedOptions(_stub.DataOptions):
    def save(self, filename):
        saves.append(filename)


real_opts = shared.opts
shared.opts = SavedOptions({'forge_additional_modules': [vae_spelled], 'forge_additional_modules_flux': [elsewhere_vae, vae],
                            'forge_additional_modules_xl': [elsewhere_vae]})
shared.config_filename = 'config.json'
main_entry = types.ModuleType('modules_forge.main_entry')
main_entry.refresh_models = lambda: forge_calls.append('lists')
main_entry.refresh_model_loading_parameters = lambda: forge_calls.append('next load')
modules_forge = types.ModuleType('modules_forge')
modules_forge.main_entry = main_entry
sd_models = types.ModuleType('modules.sd_models')
sd_models.model_data = types.SimpleNamespace(forge_loading_parameters={
    'checkpoint_info': types.SimpleNamespace(filename=os.path.join(WORK, 'kept', 'model.safetensors')),
    'additional_modules': [vae]})
saved_modules = {k: sys.modules.get(k) for k in ('modules_forge', 'modules_forge.main_entry', 'modules.sd_models')}
sys.modules.update({'modules_forge': modules_forge, 'modules_forge.main_entry': main_entry,
                    'modules.sd_models': sd_models})
sys.modules['modules'].sd_models = sd_models


def task_modules(task_id):
    raw = sqlite3.connect(facts['db_path'])
    try:
        return _json.loads(raw.execute('SELECT modules FROM task_checkpoints WHERE task_id = ?', (task_id,)).fetchone()[0])
    finally:
        raw.close()


try:
    move, p = run(VAE_A, VAE_B)
    moved_vae = os.path.join(VAE_B, 'ae.safetensors')
    check('40. a VAE moved: this WebUI\'s waiting and paused tasks pointed at it, whatever the spelling; '
          'a finished task and the other WebUI\'s kept',
          (p.moved, task_modules(task_open), task_modules(task_paused), task_modules(task_other),
           task_modules(task_done), getattr(p, 'tasks_pointed', None)),
          ([vae], [moved_vae, elsewhere_vae], [moved_vae, elsewhere_vae], [vae_spelled, elsewhere_vae], [vae], 2))
    check('40. Forge\'s saved choice and each preset\'s copy pointed at it, the others kept, and saved',
          (shared.opts.data['forge_additional_modules'], shared.opts.data['forge_additional_modules_flux'],
           shared.opts.data['forge_additional_modules_xl'], sorted(getattr(p, 'forge_pointed', [])), saves),
          ([moved_vae], [elsewhere_vae, moved_vae], [elsewhere_vae],
           ['forge_additional_modules', 'forge_additional_modules_flux'], ['config.json']))
    check('40. Forge\'s lists rebuilt, and its next load told, as it named the moved VAE',
          (forge_calls, getattr(p, 'forge', None)), (['lists', 'next load'], {'lists': True, 'next_load': True}))
    # Moved back, with Forge's next load naming neither the file nor anything moved: the lists alone.
    forge_calls.clear()
    sd_models.model_data.forge_loading_parameters = {
        'checkpoint_info': types.SimpleNamespace(filename=os.path.join(WORK, 'kept', 'model.safetensors')),
        'additional_modules': [elsewhere_vae]}
    move, p = run(VAE_B, VAE_A)
    check('40. its next load naming no moved file: the lists rebuilt, the next load not told', forge_calls, ['lists'])
    # The checkpoint counts too: Forge's next load naming the moved file as its checkpoint.
    forge_calls.clear()
    sd_models.model_data.forge_loading_parameters = {
        'checkpoint_info': types.SimpleNamespace(filename=vae), 'additional_modules': []}
    move, p = run(VAE_A, VAE_B)
    check('40. its next load naming the moved file as its checkpoint: told', forge_calls, ['lists', 'next load'])
    # Pointed file by file: cancelled after the first of two, the first's task names its new place, the
    # second's its old, and Forge's lists are rebuilt for the one that moved.
    fresh_vae = [place(VAE_B, n, sidecars=()) for n in ('a_first.safetensors', 'b_second.safetensors')]
    per_file = [task(modules=[fresh_vae[0]]), task(modules=[fresh_vae[1]])]
    forge_calls.clear()
    cancelling = fm.FolderMove(db, VAE_B, VAE_A)
    real_one = cancelling._one

    def one_then_cancel(path, size):
        done = real_one(path, size)
        cancelling.cancel()
        return done
    cancelling._one = one_then_cancel
    cancelling.run()
    check('40. cancelled after one file: that file\'s task points at it, the other\'s stays; Forge\'s lists rebuilt',
          (len(cancelling.progress.moved), task_modules(per_file[0]) != [fresh_vae[0]], task_modules(per_file[1]),
           forge_calls[:1]), (1, True, [fresh_vae[1]], ['lists']))
    # A repoint that fails is said, and the move goes on.
    real_repoint = getattr(db, 'repoint_task_modules', None)

    def failing(*a):
        raise sqlite3.OperationalError('database is locked')
    db.repoint_task_modules = failing
    try:
        move, p = run(VAE_B, VAE_A)
    except Exception:
        p = None                                         # the failure stopped the move: the check below fails
    finally:
        if real_repoint is not None:
            db.repoint_task_modules = real_repoint
        else:
            del db.repoint_task_modules
    check('40. a task repoint that fails: the move goes on, nothing failed',
          (p is not None and len(p.moved) > 0, p.failed if p else None), (True, []))
    # Nothing moved: Forge is not asked to list anything again.
    empty_a = os.path.join(WORK, 'empty_vae_a')
    os.makedirs(empty_a, exist_ok=True)
    shared.cmd_opts.vae_dirs = [VAE_A, VAE_B, empty_a]
    forge_calls.clear()
    move, p = run(empty_a, VAE_B)
    check('40. nothing moved: Forge\'s lists not rebuilt', (p.moved, forge_calls), ([], []))
    # Retry of a task finished before the move (the owner's choice): a module no longer on disk is found again
    # by its file name in Forge's list; one Forge does not list stays, and one still on disk is kept as it is.
    from model_manager.scheduler.tasks import retried    # noqa: E402
    moved_here = os.path.join(VAE_B, 'ae.safetensors')
    on_disk = place(VAE_A, 'still_here.safetensors', sidecars=())
    main_entry.module_list = {'ae.safetensors': moved_here,
                              'still_here.safetensors': os.path.join(VAE_B, 'still_here.safetensors')}
    finished = {'id': 1, 'install': INSTALL_KEY, 'mode': 'txt2img', 'inputs': {}, 'first_seed': 5,
                'checkpoints': [{'checkpoint': 'c', 'modules': [os.path.join(WORK, 'moved_away', 'ae.safetensors'),
                                                                elsewhere_vae, on_disk]}]}
    check('40. Retry of a task finished before the move: the moved module found by its name, the others kept',
          retried(finished, 'first')['checkpoints'][0]['modules'], [moved_here, elsewhere_vae, on_disk])
finally:
    shared.opts = real_opts
    shared.cmd_opts.vae_dirs = []
    for name, module in saved_modules.items():
        if module is None:
            sys.modules.pop(name, None)
        else:
            sys.modules[name] = module

# ---------------------------------------- 41. side files by name (the plan's 31, Question 7 narrowed)
fresh()
SIDES = os.path.join(OWN, 'sides')
GOES = ['style.civitai.info', 'style.cm-info.json', 'style.description.txt', 'style.json', 'style.preview.png',
        'style.safetensors.civitai', 'style.txt', 'style.webp']
LEFT = ['other.json', 'style.safetensors.partial', 'style.safetensors.partial.0', 'style.v2.json']


def lay_out(extra=()):
    """One model with every kind of name beside it, as the rule sorts them."""
    shutil.rmtree(SIDES, ignore_errors=True)
    os.makedirs(os.path.join(SIDES, 'style.safetensors.civitai'))
    io.open(os.path.join(SIDES, 'style.safetensors.civitai', 'meta.json'), 'w').write('{}')
    for name in ['style.safetensors'] + GOES[:5] + GOES[6:] + LEFT + list(extra):
        io.open(os.path.join(SIDES, name), 'wb').write(b'x')
    return os.path.join(SIDES, 'style.safetensors')


# The rule: what goes, and what stays - `style.v2.json`, left by a style.v2 deleted earlier, is no file of
# style's; a download's parts and a move's copy never are; a longer name's model takes its own files.
style = lay_out(extra=('style.safetensors.mm-moving', 'style.info.safetensors', 'style.info.json'))
check('41. what goes with a model: a single extension, a known middle word, the model\'s own file name and more',
      sorted(os.path.basename(s) for s in fm.companions(style).own), GOES)
check('41. a longer name\'s model takes its own: style.info.json is style.info\'s',
      sorted(os.path.basename(s) for s in fm.companions(os.path.join(SIDES, 'style.info.safetensors')).own),
      ['style.info.json'])
# A move: the model and what goes; the rest stays.
style = lay_out()
db.upsert_version({'file_path': style, 'file_name': 'style.safetensors', 'file_extension': '.safetensors'})
TO = os.path.join(OTHER, 'sides_to')
os.makedirs(TO, exist_ok=True)
shared.cmd_opts.lora_dirs = [OTHER, SIDES, TO]
move, p = run(SIDES, TO)
check('41. a move takes the model and what goes with it; what does not stays',
      (sorted(os.listdir(TO)), sorted(os.listdir(SIDES))), (sorted(GOES + ['style.safetensors']), LEFT))
# Delete removes the same, a folder too, and leaves the rest.
style = lay_out()
import model_manager.api.models as models_api            # noqa: E402
os.remove(style)                                           # a delete removes the model file first
deleted, not_removed, kept = [], [], {}
models_api._clear_beside(style, [], deleted, not_removed, kept)
check('41. a delete removes the same files, the side folder too, and leaves the rest, each said by its path',
      (sorted(deleted), sorted(os.listdir(SIDES)), not_removed),
      (sorted(os.path.join(SIDES, g) for g in GOES), LEFT, []))
# Move misplaced files moves the same (relocate).
style = lay_out()
moved_to = os.path.join(WORK, 'misplaced_to', 'style.safetensors')
moves, in_the_way = fm.relocate(style, moved_to)
check('41. Move misplaced files takes the same (relocate)',
      sorted(os.listdir(os.path.dirname(moved_to))), sorted(GOES + ['style.safetensors']))
# Two models sharing one name keep their side files, as before.
style = lay_out(extra=('style.gguf',))
check('41. two models sharing one name keep their side files', fm.companions(style).own, [])
# A folder named like a side file but not CiviMeta's (`flux.1/` beside `flux.safetensors`) may hold models:
# it stays, on a move and a delete.
style = lay_out()
os.makedirs(os.path.join(SIDES, 'style.v2', 'nested'), exist_ok=True)
io.open(os.path.join(SIDES, 'style.v2', 'style.v2.safetensors'), 'wb').write(b'x')
check('41. a folder named like a side file, not the model\'s own file name and more, is not taken',
      'style.v2' in [os.path.basename(s) for s in fm.companions(style).own], False)
os.remove(style)
deleted, not_removed, kept = [], [], {}
models_api._clear_beside(style, [], deleted, not_removed, kept)
check('41. a delete leaves such a folder, and the model in it', os.path.isfile(os.path.join(SIDES, 'style.v2', 'style.v2.safetensors')), True)
# A model whose own name holds `.partial` keeps its side files: parts are told by how a name ends.
style = lay_out(extra=('my.partial.safetensors', 'my.partial.json'))
check('41. a model named my.partial keeps its side files',
      [os.path.basename(s) for s in fm.companions(os.path.join(SIDES, 'my.partial.safetensors')).own], ['my.partial.json'])
# Two models sharing one name, moved whole: the second to move takes the side files they shared.
fresh()
PAIR_TO = os.path.join(OTHER, 'pair_to')
os.makedirs(PAIR_TO, exist_ok=True)
shared.cmd_opts.lora_dirs = [OTHER, PAIR_TO]
for name in ('demo.pt', 'demo.safetensors'):
    place(OWN, name, sidecars=())
io.open(os.path.join(OWN, 'demo.civitai.info'), 'w').write('{}')
move, p = run(OWN, PAIR_TO)
check('41. two models sharing one name, moved whole: their side file goes with the second',
      (sorted(os.listdir(OWN)), sorted(os.listdir(PAIR_TO))), ([], ['demo.civitai.info', 'demo.pt', 'demo.safetensors']))

# A folder is listed once for a whole move.
fresh()
for n in range(5):
    place(OWN, f'lora_{n}.safetensors')
listed = []
real_listdir = os.listdir


def counting_listdir(path='.'):
    listed.append(os.path.normcase(os.path.abspath(path)))
    return real_listdir(path)


os.listdir = counting_listdir
try:
    move, p = run(OWN, OTHER)
finally:
    os.listdir = real_listdir
check('41. a move of five files beside one another lists their folder once',
      (len(p.moved), listed.count(os.path.normcase(os.path.abspath(OWN)))), (5, 1))
shared.cmd_opts.lora_dirs = [OTHER]

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
