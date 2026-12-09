"""
Civitai mode's draw (#481): images from all of Civitai, at random by a seed
(model_manager/civitai/random_images.py, and its route's part in
api/gallery.py).

Civitai is replaced by one that answers as it was probed to (2026-12-07):
`ids` takes at most 100, more refused; it answers only the ids it holds,
newest first, at the levels the one sent adds up to (None, Soft, Mature,
X); the public meta comes nested as `{id, meta}` for an image made on its
site. A clock stands in for the time, so the limit is reached by requests.
"""
import os
import sys
import threading

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import json                                              # noqa: E402
from datetime import datetime, timedelta, timezone       # noqa: E402
import webui_stub                                        # noqa: E402
opts = webui_stub.install()

import model_manager.civitai.random_images as ri         # noqa: E402
import model_manager.api.gallery as api_gallery          # noqa: E402
from model_manager.civitai.client import (               # noqa: E402
    CivitaiAPIError, CivitaiAuthError, CivitaiClient, CivitaiRateLimitError, telling)
from model_manager.gallery import switch_counts          # noqa: E402
from model_manager.nsfw import BLOCKED, SFW_MAX, UNKNOWN  # noqa: E402
from model_manager.nsfw import PG, PG13, R, X, XXX, prompt_words  # noqa: E402

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


# A word the bundled list calls explicit, read from it rather than written here.
EXPLICIT = sorted(prompt_words())[0]
CIVITAI_ADDS_UP = {'None': {PG}, 'Soft': {PG, PG13}, 'Mature': {PG, PG13, R}, 'X': {PG, PG13, R, X, XXX},
                   'true': {R, X, XXX}}
NEWEST = 150_000_000
# Upload dates by id: about 107,000 ids a day up to the newest, as Civitai's are.
NEWEST_DATE = datetime(2026, 12, 8, tzinfo=timezone.utc)


def uploaded(i):
    return NEWEST_DATE - timedelta(days=(NEWEST - i) / 107_000)


def stamp(when):
    return when.isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def comfy_graph(prompt):
    """A small run graph, as Civitai's records hold `comfy`: the prompt on the sampler's positive."""
    def node(kind, **inputs):
        return {'class_type': kind, 'inputs': inputs}
    return {'prompt': {
        '5': node('EmptyLatentImage', width=512, height=768, batch_size=1),
        '4': node('CheckpointLoaderSimple', ckpt_name='graph_ck.safetensors'),
        '6': node('CLIPTextEncode', text=prompt, clip=['4', 1]),
        '7': node('CLIPTextEncode', text='blurry', clip=['4', 1]),
        '3': node('KSampler', seed=7, steps=25, cfg=6.5, sampler_name='euler', scheduler='normal', denoise=1.0,
                  model=['4', 0], positive=['6', 0], negative=['7', 0], latent_image=['5', 0]),
        '8': node('VAEDecode', samples=['3', 0], vae=['4', 2]),
        '9': node('SaveImage', images=['8', 0])}}


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


class Civitai:
    """
    Images at `held` ids, each with a level and a prompt as `make` gives them.
    Answers as the probe saw Civitai answer; refuses past `most` requests, so
    a draw that never stops fails a check rather than hanging the suite.
    """

    def __init__(self, held=lambda i: i % 4 != 0, make=None, clock=None, tick=0.2, most=60,
                 extra=None, fail_at=None, rate_at=None, raise_at=None, spend=False, rate_wait=60):
        self.held = held
        # Each request waits its whole turn and its whole limit, then times out.
        self.spend = spend
        self.raise_at = raise_at  # (request number, the error it raises)
        self.fills = []           # (clock, REQUEST_TIMEOUT, turn_timeout, inside once()) at each fill
        self.make = make or (lambda i: {'level': PG, 'prompt': 'a lighthouse at dusk'})
        self.clock = clock
        self.tick = tick
        self.most = most
        self.extra = extra
        self.fail_at = fail_at
        self.rate_at = rate_at
        self.rate_wait = rate_wait    # the Retry-After a 429 gives: seconds, or None
        self.asked = []           # (ids, params) of each image request
        self.newest_asked = 0
        self.inside_once = []     # whether each request came inside once()
        self.timeouts = []        # (REQUEST_TIMEOUT, turn_timeout) at each request
        self.details_asked = []   # (version ids, alone) of each resource fill
        self.depth = 0
        self.turn_timeout = 120.0
        self.REQUEST_TIMEOUT = 30
        self.wait_on_rate_limit = True
        self.on_request = None

    # what the real client offers
    from contextlib import contextmanager

    @contextmanager
    def once(self):
        self.depth += 1
        try:
            yield self
        finally:
            self.depth -= 1

    def close(self):
        pass

    def _seen(self):
        self.inside_once.append(self.depth > 0)
        self.timeouts.append((self.REQUEST_TIMEOUT, self.turn_timeout))
        if self.clock is not None and not self.spend:
            self.clock.now += self.tick
        if self.spend:
            self.clock.now += self.turn_timeout + self.REQUEST_TIMEOUT
            raise CivitaiAPIError('Request timed out')
        if self.on_request:
            self.on_request(len(self.asked))
        if len(self.asked) > self.most:
            raise CivitaiAPIError('the stand-in refuses past %d requests' % self.most)

    def newest_images(self):
        self.newest_asked += 1
        # Civitai's Newest list put an older image first in the probe.
        return [(i, uploaded(i)) for i in [NEWEST - 5] + [NEWEST - k for k in range(20) if k != 5]]

    def image(self, i, with_meta=True):
        made = self.make(i)
        meta = {'prompt': made['prompt'], 'civitaiResources': [{'modelVersionId': 900 + i % 3}]} \
            if made.get('prompt') else None
        if made.get('graph'):
            # Its prompt only in its ComfyUI graph, as Civitai keeps `comfy` (an object).
            meta = {'comfy': comfy_graph(made['graph']), 'steps': 20}
        return {'id': i, 'nsfwLevel': made['level'], 'baseModel': 'SDXL 1.0', 'type': 'image',
                'createdAt': stamp(uploaded(i)),
                'url': 'https://image.civitai.com/x/%d/original=true/%d.jpeg' % (i, i),
                'width': 832, 'height': 1216,
                # Asked by id, its meta one level down - `{id, meta: null}` for an
                # image with none (#488); `meta: null` unless asked withMeta.
                'meta': {'id': i, 'meta': meta} if with_meta else None}

    def get_images_by_ids(self, ids, nsfw='X', base_models=None, media='', with_meta=True):
        self.asked.append((list(ids), {'nsfw': nsfw, 'base_models': base_models, 'media': media,
                                       'with_meta': with_meta}))
        if len(ids) > 100:
            raise CivitaiAPIError('Civitai: too many ids (400)')
        self._seen()
        n = len(self.asked)
        if self.fail_at == n:
            raise CivitaiAPIError('Civitai: Image search is temporarily overloaded (503)')
        if self.rate_at == n:
            refused = CivitaiRateLimitError('Civitai is limiting requests. It asked to wait %s s; tried 1 time.'
                                            % self.rate_wait)
            refused.retry_after = self.rate_wait   # as the client keeps it (client_test checks the client)
            raise refused
        if self.raise_at and self.raise_at[0] == n:
            raise self.raise_at[1]
        allowed = CIVITAI_ADDS_UP[nsfw]
        items = [self.image(i, with_meta) for i in ids if self.held(i)]
        items = [item for item in items if item['nsfwLevel'] in allowed]
        if self.extra is not None:
            items.append(self.image(self.extra))
        items.sort(key=lambda item: -item['id'])
        return CivitaiClient._public_meta_apart(items)

    def resource_details(self, version_ids, alone=True):
        self.details_asked.append((sorted(set(version_ids)), alone))
        self.fills.append((self.clock() if self.clock else None, self.REQUEST_TIMEOUT, self.turn_timeout,
                           self.depth > 0))
        if self.spend and self.clock is not None:
            self.clock.now += self.turn_timeout + self.REQUEST_TIMEOUT
        return {v: {'type': 'Checkpoint', 'name': 'Base %d' % v, 'modelId': v, 'modelVersionName': 'v1'}
                for v in version_ids}


