"""
The Generations tab's orders (#478): Newest first, as the tab always was,
Oldest first, Shuffled by the tab's own seed, and Checkpoint A to Z. Each is
the key every read of a level follows, so a level's tiles, a group's first
images and a page's cut all follow it; under Oldest first a group is dated by
its oldest image, the one it is placed by. Shuffled places each tile by the
seed's score of one number - its own key where that is a number, else its
lowest image id - so a big batch is no likelier to come first, and a tile
keeps its place whatever the NSFW switch or a search leaves of it; a batch
opened keeps press order. The banner's counts never pay for an order, and
Checkpoint A to Z's work grows with the batches, not with batches times names.

Through the HTTP endpoints, so that on the code before the orders each check
that needs one fails rather than the suite stopping at an import.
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

WORK = os.path.join(TESTS, 'work', 'generations_order')
opts = webui_stub.install()

try:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
except ImportError:
    print('fastapi is not installed; run this with the WebUI\'s python')
    sys.exit(0)

import fixtures                                          # noqa: E402
import model_manager.db.database as dbmod                # noqa: E402
import model_manager.gallery as gallery_module           # noqa: E402
from model_manager.api import generations as api         # noqa: E402
from model_manager.db.gallery_ops import score           # noqa: E402
from model_manager.gallery import ALL                    # noqa: E402
from model_manager.nsfw import PG                        # noqa: E402

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, _ = fixtures.build(WORK)
dbmod._db_instance = db
app = FastAPI()
api.register(app)
client = TestClient(app)
gallery_module.TILE_PART = 3        # three tiles a part: every level is read in several
WORD = 'ordertest'

# ------------------------------------------------------------ the library
# Batches whose dates are not in the order they were added ("late" last, with
# an early date), one dated with a time zone as Sync images can store, two
# sharing a date to the second, checkpoint names differing only in case, one
# naming none and one an empty name, and a batch of 64 beside nine of one.
SPECS = [  # key, date, checkpoint name, images, prompt word
    ('mid1', '2026-03-01T10:00:00', 'mid', 2, 'cat'),
    ('zeta1', '2026-03-02T10:00:00', 'zeta', 3, 'dog'),
    ('Alpha', '2026-03-03T10:00:00', 'Alpha', 1, 'cat'),
    ('alpha', '2026-03-03T10:00:00', 'alpha', 2, 'owl'),
    ('none', '2026-03-04T10:00:00', None, 1, 'dog'),
    ('tz', '2026-01-15T10:00:00-05:00', 'zeta', 1, 'cat'),
    ('empty', '2026-03-06T10:00:00', 'mid', 1, 'owl'),
    ('big', '2026-03-07T10:00:00', 'big', 64, 'bias'),
] + [(f'small{i}', f'2026-03-08T10:0{i}:00', 'small', 1, 'bias') for i in range(1, 10)] + [
    # A capital that sorts before a small letter by its code, after it by the alphabet.
    ('Zed', '2026-03-09T10:00:00', 'Zed', 1, 'dog'),
    ('beta', '2026-03-09T11:00:00', 'beta', 1, 'dog'),
    ('late', '2026-02-01T10:00:00', 'mid', 2, 'owl'),
]
ids, made, named, images_of = {}, {}, {}, {}
for key, created, name, count, word in SPECS:
    prompt = f'{WORD} {word}'
    rows = [{'position': i, 'path': os.path.join(WORK, f'{key}-{i}.png'), 'prompt': prompt, 'negative_prompt': '',
             'prompt_nsfw_level': PG} for i in range(count)]
    generation = {'created_at': created, 'mode': 'txt2img', 'prompt': prompt, 'negative_prompt': '',
                  'image_count': count}
    if name:
        generation['checkpoint_name'] = name
    ids[key] = db.record_generation(generation, rows, [[] for _ in rows])
    made[ids[key]] = created
    named[ids[key]] = name
with db._cursor() as cursor:
    cursor.execute("UPDATE generation_resources SET name = '' WHERE role = 'checkpoint' AND generation_id = ?",
                   (ids['empty'],))
    named[ids['empty']] = None
    cursor.execute('SELECT generation_id, id FROM generation_images WHERE generation_id IN (%s) '
                   'ORDER BY generation_id, position' % ','.join('?' * len(ids)), list(ids.values()))
    for generation_id, image_id in cursor.fetchall():
        images_of.setdefault(generation_id, []).append(image_id)
GENS = list(ids.values())
EVERY_IMAGE = [i for g in GENS for i in images_of[g]]


def expected(order, seed=0):
    """The batches in an order, worked out here from the data recorded."""
    newest = sorted(GENS, key=lambda g: (made[g], g), reverse=True)
    if order == 'oldest':
        return sorted(GENS, key=lambda g: (made[g][:19], g))
    if order == 'checkpoint':
        return sorted(newest, key=lambda g: (named[g] is None, (named[g] or '').lower(), named[g] or ''))
    if order == 'shuffled':
        return sorted(GENS, key=lambda g: mixed(g, seed), reverse=True)
    return newest


def mixed(number, seed):
    """The seed's score of a number's 31 low bits: a task's tile's key is its number negated."""
    return score(number & 0x7FFFFFFF, seed)


def browse(order='', **params):
    """Every part of a level, in `order`: its tiles, or the failure's answer."""
    tiles, page = [], 1
    while page < 60:
        answer = client.get('/model-manager/generations/browse', params={
            'search': WORD, 'nsfw_images': 'all', 'order': order, 'page': page, **params}).json()
        if not answer.get('success'):
            return answer
        tiles += answer['tiles']
        if not answer['more']:
            break
        page += 1
    return tiles


