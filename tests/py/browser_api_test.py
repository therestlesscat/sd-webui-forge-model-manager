"""
The Civitai Browser's endpoints, with Civitai replaced by a stub.

Every one of these calls out to Civitai, so `CivitaiClient` is swapped for a
class whose `from_settings()` hands back scripted answers. That reaches the
paths that only happen when Civitai fails, the gallery's pages, read live
from Civitai, and the ownership marks that make a search result say "you
already have this".
"""
import json
import os
import sys
import types
from datetime import datetime, timedelta, timezone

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
import model_manager.gallery as gallery_module           # noqa: E402
# Pages of 2, below the settings' 5, to page this suite's few images (#230).
gallery_module.MIN_PAGE_SIZE = 1
import model_manager.api.civitai as endpoints            # noqa: E402
import model_manager.download_service as ds              # noqa: E402
from model_manager.api import setup_api                  # noqa: E402
from model_manager.api.annotations import (              # noqa: E402
    annotate_local_ownership, annotate_paid_access,
)

WORK = os.path.join(TESTS, 'work', 'browser_api')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, facts = fixtures.build(WORK)
dbmod._db_instance = db
# The fixture's files are under its models folder: held, as a WebUI's are.
sys.modules['modules'].paths.models_path = facts['models_dir']

app = FastAPI()
setup_api(app)
client = TestClient(app)

OWNED_MODEL = facts['checkpoint_ids'][0]
OWNED_VERSION = facts['version_ids'][0]
USABLE = {'prompt': 'a cat', 'steps': 20, 'sampler': 'Euler a', 'cfgScale': 7}


# ------------------------------------------------------------- a stub Civitai
class Stub:
    """Stands in for CivitaiClient. What it answers is set per test."""

    models = {'items': [], 'nextCursor': None}
    model = None
    version = None
    images = {'images': [], 'next_cursor': None}
    tags = {'items': []}
    enums = {}
    generation = {}
    raises = None
    calls = []

    @classmethod
    def from_settings(cls):
        return cls()

    def close(self):
        Stub.calls.append(('close',))

    def _maybe_fail(self):
        if Stub.raises is not None:
            raise Stub.raises

    def search_models(self, **kwargs):
        Stub.calls.append(('search_models', kwargs))
        self._maybe_fail()
        return Stub.models

    def get_model(self, model_id):
        Stub.calls.append(('get_model', model_id))
        self._maybe_fail()
        return Stub.model

    def get_model_version(self, version_id):
        Stub.calls.append(('get_model_version', version_id))
        self._maybe_fail()
        return Stub.version

    def get_model_images(self, version_id, cursor=None, limit=None):
        Stub.calls.append(('get_model_images', version_id, cursor, limit))
        self._maybe_fail()
        return Stub.images

    def get_generation_data(self, ids, workers=1, errors=None):
        Stub.calls.append(('get_generation_data', list(ids)))
        return Stub.generation

    # What Civitai says of each version an image's resources name (0.92.9).
    resources = {}

    def resource_details(self, ids, alone=True):
        Stub.calls.append(('resource_details', list(ids)))
        return {i: Stub.resources.get(i) for i in ids}

    def search_tags(self, query=None, limit=None):
        Stub.calls.append(('search_tags', query, limit))
        self._maybe_fail()
        return Stub.tags

    def get_enums(self):
        Stub.calls.append(('get_enums',))
        self._maybe_fail()
        return Stub.enums


def civitai(**answers):
    """Set what the stub answers, and forget what it was asked before."""
    Stub.raises = answers.pop('raises', None)
    for name in ('models', 'model', 'version', 'images', 'tags', 'enums', 'generation'):
        if name in answers:
            setattr(Stub, name, answers[name])
    Stub.calls = []


def forget():
    """Forget what Civitai was asked, without changing what it answers."""
    Stub.calls = []


endpoints.CivitaiClient = Stub


def get(url, **params):
    r = client.get(url, params=params)
    return r.status_code, r.json()


def post(url, **data):
    r = client.post(url, data=data)
    return r.status_code, r.json()


def remote(model_id, version_id, images=(), **version_extra):
    """A model as Civitai returns it, with one version."""
    version = {'id': version_id, 'name': 'v1', 'baseModel': 'SDXL 1.0',
               'images': list(images),
               'files': [{'id': version_id * 7, 'name': 'm.safetensors',
                          'primary': True, 'downloadUrl': 'https://example.invalid/m'}]}
    version.update(version_extra)
    return {'id': model_id, 'name': 'Remote %d' % model_id, 'type': 'Checkpoint',
            'modelVersions': [version]}


# ------------------------------------------------------------------ searching
civitai(models={'items': [remote(90001, 90002), remote(OWNED_MODEL, OWNED_VERSION)],
                'nextCursor': 'page-2'})
status, body = get('/model-manager/civitai/models', query='cat')
check('a search answers', (status, body['success']), (200, True))
check('with what Civitai listed', len(body['models']), 2)
check('carrying the cursor onwards', body['nextCursor'], 'page-2')
check('the page size comes from the setting', body['pageSize'],
      opts.model_manager_civitai_page_size)
check('and the card size is parsed', (body['cardWidth'], body['cardHeight']), (200, 280))
check('a model that is not local is marked so', body['models'][0]['owned_locally'], False)
check('and one that is, is', body['models'][1]['owned_locally'], True)
check('naming which version', body['models'][1]['owned_versions'], [OWNED_VERSION])
check('nothing was filtered, so there are no filter stats', body['filterStats'], None)

# An owned model whose newest version is not the one held (#218): the search
# answers every version, in Civitai's order, so the card can say what is newer.
NEWER = remote(OWNED_MODEL, 990101)
NEWER['modelVersions'][0].update(name='v9', baseModel='Pony')
NEWER['modelVersions'].append(remote(OWNED_MODEL, OWNED_VERSION)['modelVersions'][0])
civitai(models={'items': [NEWER, remote(90001, 90002)], 'nextCursor': None})
status, body = get('/model-manager/civitai/models')
check('an Owned model lists the versions Civitai has before every one held',
      [(v.get('id'), v.get('name'), v.get('base_model')) for v in body['models'][0].get('newer_versions') or []],
      [(990101, 'v9', 'Pony')])
check('a model not owned has none', body['models'][1].get('newer_versions'), [])
check('the client was closed', ('close',) in Stub.calls, True)

status, body = get('/model-manager/civitai/models', types='Checkpoint,LORA',
                   base_models='SDXL 1.0, Pony', tag='anime', nsfw='true',
                   checkpoint_type='Trained', sort='Newest', period='Month',
                   limit=5)
asked = [c[1] for c in Stub.calls if c[0] == 'search_models'][-1]
check('the comma-separated lists are split', asked['types'], ['Checkpoint', 'LORA'])
check('and trimmed', asked['base_models'], ['SDXL 1.0', 'Pony'])
check('the single-valued filters are passed straight through',
      (asked['tag'], asked['nsfw'], asked['checkpoint_type'], asked['sort'],
       asked['period']), ('anime', True, 'Trained', 'Newest', 'Month'))
check('and an explicit limit beats the setting', body['pageSize'], 5)

# a card size the settings page cannot produce, but a hand-edited config can
opts.model_manager_civitai_card_size = 'nonsense'
status, body = get('/model-manager/civitai/models')
check('an unparseable card size falls back to the default',
      (body['cardWidth'], body['cardHeight']), (200, 280))
opts.model_manager_civitai_card_size = '150x210'
status, body = get('/model-manager/civitai/models')
check('and a good one is used', (body['cardWidth'], body['cardHeight']), (150, 210))
opts.model_manager_civitai_card_size = '200x280'

# a filter token left over from the prompt filter must not reach Civitai
from model_manager.civitai import encode_filter_token         # noqa: E402

civitai(models={'items': [], 'nextCursor': None})
get('/model-manager/civitai/models', cursor=encode_filter_token('real-cursor', 4))
asked = [c[1] for c in Stub.calls if c[0] == 'search_models'][-1]
check('a filter token is unwrapped before Civitai sees it',
      asked['cursor'], 'real-cursor')

civitai(raises=RuntimeError('Civitai is down'))
status, body = get('/model-manager/civitai/models')
check('a search that fails is a 500', status, 500)
check('with the reason', body['error'], 'Civitai is down')

# ------------------------------------------------- searching with the prompt filter
WITH_PROMPTS = remote(90010, 90011, images=[{'id': 1, 'meta': USABLE}])
WITHOUT = remote(90020, 90021, images=[{'id': 2, 'meta': None}])
civitai(models={'items': [WITH_PROMPTS, WITHOUT], 'nextCursor': None},
        images={'images': [], 'next_cursor': None})

# Each candidate's images are fetched to be checked; answer per version.
def images_for(version_id, cursor=None, limit=None):
    known = {90011: [{'id': 1, 'meta': USABLE}]}
    return {'images': known.get(version_id, [{'id': 9, 'meta': None}]),
            'next_cursor': None}


_scripted_images = Stub.get_model_images
Stub.get_model_images = lambda self, version_id, cursor=None, limit=None: (
    images_for(version_id, cursor, limit))

status, body = get('/model-manager/civitai/models', require_prompt='true', limit=2)
check('the prompt filter keeps only what it can reproduce',
      [m['id'] for m in body['models']], [90010])
check('and reports what it dropped', body['filterStats']['dropped'], 1)
check('having checked both', body['filterStats']['checked'], 2)
check('and says the bar it used', body['filterStats']['minUsable'], 1)

# ------------------------------------------------------------- the stream
civitai(models={'items': [WITH_PROMPTS, WITHOUT], 'nextCursor': None})
with client.stream('GET', '/model-manager/civitai/models/stream',
                   params={'limit': 2}) as response:
    lines = [json.loads(line) for line in response.iter_lines() if line.strip()]

kinds = [line['type'] for line in lines]
check('the stream opens with its metadata', kinds[0], 'meta')
check('announcing the page size', lines[0]['pageSize'], 2)
check('and the card size', (lines[0]['cardWidth'], lines[0]['cardHeight']), (200, 280))
check('progress is reported as it goes', 'progress' in kinds, True)
check('each qualifying model is sent as it is found', kinds.count('model'), 1)
check('marked up with local ownership',
      'owned_locally' in [m for m in lines if m['type'] == 'model'][0]['model'], True)
check('and it closes with the summary', kinds[-1], 'done')
check('carrying what was dropped', lines[-1]['filterStats']['dropped'], 1)

civitai(raises=RuntimeError('stream broke'))
with client.stream('GET', '/model-manager/civitai/models/stream') as response:
    lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
check('a stream that fails says so in the stream', lines[-1]['type'], 'error')
check('rather than as a status code', response.status_code, 200)
check('with the reason', lines[-1]['error'], 'stream broke')

# ---------------------------------------------------------- a random draw
# The draw itself is random_draw_test.py's; here, what the endpoint hands it
# and what it makes of the answer.
drawn_with = []
left_out = []
def fake_draw(civitai_client, filters, page_size, leave_out=None):
    drawn_with.append((filters, page_size, civitai_client.wait_on_rate_limit))
    left_out.append(set(leave_out or ()))
    yield 'progress', {'asked': 250, 'found': 0, 'requests': 1, 'listing': 0}
    yield 'done', {'models': [remote(90001, 90002), remote(OWNED_MODEL, OWNED_VERSION)],
                   'asked': 250, 'requests': 2, 'listed': False, 'matches': 600000,
                   'rate_limited': False, 'stopped': False}

real_draw = endpoints.iter_random_models
endpoints.iter_random_models = fake_draw
Stub.wait_on_rate_limit = True
civitai()
with client.stream('GET', '/model-manager/civitai/models/random', params={
        'types': 'Checkpoint', 'base_models': 'Pony, SDXL 1.0', 'nsfw': 'true', 'tag': 'anime',
        'checkpoint_type': 'Merge', 'period': 'Week', 'query': 'ignored', 'sort': 'Newest',
        'require_prompt': 'true', 'min_size_gb': '2', 'limit': 7}) as response:
    lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
kinds = [line['type'] for line in lines]
check('a draw streams: its metadata, progress, then what it drew', kinds, ['meta', 'progress', 'done'])
check('the page size it was asked for', (lines[0]['pageSize'], drawn_with[0][1]), (7, 7))
check('Civitai\'s own filters are handed on, and nothing else',
      drawn_with[0][0], {'types': ['Checkpoint'], 'base_models': ['Pony', 'SDXL 1.0'], 'nsfw': True,
                         'tag': 'anime', 'checkpoint_type': 'Merge', 'period': 'Week'})
check('a 429 is not sat out: the draw stops with what it found', drawn_with[0][2], False)
check('the models drawn come marked up with local ownership',
      [m['owned_locally'] for m in lines[-1]['models']], [False, True])
check('with what the draw cost', (lines[-1]['draw']['requests'], lines[-1]['draw']['matches']), (2, 600000))
check('the client was closed', ('close',) in Stub.calls, True)

def broken_draw(civitai_client, filters, page_size, leave_out=None):
    raise RuntimeError('draw broke')
    yield
endpoints.iter_random_models = broken_draw
with client.stream('GET', '/model-manager/civitai/models/random') as response:
    lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
check('a draw that fails says so in the stream', (lines[-1]['type'], lines[-1]['error']),
      ('error', 'draw broke'))

# What a draw leaves out (#191): the models the draws before it showed, under
# the same filters, and every model the library has a file of.
import model_manager.civitai.random_draw as rd           # noqa: E402
endpoints.iter_random_models = fake_draw
# Held means a file on disk, in a folder this WebUI loads from (#188): a
# row whose file is gone, or one elsewhere, is not held.
GONE, AWAY = 777001, 777002
db.upsert_version({'file_path': os.path.join(facts['models_dir'], 'Lora', 'gone.safetensors'),
                   'file_name': 'gone.safetensors', 'id': GONE * 10, 'model_id': GONE, 'has_civitai_data': True})
away = os.path.join(WORK, 'elsewhere', 'away.safetensors')
os.makedirs(os.path.dirname(away), exist_ok=True)
open(away, 'wb').write(b'weights')
db.upsert_version({'file_path': away, 'file_name': 'away.safetensors', 'id': AWAY * 10, 'model_id': AWAY,
                   'has_civitai_data': True})
import model_manager.api.annotations as annotations      # noqa: E402
held = getattr(annotations, 'held_model_ids', None)
library = held(db) if held else set()
check('the library\'s models: those with a file held here, no other',
      (OWNED_MODEL in library, 90001 in library, GONE in library, AWAY in library), (True, False, False, False))


def draw_now(**params):
    with client.stream('GET', '/model-manager/civitai/models/random', params=params) as response:
        return [json.loads(line) for line in response.iter_lines() if line.strip()][-1]


getattr(rd, 'forget_shown', lambda: None)()
left_out.clear()
first = draw_now(types='LORA')
second = draw_now(types='LORA')
check('the first draw leaves out the library\'s models', left_out[0], library)
check('the next, also what the first showed', left_out[1] - library, {90001})
check('and says how many of each it left out',
      ({k: first['draw'].get(k) for k in ('shown_before', 'in_library', 'shown_total')},
       {k: second['draw'].get(k) for k in ('shown_before', 'in_library', 'shown_total')}),
      ({'shown_before': 0, 'in_library': len(library), 'shown_total': 1},
       {'shown_before': 1, 'in_library': len(library), 'shown_total': 1}))