def part(civitai, seed=12345, place=0, count=20, **kw):
    ri.forget_newest()
    return ri.Part(civitai, seed, place, count, clock=civitai.clock or Clock(), **kw)


# ------------------------------------------------------------ the generator
# The minimal standard generator from 12345, worked out apart: x -> 48271 x mod 2^31 - 1.
check('the generator: a fixed seed gives a fixed list',
      [ri.number_at(12345, k) for k in range(6)],
      [595905495, 1558181227, 1498755989, 2021244883, 887213142, 1546689008])
walked = ri.ids_from(777, 0, ri.MODULUS, count=5000)[0]
check('the generator: none twice', len(set(walked)), 5000)
check('a place is reached without walking to it', ri.number_at(777, 4999), walked[4999])
ids, after = ri.ids_from(12345, 0, NEWEST, count=100)
check('a batch: 100 ids, every one at most the newest', (len(ids), max(ids) <= NEWEST), (100, True))
check('a batch: the place goes on past the numbers skipped', after > 100, True)
check('the largest seed draws', len(ri.ids_from(ri.MOST_SEED, 0, NEWEST, 3)[0]), 3)
for bad in (0, ri.MOST_SEED + 1):
    try:
        ri.number_at(bad, 0)
        check('seed %d is refused, so no two seeds share a draw' % bad, False)
    except ValueError:
        pass
check('seeds 1 and the largest start apart', ri.number_at(1, 0) != ri.number_at(ri.MOST_SEED, 0), True)
check('a walk is bounded: a tiny newest id gives fewer ids, not an endless walk',
      len(ri.ids_from(12345, 0, 3, count=100, most=1000)[0]) < 100, True)

# ------------------------------------------------------------ a part with no filter
clock = Clock()
civitai = Civitai(clock=clock)
p = part(civitai, nsfw='all')
p.run()
asked = [i for batch, _ in civitai.asked for i in batch]
check('a part with no filter: at least as many as asked, none of its last batch thrown away',
      20 <= len(p.images) < 20 + 100, True)
check('every image among the ids asked', all(img['id'] in set(asked) for img in p.images), True)
in_order = [i for i in asked if civitai.held(i)][:len(p.images)]
check('in the sequence\'s order, not Civitai\'s', [img['id'] for img in p.images], in_order)
check('never more than 100 ids a request, none above the newest',
      all(len(batch) <= 100 and max(batch) <= NEWEST for batch, _ in civitai.asked), True)
check('each request inside once(): no retries', all(civitai.inside_once), True)
check('each request bounded by what is left of the limit',
      all(rt <= ri.LIMIT_SECONDS and tt <= ri.LIMIT_SECONDS for rt, tt in civitai.timeouts), True)

# The same seed and filters, asked again.
again = Civitai(clock=Clock())
q = part(again, nsfw='all')
q.run()
check('the same seed and filters: the same ids asked', [b for b, _ in again.asked], [b for b, _ in civitai.asked])
check('the same seed and filters: the same images', [img['id'] for img in q.images],
      [img['id'] for img in p.images])

