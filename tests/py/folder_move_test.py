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

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
