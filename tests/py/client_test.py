"""
The Civitai client: its rate limiter, its retries, and how it batches.

Nothing here touches the network. `_request` is the single door to the outside,
so a stub in front of it lets every endpoint method be driven - including the
paths that only happen when Civitai says no.
"""
import os
import contextlib
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402
webui_stub.install()

from urllib.parse import parse_qs                         # noqa: E402

from model_manager.civitai import (                      # noqa: E402
    CivitaiClient, CivitaiAPIError, CivitaiNotFoundError,
    CivitaiRateLimitError, TokenBucketRateLimiter,
)
from model_manager.civitai.client import telling          # noqa: E402

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


# --------------------------------------------------------------- the bucket
bucket = TokenBucketRateLimiter(100.0, 2)
check('a full bucket hands one over', bucket.acquire(timeout=1.0), True)
check('and another', bucket.acquire(timeout=1.0), True)
check('nothing to wait for when it is full', TokenBucketRateLimiter(100.0, 5).wait_time(), 0.0)

slow = TokenBucketRateLimiter(0.5, 1)
check('the one token is available', slow.acquire(timeout=1.0), True)
started = time.time()
check('and the next one is refused rather than waited for forever',
      slow.acquire(timeout=0.2), False)
check('having waited about as long as it was told',
      0.1 <= time.time() - started <= 1.5, True)
check('and it can say how long the wait would be', slow.wait_time() > 0, True)


# ------------------------------------------------------------- a stub Civitai
class Stub(CivitaiClient):
    """Answers whatever the test put in `replies`, and records the asking."""

    def __init__(self, replies=None):
        self.replies = list(replies or [])
        self.asked = []
        self.api_key = 'a-key'
        self.rate_limiter = TokenBucketRateLimiter(1000.0, 100)

    def _request(self, method, endpoint, params=None, absolute_url=None):
        self.asked.append((endpoint or absolute_url, params or {}))
        if not self.replies:
            return {}
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply


# ------------------------------------------------------------ one at a time
c = Stub([{'id': 5, 'modelId': 9, 'name': 'v1'}])
check('a hash lookup answers', c.get_model_by_hash('A' * 64)['id'], 5)
check('and asks the by-hash endpoint', 'by-hash' in c.asked[0][0], True)

c = Stub([CivitaiNotFoundError('nope')])
check('a hash Civitai does not know is None', c.get_model_by_hash('B' * 64), None)

c = Stub([{'id': 9, 'name': 'A Model'}])
check('a model fetch answers', c.get_model(9)['name'], 'A Model')
c = Stub([CivitaiNotFoundError('nope')])
check('a model that is gone is None', c.get_model(9), None)

# ------------------------------------------------------------------ batching
c = Stub([{'items': [{'id': i, 'name': 'm%d' % i} for i in range(1, 101)]},
          {'items': [{'id': i, 'name': 'm%d' % i} for i in range(101, 151)]}])
got = c.get_models_by_ids(list(range(1, 151)))
check('150 ids take two requests', len(c.asked), 2)
check('the first asks for a hundred', len(c.asked[0][1]['ids'].split(',')), 100)
check('and the second for the rest', len(c.asked[1][1]['ids'].split(',')), 50)
check('and every id comes back keyed', len(got), 150)

c = Stub()
check('no ids, no request', c.get_models_by_ids([]), {})
check('and nothing was asked', c.asked, [])

c = Stub([{'items': [{'id': 3}]}])
c.get_models_by_ids([3, 3, 3, None, 0])
check('duplicates and blanks are dropped', c.asked[0][1]['ids'], '3')


def nsfw_sent(**kwargs):
    c = Stub([{'items': []}])
    try:
        c.get_models_by_ids([3], **kwargs)
    except TypeError:
        return 'no such argument'
    return c.asked[0][1].get('nsfw')


# A batch with nsfw leaves out the models Civitai marks minor; asked again
# without it, they come back (#260, #262).
check('NSFW models are asked for unless the caller says not',
      [nsfw_sent(), nsfw_sent(nsfw=False)], ['true', None])