# The next part, from where the first stopped.
nxt = Civitai(clock=Clock())
r = part(nxt, place=p.place, nsfw='all')
r.run()
check('the next part asks no id of the first', set(i for b, _ in nxt.asked for i in b) & set(asked), set())

# An image not asked for.
stray = Civitai(clock=Clock(), extra=NEWEST + 5)
s = part(stray, nsfw='all')
s.run()
check('an image Civitai hands back unasked is not kept', any(img['id'] == NEWEST + 5 for img in s.images), False)

# ------------------------------------------------------------ levels
for mode, sent in (('safe', 'Soft'), ('all', 'X'), ('nsfw', 'X')):
    c = Civitai(clock=Clock())
    part(c, nsfw=mode, count=5).run()
    check('mode %s sends %s' % (mode, sent), c.asked[0][1]['nsfw'], sent)
for picks, sent in (([PG], 'None'), ([PG, PG13], 'Soft'), ([PG, PG13, R], 'Mature'), ([R], 'Mature'),
                    ([PG, X], 'X'), ([X, XXX], 'X')):
    check('picks %s send %s' % (picks, sent), ri.civitai_level('safe', picks), sent)

# Images at every level, a fifth of them PG with an explicit prompt.
def mixed(i):
    if i % 5 == 0:
        return {'level': PG, 'prompt': 'a portrait, %s' % EXPLICIT}
    return {'level': (PG, PG13, R, X, XXX)[i % 5], 'prompt': 'a quiet harbour'}

c = Civitai(clock=Clock(), make=mixed)
p = part(c, nsfw='nsfw', count=30)
p.run()
raised = [img['id'] for img in p.images if img['id'] % 5 == 0]
check('mode NSFW: an image Civitai rates PG whose prompt is explicit is shown, judged X', bool(raised), True)
check('mode NSFW: nothing judged safe shown',
      all(mixed(img['id'])['level'] > PG13 or img['id'] % 5 == 0 for img in p.images), True)

c = Civitai(clock=Clock(), make=mixed)
p = part(c, nsfw='safe', count=20)
p.run()
check('mode Safe: an image rated PG with an explicit prompt is not shown',
      any(img['id'] % 5 == 0 for img in p.images), False)
check('mode Safe: such images are not counted toward the part', len(p.images) >= 20, True)
check('mode Safe: they are counted as hidden', p.hidden_level > 0, True)

c = Civitai(clock=Clock(), make=mixed)
p = part(c, picks=[PG13, XXX], count=20)
p.run()
check('level picks: an image at a level not picked is not shown',
      sorted({mixed(img['id'])['level'] for img in p.images}), [PG13, XXX])
check('level picks send the level that adds up to the highest', c.asked[0][1]['nsfw'], 'X')
try:
    ri.Part(Civitai(), 1, 0, 5, picks=[32])
    check('a pick of Blocked is refused', False)
except ValueError:
    pass

# ------------------------------------------------------------ the prompt switch
half = lambda i: {'level': PG, 'prompt': 'a lighthouse' if i % 2 else ''}
c = Civitai(clock=Clock(), make=half)
p = part(c, count=20, hide_promptless=True)
p.run()
check('prompt switch on: the part asks again until its count is shown', len(p.images) >= 20, True)
check('prompt switch on: every image shown has its prompt, read after resolving',
      all(img['id'] % 2 for img in p.images), True)
check('prompt switch on: the nested meta is read, so prompted images are shown', p.hidden_promptless > 0, True)

# ------------------------------------------------------------ stopping
clock = Clock()
c = Civitai(clock=clock, held=lambda i: False, tick=1.0)
p = ri.Part(c, 12345, 0, 20, clock=clock)
ri.forget_newest()
p.run()
check('a filter matching nothing: it stops at the limit', p.ended, 'limit')
# The draw fills no resources (#481's follow-up): no time is held back from its batches.
check('stopped at the limit, the whole of it spent on batches',
      ri.LIMIT_SECONDS - 1.0 <= clock.now - 1000.0 <= ri.LIMIT_SECONDS + 1.0, True)
check('and says how many it found in how many requests', 'in %d requests' % p.requests in ri.ended_text(p), True)

c = Civitai(clock=Clock(), fail_at=2)
p = part(c, count=500)
p.run()
check('a 503: the part ends, keeping what it found', (p.ended, len(p.images) > 0), ('error', True))
check('a 503: each batch asked once', len(c.asked), 2)

c = Civitai(clock=Clock(), rate_at=2)
p = part(c, count=500)
p.run()
check('a 429 mid-part: the part ends with what it found', (p.ended, len(p.images) > 0), ('rate', True))
check('a 429: said as Civitai limiting requests', 'Civitai is limiting requests' in ri.ended_text(p), True)

# ------------------------------------------------------------ Civitai's wait (#481's follow-up)
clock = Clock()
c = Civitai(clock=clock, rate_at=3, rate_wait=41)
p = part(c, count=500)
p.run()
check('a 429 on the third batch: the first two batches\' images kept, the wait Civitai gave',
      (p.ended, len(p.images) > 0, getattr(p, 'wait', None), getattr(p, 'wait_given', None), p.summary().get('wait')),
      ('rate', True, 41.0, True, 41.0))
check('its place stays before the batch refused: the next part asks that batch again',
      ri.ids_from(p.seed, p.place, NEWEST - 0)[0] if c.asked[2:] else None, c.asked[2][0] if c.asked[2:] else 'none')
check('a 429\'s banner text says no number', ri.ended_text(p), 'Civitai is limiting requests: the draw goes on when it allows.')
asked, newest_asked = len(c.asked), c.newest_asked
clock.now += 10
inside = ri.Part(c, p.seed, p.place, 20, clock=clock)
inside.run()
check('a part asked inside the wait asks Civitai nothing, and answers the time left',
      (inside.ended, getattr(inside, 'wait', None), getattr(inside, 'wait_given', None), len(c.asked) - asked,
       c.newest_asked - newest_asked),
      ('rate', 31.0, True, 0, 0))
