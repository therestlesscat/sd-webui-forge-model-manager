"""
The Civitai Images tab's filters (#444): base model, commercial use, type,
and images or videos, each going by the image's gallery model - the model
whose gallery the tile is shown under - each a list of which any lets an
image through. A filter narrows the level itself, so the banner's counts,
Group by's groups and the pages agree; every box of a list ticked shows what
no filter shows. And the Model Manager grid's Commercial Use, whose rule the
tab's filter shares: its "None (No commercial)" found no model, as Civitai
stores no commercial use as an empty list.

Through the HTTP endpoints, so that on the code before the filters every
check that needs them fails rather than the suite stopping at an import.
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
import model_manager.db.database as dbmod                # noqa: E402
from model_manager.api import setup_api                  # noqa: E402

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, facts = fixtures.build(os.path.join(TESTS, 'work', 'gallery_filters'))
dbmod._db_instance = db
opts.model_manager_gallery_tab = True
opts.model_manager_model_manager_enabled = True
import model_manager.gallery as gallery_module        # noqa: E402
gallery_module.TILE_PART = 10
opts.model_manager_gallery_hide_nsfw = False
client = TestClient((lambda app: (setup_api(app), app)[1])(FastAPI()))

# ------------------------------------------------------------ the library
# Six versions of six models, each with what a filter reads: its base model,
# its model's commercial use, and its type - the file's where a sync read it,
# else the model's. The third's file says LoCon where its model says LORA.
SETUP = [
    # (base model, commercial use, model type, file type)
    ('SDXL 1.0', '{Image,Sell}', 'Checkpoint', None),
    ('Pony', '{Image,Rent,SellMerge}', 'LORA', 'LORA'),
    ('Illustrious', '{RentCivit,Image}', 'LORA', 'LoCon'),
    ('Pony', '{}', 'LORA', None),
    (None, '{ImageX}', 'TextualInversion', None),
    ('SDXL 1.0', None, 'VAE', None),
]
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
    spare = chosen[len(SETUP):]
    chosen = chosen[:len(SETUP)]
    for (version_id, model_id), (base, commercial, model_type, file_type) in zip(chosen, SETUP):
        cursor.execute('UPDATE versions SET base_model = ? WHERE id = ?', (base, version_id))
        cursor.execute('UPDATE models SET allow_commercial_use = ?, type = ? WHERE id = ?',
                       (commercial, model_type, model_id))
        cursor.execute('UPDATE files SET file_type = ? WHERE version_id = ?', (file_type, version_id))
V = [version_id for version_id, _ in chosen]
M = [model_id for _, model_id in chosen]
check('the fixture has six versions of six models, and two more', (len(V), len(spare) >= 2), (6, True))
# A seventh version whose model has no row - a version kept after its model
# went - which Unknown holds through its LEFT JOIN; its own base model and type.
NO_ROW_VERSION, NO_ROW_MODEL = spare[0][0], 999999
# An eighth model, with no images, naming None in its list: the grid's None matched that before.
NAMES_NONE = spare[1][1]
with db._cursor() as cursor:
    cursor.execute('UPDATE versions SET model_id = ?, base_model = ? WHERE id = ?', (NO_ROW_MODEL, 'Flux.1 D', NO_ROW_VERSION))
    cursor.execute('UPDATE files SET file_type = ? WHERE version_id = ?', ('DoRA', NO_ROW_VERSION))
    cursor.execute('SELECT COUNT(*) FROM models WHERE id = ?', (NO_ROW_MODEL,))
    check('the seventh version\'s model has no row', cursor.fetchone()[0], 0)
    cursor.execute('UPDATE models SET allow_commercial_use = ? WHERE id = ?', ('{None}', NAMES_NONE))


def record(image_id, kind='image', resources=None):
    return {'id': image_id, 'url': 'https://image.civitai.com/x/%d.jpeg' % image_id, 'width': 512, 'height': 768,
            'type': kind, 'browsingLevel': 1,
            'meta': {'prompt': 'a cat %d' % image_id, 'civitaiResources': resources or []}}


# Four images in each gallery; the second's and the fifth's last one a video.
IMAGES = {}
for index, version_id in enumerate(V):
    ids = list(range(1000 * (index + 1), 1000 * (index + 1) + 4))
    db.store_images(version_id, page=1, images=[
        record(i, 'video' if index in (1, 4) and i == ids[-1] else 'image') for i in ids])
    IMAGES[index] = ids
VIDEOS = [IMAGES[1][-1], IMAGES[4][-1]]
IMAGES[6] = [7000, 7001]
db.store_images(NO_ROW_VERSION, page=1, images=[record(i) for i in IMAGES[6]])
# In the second version's gallery - a Pony LoRA's - an image made with the
# first, an SDXL checkpoint: it goes by the gallery's model, not its checkpoint.
MADE_WITH = 9001
db.store_images(V[1], page=2, images=[record(MADE_WITH, resources=[
    {'type': 'checkpoint', 'modelId': M[0], 'modelVersionId': V[0], 'name': 'a checkpoint'},
    {'type': 'lora', 'modelId': M[1], 'modelVersionId': V[1], 'name': 'a lora'}])])
IMAGES[1] = IMAGES[1] + [MADE_WITH]
EVERY = sorted(i for ids in IMAGES.values() for i in ids)
of = lambda *indexes: sorted(i for index in indexes for i in IMAGES[index])


def browse(**params):
    answer = client.get('/model-manager/gallery/browse', params=params)
    return answer.json() if answer.status_code == 200 else {'status': answer.status_code}


def every_page(**params):
    """Every part of a level, in order, and the last part's answer."""
    tiles, page = [], 1
    while page < 50:
        data = browse(page=page, **params)
        tiles += data.get('tiles') or []
        if not data.get('more'):
            return tiles, data
        page += 1
    return tiles, {}