# ---------------------------------------- the models, and which are gone (#262)
# A batch leaving a model out does not say it is gone: what is left out is
# asked again without NSFW, unless the caller says not, then alone - and only
# a 404 alone is gone. One that could not be asked is in neither.
def gone_or_found(replies, ids, **kwargs):
    c = Stub(replies)
    found, gone = c.get_models_or_gone(ids, **kwargs)
    return sorted(found), sorted(gone), [(a[0], a[1].get('nsfw'), a[1].get('ids')) for a in c.asked]


if not hasattr(CivitaiClient, 'get_models_or_gone'):
    check('the client can say which models are gone', False)
else:
    check('the batch, what it left out again without NSFW, then alone',
          gone_or_found([{'items': [{'id': 1}]}, {'items': [{'id': 2}]}, CivitaiNotFoundError('nope')],
                        [1, 2, 3]),
          ([1, 2], [3], [('/models', 'true', '1,2,3'), ('/models', None, '2,3'), ('/models/3', None, None)]))
    check('without the second batch: what the first left out, alone',
          gone_or_found([{'items': [{'id': 1}]}, {'id': 2}, CivitaiNotFoundError('nope')],
                        [1, 2, 3], ask_without_nsfw=False),
          ([1, 2], [3], [('/models', 'true', '1,2,3'), ('/models/2', None, None), ('/models/3', None, None)]))
    check('one known to be gone is not asked alone again',
          gone_or_found([{'items': [{'id': 1}]}], [1, 2], ask_without_nsfw=False, known_gone={2}),
          ([1], [2], [('/models', 'true', '1,2')]))
    check('one that could not be asked alone is neither found nor gone',
          gone_or_found([{'items': []}, CivitaiAPIError('timed out')], [5], ask_without_nsfw=False),
          ([], [], [('/models', 'true', '5'), ('/models/5', None, None)]))
    alone = []
    Stub([{'items': [{'id': 1}]}, {'id': 2}, CivitaiNotFoundError('nope')]).get_models_or_gone(
        [1, 2, 3], ask_without_nsfw=False, alone=alone)
    check('and it can say which it asked alone', alone, [2, 3])

# --------------------------------------------------- trained or merged, inferred
c = Stub([{'items': [{'id': 1}, {'id': 2}]}, {'items': [{'id': 3}]}])
check('the two queries answer', c.get_checkpoint_types([1, 2, 3, 4]),
      {1: 'Trained', 2: 'Trained', 3: 'Merge'})
check('asking for each type, and again for the one left unanswered', len(c.asked), 4)
check('naming them', [a[1]['checkpointType'] for a in c.asked], ['Trained', 'Merge', 'Trained', 'Merge'])

# With no NSFW only checkpoints with a PG rating answer (#262): asked with it,
# then what is left unanswered without it.
c = Stub([{'items': [{'id': 1}]}, {'items': [{'id': 2}]}, {'items': [{'id': 3}]}, {'items': []}])
check('checkpoints with no PG rating answer too: asked with NSFW, then the unanswered without it',
      (c.get_checkpoint_types([1, 2, 3, 4]),
       [(a[1]['checkpointType'], a[1].get('nsfw'), a[1]['ids']) for a in c.asked]),
      ({1: 'Trained', 2: 'Merge', 3: 'Trained'},
       [('Trained', 'true', '1,2,3,4'), ('Merge', 'true', '1,2,3,4'), ('Trained', None, '3,4'), ('Merge', None, '3,4')]))
c = Stub([{'items': [{'id': 1}]}, {'items': [{'id': 2}]}])
check('every one answered: nothing asked again', (c.get_checkpoint_types([1, 2]), len(c.asked)),
      ({1: 'Trained', 2: 'Merge'}, 2))

c = Stub([{'items': [{'id': 99}]}, {'items': []}])
check('an answer about something else is discarded', c.get_checkpoint_types([1, 2]), {})

c = Stub([CivitaiAPIError('server said no'), {'items': []}])
check('a failure yields nothing rather than raising', c.get_checkpoint_types([1, 2]), {})

# ------------------------------------------------------------------ searching
c = Stub([{'items': [{'id': 1}], 'metadata': {'nextCursor': 'abc'}}])
# `types` is a list; handing it a string would join it character by
# character, which is worth knowing but is not what any caller does.
result = c.search_models(query='thing', types=['Checkpoint'], limit=10)
check('a search answers', len(result.get('items', [])), 1)
check('passing the query on', c.asked[0][1].get('query'), 'thing')
check('and the type', c.asked[0][1].get('types'), ['Checkpoint'])

