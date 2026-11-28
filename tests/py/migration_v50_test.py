"""
Migration v50 (#361, #440): `image_ratings`, a row per Civitai image you
rated or hid, by its id, with a partial index on the hidden rows.

A library of every kind, brought to v49, is migrated. The new table is
there, empty, with its columns and its index - partial, on the hidden rows
alone. Every other table, index and row is as it was: the migration reads
and changes nothing else. Run again, it changes nothing. A new database is
made with it. A copy of the extension that knows only v49 refuses the
migrated database, as any older copy refuses a newer one (two.7).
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

WORK = os.path.join(TESTS, 'work', 'migration_v50')
NEW_NAMES = ('image_ratings', 'idx_image_ratings_hidden')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


def everything(connection):
    """Every row of every table but the new one, as stored, in a fixed order -
    and not the schema's version."""
    tables = [r[0] for r in connection.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' "
        "AND name != 'image_ratings' ORDER BY name")]
    rows = {table: sorted((tuple(r) for r in connection.execute(f'SELECT * FROM "{table}"')), key=repr)
            for table in tables}
    rows['schema_info'] = [r for r in rows.get('schema_info', []) if r[0] != 'version']
    return rows


def schema(connection):
    """Every table's and index's SQL, by name, but the new table's and index's."""
    return {name: sql for name, sql in connection.execute("SELECT name, sql FROM sqlite_master")
            if name not in NEW_NAMES}


def version(connection):
    row = connection.execute("SELECT value FROM schema_info WHERE key = 'version'").fetchone()
    return row[0] if row else None


def made(connection):
    """The new table's columns, its rows, and its index's SQL."""
    columns = [(r[1], r[2], r[3], r[5]) for r in connection.execute('PRAGMA table_info("image_ratings")')]
    rows = connection.execute("SELECT COUNT(*) FROM image_ratings").fetchone()[0] if columns else None
    index = connection.execute("SELECT sql FROM sqlite_master WHERE name = 'idx_image_ratings_hidden'").fetchone()
    return columns, rows, index[0] if index else None


def migrate(connection, path):
    cursor = connection.cursor()
    try:
        migrations.run_migrations(cursor, 49, 50, path, os.path.dirname(path))
        connection.commit()
        return None
    except Exception as error:
        connection.rollback()
        return f'{type(error).__name__}: {error}'


COLUMNS = [('image_id', 'INTEGER', 0, 1), ('user_nsfw_level', 'INTEGER', 0, 0), ('hidden', 'INTEGER', 1, 0),
           ('updated_at', 'TEXT', 1, 0)]
INDEX = 'CREATE INDEX idx_image_ratings_hidden ON image_ratings(image_id) WHERE hidden = 1'

# ------------------------------------------------------------ the migration
check('v50 is a schema this copy has passed', SCHEMA_VERSION >= 50)
directory = os.path.join(WORK, 'library')
os.makedirs(directory, exist_ok=True)
for name in os.listdir(directory):
    os.remove(os.path.join(directory, name))
path, connection = generation_fixture.v36_database(directory)
generation_fixture.varied(connection, directory)
migrations.run_migrations(connection.cursor(), 36, 49, path, directory)
# Civitai's images, stored as v49 keeps them: one under two galleries.
connection.executemany("INSERT INTO image_records (image_id, url, data) VALUES (?, ?, ?)",
                       [(n, 'https://example.invalid/%d.jpeg' % n, '{"id": %d, "nsfwLevel": %d}' % (n, level))
                        for n, level in ((501, 1), (502, 8), (503, 4))])
connection.executemany("INSERT INTO images (id, width, height, media_type, created_at) VALUES (?, 512, 768, "
                       "'image', '2026-11-01')", [(501,), (502,), (503,)])
connection.executemany("INSERT INTO image_galleries (version_id, image_id, page, position, effective_nsfw_level) "
                       "VALUES (?, ?, 1, ?, ?)", [(11, 501, 0, 1), (11, 502, 1, 8), (12, 502, 0, 8), (12, 503, 1, 4)])
connection.commit()
check('the library holds Civitai images to keep', connection.execute(
    "SELECT COUNT(*) FROM image_galleries").fetchone()[0], 4)
backed_up = sorted(n for n in os.listdir(directory) if '.backup_' in n)
check('at v49 there is no table of ratings', made(connection), ([], None, None))
before, shape = everything(connection), schema(connection)
check('the migration runs without raising', migrate(connection, path), None)
check('the table of ratings, empty, with its partial index on the hidden rows', made(connection),
      (COLUMNS, 0, INDEX))
check('every row of every other table as it was', [t for t in sorted(set(before) | set(everything(connection)))
                                                    if before.get(t) != everything(connection).get(t)], [])
check('every other table and index as it was', schema(connection), shape)
check('the version is 50', version(connection), '50')
after = (made(connection), everything(connection), schema(connection))
check('run twice, it does not raise', migrate(connection, path), None)
check('run twice, it changes nothing', (made(connection), everything(connection), schema(connection)), after)
check('it backed nothing up: it changes no row', sorted(n for n in os.listdir(directory) if '.backup_' in n),
      backed_up)
connection.close()

# ------------------------------------------------------------ a new database
NEW = os.path.join(WORK, 'new')
os.makedirs(NEW, exist_ok=True)
for name in os.listdir(NEW):
    os.remove(os.path.join(NEW, name))
new_path = os.path.join(NEW, 'models.db')
ModelsDatabase(extension_dir=ROOT, custom_db_path=new_path).close()
raw = sqlite3.connect(new_path)
check('a new database is made at this version, with the table and its index',
      (version(raw), made(raw)), (str(SCHEMA_VERSION), (COLUMNS, 0, INDEX)))
raw.close()

# ------------------------------------------------------- an older copy refuses it
# A copy that knows only v49, opening the migrated library.
knows = database.SCHEMA_VERSION
database.SCHEMA_VERSION = 49
try:
    ModelsDatabase(extension_dir=ROOT, custom_db_path=path).close()
    refused = None
except Exception as error:
    refused = getattr(error, 'newer', None)
finally:
    database.SCHEMA_VERSION = knows
check('a copy that knows only v49 refuses the migrated database',
      (refused or {}).get('schema'), 50)

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