draw_now(types='Checkpoint')
check('other filters start afresh', left_out[2], library)
draw_now(types='LORA')
check('and going back finds nothing shown under the old ones', left_out[3], library)
forgot = client.post('/model-manager/civitai/models/random/forget')
check('Start over is answered', (forgot.status_code, forgot.json().get('success')), (200, True))
draw_now(types='LORA')
check('and forgets what was shown', left_out[-1], library)
endpoints.iter_random_models = real_draw

# ------------------------------------------------- searching by file size
# Civitai cannot filter on size, so the endpoint checks each result's
# latest version's primary file and fills the page from what fits.
def sized(model_id, size_gb):
    m = remote(model_id, model_id + 1)
    m['modelVersions'][0]['files'][0]['sizeKB'] = size_gb * 1024 * 1024
    return m

civitai(models={'items': [sized(90050, 0.1), sized(90060, 6.5), sized(90070, 2.0)],
                'nextCursor': None})
status, body = get('/model-manager/civitai/models', min_size_gb='1', max_size_gb='7', limit=5)
check('a size range keeps what is inside it', [m['id'] for m in body['models']], [90060, 90070])
check('and reports what it passed over', body['filterStats']['rejected'], 1)
check('saying the size filter was on and the prompt filter was not',
      (body['filterStats']['sizeFilter'], body['filterStats']['promptFilter']), (True, False))
check('without a single image lookup',
      [c for c in Stub.calls if c[0] == 'get_model_images'], [])
asked = [c[1] for c in Stub.calls if c[0] == 'search_models'][-1]
check('asking Civitai for as much as it gives per call', asked['limit'], 100)
check('and never asking it about size, which it would not understand',
      [k for k in asked if 'size' in k], [])

civitai(models={'items': [sized(90050, 0.1)], 'nextCursor': None})
status, body = get('/model-manager/civitai/models', min_size_gb='0', max_size_gb='0')
check('zero on both sides is no filter', body['filterStats'], None)

# The model with prompts, now with a size to judge it by; without one it is
# in no range at all.
import copy                                                   # noqa: E402
SMALL_WITH_PROMPTS = copy.deepcopy(WITH_PROMPTS)
SMALL_WITH_PROMPTS['modelVersions'][0]['files'][0]['sizeKB'] = 0.1 * 1024 * 1024

civitai(models={'items': [SMALL_WITH_PROMPTS, WITHOUT, sized(90080, 6.5)], 'nextCursor': None})
status, body = get('/model-manager/civitai/models', require_prompt='true',
                   max_size_gb='1', limit=5)
check('with both filters, both apply', [m['id'] for m in body['models']], [90010])
check('the size filter goes first, so the big one is never prompt-checked',
      [c[1] for c in Stub.calls if c[0] == 'get_model_images' and c[1] == 90081], [])

civitai(models={'items': [SMALL_WITH_PROMPTS, sized(90080, 6.5)], 'nextCursor': None})
with client.stream('GET', '/model-manager/civitai/models/stream',
                   params={'limit': 5, 'max_size_gb': 1}) as response:
    lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
check('the stream takes the range too',
      [line['model']['id'] for line in lines if line['type'] == 'model'], [90010])
check('and reports it', lines[-1]['filterStats']['rejected'], 1)

# Size alone streams too, since a narrow range can take several searches.
civitai(models={'items': [sized(90050, 0.1), sized(90060, 6.5)], 'nextCursor': None})
with client.stream('GET', '/model-manager/civitai/models/stream',
                   params={'limit': 5, 'max_size_gb': 1, 'require_prompt': 'false'}) as response:
    lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
check('told not to check prompts, the stream filters on size alone',
      [line['model']['id'] for line in lines if line['type'] == 'model'], [90050])
check('without looking at a single image',
      [c for c in Stub.calls if c[0] == 'get_model_images'], [])
check('saying so in its summary',
      (lines[-1]['filterStats']['promptFilter'], lines[-1]['filterStats']['sizeFilter']),
      (False, True))
check('asking Civitai for as much as it gives per call',
      [c[1] for c in Stub.calls if c[0] == 'search_models'][-1]['limit'], 100)

# ------------------------------------------------- Hide models in my library (#217)
# The models the library holds are left out, by the rule the Owned badge and
# a draw use (#188): a row whose file is gone, or one in a folder this WebUI
# does not load, is not held, and stays shown.
HELD = sorted(library)[:2]
LISTED = [remote(90120, 90121), remote(HELD[0], HELD[0] * 10 + 1), remote(GONE, GONE * 10),
          remote(AWAY, AWAY * 10), remote(HELD[1], HELD[1] * 10 + 1), remote(90130, 90131)]
civitai(models={'items': LISTED, 'nextCursor': None})
status, body = get('/model-manager/civitai/models', hide_owned='true', limit=10)
check('the box leaves out the models the library holds, and no other',
      [m['id'] for m in body['models']], [90120, GONE, AWAY, 90130])
check('saying how many, and that it was on',
      ((body['filterStats'] or {}).get('inLibrary'), (body['filterStats'] or {}).get('libraryFilter')),
      (2, True))
check('a free check: Civitai asked for as much as it gives per call, no image looked up',
      ([c[1] for c in Stub.calls if c[0] == 'search_models'][-1]['limit'],
       [c for c in Stub.calls if c[0] == 'get_model_images']), (100, []))

civitai(models={'items': LISTED, 'nextCursor': None})
with client.stream('GET', '/model-manager/civitai/models/stream',
                   params={'limit': 10, 'hide_owned': 'true', 'require_prompt': 'false'}) as response:
    lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
check('the stream leaves them out too',
      [line['model']['id'] for line in lines if line['type'] == 'model'], [90120, GONE, AWAY, 90130])
# Progress is sent as models are passed over, not only after each search
# (R3): within one batch, the line counts them before the page is done.
check('its progress counts them as it goes',
      [line.get('in_library') for line in lines if line['type'] == 'progress'][-1], 2)
check('and its summary says so', (lines[-1].get('filterStats') or {}).get('inLibrary'), 2)

civitai(models={'items': LISTED, 'nextCursor': None})
status, body = get('/model-manager/civitai/models', limit=10)
check('unticked, nothing is left out, and nothing filtered',
      (len(body['models']), body['filterStats']), (len(LISTED), None))

# ------------------------------ ...but an owned model with a newer version stays (#386)
# By the New version badge's rule: a version Civitai lists before every one
# held here. Held here means this WebUI's folders: a newer version whose file
# sits only in another WebUI's folder is still newer to this one.
def listing(model_id, version_ids):
    """A model as Civitai's search answers it, its versions in Civitai's order."""
    return {'id': model_id, 'name': 'Remote %d' % model_id, 'type': 'Checkpoint',
            'modelVersions': [remote(model_id, v)['modelVersions'][0] for v in version_ids]}


TWO_SIDES = 777003
here = os.path.join(facts['models_dir'], 'Lora', 'two_sides_v1.safetensors')
there = os.path.join(WORK, 'elsewhere', 'two_sides_v3.safetensors')
for path in (here, there):
    open(path, 'wb').write(b'weights')
for path, vid in ((here, TWO_SIDES * 10 + 1), (there, TWO_SIDES * 10 + 3)):
    db.upsert_version({'file_path': path, 'file_name': os.path.basename(path), 'id': vid,
                       'model_id': TWO_SIDES, 'has_civitai_data': True})
read_held = getattr(annotations, 'held_versions', None)
held_by_model = read_held(db) if read_held else {}
H0 = sorted(held_by_model.get(HELD[0]) or [0])[0]
H1 = sorted(held_by_model.get(HELD[1]) or [0])[0]
# A version held under a row naming another model - moved on Civitai since
# the last sync: the badge counts it held by its id, and so does the box.
MOVED, MOVED_FROM = 777004, 777005
for name, vid, mid in (('moved_v1.safetensors', MOVED * 10 + 1, MOVED), ('moved_v2.safetensors', MOVED * 10 + 2, MOVED_FROM)):
    path = os.path.join(facts['models_dir'], 'Lora', name)
    open(path, 'wb').write(b'weights')
    db.upsert_version({'file_path': path, 'file_name': name, 'id': vid, 'model_id': mid, 'has_civitai_data': True})
NEWER = [listing(HELD[0], [990001, H0]),                  # a newer version listed first: stays
         listing(HELD[1], [H1, 990002]),                  # nothing before the held one: hidden
         listing(GONE + 100, [990003]),                   # not held at all: shown, as ever
         listing(TWO_SIDES, [TWO_SIDES * 10 + 3, TWO_SIDES * 10 + 2, TWO_SIDES * 10 + 1]),
         listing(MOVED, [MOVED * 10 + 2, MOVED * 10 + 1]),  # its first is held, under the other model: hidden
         listing(MOVED_FROM, [990009])]                    # its held version no longer listed: hidden
check('the held versions are read for every held model, by the held-here rule',
      (bool(held_by_model.get(HELD[0])), sorted(held_by_model.get(TWO_SIDES) or [])), (True, [TWO_SIDES * 10 + 1]))

civitai(models={'items': NEWER, 'nextCursor': None})
status, body = get('/model-manager/civitai/models', hide_owned='true', limit=10)
kept = {m['id']: m for m in body.get('models') or []}
check('an owned model with a newer version stays, one with none is hidden; one whose newer files sit in the other WebUI stays',
      [m['id'] for m in body.get('models') or []], [HELD[0], GONE + 100, TWO_SIDES])
check('marked Owned, its New version naming the newer one',
      (kept.get(HELD[0], {}).get('owned_locally'),
       [v.get('id') for v in kept.get(HELD[0], {}).get('newer_versions') or []]), (True, [990001]))
check('the one whose newer files sit in the other WebUI: its badge names both, as newer to this one',
      [v.get('id') for v in kept.get(TWO_SIDES, {}).get('newer_versions') or []], [TWO_SIDES * 10 + 3, TWO_SIDES * 10 + 2])
check('every Owned model on the page carries a New version badge',
      all(m.get('newer_versions') for m in body.get('models') or [] if m.get('owned_locally')), True)
check('hidden and counted in the library: nothing newer, a first version held under another model, '
      'a held version Civitai no longer lists', (body.get('filterStats') or {}).get('inLibrary'), 3)

civitai(models={'items': NEWER, 'nextCursor': None})
with client.stream('GET', '/model-manager/civitai/models/stream',
                   params={'limit': 10, 'hide_owned': 'true', 'require_prompt': 'false'}) as response:
    lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
check('the stream keeps the same models, in the same order',
      [line['model']['id'] for line in lines if line['type'] == 'model'], [HELD[0], GONE + 100, TWO_SIDES])

# ---------------------------- New version with a base model picked (#387)
# With a base model set, Civitai's search lists only that base model's
# versions, so a version held on another one is not in the answer. Each held
# row carries its base model and date, as a sync writes them.
def held_file(name, version_id, model_id, base, published):
    path = os.path.join(facts['models_dir'], 'Lora', name)
    open(path, 'wb').write(b'weights')
    db.upsert_version({'file_path': path, 'file_name': name, 'id': version_id, 'model_id': model_id,
                       'base_model': base, 'published_at': published, 'has_civitai_data': True})


def krea(model_id, *versions):
    """A model as a search with Krea 2 set answers it: (version id, publishedAt), each on Krea 2."""
    return {'id': model_id, 'name': 'Remote %d' % model_id, 'type': 'LORA',
            'modelVersions': [remote(model_id, vid, baseModel='Krea 2', publishedAt=at)['modelVersions'][0]
                              for vid, at in versions]}


JAN, FEB, MAR, MAY = ('2026-01-01T10:00:00.000Z', '2026-02-01T10:00:00.000Z',
                      '2026-03-01T10:00:00.000Z', '2026-05-01T10:00:00.000Z')
ONLY_ILL, ONLY_ILL_OLD, MOVED_IN, MOVED_OUT = 777101, 777102, 777103, 777104
held_file('only_ill.safetensors', ONLY_ILL * 10 + 1, ONLY_ILL, 'Illustrious', MAR)
held_file('only_ill_old.safetensors', ONLY_ILL_OLD * 10 + 1, ONLY_ILL_OLD, 'Illustrious', MAR)
# Held on Krea 2 under this model's row (January), and under another
# model's row a Krea 2 version this model now lists (February).
held_file('moved_in_v1.safetensors', MOVED_IN * 10 + 1, MOVED_IN, 'Krea 2', JAN)
held_file('moved_in_v2.safetensors', MOVED_IN * 10 + 2, MOVED_OUT, 'Krea 2', FEB)
# Held only in another WebUI's folder: not held here, so not Owned, whatever
# its base model.
ELSEWHERE_ONLY = 777109
there_only = os.path.join(WORK, 'elsewhere', 'else_only_v1.safetensors')
open(there_only, 'wb').write(b'weights')
db.upsert_version({'file_path': there_only, 'file_name': os.path.basename(there_only), 'id': ELSEWHERE_ONLY * 10 + 1,
                   'model_id': ELSEWHERE_ONLY, 'base_model': 'Illustrious', 'published_at': MAR,
                   'has_civitai_data': True})
PICKED_ANSWER = [krea(ONLY_ILL, (ONLY_ILL * 10 + 2, MAY)),                   # after the March one held
                 krea(ONLY_ILL_OLD, (ONLY_ILL_OLD * 10 + 2, FEB)),           # before it
                 krea(MOVED_IN, (MOVED_IN * 10 + 2, FEB), (MOVED_IN * 10 + 1, JAN)),
                 krea(ELSEWHERE_ONLY, (ELSEWHERE_ONLY * 10 + 2, MAY))]
newer_ids = lambda m: [v.get('id') for v in (m or {}).get('newer_versions') or []]

civitai(models={'items': PICKED_ANSWER, 'nextCursor': None})
status, body = get('/model-manager/civitai/models', base_models='Krea 2', limit=10)
shown = {m['id']: m for m in body.get('models') or []}
check('387. Krea 2 picked, held only on Illustrious (March), a Krea 2 version from May: the badge names it, '
      'none held on Krea 2',
      (newer_ids(shown.get(ONLY_ILL)), shown.get(ONLY_ILL, {}).get('newer_for'),
       shown.get(ONLY_ILL, {}).get('newer_held_on_base')), ([ONLY_ILL * 10 + 2], 'Krea 2', False))
check('387. Krea 2 picked, its Krea 2 version from February only: no badge', newer_ids(shown.get(ONLY_ILL_OLD)), [])
check('387. Krea 2 picked, a version held under another model\'s row, listed here: held - not newer, '
      'and the one held here compared with it', newer_ids(shown.get(MOVED_IN)), [])
check('387. Krea 2 picked, held only in another WebUI\'s folder: not Owned, and no badge',
      (shown.get(ELSEWHERE_ONLY, {}).get('owned_locally'), newer_ids(shown.get(ELSEWHERE_ONLY))), (False, []))

civitai(models={'items': PICKED_ANSWER, 'nextCursor': None})
with client.stream('GET', '/model-manager/civitai/models/stream',
                   params={'limit': 10, 'base_models': 'Krea 2', 'require_prompt': 'false'}) as response:
    lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
