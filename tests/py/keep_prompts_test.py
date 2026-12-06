"""
Replacing a gallery keeps the prompts it already had.

/images returns meta: null; the prompt, settings and resources come from a
separate lookup, which a sync can skip and which fails without an API key.
Every path that replaced a stored gallery wrote it back with only what
/images said, so a sync without "Image prompts", or a lookup that failed,
erased every prompt the gallery held. Resync Images (gone since) also cleared the gallery
before fetching, so a fetch that failed left the model with no images.

Now the fresh images replace everything but the generation data, which each
takes from its stored copy when it has none of its own, and nothing is
cleared until the fetch has worked. (The bulk sync's side of this is in
sync_test.py.)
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
from model_manager.civitai import TokenBucketRateLimiter, keep_generation_data  # noqa: E402
from model_manager.sync_service import SyncService       # noqa: E402

WORK = os.path.join(TESTS, 'work', 'keep_prompts')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


# ------------------------------------------------------------ the helper
fresh = [{'id': 1, 'url': 'new', 'meta': None},
         {'id': 2, 'url': 'new', 'meta': {'prompt': 'its own', 'steps': 30}},
         {'id': 3, 'url': 'new', 'meta': {'Size': '512x512'}},
         {'id': 4, 'url': 'new', 'meta': None}]
stored = [{'id': 1, 'url': 'old', 'meta': {'prompt': 'kept', 'steps': 20}},
          {'id': 2, 'url': 'old', 'meta': {'prompt': 'old one'}},
          {'id': 3, 'url': 'old', 'meta': {'prompt': 'kept too', 'Size': '1x1'}}]
check('it counts the images that kept theirs', keep_generation_data(fresh, stored), 2)
check('an image with none takes its stored copy\'s', fresh[0]['meta'], {'prompt': 'kept', 'steps': 20})
check('but not the stored url - only the generation data', fresh[0]['url'], 'new')
check('an image with a prompt of its own keeps it', fresh[1]['meta'], {'prompt': 'its own', 'steps': 30})
check('and what the fresh meta does carry wins over the stored',
      fresh[2]['meta'], {'prompt': 'kept too', 'Size': '512x512'})
check('an image never stored has nothing to take', fresh[3]['meta'], None)
check('nothing stored, nothing kept', keep_generation_data([{'id': 9, 'meta': None}], None), 0)

# withMeta=true: the public meta comes apart, as metaPublic, `meta` null
# (the 0.92.8 download fix). The stored website half stays whole; the fresh
# public half is kept beside it, and a fresh copy with none keeps the stored.
from model_manager.civitai.prompt_filter import resolved_meta   # noqa: E402
named = [{'type': 'LORA', 'name': 'Sea Spray', 'modelId': 301, 'modelVersionId': 4002, 'modelVersionName': 'v2'}]
site = {'prompt': 'site', 'sampler': 'Euler a', 'civitaiResources': named}
fresh = [{'id': 5, 'meta': None, 'metaPublic': {'prompt': 'public', 'steps': 30}, 'metaPublicAt': '2026-12-04T12:00:00Z'},
         {'id': 6, 'meta': None, 'metaPublic': {'prompt': 'public', 'civitaiResources': [
             {'type': 'lora', 'modelVersionId': 4002}]}, 'metaPublicAt': '2026-12-04T12:00:00Z'},
         {'id': 7, 'meta': None}]
stored = [{'id': 5, 'meta': site}, {'id': 6, 'meta': site},
          {'id': 7, 'meta': site, 'metaPublic': {'prompt': 'kept public'}, 'metaPublicAt': '2026-12-01T00:00:00Z'}]
keep_generation_data(fresh, stored)
check('the stored website half stays whole beside the fresh public one',
      (fresh[0]['meta'], fresh[0]['metaPublic']), (site, {'prompt': 'public', 'steps': 30}))
check('a fresh copy with no public half keeps the stored one, with its time',
      (fresh[2].get('metaPublic'), fresh[2].get('metaPublicAt')), ({'prompt': 'kept public'}, '2026-12-01T00:00:00Z'))
check('resolved: the newer public half wins its keys, the website half fills the rest, resources and all',
      resolved_meta(fresh[0]), {'prompt': 'public', 'steps': 30, 'sampler': 'Euler a', 'civitaiResources': named})
check('resolved: a resource named by version alone keeps the names the website half gave',
      resolved_meta(fresh[1])['civitaiResources'], [{**named[0], 'type': 'lora'}])
check('resolved: a website half newer than the public one wins',
      resolved_meta({'meta': {'prompt': 'site'}, 'metaAt': '2026-12-05T00:00:00Z',
                     'metaPublic': {'prompt': 'public', 'seed': 1}, 'metaPublicAt': '2026-12-04T00:00:00Z'}),
      {'prompt': 'site', 'seed': 1})
from model_manager.civitai.prompt_filter import generation_ids_needing_lookup as needing   # noqa: E402
check('the website route is asked only for an image with no prompt in either half',
      needing([{'id': 1, 'meta': None, 'metaPublic': {'prompt': 'p'}}, {'id': 2, 'meta': None}]), [2])
fresh = [{'id': 8, 'meta': None}]
keep_generation_data(fresh, [{'id': 8, 'meta': {'prompt': 'site'}, 'metaAt': '2026-12-05T00:00:00Z'}])
check('the stored website half is carried with its time', fresh[0].get('metaAt'), '2026-12-05T00:00:00Z')
from model_manager.civitai.prompt_filter import apply_generation_data   # noqa: E402
stamped = [{'id': 9, 'meta': None}]
apply_generation_data(stamped, {9: {'meta': {'prompt': 'from the website'}}})
check('the website route\'s half is stamped with when it came', bool(stamped[0].get('metaAt')), True)
twice = [{'type': 'lora', 'name': 'Sea Spray', 'modelVersionId': 4002, 'weight': 0.3},
         {'type': 'lora', 'name': 'Sea Spray', 'modelVersionId': 4002, 'weight': 0.7},
         {'type': 'lora', 'name': 'by name only'}]
check('resolved: a version listed twice stays twice; an entry without a version matches none',
      resolved_meta({'meta': {'civitaiResources': twice}, 'metaPublicAt': 'x',
                     'metaPublic': {'civitaiResources': [{'type': 'lora', 'modelVersionId': 4002, 'weight': 0.3},
                                                         {'type': 'lora', 'name': 'other'}]}})['civitaiResources'],
      [{**twice[0], 'type': 'lora'}, {'type': 'lora', 'name': 'other'}, twice[1], twice[2]])
check('resolved: an empty text hides nothing',
      resolved_meta({'meta': {'prompt': 'site'}, 'metaPublic': {'prompt': '', 'steps': 3}, 'metaPublicAt': 'x'}),
      {'prompt': 'site', 'steps': 3})
check('resolved: a tie goes to the website half, asked after the public page',
      resolved_meta({'meta': {'prompt': 'site'}, 'metaAt': '2026-12-05T00:00:00Z',
                     'metaPublic': {'prompt': 'public'}, 'metaPublicAt': '2026-12-05T00:00:00Z'})['prompt'], 'site')
from model_manager.civitai.prompt_filter import fill_public_resources   # noqa: E402


class Asked(object):
    """A client whose resource_details answers from a table, and says what it was asked."""

    def __init__(self, table):
        self.table, self.asked = table, []

    def resource_details(self, ids, alone=True):
        self.asked.append(list(ids))
        return {i: self.table.get(i) for i in ids}


asked = Asked({1: {'type': 'Checkpoint', 'name': 'Lily', 'modelId': 10, 'modelVersionName': 'v1'},
               2: {'type': 'LORA', 'name': 'Fern', 'modelId': 20, 'modelVersionName': 'v2'}, 3: None})
pages = [{'id': 1, 'metaPublic': {'civitaiResources': [{'modelVersionId': 1, 'weight': 1}, {'modelVersionId': 3}]}},
         {'id': 2, 'metaPublic': {'civitaiResources': [{'modelVersionId': 2, 'type': 'lora', 'name': 'its own'},
                                                       {'modelVersionId': 1, 'weight': 0.5}]}},
         {'id': 3, 'meta': {'civitaiResources': [{'modelVersionId': 2}]}}]
check('the public halves\' resources filled: one ask for every version they list unfilled, across the images',
      (fill_public_resources(asked, pages), asked.asked), (3, [[1, 3, 2, 1]]))
check('   each takes the website route\'s fields; a field it gives stays; a gone version as given',
      [p['metaPublic']['civitaiResources'] for p in pages[:2]],
      [[{'modelVersionId': 1, 'weight': 1, 'type': 'Checkpoint', 'name': 'Lily', 'modelId': 10, 'modelVersionName': 'v1'},
        {'modelVersionId': 3}],
       [{'modelVersionId': 2, 'type': 'lora', 'name': 'its own', 'modelId': 20, 'modelVersionName': 'v2'},
        {'modelVersionId': 1, 'weight': 0.5, 'type': 'Checkpoint', 'name': 'Lily', 'modelId': 10, 'modelVersionName': 'v1'}]])
check('   the website half is not touched', pages[2]['meta']['civitaiResources'], [{'modelVersionId': 2}])
nothing = Asked({})
check('   nothing unfilled, nothing asked',
      (fill_public_resources(nothing, [{'metaPublic': {'civitaiResources': [
          {'modelVersionId': 5, 'type': 'x', 'name': 'y', 'modelId': 1, 'modelVersionName': 'z'}]}}]), nothing.asked), (0, []))



class Odd(Asked):
    def resource_details(self, ids, alone=True):
        raise AttributeError("'list' object has no attribute 'get'")


odd = [{'metaPublic': {'civitaiResources': [{'modelVersionId': 1}]}}]
try:
    filled = fill_public_resources(Odd({}), odd)
except Exception as e:   # noqa: BLE001 - a check fails, not the suite
    filled = 'raised %s' % type(e).__name__
check('an answer of another shape fills nothing, and fails no fetch',
      (filled, odd[0]['metaPublic']['civitaiResources']), (0, [{'modelVersionId': 1}]))

from model_manager.gallery import fetch_gallery   # noqa: E402


class Gallery(Asked):
    def get_model_images(self, version_id, cursor=None, limit=None):
        return {'images': [{'id': 9, 'meta': None, 'metaPublic': {'civitaiResources': [{'modelVersionId': 1}]}}],
                'next_cursor': None}


gallery = Gallery({1: {'type': 'Checkpoint', 'name': 'Lily', 'modelId': 10, 'modelVersionName': 'v1'}})
fetched, _ = fetch_gallery(gallery, 77, 10)
check('a gallery\'s refresh fills them before it is stored',
      fetched[0]['metaPublic']['civitaiResources'][0].get('type'), 'Checkpoint')
check('resolved: a record with no public half reads as it always did',
      resolved_meta({'meta': site}), site)
check('resolved: a version only one half lists stays',
      [r['modelVersionId'] for r in resolved_meta({'meta': {'civitaiResources': named},
                                                    'metaPublic': {'civitaiResources': [{'type': 'checkpoint', 'modelVersionId': 4001}]},
                                                    'metaPublicAt': 'x'})['civitaiResources']],
      [4001, 4002])


# ------------------------------------------------- a model's Sync, its file
db, facts = fixtures.build(WORK)
dbmod._db_instance = db
version = facts['version_ids'][3]
path = db.get_version_by_id(version)['file_path']
before = {img['id']: img['meta'] for img in db.get_images(version)}
payload = {'id': version, 'modelId': 60, 'name': 'v1', 'files': [{'name': os.path.basename(path)}]}


class Civitai:
    """Knows the file; answers /images with the stored ids at a new url. Its website route a tripwire: nothing asks it since #459."""

    images_fail = False
    generation = {}
    limits = []
    api_key = 'a-key'
    rate_limiter = TokenBucketRateLimiter(1000.0, 100)

    def get_model_by_hash(self, value):
        return payload

    def get_model(self, model_id):
        return {'id': 60, 'name': 'M', 'type': 'LORA', 'modelVersions': [payload]}

    def get_checkpoint_types(self, ids):
        return {}

    def get_model_images(self, version_id, cursor=None, limit=None):
        Civitai.limits.append(limit)
        if Civitai.images_fail:
            raise RuntimeError('Civitai is down')
        return {'images': [{'id': i, 'url': 'fresh', 'meta': None} for i in before]
                + [{'id': 777777, 'url': 'fresh', 'meta': None}], 'next_cursor': None}

    def get_generation_data(self, ids, workers=1, errors=None):
        if Civitai.generation is None:
            raise RuntimeError('no API key')
        return Civitai.generation

    def close(self):
        pass


def sync():
    """A force sync of the file, as a model's Sync runs it: whether it worked."""
    try:
        return SyncService(client=Civitai()).sync_model(path, force=True).success
    except Exception:
        return False


Civitai.generation = None            # the website route would fail: it is not asked
opts.model_manager_sync_images_per_version = 50
worked = sync()
opts.model_manager_sync_images_per_version = 100
check('a sync asks for the first page at the sync\'s size set', Civitai.limits, [50])
check('a sync keeps every stored prompt, and succeeds', worked, True)
after = {img['id']: img for img in db.get_images(version)}
check('and every image keeps the prompt it had',
      {i: after[i]['meta'] for i in before}, before)
check('while taking the fresh copy of everything else',
      {after[i]['url'] for i in before}, {'fresh'})
check('and a new image comes in', 777777 in after)

Civitai.images_fail = True
check('a sync whose fetch fails says so', sync(), False)
check('and leaves the gallery as it was, rather than empty',
      sorted(img['id'] for img in db.get_images(version)), sorted(after))

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