# Civitai takes several types or base models as the parameter repeated:
# joined by commas it refuses two types (a ZodError) and answers two base
# models with no model at all (#341, measured 2026-10-25).
c = Stub([{'items': []}])
c.search_models(types=['LORA', 'LoCon'], base_models=['SDXL 1.0', 'Pony'])
check('several types go as the parameter repeated', c.asked[0][1].get('types'), ['LORA', 'LoCon'])
check('and several base models', c.asked[0][1].get('baseModels'), ['SDXL 1.0', 'Pony'])

c = Stub([{'items': []}])
c.search_models(checkpoint_type='Trained', nsfw='true', sort='Newest')
check('and every filter it is given',
      (c.asked[0][1].get('checkpointType'), c.asked[0][1].get('sort')),
      ('Trained', 'Newest'))

c = Stub([{'items': []}])
c.search_models(ids=[3, 1, 2], types=['Checkpoint', 'LORA'], base_models=['SD 1.5'], limit=100)
# The URL's length bounds how many ids go in one request, so the commas
# between them are sent as they are, not as %2C.
query = c.asked[0][1]
check('ids go as one list, its commas not encoded', 'ids=3,1,2' in query, True)
check('with the filters, each type its own parameter', parse_qs(query)['types'], ['Checkpoint', 'LORA'])
check('spaces and all', parse_qs(query)['baseModels'], ['SD 1.5'])
c = Stub([{'items': []}])
c.search_models(types=['LORA'])
check('and are left off when there are none', 'ids' in c.asked[0][1], False)

# Which model holds each version (#456): modelVersionIds answers the models
# holding them, each listing only the versions named. Asked with nsfw, or
# NSFW-rated models are left out; with no sort or period, as a period of Day
# emptied the answer (probed, 2026-11-30).
c = Stub([{'items': [{'id': 9, 'modelVersions': [{'id': 91}, {'id': 92}, {'id': 93}]},
                     {'id': 8, 'modelVersions': [{'id': 81}]}]}])
held = c.models_of_versions([92, 81, 91, 77])
check('modelVersionIds asked once, with nsfw and a page of 100, no sort or period',
      (len(c.asked), c.asked[0][0], c.asked[0][1]),
      (1, '/models', {'modelVersionIds': '92,81,91,77', 'limit': 100, 'nsfw': 'true'}))
check('each version asked maps to the model answered with it, two of one model both; one left out, and one not asked, absent',
      held, {91: 9, 92: 9, 81: 8})
said = []
c = Stub([{'items': []}] * 3)
with telling(said.append):
    c.models_of_versions(list(range(1, 251)))
check('250 versions: three requests, of 100, 100 and 50',
      [len(params['modelVersionIds'].split(',')) for _, params in c.asked], [100, 100, 50])
check('each request said as it starts, numbered',
      [s['text'] for s in said], ['Asking Civitai which models hold 250 versions (%d of 3)' % n for n in (1, 2, 3)])
said = []
with telling(said.append):
    Stub([{'items': []}]).models_of_versions([7])
check('one request: said without a number', [s['text'] for s in said], ['Asking Civitai which models hold 1 version'])

c = Stub([{'items': [{'name': 'anime'}, {'name': 'realistic'}]}])
check('tags answer', len(c.search_tags('an')), 2)

c = Stub([{'types': ['Checkpoint', 'LORA'], 'baseModels': ['SDXL 1.0']}])
enums = c.get_enums()
check('the enums come back', bool(enums), True)

# -------------------------------------------------------------------- images
c = Stub([{'items': [{'id': 1, 'url': 'u'}], 'metadata': {'nextCursor': 'next'}}])
images = c.get_model_images(4242, cursor=None, limit=100)
check('images answer', len(images.get('images', [])), 1)
check('with a cursor for the next page', images.get('next_cursor'), 'next')
check('asked by version', c.asked[0][1].get('modelVersionId'), 4242)
# Civitai's image list answers `meta: null` unless asked withMeta=true; asked so,
# the prompts come with the images, and the website route Civitai refuses
# (403, then a 429 asking an hour) is needed only for what is still missing.
check('a version\'s images are asked with their meta', c.asked[0][1].get('withMeta'), 'true')
c = Stub([{'items': [{'id': 1, 'meta': {'prompt': 'p', 'steps': 20}}, {'id': 2, 'meta': None}]}])
split = c.get_model_images(4242)['images']
c2 = Stub([{'items': [{'id': 7, 'meta': {'id': 7, 'meta': {'prompt': 'inner', 'civitaiResources': [{'modelVersionId': 5}]}}}]}])
check('an image\'s meta Civitai nests one level down, as its id\'s answer does, is taken flat',
      (c2.get_image(7) or {}).get('metaPublic'), {'prompt': 'inner', 'civitaiResources': [{'modelVersionId': 5}]})