def batches(tiles):
    return [t['generation']['id'] for t in tiles] if isinstance(tiles, list) else tiles


def seed(value):
    return client.post('/model-manager/generations/seed', data={'seed': value}).json()


# ------------------------------------------------------------ each order
for order in ('', 'newest', 'oldest', 'checkpoint'):
    check(f'{order or "no order"}: the batches in that order, every part of three alike',
          batches(browse(order)), expected(order))
seed(12345)
check('shuffled: the batches by the seed\'s score of their own number', batches(browse('shuffled')),
      expected('shuffled', 12345))
check('oldest: the batch dated "-05:00" in its place by its date, first', batches(browse('oldest'))[:1], [ids['tz']])
check('checkpoint: Alpha before alpha, beta before Zed - a name ignoring case - and none or an empty one last',
      [named[g] for g in batches(browse('checkpoint'))][:4] + [named[g] for g in batches(browse('checkpoint'))][-2:],
      ['Alpha', 'alpha', 'beta', 'big', None, None])
every = batches(browse('oldest'))
check('every part of three: each batch once, the two sharing a date included',
      isinstance(every, list) and sorted(every) == sorted(GENS), True)


def first_seen(order, seed_=0):
    """Each model's name in the order its first batch comes in."""
    out = []
    for g in expected(order, seed_):
        name = named[g] or ''
        if name not in out:
            out.append(name)
    return out


for order in ('newest', 'oldest', 'checkpoint'):
    tiles = browse(order, group='model')
    check(f'{order}: grouped by model, each group placed by its first image under the order',
          [t['group']['value'] for t in tiles] if isinstance(tiles, list) else tiles, first_seen(order))
    tiles = browse(order, group='model>prompt_written')
    sections = []
    for t in tiles if isinstance(tiles, list) else []:
        if t['section']['value'] not in sections:
            sections.append(t['section']['value'])
    check(f'{order}: grouped twice, the sections so too', sections, first_seen(order))

groups = {t['group']['value']: t for t in browse('oldest', group='model')} \
    if isinstance(browse('oldest', group='model'), list) else {}
mid = [g for g in GENS if named[g] == 'mid']
check('oldest: a group tile\'s first images its oldest four, in press order',
      [i['id'] for i in groups.get('mid', {}).get('images', [])],
      [i for g in sorted(mid, key=lambda g: (made[g][:19], g)) for i in images_of[g]][:4])
check('oldest: a group tile dated by its oldest image', groups.get('mid', {}).get('group', {}).get('latest'),
      min(made[g] for g in mid))
