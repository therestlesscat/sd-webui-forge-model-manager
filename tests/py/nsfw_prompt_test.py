"""
An image rated PG whose prompt asks for something explicit is not PG.

A short list of words, bundled and added to in the settings, raises a PG or
PG-13 image whose prompt uses one to X - everywhere, because image_level()
is what every view judges by. Stored images carry the verdict stamped when
they were stored, so a change of words restamps them, once, from the stored
payloads; a safe cover that is no longer safe is cleared, and the grid falls
back to the version's first image that still is.

The words here are made up. The prompt cases (tests/nsfw_prompt_cases.json)
are also what the level stamped for the browser is checked against: the
browser reads the server's verdict rather than judging with a copy.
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

opts = webui_stub.install()

try:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
except ImportError:
    print('fastapi is not installed; run this with the WebUI\'s python')
    sys.exit(0)

import fixtures                                          # noqa: E402
from model_manager.db import GridQuery                 # noqa: E402
import model_manager.db.database as dbmod                # noqa: E402
import model_manager.nsfw as nsfw                        # noqa: E402
import model_manager.prompt_levels as prompt_levels      # noqa: E402
from model_manager.api import setup_api                  # noqa: E402

WORK = os.path.join(TESTS, 'work', 'nsfw_prompt')
os.makedirs(WORK, exist_ok=True)

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


CASES = json.load(open(os.path.join(TESTS, 'nsfw_prompt_cases.json'), encoding='utf-8'))

# The bundled list, stood in by a file of made-up words.
bundled = os.path.join(WORK, 'words.txt')
open(bundled, 'w', encoding='utf-8').write('# a comment\n' + '\n'.join(CASES['words']) + '\n')
nsfw.PROMPT_WORDS_FILE = bundled
nsfw._bundled = None

# --------------------------------------------------------------- the rule
for case in CASES['cases']:
    check(case['why'], nsfw.image_level(case['image']), case['level'])

check('Civitai\'s rating itself is kept apart', nsfw.rated_level({'browsingLevel': 1,
      'meta': {'prompt': 'zorp'}}), 1)
check('the bundled list is read, its comments not',
      sorted(nsfw.prompt_words()), sorted(CASES['words']))

opts.model_manager_nsfw_prompt_words = 'Glorb, snib\nquux'
check('words added in the settings count too, commas or lines, any case',
      nsfw.image_level({'browsingLevel': 1, 'meta': {'prompt': 'a quux'}}), nsfw.X)
before = nsfw.prompt_words_fingerprint()
opts.model_manager_nsfw_prompt_words = ''
check('and the fingerprint follows the words', before != nsfw.prompt_words_fingerprint())

# A stripped showcase is judged by Civitai's rating: Civitai strips by its own.
flagged_pg = {'url': 'https://example.invalid/f.jpeg', 'browsingLevel': 1, 'meta': {'prompt': 'zorp'}}
clean_pg = {'url': 'https://example.invalid/c.jpeg', 'browsingLevel': 1, 'meta': {'prompt': 'a cat'}}
check('a showcase of PG images is still "maybe stripped", a flagged one among them or not',
      nsfw.showcase_is_complete([flagged_pg, clean_pg]), False)
check('its safe cover is the first image that is safe by prompt as well',
      nsfw.version_covers([flagged_pg, clean_pg], complete=True),
      ('https://example.invalid/f.jpeg', 'https://example.invalid/c.jpeg'))

# ---------------------------------------------------- stored images, stamped
db, facts = fixtures.build(WORK)
dbmod._db_instance = db
version = facts['version_ids'][0]
path = next(p for p in facts['linked_paths'] if db.get_version(p)['id'] == version)
with db._cursor() as cursor:
    cursor.execute("DELETE FROM image_galleries WHERE version_id = ?", (version,))
snib_pg = {'id': 9101, 'url': 'https://example.invalid/snib.jpeg', 'browsingLevel': 1,
           'meta': {'prompt': 'a snib, 1girl'}}
zorp_pg = {'id': 9102, 'url': 'https://example.invalid/zorp.jpeg', 'browsingLevel': 1,
           'meta': {'prompt': 'a zorp'}}
plain_pg = {'id': 9103, 'url': 'https://example.invalid/plain.jpeg', 'browsingLevel': 1,
            'meta': {'prompt': 'a quiet lake'}}
db.store_images(version, 1, [snib_pg, zorp_pg, plain_pg])


def stored(image_id):
    with db._cursor() as cursor:
        cursor.execute("SELECT effective_nsfw_level FROM image_galleries WHERE image_id = ?", (image_id,))
        return cursor.fetchone()[0]


check('an image is judged by its prompt when stored', (stored(9101), stored(9102), stored(9103)),
      (1, nsfw.X, 1))
check('so a gallery with NSFW hidden leaves it out',
      [i['id'] for i in db.get_images(version, max_nsfw_level=nsfw.SFW_MAX)], [9101, 9103])

# The words change: "snib" is added. Its image was stored as PG.
prompt_levels.bring_up_to_date(db)            # the current words, recorded
with db._cursor() as cursor:
    cursor.execute("UPDATE versions SET safe_cover_url = ? WHERE id = "
                   "(SELECT version_id FROM files WHERE file_path = ?)",
                   ('https://example.invalid/snib.jpeg', path))
# Another version's safe cover in the address Civitai gives a showcase -
# .../<key>/original=true/<its number>.jpeg - of an image its gallery stores
# as .../<key>/original=true/<key>.jpeg: one image, found by its key (0.87.4).
KEY = '0d3c1f2a-3333-4a5b-8c9d-cccccccccccc'
other = facts['version_ids'][1]
db.store_images(other, 9, [{'id': 9104, 'url': f'https://image.civitai.com/key/{KEY}/original=true/{KEY}.jpeg',
                            'browsingLevel': 1, 'meta': {'prompt': 'another snib'}}])
with db._cursor() as cursor:
    cursor.execute("UPDATE versions SET safe_cover_url = ? WHERE id = ?",
                   (f'https://image.civitai.com/key/{KEY}/original=true/9104.jpeg', other))
opts.model_manager_nsfw_prompt_words = 'snib'
changed = prompt_levels.bring_up_to_date(db)
check('a change of words restamps what is stored', (changed >= 1, stored(9101)), (True, nsfw.X))
with db._cursor() as cursor:
    cursor.execute("SELECT safe_cover_url FROM versions WHERE id = "
                   "(SELECT version_id FROM files WHERE file_path = ?)", (path,))
    check('a safe cover no longer safe is cleared', cursor.fetchone()[0], '')
    cursor.execute("SELECT safe_cover_url FROM versions WHERE id = ?", (other,))
    check('and one the showcase spells another way, found by the image\'s key', cursor.fetchone()[0], '')
# The card shows its model's newest version: this one, made so - the fixture's
# two share a date, which a tie decides (grid_query_test.py).
with db._cursor() as cursor:
    cursor.execute("UPDATE versions SET published_at = '2026-06-01T00:00:00Z' WHERE id = ?", (version,))
rows, _ = db.query_models_grouped(GridQuery(limit=500))
preview = next(r for r in rows if r['id'] == version)['preview_url']
check('and the grid shows the version\'s first image still safe', preview,
      'https://example.invalid/plain.jpeg')
check('the same words again restamp nothing', prompt_levels.bring_up_to_date(db), None)
opts.model_manager_nsfw_prompt_words = ''
prompt_levels.bring_up_to_date(db)
check('taking a word out puts Civitai\'s rating back', stored(9101), 1)

# -------------------------------------------------- run in the background
# At start, and on each settings save. Asked again mid-pass, it runs once
# more afterwards - with the words as they are then - and never two at once.
import threading                                          # noqa: E402
import time                                               # noqa: E402
from model_manager.jobs import jobs                       # noqa: E402
passes, overlapping, busy = [], [], threading.Event()
def slow_pass(db_, *args):
    if busy.is_set():
        overlapping.append(True)
    busy.set()
    time.sleep(0.2)
    passes.append(1)
    busy.clear()
real_pass = prompt_levels.bring_up_to_date
prompt_levels.bring_up_to_date = slow_pass
try:
    for _ in range(3):
        prompt_levels.start_in_background()
    for _ in range(50):
        time.sleep(0.05)
        if not jobs.running('restamp'):
            break
finally:
    prompt_levels.bring_up_to_date = real_pass
check('three asks while one runs: that pass and one more, never two at once',
      (len(passes), overlapping), (2, []))

# ------------------------------------------------ one of the long jobs (#98)
# A restamp is a kind in model_manager.jobs, as a sync and a scan are: the
# registry knows it runs, and what the page is told is that job's progress.
release = threading.Event()
prompt_levels.bring_up_to_date = lambda db_, *a, **k: release.wait(5)
try:
    prompt_levels.start_in_background()
    check('a pass that runs is a running job of its kind', jobs.running('restamp'), True)
    found = jobs.progress('restamp')
    check('and the page is told that job\'s progress',
          found is not None and found.to_dict() == prompt_levels.progress(), True)
finally:
    release.set()
    prompt_levels.bring_up_to_date = real_pass
jobs.join(5)
check('ended, it runs no more', jobs.running('restamp'), False)

# -------------------------------------------------- how far it has got
# The page shows a bar while stored images are judged again, then what
# changed. So a pass reports as it goes, and says how it ended.
reports = []
real_restamp = db.restamp_image_levels
def watched_restamp(progress=None):
    def report(judged, total):
        reports.append((judged, total))
        progress(judged, total)
    return real_restamp(progress=report)
db.restamp_image_levels = watched_restamp

import model_manager.db.images_ops as images_ops         # noqa: E402
images_ops.ImagesOps.RESTAMP_REPORT_EVERY = 1              # a report per image, on a small library
opts.model_manager_nsfw_prompt_words = 'zorp snib'
dbmod._db_instance = db
prompt_levels.start_in_background()
check('asked for, a pass is running at once, before its thread has read anything',
      prompt_levels.progress()['state'], 'running')
for _ in range(100):
    time.sleep(0.05)
    if prompt_levels.progress()['state'] != 'running':
        break
state = prompt_levels.progress()
with db._cursor() as cursor:
    cursor.execute("SELECT COUNT(*) FROM images")
    images = cursor.fetchone()[0]
check('it reports from none judged to all of them, never going back',
      (reports[:1] and reports[0], reports[-1:] and reports[-1],
       all(a[0] <= b[0] for a, b in zip(reports, reports[1:]))),
      ((0, images), (images, images), True))
check('and ends done, saying how many of how many changed',
      (state['state'], state['total'], state['changed'] >= 1), ('done', images, True))

prompt_levels.start_in_background()
for _ in range(100):
    time.sleep(0.05)
    if prompt_levels.progress()['state'] != 'running':
        break
check('asked again with nothing to change: done, and nothing judged',
      (prompt_levels.progress()['state'], prompt_levels.progress()['changed']), ('done', None))

def broken(db_, *args):
    raise RuntimeError('the database is locked')
prompt_levels.bring_up_to_date = broken
try:
    prompt_levels.start_in_background()
    for _ in range(100):
        time.sleep(0.05)
        if prompt_levels.progress()['state'] != 'running':
            break
finally:
    prompt_levels.bring_up_to_date = real_pass
check('a pass that fails says so, and why',
      (prompt_levels.progress()['state'], prompt_levels.progress()['error']), ('failed', 'the database is locked'))
found = jobs.progress('restamp')
check('on its job\'s progress, as a sync\'s failure is',
      found and (found.to_dict()['state'], found.to_dict()['error']), ('failed', 'the database is locked'))

from fastapi import FastAPI as _FastAPI                   # noqa: E402
import model_manager.api.settings as settings_api        # noqa: E402
_app = _FastAPI()
settings_api.register(_app)
answer = TestClient(_app).get('/model-manager/settings/nsfw-levels').json()
check('the page is told the same', (answer['success'], answer['state'], answer['error']),
      (True, 'failed', 'the database is locked'))
db.restamp_image_levels = real_restamp
opts.model_manager_nsfw_prompt_words = ''
images_ops.ImagesOps.RESTAMP_REPORT_EVERY = 2000

# ------------------------------------------------------ for the browser
# The browser no longer judges: every image it is sent carries the verdict,
# stamped here - so the shared cases are the stamp's cases now.
import copy                                              # noqa: E402
stamped = nsfw.stamp_levels([copy.deepcopy(c['image']) for c in CASES['cases']])
for case, image in zip(CASES['cases'], stamped):
    check('stamped: ' + case['why'], image['mm_level'], case['level'])
    check('and says whether the prompt is why: ' + case['why'], image['mm_level_from_prompt'],
          case['level'] != nsfw.rated_level(case['image']))
check('anything that is not an image is left alone', nsfw.stamp_levels([None, 'x']), [None, 'x'])
# Checked in the browser too until it stopped judging: how a rating is read.
check('Civitai\'s integer outranks the old string',
      nsfw.rated_level({'browsingLevel': 16, 'nsfwLevel': 'None'}), 16)
check('the old strings: Soft is PG-13, Mature is R',
      [nsfw.rated_level({'nsfwLevel': 'Soft'}), nsfw.rated_level({'nsfwLevel': 'Mature'})], [2, 4])
check('and nothing to go on is Unknown', nsfw.rated_level({}), 64)
check('and no images, none', nsfw.stamp_levels(None), None)
client = TestClient((lambda app: (setup_api(app), app)[1])(FastAPI()))
check('the words are not sent to the browser any more',
      client.get('/model-manager/nsfw-prompt-words').status_code, 404)

# ----------------------------------------------------- the stale covers, once (0.87.4)
# Before 0.87.4 the rule that clears a safe cover now above PG-13 compared
# whole addresses, and Civitai spells one image two ways: covers it should
# have cleared are still stored. The first pass after updating clears them
# once, the words unchanged, and never again.
STALE = '0d3c1f2a-4444-4a5b-8c9d-dddddddddddd'
LATER = '0d3c1f2a-5555-4a5b-8c9d-eeeeeeeeeeee'
held_versions = facts['version_ids'][2:4]
for n, key in enumerate((STALE, LATER)):
    db.store_images(held_versions[n], 9, [{'id': 9110 + n, 'browsingLevel': 8,
                                          'url': f'https://image.civitai.com/key/{key}/original=true/{key}.jpeg'}])
def safe_cover_of(version_id):
    with db._cursor() as cursor:
        cursor.execute("SELECT safe_cover_url FROM versions WHERE id = ?", (version_id,))
        return cursor.fetchone()[0]
def set_safe_cover(version_id, key, number):
    with db._cursor() as cursor:
        cursor.execute("UPDATE versions SET safe_cover_url = ? WHERE id = ?",
                       (f'https://image.civitai.com/key/{key}/original=true/{number}.jpeg', version_id))
prompt_levels.bring_up_to_date(db)                         # the words as they are, recorded
set_safe_cover(held_versions[0], STALE, 9110)
db.set_info('safe_covers_by_image_id', '')                  # as a library from before 0.87.4
check('the words unchanged: no restamp to run', prompt_levels.bring_up_to_date(db), None)
check('a safe cover the old rule left, its image X: cleared at the first pass, and the pass marked done',
      (safe_cover_of(held_versions[0]), db.get_info('safe_covers_by_image_id')), ('', '1'))
set_safe_cover(held_versions[1], LATER, 9111)
prompt_levels.bring_up_to_date(db)
check('once: a later pass, the words unchanged, clears nothing', safe_cover_of(held_versions[1]),
      f'https://image.civitai.com/key/{LATER}/original=true/9111.jpeg')

# ----------------------------------------------------- the list that ships
nsfw.PROMPT_WORDS_FILE = os.path.join(ROOT, 'model_manager', 'data', 'nsfw_prompt_words.txt')
nsfw._bundled = None
check('the bundled list is there, and has words', len(nsfw.prompt_words()) >= 1)

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