def shown(**filters):
    """The images a level shows under the filters, sorted, with its banner's and its path's counts."""
    params = {name: json.dumps(value) for name, value in filters.items()}
    tiles, last = every_page(**params)
    return (sorted(t['image']['id'] for t in tiles if t.get('kind') == 'image'),
            last.get('state', {}).get('total'), last.get('scope', {}).get('count'))


def grouped(group, **filters):
    """A grouping's groups under the filters: each group's key and count."""
    params = {name: json.dumps(value) for name, value in filters.items()}
    tiles, _ = every_page(group=group, **params)
    return {t['group']['key']: t['group']['count'] for t in tiles if t.get('kind') == 'group'}


ids = lambda answer: answer[0]

# ------------------------------------------------------------ no filter, as before
check('no filter: every image of the library, counted alike', shown(), (EVERY, len(EVERY), len(EVERY)))

# ------------------------------------------------------------ base model
pony = of(1, 3)
check('444. base model Pony: only the images whose gallery model is Pony, the banner and the path counting them',
      shown(base_models=['Pony']), (pony, len(pony), len(pony)))
check('444.     Group by Model holds the same images: one group per Pony model',
      grouped('model', base_models=['Pony']), {f'v{M[1]}': len(IMAGES[1]), f'v{M[3]}': len(IMAGES[3])})
check('444.     two base models: either lets an image through', ids(shown(base_models=['Pony', 'Illustrious'])),
      of(1, 2, 3))
check('444.     no base model ("") is a pick of its own, as Group by\'s group', ids(shown(base_models=[''])), of(4))
check('444. an image in a Pony LoRA\'s gallery made with an SDXL checkpoint goes by the LoRA\'s model',
      (MADE_WITH in ids(shown(base_models=['Pony'])), MADE_WITH in ids(shown(base_models=['SDXL 1.0']))),
      (True, False))

# ------------------------------------------------------------ commercial use
check('444. No commercial use: the model whose list is empty, not one naming a made-up permission',
      ids(shown(commercial=['None'])), of(3))
check('444. Image: {Image}, {Image,Rent} and {RentCivit,Image}; not {ImageX}, nor {}',
      ids(shown(commercial=['Image'])), of(0, 1, 2))
check('444. Rent: only where it is a permission of its own, not part of RentCivit',
      ids(shown(commercial=['Rent'])), of(1))
check('444. SellMerge: a permission of its own - not {Image,Sell}', ids(shown(commercial=['SellMerge'])), of(1))
check('444. Sell: {Image,Sell}, not {Image,Rent,SellMerge}', ids(shown(commercial=['Sell'])), of(0))
check('444. Unknown: the model with no value, and the version whose model has no row',
      ids(shown(commercial=['Unknown'])), of(5, 6))
check('444. a value the filter has no name for is refused',
      client.get('/model-manager/gallery/browse', params={'commercial': '["Free"]'}).status_code, 400)
check('444. and so is a filter that is not a JSON list: plain text, a JSON text, a list of numbers',
      [client.get('/model-manager/gallery/browse', params={'base_models': value}).status_code
       for value in ('Pony', '"Pony"', '[1]')], [400, 400, 400])

