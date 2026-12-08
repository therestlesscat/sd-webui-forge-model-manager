"""
The Civitai Images tab (#209): the Civitai images stored for the models in the
library, in an order a sorting seed picks.

The seed is made the first time it is asked for, and kept: the same seed, the
same order; another seed, another order of the same images. An image stored
under two versions is shown once. Grouped, each group has a place of its own
from the seed - placed by its lowest-scoring image, the biggest groups came
first for almost every seed - and its images follow their scores inside it.
A page is picked by its keys, then only its rows are read.

Through the HTTP endpoints, so that on the code before the tab every check
fails rather than the suite stopping at an import.
"""
import hashlib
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


db, facts = fixtures.build(os.path.join(TESTS, 'work', 'gallery_tab'))
dbmod._db_instance = db
opts.model_manager_gallery_tab = True
# The tab loads a part at a time as you scroll, not a setting (#230).
import model_manager.gallery as gallery_module        # noqa: E402
gallery_module.TILE_PART = 10
opts.model_manager_gallery_hide_nsfw = False
client = TestClient((lambda app: (setup_api(app), app)[1])(FastAPI()))

# ------------------------------------------------------------ the images
# Three versions of the library, of two models or more; a few images each,
# every third explicit; one image stored under two of them; and images of a
# version with no file, which the library does not have.
with db._cursor() as cursor:
    for table in ('image_galleries', 'images', 'image_records', 'image_resources', 'image_prompts'):
        cursor.execute(f'DELETE FROM {table}')
    versions = facts['version_ids'][:3]
    cursor.execute('SELECT id, model_id FROM versions WHERE id IN (%s)' % ','.join('?' * len(versions)), versions)
    model_of = dict(cursor.fetchall())


def image(image_id, level):
    return {'id': image_id, 'url': 'https://image.civitai.com/x/%d.jpeg' % image_id, 'width': 512, 'height': 768,
            'browsingLevel': level, 'meta': {'prompt': 'a cat %d' % image_id, 'Model': 'm'}}


stored = {}
for index, version in enumerate(versions):
    ids = list(range(1000 * (index + 1), 1000 * (index + 1) + (12, 8, 5)[index]))
    db.store_images(version, page=1, images=[image(i, 8 if i % 3 == 0 else 1) for i in ids])
    stored[version] = ids
# Under two versions of two different models: inside the other model's group
# it must not show again - gathered from a group's versions alone, it did.
SHARED = 777
TWO = next((a, b) for a in versions for b in versions if a < b and model_of[a] != model_of[b])
db.store_images(TWO[1], page=2, images=[image(SHARED, 1)])
db.store_images(TWO[0], page=2, images=[image(SHARED, 1)])
db.store_images(987654, page=1, images=[image(5000 + i, 1) for i in range(4)])
library = sorted({i for ids in stored.values() for i in ids} | {SHARED})
explicit = [i for i in library if i % 3 == 0 and i != SHARED]


def score(image_id, seed):
    return (((image_id | seed) - (image_id & seed)) * 2654435761) % 4294967296


def browse(**params):
    answer = client.get('/model-manager/gallery/browse', params=params)
    return answer.json() if answer.status_code == 200 else {'status': answer.status_code}


def every_page(**params):
    """Every part of a level, in order, as the tab scrolls through them."""
    tiles, page = [], 1
    while page < 50:
        data = browse(page=page, **params)
        tiles += data.get('tiles') or []
        if not data.get('more'):
            return tiles, data
        page += 1
    return tiles, {}


ids_of = lambda tiles: [t['image']['id'] for t in tiles if t.get('kind') == 'image']

# ------------------------------------------------------------ the seed
check('no seed before the tab asks', db.get_info('gallery_seed'), None)
first = browse(page=1)
seed = first.get('seed')
check('the first page makes a seed, from 1 to 2,147,483,647, and keeps it',
      (isinstance(seed, int) and 1 <= seed <= 2 ** 31 - 1, db.get_info('gallery_seed')), (True, str(seed)))
# No seed - the code before the tab - each check below fails, rather than the suite stopping here.
seed = seed if isinstance(seed, int) else 0
check('the next page uses it', browse(page=1).get('seed'), seed)

# ------------------------------------------------------------ the order
tiles, last = every_page()
order = ids_of(tiles)
check('every image of the library, each once, in the seed\'s order, page after page',
      order, sorted(library, key=lambda i: (score(i, seed), i)))
check('the last page says there is no more', last.get('more'), False)
check('the same seed, the same order', ids_of(every_page()[0]), order)
check('an image of a version with no file is not shown', [i for i in order if i >= 5000], [])
shared = [t for t in tiles if t.get('image', {}).get('id') == SHARED]
check('an image stored under two versions shows once, under the lower version',
      [t['version']['id'] for t in shared], [TWO[0]])
check('every image carries its level, judged on the server',
      all('mm_level' in t['image'] for t in tiles) and bool(tiles), True)