c4 = Stub([{'items': [{'id': 9, 'meta': {'id': 9, 'meta': None}}]}])
got4 = c4.get_image(9)
check('488. an image Civitai has no data for, asked by its id, `{id, meta: null}`: no public meta, `meta` null',
      (got4 or {}).get('id') == 9 and ((got4 or {}).get('meta'), 'metaPublic' in got4), (None, False))
c5 = Stub([{'items': [{'id': 9, 'meta': {'id': 9}}]}])
try:
    got5 = (c5.get_image(9) or {}).get('metaPublic')
except KeyError as e:
    got5 = 'KeyError %s' % e
check('488. but a public meta of its id alone, never seen, is kept as it is - not read as none, nor a crash',
      got5, {'id': 9})
c3 = Stub([{'items': [{'id': 8, 'meta': {'prompt': 'flat', 'meta': {'a': 1}, 'steps': 3}}]}])
check('a flat meta that holds a `meta` among other keys is taken as it is',
      (c3.get_image(8) or {}).get('metaPublic'), {'prompt': 'flat', 'meta': {'a': 1}, 'steps': 3})
check('its public meta kept apart as metaPublic, `meta` null as the list gave it before',
      [(i.get('meta'), i.get('metaPublic'), bool(i.get('metaPublicAt'))) for i in split],
      [(None, {'prompt': 'p', 'steps': 20}, True), (None, None, False)])
c = Stub([{'items': [{'id': 7, 'url': 'u'}]}])
check('one image is found by its id', (c.get_image(7) or {}).get('id'), 7)
check('and asked with its meta too', c.asked[0][1].get('withMeta'), 'true')

# ---------------------------------------- no website route (#459)
# Civitai's website route for prompts (trpc image.getGenerationData) is
# refused, and the extension asks only Civitai's public API.
check('the client has no way to ask the website\'s prompts route', hasattr(CivitaiClient, 'get_generation_data'), False)
import inspect   # noqa: E402
check('nor a request with an address of its own, outside the public API\'s',
      'absolute_url' in inspect.signature(CivitaiClient._request).parameters, False)

# ------------------------------------------------------------ from settings
webui_stub.install(model_manager_civitai_api_key='  spaced-key  ',
                   model_manager_civitai_requests_per_second=3)
configured = CivitaiClient.from_settings()
check('the key is read and trimmed', configured.api_key, 'spaced-key')
check('and the rate honoured', configured.rate_limiter.tokens_per_second, 3.0)
configured.close()

webui_stub.install(model_manager_civitai_api_key='')
anonymous = CivitaiClient.from_settings()
check('no key means no key', anonymous.api_key, None)
check('and the slower anonymous rate',
      anonymous.rate_limiter.tokens_per_second, CivitaiClient.UNAUTH_RATE)
anonymous.close()
webui_stub.install()

# One budget for everything that asks Civitai. Each client made its own
# bucket, full, so a sync, a download and the browser each paced themselves
# alone and together went past the rate set.
webui_stub.install(model_manager_civitai_api_key='k',
                   model_manager_civitai_requests_per_second=4)
first, second = CivitaiClient.from_settings(), CivitaiClient.from_settings()
check('two clients draw from one bucket', first.rate_limiter is second.rate_limiter, True)
webui_stub.install(model_manager_civitai_api_key='k',
                   model_manager_civitai_requests_per_second=5)
other_rate = CivitaiClient.from_settings()
check('a client at another rate has its own', other_rate.rate_limiter is first.rate_limiter, False)
for c in (first, second, other_rate):
    c.close()
webui_stub.install()