clock.now += 30.96
edge = ri.Part(c, p.seed, p.place, 20, clock=clock)
edge.run()
check('40 ms before the wait ends: the time left is said rounded up, never 0',
      (edge.ended, edge.summary().get('wait')), ('rate', 0.1))
clock.now += 0.04
after = ri.Part(Civitai(clock=clock), p.seed, p.place, 20, clock=clock)
after.run()
check('after the wait a part asks again', (after.ended, after.requests > 0), ('', True))
# Two pages refused together: both in flight before either is refused, the
# second's request answered 429 (41 s) while the first's waits for its own,
# which comes after (14 s): the later, shorter wait keeps the longer end.
clock = Clock()
ri.forget_newest()
second = ri.Part(Civitai(clock=clock, rate_at=1, rate_wait=41), 2, 0, 20, clock=clock)
first_civitai = Civitai(clock=clock, rate_at=1, rate_wait=14)
first_civitai.on_request = lambda n: (setattr(clock, 'now', clock.now + 1), second.run())
ri.Part(first_civitai, 1, 0, 20, clock=clock).run()
later = ri.Part(Civitai(clock=clock), 3, 0, 20, clock=clock)
later.run()
check('two 429s together: the longer wait is kept',
      (later.ended, (getattr(later, 'wait', None) or 0) > 30), ('rate', True))
for given, want in ((0, (2.0, True)), (1, (2.0, True)), (None, (60.0, False))):
    q = part(Civitai(clock=Clock(), rate_at=1, rate_wait=given), count=20)
    q.run()
    check('a Retry-After of %s: a wait of %s s, given %s' % (given, want[0], want[1]),
          (getattr(q, 'wait', None), getattr(q, 'wait_given', None)), want)
ri.forget_newest()

stop = threading.Event()
c = Civitai(clock=Clock())
c.on_request = lambda n: stop.set()
p = part(c, count=500)
p.run(stop)
check('the page drops a part: no batch asked after its stop', (p.ended, len(c.asked)), ('stopped', 1))

# ------------------------------------------------------------ the newest id
clock = Clock()
c = Civitai(clock=clock)
ri.forget_newest()
ri.Part(c, 1, 0, 5, clock=clock).run()
ri.Part(c, 2, 0, 5, clock=clock).run()
check('the newest id: asked once, then remembered', c.newest_asked, 1)
clock.now += ri.NEWEST_ID_SECONDS + 1
ri.Part(c, 3, 0, 5, clock=clock).run()
check('the newest id: asked again after an hour', c.newest_asked, 2)

# ------------------------------------------------------------ the status line
said = []
c = Civitai(clock=Clock(), held=lambda i: i % 10 == 0)
with telling(said.append):
    part(c, count=30).run()
check('a line between batches with the count so far',
      any(s['text'].startswith('Drawing: ') and ' of 30 images in ' in s['text'] for s in said), True)

# ------------------------------------------------------------ the limit, kept
clock = Clock()
c = Civitai(clock=clock, spend=True)
ri.forget_newest()
p = ri.Part(c, 12345, 0, 20, clock=clock)
p.run()
check('a slow Civitai: the part ends at the limit, none of it held back',
      (p.ended, abs(clock.now - 1000.0 - ri.LIMIT_SECONDS) < 1e-6), ('error', True))

# ------------------------------------------------------------ what a part asks, and says
c = Civitai(clock=Clock())
p = part(c, count=5)
p.run()
check('the newest id is the highest Civitai lists, not its first', ri._newest['id'], NEWEST)
check('the newest image\'s date is kept with its id', ri._newest['date'], uploaded(NEWEST))
check('"in N requests" counts the batches alone', p.requests, len(c.asked))
c = Civitai(clock=Clock(), raise_at=(1, CivitaiRateLimitError(
    'Civitai was not asked: this request waited 9 s for a turn. Civitai is asked at most 0.5 times a second here.')))
p = part(c, count=5)
p.run()
check('our own limiter refusing a turn is the limit, not Civitai\'s 429', p.ended, 'limit')

def made_part(**kw):
    q = ri.Part(Civitai(), 12345, 0, 5, clock=Clock(), **kw)
    return q

q = made_part()
q.ended, q.error, q.images, q.requests = 'error', 'Request timed out', [{}, {}], 2
check('a failure said in whole sentences', ri.ended_text(q),
      'Civitai did not answer: Request timed out. 2 images in 2 requests were found before it.')
q.ended, q.images = 'limit', []
check('nothing found at the limit: no "scroll down for more"', 'Scroll down' in ri.ended_text(q), False)
c = Civitai(clock=Clock(), raise_at=(1, CivitaiAuthError(401)))
p = part(c, count=5)
p.run()
check('a refused key is said as refused, not as no answer', ri.ended_text(p).startswith('Civitai refused'), True)

# ------------------------------------------------------------ Blocked, Unknown, and the graph
def judged(make, **kw):
    c = Civitai(make=make)
    q = made_part(**kw)
    q.judge(CivitaiClient._public_meta_apart([c.image(i) for i in (1, 2, 3, 4)]))
    return len(q.images)

odd = lambda i: {'level': BLOCKED if i % 2 else UNKNOWN, 'prompt': 'a harbour'}
check('Blocked and Unknown: shown in All and NSFW, as Library mode\'s switch shows them',
      (judged(odd, nsfw='all'), judged(odd, nsfw='nsfw'), judged(odd, nsfw='safe'), judged(odd, picks=[PG])),
      (4, 4, 0, 0))