# ------------------------------------------------------------ type
check('444. type LoCon: the file read as one, though its model says LORA', ids(shown(types=['LoCon'])), of(2))
check('444.     the same images as Group by Type\'s LoCon group, opened',
      sorted(t['image']['id'] for t in every_page(group='type', in_group='vLoCon')[0] if t.get('kind') == 'image'),
      ids(shown(types=['LoCon'])))
check('444. type LORA: the LoRAs, not the file read as LoCon', ids(shown(types=['LORA'])), of(1, 3))
check('444. type by the model where no sync read the file', ids(shown(types=['TextualInversion'])), of(4))

# ------------------------------------------------------------ images and videos
check('444. Videos: the two videos', ids(shown(media=['video'])), sorted(VIDEOS))
check('444. Images: the rest', ids(shown(media=['image'])), sorted(set(EVERY) - set(VIDEOS)))
check('444. a kind the filter has no name for is refused',
      client.get('/model-manager/gallery/browse', params={'media': '["gif"]'}).status_code, 400)

# ------------------------------------------------------------ the model, picked by name
with db._cursor() as cursor:
    cursor.execute('UPDATE models SET name = ? WHERE id = ?', ('Paper Lantern 100%', M[2]))
    cursor.execute('UPDATE models SET name = ? WHERE id = ?', ('Paper Moon', M[3]))
    # Lower case, and the highest id of the six: first by name, case ignored;
    # last by id, or minding case.
    cursor.execute('UPDATE models SET name = ? WHERE id = ?', ('paper apple', M[5]))
    # A model with a version but no file: not the library's, never offered.
    cursor.execute("INSERT INTO models (id, name) VALUES (888888, 'Paper Kite')")
    cursor.execute("INSERT INTO versions (id, model_id) VALUES (888889, 888888)")
named = lambda text: [m['id'] for m in client.get('/model-manager/gallery/models', params={'search': text}).json().get('models') or []]
check('444. (the fixture: the last model has the highest id)', M[5] == max(M[2], M[3], M[5]), True)
check('444. the typed box: the library\'s models whose name holds the text, case ignored, by name - not one it has no file of',
      named('paper'), [M[5], M[2], M[3]])
check('444.     the first `limit` of them', [m['id'] for m in getattr(db, 'gallery_models_named', lambda *a: [])('paper', 2)],
      [M[5], M[2]])
check('444.     a % typed means itself, not any text', named('100%'), [M[2]])
check('444.     nothing typed: models of the library, by name, 50 at most',
      (len(named('')) <= 50, set(named('')) >= set(M)), (True, True))
check('444. a model picked: the images whose gallery model it is', ids(shown(model_ids=[M[2]])), of(2))
check('444.     two models: either lets an image through', ids(shown(model_ids=[M[2], M[3]])), of(2, 3))
check('444. an image in a LoRA\'s gallery made with another model\'s checkpoint goes by the LoRA\'s model',
      (MADE_WITH in ids(shown(model_ids=[M[1]])), MADE_WITH in ids(shown(model_ids=[M[0]]))), (True, False))
check('444. model ids that are not a list of numbers are refused',
      [client.get('/model-manager/gallery/browse', params={'model_ids': value}).status_code
       for value in ('7', '["7"]', '[true]')], [400, 400, 400])

# ------------------------------------------------------------ several filters
check('444. filters together: an image passes each', ids(shown(base_models=['Pony'], commercial=['Image'])), of(1))

# ------------------------------------------------------------ the lists, every box ticked
lists = client.get('/model-manager/gallery/filters').json()
with db._cursor() as cursor:
    cursor.execute("SELECT DISTINCT COALESCE(base_model, '') FROM versions WHERE id IN "
                   "(SELECT version_id FROM files WHERE version_id IS NOT NULL)")
    library_bases = sorted(row[0] for row in cursor.fetchall())
check('444. the Filters menu\'s lists: every base model of the library\'s versions, "" among them',
      sorted(lists.get('base_models') or []), library_bases)
check('444.     the types, as Group by Type names them: the file\'s, else the model\'s',
      all(t in (lists.get('types') or []) for t in ('LoCon', 'LORA', 'Checkpoint', 'TextualInversion', 'VAE')), True)
check('444.     and the commercial uses and kinds it takes',
      (lists.get('commercial'), lists.get('media')),
      (['None', 'Image', 'RentCivit', 'Rent', 'Sell', 'SellMerge', 'Unknown'], ['image', 'video']))
for name, values in (('base_models', lists.get('base_models') or ['-']), ('types', lists.get('types') or ['-']),
                     ('media', lists.get('media') or ['-'])):
    check(f'444. every {name} ticked: the same images as no filter (a guard)', ids(shown(**{name: values})), EVERY)