# a rate outside what the API will take is brought back into range
webui_stub.install(model_manager_civitai_api_key='k',
                   model_manager_civitai_requests_per_second=999)
clamped = CivitaiClient.from_settings()
check('an absurd rate is clamped', clamped.rate_limiter.tokens_per_second <= 10.0, True)
clamped.close()
webui_stub.install()

# ------------------------------------------------------------- a refused key
# Civitai answers a key it does not take with 401 - no key, or a wrong one,
# alike. Asking again with the same key gets the same answer, so it is not
# asked again: the retries were for a Civitai having a bad moment, and made
# a wrong key wait out their back-off before saying anything.
from model_manager.civitai import CivitaiAuthError       # noqa: E402


class Answer(object):
    def __init__(self, status, body=None):
        self.status_code = status
        self.headers = {}
        self._body = body or {}

    def json(self):
        return self._body

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError('HTTP %d' % self.status_code)


for status in (401, 403):
    client = CivitaiClient('a-key')
    client.RETRY_BACKOFF_BASE = 0.01
    asked = []
    client.session.request = lambda method, url, **kw: asked.append(url) or Answer(status)
    try:
        client.whoami()
        raised = None
    except CivitaiAuthError as e:
        raised = e.status
    except CivitaiAPIError as e:
        raised = 'CivitaiAPIError: %s' % e
    check('a %d is a refusal, said as one' % status, raised, status)
    check('after asking once, not once and three retries (%d)' % status, len(asked), 1)
check('a refusal is still a CivitaiAPIError, for callers that catch those',
      issubclass(CivitaiAuthError, CivitaiAPIError), True)

client = CivitaiClient('a-key')
client.session.request = lambda method, url, **kw: Answer(200, {'username': 'someone'})
check('whoami() is the account the key belongs to', client.whoami(), {'username': 'someone'})

# ------------------------------------------------------------- Civitai overloaded
# Civitai says why it failed, in the body: the page said only "Request failed:
# Server error: 503" while Civitai's answer read "Image search is temporarily
# overloaded - please retry."
OVERLOADED = 'Image search is temporarily overloaded — please retry.'
for body, want in (({'error': OVERLOADED}, 'Civitai: %s (503)' % OVERLOADED),
                   ({'message': 'Down for maintenance'}, 'Civitai: Down for maintenance (503)'),
                   (None, 'Server error: 503')):
    client = CivitaiClient()
    client.RETRY_BACKOFF_BASE = 0.001
    # Not about pacing: the anonymous rate is shared, and 12 asks wait it out.
    client.rate_limiter = TokenBucketRateLimiter(1000.0, 100)
    asked = []
    client.session.request = lambda method, url, **kw: asked.append(url) or Answer(503, body)
    try:
        client.get_model_images(1, limit=1)
        said = None
    except CivitaiAPIError as e:
        said = str(e)
    check('a 503 says what Civitai said (%s)' % (body or 'nothing'), said, want)
    check('after the retries, as before (%s)' % (body or 'nothing'), len(asked),
          client.MAX_RETRIES + 1)

# ------------------------------------------------------------- rate limited
# One text served two cases - "Rate limited. Retry after 60s" - blaming
# Civitai for the extension's own queue, with a wait nobody gave (#208).
def limited(headers, body):
    answer = Answer(429, body)
    answer.headers = headers
    return answer


for headers, body, want in (
        ({'Retry-After': '30'}, {'error': 'Too many requests'},
         'Civitai is limiting requests: "Too many requests". It asked to wait 30 s; tried 1 time.'),
        ({}, None, 'Civitai is limiting requests. Civitai gave no wait time; tried 1 time.')):
    client = CivitaiClient()
    client.wait_on_rate_limit = False
    client.rate_limiter = TokenBucketRateLimiter(1000.0, 100)
    client.session.request = lambda method, url, **kw: limited(headers, body)
    try:
        client.get_model_images(1, limit=1)
        said = None
    except CivitaiRateLimitError as e:
        said = str(e)
    check('a 429 says what Civitai said and asked (%s)' % (headers or 'no wait'), said, want)

