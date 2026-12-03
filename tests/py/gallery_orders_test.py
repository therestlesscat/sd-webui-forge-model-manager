"""
The Civitai Images tab's orders (#444, #360): Shuffled - the seed's order,
as the tab always was - Newest first, Oldest first, Checkpoint A to Z, and
Image id highest first. Each fills the level's sort key in the seed's score's
place; the image id breaks a tie in the order's direction, so a page never
takes another's images. Grouped, each group is placed by its first image under
the order, and shows its first four. Shuffled runs the statements it ran
before, word for word, and the Checkpoint order's work grows with the images,
no faster.

Through the HTTP endpoints where a page is read, so that on the code before
the orders every check that needs one fails rather than the suite stopping
at an import; the statements and the work through the database's own read.
"""
import hashlib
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
import model_manager.db.database as dbmod                # noqa: E402
from model_manager.api import setup_api                  # noqa: E402
from model_manager.db.gallery_ops import Scope           # noqa: E402
from model_manager.gallery import ALL                    # noqa: E402

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, facts = fixtures.build(os.path.join(TESTS, 'work', 'gallery_orders'))
dbmod._db_instance = db
opts.model_manager_gallery_tab = True
import model_manager.gallery as gallery_module        # noqa: E402
gallery_module.TILE_PART = 10
opts.model_manager_gallery_hide_nsfw = False
client = TestClient((lambda app: (setup_api(app), app)[1])(FastAPI()))

# ------------------------------------------------------------ the images
# Two versions of two models. Each image made on a day of its own, but two
# made the same moment; each naming a checkpoint - in either case, one naming
# none, one a checkpoint row with no name, one two checkpoints, the first by
# position deciding - and some sharing a prompt.
with db._cursor() as cursor:
    for table in ('image_galleries', 'images', 'image_records', 'image_resources', 'image_prompts'):
        cursor.execute(f'DELETE FROM {table}')
    cursor.execute('SELECT v.id, v.model_id FROM versions v WHERE v.id IN (%s) ORDER BY v.id'
                   % ','.join('?' * len(facts['version_ids'])), facts['version_ids'])
    seen, chosen = set(), []
    for version_id, model_id in cursor.fetchall():
        if model_id not in seen:
            seen.add(model_id)
            chosen.append((version_id, model_id))
(V0, M0), (V1, M1) = chosen[:2]

NAMES = ['alpha', 'Beta', 'gamma', 'Delta', 'epsilon']
SAME_MOMENT = (110, 111)
NO_CHECKPOINT, NO_NAME, TWO = 113, 114, 115
made, named = {}, {}


def record(image_id, day):
    when = '2026-01-%02dT12:00:00.000Z' % day
    if image_id in SAME_MOMENT:
        when = '2026-01-30T08:00:00.000Z'
    made[image_id] = when
    if image_id == NO_CHECKPOINT:
        resources = [{'type': 'lora', 'name': 'a lora', 'modelVersionId': 1}]
        named[image_id] = None
    elif image_id == NO_NAME:
        resources = [{'type': 'checkpoint', 'name': ''}]
        named[image_id] = None
    elif image_id == TWO:
        resources = [{'type': 'checkpoint', 'name': 'zeta'}, {'type': 'checkpoint', 'name': 'Aaa'}]
        named[image_id] = 'zeta'
    else:
        named[image_id] = NAMES[image_id % len(NAMES)]
        resources = [{'type': 'lora', 'name': 'first a lora'}, {'type': 'checkpoint', 'name': named[image_id]}]
    return {'id': image_id, 'url': 'https://image.civitai.com/x/%d.jpeg' % image_id, 'width': 512, 'height': 768,
            'createdAt': when, 'browsingLevel': 1,
            'meta': {'prompt': 'a cat %d' % (image_id % 3), 'civitaiResources': resources}}


# A seed of its own, so the shuffled order - and what the code before the
# orders answers - is the same at every run.
client.post('/model-manager/gallery/seed', data={'seed': 12345})

FIRST = list(range(101, 119))      # 18 images in the first version's gallery
SECOND = list(range(201, 207))     # 6 in the second's
db.store_images(V0, page=1, images=[record(i, i - 100) for i in FIRST])
db.store_images(V1, page=1, images=[record(i, i - 200 + 3) for i in SECOND])
EVERY = FIRST + SECOND


def browse(**params):
    answer = client.get('/model-manager/gallery/browse', params=params)
    return answer.json() if answer.status_code == 200 else {'status': answer.status_code}


def pages(**params):
    """Each part of a level, in order: the image ids of each."""
    found, page = [], 1
    while page < 20:
        data = browse(page=page, **params)
        found.append([t['image']['id'] for t in data.get('tiles') or [] if t.get('kind') == 'image'])
        if not data.get('more'):
            return found
        page += 1
    return found


flat = lambda parts: [i for part in parts for i in part]
newest = sorted(EVERY, key=lambda i: (made[i], i), reverse=True)