check('387. the stream marks it so too',
      [newer_ids(line['model']) for line in lines if line['type'] == 'model' and line['model']['id'] == ONLY_ILL],
      [[ONLY_ILL * 10 + 2]])


def picked_draw(civitai_client, filters, page_size, leave_out=None):
    # As a draw whose library could not be read: the library's models kept in.
    yield 'done', {'models': [krea(ONLY_ILL, (ONLY_ILL * 10 + 2, MAY))], 'asked': 1, 'requests': 1,
                   'listed': False, 'matches': 1, 'rate_limited': False, 'stopped': False}


endpoints.iter_random_models = picked_draw
try:
    with client.stream('GET', '/model-manager/civitai/models/random', params={'base_models': 'Krea 2'}) as response:
        lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
finally:
    endpoints.iter_random_models = real_draw
check('387. and a draw with Krea 2 set, its library model kept in',
      [newer_ids(m) for m in lines[-1].get('models') or []], [[ONLY_ILL * 10 + 2]])

civitai(models={'items': PICKED_ANSWER, 'nextCursor': None})
status, body = get('/model-manager/civitai/models', base_models='Krea 2', hide_owned='true', limit=10)
check('387. Hide ticked, Krea 2 picked: the one with a Krea 2 version after every one held stays; '
      'one with only an older one, and the one whose newest Krea 2 version is held, are left out; '
      'one held only in another WebUI\'s folder is not in the library here, and stays',
      [m['id'] for m in body.get('models') or []], [ONLY_ILL, ELSEWHERE_ONLY])

# Nothing picked, every version listed: as before.
FULL = {'id': ONLY_ILL, 'name': 'Remote', 'type': 'LORA', 'modelVersions': [
    remote(ONLY_ILL, ONLY_ILL * 10 + 2, baseModel='Krea 2', publishedAt=MAY)['modelVersions'][0],
    remote(ONLY_ILL, ONLY_ILL * 10 + 3, baseModel='MOSS Image', publishedAt=JAN)['modelVersions'][0],
    remote(ONLY_ILL, ONLY_ILL * 10 + 1, baseModel='Illustrious', publishedAt=MAR)['modelVersions'][0]]}
civitai(models={'items': [FULL], 'nextCursor': None})
status, body = get('/model-manager/civitai/models', limit=10)
check('387. nothing picked: the versions sorted before the held one, whatever their base model, as before; '
      'no base model named', (newer_ids((body.get('models') or [{}])[0]), (body.get('models') or [{}])[0].get('newer_for')),
      ([ONLY_ILL * 10 + 2], None))
# A card opened by its id was narrowed by no filter of the page: today's rule.
civitai(model=FULL)
status, body = get('/model-manager/civitai/models/%d' % ONLY_ILL)
check('387. a card opened by its id: today\'s rule, no base model named',
      (newer_ids(body.get('model')), (body.get('model') or {}).get('newer_for')), ([ONLY_ILL * 10 + 2], None))
# What the page is told the library holds is as before: the held versions'
# base models and dates stay on the server.
status, body = get('/model-manager/civitai/owned', model_ids=str(ONLY_ILL), version_ids=str(ONLY_ILL * 10 + 1))
check('387. the library\'s answer to the page keeps its own keys', sorted(body), ['models', 'success', 'versions'])

# A library that cannot be read fails the search, as the cards' Owned badges,
# reading the same rows, would.
def unreadable(db):
    raise RuntimeError('library unreadable')

# The search reads the library through held_versions since #386; the check
# fails, not the suite, on code without it.
real_held = getattr(endpoints, 'held_versions', None)
check('the search reads the library\'s held versions', real_held is not None)
endpoints.held_versions = unreadable
try:
    civitai(models={'items': LISTED, 'nextCursor': None})
    status, body = get('/model-manager/civitai/models', hide_owned='true', limit=10)
    check('a library that cannot be read fails the search, saying why',
          (status, body.get('error')), (500, 'library unreadable'))
    civitai(models={'items': LISTED, 'nextCursor': None})
    with client.stream('GET', '/model-manager/civitai/models/stream',
                       params={'limit': 10, 'hide_owned': 'true', 'require_prompt': 'false'}) as response:
        lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
    check('and the stream says so in the stream',
          (lines[-1]['type'], lines[-1].get('error')), ('error', 'library unreadable'))
finally:
    if real_held is None:
        del endpoints.held_versions
    else:
        endpoints.held_versions = real_held

# --------------------------------------- Hide paid and Early Access models (#385)
# A model whose shown version - Civitai's first, the card's - is paid or Early
# Access is left out, read as the card's badge reads it; an older paid version
# under a free shown one keeps the model.
# An end a year from the day the suite runs: a fixed date turns free once it
# passes (#474).
EARLY = (datetime.now(timezone.utc) + timedelta(days=365)).strftime('%Y-%m-%dT%H:%M:%SZ')
OLDER_PAID = remote(90180, 90181)
OLDER_PAID['modelVersions'].append(dict(remote(90180, 90182, paidAccess={'permanent': True})['modelVersions'][0]))
PRICED = [remote(90140, 90141), remote(90150, 90151, paidAccess={'permanent': True}),
          remote(90160, 90161, paidAccess={'endsAt': EARLY}), remote(90170, 90171, earlyAccessDeadline=EARLY),
          OLDER_PAID]
civitai(models={'items': PRICED, 'nextCursor': None})
status, body = get('/model-manager/civitai/models', hide_paid='true', limit=10)
check('the box alone leaves out Paid, Early Access by its end, and by a bare deadline; not an older paid version',
      [m['id'] for m in body.get('models') or []], [90140, 90180])
check('saying how many, and that it was on',
      ((body.get('filterStats') or {}).get('paid'), (body.get('filterStats') or {}).get('paidFilter')), (3, True))
check('a free check: Civitai asked for as much as it gives per call, no image looked up',
      ([c[1] for c in Stub.calls if c[0] == 'search_models'][-1]['limit'],
       [c for c in Stub.calls if c[0] == 'get_model_images']), (100, []))

civitai(models={'items': PRICED, 'nextCursor': None})
with client.stream('GET', '/model-manager/civitai/models/stream',
                   params={'limit': 10, 'hide_paid': 'true', 'require_prompt': 'false'}) as response:
    lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
check('the stream leaves them out too',
      [line['model']['id'] for line in lines if line['type'] == 'model'], [90140, 90180])
check('its progress counts them as it goes',
      [line.get('paid') for line in lines if line['type'] == 'progress'][-1:], [3])
check('and its summary says so',
      ((lines[-1].get('filterStats') or {}).get('paid'), (lines[-1].get('filterStats') or {}).get('paidFilter')),
      (3, True))

# Unticked, with another free check on - the Hide box, none of them held - the loop runs and keeps them all.
civitai(models={'items': PRICED, 'nextCursor': None})
status, body = get('/model-manager/civitai/models', hide_owned='true', limit=10)
check('unticked, with the Hide box on, every paid model stays',
      [m['id'] for m in body.get('models') or []], [90140, 90150, 90160, 90170, 90180])
check('and the status line is told the box was off, nothing passed over as paid',
      ((body.get('filterStats') or {}).get('paidFilter'), (body.get('filterStats') or {}).get('paid')), (False, 0))

# 474. Early Access whose end has passed is free, though the search still
# lists it so: Hide keeps its model, Only passes it over where it was the
# model's only paid version, and it has no badge.
ENDED = (datetime.now(timezone.utc) - timedelta(days=1)).strftime('%Y-%m-%dT%H:%M:%S.000Z')
ENDED_MODELS = [remote(90260, 90261, paidAccess={'permanent': False, 'endsAt': ENDED}, earlyAccessDeadline=ENDED),
                remote(90270, 90271, paidAccess={'permanent': True})]
civitai(models={'items': ENDED_MODELS, 'nextCursor': None})
status, body = get('/model-manager/civitai/models', paid='hide', limit=10)
check('474. Hide keeps a model whose Early Access ended yesterday', [m['id'] for m in body.get('models') or []], [90260])
civitai(models={'items': ENDED_MODELS, 'nextCursor': None})
status, body = get('/model-manager/civitai/models', paid='only', limit=10)
check('474. Only passes it over where it was the model\'s only paid version',
      [m['id'] for m in body.get('models') or []], [90270])
civitai(models={'items': ENDED_MODELS, 'nextCursor': None})
status, body = get('/model-manager/civitai/models', limit=10)
check('474. its paid_access is None: no badge',
      [v['paid_access'] for m in body.get('models') or [] for v in m['modelVersions']],
      [None, {'permanent': True, 'ends_at': None}])

# ------------------------------------------------ The paid switch: Show, Hide, Only (#437)
# The box became a switch. `paid=hide` is the box; `paid=only` keeps the models
# with any paid or Early Access version, the shown one or an older one, and
# passes over the rest, counted under `paid`. A page loaded before the switch
# still sends `hide_paid`, which `paid` outranks.
def search_ids(**params):
    civitai(models={'items': PRICED, 'nextCursor': None})
    status, body = get('/model-manager/civitai/models', limit=10, **params)
    stats = body.get('filterStats') or {}
    return [m['id'] for m in body.get('models') or []], stats.get('paid'), stats.get('paidFilter')


check('Only keeps every model with a paid version, the older-paid one too, and counts the free one passed over',
      search_ids(paid='only'), ([90150, 90160, 90170, 90180], 1, True))
check('Hide by its new name does what the box did',
      search_ids(paid='hide'), ([90140, 90180], 3, True))
check('the switch outranks the old box: Only wins over hide_paid',
      search_ids(paid='only', hide_paid='true'), ([90150, 90160, 90170, 90180], 1, True))
check('a part the switch does not have is Show, whatever the old box says',
      search_ids(paid='all', hide_paid='true')[0], [90140, 90150, 90160, 90170, 90180])

civitai(models={'items': PRICED, 'nextCursor': None})
with client.stream('GET', '/model-manager/civitai/models/stream',
                   params={'limit': 10, 'paid': 'only', 'require_prompt': 'false'}) as response:
    lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
check('the stream keeps the same models under Only',
      [line['model']['id'] for line in lines if line['type'] == 'model'], [90150, 90160, 90170, 90180])
check('and its progress counts the free one it passed over',
      [line.get('paid') for line in lines if line['type'] == 'progress'][-1:], [1])

# A model with no versions is free; with a Base Model picked Civitai lists only
# the versions on it, so a model whose paid version is on another base model
# comes back with its free ones alone, and Only passes it over.
NO_VERSIONS = {'id': 90190, 'name': 'Remote 90190', 'type': 'Checkpoint', 'modelVersions': []}
OTHER_BASE = remote(90200, 90201)
civitai(models={'items': [NO_VERSIONS, OTHER_BASE, PRICED[1]], 'nextCursor': None})
status, body = get('/model-manager/civitai/models', limit=10, paid='only', base_models='Illustrious')
check('Only passes over a model with no versions, and one whose listed versions are all free',
      ([m['id'] for m in body.get('models') or []], (body.get('filterStats') or {}).get('paid')), ([90150], 2))
check('and asked Civitai for that base model alone',
      [c[1] for c in Stub.calls if c[0] == 'search_models'][-1].get('base_models'), ['Illustrious'])

# ------------------------------------------------- Only Show Models with SFW images
# Each candidate's first images are looked at; one above PG-13 rules it out.
from model_manager.api import prompts as prompt_checks          # noqa: E402

def gallery_for(version_id, cursor=None, limit=None):
    levels = {90091: [1, 2], 90093: [1, 8]}.get(version_id, [1])
    return {'images': [{'id': version_id * 10 + n, 'browsingLevel': level, 'meta': None}
                       for n, level in enumerate(levels)], 'next_cursor': None}

Stub.get_model_images = lambda self, version_id, cursor=None, limit=None: (
    Stub.calls.append(('get_model_images', version_id)) or gallery_for(version_id))

SAFE, RACY = remote(90090, 90091), remote(90092, 90093)

prompt_checks.forget_sfw_verdicts()
civitai(models={'items': [SAFE, RACY], 'nextCursor': None})
status, body = get('/model-manager/civitai/models', sfw_only='true', limit=5)
check('Only Show Models with SFW images keeps the model whose examples are all safe',
      [m['id'] for m in body['models']], [90090])
check('reporting what it left out', (body['filterStats']['unsafe'],
                                      body['filterStats']['sfwFilter']), (1, True))

prompt_checks.forget_sfw_verdicts()
civitai(models={'items': [SAFE, RACY], 'nextCursor': None})
status, body = get('/model-manager/civitai/models', sfw_only='true', nsfw='true', limit=5)
check('with NSFW models included it means nothing, and is ignored',
      [m['id'] for m in body['models']], [90090, 90092])
check('without a single image being fetched for it',
      [c for c in Stub.calls if c[0] == 'get_model_images'], [])

prompt_checks.forget_sfw_verdicts()
civitai(models={'items': [SAFE, RACY], 'nextCursor': None})
with client.stream('GET', '/model-manager/civitai/models/stream',
                   params={'limit': 5, 'sfw_only': 'true', 'require_prompt': 'false'}) as response:
    lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
check('the stream takes it too',
      [line['model']['id'] for line in lines if line['type'] == 'model'], [90090])
check('and says so', (lines[-1]['filterStats']['sfwFilter'],
                      lines[-1]['filterStats']['unsafe'],
                      lines[-1]['filterStats']['promptFilter']), (True, 1, False))

# ------------------------------------------- filling every page, if asked
# Most models fail the SFW check, so a page normally stops after its checks
# (20 here, for a page of 2) and comes back short. The setting lifts that.
# Twenty-five models with an NSFW image, then two without.
MANY = [remote(91000 + 2 * n, 91001 + 2 * n) for n in range(25)] + \
       [remote(91100, 91101), remote(91102, 91103)]
Stub.get_model_images = lambda self, version_id, cursor=None, limit=None: (
    Stub.calls.append(('get_model_images', version_id)) or
    {'images': [{'id': version_id, 'browsingLevel': 1 if version_id > 91100 else 8,
                 'meta': None}], 'next_cursor': None})

prompt_checks.forget_sfw_verdicts()
civitai(models={'items': MANY, 'nextCursor': None})
status, body = get('/model-manager/civitai/models', sfw_only='true', limit=2)
check('by default an SFW page stops after its checks and comes back short',
      (body['models'], body['filterStats']['budgetReached'], body['filterStats']['checked']),
      ([], True, 20))