# The wait itself, on the error, for a caller that goes on after it (#481's
# follow-up): Civitai's seconds, or None where it gave none or gave a date.
for headers, want in (({'Retry-After': '41'}, 41), ({}, None),
                      ({'Retry-After': 'Wed, 09 Dec 2026 07:28:00 GMT'}, None)):
    client = CivitaiClient()
    client.wait_on_rate_limit = False
    client.rate_limiter = TokenBucketRateLimiter(1000.0, 100)
    client.session.request = lambda method, url, **kw: limited(headers, None)
    try:
        client.get_model_images(1, limit=1)
        given = 'not raised'
    except CivitaiRateLimitError as e:
        given = getattr(e, 'retry_after', 'no field')
    check('a 429 keeps the wait Civitai gave (%s)' % (headers or 'none'), given, want)
check('a refusal of our own carries no wait',
      getattr(CivitaiRateLimitError('Civitai was not asked'), 'retry_after', 'no field'), None)


# A request sits out the wait a 429 asks for, and is then answered.
import model_manager.civitai.client as client_module   # noqa: E402

slept = []
real_sleep = client_module.time.sleep
client_module.time.sleep = slept.append
try:
    client = CivitaiClient('a-key')
    client.rate_limiter = TokenBucketRateLimiter(1000.0, 100)
    replies = [limited({'Retry-After': '7'}, None), Answer(200, {'items': [], 'metadata': {}})]
    client.session.request = lambda method, url, **kw: replies.pop(0)
    try:
        client.get_model_images(1, limit=1)
        raised = None
    except CivitaiAPIError as e:
        raised = str(e)
    check('a request sits out the Retry-After it is given, and is then answered',
          (slept, raised), ([7], None))
finally:
    client_module.time.sleep = real_sleep


# The 0.92.9 fill: what Civitai says of each version an image's resources name,
# a hundred a /models request with nsfw, a version it leaves out asked alone,
# a 404 kept as gone; kept for the run; a 429 not waited out.
import model_manager.civitai.client as client_module   # noqa: E402
client_module._RESOURCE_DETAILS.clear()
slept = []
real_sleep = client_module.time.sleep
client_module.time.sleep = slept.append
try:
    client = CivitaiClient('a-key')
    client.rate_limiter = TokenBucketRateLimiter(1000.0, 100)
    asked = []

    def answers(method, url, params=None, **kw):
        asked.append((url.rsplit('/api/v1', 1)[-1], dict(params or {})))
        if url.endswith('/models'):
            return Answer(200, {'items': [{'id': 10, 'name': 'Lily', 'type': 'Checkpoint',
                                           'modelVersions': [{'id': 1, 'name': 'v1'}]}], 'metadata': {}})
        if url.endswith('/model-versions/2'):
            return Answer(200, {'id': 2, 'name': 'v2', 'modelId': 20, 'model': {'name': 'Fern', 'type': 'LORA'}})
        return Answer(404, {})
    client.session.request = answers
    got = client.resource_details([1, 2, 3, 1])
    check('resources: the website route\'s fields from /models, a version left out from its own answer, a 404 as gone',
          got, {1: {'type': 'Checkpoint', 'name': 'Lily', 'modelId': 10, 'modelVersionName': 'v1'},
                2: {'type': 'LORA', 'name': 'Fern', 'modelId': 20, 'modelVersionName': 'v2'}, 3: None})
    check('   asked once with nsfw, so no NSFW-rated model is left out, then each left out alone',
          [(path, p.get('modelVersionIds'), p.get('nsfw')) for path, p in asked],
          [('/models', '1,2,3', 'true'), ('/model-versions/2', None, None), ('/model-versions/3', None, None)])
    asked.clear()
    check('   kept for the run: asked again, nothing is requested', (client.resource_details([1, 2, 3]), asked)[1], [])
    client_module._RESOURCE_DETAILS.clear()
    client.session.request = lambda method, url, **kw: limited({'Retry-After': '3600'}, None)
    check('   a 429 is not waited out: nothing answered, nothing slept', (client.resource_details([7]), slept), ({}, []))

    # An error asked alone is not kept as gone: asked again at the next fetch.
    client_module._RESOURCE_DETAILS.clear()
    asked.clear()
    client.session.request = lambda method, url, params=None, **kw: (asked.append(url.rsplit('/api/v1', 1)[-1]) or (
        Answer(200, {'items': [], 'metadata': {}}) if url.endswith('/models') else Answer(500, {'error': 'down'})))
    client.RETRY_BACKOFF_BASE = 0.0
    first = client.resource_details([8])
    second = client.resource_details([8])
    check('   an error asked alone is not kept as gone: asked again, alone, at the next call',
          (first, second, asked.count('/model-versions/8') >= 2), ({}, {}, True))

    # A 429 asked alone ends the asking alone.
    client_module._RESOURCE_DETAILS.clear()
    asked.clear()
    client.session.request = lambda method, url, params=None, **kw: (asked.append(url.rsplit('/api/v1', 1)[-1]) or (
        Answer(200, {'items': [], 'metadata': {}}) if url.endswith('/models') else limited({'Retry-After': '60'}, None)))
    client.resource_details([11, 12, 13])
    check('   a 429 asked alone ends the asking alone', [a for a in asked if a.startswith('/model-versions/')], ['/model-versions/11'])

    # Not alone: the batch only.
    client_module._RESOURCE_DETAILS.clear()
    asked.clear()
    client.resource_details([21, 22], alone=False)
    check('   asked not alone, the batch only', asked, ['/models'])

    # More than a hundred: a batch each hundred; a batch that fails keeps what came before it.
    client_module._RESOURCE_DETAILS.clear()
    batches = []

    def by_hundreds(method, url, params=None, **kw):
        ids = [int(v) for v in (params or {}).get('modelVersionIds', '').split(',') if v]
        batches.append(len(ids))
        if len(batches) > 1:
            return Answer(500, {'error': 'down'})
        return Answer(200, {'items': [{'id': 9, 'name': 'M', 'type': 'LORA',
                                       'modelVersions': [{'id': i, 'name': 'v'} for i in ids]}], 'metadata': {}})
    client.session.request = by_hundreds
    got = client.resource_details(list(range(1, 102)), alone=False)
    check('   101 versions: a request of 100, then one of 1 (tried again as any request is); the first batch\'s answers kept when the second fails',
          (batches[0], sorted(set(batches[1:])), len(got)), (100, [1], 100))

    # The switch put back as it was found, on or off.
    local = client.__dict__.setdefault('_local', client_module.threading.local())
    local.no_rate_wait = False
    client.resource_details([1], alone=False)
    off_after = getattr(local, 'no_rate_wait', None)
    local.no_rate_wait = True
    client.resource_details([1], alone=False)
    check('   the no-wait switch put back as it was, on or off', (off_after, getattr(local, 'no_rate_wait', None)), (False, True))
    local.no_rate_wait = False