# ------------------------------------------------------------ Newest first
parts = pages(order='newest')
check('444. Newest first: page after page, newest first', flat(parts), newest)
check('444.     more than one page', len(parts) > 1, True)
check('444.     two images of one moment: the higher id first', [i for i in flat(parts) if i in SAME_MOMENT], [111, 110])
check('444.     no image on two pages, none on neither', sorted(flat(parts)), sorted(EVERY))
check('444. Oldest first: the other way, the lower id first at a tie',
      flat(pages(order='oldest')), sorted(EVERY, key=lambda i: (made[i], i)))

# ------------------------------------------------------------ Checkpoint A to Z
def by_checkpoint(i):
    name = named[i]
    return (name is None, (name or '').lower(), i)


parts = pages(order='checkpoint')
check('444. Checkpoint A to Z: by the name, letter case ignored ("alpha" before "Beta"), then the id',
      flat(parts), sorted(EVERY, key=by_checkpoint))
check('444.     an image naming no checkpoint, and one whose checkpoint has no name, last',
      flat(parts)[-2:], sorted([NO_CHECKPOINT, NO_NAME]))
check('444.     two checkpoint rows: the first by position decides ("zeta", not "Aaa")',
      flat(parts).index(TWO) > max(flat(parts).index(i) for i in EVERY if named[i] and named[i].lower() < 'zeta'), True)

# ------------------------------------------------------------ Image id
check('444. Image id, highest first', flat(pages(order='id')), sorted(EVERY, reverse=True))
check('444. an order the tab has no name for is refused',
      client.get('/model-manager/gallery/browse', params={'order': 'random'}).status_code, 400)
shuffled = flat(pages())
check('444. no order: the seed\'s, as before; Shuffled named, the same', flat(pages(order='shuffled')), shuffled)


# ------------------------------------------------------------ groups under an order
def groups(group, **params):
    """Every group of a grouping, part after part: each key with its previews' ids."""
    found, page = [], 1
    while page < 20:
        data = browse(group=group, page=page, **params)
        found += [(t['group']['key'], [im['id'] for im in t['images']]) for t in data.get('tiles') or []
                  if t.get('kind') == 'group']
        if not data.get('more'):
            return found
        page += 1
    return found


by_model = groups('model', order='newest')
newest_of = {M0: [i for i in newest if i in FIRST], M1: [i for i in newest if i in SECOND]}
first_group = max((M0, M1), key=lambda m: (made[newest_of[m][0]], newest_of[m][0]))
check('444. Group by Model under Newest first: the group holding the newest image first',
      [key for key, _ in by_model][:1], [f'v{first_group}'])
check('444.     each group\'s previews its newest four',
      dict(by_model), {f'v{m}': newest_of[m][:4] for m in (M0, M1)})
days = [key for key, _ in groups('day', order='newest')]
check('444. Day groups under Newest first: newest day first', days, sorted(days, reverse=True))
check('444.     and under Oldest first, oldest day first', [key for key, _ in groups('day', order='oldest')],
      sorted(days))
prompts = groups('prompt', order='checkpoint')
check('444. Prompt groups under Checkpoint A to Z: each placed by its first image under it',
      [previews[0] for _, previews in prompts],
      sorted([previews[0] for _, previews in prompts], key=by_checkpoint))
check('444.     each group\'s previews in that order',
      all(previews == sorted(previews, key=by_checkpoint) for _, previews in prompts) and bool(prompts), True)

# ------------------------------------------------------------ the kept group list
# Kept by every part of the scope: the order changed alone is another list.
first = [key for key, _ in groups('day', order='newest')]
check('444. the order changed alone between two requests: the groups not kept from the other',
      [key for key, _ in groups('day', order='oldest')], list(reversed(first)))

# A kept list is worked out again when a key it is ordered by changes and
# no count does: a checkpoint renamed, a date changed, by a store.
check('444. Group by Model under Checkpoint A to Z, before: the first model\'s group first',
      [key for key, _ in groups('model', order='checkpoint')][:1], [f'v{M0}'])
check('444. under Newest first, before: the first model\'s group first, the moment two images share',
      [key for key, _ in groups('model', order='newest')][:1], [f'v{M0}'])
with db._cursor() as cursor:
    cursor.execute("UPDATE image_resources SET name = '0000 first' WHERE image_id = 206 AND role = 'checkpoint'")
    cursor.execute("UPDATE images SET created_at = '2027-01-01T00:00:00.000Z' WHERE id = 201")
renamed = groups('model', order='checkpoint')
check('444. a checkpoint renamed, no count changed: the groups placed again, not kept',
      ([key for key, _ in renamed][:1], renamed[0][1][:1] if renamed else None), ([f'v{M1}'], [206]))
redated = groups('model', order='newest')
check('444. a date changed, no count changed: the groups placed again under Newest first',
      ([key for key, _ in redated][:1], redated[0][1][:1] if redated else None), ([f'v{M1}'], [201]))