check('and its card\'s sampler and schedule type, read there too (#302)',
      all('mm_sampler' in t['image'] and 'mm_scheduler' in t['image'] for t in tiles) and bool(tiles), True)
check('and what Send needs: its model, and its version\'s file',
      all(t['model']['id'] == model_of[t['version']['id']] and t['version']['file_path'] for t in tiles)
      and bool(tiles), True)
check('the banner counts every image, and the explicit ones',
      {k: first.get('state', {}).get(k) for k in ('total', 'nsfw_count', 'hidden_nsfw')},
      {'total': len(library), 'nsfw_count': len(explicit), 'hidden_nsfw': 0})

# ------------------------------------------------------------ another seed
answer = client.post('/model-manager/gallery/seed', data={'seed': str(seed + 1)})
check('a seed typed is kept', (answer.json().get('seed'), db.get_info('gallery_seed')),
      (seed + 1, str(seed + 1)))
other = ids_of(every_page()[0])
check('another seed: the same images', sorted(other), library)
check('in another order', other != order and bool(other), True)
answer = client.post('/model-manager/gallery/seed', data={})
fresh = answer.json().get('seed')
check('New seed: another, kept', (isinstance(fresh, int) and 1 <= fresh <= 2 ** 31 - 1,
                                  db.get_info('gallery_seed') == str(fresh)), (True, True))
client.post('/model-manager/gallery/seed', data={'seed': str(seed)})

# Civitai mode's seed (#481): kept apart from Library mode's, to 2,147,483,646.
answer = client.post('/model-manager/gallery/seed', data={'seed': '777', 'mode': 'civitai'})
check('481. Civitai mode\'s seed is kept apart: Library mode\'s stays',
      (answer.json().get('seed'), db.get_info('gallery_civitai_seed'), db.get_info('gallery_seed')), (777, '777', str(seed)))
answer = client.post('/model-manager/gallery/seed', data={'seed': str(2 ** 31 - 1), 'mode': 'civitai'})
check('481. Civitai mode\'s seed held to 2,147,483,646', answer.json().get('seed'), 2 ** 31 - 2)
answer = client.post('/model-manager/gallery/seed', data={'mode': 'civitai'})
fresh_civitai = answer.json().get('seed')
check('481. New seed in Civitai mode: another, kept apart', (isinstance(fresh_civitai, int) and 1 <= fresh_civitai <= 2 ** 31 - 2,
      db.get_info('gallery_civitai_seed') == str(fresh_civitai), db.get_info('gallery_seed')), (True, True, str(seed)))
check('481. a mode of another name is refused',
      client.post('/model-manager/gallery/seed', data={'mode': 'other'}).status_code, 400)
client.post('/model-manager/gallery/seed', data={'seed': '777', 'mode': 'civitai'})
import model_manager.api.gallery as draw_api             # noqa: E402
asked_seeds = []
real_draw_part = draw_api.draw_part
draw_api.draw_part = lambda stop, seed_asked, *rest, **kw: asked_seeds.append(seed_asked) or {'success': True, 'images': []}
try:
    client.get('/model-manager/gallery/draw', params={'count': 5})
finally:
    draw_api.draw_part = real_draw_part
check('481. a draw asked with no seed draws Civitai mode\'s kept seed', asked_seeds, [777])

# ------------------------------------------------------------ NSFW hidden
hidden, data = every_page(nsfw_images='safe')
check('NSFW hidden: no explicit image on any page', [i for i in ids_of(hidden) if i in explicit], [])
check('and every other image still there', sorted(ids_of(hidden)), sorted(set(library) - set(explicit)))
check('what it hides is counted in the banner', data.get('state', {}).get('hidden_nsfw'), len(explicit))

# ------------------------------------------------------------ NSFW only (#363)
only, data = every_page(nsfw_images='nsfw')
check('NSFW only: the explicit images alone, every one, in the seed\'s order',
      ids_of(only), [i for i in order if i in explicit])
check('the safe images it hides counted as safe, apart from the NSFW filter\'s',
      {k: data.get('state', {}).get(k) for k in ('filtered', 'hidden_nsfw', 'hidden_safe', 'nsfw_count', 'safe_count')},
      {'filtered': len(explicit), 'hidden_nsfw': 0, 'hidden_safe': len(library) - len(explicit),
       'nsfw_count': len(explicit), 'safe_count': len(library) - len(explicit)})
check('the level\'s header counts what it shows', data.get('scope', {}).get('count'), len(explicit))

# ------------------------------------------------------------ your rating (#361)
# An explicit image rated PG and a safe one rated X: each mode follows your
# rating, and the tile carries it.
to_safe, to_x = explicit[0], next(i for i in library if i not in explicit and i != SHARED)
client.post('/model-manager/gallery/rate', data={'image': str(to_safe), 'level': '1'})
client.post('/model-manager/gallery/rate', data={'image': str(to_x), 'level': '8'})
hidden, data = every_page(nsfw_images='safe')
only, _ = every_page(nsfw_images='nsfw')
check('361. NSFW hidden shows the explicit image you rated PG, not the safe one you rated X',
      (to_safe in ids_of(hidden), to_x in ids_of(hidden)), (True, False))