opts.model_manager_civitai_sfw_fill_page = True
try:
    prompt_checks.forget_sfw_verdicts()
    civitai(models={'items': MANY, 'nextCursor': None})
    status, body = get('/model-manager/civitai/models', sfw_only='true', limit=2)
    check('with the setting on, it keeps going until the page is full',
          ([m['id'] for m in body['models']], body['filterStats']['budgetReached']),
          ([91100, 91102], False))

    prompt_checks.forget_sfw_verdicts()
    civitai(models={'items': MANY, 'nextCursor': None})
    with client.stream('GET', '/model-manager/civitai/models/stream',
                       params={'limit': 2, 'sfw_only': 'true', 'require_prompt': 'false'}) as response:
        lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
    check('the stream as well',
          [line['model']['id'] for line in lines if line['type'] == 'model'], [91100, 91102])

    # Only in SFW mode. Everything else keeps its limits.
    from model_manager.api.civitai import (                 # noqa: E402
        MAX_FILTER_SEARCHES, _filter_options, size_range_check)

    class Quiet:
        wait_on_rate_limit = True

    def limits(**kw):
        base = dict(require_prompt=False, sfw_only=False, nsfw=False, size_check=None,
                    limit=20, min_usable=1, fill_page=True)
        base.update(kw)
        _, o = _filter_options(Quiet(), **base)
        return o['max_checks'], o['max_searches']

    check('the setting lifts both limits in SFW mode', limits(sfw_only=True), (None, None))
    check('but not for the prompt filter alone', limits(require_prompt=True),
          (80, MAX_FILTER_SEARCHES))
    check('nor for a size range alone', limits(size_check=size_range_check(0, 1)),
          (80, MAX_FILTER_SEARCHES))
    check('nor when NSFW models are included, where SFW mode does not apply',
          limits(sfw_only=True, nsfw=True), (80, MAX_FILTER_SEARCHES))
    check('and with the setting off, SFW mode keeps them',
          limits(sfw_only=True, fill_page=False), (80, MAX_FILTER_SEARCHES))
finally:
    opts.model_manager_civitai_sfw_fill_page = False

Stub.get_model_images = _scripted_images

# ------------------------- Fill each page under Only (#437)
# "Fill each page with models when keeping only paid ones": under Only, no
# bound on searches - the whole loop's - and a 429 stops the page, as the SFW
# check's; the limit on checks stays the checks'. Hide, Show and the SFW
# setting keep theirs.
def paid_limits(**kw):
    base = dict(require_prompt=False, sfw_only=False, nsfw=False, size_check=None, limit=20, min_usable=1,
                fill_page=False, paid='only', paid_fill_page=True)
    base.update(kw)
    quiet = Quiet()
    try:
        _, o = _filter_options(quiet, **base)
    except TypeError as e:            # the code before #437's setting takes no such argument
        return repr(e)
    return o['max_checks'], o['max_searches'], quiet.wait_on_rate_limit


check('437. Only, the setting off: 5 searches, a 429 waited out, as before',
      paid_limits(paid_fill_page=False), (80, MAX_FILTER_SEARCHES, True))
check('437. Only, the setting on: no bound on searches, and a 429 stops the page', paid_limits(), (80, None, False))
check('437. on, with usable prompts beside Only: the checks keep their bound, the searches none',
      paid_limits(require_prompt=True), (80, None, False))
check('437. on, with SFW images beside Only, its own setting off: the same', paid_limits(sfw_only=True), (80, None, False))
check('437. on, with a size range beside Only: no bound for it either',
      paid_limits(size_check=size_range_check(0, 1)), (80, None, False))
check('437. on, with the library\'s models left out beside Only: no bound for that either',
      paid_limits(leave_out={1}), (80, None, False))
check('437. on, under Hide with a size range: 5 searches, as before',
      paid_limits(paid='hide', size_check=size_range_check(0, 1)), (80, MAX_FILTER_SEARCHES, True))
check('437. on, under Show with a size range: 5 searches, as before',
      paid_limits(paid='', size_check=size_range_check(0, 1)), (80, MAX_FILTER_SEARCHES, True))
check('437. the SFW setting on and this off, SFW images on: the SFW setting\'s limits, as before',
      paid_limits(sfw_only=True, fill_page=True, paid='', paid_fill_page=False), (None, None, False))


class OnePaidASearch(Stub):
    """Nine searches, each with one paid model among free ones, a cursor to the next."""

    searched = 0

    def search_models(self, **kwargs):
        OnePaidASearch.searched += 1
        n = int(str(kwargs.get('cursor') or 'p0')[1:])
        paid = {'id': 95000 + n, 'name': 'Paid %d' % n, 'type': 'LORA', 'stats': {}, 'creator': {},
                'modelVersions': [{'id': 950000 + n, 'files': [], 'images': [], 'paidAccess': {'permanent': True}}]}
        free = [{'id': 96000 + n * 10 + i, 'name': 'Free', 'type': 'LORA', 'stats': {}, 'creator': {},
                 'modelVersions': [{'id': 960000 + n * 10 + i, 'files': [], 'images': []}]} for i in range(3)]
        return {'items': free + [paid], 'metadata': {'nextCursor': 'p%d' % (n + 1) if n < 8 else None},
                'nextCursor': 'p%d' % (n + 1) if n < 8 else None}


def paid_page(fill):
    opts.model_manager_civitai_paid_fill_page = fill
    endpoints.CivitaiClient = OnePaidASearch
    OnePaidASearch.searched = 0
    try:
        with client.stream('GET', '/model-manager/civitai/models/stream',
                           params={'limit': 7, 'paid': 'only', 'require_prompt': 'false'}) as response:
            lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
    finally:
        opts.model_manager_civitai_paid_fill_page = False
        endpoints.CivitaiClient = Stub
    done_line = [line for line in lines if line['type'] == 'done']
    return ([line['model']['id'] for line in lines if line['type'] == 'model'], OnePaidASearch.searched,
            (done_line[0].get('filterStats') or {}).get('budgetReached') if done_line else 'no done line')


check('437. the stream, setting on: the page of 7 full after 7 searches, not the 9 Civitai has',
      paid_page(True), ([95000 + n for n in range(7)], 7, False))
check('437. the stream, setting off: 5 searches, 5 models, the page short', paid_page(False),
      ([95000 + n for n in range(5)], 5, True))

# ------------------------- filling the pages of a search with NSFW (#424)
# For a search with words, Civitai picks a page's worth of matches and leaves
# some out after, so a page that includes NSFW models comes back short. With
# "Fill each page with models when including NSFW models" on, the plain
# search asks for the next ones until the page is full.
from model_manager.civitai import CivitaiRateLimitError       # noqa: E402

def by_cursor(pages):
    """A Civitai that answers each cursor with its own batch. `pages` maps a
    cursor (None for the first) to (models, next cursor) - a model as an id
    or whole - or to an error it raises. The page size asked is recorded,
    not obeyed: a batch is what Civitai kept of it."""
    def search_models(self, **kwargs):
        Stub.calls.append(('search_models', kwargs))
        answer = pages[kwargs.get('cursor')]
        if isinstance(answer, Exception):
            raise answer
        models, next_cursor = answer
        return {'items': [m if isinstance(m, dict) else remote(m, m + 100000) for m in models],
                'nextCursor': next_cursor}
    return search_models

def asked():
    """What Civitai was asked, in order: (cursor, page size)."""
    return [(c[1].get('cursor'), c[1]['limit']) for c in Stub.calls if c[0] == 'search_models']

def ids(body):
    return [m['id'] for m in body['models']]

def nsfw_search(**params):
    forget()
    return get('/model-manager/civitai/models', query='a name', limit=20, **params)

plain_search_models = Stub.search_models
# Civitai's answers at a page of 20, as one character search gave them
# (2026-11-12): 11, then 14 from "20", then 17 from "40", then the end.
SHORT = {None: (list(range(92000, 92011)), '20'),
         '20': (list(range(92020, 92034)), '40'),
         '40': (list(range(92040, 92057)), None)}
EVERY = SHORT[None][0] + SHORT['20'][0] + SHORT['40'][0]
# Each of the two the client raises, in its own words: Civitai's 429, and the
# extension's own queue, which never asked Civitai (#208).
LIMITED = CivitaiRateLimitError('Civitai is limiting requests. It asked to wait 60 s; tried 3 times.')
QUEUED = CivitaiRateLimitError('Civitai was not asked: this request waited 2 minutes for a turn. '
                               'Civitai is asked at most 0.5 times a second here.')

opts.model_manager_civitai_nsfw_fill_page = True
try:
    Stub.search_models = by_cursor(SHORT)
    status, body = nsfw_search(nsfw='true')
    check('with NSFW included and the setting on, a short page is filled from the next batch',
          ids(body), EVERY[:20])
    check('asking one page at a time, from where Civitai said it goes on',
          asked(), [(None, 20), ('20', 20)])
    check('and the status line is told nothing new', body['filterStats'], None)

    seen, sizes, cursor = ids(body), [len(body['models'])], body['nextCursor']
    while cursor and len(sizes) < 10:
        status, body = nsfw_search(nsfw='true', cursor=cursor)
        seen, sizes, cursor = seen + ids(body), sizes + [len(body['models'])], body['nextCursor']
    check("Next carries on at the seam: every model once, in Civitai's order, in full pages",
          (seen, sizes), (EVERY, [20, 20, 2]))

    status, body = nsfw_search(nsfw='true', cursor='20')
    check("Civitai's own cursor sent back - the setting turned on mid-listing - is filled from",
          ids(body), EVERY[11:31])

    TRICKLE = {None: ([92100], 'c1')}
    TRICKLE.update({'c%d' % n: ([92100 + n], 'c%d' % (n + 1)) for n in range(1, 12)})
    Stub.search_models = by_cursor(TRICKLE)
    status, body = nsfw_search(nsfw='true')
    check('a page stops at 5 requests, with what they gave',
          (ids(body), len(asked())), (list(range(92100, 92105)), 5))
    status, body = nsfw_search(nsfw='true', cursor=body['nextCursor'])
    check('and Next carries on from the sixth batch', ids(body), list(range(92105, 92110)))

    Stub.search_models = by_cursor({None: ([], '20'), '20': (list(range(92200, 92225)), '40')})
    status, body = nsfw_search(nsfw='true')
    check('an answer with no models but a next cursor is gone past, not taken for the end',
          ids(body), list(range(92200, 92220)))

    for label, pages_, error in (
            ('Civitai limiting the first request', {None: LIMITED}, LIMITED),
            ('Civitai limiting a later one', {None: (SHORT[None][0], '20'), '20': LIMITED}, LIMITED),
            ('the queue holding a later one back', {None: (SHORT[None][0], '20'), '20': QUEUED}, QUEUED)):
        Stub.search_models = by_cursor(pages_)
        status, body = nsfw_search(nsfw='true')
        check('%s is an error in its own words, as one request is' % label,
              (status, body.get('success'), body.get('error')), (500, False, str(error)))

    Stub.search_models = by_cursor({None: (list(range(92300, 92320)), 'more')})
    status, body = nsfw_search(nsfw='true')
    check('a page Civitai answers in full costs one request, as today',
          (ids(body), asked(), body['filterStats']), (list(range(92300, 92320)), [(None, 20)], None))

    Stub.search_models = by_cursor({None: ([sized(92500, 0.5), sized(92510, 6.5)], None)})
    status, body = nsfw_search(nsfw='true', max_size_gb='1')
    check('a filter ticked keeps its own way, NSFW included and the setting on',
          (ids(body), asked(), body['filterStats'] is not None), ([92500], [(None, 100)], True))

    Stub.search_models = by_cursor(SHORT)
    status, body = nsfw_search()
    check('with NSFW models not included, the setting does nothing: one request, as Civitai gave it',
          (ids(body), asked(), body['nextCursor']), (SHORT[None][0], [(None, 20)], '20'))

    Stub.search_models = plain_search_models
    civitai(models={'items': [sized(90050, 0.1), sized(90060, 6.5)], 'nextCursor': None})
    with client.stream('GET', '/model-manager/civitai/models/stream',
                       params={'limit': 5, 'max_size_gb': 1, 'require_prompt': 'false',
                               'nsfw': 'true'}) as response:
        lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
    check('a filtered search keeps its own way, the setting on or not',
          ([line['model']['id'] for line in lines if line['type'] == 'model'],
           [c[1]['limit'] for c in Stub.calls if c[0] == 'search_models']), ([90050], [100]))

    opts.model_manager_civitai_nsfw_fill_page = False
    Stub.search_models = by_cursor(SHORT)
    status, body = nsfw_search(nsfw='true')
    check('with the setting off, a short page stays as Civitai gave it',
          (ids(body), asked(), body['nextCursor']), (SHORT[None][0], [(None, 20)], '20'))
finally:
    opts.model_manager_civitai_nsfw_fill_page = False
    Stub.search_models = plain_search_models

# A filtered search goes past an empty answer too: Civitai said it has more.
try:
    Stub.search_models = by_cursor({None: ([], 'x'), 'x': ([sized(92400, 0.5), sized(92410, 0.5)], None)})
    status, body = get('/model-manager/civitai/models', max_size_gb='1', limit=5)
    check('a filtered search goes past an answer with no models but a next cursor',
          [m['id'] for m in body['models']], [92400, 92410])
finally:
    Stub.search_models = plain_search_models

# ---------------------------------------------------------------- one model
civitai(model=remote(OWNED_MODEL, OWNED_VERSION))
status, body = get('/model-manager/civitai/models/%d' % OWNED_MODEL)
check('a model answers', (status, body['success']), (200, True))
check('and knows it is already here', body['model']['owned_locally'], True)
check('naming the version', body['model']['owned_versions'], [OWNED_VERSION])
check('and marking it on the version too',
      body['model']['modelVersions'][0]['owned_locally'], True)
check('free versions are marked free',
      body['model']['modelVersions'][0]['paid_access'], None)

civitai(model=remote(90030, 90031))
status, body = get('/model-manager/civitai/models/90030')
check('a model nobody here owns says so', body['model']['owned_locally'], False)
check('with no owned versions', body['model']['owned_versions'], [])

civitai(model=remote(90040, 90041, paidAccess={'permanent': True}))
status, body = get('/model-manager/civitai/models/90040')
check('a paid version is flagged before the user clicks download',
      body['model']['modelVersions'][0]['paid_access'], {'permanent': True, 'ends_at': None})

# 474. Nothing asks whether the account bought a paid version, with an API key
# too: no public route says. On the code before, that question went through
# civitai/ownership.py - stood in for here, so the old code's run asks no
# Civitai - and added `owned` to every paid version.
try:
    import model_manager.civitai.ownership as asked_bought
    real_owned_versions = asked_bought.owned_versions
    asked_bought.owned_versions = lambda ids, **kw: {}
except ImportError:
    asked_bought = None
key_before = getattr(opts, 'model_manager_civitai_api_key', '')
opts.model_manager_civitai_api_key = 'test-key'
status, body = get('/model-manager/civitai/models/90040')
check('474. with an API key, a paid version is Paid alone: nothing says whether the account bought it',
      body['model']['modelVersions'][0]['paid_access'], {'permanent': True, 'ends_at': None})
opts.model_manager_civitai_api_key = key_before
if asked_bought:
    asked_bought.owned_versions = real_owned_versions

civitai(model={'id': 90050, 'name': 'No versions'})
status, body = get('/model-manager/civitai/models/90050')
check('a model with no versions is still served', status, 200)
check('owning none of it', body['model']['owned_locally'], False)

civitai(model=None)
status, body = get('/model-manager/civitai/models/90060')
check('a model Civitai does not have is a 404', status, 404)
check('saying so', body['error'], 'Model not found')

civitai(raises=RuntimeError('lookup failed'))
status, body = get('/model-manager/civitai/models/90070')
check('and a lookup that fails is a 500', status, 500)

# A search result's showcase images - a card picks its cover from them - come
# judged too.
civitai(models={'items': [remote(90201, 90202, images=[
    {'id': 5, 'url': 'u5', 'browsingLevel': 1, 'meta': USABLE},
    {'id': 6, 'url': 'u6', 'browsingLevel': 16, 'meta': USABLE}])], 'nextCursor': None})