newest_groups = browse('newest', group='model')
check('newest: a group tile dated by its newest image, as before',
      {t['group']['value']: t['group']['latest'] for t in newest_groups}.get('mid')
      if isinstance(newest_groups, list) else newest_groups, max(made[g] for g in mid))

# ------------------------------------------------------------ Shuffled
check('shuffled: the same seed twice, the same tiles', batches(browse('shuffled')), batches(browse('shuffled')))
seed(777)
check('shuffled: another seed, another order', batches(browse('shuffled')), expected('shuffled', 777))
check('shuffled: two seeds give two orders', expected('shuffled', 777) != expected('shuffled', 12345), True)
expanded = browse('shuffled', expand=1)
check('shuffled with Expand: images are tiles, placed one by one by their own score',
      [t['images'][0]['id'] for t in expanded] if isinstance(expanded, list) else expanded,
      sorted(EVERY_IMAGE, key=lambda i: mixed(i, 777), reverse=True))
# The batch of 64: three images could come in press order by the seed alone.
opened = browse('shuffled', generation=ids['big'])
check('shuffled, a batch opened: its images in press order',
      [t['images'][0]['id'] for t in opened] if isinstance(opened, list) else opened, images_of[ids['big']])
prompts = browse('shuffled', group='prompt')
by_model = browse('shuffled', group='model')
group_low = {}
for g in GENS:
    group_low[named[g] or ''] = min(group_low.get(named[g] or '', 10 ** 9), min(images_of[g]))
check('shuffled, grouped by model: each group placed by the score of its lowest image',
      [t['group']['value'] for t in by_model] if isinstance(by_model, list) else by_model,
      sorted(group_low, key=lambda n: mixed(group_low[n], 777), reverse=True))
twice = browse('shuffled', group='model>prompt_written')
lowest = {}
for t in twice if isinstance(twice, list) else []:
    name = t['section']['value']
    lowest[name] = min([lowest.get(name, 10 ** 9)] + [i for g in GENS if (named[g] or '') == name
                                                       for i in images_of[g]])
sections = []
for t in twice if isinstance(twice, list) else []:
    if t['section']['value'] not in sections:
        sections.append(t['section']['value'])
check('shuffled, grouped twice by model then prompt: each section placed by the score of its lowest image',
      sections if sections else twice, sorted(lowest, key=lambda n: mixed(lowest[n], 777), reverse=True))
twice = browse('shuffled', group='prompt>base_model')
sections = []
for t in twice if isinstance(twice, list) else []:
    if t['section']['id'] not in sections:
        sections.append(t['section']['id'])
check('shuffled, grouped twice by prompt then base model: each section placed by the score of its own prompt',
      sections if sections else twice, sorted(sections, key=lambda k: mixed(int(k[1:]), 777), reverse=True))
check('shuffled, grouped by prompt: each group placed by the score of its own prompt',
      [t['group']['id'] for t in prompts] if isinstance(prompts, list) else prompts,
      sorted([t['group']['id'] for t in prompts] if isinstance(prompts, list) else [],
             key=lambda k: mixed(int(k[1:]), 777), reverse=True))

# The size: the batch of 64 is first no likelier than one of the nine batches
# of one beside it, over the seeds 1 to 200. Placed by its best image, it was
# first 191 times of 200 in the plan review's probe; expected here, 20.
# Read through the level's own function, 200 times, not over HTTP: as many
# requests can use up Windows' ports (tests/AGENTS.md, "Hundreds of TestClient requests in one
# suite can use up Windows' ports").
firsts = {}
for value in range(1, 201):
    try:
        part = api.browse_page(db, ALL, 1, search=f'{WORD} bias', order='shuffled', seed=value)
        pick = part['tiles'][0]['generation']['id']
    except TypeError:
        pick = None
    firsts[pick] = firsts.get(pick, 0) + 1
check('shuffled, size: over the seeds 1 to 200 the page places the 64-image batch first at most three times '
      'as often as expected (20), and some one-image batch first too',
      (firsts.get(ids['big'], 0) <= 60, any(firsts.get(ids[f'small{i}'], 0) for i in range(1, 10))), (True, True))