check('361. NSFW only the other way round', (to_safe in ids_of(only), to_x in ids_of(only)), (False, True))
check('361. the counts by your ratings', {k: data.get('state', {}).get(k) for k in ('filtered', 'nsfw_count')},
      {'filtered': len(library) - len(explicit), 'nsfw_count': len(explicit)})
tile = next(t['image'] for t in hidden if t.get('kind') == 'image' and t['image']['id'] == to_safe)
check('361. its tile says your level', (tile.get('mm_level'), tile.get('user_level')), (1, 1))
client.post('/model-manager/gallery/rate', data={'image': str(to_safe), 'level': ''})
client.post('/model-manager/gallery/rate', data={'image': str(to_x), 'level': ''})
check('361. cleared: NSFW hidden as before', sorted(ids_of(every_page(nsfw_images='safe')[0])),
      sorted(set(library) - set(explicit)))

# ------------------------------------------------------------ grouped
model_images = {}
for version, model in model_of.items():
    model_images.setdefault(model, set()).update(stored[version])
model_images.setdefault(model_of[TWO[0]], set()).add(SHARED)
want_models = sorted(set(model_of.values()))
rank = lambda key, s: hashlib.blake2b(f"{s}:model:{key}".encode(), digest_size=8).digest()
# A seed under which a group placed by its own score and one placed by its
# lowest-scoring image come out in different orders: so the check below
# tells them apart, whatever seed the run began with (#209).
by_rank = lambda s: sorted(want_models, key=lambda k: (rank(k, s), str(k)))
by_lowest = lambda s: sorted(want_models, key=lambda k: min(score(i, s) for i in model_images[k]))
seed = next(s for s in range(1, 10000) if by_rank(s) != by_lowest(s))
client.post('/model-manager/gallery/seed', data={'seed': str(seed)})
groups, data = every_page(group='model')
# A group is named by its id in a request: its key after a "v" (#283).
check('grouped by model: a tile per model, each group placed by the seed and itself',
      [t.get('group', {}).get('key') for t in groups], ['v%d' % m for m in by_rank(seed)])
inside = {}
for tile in groups:
    key = tile.get('group', {}).get('key')
    inside[key] = ids_of(every_page(group='model', in_group=str(key))[0])
check('inside a group, its images by their scores',
      inside, {'v%d' % m: sorted(ids, key=lambda i: (score(i, seed), i)) for m, ids in model_images.items()})
check('a group\'s tile shows its first four images, and counts them all',
      [([img['id'] for img in t['images']], t['matching_count']) for t in groups],
      [(inside[t['group']['key']][:4], len(inside[t['group']['key']])) for t in groups])
# NSFW only (#363), grouped.
by_model, _ = every_page(group='model', nsfw_images='nsfw')
check('some groups hold explicit images, to check', bool(by_model), True)
check('grouped in NSFW mode: a group\'s number is its explicit images, a group with none left out',
      {t['group']['key']: t['matching_count'] for t in by_model},
      {'v%d' % m: n for m, n in ((m, len([i for i in ids if i in explicit])) for m, ids in model_images.items()) if n})
check('and its tile shows explicit images alone',
      [img['id'] for t in by_model for img in t['images'] if img['id'] not in explicit], [])
inner = {t['group']['key']: ids_of(every_page(group='model', in_group=t['group']['key'], nsfw_images='nsfw')[0])
         for t in by_model}
check('inside a group in NSFW mode, its explicit images alone',
      inner, {'v%d' % m: sorted([i for i in ids if i in explicit], key=lambda i: (score(i, seed), i))
              for m, ids in model_images.items() if any(i in explicit for i in ids)})

# ------------------------------------------------------------ the rated tile (#361)
# The route answers with the tile the image is on, as the tab's level now
# draws it - the level named as browse names it - or none, and the banner's
# and the path's counts: the page puts that one tile in its place.
def rate(image_id, level, **params):
    answer = client.post('/model-manager/gallery/rate', data={'image': str(image_id), 'level': str(level), **params})
    return answer.json() if answer.status_code == 200 else {'status': answer.status_code}


def tile_of(tiles, image_id):
    return next((t for t in tiles if t.get('kind') == 'image' and t['image']['id'] == image_id), None)


safe_one = next(i for i in order if i not in explicit and i != SHARED)
answer = rate(safe_one, 2, nsfw_images='safe')
now, data = every_page(nsfw_images='safe')
check('361. rated PG-13 under NSFW hidden: its tile as the level now draws it, your level on it',
      (answer.get('tile'), (answer.get('tile') or {}).get('image', {}).get('user_level')),
      (tile_of(now, safe_one), 2))
