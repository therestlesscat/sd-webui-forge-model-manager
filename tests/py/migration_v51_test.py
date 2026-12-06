"""
Migration v51 (#168): what the queue keeps across a restart - a run's place
on its checkpoint row (`done`, `next_seed`, `next_subseed`, `generation_id`),
Run next's order on the task (`run_next`), and the queue's own state in
`task_queue`, a row per install.

A library of every kind, with tasks, brought to v50, is migrated. The new
columns are there, empty on every row; the new table is there, empty. Every
other column, table, index and row is as it was. Run again, it changes
nothing. A new database is made with them. A copy that knows only v50
refuses the migrated database (two.7).

Then what reads and writes them, on a new database: a place kept and read
back, its seeds whole past 2^63, the first unfinished run's alone, cleared;
Run next's order written whole and read back for pending tasks alone, one
install's never touching another's; the queue's state kept and read back
per install, and a state the queue cannot be refused.
"""
import os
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

import generation_fixture                                # noqa: E402
import model_manager.db.database as database             # noqa: E402
from model_manager.db import migrations                  # noqa: E402
from model_manager.db.database import ModelsDatabase, SCHEMA_VERSION  # noqa: E402

WORK = os.path.join(TESTS, 'work', 'migration_v51')
NEW_COLUMNS = {'task_checkpoints': ('done', 'next_seed', 'next_subseed', 'generation_id'), 'tasks': ('run_next',)}

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


def columns(connection, table):
    return [r[1] for r in connection.execute('PRAGMA table_info("%s")' % table)]


def everything(connection):
    """Every row of every table but task_queue, without v51's columns, in a
    fixed order - and not the schema's version."""
    tables = [r[0] for r in connection.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' "
        "AND name != 'task_queue' ORDER BY name")]
    rows = {}
    for table in tables:
        kept = [c for c in columns(connection, table) if c not in NEW_COLUMNS.get(table, ())]
        rows[table] = sorted((tuple(r) for r in connection.execute(
            'SELECT %s FROM "%s"' % (', '.join('"%s"' % c for c in kept), table))), key=repr)
    rows['schema_info'] = [r for r in rows.get('schema_info', []) if r[0] != 'version']
    return rows


def schema(connection):
    """Every index's SQL and every table's but task_queue's, by name; the two
    tables v51 adds to, by their columns without v51's."""
    out = {}
    for name, kind, sql in connection.execute("SELECT name, type, sql FROM sqlite_master"):
        if name == 'task_queue' or name.startswith('sqlite_autoindex_task_queue'):
            continue
        if kind == 'table' and name in NEW_COLUMNS:
            out[name] = [c for c in columns(connection, name) if c not in NEW_COLUMNS[name]]
        else:
            out[name] = sql
    return out


def version(connection):
    row = connection.execute("SELECT value FROM schema_info WHERE key = 'version'").fetchone()
    return row[0] if row else None


def made(connection):
    """v51's columns, by table, with their types; the values they hold on
    every row; task_queue's columns and how many rows it holds."""
    added = {}
    held = {}
    for table, names in NEW_COLUMNS.items():
        info = {r[1]: r[2] for r in connection.execute('PRAGMA table_info("%s")' % table)}
        added[table] = [(n, info[n]) for n in names if n in info]
        if added[table]:
            held[table] = sorted(set(tuple(r) for r in connection.execute(
                'SELECT %s FROM "%s"' % (', '.join(n for n, _ in added[table]), table))))
    state = [(r[1], r[2], r[3], r[5]) for r in connection.execute('PRAGMA table_info("task_queue")')]
    count = connection.execute("SELECT COUNT(*) FROM task_queue").fetchone()[0] if state else None
    return added, held, state, count


def migrate(connection, path):
    cursor = connection.cursor()
    try:
        migrations.run_migrations(cursor, 50, 51, path, os.path.dirname(path))
        connection.commit()
        return None
    except Exception as error:
        connection.rollback()
        return f'{type(error).__name__}: {error}'


ADDED = {'task_checkpoints': [('done', 'INTEGER'), ('next_seed', 'TEXT'), ('next_subseed', 'TEXT'),
                              ('generation_id', 'INTEGER')],
         'tasks': [('run_next', 'INTEGER')]}
STATE = [('install', 'TEXT', 0, 1), ('state', 'TEXT', 1, 0), ('only', 'INTEGER', 1, 0), ('alone', 'TEXT', 0, 0),
         ('updated_at', 'TEXT', 1, 0)]


