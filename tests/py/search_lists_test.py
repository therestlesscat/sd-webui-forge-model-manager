"""
The Model Manager's search by a list of ids or hashes (#456).

version:, model: and hash: took one value: version:101,102 failed the
all-digits test and was searched as text - file names, trained words, model
names and tags - which matched nothing. Now each takes a comma-separated
list, a space allowed around a comma, any of which matches. file: and path:
keep one value, as a name or a path can hold a comma.

Here, on a made-up library: lists of each kind, two versions of one model
in one list, an id the library does not hold, the shapes that stay text,
one value as before, and the sync dialog's "scope results", which reads the
same filters.
"""
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402
webui_stub.install()

import model_manager.db.database as dbmod                # noqa: E402
from model_manager.db import ModelsDatabase, GridQuery   # noqa: E402
from model_manager.api.models import filter_files        # noqa: E402

WORK = os.path.join(TESTS, 'work', 'search_lists_test')
shutil.rmtree(WORK, ignore_errors=True)
os.makedirs(WORK, exist_ok=True)

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db = ModelsDatabase(WORK, custom_db_path=os.path.join(WORK, 'library.db'))
dbmod._db_instance = db


GB = 1024 ** 3


def held(model_id, version_id, name, published, sha256, base='SD 1.5', size=GB):
    """A file of a Civitai version, its model known; its path."""
    path = os.path.join(WORK, name)
    db.upsert_civitai_model({'id': model_id, 'name': 'Model %d' % model_id, 'type': 'LORA'})
    db.upsert_version({'file_path': path, 'file_name': name, 'file_extension': '.safetensors',
                       'id': version_id, 'model_id': model_id, 'has_civitai_data': True,
                       'published_at': published, 'file_hashes': {'SHA256': sha256},
                       'base_model': base, 'file_size': size})
    return path


# Model 60 has two versions held, the newer published later; 70, 80 and 90
# one each. Each version's id differs from its model's, and each hash from
# every other, so a list read as the wrong kind finds nothing it should.
# 70 alone is on SDXL, and 80 alone is over 2 GB, for a list beside a filter.
F6001 = held(60, 6001, 'sixty_old.safetensors', '2024-01-01T00:00:00Z', 'AAAA1111')
F6002 = held(60, 6002, 'sixty_new.safetensors', '2024-06-01T00:00:00Z', 'AAAA2222')
F7001 = held(70, 7001, 'seventy.safetensors', '2024-02-01T00:00:00Z', 'BBBB1111', base='SDXL 1.0')
F8001 = held(80, 8001, 'eighty.safetensors', '2024-03-01T00:00:00Z', 'CCCC1111', size=3 * GB)
F9001 = held(90, 9001, 'a,b.safetensors', '2024-04-01T00:00:00Z', 'DDDD1111')


def cards(search, **filters):
    """The cards a search shows, as (model, version shown, versions counted), in model order."""
    found, _ = db.query_models_grouped(GridQuery(search=search, limit=100, **filters))
    return sorted((c['model_id'], c['id'], c['local_version_count']) for c in found)


def models(search, **filters):
    return [m for m, _, _ in cards(search, **filters)]


# ------------------------------------------------------------------- lists
check('version: two held versions of two models: both cards', models('version:7001,8001'), [70, 80])
check('model: two held models: both cards', models('model:70,80'), [70, 80])
check('version: two versions of one model: one card, on the newer, counting both',
      cards('version:6001,6002'), [(60, 6002, 2)])
check('a version the library does not hold: the held ones alone', models('version:7001,99999'), [70])
check('a space after a comma: as without', models('version:7001, 8001'), [70, 80])
check('spaces on both sides of a comma, and after the colon, in model:', models('model: 70 , 80'), [70, 80])
check('hash: two files of two models: both cards', models('hash:AAAA1111,bbbb1111'), [60, 70])
check('hash: a space after a comma', models('hash:CCCC1111, DDDD1111'), [80, 90])

# ------------------------------------------------- a list beside a filter
# The hash list's OR stays inside its own condition, and a list's values
# take their place among the other filters' (a size bound comes first).
check('hash: a list and a base model: only the files on that base',
      models('hash:AAAA1111,BBBB1111', base_model='SDXL 1.0'), [70])
check('version: a list and a minimum size: only the files that size',
      models('version:8001,7001', min_size_gb=2), [80])

# ------------------------------------------------- what stays text, as today
for search in ('version:7001,,8001', 'version:7001,', 'version:abc', 'version:7001 version:8001',
               'model:70 version:7001'):
    check('"%s" is searched as text, and finds nothing' % search, models(search), [])

# ------------------------------------------------------ one value, as today
check('version: one id', cards('version:6001'), [(60, 6001, 1)])
check('model: one id, every held version counted', cards('model:60'), [(60, 6002, 2)])
check('hash: one hash', models('hash:CCCC1111'), [80])
for search in ('hash:CCCC1111,', 'hash:,'):
    check('"%s", with an empty part, is matched whole, as one hash was' % search, models(search), [])
check('file: a name holding a comma is one value', models('file:a,b'), [90])
check('path: one path', models('path:' + F8001), [80])

# ----------------------------------------------------- "scope results"
# The sync dialog's scope works on models: every held file of each model the
# filters reach, as it does for one id (filter_files).
paths, total = filter_files(db, GridQuery(search='version:6001,7001'))
check('scope results with a version: list: every held file of the models it reaches',
      (sorted(paths), total), (sorted([F6001, F6002, F7001]), 2))

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