status, body = get('/model-manager/civitai/models', query='judged')
check('a search result\'s showcase images carry the server\'s verdict',
      [i.get('mm_level') for i in body['models'][0]['modelVersions'][0]['images']], [1, 16])
check('and their card\'s sampler and schedule type (#302)',
      all('mm_sampler' in i and 'mm_scheduler' in i for i in body['models'][0]['modelVersions'][0]['images']), True)
civitai(model=remote(90203, 90204, images=[{'id': 8, 'url': 'u8', 'browsingLevel': 4}]))
status, body = get('/model-manager/civitai/models/90203')
check('so does a model looked up by id',
      body['model']['modelVersions'][0]['images'][0].get('mm_level'), 4)
check('and its card\'s reading', 'mm_sampler' in body['model']['modelVersions'][0]['images'][0], True)

# ----------------------------------------------------------------- the gallery
# A page is the next page-size images of Civitai's, after the cursor the last
# page ended at, before the switches - which only decide which are shown. Nothing
# is kept: it used to page a cache of every image ever fetched, never cleared.
shared_opts = sys.modules['modules.shared'].opts


def cache_table():
    """The old cache's table, if there is still one: gone since v28."""
    with db._cursor() as cursor:
        return cursor.execute("SELECT name FROM sqlite_master WHERE name = 'civitai_browser_cache'").fetchone()


class Gallery:
    """Civitai's gallery for a version: the cursor is an offset, and at offset
    `short` it gives one image whatever it is asked, with more to come - as
    Civitai does, 80 where 100 were asked for."""

    def __init__(self, images, short=None, fail_at=None):
        self.images, self.short, self.fail_at = images, short, fail_at
        self.asked = []

    def __call__(self, version_id, cursor=None, limit=None):
        Stub.calls.append(('get_model_images', version_id, cursor, limit))
        start = int(cursor or 0)
        self.asked.append((cursor, limit))
        if self.fail_at is not None and start == self.fail_at:
            raise RuntimeError('Civitai: overloaded (503)')
        batch = self.images[start:start + (1 if start == self.short else limit)]
        end = start + len(batch)
        return {'images': [dict(i) for i in batch],
                'next_cursor': str(end) if end < len(self.images) else None}


def image(n, level=1, meta=USABLE):
    return {'id': 95000 + n, 'url': 'p%d' % n, 'browsingLevel': level, 'meta': meta}


shared_opts.model_manager_cb_images_per_page = 2
gallery = Gallery([image(n) for n in range(5)], short=2)
Stub.get_model_images = staticmethod(gallery)
civitai(generation={})
status, body = get('/model-manager/civitai/versions/90080/images')
check('page 1 is Civitai\'s first page-size images, from the start',
      ([i['id'] for i in body['images']], gallery.asked), ([95000, 95001], [(None, 2)]))
check('with the cursor to the page after it', (body['next_cursor'], body['page']['more']), ('2', True))
check('each judged here, for the browser to read - it does not judge',
      [('mm_level' in i, 'mm_level_from_prompt' in i) for i in body['images']], [(True, True)] * 2)
check('and read for its card here, as it does not read (#302)', all('mm_sampler' in i and 'mm_scheduler' in i for i in body['images']), True)

gallery.asked = []
status, body = get('/model-manager/civitai/versions/90080/images', page=2, cursor='2')
check('the next page starts at that cursor, and a short batch is followed by another',
      ([i['id'] for i in body['images']], gallery.asked), ([95002, 95003], [('2', 2), ('3', 1)]))
check('numbered as asked', body['page']['number'], 2)

gallery.asked = []
status, body = get('/model-manager/civitai/versions/90080/images', page=3, cursor='4')
check('the last page says Civitai has no more',
      ([i['id'] for i in body['images']], body['next_cursor'], body['page']['more']),
      ([95004], None, False))

# Civitai gives at most 100 images a request, whatever it is asked: 150, 200
# and 201 all came back as 100. A larger page is asked for in parts.
shared_opts.model_manager_cb_images_per_page = 150
gallery = Gallery([image(n, meta=None) for n in range(300)])
Stub.get_model_images = staticmethod(gallery)
forget()
status, body = get('/model-manager/civitai/versions/90081/images')
check('a page larger than Civitai gives is asked for 100, then the rest',
      (gallery.asked, body['page']['count']), ([(None, 100), ('100', 50)], 150))
check('and its prompt-less images shown as they came: Civitai\'s website route not asked (#459)',
      [c[0] for c in Stub.calls].count('get_generation_data'), 0)
shared_opts.model_manager_cb_images_per_page = 100

# The switches: which of the page's images are shown, and its counts.
gallery = Gallery([image(n, level=8 if n % 4 == 0 else 1, meta=USABLE if n % 3 else None)
                   for n in range(150)])
Stub.get_model_images = staticmethod(gallery)
status, body = get('/model-manager/civitai/versions/90140/images')
check('with no switch sent, nothing is hidden',
      ([i['id'] for i in body['images']], body['page']['count'], body['page']['more']),
      ([95000 + n for n in range(100)], 100, True))
status, body = get('/model-manager/civitai/versions/90140/images', page=2, cursor='100',
                   nsfw_images='safe', hide_promptless_images='true')
kept = [95000 + n for n in range(100, 150) if n % 4 and n % 3]
check('page 2 is the rest, through the switches', [i['id'] for i in body['images']], kept)
check('its note counts what each switch hid, and each kind it holds, for the banner to add up',
      {k: body['page'][k] for k in ('number', 'count', 'shown', 'hidden_nsfw', 'hidden_promptless',
                                    'hidden_both', 'nsfw_count', 'promptless_count', 'more')},
      # 13 NSFW, 4 of them without a prompt too: those are hidden by both, so
      # the NSFW switch says 9 - what ticking it shows.
      {'number': 2, 'count': 50, 'shown': len(kept), 'hidden_nsfw': 9,
       'hidden_promptless': 50 - 13 - len(kept), 'hidden_both': 4, 'nsfw_count': 9,
       'promptless_count': 50 - 13 - len(kept), 'more': False})

# NSFW only (#363): the page's explicit images alone, the safe ones counted as
# hidden for being safe - those without a prompt by both - and each kind's
# number for its button, the page's counts added up by the page.
status, body = get('/model-manager/civitai/versions/90140/images', page=2, cursor='100',
                   nsfw_images='nsfw', hide_promptless_images='true')
explicit = [n for n in range(100, 150) if n % 4 == 0]
safe = [n for n in range(100, 150) if n % 4]
check('NSFW only: page 2\'s explicit images with a prompt, alone',
      [i['id'] for i in body['images']], [95000 + n for n in explicit if n % 3])
check('its note counts the safe ones hidden as safe, apart from those both switches hide',
      {k: body['page'][k] for k in ('shown', 'hidden_nsfw', 'hidden_safe', 'hidden_both', 'hidden_promptless',
                                    'nsfw_count', 'safe_count')},
      {'shown': len([n for n in explicit if n % 3]), 'hidden_nsfw': 0,
       'hidden_safe': len([n for n in safe if n % 3]), 'hidden_both': len([n for n in safe if n % 3 == 0]),
       'hidden_promptless': len([n for n in explicit if n % 3 == 0]),
       'nsfw_count': len([n for n in explicit if n % 3]), 'safe_count': len([n for n in safe if n % 3])})

# Failures: the first request is the whole page; a later one leaves a part.
shared_opts.model_manager_cb_images_per_page = 2
Stub.get_model_images = staticmethod(Gallery([image(n) for n in range(5)], fail_at=0))
status, body = get('/model-manager/civitai/versions/90110/images')
check('a page Civitai will not give is a 500, saying why',
      (status, body['error']), (500, 'Civitai: overloaded (503)'))
Stub.get_model_images = staticmethod(Gallery([image(n) for n in range(5)], short=2, fail_at=3))
status, body = get('/model-manager/civitai/versions/90110/images', page=2, cursor='2')
check('one that fails part-way is what came, with the error, and where to go on from',
      ([i['id'] for i in body['images']], body['page']['error'], body['next_cursor']),
      ([95002], 'Civitai: overloaded (503)', '3'))
shared_opts.model_manager_cb_images_per_page = 100

Stub.get_model_images = staticmethod(Gallery([]))
status, body = get('/model-manager/civitai/versions/90100/images')
check('a version with no images at all is not an error',
      (status, body['page']['count'], body['page']['more']), (200, 0, False))

check('and none of it is written down: there is no cache to write it to', cache_table(), None)

# v28 drops the old cache, and nothing else: on one library it held 16,807
# images and 754 cursors, about 81 MB, as old as each fetch, never cleared.
import sqlite3                                            # noqa: E402
from model_manager.db.migrations import run_migrations   # noqa: E402
path27 = os.path.join(WORK, 'v27.db')
if os.path.exists(path27):
    os.remove(path27)
conn = sqlite3.connect(path27)
cur = conn.cursor()
cur.execute("CREATE TABLE schema_info (key TEXT PRIMARY KEY, value TEXT)")
cur.execute("CREATE TABLE civitai_browser_cache (id INTEGER PRIMARY KEY, model_id INTEGER, version_id INTEGER, "
            "type TEXT, data_id TEXT, data TEXT, cached_at TEXT)")
cur.execute("CREATE INDEX idx_browser_cache_version_type ON civitai_browser_cache(version_id, type)")
cur.executemany("INSERT INTO civitai_browser_cache (version_id, type, data) VALUES (?, 'image', '{}')",
                [(1,), (2,)])
cur.execute("CREATE TABLE model_versions (id INTEGER, file_path TEXT PRIMARY KEY)")
cur.execute("INSERT INTO model_versions VALUES (7, 'kept.safetensors')")
run_migrations(cur, 27, 28, path27, WORK)
names = {r[0] for r in cur.execute("SELECT name FROM sqlite_master")}
check('v28 drops the old cache, its index with it',
      ('civitai_browser_cache' in names, 'idx_browser_cache_version_type' in names), (False, False))
check('and nothing else', cur.execute("SELECT id, file_path FROM model_versions").fetchall(), [(7, 'kept.safetensors')])
check('the schema then at 28', cur.execute("SELECT value FROM schema_info WHERE key = 'version'").fetchone(), ('28',))
conn.close()
check('nor is there an endpoint to load more from a stored cursor, or read what was stored',
      [client.post('/model-manager/civitai/versions/90080/images/load-more',
                   data={'model_id': 1}).status_code,
       client.get('/model-manager/civitai/versions/90080/images/cached').status_code],
      [404, 404])
Stub.get_model_images = _scripted_images

# ------------------------------------------------------------------ downloads
class FakeDownloads:
    def __init__(self):
        self.queued = []
        self.asked = []
        self.cancelled = []
        self.all_cancelled = 0
        self.progress = {}
        # Where the library has a Civitai file, as the service would say
        # (library_place, #276): none unless a check puts one here.
        self.places = {}
        self.placed = []

    def library_place(self, file_id):
        self.placed.append(file_id)
        return self.places.get(file_id, (None, None))

    # The service's own rule: the key and Civitai's word, faked below.
    paid_refusal = getattr(ds.DownloadService, "paid_refusal", None)

    def queue_download(self, version_id, model_data, version_data,
                       file_index=None, file_id=None, model_id=None, file_name=None, size_kb=None, try_paid=False):
        # The version's data, or None when queued by its ids alone (#223).
        self.queued.append((version_id, (version_data or {}).get('id'), file_index, file_id))
        self.asked.append({'model_id': model_id, 'file_name': file_name, 'size_kb': size_kb, 'try_paid': try_paid})
        # Found by its file, as the service finds it (#374).
        key = ds.download_key(version_id, version_data, file_index, file_id)
        record = ds.DownloadProgress(version_id=version_id, file_id=key, file_name='m.safetensors')
        self.progress[key] = record
        return record

    def get_progress(self, file_id):
        return self.progress.get(file_id)

    def get_all_progress(self):
        return [p.to_dict() for p in self.progress.values()]

    def cancel(self, file_id):
        self.cancelled.append(file_id)

    def cancel_all(self):
        self.all_cancelled += 1


downloads = FakeDownloads()
ds.get_download_service = lambda: downloads

# Named by its model and version, a download joins the queue at once, by its
# ids (#223): Civitai is asked at its turn, which makes every check. Asking
# first cost each press about 0.4 s, and Download selected pressed one after
# another.
civitai(model=remote(90140, 90141))
status, body = post('/model-manager/civitai/download', version_id=90141, model_id=90140, file_id=631,
                    file_name='page.safetensors', size_kb=2048)
check('named by model, version and file: queued at once, Civitai not asked',
      (status, body['success'], body['version_id'], [c for c in Stub.calls if c[0] != 'close']),
      (200, True, 90141, []))
check('by its ids alone: no data, its model kept for its turn',
      (downloads.queued[-1], downloads.asked[-1]['model_id']), ((90141, None, None, 631), 90140))
check('with the name and size the page sent, the row\'s until its turn',
      (downloads.asked[-1]['file_name'], downloads.asked[-1]['size_kb']), ('page.safetensors', 2048.0))
check('and the UI is handed something to poll, found by its file (#374)',
      [body['progress']['version_id'], body['progress']['file_id'], body.get('file_id')], [90141, 631, 631])

check('not a Try download unless it says so', downloads.asked[-1].get('try_paid'), False)
post('/model-manager/civitai/download', version_id=90141, model_id=90140, file_id=631, try_paid='true')
check('Try download (#436): told to the queue', downloads.asked[-1].get('try_paid'), True)

# With no file named - the Resources dialog's Download, no file found by its
# hash - the route names it before queuing (#374): the primary, from the
# version's files the library has stored, Civitai not asked.
with sqlite3.connect(db.db_path) as raw:
    raw.execute("INSERT OR REPLACE INTO models (id, name, type, nsfw_level, versions) VALUES (90140, 'Stored', "
                "'Checkpoint', 1, ?)", (json.dumps([{'id': 90141, 'files': [
                    {'id': 632, 'name': 'full.safetensors', 'sizeKB': 8.0},
                    {'id': 633, 'name': 'pruned.safetensors', 'sizeKB': 4.0, 'primary': True}]}]),))
civitai(model=remote(90140, 90141))
status, body = post('/model-manager/civitai/download', version_id=90141, model_id=90140)
check('no file named, the version\'s files stored: the primary, its name and size, Civitai not asked',
      (status, downloads.queued[-1], downloads.asked[-1]['file_name'], downloads.asked[-1]['size_kb'],
       body.get('file_id'), [c for c in Stub.calls if c[0] != 'close']),
      (200, (90141, None, None, 633), 'pruned.safetensors', 4.0, 633, []))
post('/model-manager/civitai/download', version_id=90141, model_id=90140, file_index=0)
check('and a file position picks among them', downloads.queued[-1][3], 632)
with sqlite3.connect(db.db_path) as raw:
    raw.execute("DELETE FROM models WHERE id = 90140")

civitai(model=remote(90140, 90141))
status, body = post('/model-manager/civitai/download', version_id=90141, model_id=90140)
check('no file named and none stored: Civitai is asked once, and the primary queued with its data',
      (status, [c[0] for c in Stub.calls if c[0] != 'close'], downloads.queued[-1], body.get('file_id')),
      (200, ['get_model'], (90141, 90141, None, None), 90141 * 7))