with db._cursor() as cursor:
    cursor.execute("UPDATE image_resources SET name = ? WHERE image_id = 206 AND role = 'checkpoint'", (named[206],))
    cursor.execute("UPDATE images SET created_at = ? WHERE id = 201", (made[201],))

# ------------------------------------------------------------ a rating
# The rate route finds one image, which no order changes: its level is filled
# by the seed's score, whatever order the page is in.
conn = db._get_connection()
said = []
from model_manager.api.gallery import rated_tile           # noqa: E402
conn.set_trace_callback(said.append)
try:
    drawn = rated_tile(db, 12345, ALL, FIRST[0])
finally:
    conn.set_trace_callback(None)
fill = [s for s in said if 'CREATE TEMP TABLE' in s]
check('444. a rated tile\'s level is filled by the seed\'s score', (bool(drawn.get('tile')), len(fill),
      bool(fill) and '2654435761' in fill[0]), (True, 1, True))
# And through the route, an order sent beside the rating as the page sends
# its other fields (a guard: the route takes none, and must not come to).
asked = []
level_of = db.gallery_level
db.gallery_level = lambda seed, scope: (asked.append(getattr(scope, 'order', 'shuffled')), level_of(seed, scope))[1]
try:
    for order in ('checkpoint', 'newest'):
        client.post('/model-manager/gallery/rate', data={'image': FIRST[1], 'level': '2', 'order': order})
finally:
    db.gallery_level = level_of
check('444. the rate route, sent Checkpoint and Newest first, fills its level by the seed\'s score (a guard)',
      asked, ['shuffled', 'shuffled'])


# ------------------------------------------------------------ Shuffled: today's statements
# Every statement a level runs with no filter and no order - the fill, the
# counts, a page, groups, a find - word for word as before the orders: the
# SHA-1 of each, taken from the code before them, its first words beside.
def level_statements():
    said = []
    conn.set_trace_callback(said.append)
    try:
        with db.gallery_level(12345, Scope()) as read:
            read.counts()
            read.image_keys(0, 11)
            read.groups('model')
            read.groups('day')
            read.groups('loras')
            read.find(FIRST[0])
    finally:
        conn.set_trace_callback(None)
    return [(hashlib.sha1(s.encode('utf-8')).hexdigest()[:12], ' '.join(s.split())[:48]) for s in said]


BEFORE = json.load(open(os.path.join(TESTS, 'gallery_level_statements.json'), encoding='utf-8'))
now = level_statements()
check('444. Shuffled, no filter: every statement a level runs is word for word as before the orders',
      [h for h, _ in now], [h for h, _ in BEFORE])
for (h, words), (want, was) in zip(now, BEFORE):
    if h != want:
        fails.append(f'    changed: {words!r}, was {was!r}')


# ------------------------------------------------------------ the work
# The Checkpoint order looks each image's name up by its key: its steps grow
# with the images, never with the images times the resources. Counted in
# SQLite's steps, by the hundred, for a level filled with every filter, with
# 1,000 more images stored and again with 4,000.
def steps(scope):
    count = [0]

    def tick():
        count[0] += 1
    conn.set_progress_handler(tick, 100)
    try:
        with db.gallery_level(12345, scope) as read:
            read.counts()
    finally:
        conn.set_progress_handler(None, 100)
    return count[0]


def add(start, n):
    rows = range(start, start + n)
    conn.executemany("INSERT INTO images (id, width, height, media_type, created_at) VALUES (?, 512, 768, 'image', ?)",
                     [(i, '2025-06-01T00:00:00.000Z') for i in rows])
    conn.executemany('INSERT INTO image_galleries (version_id, image_id, page, position, effective_nsfw_level) '
                     'VALUES (?, ?, 1, 0, 1)', [(V0, i) for i in rows])
    conn.executemany("INSERT INTO image_resources (image_id, position, role, type, name) VALUES (?, ?, ?, ?, ?)",
                     [(i, p, role, role, 'n%d' % (i % 97)) for i in rows
                      for p, role in enumerate(('lora', 'checkpoint', 'lora'))])
    conn.commit()


with db._cursor() as cursor:
    cursor.execute('SELECT base_model FROM versions WHERE id = ?', (V0,))
    base = cursor.fetchone()[0] or ''
try:
    EVERY_FILTER = Scope(base_models=[base], commercial=['None', 'Image', 'Rent', 'RentCivit', 'Sell', 'Unknown'],
                         types=['Checkpoint', 'LORA', 'LoCon', 'TextualInversion', 'VAE', ''], media=['image'],
                         order='checkpoint')
except TypeError:
    EVERY_FILTER = None
check('444. a level can be asked in an order', EVERY_FILTER is not None, True)
if EVERY_FILTER is not None:
    add(500000, 1000)
    small = steps(EVERY_FILTER)
    add(600000, 3000)
    large = steps(EVERY_FILTER)
    check('444. Checkpoint A to Z with every filter: four times the images, at most 4.6 times the work',
          (large <= small * 4.6, small, large), (True, small, large))

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