def clear(directory):
    os.makedirs(directory, exist_ok=True)
    for name in os.listdir(directory):
        os.remove(os.path.join(directory, name))


def add_task(connection, install, status, rows):
    cursor = connection.execute(
        "INSERT INTO tasks (install, forge, mode, status, inputs, created_at) VALUES (?, 'neo', 'txt2img', ?, "
        "'{\"fixed\": {}}', '2026-12-06T10:00:00')", (install, status))
    task_id = cursor.lastrowid
    connection.executemany("INSERT INTO task_checkpoints (task_id, place, checkpoint, status) VALUES (?, ?, ?, ?)",
                           [(task_id, place, 'model.safetensors', done) for place, done in enumerate(rows)])
    return task_id


def reads_and_writes(db, raw):
    """v51's reads and writes, on a new database."""
    big = 2 ** 63 + 5
    task = add_task(raw, 'here', 'running', ['completed', None, None])
    other = add_task(raw, 'there', 'running', [None])
    raw.commit()
    check('a task with no place has none', db.task_place(task), None)
    db.keep_task_place(task, 1, 2, big, 504, 77)
    check('a place is read back, its seed whole past 2^63',
          db.task_place(task), {'place': 1, 'done': 2, 'seed': big, 'subseed': 504, 'generation_id': 77})
    check('stored as text, so nothing is lost',
          raw.execute("SELECT typeof(next_seed), next_seed FROM task_checkpoints WHERE task_id = ? AND place = 1",
                      (task,)).fetchone(), ('text', str(big)))
    db.keep_task_place(task, 0, 4, 1008, None)
    check('a finished run\'s place is passed over: the first unfinished run\'s is read',
          db.task_place(task), {'place': 1, 'done': 2, 'seed': big, 'subseed': 504, 'generation_id': 77})
    db.keep_task_place(task, 2, 0, 2000, None)
    check('of two unfinished runs with a place, the first\'s is read',
          db.task_place(task)['place'], 1)
    db.keep_task_place(task, 1, 3, 1006, None, 77)
    check('a place written again replaces the last', db.task_place(task),
          {'place': 1, 'done': 3, 'seed': 1006, 'subseed': None, 'generation_id': 77})
    check('another task\'s place is its own', db.task_place(other), None)
    db.clear_task_place(task, 1)
    check('a cleared place is gone, and every value with it',
          raw.execute("SELECT done, next_seed, next_subseed, generation_id FROM task_checkpoints "
                      "WHERE task_id = ? AND place = 1", (task,)).fetchone(), (None, None, None, None))
    check('another run\'s place is kept, and read next',
          db.task_place(task), {'place': 2, 'done': 0, 'seed': 2000, 'subseed': None, 'generation_id': None})
    db.clear_task_place(task, 2)
    check('with every place cleared, the task has none', db.task_place(task), None)

    first = add_task(raw, 'here', 'pending', [None])
    second = add_task(raw, 'here', 'pending', [None])
    third = add_task(raw, 'here', 'pending', [None])
    theirs = add_task(raw, 'there', 'pending', [None])
    theirs_too = add_task(raw, 'there', 'pending', [None])
    raw.commit()
    check('no Run next order to begin with', db.run_next_order('here'), [])
    db.set_run_next('there', [theirs_too, theirs])
    db.set_run_next('here', [third, first])
    check('Run next\'s order is read back, first first', db.run_next_order('here'), [third, first])
    db.set_run_next('here', [second])
    check('written again, it replaces the order whole', db.run_next_order('here'), [second])
    check('another install\'s order is its own, and untouched', db.run_next_order('there'), [theirs_too, theirs])
    db.set_run_next('here', [theirs, second])
    check('another install\'s task named in this install\'s order is left as it was',
          (db.run_next_order('there'), db.run_next_order('here')), ([theirs_too, theirs], [second]))
    db.set_run_next('here', [task, second])
    check('a task no longer pending is not read back', db.run_next_order('here'), [second])

    check('no queue state to begin with', db.queue_state('here'), None)
    db.save_queue_state('here', 'paused', only=True, alone=[third, first])
    db.save_queue_state('there', 'running')
    check('the queue state is read back, the tasks it was started for sorted',
          db.queue_state('here'), {'state': 'paused', 'only': True, 'alone': sorted([third, first])})
    check('another install\'s is its own', db.queue_state('there'), {'state': 'running', 'only': False, 'alone': None})
    db.save_queue_state('here', 'stopped')
    check('saved again, it replaces the last', db.queue_state('here'), {'state': 'stopped', 'only': False, 'alone': None})
    try:
        db.save_queue_state('here', 'pausing')
        refused = None
    except ValueError as error:
        refused = str(error)
    check('a state the queue cannot be kept in is refused', refused is not None)
    check('and leaves the kept one as it was', db.queue_state('here')['state'], 'stopped')