check('the row is found by that file', body['progress']['file_id'], 90141 * 7)

post('/model-manager/civitai/download', version_id=90141, model_id=90140, file_id=7)
check('the file the picker chose is passed along', downloads.queued[-1][3], 7)

# Asked first, the route refuses a paid version itself - not one tried anyway (#436).
civitai(model=remote(90140, 90142, paidAccess={'permanent': True}))
status, body = post('/model-manager/civitai/download', version_id=90142, model_id=90140)
check('asked first: a paid version is refused, nothing queued',
      (status, body.get('paid'), downloads.queued[-1][0]), (403, True, 90141))
status, body = post('/model-manager/civitai/download', version_id=90142, model_id=90140, try_paid='true')
check('asked first, with Try download: queued, told so',
      (status, downloads.queued[-1][0], downloads.asked[-1].get('try_paid')), (200, 90142, True))

# Without its model - an image's resource may not say - Civitai is asked
# first, as before: whose version it is, then the model.
civitai(model=remote(90140, 90141), version={'id': 99999, 'modelId': 90140})
status, body = post('/model-manager/civitai/download', version_id=99999)
check('a version the model does not have is a 404', status, 404)
check('saying which half was missing', body['error'], 'Version not found')

civitai(model=None, version={'id': 1, 'modelId': 90150})
status, body = post('/model-manager/civitai/download', version_id=1)
check('a model Civitai does not have is a 404 too', status, 404)
check('and says so', body['error'], 'Model not found on Civitai')

civitai(raises=RuntimeError('download setup failed'))
status, body = post('/model-manager/civitai/download', version_id=1)
check('anything else is a 500', status, 500)

status, body = get('/model-manager/civitai/download/progress', file_id=631)
check('progress for one download answers, by its file', body['progress']['version_id'], 90141)
status, body = get('/model-manager/civitai/download/progress', file_id=90141)
check('not by its version', body['progress'], None)
status, body = get('/model-manager/civitai/download/progress', file_id=404404)
check('one nobody started is None, not an error', body['progress'], None)
check('with an explanation', 'No download found' in body['message'], True)
status, body = get('/model-manager/civitai/download/progress')
check('and all of them at once', len(body['downloads']), len(downloads.progress))

status, body = post('/model-manager/civitai/download/cancel', file_id=631)
check('a cancel reaches the service, naming the file', downloads.cancelled, [631])
check('and is acknowledged', body['success'], True)
status, body = post('/model-manager/civitai/download/cancel')
check('and no id cancels everything', downloads.all_cancelled, 1)


# Dismissing: the service forgets a finished download, so the next poll does
# not hand it back. It kept every one until the WebUI restarted, and one
# dismissed in the page came straight back.
service = ds.DownloadService()
for vid, status in ((1, 'complete'), (2, 'error'), (3, 'downloading'), (4, 'cancelled')):
    service._active_downloads[100 + vid] = ds.DownloadProgress(version_id=vid, file_id=100 + vid, status=status)
check('one finished download is forgotten on its own, by its file', service.dismiss(101), [101])
check('one still running is kept, whatever is asked', service.dismiss(103), [])
check('and every finished one at once, leaving the running one',
      (sorted(service.dismiss()), [p['version_id'] for p in service.get_all_progress()]),
      ([102, 104], [3]))

ds.get_download_service = lambda: service
service._active_downloads[105] = ds.DownloadProgress(version_id=5, file_id=105, status='complete')
service._active_downloads[106] = ds.DownloadProgress(version_id=6, file_id=106, status='error')
status, body = post('/model-manager/civitai/download/dismiss', file_id=105)
check('the endpoint forgets the one asked, by its file', (status, body['dismissed']), (200, [105]))
status, body = post('/model-manager/civitai/download/dismiss')
check('and with no id, every finished one',
      (body['dismissed'], [p['version_id'] for p in service.get_all_progress()]), ([106], [3]))
ds.get_download_service = lambda: downloads

# Retry (#223): Civitai is asked at a download's turn, so a failure there is
# its row's. Retried, it waits again at the end of the queue.
service = ds.DownloadService()
service._store = (lambda: [], lambda rows: None)
service.max_concurrent = 0          # nothing starts: its turn is download_test's
service._active_downloads[107] = ds.DownloadProgress(version_id=7, file_id=107, status='error', error='Civitai is busy')
service._active_downloads[108] = ds.DownloadProgress(version_id=8, file_id=108, status='pending')
ds.get_download_service = lambda: service
status, body = post('/model-manager/civitai/download/control', action='retry', file_id=107)
check('the control route retries a failed download: waiting again, last in the list',
      (status, body.get('done'), [(d['version_id'], d['status'], d['error']) for d in body.get('downloads', [])]),
      (200, True, [(8, 'pending', None), (7, 'pending', None)]))
status, body = post('/model-manager/civitai/download/control', action='sideways', file_id=107)
check('an action it does not know is still a 400', status, 400)
ds.get_download_service = lambda: downloads


def broken_service():
    raise RuntimeError('no download service')


ds.get_download_service = broken_service
check('progress with no service is a 500',
      get('/model-manager/civitai/download/progress')[0], 500)
check('and so is a cancel',
      post('/model-manager/civitai/download/cancel', file_id=1)[0], 500)
check('and a dismiss', post('/model-manager/civitai/download/dismiss', file_id=1)[0], 500)
ds.get_download_service = lambda: downloads

# ------------------------------------------------- downloads from an image
# The Resources dialog downloads the version an image names. Its resources
# do not always carry the model id, and uploaders delete versions: the image's
# version is then gone for good, and the model's newest is downloaded instead.
def two_versions(model_id, newest, older):
    model = remote(model_id, newest)
    model['modelVersions'].append(dict(remote(model_id, older)['modelVersions'][0], name='v0'))
    model['modelVersions'][0]['name'] = 'v2'
    return model

civitai(model=two_versions(90170, 90172, 90171), version={'id': 90171, 'modelId': 90170})
status, body = post('/model-manager/civitai/download', version_id=90171)
check('with no model id, Civitai is asked whose version it is',
      [c for c in Stub.calls if c[0] in ('get_model_version', 'get_model')],
      [('get_model_version', 90171), ('get_model', 90170)])
check('and that very version is downloaded', (downloads.queued[-1][:2], body['version_id'],
      body['substituted']), ((90171, 90171), 90171, False))

civitai(version=None)
status, body = post('/model-manager/civitai/download', version_id=90179)
check('a version Civitai does not know, with no model id, is a 404',
      (status, body['error']), (404, 'Version not found on Civitai'))

civitai(model=two_versions(90170, 90172, 90171))
status, body = post('/model-manager/civitai/download', version_id=90175, model_id=90170,
                    newer_if_gone='true')
check('a version gone from its model: the model\'s newest is downloaded instead',
      (downloads.queued[-1][:2], body['version_id'], body['version_name'], body['substituted']),
      ((90172, 90172), 90172, 'v2', True))
check('and progress is for that one', body['progress']['version_id'], 90172)
status, body = post('/model-manager/civitai/download', version_id=90175, model_id=90170, file_id=90175 * 7)
check('not asked for, its file named: queued at once, by its ids - its turn finds it gone, an Error row',
      (status, downloads.queued[-1][:2]), (200, (90175, None)))

# The image's own version is never asked about: the page offers its Download
# only when the library lookup found no file of it here, and the download
# service adds a file already in place without fetching it. Asked about any
# file anywhere, one only the other WebUI held was never downloaded, and its
# chip asked again for ever (#111).
before = len(downloads.queued)
civitai(model=remote(OWNED_MODEL, OWNED_VERSION))
status, body = post('/model-manager/civitai/download', version_id=OWNED_VERSION,
                    model_id=OWNED_MODEL, newer_if_gone='true')
check('the image\'s own version is queued, whatever the library holds',
      (body['success'], body.get('already_installed'), len(downloads.queued)), (True, None, before + 1))

# A substitute is: nothing else asks whether the newest version is here.
before = len(downloads.queued)
status, body = post('/model-manager/civitai/download', version_id=90199,
                    model_id=OWNED_MODEL, newer_if_gone='true')
check('a substitute this WebUI holds is not downloaded again',
      (body['success'], body.get('already_installed'), body['substituted'], len(downloads.queued)),
      (True, True, True, before))

# Held only in another type's folder, as an embedding is in a LoRA folder,
# where Forge does not load it (#503): downloaded, not "already installed".
def typed(file_type):
    with db._cursor() as cursor:
        cursor.execute('UPDATE files SET file_type = ? WHERE version_id = ?', (file_type, OWNED_VERSION))


typed('TextualInversion')
before = len(downloads.queued)
status, body = post('/model-manager/civitai/download', version_id=90199,
                    model_id=OWNED_MODEL, newer_if_gone='true')
typed('Checkpoint')
check('#503: a substitute held only in another type\'s folder, where Forge does not load it, is downloaded',
      (body['success'], body.get('already_installed'), len(downloads.queued)), (True, None, before + 1))

# Held only in a folder this WebUI does not load - the other WebUI's, sharing
# the database - it is downloaded here (#188's held).
sys.modules['modules'].paths.models_path = os.path.join(WORK, 'another_webui')
status, body = post('/model-manager/civitai/download', version_id=90199,
                    model_id=OWNED_MODEL, newer_if_gone='true')
sys.modules['modules'].paths.models_path = facts['models_dir']
check('a substitute only the other WebUI holds is downloaded here',
      (body['success'], body.get('already_installed'), downloads.queued[-1][:2]),
      (True, None, (OWNED_VERSION, OWNED_VERSION)))

# The library first (#276): the very file held here is not queued, and the
# page is told at once - from the database alone, so a press naming its file
# still asks Civitai nothing (#223). Only the path a download would file to
# was looked at, so a copy elsewhere in the library was fetched again.
two_files = remote(90180, 90181, files=[
    {'id': 801, 'name': 'full.safetensors', 'downloadUrl': 'https://example.invalid/f'},
    {'id': 802, 'name': 'pruned.safetensors', 'primary': True, 'downloadUrl': 'https://example.invalid/p'}])
civitai(model=two_files)
HELD = os.path.join(facts['models_dir'], 'Stable-diffusion', 'mine', 'pruned.safetensors')
downloads.places = {802: ('held', HELD)}
before, downloads.placed = len(downloads.queued), []
status, body = post('/model-manager/civitai/download', version_id=90181, model_id=90180, file_id=802)
check('a file the library holds here is not queued: already in the library, and where',
      (status, body['success'], body.get('already_installed'), body.get('file_path'), body['version_id'],
       len(downloads.queued) - before), (200, True, True, HELD, 90181, 0))
check('said from the library alone: Civitai not asked', [c for c in Stub.calls if c[0] != 'close'], [])

downloads.placed = []
status, body = post('/model-manager/civitai/download', version_id=90181, model_id=90180, file_id=801)
check('another file of the version is not that one: queued',
      (body.get('already_installed'), downloads.queued[-1][:2], downloads.placed), (None, (90181, None), [801]))

downloads.placed = []
status, body = post('/model-manager/civitai/download', version_id=90181, model_id=90180)
check('no file named and none stored: Civitai asked first, then the library about the primary - held (#374)',
      (body.get('already_installed'), body.get('file_id'), downloads.placed), (True, 802, [802]))

downloads.placed = []
status, body = post('/model-manager/civitai/download', version_id=90181, model_id=90180, newer_if_gone='true')
check('asking Civitai first, the library is asked about the file the download would take: the primary',
      (body.get('already_installed'), downloads.placed), (True, [802]))

downloads.places = {802: ('gone', HELD)}
status, body = post('/model-manager/civitai/download', version_id=90181, model_id=90180, file_id=802)
check('one the library lists but is gone from disk is queued: fetched back at its turn',
      (body.get('already_installed'), downloads.queued[-1][:2]), (None, (90181, None)))
downloads.places = {}

# Paid with no API key, or no file: queued at once when named by model and
# version, and said at its turn, as an Error row with Retry (#223). Asking
# Civitai first - for an image's version that may be gone, or with no model
# id - they are said before queuing. With a key a paid version is queued:
# whether the account bought it, Civitai says at its turn (#474).
key_before = getattr(opts, 'model_manager_civitai_api_key', '')
civitai(model=remote(90190, 90191, paidAccess={'permanent': True}))
opts.model_manager_civitai_api_key = ''
before = len(downloads.queued)
status, body = post('/model-manager/civitai/download', version_id=90191, model_id=90190, newer_if_gone='true')
check('a paid version with no API key set: said no, and why; nothing queued',
      (status, body['success'], body.get('paid'), 'With an API key set' in (body.get('error') or ''),
       len(downloads.queued) - before), (403, False, True, True, 0))

opts.model_manager_civitai_api_key = 'test-key'
# The code before #474 refused it here when the account's answer was "not
# bought": that answer is set as that code read it, and is harmless once
# nothing asks.
real_owned = getattr(ds, 'owned_versions', None)
if real_owned:
    ds.owned_versions = lambda ids: {90191: False}
status, body = post('/model-manager/civitai/download', version_id=90191, model_id=90190, newer_if_gone='true')
check('474. with an API key, a paid version asked about first is queued, not refused: Civitai says at its turn',
      (status, body['success'], body.get('paid'), downloads.queued[-1][:2], len(downloads.queued) - before),
      (200, True, None, (90191, 90191), 1))
status, body = post('/model-manager/civitai/download', version_id=90191, model_id=90190, file_id=90191 * 7)
check('named by model, version and file, the same one is queued',
      (status, body['success'], body.get('paid'), len(downloads.queued) - before), (200, True, None, 2))
if real_owned:
    ds.owned_versions = real_owned
opts.model_manager_civitai_api_key = key_before

civitai(model=remote(90195, 90196, files=[]))
before = len(downloads.queued)
status, body = post('/model-manager/civitai/download', version_id=90196, model_id=90195, newer_if_gone='true')
check('a version with no file: said no; nothing queued',
      (status, body['success'], body.get('no_file'), len(downloads.queued) - before), (409, False, True, 0))
status, body = post('/model-manager/civitai/download', version_id=90196, model_id=90195, file_id=1)
check('named by model, version and a file, it is queued: its turn says there is no file',
      (status, body.get('no_file'), len(downloads.queued) - before), (200, None, 1))

# ---------------------------------------------------------------------- tags
civitai(tags={'items': [{'name': 'anime'}, {'name': 'realistic'}, {'no': 'name'}]})
status, body = get('/model-manager/civitai/tags', query='ani')
check('tags answer with just their names', body['tags'], ['anime', 'realistic'])

forget()
status, body = get('/model-manager/civitai/tags', query='an')
check('a query too short to be useful asks nothing', body['tags'], [])
check('and really asks nothing', [c for c in Stub.calls if c[0] == 'search_tags'], [])

civitai(raises=RuntimeError('tags failed'))
status, body = get('/model-manager/civitai/tags', query='anime')
check('a tag search that fails is a 500 with an empty list',
      (status, body['tags']), (500, []))

# --------------------------------------------------------------------- enums
endpoints._enums_cache = None
endpoints._enums_cached_at = 0.0
civitai(enums={'ModelType': ['Checkpoint', 'LORA'],
               'ActiveBaseModel': ['SDXL 1.0'],
               'BaseModel': ['SDXL 1.0', 'SD 1.4']})
