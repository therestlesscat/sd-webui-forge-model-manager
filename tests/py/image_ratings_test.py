"""
Your rating of a Civitai image (#361): POST /model-manager/gallery/rate, and
the table it keeps, image_ratings.

What is checked here: the route takes form fields, and refuses a level
nobody gives - Blocked, Unknown, a word - and a request with no image, the
rating left as it was; with the Civitai Images tab off it answers 403. A
rating of an image not stored is kept, and stamped once a gallery stores the
image. A row holds a rating or Hidden: clearing the rating of a hidden image
keeps the row, hidden; clearing that of an image only rated takes the row
away; clearing that of a stored image whose record cannot be read is
refused, nothing changed. The ratings of a list longer than SQLite's bound values are read whole;
asked for the marks of stored images alone (#440), the lookup reads each
mark's record by its key, its work the same however many are stored.
What each gallery shows of a rating is held by the suites of those galleries
(gallery_tab_test, api_test, switch_counts_test, grid_query_test, cover_test).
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

opts = webui_stub.install()

try:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
except ImportError:
    print('fastapi is not installed; run this with the WebUI\'s python')
    sys.exit(0)

import fixtures                                          # noqa: E402
import model_manager.db.database as dbmod                # noqa: E402
from model_manager.api import setup_api                  # noqa: E402

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, facts = fixtures.build(os.path.join(TESTS, 'work', 'image_ratings'))
dbmod._db_instance = db
opts.model_manager_gallery_tab = True
client = TestClient((lambda app: (setup_api(app), app)[1])(FastAPI()))
VERSION = facts['version_ids'][0]


def rate(**fields):
    """The status and the level the route answers; the tile it answers with is gallery_tab_test's."""
    answer = client.post('/model-manager/gallery/rate', data={k: str(v) for k, v in fields.items()})
    body = answer.json()
    return answer.status_code, {k: body[k] for k in ('success', 'level') if k in body}


def row(image_id):
    found = db._get_connection().execute("SELECT user_nsfw_level, hidden FROM image_ratings WHERE image_id = ?",
                                         (image_id,)).fetchone()
    return tuple(found) if found else None


def stamped(image_id):
    return [r[0] for r in db._get_connection().execute(
        "SELECT effective_nsfw_level FROM image_galleries WHERE image_id = ?", (image_id,))]


db.store_images(VERSION, page=1, images=[{'id': 8001, 'url': 'https://example.invalid/8001.jpeg',
                                          'browsingLevel': 4, 'meta': {'prompt': 'a long enough prompt'}}])
check('361. rated X', (rate(image=8001, level=8), row(8001), stamped(8001)),
      ((200, {'success': True, 'level': 8}), (8, 0), [8]))
for level in ('32', '64', '3', 'PG', '-1'):
    check(f'361. a level nobody gives is refused ({level}), the rating as it was',
          (rate(image=8001, level=level)[0], row(8001), stamped(8001)), (400, (8, 0), [8]))
check('361. no image is refused', rate(level=8)[0], 400)
check('361. an image that is no number is refused before the route, as any form field', rate(image='x', level=8)[0],
      422)

opts.model_manager_gallery_tab = False
check('361. with the Civitai Images tab off: 403, the rating as it was', (rate(image=8001, level=1)[0], row(8001)),
      (403, (8, 0)))
opts.model_manager_gallery_tab = True

check('361. an image not stored: the rating is kept, no level to answer with',
      (rate(image=8002, level=2), row(8002)), ((200, {'success': True, 'level': None}), (2, 0)))
db.store_images(VERSION, page=2, images=[{'id': 8002, 'url': 'https://example.invalid/8002.jpeg',
                                          'browsingLevel': 16}])
check('361. stored later, it is stamped with the rating', stamped(8002), [2])

# A row holds a rating or Hidden (Hidden is set from #440's Hide; here by hand).
with db._cursor() as cursor:
    cursor.execute("UPDATE image_ratings SET hidden = 1 WHERE image_id = 8001")
check('361. clearing the rating of a hidden image keeps its row, hidden',
      (rate(image=8001, level='')[1], row(8001), stamped(8001)), ({'success': True, 'level': 4}, (None, 1), [4]))
check('361. clearing that of an image only rated takes its row', (rate(image=8002, level='')[0], row(8002)),
      (200, None))
check('361. clearing where there is no rating is no error', rate(image=8003, level='')[1],
      {'success': True, 'level': None})

# A stored record that cannot be read (nested too deep for the original
# Forge's Python, two.5; here, text that is no JSON): clearing its rating
# would leave the rating's level on its rows, with nothing saying it is yours.
db.store_images(VERSION, page=3, images=[{'id': 8004, 'url': 'https://example.invalid/8004.jpeg',
                                          'browsingLevel': 1}])
rate(image=8004, level=16)
with db._cursor() as cursor:
    cursor.execute("UPDATE image_records SET data = '{not json' WHERE image_id = 8004")
check('361. clearing the rating of a stored image whose record cannot be read is refused, nothing changed',
      (rate(image=8004, level='')[0], row(8004), stamped(8004)), (409, (16, 0), [16]))

for n in range(1200):
    db._get_connection().execute("INSERT INTO image_ratings (image_id, user_nsfw_level, updated_at) VALUES (?, 1, 'x')",
                                 (100000 + n,))
db._get_connection().commit()
asked = list(range(100000, 101200)) + [None, 'not an id']
check('361. the ratings of 1,200 images read whole, past SQLite\'s bound values',
      len(db.image_ratings(asked)), 1200)

# Only of images whose record is stored (#440, the Civitai Browser's): each
# mark found looked up by its key, never a list of every record made first -
# that form read the whole table, 916 to 934 ms on one library's 333,212
# records for 100 or 400 ids. Counted in SQLite's steps, with more records
# stored and the same ask.
conn = db._get_connection()
for n in range(40):
    conn.execute("INSERT INTO image_records (image_id, url, data) VALUES (?, '', '{}')", (100000 + n,))
conn.commit()


def steps_of_stored_lookup():
    count = [0]

    def tick():
        count[0] += 1
    conn.set_progress_handler(tick, 1)
    try:
        found = db.image_ratings(list(range(100000, 100100)), stored=True)
    finally:
        conn.set_progress_handler(None, 1)
    return found, count[0]


found, few = steps_of_stored_lookup()
conn.executemany("INSERT INTO image_records (image_id, url, data) VALUES (?, '', '{}')",
                 [(900000 + n,) for n in range(5000)])
conn.commit()
_, many = steps_of_stored_lookup()
check('440. the marks of stored images alone: of 100 asked, the 40 whose record is stored', sorted(found),
      list(range(100000, 100040)))
check('440. and the lookup\'s work stays as it was with 5,000 more records stored', (many <= few * 1.2, few, many)[0],
      True)

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