# ------------------------------------------------------------ the migration
check('v51 is a schema this copy has passed', SCHEMA_VERSION >= 51)
directory = os.path.join(WORK, 'library')
clear(directory)
path, connection = generation_fixture.v36_database(directory)
generation_fixture.varied(connection, directory)
migrations.run_migrations(connection.cursor(), 36, 50, path, directory)
# Tasks as v50 keeps them: one pending, one of two checkpoints that ran.
add_task(connection, 'here', 'pending', [None])
add_task(connection, 'here', 'completed', ['completed', 'failed'])
connection.commit()
check('the library holds tasks and their checkpoint rows to keep', (
    connection.execute("SELECT COUNT(*) FROM tasks").fetchone()[0] >= 2,
    connection.execute("SELECT COUNT(*) FROM task_checkpoints").fetchone()[0] >= 3), (True, True))
backed_up = sorted(n for n in os.listdir(directory) if '.backup_' in n)
check('at v50 there are no v51 columns and no task_queue', made(connection),
      ({'task_checkpoints': [], 'tasks': []}, {}, [], None))
before, shape = everything(connection), schema(connection)
check('the migration runs without raising', migrate(connection, path), None)
check('the new columns, NULL on every row, and task_queue, empty', made(connection),
      (ADDED, {'task_checkpoints': [(None, None, None, None)], 'tasks': [(None,)]}, STATE, 0))
check('every row of every table as it was, the new columns aside',
      [t for t in sorted(set(before) | set(everything(connection)))
       if before.get(t) != everything(connection).get(t)], [])
check('every other table and index as it was', schema(connection), shape)
check('the version is 51', version(connection), '51')
after = (made(connection), everything(connection), schema(connection))
check('run twice, it does not raise', migrate(connection, path), None)
check('run twice, it changes nothing', (made(connection), everything(connection), schema(connection)), after)
check('it backed nothing up: it changes no row', sorted(n for n in os.listdir(directory) if '.backup_' in n),
      backed_up)
connection.close()

# A database a suite builds in part: no tasks tables at all.
PARTIAL = os.path.join(WORK, 'partial')
clear(PARTIAL)
partial = sqlite3.connect(os.path.join(PARTIAL, 'models.db'))
partial.execute("CREATE TABLE schema_info (key TEXT PRIMARY KEY, value TEXT)")
partial.commit()
check('a database with no tasks tables migrates without raising',
      migrate(partial, os.path.join(PARTIAL, 'models.db')), None)
check('and gains task_queue alone', made(partial), ({'task_checkpoints': [], 'tasks': []}, {}, STATE, 0))
partial.close()

# ------------------------------------------------------------ a new database
NEW = os.path.join(WORK, 'new')
clear(NEW)
new_path = os.path.join(NEW, 'models.db')
db = ModelsDatabase(extension_dir=ROOT, custom_db_path=new_path)
raw = sqlite3.connect(new_path)
check('a new database is made at this version, with the columns and the table',
      (version(raw), made(raw)[0], made(raw)[2]), (str(SCHEMA_VERSION), ADDED, STATE))

# ------------------------------------------------------- what reads and writes them
# Asked for first, with the columns and the table they use, so a copy
# without them fails here, not on a missing name or column.
OPS = ('keep_task_place', 'task_place', 'clear_task_place', 'set_run_next', 'run_next_order',
       'save_queue_state', 'queue_state')
check('the database has v51\'s reads and writes', [n for n in OPS if not hasattr(db, n)], [])
if all(hasattr(db, n) for n in OPS) and (made(raw)[0], made(raw)[2]) == (ADDED, STATE):
    reads_and_writes(db, raw)
raw.close()
db.close()

# ------------------------------------------------------- an older copy refuses it
knows = database.SCHEMA_VERSION
database.SCHEMA_VERSION = 50
try:
    ModelsDatabase(extension_dir=ROOT, custom_db_path=path).close()
    refused = None
except Exception as error:
    refused = getattr(error, 'newer', None)
finally:
    database.SCHEMA_VERSION = knows
check('a copy that knows only v50 refuses the migrated database', (refused or {}).get('schema'), 51)

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