for level in (PG, PG13, R, X, XXX, BLOCKED, UNKNOWN):
    for mode in ('safe', 'all', 'nsfw'):
        check('the switch\'s rule as gallery.switch_counts has it: level %d, %s' % (level, mode),
              ri.shown(level, mode, None), bool(switch_counts([0], [level <= SFW_MAX], [True], mode, False)[0]))
graphed = lambda i: {'level': PG, 'graph': 'a %s figure' % EXPLICIT}
check('a prompt only in the ComfyUI graph is judged: explicit, hidden in Safe, shown in NSFW',
      (judged(graphed, nsfw='safe'), judged(graphed, nsfw='nsfw')), (0, 4))

# ------------------------------------------------------------ the route's part
def route_part(count=100, stop=None, picks=None, nsfw='all', hook=None, send=None, **kw):
    clk, made = Clock(), []
    def from_settings():
        made.append(Civitai(clock=clk, **kw))
        if hook:
            hook(made[-1])
        return made[-1]
    def no_database():
        raise AssertionError('Civitai mode read the database')
    real = api_gallery.CivitaiClient.from_settings, api_gallery.get_models_db
    api_gallery.CivitaiClient.from_settings = staticmethod(from_settings)
    api_gallery.get_models_db = no_database
    try:
        ri.forget_newest()
        got = api_gallery.draw_part(stop or threading.Event(), 12345, 0, count, nsfw, picks, ['SDXL 1.0'],
                                    ['video'], False, clock=clk, **({'send': send} if send else {}))
    except (AssertionError, TypeError) as e:
        # TypeError: a draw_part that takes no `send` - a check fails, not the suite.
        got = {'error': str(e)}
    finally:
        api_gallery.CivitaiClient.from_settings, api_gallery.get_models_db = real
    return got, (made[0] if made else Civitai()), clk

# 100 shown take two batches or more: a fill per batch would ask twice.
answer, civ, clk = route_part()
check('the route\'s part answers', answer.get('success'), True)
check('it reads nothing of the library: no rating, no hidden mark', 'error' not in answer, True)
images = answer.get('images') or []
check('every image carries its stamped level and readings',
      bool(images) and all('mm_level' in img and 'mm_sampler' in img for img in images), True)
check('every image reaches the page resolved', all('metaPublic' not in img for img in images), True)
check('its resources as Civitai gave them, by version alone',
      bool(images) and all(r.get('type') is None for img in images for r in img['meta'].get('civitaiResources') or []
                           if img.get('meta')), True)
check('the route\'s part took more than one batch', len(civ.asked) > 1, True)
check('the draw asks Civitai for no resource details: Send fills the image it sends',
      civ.details_asked, [])
check('Filters\' base models and one kind of media go to Civitai',
      (civ.asked[0][1]['base_models'], civ.asked[0][1]['media']) if civ.asked else None, (['SDXL 1.0'], 'video'))
check('the answer says where the next part starts', answer.get('draw', {}).get('place', 0) > 0, True)
check('a 429 is not waited out', civ.wait_on_rate_limit, False)
stop = threading.Event()
answer2, civ2, _ = route_part(stop=stop, hook=lambda c: setattr(c, 'on_request', lambda n: stop.set()))
check('a part the page dropped asks Civitai for no resources', (civ2.details_asked, answer2.get('images')), ([], []))
answer3, civ3, _ = route_part(rate_at=1)
check('nothing found at a 429: no failure - the draw goes on after the wait, which the answer says',
      (answer3.get('success'), (answer3.get('draw') or {}).get('ended'), (answer3.get('draw') or {}).get('wait'),
       'limiting requests' in str(answer3.get('ended'))), (True, 'rate', 60.0, True))
answer4, civ4, _ = route_part(rate_at=2)
check('a part ended by a 429 asks no resource fill', (bool(answer4.get('images')), civ4.details_asked), (True, []))
for kw, what in (({'fail_at': 1}, 'no answer'), ({'raise_at': (1, CivitaiAuthError(401))}, 'a refused key')):
    failed, _, _ = route_part(**kw)
    check('nothing found at %s: the part still fails' % what, failed.get('success'), False)
answer5, _, _ = route_part(make=half)
nodata = [img for img in answer5.get('images') or [] if img['id'] % 2 == 0]
check('488. an image Civitai answers `{id, meta: null}` reaches the page with no meta, as its Send reads it',
      (bool(nodata), [img.get('meta') for img in nodata if img.get('meta') is not None]), (True, []))
ri.forget_newest()

# ------------------------------------------------------------ the client's request
sent = []
client = CivitaiClient.__new__(CivitaiClient)
client._request = lambda method, endpoint, params=None, json_body=None: sent.append((endpoint, params)) or {'items': []}
client.get_images_by_ids([3, 1, 2], nsfw='Soft', base_models=['Pony', 'SDXL 1.0'], media='image')
check('the request: the ids comma-joined, limit 100, the level, the meta, each base model, the kind',
      sent[0], ('/images', {'ids': '3,1,2', 'limit': 100, 'nsfw': 'Soft', 'withMeta': 'true',
                             'baseModels': ['Pony', 'SDXL 1.0'], 'type': 'image'}))
sent.clear()
client.get_images_by_ids([5, 6], with_meta=False)
check('a probe\'s request: no withMeta asked', sent[0], ('/images', {'ids': '5,6', 'limit': 100, 'nsfw': 'X'}))
sent.clear()
try:
    client.get_images_by_ids(list(range(1, 102)))
    check('more than 100 ids are refused before asking', False)
except ValueError:
    check('nothing asked for 101 ids', len(sent), 0)