check('361. with the banner\'s counts and the path\'s, as a part of the level says them',
      (answer.get('state'), answer.get('scope')), (data.get('state'), data.get('scope')))
answer = rate(safe_one, 8, nsfw_images='safe')
now, data = every_page(nsfw_images='safe')
check('361. rated X under NSFW hidden: no tile, the counts with it hidden',
      ('tile' in answer, answer.get('tile'), answer.get('state'), answer.get('scope'), tile_of(now, safe_one)),
      (True, None, data.get('state'), data.get('scope'), None))
answer = rate(safe_one, '', nsfw_images='safe')
check('361. cleared: its tile again, at the level judged from its record',
      (answer.get('tile'), (answer.get('tile') or {}).get('image', {}).get('mm_level')),
      (tile_of(every_page(nsfw_images='safe')[0], safe_one), 1))
# Taken off the grid, every tile after it moves up a place: the next part,
# told how many the page took off, starts as many places earlier - or the
# image that moved into the first part would never show.
before_rating = ids_of(every_page(nsfw_images='safe')[0])
rate(before_rating[0], 8, nsfw_images='safe')
second = ids_of(browse(page=2, nsfw_images='safe', removed=1).get('tiles') or [])
check('361. one rated away from the first part: the second, told so, starts at the image that moved up into the first',
      (len(before_rating) > 10, second), (True, before_rating[10:20]))
check('361. so the first part as the page holds it, then the second, hold every image left, once',
      before_rating[1:10] + second, before_rating[1:20])
rate(before_rating[0], '', nsfw_images='safe')
check('361. a search the image is not found by: no tile, the search\'s counts',
      (rate(safe_one, 2, search='nowhere'), rate(safe_one, '', search='nowhere')['tile']),
      ({'success': True, 'level': 2, 'tile': None, 'state': browse(page=1, search='nowhere').get('state'),
        'scope': browse(page=1, search='nowhere').get('scope')}, None))
# A grouping's level: nothing is rated there - a group's tile has no row -
# so no tile is said, and the page asks the level again.
group_one = next(t for t in groups if t['matching_count'] >= 2)
inner_one = inside[group_one['group']['key']][0]
answer = rate(inner_one, 8, group='model', nsfw_images='safe')
check('361. at a grouping\'s level: no tile said, the counts as a part of the groups says them',
      ('tile' in answer, answer.get('state'), answer.get('scope', {}).get('count')),
      (False, every_page(group='model', nsfw_images='safe')[1].get('state'),
       every_page(group='model', nsfw_images='safe')[1].get('scope', {}).get('count')))
answer = rate(inner_one, 2, group='model', in_group=group_one['group']['key'], nsfw_images='safe')
check('361. inside the group opened: the image\'s own tile',
      answer.get('tile'), tile_of(every_page(group='model', in_group=group_one['group']['key'],
                                             nsfw_images='safe')[0], inner_one))
rate(inner_one, '')
# The rating kept, then the level failing to read: no failure to rate - no
# tile said, and the page asks the level again.
import model_manager.api.gallery as gallery_api       # noqa: E402
reads_level = gallery_api.rated_tile
def no_level(*args, **kwargs):
    raise RuntimeError('the level could not be read')
gallery_api.rated_tile = no_level
try:
    answer = rate(safe_one, 2, nsfw_images='safe')
finally:
    gallery_api.rated_tile = reads_level
check('361. the level failing after the rating is kept: success, its level, no tile said; the rating kept',
      (answer, db.image_ratings([safe_one]).get(safe_one)), ({'success': True, 'level': 2}, (2, False)))
rate(safe_one, '')

# ------------------------------------------------------------ Hidden by you (#440)
# An image you hide is in no page, group or preview of the tab, in any mode;
# "stored" still counts it, and the banner says it once, so stored = what
# matches + each clause. An explicit one and a safe one, each also in a
# model's group, so every count has one to leave out.
def hide(image_id, value, **params):
    answer = client.post('/model-manager/gallery/rate', data={'image': str(image_id), 'hidden': str(value), **params})
    return answer.json() if answer.status_code == 200 else {'status': answer.status_code}


# The order under the seed the grouped checks above kept.
order = ids_of(every_page()[0])
HID_X = explicit[1]
HID_SAFE = next(i for i in order if i not in explicit and i != SHARED and i != safe_one)
answer = hide(HID_X, 1, nsfw_images='nsfw')
check('440. hidden: success, hidden said, no tile - the image as it now is, marked hidden',
      (answer.get('success'), answer.get('hidden'), 'tile' in answer, answer.get('tile'),
       (answer.get('image') or {}).get('id'), (answer.get('image') or {}).get('mm_hidden')),
      (True, True, True, None, HID_X, True))