status, body = get('/model-manager/civitai/enums')
check('the enums answer', body['model_types'], ['Checkpoint', 'LORA'])
check('preferring the base models Civitai has not retired',
      body['base_models'], ['SDXL 1.0'])

forget()
status, body = get('/model-manager/civitai/enums')
check('and are cached, so the second ask costs nothing',
      [c for c in Stub.calls if c[0] == 'get_enums'], [])

endpoints._enums_cache = None
civitai(enums={'ModelType': [], 'BaseModel': ['SD 1.5']})
status, body = get('/model-manager/civitai/enums')
check('with no active list, the full one is used', body['base_models'], ['SD 1.5'])

endpoints._enums_cache = None
civitai(enums=None)
status, body = get('/model-manager/civitai/enums')
check('and an answer with nothing in it is empty, not broken',
      (body['model_types'], body['base_models']), ([], []))

endpoints._enums_cache = None
civitai(raises=RuntimeError('enums failed'))
status, body = get('/model-manager/civitai/enums')
check('enums that fail leave the dropdowns to their static options',
      (status, body['model_types'], body['base_models']), (500, [], []))
endpoints._enums_cache = None

# ------------------------------------------------------ the annotations alone
check('annotating nothing does nothing', annotate_local_ownership(db, []), None)

no_ids = [{'name': 'anonymous'}]
annotate_local_ownership(db, no_ids)
check('a model with no id owns nothing', no_ids[0]['owned_locally'], False)
check('and no versions', no_ids[0]['owned_versions'], [])

versionless = [{'id': OWNED_MODEL}]
annotate_local_ownership(db, versionless)
check('a model known locally is owned even with no versions listed',
      versionless[0]['owned_locally'], True)

deadline = [{'id': 1, 'modelVersions': [
    {'id': 2, 'earlyAccessDeadline': EARLY},
    {'id': 3, 'paidAccess': {'permanent': False, 'endsAt': EARLY}},
    {'id': 4}]}]
annotate_paid_access(deadline)
paid = [v['paid_access'] for v in deadline[0]['modelVersions']]
check('a bare deadline is early access', paid[0], {'permanent': False, 'ends_at': EARLY})
check('so is one inside paidAccess', paid[1], {'permanent': False, 'ends_at': EARLY})
check('and a version with neither is free', paid[2], None)
check('a model with no versions is left alone',
      annotate_paid_access([{'id': 1}]), None)

# An Early Access end, read as a version's publishedAt is (version_order.moment,
# #474): what cannot be read leaves the version paid, and nothing raises.
from model_manager.civitai.licensing import paid_access_info   # noqa: E402
import model_manager.version_order as version_order          # noqa: E402
_day = lambda days: datetime.now(timezone.utc) + timedelta(days=days)   # noqa: E731
STAYS_PAID = {
    'an end tomorrow': {'paidAccess': {'permanent': False, 'endsAt': _day(1).strftime('%Y-%m-%dT%H:%M:%S.000Z')}},
    'paid for good': {'paidAccess': {'permanent': True, 'endsAt': None}},
    'an end that cannot be read': {'paidAccess': {'permanent': False, 'endsAt': 'soon'}},
    'a date alone, a year ahead': {'earlyAccessDeadline': _day(365).strftime('%Y-%m-%d')},
    'an end that is not text': {'paidAccess': {'permanent': False, 'endsAt': 12345}},
}
def stays_paid(version):
    """Whether it reads as paid - or what it raised, so a raise fails this check alone."""
    try:
        return paid_access_info(version) is not None
    except Exception as e:                                  # noqa: BLE001
        return 'raised %s' % type(e).__name__
check('paid still, each, and nothing raises', {name: stays_paid(v) for name, v in STAYS_PAID.items()},
      {name: True for name in STAYS_PAID})
check('474. a date alone, yesterday, has ended: free', paid_access_info({'earlyAccessDeadline': _day(-1).strftime('%Y-%m-%d')}),
      None)
moment = getattr(version_order, 'moment', None)
check('474. moment reads Z, +0000 and a three-digit fraction as one moment, a date alone as midnight UTC',
      moment and [moment('2026-12-20T19:07:46.003Z') == moment('2026-12-20T19:07:46.003+0000')
                  == moment('2026-12-20T19:07:46.003000+00:00'), str(moment('2026-12-20'))],
      [True, '2026-12-20 00:00:00+00:00'])

# ------------------------------- a ComfyUI graph fills what Civitai left out (#232)
# Filled from what Civitai's public answer gave, and judged filled: Civitai's live
# images are never stored, so nothing about them waits for the Fill notice -
# an image whose prompt is only in its graph is shown with it, and kept by
# "hide images with no prompt".
def run_graph(prompt):
    node = lambda kind, **inputs: {'class_type': kind, 'inputs': inputs}  # noqa: E731
    return {'5': node('EmptyLatentImage', width=512, height=768, batch_size=1),
            '4': node('CheckpointLoaderSimple', ckpt_name='SD\\graph_ck.safetensors'),
            '6': node('CLIPTextEncode', text=prompt, clip=['4', 1]),
            '7': node('CLIPTextEncode', text='blurry', clip=['4', 1]),
            '3': node('KSampler', seed=7, steps=25, cfg=6.5, sampler_name='euler', scheduler='karras', denoise=1.0,
                      model=['4', 0], positive=['6', 0], negative=['7', 0], latent_image=['5', 0]),
            '8': node('VAEDecode', samples=['3', 0], vae=['4', 2]),
            '9': node('SaveImage', images=['8', 0])}


GRAPHED = {'prompt': run_graph('a fox at dusk')}
# As on a library from before, the switch off: live images are judged filled
# all the same.
from model_manager import comfy_graph   # noqa: E402
comfy_graph.set_switch_reader(None)
comfy_gallery = Gallery([{'id': 96000, 'url': 'c0', 'browsingLevel': 1, 'meta': {'comfy': GRAPHED, 'steps': 20}},
                         {'id': 96001, 'url': 'c1', 'browsingLevel': 1, 'meta': {'comfy': GRAPHED}}])
Stub.get_model_images = staticmethod(comfy_gallery)
civitai(generation={96001: {'meta': {'prompt': 'civitai own prompt'}}})
status, body = get('/model-manager/civitai/versions/90200/images')
by_id = {i['id']: i for i in body.get('images') or []}
check('232. a Browser image whose prompt is only in its graph: shown with it, Civitai\'s steps kept, said where from',
      [{k: (by_id.get(96000) or {}).get('meta', {}).get(k) for k in ('prompt', 'steps', 'sampler', 'Read from')},
       bool((by_id.get(96000) or {}).get('mm_sampler'))],
      [{'prompt': 'a fox at dusk', 'steps': 20, 'sampler': 'euler', 'Read from': 'Civitai, workflow'}, True])
check('232. and one Civitai\'s website would give a prompt for: its graph\'s, the website not asked (#459)',
      ((by_id.get(96001) or {}).get('meta', {}).get('prompt'),
       96001 in [i for c in Stub.calls if c[0] == 'get_generation_data' for i in c[1]]),
      ('a fox at dusk', False))
status, body = get('/model-manager/civitai/versions/90200/images', hide_promptless_images='true')
check('232. with "hide images with no prompt": kept, judged by its graph\'s prompt',
      (sorted(i['id'] for i in body.get('images') or []), body['page'].get('hidden_promptless')), ([96000, 96001], 0))

# ------------------------------- your marks on the Browser's live images (#361, #440)
# Matched by image id against the marks of images whose record is stored, as
# the Hidden pick lists them: a rated one judged by your rating, a hidden one
# left out - of a page of a version's gallery, counted apart, and of a search's
# showcase, which names its images by their address alone (as Civitai's model
# answer does), so no card takes it for its picture. A mark of an image whose
# record is not stored waits, and applies once a sync or a download stores it.
SHOW = 'https://image.civitai.com/key/k%d/original=true/%d.jpeg'


def live(n, level=1, showcase=False):
    found = {'url': SHOW % (n, 97000 + n), 'browsingLevel': level, 'meta': USABLE}
    return found if showcase else dict(found, id=97000 + n)


db.store_images(OWNED_VERSION, 9, [live(1), live(2), live(3)])
db.hide_image(97001, True)
db.rate_image(97002, 4)
db.hide_image(97004, True)                  # its record not stored
shared_opts.model_manager_cb_images_per_page = 10
Stub.get_model_images = staticmethod(Gallery([live(n) for n in (1, 2, 3, 4)]))
civitai(generation={})


def page_of(**params):
    status, body = get('/model-manager/civitai/versions/90300/images', **params)
    shown = [(i['id'], i.get('mm_level'), i.get('user_level'), i.get('mm_hidden')) for i in body.get('images') or []]
    return shown, {k: body['page'].get(k) for k in ('count', 'shown', 'hidden_nsfw', 'hidden_mine')}


check('440. a gallery page: the hidden image left out and counted apart, the rated one judged by your rating, '
      'one hidden but not stored shown unmarked',
      page_of(), ([(97002, 4, 4, None), (97003, 1, None, None), (97004, 1, None, None)],
                  {'count': 4, 'shown': 3, 'hidden_nsfw': 0, 'hidden_mine': 1}))
check('440. and with NSFW hidden: the image you rated R hidden as NSFW, the hidden one in no switch\'s number',
      page_of(nsfw_images='safe'), ([(97003, 1, None, None), (97004, 1, None, None)],
                                    {'count': 4, 'shown': 2, 'hidden_nsfw': 1, 'hidden_mine': 1}))


def showcase(url, **params):
    status, body = get(url, **params)
    found = body.get('models') or [body.get('model') or {}]
    return [(i['url'].rsplit('/', 1)[-1], i.get('mm_level'), i.get('user_level'))
            for i in found[0]['modelVersions'][0]['images']]


civitai(models={'items': [remote(90301, 90302, images=[live(n, showcase=True) for n in (1, 2, 3, 4)])],
                'nextCursor': None},
        model=remote(90301, 90302, images=[live(n, showcase=True) for n in (1, 2, 3, 4)]))
check('440. a search\'s showcase, named by address alone: the hidden image out, so no card\'s picture, '
      'the rated one by your rating',
      showcase('/model-manager/civitai/models', query='marks'),
      [('97002.jpeg', 4, 4), ('97003.jpeg', 1, None), ('97004.jpeg', 1, None)])
check('440. and a model looked up by id alike',
      showcase('/model-manager/civitai/models/90301'),
      [('97002.jpeg', 4, 4), ('97003.jpeg', 1, None), ('97004.jpeg', 1, None)])
db.store_images(OWNED_VERSION, 10, [live(4)])
check('440. once its record is stored again, the image hidden before is hidden again: in the showcase',
      showcase('/model-manager/civitai/models', query='marks'), [('97002.jpeg', 4, 4), ('97003.jpeg', 1, None)])
check('440. and in a gallery page', page_of()[1]['hidden_mine'], 2)

# Hide an image, delete its model: its records go with the model's last file
# (prune_orphans, forget_unshown), so the Browser shows it unmarked, the mark
# kept; downloaded again - its gallery stored - it is hidden again.
GONE_VERSION, GONE_PATH = facts['version_ids'][-1], facts['linked_paths'][-1]
db.store_images(GONE_VERSION, 2, [live(6)])
db.hide_image(97006, True)
Stub.get_model_images = staticmethod(Gallery([live(3), live(6)]))
check('440. a stored image you hid: out of the Browser\'s gallery page', page_of()[0], [(97003, 1, None, None)])
db.delete_version(GONE_PATH)
db.prune_orphans()
check('440. its model deleted, its record gone: shown unmarked, the mark kept',
      (page_of()[0], db.image_ratings([97006])), ([(97003, 1, None, None), (97006, 1, None, None)], {97006: (None, True)}))
db.store_images(OWNED_VERSION, 11, [live(6)])
check('440. its gallery stored again: hidden again', page_of()[0], [(97003, 1, None, None)])

# An image's `id` is its id, whatever number its address ends with: the address
# is read only where Civitai gives no id (nsfw.image_id).
db.store_images(OWNED_VERSION, 12, [live(7)])
db.hide_image(97007, True)
Stub.get_model_images = staticmethod(Gallery([dict(live(7), url=SHOW % (7, 97002))]))
check('440. an image hidden by its id, its address ending in the number of one you rated R: hidden, by its id',
      page_of(), ([], {'count': 1, 'shown': 0, 'hidden_nsfw': 0, 'hidden_mine': 1}))

# -------------------------------------------------- a lookup by a list (#456)
# The search box's model: and version: lists: which model holds each version
# from one request a hundred versions, then the models, whole, through the
# client's own batch and fallback - run as it is over this stand-in's answers.
from model_manager.civitai.client import CivitaiClient   # noqa: E402
from model_manager.civitai import CivitaiNotFoundError   # noqa: E402


class ByIds:
    """Civitai for the lookup by ids: who holds which version, the models, and what each request leaves out."""

    holders = {}          # version id -> model id, as modelVersionIds answers
    catalog = {}          # model id -> payload, as ids and /models/{id} answer
    batch_drops = set()   # ids a batch leaves out (versions and models alike)
    failing = set()       # ids whose request alone raises
    calls = []

    @classmethod
    def from_settings(cls):
        return cls()

    def close(self):
        pass

    def models_of_versions(self, version_ids):
        ByIds.calls.append(('models_of_versions', list(version_ids)))
        return {v: ByIds.holders[v] for v in version_ids if v in ByIds.holders and v not in ByIds.batch_drops}

    def get_model_version(self, version_id):
        ByIds.calls.append(('get_model_version', version_id))
        if version_id in ByIds.failing:
            raise RuntimeError('Civitai did not answer')
        return {'id': version_id, 'modelId': ByIds.holders[version_id]} if version_id in ByIds.holders else None

    def get_models_by_ids(self, model_ids, nsfw=True):
        ByIds.calls.append(('get_models_by_ids', list(model_ids), nsfw))
        return {m: ByIds.catalog[m] for m in model_ids if m in ByIds.catalog and m not in ByIds.batch_drops}

    def get_model(self, model_id):
        ByIds.calls.append(('get_model', model_id))
        if model_id in ByIds.failing:
            raise RuntimeError('Civitai did not answer')
        return ByIds.catalog.get(model_id)

    get_models_or_gone = CivitaiClient.get_models_or_gone


def by_ids(holders, catalog, drops=(), failing=()):
    ByIds.holders, ByIds.catalog = dict(holders), dict(catalog)
    ByIds.batch_drops, ByIds.failing, ByIds.calls = set(drops), set(failing), []


# The route's own failure answered as the WebUI would, not raised in the suite.
answering = TestClient(app, raise_server_exceptions=False)


def lookup(**form):
    """The route's status and answer; a failure's answer filled out, so a check fails rather than the suite."""
    r = answering.post('/model-manager/civitai/models/by-id', data=form)
    empty = {'models': [], 'versions': []}
    try:
        answer = r.json()
    except ValueError:                  # a plain-text 500
        answer = {}
    return r.status_code, {'models': [], 'opens': {}, 'missing': empty, 'unasked': empty, **answer}