finally:
    client_module.time.sleep = real_sleep
    client_module._RESOURCE_DETAILS.clear()


class NoTurn(object):
    """A queue whose turn never comes: the two minutes are up at once."""
    tokens_per_second = 6.0

    def wait_time(self):
        return 0.0

    def acquire(self, timeout=None):
        return False


client = CivitaiClient()
client.rate_limiter = NoTurn()
client.session.request = lambda method, url, **kw: Answer(200, {})
try:
    client.get_model_images(1, limit=1)
    said = None
except CivitaiRateLimitError as e:
    said = str(e)
check('no turn in the queue: Civitai was not asked, and the rate is said', said,
      'Civitai was not asked: this request waited 2 minutes for a turn. '
      'Civitai is asked at most 6 times a second here.')


# A client's own wait for its turn (#458): a Civitai Browser image's Send
# waits only what its deadline leaves, where every other request waits two
# minutes. The queue is asked with that wait, and the request is not made.
class CountedNoTurn(NoTurn):
    def __init__(self):
        self.asked = []

    def acquire(self, timeout=None):
        self.asked.append(timeout)
        return False


client = CivitaiClient()
client.rate_limiter = CountedNoTurn()
client.turn_timeout = 3.5
sent = []
client.session.request = lambda method, url, **kw: sent.append(url) or Answer(200, {})
try:
    client.get_model_images(1, limit=1)
    said = None
except CivitaiRateLimitError as e:
    said = str(e)
check('458. a client\'s own wait for its turn: the queue asked with it, nothing sent, the wait said',
      (client.rate_limiter.asked, sent, said),
      ([3.5], [], 'Civitai was not asked: this request waited 3.5 s for a turn. '
                  'Civitai is asked at most 6 times a second here.'))
client = CivitaiClient()
client.rate_limiter = CountedNoTurn()
try:
    client.get_model_images(1, limit=1)