check('440. kept by its id, no rating', db.image_ratings([HID_X]).get(HID_X), (None, True))
hide(HID_SAFE, 1)
gone = {HID_X, HID_SAFE}
for mode, kept in (('all', set(library)), ('safe', set(library) - set(explicit)), ('nsfw', set(explicit))):
    shown, data = every_page(nsfw_images=mode)
    state = data.get('state', {})
    check(f'440. {mode}: neither hidden image on any page, every other image of the mode there, in order',
          ids_of(shown), [i for i in order if i in kept - gone])
    check(f'440. {mode}: stored counts them, hidden by you says them, and the rest leaves them out',
          {k: state.get(k) for k in ('total', 'hidden_mine', 'filtered', 'nsfw_count', 'safe_count')},
          {'total': len(library), 'hidden_mine': 2, 'filtered': len(kept - gone),
           'nsfw_count': len(set(explicit) - gone), 'safe_count': len(set(library) - set(explicit) - gone)})
    check(f'440. {mode}: stored = what matches + each clause',
          state.get('filtered', 0) + state.get('hidden_nsfw', 0) + state.get('hidden_safe', 0)
          + state.get('hidden_mine', 0), len(library))
    check(f'440. {mode}: the level\'s header counts what it shows', data.get('scope', {}).get('count'),
          len(kept - gone))
# Grouped: each group's number, its previews and its images leave them out.
by_model, data = every_page(group='model')
check('440. grouped: a group\'s number and its first four leave the hidden out',
      {t['group']['key']: ([img['id'] for img in t['images']], t['matching_count']) for t in by_model},
      {k: ([i for i in ids if i not in gone][:4], len([i for i in ids if i not in gone]))
       for k, ids in inside.items()})
check('440. grouped: the header counts the images not hidden', data.get('scope', {}).get('count'),
      len(library) - 2)
for mode, keep in (('safe', lambda i: i not in explicit), ('nsfw', lambda i: i in explicit)):
    by_mode = every_page(group='model', nsfw_images=mode)[0]
    check(f'440. grouped, {mode}: a group\'s number leaves the hidden out of the images its mode shows',
          {t['group']['key']: t['matching_count'] for t in by_mode},
          {k: n for k, n in ((k, len([i for i in ids if i not in gone and keep(i)])) for k, ids in inside.items()) if n})
key_x = next(k for k, ids in inside.items() if HID_X in ids)
check('440. inside its group: not there', HID_X in ids_of(every_page(group='model', in_group=key_x)[0]), False)
# A rating while hidden keeps it hidden; showing it again keeps the rating.
answer = rate(HID_X, 1)
check('440. rated while hidden: still hidden, the rating kept beside it, no tile',
      (db.image_ratings([HID_X]).get(HID_X), answer.get('tile'), (answer.get('image') or {}).get('user_level')),
      ((1, True), None, 1))
answer = hide(HID_X, 0)
check('440. shown again: its tile as the level draws it, its rating kept',
      ((answer.get('tile') or {}).get('image', {}).get('id'), answer.get('hidden'),
       'mm_hidden' in (answer.get('tile') or {}).get('image', {}), db.image_ratings([HID_X]).get(HID_X)),
      (HID_X, False, False, (1, False)))
rate(HID_X, '')
check('440. rating cleared too: no row left', db.image_ratings([HID_X]), {})
answer = hide(HID_SAFE, 0, nsfw_images='safe')
check('440. both shown again: every image back, in the seed\'s order',
      (answer.get('tile', {}) or {}).get('image', {}).get('id') == HID_SAFE and ids_of(every_page()[0]) == order,
      True)
check('440. shown again with no rating: no row left - a row holds a rating or Hidden, or is not there',
      db.image_ratings([HID_SAFE]), {})
check('440. hidden 2, or with a level: refused, nothing kept',
      (client.post('/model-manager/gallery/rate', data={'image': str(HID_X), 'hidden': '2'}).status_code,
       client.post('/model-manager/gallery/rate', data={'image': str(HID_X), 'hidden': '1', 'level': '8'}).status_code,
       db.image_ratings([HID_X])), (400, 400, {}))
# The kept group list (ordered_groups) is worked out again after a Hide - a
# Hide stamps nothing, so the galleries' sums are as they were - and after a
# Hide of a rated image, and a rating equal to its stamp.
kept_first = every_page(group='model')[0]
preview_one = kept_first[0]['images'][0]['id']
hide(preview_one, 1)
regrouped = every_page(group='model')[0]
check('440. after a Hide, the kept groups are worked out again: the hidden image is no group\'s preview',
      [img['id'] for t in regrouped for img in t['images'] if img['id'] == preview_one], [])
before_mark = db.gallery_signature()
rate(preview_one, 8)
rated_hidden = db.gallery_signature()
hide(preview_one, 0)
check('440. a Hide of an image already rated changes what the kept groups are kept by',
      (rated_hidden != before_mark, db.gallery_signature() != rated_hidden), (True, True))