# The page drops the request: the server cancels the task reading the
# lines, as Starlette does on a disconnect, and the work is told to stop.
# A generator read on a worker thread was never closed by a dropped
# request on a real server (tests/work/i481/probe/drop_probe.py).
import asyncio                                            # noqa: E402
from model_manager.civitai.client import tell              # noqa: E402
stopped = []
def work(stop, send):
    tell('Drawing: 3 of 20 images in 1 request')
    stopped.append(stop.wait(5))
    return {'success': True}

async def drop_after_first_line():
    lines = api_gallery.draw_lines(work)
    got = []
    async def read():
        async for line in lines:
            got.append(line)
    task = asyncio.ensure_future(read())
    for _ in range(100):
        if got:
            break
        await asyncio.sleep(0.02)
    task.cancel()
    try:
        await task
    except asyncio.CancelledError:
        pass
    return got

got = asyncio.run(drop_after_first_line())
check('the stream\'s first line is the work\'s status', bool(got) and '"type": "status"' in got[0], True)
for _ in range(50):
    if stopped:
        break
    threading.Event().wait(0.02)
check('a dropped request sets the stop flag its work reads', stopped, [True])

# A part's images as they are found (#481's follow-up): a line of their own
# for each batch that found any, between the status lines and the answer.
def sending(stop, send):
    tell('Drawing: 0 of 20 images in 1 request')
    send({'type': 'images', 'images': [{'id': 1}], 'draw': {'requests': 1}})
    tell('Drawing: 1 of 20 images in 2 requests')
    send({'type': 'images', 'images': [{'id': 2}], 'draw': {'requests': 2}})
    return {'success': True, 'images': []}

async def read_all(work_):
    return [json.loads(line) async for line in api_gallery.draw_lines(work_)]

kinds = [line.get('type') for line in asyncio.run(read_all(sending))]
check('the stream: status lines, the images lines in their place, then the answer',
      kinds, ['status', 'images', 'status', 'images', 'result'])
sent = {}
def changing(stop, send):
    sent['line'] = {'type': 'images', 'images': [{'id': 1}], 'draw': {'requests': 1}}
    send(sent['line'])
    sent['line']['images'].append({'id': 99})      # changed after it was sent
    return {'success': True}
check('a line is its event as it was sent: changed after, the line is not',
      [len(line.get('images', [])) for line in asyncio.run(read_all(changing)) if line.get('type') == 'images'], [1])

def unwritable(stop, send):
    return {'success': True, 'images': [], 'odd': object()}
async def within(seconds, work_):
    try:
        return await asyncio.wait_for(read_all(work_), seconds)
    except asyncio.TimeoutError:
        return [{'type': 'no end in %d s' % seconds}]
    except Exception as e:                                  # noqa: BLE001 - a check fails, not the suite
        return [{'type': 'raised %s' % type(e).__name__}]
ends = asyncio.run(within(3, unwritable))
check('an answer that cannot be a line still ends the stream, as a failure',
      [(line.get('type'), (line.get('result') or {}).get('success')) for line in ends][-1:], [('result', False)])

collected = []
answer5, civ5, _ = route_part(count=200, send=collected.append)
check('a part of three batches tells three images lines, in order, each its batch\'s and the counts so far',
      ([line['draw']['requests'] for line in collected], len(civ5.asked),
       sum(len(line['images']) for line in collected) == (answer5.get('draw') or {}).get('shown')),
      ([1, 2, 3], 3, True))
check('   each line\'s images stamped and resolved, as the answer\'s were',
      bool(collected) and all('mm_level' in img and 'metaPublic' not in img
                              for line in collected for img in line['images']), True)
check('   and the answer holds none of them, its counts the part\'s last',
      (answer5.get('images'), (answer5.get('draw') or {}).get('requests')), ([], 3))
collected = []
stop = threading.Event()
route_part(count=500, stop=stop, send=collected.append,
           hook=lambda c: setattr(c, 'on_request', lambda n: n == 2 and stop.set()))
# Dropped while its second batch is asked: the first batch's line, none after.
check('a part the page dropped: no images line after the stop', len(collected), 1)

# ------------------------------------------------------------ the route itself
try:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from model_manager.api import setup_api
except ImportError:
    TestClient = None
if TestClient is not None:
    opts.model_manager_gallery_tab = True
    web = TestClient((lambda app: (setup_api(app), app)[1])(FastAPI()))
    asked_levels = []
    def from_settings():
        c = Civitai(clock=Clock())
        real_get = c.get_images_by_ids
        def get(ids, nsfw='X', **kw):
            asked_levels.append(nsfw)
            return real_get(ids, nsfw=nsfw, **kw)
        c.get_images_by_ids = get
        return c
    real = api_gallery.CivitaiClient.from_settings
    api_gallery.CivitaiClient.from_settings = staticmethod(from_settings)
    try:
        def draw(**params):
            ri.forget_newest()
            asked_levels.clear()
            got = web.get('/model-manager/gallery/draw', params={'seed': 12345, 'count': 5, **params})
            if got.status_code != 200:
                return got.status_code, None
            last = json.loads(got.text.strip().splitlines()[-1])
            return 200, last.get('result')
        status, result = draw(nsfw_images='safe', levels='4,8')
        check('the route: level picks decide over the mode', (status, asked_levels[:1]), (200, ['X']))
        draw(nsfw_images='safe')
        check('the route: the NSFW mode is sent', asked_levels[:1], ['Soft'])
        draw(nsfw_images='nsfw')
        check('the route: NSFW mode sends X, not the settings\' Safe', asked_levels[:1], ['X'])
        status, result = draw(nsfw_images='safe', levels='1')
        check('the route: PG alone sends None', asked_levels[:1], ['None'])
        check('the route: its answer streams the part', bool(result and result.get('success')), True)
        for params, why in (({'count': 0}, 'a count of 0'), ({'count': 501}, 'a count of 501'),
                            ({'nsfw_images': 'bogus'}, 'an unknown NSFW mode'),
                            ({'seed': ri.MOST_SEED + 1}, 'a seed past the largest'),
                            ({'levels': '32'}, 'the Blocked level')):
            check('the route refuses %s with 400' % why, draw(**params)[0], 400)
    finally:
        api_gallery.CivitaiClient.from_settings = real