bias = []
for value in (3, 41, 97, 150, 199):
    seed(value)
    shown = batches(browse('shuffled', search=f'{WORD} bias'))
    bias.append(shown == sorted([ids['big']] + [ids[f'small{i}'] for i in range(1, 10)],
                                key=lambda g: mixed(g, value), reverse=True))
check('shuffled, size: the page places them by that rule, seed after seed', bias, [True] * 5)

# A tile's own key keeps its place: a batch whose first image the NSFW switch
# hides, and a prompt group whose first image a search leaves out.
zeta_first = images_of[ids['zeta1']][0]
with db._cursor() as cursor:
    cursor.execute('UPDATE generation_images SET user_nsfw_level = 16 WHERE id = ?', (zeta_first,))
kept, kept_groups = [], []
cat_first = min(images_of[ids['mid1']])
narrowed = f'{WORD} image:' + ','.join(str(i) for i in EVERY_IMAGE if i != cat_first)
for value in range(1, 21):
    seed(value)
    every_tile = batches(browse('shuffled'))
    safe = batches(browse('shuffled', nsfw_images='safe'))
    kept.append(safe == [g for g in every_tile if g in safe] and ids['zeta1'] in safe)
    whole = browse('shuffled', group='prompt')
    part = browse('shuffled', group='prompt', search=narrowed)
    kept_groups.append([t['group']['id'] for t in part] == [t['group']['id'] for t in whole]
                       if isinstance(whole, list) and isinstance(part, list) else False)
with db._cursor() as cursor:
    cursor.execute('UPDATE generation_images SET user_nsfw_level = NULL WHERE id = ?', (zeta_first,))
check('shuffled: a batch keeps its place when the NSFW switch hides its first image, seeds 1 to 20', kept, [True] * 20)
check('shuffled: a prompt group keeps its place when a search leaves its first image out, seeds 1 to 20',
      kept_groups, [True] * 20)

# ------------------------------------------------------------ a task's tile, rated
# A task of two checkpoints that made mid1 and zeta1: one tile, its first
# images those of its order - the oldest run's under Oldest first.
with db._cursor() as cursor:
    cursor.execute("INSERT INTO tasks (id, install, mode, status, inputs, hidden, created_at) "
                   "VALUES (901, 'test', 'txt2img', 'completed', '{}', 0, '2026-03-01T09:00:00')")
    for place in range(2):
        cursor.execute("INSERT INTO task_checkpoints (task_id, place, checkpoint, status) "
                       "VALUES (901, ?, ?, 'completed')", (place, f'ck{place}.safetensors'))
    for key in ('mid1', 'zeta1'):
        cursor.execute('INSERT INTO task_generations (task_id, generation_id) VALUES (901, ?)', (ids[key],))
run_images = images_of[ids['mid1']] + images_of[ids['zeta1']]
level = browse('oldest', tasks=1)
task_tile = [t for t in level if t.get('kind') == 'task'] if isinstance(level, list) else []
check('oldest: the task\'s tile shows its oldest run\'s images first', [i['id'] for t in task_tile[:1] for i in t['images']],
      run_images[:4])
# Under Shuffled the task's tile is placed among the batches by its own key,
# the task's number negated: not after every batch, seed after seed.
placed = []
for value in (3, 41, 97, 150, 199):
    seed(value)
    level = browse('shuffled', tasks=1)
    got = [('task', t['task']['id']) if t.get('kind') == 'task' else ('batch', t['generation']['id'])
           for t in level] if isinstance(level, list) else level
    want = sorted([('task', 901)] + [('batch', g) for g in GENS if g not in (ids['mid1'], ids['zeta1'])],
                  key=lambda k: mixed(-k[1] if k[0] == 'task' else k[1], value), reverse=True)
    placed.append(got == want)
check('shuffled: a task\'s tile placed by the score of its own key among the batches, seed after seed',
      placed, [True] * 5)
seed(777)
rated = client.post('/model-manager/generations/rate', data={
    'level': '', 'generations': f"{ids['mid1']},{ids['zeta1']}", 'nsfw_images': 'all', 'search': WORD,
    'order': 'oldest'}).json()