rate(preview_one, '')
same_level = next(i for i in order if i not in explicit and i != SHARED)
before_mark = db.gallery_signature()
rate(same_level, 1)
check('440. so does a rating equal to the level it is stamped with', db.gallery_signature() != before_mark, True)
rate(same_level, '')

# ------------------------------------------------------------ the level filter (#440)
# Picks in place of the mode: the levels picked, and Hidden - every image you
# hid - where it is picked. Each pick's number is its own and holds when it is
# pressed; stored = what matches + hidden by the level filter + hidden by you,
# who are among what matches once Hidden is picked. An image is under its most
# explicit level's pick, Unknown where it has none: picks as Safe or NSFW start
# show exactly that mode's images. Grouped, a group's number follows the picks.
PG_TO_R = next(i for i in order if i not in explicit and i != SHARED)
X_TO_XXX = explicit[2]
PG_HIDDEN = next(i for i in order if i not in explicit and i not in (SHARED, PG_TO_R))
X_HIDDEN = explicit[3]
rate(PG_TO_R, 4)
rate(X_TO_XXX, 16)
hide(PG_HIDDEN, 1)
hide(X_HIDDEN, 1)
# An image Civitai gave no level, and one it blocked: under Unknown and Blocked.
# And two of mixed levels, under their most explicit as a badge reads them:
# PG and PG-13 (3) safe, as Safe has it; PG and R (5) under R, explicit.
UNRATED, BLOCKED_ONE, MIXED_SAFE, MIXED_R = 5100, 5101, 5102, 5103
EXTRA = (UNRATED, BLOCKED_ONE, MIXED_SAFE, MIXED_R)
db.store_images(versions[0], page=3, images=[dict(image(UNRATED, 1), browsingLevel=None),
                                             image(BLOCKED_ONE, 32), image(MIXED_SAFE, 3), image(MIXED_R, 5)])
level_of = {i: 16 if i == X_TO_XXX else 4 if i == PG_TO_R else 8 if i in explicit else 1 for i in library}
level_of.update({UNRATED: 64, BLOCKED_ONE: 32, MIXED_SAFE: 2, MIXED_R: 4})
everything = [i for i in ids_of(every_page()[0])]
order_all = sorted(set(order) | set(EXTRA), key=lambda i: score(i, seed))
mine = {PG_HIDDEN, X_HIDDEN}
check('440. the images Civitai left unrated, blocked and of mixed levels are in the level', sorted(everything) ==
      sorted(set(order_all) - mine), True)
counts_wanted = {}
for i in order_all:
    if i not in mine:
        counts_wanted[str(level_of[i])] = counts_wanted.get(str(level_of[i]), 0) + 1


def picked(levels, mine_hidden='', **params):
    return every_page(levels=','.join(str(n) for n in levels), mine_hidden=mine_hidden, **params)


for levels, with_mine in (([1], ''), ([4, 16], ''), ([], '1'), ([1], '1'), ([1, 2], ''), ([4, 8, 16, 32, 64], '')):
    shown, data = picked(levels, with_mine)
    state = data.get('state', {})
    want = [i for i in order_all if (i in mine and with_mine) or (i not in mine and level_of[i] in levels)]
    name = f'{levels}{" + Hidden" if with_mine else ""}'
    check(f'440. picks {name}: those images alone, in the seed\'s order', ids_of(shown), want)
    check(f'440. picks {name}: each pick\'s number its own, as with any other picks', state.get('level_counts'),
          counts_wanted)
    check(f'440. picks {name}: stored = what matches + hidden by the level filter + hidden by you, unless picked',
          (state.get('total'), state.get('filtered'), state.get('filtered', 0) + state.get('hidden_levels', 0)
           + (0 if with_mine else state.get('hidden_mine', 0)), state.get('hidden_mine')),
          (len(order_all), len(want), len(order_all), 2))
    check(f'440. picks {name}: the level\'s header counts what it shows', data.get('scope', {}).get('count'),
          len(want))
check('440. picks as Safe has them: Safe\'s images exactly',
      ids_of(picked([1, 2])[0]), ids_of(every_page(nsfw_images='safe')[0]))
check('440. picks as NSFW has them: NSFW\'s images exactly, unrated, blocked and PG with R among them',
      ids_of(picked([4, 8, 16, 32, 64])[0]), ids_of(every_page(nsfw_images='nsfw')[0]))
# Grouped, each group's number is what the picks show of it; one pick set is
# never served another's kept groups.
inside_all = {k: [i for i in ids] for k, ids in inside.items()}
inside_all[next(k for k, ids in inside.items() if set(ids) & set(stored[versions[0]]))] += list(EXTRA)
for levels, with_mine in (([1], ''), ([8, 16], ''), ([], '1')):
    by_model = picked(levels, with_mine, group='model')[0]
    keep = lambda i: (i in mine and with_mine) or (i not in mine and level_of[i] in levels)  # noqa: E731
    check(f'440. grouped, picks {levels}{" + Hidden" if with_mine else ""}: each group\'s number, of what it shows',
          {t['group']['key']: t['matching_count'] for t in by_model},
          {k: n for k, n in ((k, len([i for i in ids if keep(i)])) for k, ids in inside_all.items()) if n})
