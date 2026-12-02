"""
Every column of `models`, `versions` and `files` is accounted for (#69).

The upserts are generated from a list of columns per table, each with how an
update treats it (models_ops.MODEL_COLUMNS, VERSION_COLUMNS, FILE_COLUMNS). A
column the upsert does not write is named, with what does (the _ELSEWHERE
tables). What is checked, on a database migrated to the
newest schema: every column is in exactly one of the two, so a migration's
new column cannot be left out of both - written on insert and never again,
or never written at all, and nobody deciding which.
"""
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
from model_manager.db import models_ops                  # noqa: E402

WORK = os.path.join(TESTS, 'work', 'upsert_columns')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, facts = fixtures.build(WORK)
tables = {
    'models': (models_ops.MODEL_COLUMNS, models_ops.MODEL_COLUMNS_ELSEWHERE),
    'versions': (models_ops.VERSION_COLUMNS, models_ops.VERSION_COLUMNS_ELSEWHERE),
    'files': (models_ops.FILE_COLUMNS, models_ops.FILE_COLUMNS_ELSEWHERE),
}
with db._cursor() as cursor:
    for table, (written, elsewhere) in tables.items():
        cursor.execute('PRAGMA table_info(%s)' % table)
        columns = {row[1] for row in cursor.fetchall()}
        upserted = [column.name for column in written]
        check('%s: every column is written by the upsert or named as written elsewhere' % table,
              sorted(columns - set(upserted) - set(elsewhere)), [])
        check('%s: and nothing named that the table does not have' % table,
              sorted((set(upserted) | set(elsewhere)) - columns), [])
        check('%s: no column in both' % table, sorted(set(upserted) & set(elsewhere)), [])
        check('%s: none listed twice' % table, len(upserted), len(set(upserted)))
        check('%s: one key, the row is found by' % table,
              [column.name for column in written if column.update is models_ops.KEY],
              [{'models': 'id', 'versions': 'id',
                'files': 'file_path'}[table]])
        check('%s: each written elsewhere says by what' % table,
              [name for name, what in elsewhere.items() if not what], [])

# What Civitai's list says of the file: kept when a write says nothing, and
# emptied, the six and nothing else, where it says the file's own bytes are
# none of its version's listed files (#460).
from model_manager.payload_rows import FILE_FIELDS        # noqa: E402

six = getattr(models_ops, 'CIVITAI_FILE_COLUMNS', ())
rules = {column.name: column.update for column in models_ops.FILE_COLUMNS}
check('files: the six of Civitai\'s list, each kept when the write says nothing',
      (tuple(six), [rules.get(name) is models_ops.keep for name in six]), (FILE_FIELDS, [True] * 6))
PATH = os.path.join(WORK, 'unlisted.safetensors')
held = {'file_path': PATH, 'file_name': 'unlisted.safetensors', 'id': 4242, 'model_id': 42,
        'file_size': 7, 'file_hashes': {'SHA256': 'AA' * 32}, 'hashes_checked': 'mark',
        'civitai_file_id': 4243, 'civitai_file_type': 'Model', 'fp': 'fp16', 'size': 'pruned',
        'format': 'SafeTensor', 'civitai_primary': True}
db.upsert_version(held)
OTHER_PATH = os.path.join(WORK, 'beside.safetensors')
db.upsert_version(dict(held, file_path=OTHER_PATH, file_name='beside.safetensors'))
db.upsert_version(dict(held, civitai_file_id=None, civitai_file_type=None, fp=None, size=None,
                       format=None, civitai_primary=None))
after = db.get_version(PATH) or {}
check('a write saying nothing of them keeps them', after.get('civitai_file_id'), 4243)
db.upsert_version(dict(held, civitai_file_id=None, file_unlisted=True))
after = db.get_version(PATH) or {}
check('a write saying the file is none of its version\'s: the six emptied, the rest kept',
      ([after.get(name) for name in FILE_FIELDS], after.get('id'), after.get('file_hashes'),
       after.get('hashes_checked'), after.get('file_size')),
      ([None] * 6, 4242, held['file_hashes'], 'mark', 7))
check('and another file\'s row keeps its own',
      [(db.get_version(OTHER_PATH) or {}).get(name) for name in FILE_FIELDS],
      [4243, 'Model', 'fp16', 'pruned', 'SafeTensor', 1])

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