check('a task\'s tile drawn again after a rating, under Oldest first: the images the level showed',
      [i['id'] for t in rated.get('tiles', [])[:1] for i in t['images']], run_images[:4])
newest_rated = client.post('/model-manager/generations/rate', data={
    'level': '', 'generations': f"{ids['mid1']},{ids['zeta1']}", 'nsfw_images': 'all', 'search': WORD}).json()
check('and with no order, Newest first\'s: another four', [i['id'] for t in newest_rated.get('tiles', [])[:1]
                                                            for i in t['images']] != run_images[:4], True)

# ------------------------------------------------------------ the routes
sideways = browse('sideways')
check('an order the tab does not know answers the failure shape, naming the orders it knows',
      (sideways.get('success'), 'order is one of newest, oldest, shuffled, checkpoint' in str(sideways.get('error')))
      if isinstance(sideways, dict) else 'answered', (False, True))
answer = client.get('/model-manager/generations/browse', params={'search': WORD, 'order': 'shuffled'}).json()
check('shuffled answers the tab\'s seed, the one kept (777, the last kept above)',
      (answer.get('seed'), db.get_info('generations_seed')), (777, '777'))
check('and other orders answer none', 'seed' in client.get('/model-manager/generations/browse',
                                                           params={'search': WORD}).json(), False)
library_seed = db.get_info('gallery_seed')
check('a seed typed is kept, the tab\'s own', (seed(4242).get('seed'), db.get_info('generations_seed')),
      (4242, '4242'))
check('a seed past the highest is held to it', seed(5_000_000_000).get('seed'), 2 ** 31 - 1)
fresh = client.post('/model-manager/generations/seed').json().get('seed')
check('no seed given: a new one, kept', (isinstance(fresh, int) and 1 <= fresh <= 2 ** 31 - 1,
                                         db.get_info('generations_seed') == str(fresh)), (True, True))
check('the Civitai Images tab\'s seed untouched', db.get_info('gallery_seed'), library_seed)

# ------------------------------------------------------------ the counts, and the work
# The banner's counts never number the checkpoints: their statement holds no
# DENSE_RANK, while the level's own read does.
statements = []
connection = db._get_connection()
connection.set_trace_callback(statements.append)
try:
    api.browse_page(db, ALL, 1, search=WORD, order='checkpoint')
except TypeError as error:
    statements.append(repr(error))
finally:
    connection.set_trace_callback(None)
counts = [s for s in statements if 'generation_count' in s]
check('checkpoint: the counts\' statement holds no numbering step, the level\'s read does',
      (len(counts) > 0 and not any('DENSE_RANK' in s for s in counts), any('DENSE_RANK' in s for s in statements)),
      (True, True))


# Checkpoint A to Z's work grows with the batches: SQLite's steps, by the
# hundred, at 150 batches of their own checkpoint and at four times as many.
# Joined by the name, the numbering grows with batches times names.
def add(start, count):
    for n in range(start, start + count):
        db.record_generation({'created_at': f'2026-05-01T{n // 3600:02d}:{n // 60 % 60:02d}:{n % 60:02d}',
                              'mode': 'txt2img', 'prompt': 'workword', 'image_count': 1, 'checkpoint_name': f'ck{n:05d}'},
                             [{'position': 0, 'path': os.path.join(WORK, f'w{n}.png'), 'prompt': 'workword',
                               'prompt_nsfw_level': PG}], [[]])


def steps():
    count = [0]

    def tick():
        count[0] += 1
    connection.set_progress_handler(tick, 100)
    try:
        api.browse_page(db, ALL, 1, search='workword', order='checkpoint')
    except TypeError:
        return None
    finally:
        connection.set_progress_handler(None, 100)
    return count[0]


add(0, 150)
small = steps()
add(150, 450)
large = steps()
print(f'   checkpoint order steps: {small} at 150 batches, {large} at 600')
check('checkpoint: the work at four times the batches, each a new name, under five times as much',
      small is not None and large is not None and large < 5 * small, True)

if fails:
    print('FAIL ' + '\nFAIL '.join(fails))
    sys.exit(1)
print('All checks passed')