# A rating under picks answers by them: rated out of the picks, no tile.
answer = rate(PG_TO_R, 1, levels='4,16')
check('440. rated under picks it leaves: no tile, the counts by the picks',
      (answer.get('tile'), (answer.get('state') or {}).get('filtered'), (answer.get('state') or {}).get('levels')),
      (None, len([i for i in order_all if i not in mine and i != PG_TO_R and level_of[i] in (4, 16)]), [4, 16]))
check('440. picks a request cannot mean are refused, nothing picked among them',
      [client.get('/model-manager/gallery/browse', params=p).status_code
       for p in ({'levels': '3'}, {'levels': 'x'}, {'mine_hidden': '2'}, {'levels': '1', 'mine_hidden': 'yes'},
                 {'levels': ' '}, {'levels': ','}, {'levels': ',', 'mine_hidden': '0'})],
      [400, 400, 400, 400, 400, 400, 400])
check('440. Hidden not picked and no level named: no picks, the mode decides',
      ids_of(every_page(nsfw_images='safe', mine_hidden='0')[0]), ids_of(every_page(nsfw_images='safe')[0]))
check('440. a level named twice, with spaces or a comma after it, is the same picks',
      [ids_of(every_page(levels=text)[0]) for text in (' 1 , 1 ', '1,')], [ids_of(picked([1])[0])] * 2)
check('440. the rate route too, nothing rated', (client.post('/model-manager/gallery/rate', data={
    'image': str(PG_TO_R), 'level': '8', 'levels': '3'}).status_code, db.image_ratings([PG_TO_R]).get(PG_TO_R)),
    (400, (1, False)))
rate(PG_TO_R, '')
rate(X_TO_XXX, '')
hide(PG_HIDDEN, 0)
hide(X_HIDDEN, 0)
with db._cursor() as cursor:
    for table, column in (('image_galleries', 'image_id'), ('images', 'id'), ('image_records', 'image_id'),
                          ('image_resources', 'image_id')):
        cursor.execute(f'DELETE FROM {table} WHERE {column} IN (?, ?, ?, ?)', EXTRA)
check('440. the level filter\'s marks and images taken back: every image as before',
      (ids_of(every_page()[0]) == order, db.image_ratings(list(mine) + [PG_TO_R, X_TO_XXX])), (True, {}))

# ------------------------------------------------------------ what a page reads
# Picked by its keys, then only its rows read: the reading of a page's rows
# does not grow with the library. SQLite's steps counted, as the grid's
# query was (tests/AGENTS.md, "A new check has to fail on the old code").
def steps(fn):
    with db._cursor() as cursor:
        connection = cursor.connection
    count = [0]
    def tick():
        count[0] += 1
    connection.set_progress_handler(tick, 1)
    try:
        fn()
    finally:
        connection.set_progress_handler(None, 1)
    return count[0]


page_keys = [(t['image']['id'], t['version']['id']) for t in tiles[:10]]
read = getattr(db, 'gallery_images', None)
small = steps(lambda: read(page_keys)) if read else -1
db.store_images(versions[2], page=3, images=[image(20000 + i, 1) for i in range(2000)])
large = steps(lambda: read(page_keys)) if read else -1
check('a page\'s rows read the same with 2,000 more images stored', (small > 0, large <= small * 1.5), (True, True))

# ------------------------------------------------------------ the ⋯ menu
# An image's checkpoints and LoRAs, asked for when ⋯ is pressed (#298): the
# tile says only whether it has a menu. Its own version is left out - the
# tile's Model button opens it - and so is any other kind of resource.
OWN, HELD, OTHER = versions[0], versions[1], versions[2]
UNHELD = 987654


def resource(kind, version, model=55, name='r'):
    return {'type': kind, 'modelVersionId': version, 'modelId': model, 'name': name, 'modelVersionName': 'v' + name}


rich = image(9001, 1)
rich['meta']['civitaiResources'] = [
    resource('lora', OWN, name='own'),
    resource('checkpoint', HELD, model_of[HELD], 'ckpt'),
    resource('textualinversion', OTHER, name='embedding'),
    resource('LORA', UNHELD, 56, 'unheld'),
    resource('lora', HELD, name='again'),
    {'type': 'lora', 'modelId': 57, 'name': 'no version'},
    resource('LoCon', OTHER, model_of[OTHER], 'locon'),
]
plain = image(9002, 1)
plain['meta']['civitaiResources'] = [resource('checkpoint', OWN, name='own'), resource('vae', HELD, name='vae')]
db.store_images(OWN, page=4, images=[rich, plain])