# ------------------------------------------------------------ a period (#485)
import model_manager.civitai.period_starts as ps          # noqa: E402
PERIOD_WORK = os.path.join(TESTS, 'work', 'random_images_test')
os.makedirs(PERIOD_WORK, exist_ok=True)
# No shipped dates: the stand-in's are its own. The local dates the suite's.
ps.SHIPPED_PATH = os.path.join(PERIOD_WORK, 'no-shipped.json')
ps.LOCAL_PATH = os.path.join(PERIOD_WORK, 'local.json')


def fresh_starts(kept=None):
    if os.path.exists(ps.LOCAL_PATH):
        os.remove(ps.LOCAL_PATH)
    ps.forget()
    for days, start in (kept or {}).items():
        ps._starts[days] = start


def probes(c):
    return [n for n, (ids, params) in enumerate(c.asked) if not params.get('with_meta', True)]


# The walk under a lowest id: All time's ids for the same seed, those below it out.
LOW = 140_000_000
for seed in (12345, 777, 31337):
    period_ids, after = ri.ids_from(seed, 0, NEWEST, count=100, lowest=LOW)
    all_ids = ri.ids_from(seed, 0, NEWEST, count=10 ** 9, most=after)[0]
    check('a period: seed %d walks All time\'s ids from its start, in their order' % seed,
          (len(period_ids), period_ids), (100, [i for i in all_ids if i >= LOW]))

# A part under a period whose start is kept.
fresh_starts({30: 146_000_000})
c = Civitai(clock=Clock())
p = part(c, count=20, days=30, start_for=ps.start_for)
p.run()
asked_ids = [i for ids, params in c.asked for i in ids]
check('a period: every id a part asks at least the start kept, no probe asked',
      (bool(asked_ids), min(asked_ids) >= 146_000_000, probes(c)), (True, True, []))
check('a period: the answer says the period and its start', (p.summary().get('days'), p.summary().get('lowest')),
      (30, 146_000_000))

# A part with no start kept searches it, inside its time, and keeps it.
fresh_starts()
c = Civitai(clock=Clock())
p = part(c, count=20, days=30, start_for=ps.start_for)
p.run()
found = p.lowest
when = NEWEST_DATE - timedelta(days=30)
check('a period: with no start kept, the part searches it, each probe inside its once()',
      (len(probes(c)) > 0, [c.inside_once[n] for n in probes(c)] == [True] * len(probes(c))), (True, True))
check('a period: the start found within 2 days of the period\'s first moment',
      when - timedelta(days=2) <= uploaded(found) <= when, True)
turns = [c.timeouts[n][1] for n in probes(c)]
check('a period: each probe bounded by what is left of the part\'s time', 
      (len(turns) > 1, all(a > b for a, b in zip(turns, turns[1:])), max(c.timeouts[n][0] for n in probes(c)) <= ri.REQUEST_SECONDS),
      (True, True, True))
check('a period: its probes counted in its requests', p.requests, len(c.asked))
# The points the search read set aside: the start itself is what is kept.
os.remove(ps.LOCAL_PATH)
ps._local = []
c = Civitai(clock=Clock())
q = part(c, count=20, days=30, start_for=ps.start_for)
q.run()
check('a period: the start kept for the next part, which asks no probe', (q.lowest, probes(c)), (found, []))

# Where no start can be had.
fresh_starts()
c = Civitai(clock=Clock(), rate_at=1, rate_wait=30)
p = part(c, count=20, days=30, start_for=ps.start_for)
p.run()
check('a period: a 429 while searching ends the part `rate`, Civitai\'s wait kept for the WebUI',
      (p.ended, p.wait, ri.wait_left(c.clock)[0] > 0), ('rate', 30.0, True))
ri.forget_newest()
fresh_starts()
c = Civitai(clock=Clock(), raise_at=(1, CivitaiRateLimitError(
    'Civitai was not asked: this request waited 7 s for a turn.')))
p = part(c, count=20, days=30, start_for=ps.start_for)
p.run()
check('a period: the time used up before the start is found ends the part `limit`, said so',
      (p.ended, ri.ended_text(p)),
      ('limit', 'Stopped at the 15 s limit before the start of the last ~30 days was found on Civitai: '
                'scroll down to try again.'))

ri.forget_newest()
fresh_starts()
c = Civitai(clock=Clock(), spend=True)
p = part(c, count=20, days=30, start_for=ps.start_for)
p.run()
check('a period: a probe timed out at what was left of the time ends the part `limit`, said so, no start answered',
      (p.ended, ri.ended_text(p).startswith('Stopped at the 15 s limit before the start of the last ~30 days'),
       p.summary().get('lowest')), ('limit', True, None))

# A part waits for a search of its period already running, and asks no probe of its own.
ri.forget_newest()
fresh_starts()
release = threading.Event()
holder = Civitai(clock=Clock())
holder.on_request = lambda n: release.wait(5)
held = {}
searcher = threading.Thread(target=lambda: held.__setitem__('start', ps.start_for(
    30, holder, (NEWEST, uploaded(NEWEST)))))