# Guards, as the code before the filters showed the same images: that every
# box ticked is no filter is the page's, which sends none then, as the grid
# does (its suite, #444's menus). Every commercial use ticked lets through
# every model with a value Civitai sends - all six boxes - but not one
# naming a permission no box stands for, made up here.
check('444. every commercial use ticked: every image but the made-up permission\'s',
      ids(shown(commercial=lists.get('commercial') or ['-'])), sorted(set(EVERY) - set(IMAGES[4])))

# ------------------------------------------------------------ the kept group list
# A grouping's list is kept until the images change, by every part of the
# scope: a filter changed alone between two requests is another list.
check('444. Group by Model under Pony, then under SDXL 1.0: each its own groups, none kept from the other',
      (sorted(grouped('model', base_models=['Pony'])), sorted(grouped('model', base_models=['SDXL 1.0']))),
      (sorted([f'v{M[1]}', f'v{M[3]}']), sorted([f'v{M[0]}', f'v{M[5]}'])))
for name, first, second, want in (('commercial', ['None'], ['Unknown'], sorted([f'v{M[5]}', f'v{NO_ROW_MODEL}'])),
                                  ('types', ['LoCon'], ['VAE'], [f'v{M[5]}']),
                                  ('media', ['video'], ['image'], sorted(f'v{m}' for m in M + [NO_ROW_MODEL])),
                                  ('model_ids', [M[2]], [M[3]], [f'v{M[3]}'])):
    grouped('model', **{name: first})
    check(f'444.     and with {name} changed alone', sorted(grouped('model', **{name: second})), want)

# ------------------------------------------------------------ a rating under a filter
# The rated tile is drawn from the same level as the page: its counts too.
rated = client.post('/model-manager/gallery/rate', data={
    'image': IMAGES[1][0], 'level': '2', 'base_models': json.dumps(['Pony'])}).json()
check('444. a tile rated under a filter: drawn, counted in the filtered level',
      (bool(rated.get('tile')), rated.get('scope', {}).get('count')), (True, len(pony)))
outside = client.post('/model-manager/gallery/rate', data={
    'image': IMAGES[0][0], 'level': '2', 'base_models': json.dumps(['Pony'])}).json()
check('444. one the filter leaves out: kept, but no tile in that level',
      (outside.get('success'), outside.get('tile'), outside.get('level')), (True, None, 2))
def rating_of(image_id):
    with db._cursor() as cursor:
        cursor.execute('SELECT COUNT(*) FROM image_ratings WHERE image_id = ?', (image_id,))
        return cursor.fetchone()[0]


check('444. a filter the rate route cannot read is refused before anything is kept',
      (client.post('/model-manager/gallery/rate', data={'image': IMAGES[0][1], 'level': '2',
                                                         'media': '["gif"]'}).status_code, rating_of(IMAGES[0][1])),
      (400, 0))

# ------------------------------------------------------------ the Model Manager's Commercial Use
# Its "None (No commercial)" matched {None}, which Civitai never sends: a
# model allowing nothing is stored as {}.
def grid(commercial_use, **more):
    answer = client.get('/model-manager/models', params={'commercial_use': commercial_use, 'page_size': 500, **more})
    found = answer.json().get('models') or [] if answer.status_code == 200 else []
    return {m.get('civitai_model', {}).get('id') for m in found if m.get('civitai_model')}


image_models = grid('Image')
check('the grid\'s Image: {Image}, {Image,Rent} and {RentCivit,Image}; not {ImageX} (a guard)',
      ([m in image_models for m in (M[0], M[1], M[2])], M[4] in image_models), ([True, True, True], False))
check('444. the grid\'s None alone finds the model whose list is empty', M[3] in grid('None'), True)
check('444.     and not one naming a made-up permission, nor one with no value',
      (M[4] in grid('None'), M[5] in grid('None')), (False, False))
check('444.     one naming None in its list, as it matched before', NAMES_NONE in grid('None'), True)
check('444. the grid\'s SellMerge: the model that allows it, not one allowing Sell',
      (M[1] in grid('SellMerge'), M[0] in grid('SellMerge')), (True, False))
check('444. the grid\'s Sell: the model that allows it, not one allowing SellMerge',
      (M[0] in grid('Sell'), M[1] in grid('Sell')), (True, False))
# The grid's values are bound in its query's order: commercial use after the
# base model, each its own placeholder.
check('444. the grid\'s None with a base model: the Pony model whose list is empty, and no other',
      (M[3] in grid('None', base_model='Pony'), M[0] in grid('Image', base_model='Pony'),
       M[1] in grid('Image', base_model='Pony')), (True, False, True))

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