def menu(image_id, version_id):
    answer = client.get('/model-manager/gallery/menu', params={'image_id': image_id, 'version_id': version_id})
    return answer.json() if answer.status_code == 200 else {'status': answer.status_code}


from model_manager.api import gallery as gallery_api      # noqa: E402
keyed = gallery_api.image_tiles(db, [(9001, OWN), (9002, OWN), (stored[OWN][0], OWN),
                                     (stored[HELD][0], HELD), (stored[OTHER][0], OTHER)])
flags = {t['image']['id']: t.get('menu') for t in keyed}
check('a tile says whether it has a menu: one naming a checkpoint or LoRA besides its own version',
      (flags.get(9001), flags.get(9002), flags.get(stored[OWN][0])), (True, False, False))
send_file = {t['version']['id']: t['version']['file_path'] for t in keyed}
items = menu(9001, OWN).get('items') or []
check('pressed: each checkpoint and LoRA of the record, in its order, each version once, '
      'its own version and other kinds left out',
      [(i.get('role'), i.get('type'), i.get('version_id'), i.get('model_id'), i.get('name'), i.get('version_name'))
       for i in items],
      [('checkpoint', 'checkpoint', HELD, model_of[HELD], 'ckpt', 'vckpt'),
       ('lora', 'LORA', UNHELD, 56, 'unheld', 'vunheld'),
       ('lora', 'LoCon', OTHER, model_of[OTHER], 'locon', 'vlocon')])
check('each with the file the library holds, as Send takes it - none for a version it does not hold',
      [i.get('file_path') for i in items], [send_file.get(HELD), None, send_file.get(OTHER)])
check('the held files are there to take', all(send_file.get(v) for v in (HELD, OTHER)), True)
check('an image no longer stored: said so', menu(424242, OWN).get('success'), False)

# Hundreds of LoRAs in one image: asked of the library 500 ids at a time -
# the older SQLite takes 999 values a statement.
crowded = image(9003, 1)
crowded['meta']['civitaiResources'] = ([resource('lora', 300000 + i, name='l%d' % i) for i in range(1200)]
                                       + [resource('lora', HELD, name='held')])
db.store_images(OWN, page=5, images=[crowded])
asked = []
real_library_files = db.library_files
def counting_library_files(**kwargs):
    asked.append(len(kwargs.get('version_ids') or []))
    return real_library_files(**kwargs)
db.library_files = counting_library_files
try:
    items = menu(9003, OWN).get('items') or []
finally:
    db.library_files = real_library_files
check('1,201 LoRAs: every one answered, the held one with its file',
      (len(items), [i['file_path'] for i in items if i['version_id'] == HELD]), (1201, [send_file.get(HELD)]))
check('asked of the library at most 500 ids at a time', (bool(asked), max(asked or [0]) <= 500), (True, True))

# The choice of a version's file, split out for the menu, gives Send what it
# gave before: HEAD's _library_entries, frozen here.
from model_manager.model_dirs import held_here           # noqa: E402


def entries_before(versions_asked):
    chosen = {}
    for row in db.library_files(version_ids=list(versions_asked)):
        version_id, path = row.get('version_id'), row.get('file_path')
        if version_id is None or not path:
            continue
        if version_id not in chosen or (held_here(path) and not held_here(chosen[version_id])):
            chosen[version_id] = path
    return {version_id: db.get_version(path) or {'file_path': path} for version_id, path in chosen.items()}


# A version with a second file the other WebUI holds - in no folder this one
# loads from - listed after its own: the rule takes the one held here.
with db._cursor() as cursor:
    cursor.execute('SELECT * FROM files WHERE version_id = ? LIMIT 1', (HELD,))
    columns = [d[0] for d in cursor.description]
    row = dict(zip(columns, cursor.fetchone()))
    row['file_path'] = os.path.join(TESTS, 'work', 'gallery_tab_elsewhere', 'other_webui.safetensors')
    cursor.execute('INSERT INTO files (%s) VALUES (%s)' % (', '.join(row), ', '.join('?' * len(row))),
                   list(row.values()))
check('a version with a file held here and one elsewhere: the menu gives the one held here',
      [i['file_path'] for i in (menu(9001, OWN).get('items') or []) if i['version_id'] == HELD],
      [send_file.get(HELD)])
every_version = set(facts['version_ids']) | {UNHELD}
check('Send\'s file of each version is as it was', gallery_api._library_entries(db, every_version),
      entries_before(every_version))

# ------------------------------------------------------------ off
opts.model_manager_gallery_tab = False
check('off: its page and its seed refused', (client.get('/model-manager/gallery/browse').status_code,
      client.post('/model-manager/gallery/seed', data={}).status_code), (403, 403))
check('off: its menu refused', menu(9001, OWN).get('status'), 403)

if fails:
    print('FAIL ' + '\nFAIL '.join(fails))
    sys.exit(1)
print('ok')