searcher.start()
while not holder.asked and searcher.is_alive():
    threading.Event().wait(0.01)
threading.Timer(0.3, release.set).start()
c = Civitai(clock=Clock())
p = part(c, count=20, days=30, start_for=ps.start_for)
p.run()
searcher.join(5)
check('a period: a part waits for the search of its period already running, asking no probe',
      (p.lowest, probes(c), p.lowest is not None and p.lowest == held.get('start')), (held.get('start'), [], True))

# The page's stop read before each probe.
ri.forget_newest()
fresh_starts()
stop = threading.Event()
c = Civitai(clock=Clock())
c.on_request = lambda n: stop.set()
p = part(c, count=20, days=30, start_for=ps.start_for)
p.run(stop)
check('a period: the page\'s stop read before each probe', (p.ended, len(probes(c))), ('stopped', 1))


# A start above the newest image: nothing to walk, and the part ends at once.
class Ticking(Clock):
    def __init__(self):
        super().__init__()
        self.reads = 0

    def __call__(self):
        self.reads += 1
        self.now += 0.001
        return self.now


ri.forget_newest()
fresh_starts({30: NEWEST + 1})
tick = Ticking()
c = Civitai(clock=tick)
p = ri.Part(c, 12345, 0, 20, clock=tick, days=30, start_for=ps.start_for)
p.run()
check('a period: a start above the newest image ends the part at once, walking nothing',
      (p.ended, c.asked, tick.reads < 50), ('limit', [], True))

class Undated(Civitai):
    def newest_images(self):
        return [(i, None) for i, _ in super().newest_images()]


fresh_starts()
c = Undated(clock=Clock())
p = part(c, count=20, days=30, start_for=ps.start_for)
p.run()
check('a period: a newest image with no date ends the part `error`, in a sentence of its own',
      (p.ended, ri.ended_text(p), c.asked),
      ('error', "Civitai's newest image came with no date, so the start of the last ~30 days could not be found.",
       []))

# No period: the same ids, in the same batches, as the walk before #485.
def batches_before(seed, n):
    value, out, batch = seed, [], []
    while len(out) < n:
        value = value * ri.MULTIPLIER % ri.MODULUS
        if value <= NEWEST:
            batch.append(value)
            if len(batch) == ri.BATCH:
                out.append(batch)
                batch = []
    return out


for seed in (12345, 777, 31337):
    c = Civitai(clock=Clock())
    p = part(c, seed=seed, count=200)
    p.run()
    asked = [ids for ids, params in c.asked]
    check('no period: seed %d asks the batches it asked before' % seed,
          (p.days, p.lowest, asked), (0, 1, batches_before(seed, len(asked))))

# The limit's words name the period; a turn refused is said as such.
fresh_starts({30: 146_000_000})
c = Civitai(clock=Clock(), tick=1.0, held=lambda i: False)
p = part(c, count=20, days=30, start_for=ps.start_for)
p.run()
check('a period: the limit with none found names the period', (p.ended, ri.ended_text(p).endswith(
    'few images, if any, match these filters in the last ~30 days.')), ('limit', True))
fresh_starts({30: 146_000_000})
c = Civitai(clock=Clock(), tick=1.0, held=lambda i: i % 40 == 0)
p = part(c, count=500, days=30, start_for=ps.start_for)
p.run()
check('a period: the limit with some found names the period',
      (p.ended, 'few images match these filters in the last ~30 days. Scroll down for more.' in ri.ended_text(p)),
      ('limit', True))
c = Civitai(clock=Clock(), tick=1.0, held=lambda i: False)
p = part(c, count=20)
p.run()
check('no period: the limit\'s words as before', ri.ended_text(p).endswith(
    'few images, if any, match these filters.'), True)
c = Civitai(clock=Clock(), raise_at=(2, CivitaiRateLimitError(
    'Civitai was not asked: this request waited 7 s for a turn.')))
p = part(c, count=500)
p.run()
check('a turn refused: said as the time spent waiting for one, not as the filters',
      (p.ended, ri.ended_text(p)),
      ('limit', "Stopped at the 15 s limit waiting for a turn to ask Civitai: the extension's other requests "
                "were using it. Scroll down to try again."))
check('the periods a part takes are those the menu offers', sorted(ri.PERIOD_NAMES), list(ps.PERIODS))

# The route takes `days`.
if TestClient is not None:
    real = api_gallery.CivitaiClient.from_settings
    api_gallery.CivitaiClient.from_settings = staticmethod(lambda: Civitai(clock=Clock()))
    try:
        fresh_starts({30: 146_000_000})
        ri.forget_newest()
        bad = web.get('/model-manager/gallery/draw', params={'seed': 12345, 'count': 5, 'days': 5})
        check('the route: days=5 refused with 400, naming the days it takes',
              (bad.status_code, '30, 91, 182, 365, 548, 730' in bad.text), (400, True))
        check('the route: days=abc refused with 422',
              web.get('/model-manager/gallery/draw', params={'seed': 12345, 'count': 5, 'days': 'abc'}).status_code,
              422)
        got = web.get('/model-manager/gallery/draw', params={'seed': 12345, 'count': 5, 'days': 30})
        result = json.loads(got.text.strip().splitlines()[-1]).get('result') or {}
        check('the route: days=30 reaches the part', ((result.get('draw') or {}).get('days'),
                                                     (result.get('draw') or {}).get('lowest')), (30, 146_000_000))
    finally:
        api_gallery.CivitaiClient.from_settings = real
fresh_starts()
ri.forget_newest()

if fails:
    print('FAIL %d check(s):' % len(fails))
    for f in fails:
        print(' - ' + f)
    sys.exit(1)
print('All checks passed')