except CivitaiRateLimitError:
    pass
check('    a client that sets none waits two minutes, as before (guard)', client.rate_limiter.asked, [120.0])

# One image by its id (#458): the item whose id is the one asked, or None for
# an empty page, a page of another image, or a 404.
for label, answer, want in (('the image asked', Answer(200, {'items': [{'id': 7, 'width': 512}]}), {'id': 7, 'width': 512}),
                            ('an empty page', Answer(200, {'items': [], 'metadata': {}}), None),
                            ('a page holding another image', Answer(200, {'items': [{'id': 8}]}), None),
                            ('a 404', Answer(404, {}), None)):
    client = CivitaiClient()
    client.rate_limiter = TokenBucketRateLimiter(1000.0, 100)
    asked_with = []
    client.session.request = lambda method, url, params=None, answer=answer, **kw: (
        asked_with.append(params) or answer)
    got = None
    try:
        got = client.get_image(7)
    except Exception as e:                               # noqa: BLE001 - a check fails, not the suite
        got = 'raised %s' % type(e).__name__
    check('458. get_image, %s' % label, got, want)
check('    asked by its id, every level and its meta with it', asked_with,
      [{'imageId': 7, 'nsfw': 'X', 'withMeta': 'true'}])

# Civitai mode's newest image (#485): each image's id and upload date.
from datetime import datetime, timezone                   # noqa: E402
client = CivitaiClient()
client.rate_limiter = TokenBucketRateLimiter(1000.0, 100)
client.session.request = lambda method, url, **kw: Answer(200, {'items': [
    {'id': 9, 'createdAt': '2026-12-09T01:10:07.783Z'},
    {'id': '8', 'createdAt': '2026-12-09T01:10:00.000Z'},
    {'id': True, 'createdAt': '2026-12-09T01:10:00.000Z'},
    {'id': 7},
    {'id': 6, 'createdAt': 'yesterday'},
    {'id': 5, 'createdAt': '2026-12-09T01:09:59.5'}]})
check('485. newest_images: each int id with its date read - a date with no zone as UTC - None where it has none or it cannot be read',
      client.newest_images(),
      [(9, datetime(2026, 12, 9, 1, 10, 7, 783000, tzinfo=timezone.utc)), (7, None), (6, None),
       (5, datetime(2026, 12, 9, 1, 9, 59, 500000, tzinfo=timezone.utc))])

# ------------------------------------------------------------- tried patiently
# A sync tries again, at its end, what Civitai failed on: six retries, waiting
# 2, 4, 8, 8, 8 and 8 seconds - here in thousandths, the same steps.
import threading                                          # noqa: E402
import model_manager.civitai.client as client_module      # noqa: E402
waits = []
real_sleep = client_module.time.sleep
client_module.time.sleep = lambda seconds: waits.append(round(seconds / 0.001))
try:
    client = CivitaiClient()
    client.RETRY_BACKOFF_BASE = 0.001
    client.rate_limiter = TokenBucketRateLimiter(1000.0, 100)
    asked = []
    client.session.request = lambda method, url, **kw: asked.append(url) or Answer(503, {'error': OVERLOADED})
    for patient in (False, True):
        asked.clear()
        waits.clear()
        try:
            with client.patiently() if patient else contextlib.nullcontext():
                client.get_model_images(1, limit=1)
        except CivitaiAPIError:
            pass
        check('%s: asked %s, waiting %s' % ('patiently' if patient else 'as usual', len(asked), waits),
              (len(asked), waits), (7, [1, 2, 4, 4, 4, 4]) if patient else (4, [1, 2, 4]))
    # Another thread, meanwhile, keeps the usual three.
    other = []
    def elsewhere():
        try:
            client.get_model_images(1, limit=1)
        except CivitaiAPIError:
            pass
        other.append(len(asked))
    with client.patiently():
        asked.clear()
        thread = threading.Thread(target=elsewhere)
        thread.start()
        thread.join()
    check('patience is the thread\'s that asked for it, not every thread\'s', other, [4])
    asked.clear()
    waits.clear()
    try:
        client.get_model_images(1, limit=1)
    except CivitaiAPIError:
        pass
    check('and it ends with its block', len(asked), 4)
finally:
    client_module.time.sleep = real_sleep

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