def asked(name):
    return [c[1:] for c in ByIds.calls if c[0] == name]


def two_versions(model_id, first, second):
    model = remote(model_id, first)
    model['modelVersions'].append(dict(model['modelVersions'][0], id=second, name='v2'))
    return model


endpoints.CivitaiClient = ByIds
CATALOG = {501: remote(501, 5011), 502: remote(502, 5021), 503: two_versions(503, 5031, 5032),
           OWNED_MODEL: remote(OWNED_MODEL, OWNED_VERSION)}
HOLDERS = {5011: 501, 5021: 502, 5031: 503, 5032: 503, OWNED_VERSION: OWNED_MODEL}

by_ids(HOLDERS, CATALOG)
status, body = lookup(models='502, 501')
check('456. a model: list: the models, in the order typed', (status, [m['id'] for m in body['models']]), (200, [502, 501]))
check('456. asked as one batch, with nsfw; no version asked', (asked('get_models_by_ids'), asked('models_of_versions')),
      ([([502, 501], True)], []))
check('456. nothing missing, nothing unasked, nothing to open on',
      (body['missing'], body['unasked'], body['opens']),
      ({'models': [], 'versions': []}, {'models': [], 'versions': []}, {}))

by_ids(HOLDERS, CATALOG)
body = lookup(versions='5021,5011')[1]
check("456. a version: list: each version's model, in the order typed", [m['id'] for m in body['models']], [502, 501])
check('456. which model holds each version asked once, then the models found in one batch',
      (asked('models_of_versions'), asked('get_models_by_ids')), ([([5021, 5011],)], [([502, 501], True)]))
check('456. each model opens on its version', body['opens'], {'502': 5021, '501': 5011})
check('456. marked up as a search is: the held model owned',
      [m.get('owned_locally') for m in lookup(versions=str(OWNED_VERSION))[1]['models']], [True])

by_ids(HOLDERS, CATALOG)
body = lookup(versions='5032,5031')[1]
check('456. two versions of one model: one model, opened on the first named, every version listed',
      ([m['id'] for m in body['models']], body['opens'], [len(m['modelVersions']) for m in body['models']]),
      ([503], {'503': 5032}, [2]))

by_ids(HOLDERS, CATALOG)
body = lookup(models='503,501', versions='5021,5031')[1]
check("456. model: and version: together: the named models first, then the versions' models, each once",
      ([m['id'] for m in body['models']], body['opens']), ([503, 501, 502], {'502': 5021, '503': 5031}))

by_ids(HOLDERS, CATALOG, drops={5021})
body = lookup(versions='5011,5021')[1]
check('456. a version the batch leaves out: asked alone, its model fetched',
      (asked('get_model_version'), [m['id'] for m in body['models']], body['opens']),
      ([(5021,)], [501, 502], {'501': 5011, '502': 5021}))

by_ids(HOLDERS, CATALOG, drops={502})
body = lookup(models='501,502')[1]
check('456. a model the batch leaves out: fetched alone, and no second batch without nsfw',
      ([m['id'] for m in body['models']], asked('get_models_by_ids'), asked('get_model')),
      ([501, 502], [([501, 502], True)], [(502,)]))

by_ids(HOLDERS, CATALOG)
body = lookup(models='501,404', versions='5011,40404')[1]
check('456. a 404 for a model and for a version: in missing, the rest answered',
      ([m['id'] for m in body['models']], body['missing'], body['unasked']),
      ([501], {'models': [404], 'versions': [40404]}, {'models': [], 'versions': []}))

by_ids(HOLDERS, CATALOG, drops={502, 5031}, failing={502, 5031})
body = lookup(models='501,502', versions='5031')[1]
check('456. an error for an id asked alone: in unasked, not in missing; the rest answered',
      ([m['id'] for m in body['models']], body['unasked'], body['missing']),
      ([501], {'models': [502], 'versions': [5031]}, {'models': [], 'versions': []}))

# A version whose model Civitai has no record of, or could not be asked
# about: said as the version typed, never as a model id nobody typed.
by_ids({**HOLDERS, 777: 9999}, CATALOG)
body = lookup(versions='777,5011')[1]
check("456. a version whose model is a 404: the version in missing, not its model; nothing opens on it",
      ([m['id'] for m in body['models']], body['missing'], body['opens']),
      ([501], {'models': [], 'versions': [777]}, {'501': 5011}))
by_ids({**HOLDERS, 777: 9999}, {**CATALOG, 9999: remote(9999, 777)}, drops={9999}, failing={9999})
body = lookup(versions='777')[1]
check("456. a version whose model could not be asked: the version in unasked",
      (body['models'], body['unasked'], body['missing']),
      ([], {'models': [], 'versions': [777]}, {'models': [], 'versions': []}))

by_ids(HOLDERS, CATALOG, drops={5021})
lookup(versions='5021, 5021')
check('456. an id typed twice is asked once', asked('get_model_version'), [(5021,)])

by_ids(HOLDERS, CATALOG)
status, body = lookup(models='\u00b2,501,' + '9' * 5000)
check('456. a digit not 0 to 9, or an id of 5,000 digits: passed over, the rest answered',
      (status, [m['id'] for m in body['models']]), (200, [501]))

MANY = {600000 + i: remote(600000 + i, 700000 + i) for i in range(1000)}
by_ids({700000 + i: 600000 + i for i in range(1000)}, MANY)
status, body = lookup(versions=','.join(str(700000 + i) for i in range(1000)))
check('456. 1,000 version ids, in the body: every model answered, none refused',
      (status, body['success'], len(body['models']), body['unasked'], body['missing']),
      (200, True, 1000, {'models': [], 'versions': []}, {'models': [], 'versions': []}))

by_ids(HOLDERS, CATALOG)
status, body = lookup()
check('456. no id at all: refused with a sentence, nothing asked', (body['success'], bool(body['error']), ByIds.calls),
      (False, True, []))

# Asked for a stream, it says each step before the answer, the answer last.
by_ids(HOLDERS, CATALOG)
r = client.post('/model-manager/civitai/models/by-id', data={'versions': '5011'},
                headers={'Accept': 'application/x-ndjson'})
events = [json.loads(line) for line in r.text.splitlines() if line.strip()]
check('456. streamed: each step said, then the answer, last',
      ([e['type'] for e in events], [e.get('text') for e in events if e['type'] == 'status'],
       events[-1].get('result', {}).get('opens')),
      (['status', 'result'], ['Fetching 1 model from Civitai'], {'501': 5011}))
by_ids(HOLDERS, CATALOG)
r = client.post('/model-manager/civitai/models/by-id', data={'versions': '40404'},
                headers={'Accept': 'application/x-ndjson'})
events = [json.loads(line) for line in r.text.splitlines() if line.strip()]
check('456. streamed: a version asked alone is said; no model to fetch, nothing said of fetching',
      ([e.get('text') for e in events if e['type'] == 'status'], events[-1].get('result', {}).get('missing')),
      (['Asking Civitai about 1 version one at a time'], {'models': [], 'versions': [40404]}))

by_ids(HOLDERS, CATALOG)
endpoints.CivitaiClient = Stub
civitai(model=remote(12345, 123450))
status, body = get('/model-manager/civitai/models/12345')
check('456. /models/12345 still reaches the single lookup', (status, body['model']['id'], Stub.calls[0]),
      (200, 12345, ('get_model', 12345)))

# ---------------------------------------- versions newest published first (#463)
# A card's version is the newest published, not Civitai's first: a creator
# can list the oldest first. Every route stamps the order; modelVersions keeps
# Civitai's, which Only's paid version is read from.
def dated_model(model_id, *versions):
    """A model whose versions, in Civitai's order, are (id, publishedAt, extra)."""
    model = remote(model_id, versions[0][0])
    model['modelVersions'] = [dict(remote(model_id, vid, **extra)['modelVersions'][0], publishedAt=at)
                              for vid, at, extra in versions]
    return model


def out_of_order(model_id, **newest_extra):
    """Listed oldest first, the newest in the middle."""
    return dated_model(model_id, (model_id + 1, '2025-01-01T10:00:00.000Z', {}),
                       (model_id + 2, '2026-03-01T10:00:00.000Z', newest_extra),
                       (model_id + 3, '2025-09-01T10:00:00.000Z', {}))


def order_of(model):
    return model.get('mm_version_order'), [v['id'] for v in model['modelVersions']]


STAMPED = ([90462, 90463, 90461], [90461, 90462, 90463])

civitai(models={'items': [out_of_order(90460)], 'nextCursor': None})
status, body = get('/model-manager/civitai/models', limit=10)
check('463. a search page: each model stamped newest first, modelVersions left in Civitai\'s order',
      [order_of(m) for m in body.get('models') or []], [STAMPED])

civitai(models={'items': [out_of_order(90460)], 'nextCursor': None})
with client.stream('GET', '/model-manager/civitai/models/stream',
                   params={'limit': 10, 'require_prompt': 'false'}) as response:
    lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
check('463. the stream: the same',
      [order_of(line['model']) for line in lines if line['type'] == 'model'], [STAMPED])

civitai(model=out_of_order(90460))
status, body = get('/model-manager/civitai/models/90460')
check('463. one model: the same', order_of(body.get('model') or {'modelVersions': []}), STAMPED)

def drawn_out_of_order(civitai_client, filters, page_size, leave_out=None):
    yield 'done', {'models': [out_of_order(90460)], 'asked': 1, 'requests': 1, 'listed': False,
                   'matches': 1, 'rate_limited': False, 'stopped': False}
endpoints.iter_random_models = drawn_out_of_order
civitai()
with client.stream('GET', '/model-manager/civitai/models/random', params={'limit': 5}) as response:
    lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
check('463. a random draw: the same',
      [order_of(m) for line in lines if line['type'] == 'done' for m in line['models']], [STAMPED])
endpoints.iter_random_models = real_draw

endpoints.CivitaiClient = ByIds
by_ids({}, {90460: out_of_order(90460)})
status, body = lookup(models='90460')
check('463. a lookup by ids: the same', [order_of(m) for m in body['models']], [STAMPED])
endpoints.CivitaiClient = Stub

check('463. a model with no versions is stamped with none', order_of(
    (lambda m: (endpoints._annotate([m]), m)[1])({'id': 90470, 'modelVersions': []})), ([], []))

# Hide paid judges the card's version (#385): the newest, wherever Civitai
# lists it. Here one whose newest is paid behind a free first, and one whose
# newest is free behind a paid first.
NEWEST_PAID = out_of_order(90480, paidAccess={'permanent': True})
NEWEST_FREE = dated_model(90490, (90491, '2025-01-01T10:00:00.000Z', {'paidAccess': {'permanent': True}}),
                          (90492, '2026-03-01T10:00:00.000Z', {}))
civitai(models={'items': [NEWEST_PAID, NEWEST_FREE], 'nextCursor': None})
status, body = get('/model-manager/civitai/models', paid='hide', limit=10)
check('463. Hide paid passes over a model whose newest version is paid, and keeps one whose newest is free',
      ([m['id'] for m in body.get('models') or []], (body.get('filterStats') or {}).get('paid')), ([90490], 1))
civitai(models={'items': [NEWEST_PAID, NEWEST_FREE], 'nextCursor': None})
status, body = get('/model-manager/civitai/models', paid='only', limit=10)
check('463. Only keeps both, as before: a paid version anywhere',
      [m['id'] for m in body.get('models') or []], [90480, 90490])

# The New version badge and Hide models in my library by date (#463), on two
# models you have whose creators listed their versions oldest first: one
# holds its oldest, listed first - the two after it are newer, and it stays
# under the box; the other holds its newest, listed last - nothing is newer,
# and it is hidden.
def dated_listing(model_id, version_ids):
    model = listing(model_id, version_ids)
    for version, at in zip(model['modelVersions'], ('2025-01-01T10:00:00.000Z', '2025-06-01T10:00:00.000Z',
                                                     '2026-01-01T10:00:00.000Z')):
        version['publishedAt'] = at
    return model


# The two held models of the #386 checks, by their ids: HELD names a file by now.
HELD_MODELS = sorted(library)[:2]
civitai(models={'items': [dated_listing(HELD_MODELS[1], [H1, 990031, 990032]),
                          dated_listing(HELD_MODELS[0], [990041, 990042, H0])], 'nextCursor': None})
status, body = get('/model-manager/civitai/models', hide_owned='true', limit=10)
check('463. Hide models in my library keeps the one with versions published after the one held, '
      'and hides the one whose held version is its newest', [m['id'] for m in body.get('models') or []], [HELD_MODELS[1]])
check('463. its New version badge names them, newest first',
      [v.get('id') for v in ((body.get('models') or [{}])[0]).get('newer_versions') or []], [990032, 990031])

# A version gone from its model, Download pressed with newer_if_gone (#463):
# the newest published is downloaded, as the Resources dialog said, not
# Civitai's first - here the oldest, listed first.
civitai(model=out_of_order(90500))
status, body = post('/model-manager/civitai/download', version_id=90509, model_id=90500, newer_if_gone='true')
check('463. a version gone from its model: the newest published is downloaded instead, not Civitai\'s first',
      (downloads.queued[-1][:2], body.get('version_id'), body.get('substituted')), ((90502, 90502), 90502, True))

# The 0.92.8 download fix: the client keeps Civitai's public meta apart, as
# metaPublic, `meta` null. A live gallery reads both as one, its website half
# asked only for an image with no prompt in either, and hands the page the
# resolved meta, not the halves.
split = {'id': 96001, 'url': 'q1', 'browsingLevel': 1, 'meta': None,
         'metaPublic': USABLE, 'metaPublicAt': '2026-12-05T00:00:00Z'}
shared_opts.model_manager_cb_images_per_page = 2
Stub.get_model_images = staticmethod(Gallery([split]))
civitai(generation={})
Stub.calls = []
status, body = get('/model-manager/civitai/versions/90190/images')
shown = (body.get('images') or [{}])[0]
check('a live image whose prompt is in its public half: shown with it, the halves not handed on',
      ((shown.get('meta') or {}).get('prompt'), sorted(k for k in shown if k.startswith('meta'))), ('a cat', ['meta']))
check('   its website half not asked for', [c for c in Stub.calls if c[0] == 'get_generation_data'], [])

# Its resources Civitai lists by version alone filled from what Civitai says
# of each version (0.92.9), so the page finds its checkpoint.
generated = {'id': 96002, 'url': 'q2', 'browsingLevel': 1, 'meta': None, 'metaPublicAt': '2026-12-05T00:00:00Z',
             'metaPublic': {**USABLE, 'civitaiResources': [{'modelVersionId': 4001, 'weight': 1}]}}
Stub.resources = {4001: {'type': 'Checkpoint', 'name': 'Lily', 'modelId': 41, 'modelVersionName': 'v1.0'}}
Stub.get_model_images = staticmethod(Gallery([generated]))
Stub.calls = []
status, body = get('/model-manager/civitai/versions/90191/images')
shown = (body.get('images') or [{}])[0]
check('a live image\'s resources listed by version alone: shown with the website route\'s fields',
      (shown.get('meta') or {}).get('civitaiResources'),
      [{'modelVersionId': 4001, 'weight': 1, 'type': 'Checkpoint', 'name': 'Lily', 'modelId': 41, 'modelVersionName': 'v1.0'}])

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
