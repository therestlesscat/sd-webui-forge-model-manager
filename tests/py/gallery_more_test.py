"""
Load more from Civitai (#502), the server's half: at the end of what a
`version:` or `model:` search finds in the Civitai Images tab, one press
fetches more images of each version searched that has more, stores them and
hands the page the tiles its level shows of them.

Which versions those are; how many images each is asked for (the setting
Civitai images per page); which goes first; what a press counts and draws;
and how it ends - Civitai's rate limit, a refused key, one version that
fails, the page gone. Civitai is a stand-in connection under the client's own
request code, so a 429 or a 403 is read as it is from Civitai.

Through the HTTP endpoints, so that on the code before the route every check
fails rather than the suite stopping at an import.
"""
import asyncio
import json
import os
import sys
import threading
import types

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
import model_manager.api.gallery as api_gallery          # noqa: E402
import model_manager.api.images as images_api            # noqa: E402
import model_manager.civitai.client as civitai           # noqa: E402
import model_manager.console as console                  # noqa: E402
import model_manager.db.database as dbmod                # noqa: E402
from model_manager.api import setup_api                  # noqa: E402

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, facts = fixtures.build(os.path.join(TESTS, 'work', 'gallery_more'))
dbmod._db_instance = db
opts.model_manager_gallery_tab = True
opts.model_manager_gallery_hide_nsfw = False
app = FastAPI()
setup_api(app)
web = TestClient(app, raise_server_exceptions=False)

# ------------------------------------------------------------ the library
# One model, MODEL, of three versions with a file - A, B, C - and one, NO_FILE, with none.
A, B, C = sorted(facts['version_ids'][:3])
MODEL, NO_FILE = 777, 987654
SEARCH = 'model:%d' % MODEL
with db._cursor() as cursor:
    for table in ('image_galleries', 'images', 'image_records', 'image_resources', 'image_prompts'):
        cursor.execute(f'DELETE FROM {table}')
    cursor.execute("INSERT OR IGNORE INTO models (id, name) VALUES (?, 'Aurora')", (MODEL,))
    cursor.execute('UPDATE versions SET model_id = ? WHERE id IN (?, ?, ?)', (MODEL, A, B, C))
    cursor.execute("INSERT INTO versions (id, model_id, next_images_cursor) VALUES (?, ?, 'n1')", (NO_FILE, MODEL))


def image(image_id, level=1, day=1, uses=None, word='cat'):
    meta = {'prompt': '%s %d' % (word, image_id), 'steps': 20}
    if uses:
        meta['civitaiResources'] = [{'type': 'lora', 'name': 'L', 'modelId': 5, 'modelVersionName': 'v',
                                     'modelVersionId': uses}]
    return {'id': image_id, 'url': 'https://image.civitai.com/x/%d.jpeg' % image_id, 'width': 512, 'height': 768,
            'browsingLevel': level, 'createdAt': '2026-01-%02dT12:00:00.000Z' % day, 'meta': meta}


def library(**states):
    """The galleries emptied, and each version's cursor and date: a=('a1', '2026-01-01 00:00:00'); left out, at its end."""
    for version in (A, B, C):
        db.clear_version_images(version)
    with db._cursor() as cursor:
        for name, version in (('a', A), ('b', B), ('c', C)):
            cursor.execute('UPDATE versions SET next_images_cursor = ?, images_sync_last_date = ? WHERE id = ?',
                           (*states.get(name, (None, '2026-06-01 00:00:00')), version))


# ------------------------------------------------------------ Civitai
class Reply:
    def __init__(self, status, body=None, headers=None):
        self.status_code, self._body, self.headers = status, body, headers or {}

    def json(self):
        return self._body

    def raise_for_status(self):
        pass


class Turns:
    """No wait for a turn at Civitai's rate."""
    tokens_per_second = 6

    def wait_time(self):
        return 0

    def acquire(self, timeout=None):
        return True


plan, asked, slept, clients, closed = {}, [], [], [], []
lookups = [Reply(200, {'items': []})]          # what a lookup of the images' resources answers, the last again


def request(method, url, params=None, timeout=None, **_):
    if not url.endswith('/images'):
        return lookups[-1]
    key = (int(params['modelVersionId']), params.get('cursor'))
    asked.append((*key, params['limit']))
    answer = plan.get(key, ([], None))
    if callable(answer):
        answer = answer()
    if isinstance(answer, Reply):
        return answer
    return Reply(200, {'items': answer[0], 'metadata': {'nextCursor': answer[1]}})


def from_settings():
    made = civitai.CivitaiClient('a-key')
    made.rate_limiter = Turns()
    made.session.request = request
    made.session.close = lambda: closed.append(len(asked))      # after how many requests
    clients.append(made)
    return made


civitai.CivitaiClient.from_settings = staticmethod(from_settings)
# The client's waits are noted, not waited.
civitai.time = types.SimpleNamespace(**{**vars(civitai.time), 'sleep': slept.append})


def browse(**params):
    answer = web.get('/model-manager/gallery/browse', params=params)
    return answer.json() if answer.status_code == 200 else {'status': answer.status_code}


def press(answers, **fields):
    """A press, over what Civitai then answers: its lines of images, its version lines, its answer."""
    plan.clear()
    plan.update(answers)
    asked.clear()
    slept.clear()
    reply = web.post('/model-manager/gallery/more', data={'search': SEARCH, **fields})
    if reply.status_code != 200 or 'ndjson' not in reply.headers.get('content-type', ''):
        return [], [], {'status': reply.status_code}
    lines = [json.loads(line) for line in reply.text.splitlines()]
    return ([line for line in lines if line['type'] == 'images'], [line for line in lines if line['type'] == 'version'],
            lines[-1].get('result') or {})


last_said = lambda words: any(words in line['text'] for line in console.since(0)[0][-8:])
tile_ids = lambda lines: [[tile['image']['id'] for tile in line.get('tiles', [])] for line in lines]
stored = lambda version: sorted(db.get_image_ids(version))
cursor_of = lambda version: db.get_version_by_id(version)['next_images_cursor']
OLD, NEW = '2026-01-01 00:00:00', '2026-02-01 00:00:00'

# ------------------------------------------------------------ which versions have more
library(a=('a1', OLD), b=(None, None))
db.store_images(A, 1, [image(1000), image(1001, day=2)])
count = lambda **params: browse(**params).get('on_civitai')
check('502. version: of a version with a cursor, of one no sync looked at, of one at its end: 1, 1 and 0 have more',
      [count(search='version:%d' % v) for v in (A, B, C)], [1, 1, 0])
check('502. model: counts each version with a file that has more; the one with no file is not counted',
      count(search=SEARCH), 2)
check('502. version: of a version with no file: none', count(search='version:%d' % NO_FILE), 0)
check('502. several ids, and both keys: the versions of either', (count(search='version:%d,%d' % (A, B)),
      count(search='version:%d model:%d' % (A, MODEL)), count(search='version:%d model:1' % A)), (2, 2, 1))
check('502. words alone, no search, or image: beside the key: none',
      (count(search='cat'), count(), count(search=SEARCH + ' image:1000')), (0, 0, 0))
check('502. said on a grid of groups, and inside a group', (count(search=SEARCH, group='day'),
      count(search=SEARCH, group='day', in_group='v2026-01-01')), (2, 2))

# ------------------------------------------------------------ a press over two versions
library(a=('a1', NEW), b=('b1', OLD))
db.store_images(A, 1, [image(1000)])
made = len(clients)
images, versions, answer = press({(A, 'a1'): ([image(1100), image(1101)], 'a2'), (B, 'b1'): ([image(2100)], None)})
check('502. each version asked once, from its own cursor; the one asked longest ago first',
      asked, [(B, 'b1', 100), (A, 'a1', 100)])
check('502. each stored in its own gallery, its cursor moved on',
      (stored(A), stored(B), cursor_of(A), cursor_of(B)), ([1000, 1100, 1101], [2100], 'a2', None))
check('502. a line as each version\'s turn comes', [(v['number'], v['of']) for v in versions], [(1, 2), (2, 2)])
check('502. a line for each batch: its tiles, the counts so far, and how many versions have more',
      [(sorted(ids), line['came'], line['shown'], line['on_civitai']) for ids, line in zip(tile_ids(images), images)],
      [([2100], 1, 1, 1), ([1100, 1101], 3, 3, 1)])
check('502. with what the banner and the path count', [(line['state']['total'], line['scope']) for line in images],
      [(2, {'count': 2}), (4, {'count': 4})])
check('502. each tile as the grid\'s own: judged, with its model and version',
      [('mm_level' in t['image'], t['version']['id'], t['model']['id']) for line in images for t in line['tiles']],
      [(True, B, MODEL), (True, A, MODEL), (True, A, MODEL)])
check('502. the answer: what came, what shows, nothing failed, one with more',
      {k: answer.get(k) for k in ('success', 'came', 'shown', 'failed', 'ended', 'on_civitai')},
      {'success': True, 'came': 3, 'shown': 3, 'failed': [], 'ended': '', 'on_civitai': 1})
check('502. one client for the whole press, closed once, at its end', (len(clients) - made, closed[made:]), (1, [2]))

# Dates that tie to the second: by id. One never asked for comes before any date.
library(a=('a1', OLD), b=('b1', OLD), c=('c1', None))
press({})
check('502. never asked for, then the dates that tie by id', [v for v, _, _ in asked], [C, A, B])

# ------------------------------------------------------------ how many images
for size, batches in ((20, [20]), (100, [100]), (200, [100, 100]), (130, [100, 30])):
    opts.model_manager_mm_images_per_page = size
    library(a=('a1', OLD), b=('b1', NEW))
    answers = {(v, '%s%d' % (n, i)): ([image(v * 10000 + i)], '%s%d' % (n, i + 1)) for v, n in ((A, 'a'), (B, 'b'))
               for i in range(1, 4)}
    images, _, answer = press(answers)
    check('502. Civitai images per page at %d: each version asked for %s' % (size, batches),
          ([limit for v, _, limit in asked if v == A], [limit for v, _, limit in asked if v == B], answer.get('came')),
          (batches, batches, 2 * len(batches)))
library(a=('a1', OLD))
opts.model_manager_mm_images_per_page = 200
press({(A, 'a1'): ([image(1100)], None)})
check('502. at 200, a version that ends with its first 100 is not asked again', asked, [(A, 'a1', 100)])
opts.model_manager_mm_images_per_page = 100

# ------------------------------------------------------------ what it draws, and in what order
library(a=('a1', OLD))
days = [10, 13, 4, 7, 22, 1, 16, 19]
eight = {(A, 'a1'): ([image(1200 + n, day=day) for n, day in enumerate(days)], 'a2')}
images, _, _ = press(eight, order='newest')
check('502. the tiles in the tab\'s order: Newest first',
      [[int(t['image']['createdAt'][8:10]) for t in line['tiles']] for line in images], [sorted(days, reverse=True)])
library(a=('a1', OLD))
images, _, _ = press(eight)
seed = browse().get('seed') or 0
score = lambda i: (((i | seed) - (i & seed)) * 2654435761) % 4294967296
check('502. and the seed\'s, where none is picked', tile_ids(images), [sorted(range(1200, 1208), key=score)])

def left_out(label, batch, shown, **fields):
    library(a=('a1', OLD))
    images, _, answer = press({(A, 'a1'): (batch, 'a2')}, **fields)
    check('502. ' + label, (tile_ids(images), answer.get('came'), answer.get('shown'), stored(A)),
          ([shown], len(batch), len(shown), sorted(i['id'] for i in batch)))

two = [image(1300, level=1), image(1301, level=16)]
left_out('Safe: an explicit image is stored and counted, and not drawn', two, [1300], nsfw_images='safe')
left_out('NSFW: the safe one is not', two, [1301], nsfw_images='nsfw')
left_out('the level picks decide over the mode', two, [1301], nsfw_images='safe', levels='16')
left_out('Filters: videos alone', two, [], media='["video"]')
left_out('Filters: a base model none of them is of', two, [], base_models='["None such"]')
left_out('Filters: a type none of them is', two, [], types='["None such"]')
left_out('Filters: a commercial use their model does not give', two, [], commercial='["SellMerge"]')
left_out('Filters: another model picked', two, [], model_ids='[1]')
left_out('a word beside the key', [image(1310, word='castle'), image(1311)], [1310], search=SEARCH + ' castle')
left_out('an opened group: the other day\'s image is left to its own group', [image(1320, day=3), image(1321, day=4)],
         [1320], group='day', in_group='v2026-01-03')
left_out('two groupings deep: the other size goes to its own group',
         [image(1322, day=3), {**image(1323, day=3), 'width': 640}], [1322],
         group='day>size', in_group='v2026-01-03', in_subgroup='v512×768')
db.hide_image(1331, True)
left_out('an image you hid', [image(1330), image(1331)], [1330])
left_out('Hidden picked: that one alone', [image(1330), image(1331)], [1331], mine_hidden='1')
library(a=('a1', OLD))
images, _, _ = press({(A, 'a1'): (two, 'a2')}, levels='1')
check('502. the level picks: the banner\'s counts are those the grid answers',
      [line['state'] for line in images], [browse(search=SEARCH, levels='1').get('state', 'none')])

library(a=('a1', OLD))
db.store_images(A, 1, [image(1000, day=2)])
images, _, answer = press({(A, 'a1'): ([image(1340, day=2), image(1341, day=5)], 'a2')}, group='day')
check('502. on a grid of groups: no tile, what came and what its groups show counted',
      ([('tiles' in line, line['came'], line['shown']) for line in images], answer.get('shown')), ([(False, 2, 2)], 2))
check('502. and the groups asked again hold them',
      sorted((t['group']['key'], t['group']['count']) for t in browse(search=SEARCH, group='day').get('tiles', [])),
      [('v2026-01-02', 2), ('v2026-01-05', 1)])

# In two of the versions' galleries; and one the grid has already, through its resources.
library(a=('a1', OLD), b=('b1', NEW))
images, _, answer = press({(A, 'a1'): ([image(1400), image(1401)], None), (B, 'b1'): ([image(1401), image(2400)], None)})
check('502. an image in two of the versions\' galleries is counted once', (answer.get('came'), answer.get('shown')), (3, 3))
library(a=('a1', OLD), b=(None, NEW))
db.store_images(B, 1, [image(2410, uses=A)])
only_a = 'version:%d' % A
in_grid = [t['image']['id'] for t in browse(search=only_a).get('tiles', [])]
images, _, answer = press({(A, 'a1'): ([image(2410, uses=A), image(1410)], None)}, search=only_a)
check('502. one found already through its resources came too: its tile is sent, for the page to pass over',
      (in_grid, sorted(sum(tile_ids(images), [])), answer.get('came')), ([2410], [1410, 2410], 2))

# ------------------------------------------------------------ how it ends
limited = lambda **headers: Reply(429, {'error': 'Too many'}, {k.replace('_', '-'): v for k, v in headers.items()})
def three():
    library(a=('a1', '2026-01-01 00:00:00'), b=('b1', '2026-01-02 00:00:00'), c=('c1', '2026-01-03 00:00:00'))

three()
images, _, answer = press({(A, 'a1'): ([image(1500)], 'a2'), (B, 'b1'): limited(Retry_After='36')})
check('502. a 429 at the second version ends the press with Civitai\'s wait, which nothing sits out',
      (answer.get('ended'), answer.get('wait'), slept, [v for v, _, _ in asked]), ('rate', 36, [], [A, B]))
check('502. and the console says why', last_said('%d failed: Civitai is limiting requests' % B), True)
check('502. what came before it is stored and drawn', (tile_ids(images), stored(A), answer.get('came')), ([[1500]], [1500], 1))
press({(v, c): ([], None) for v, c in ((A, 'a2'), (B, 'b1'), (C, 'c1'))})
check('502. the next press starts with the versions it did not reach', [v for v, _, _ in asked], [B, C, A])
three()
_, _, answer = press({(A, 'a1'): limited()})
check('502. a 429 that names no time says none', (answer.get('ended'), answer.get('wait', 'no key')), ('rate', None))

three()
_, _, answer = press({(A, 'a1'): Reply(401)})
check('502. a refused key ends the press, saying so',
      (answer.get('ended'), answer.get('error'), len(asked)), ('refused', 'Civitai refused the API key', 1))
for name, reply, why in (('refused with 403', Reply(403), 'Civitai refused the request (403)'),
                         ('failing after its retries', Reply(503, {'error': 'Image search is overloaded'}),
                          'Civitai: Image search is overloaded (503)')):
    three()
    _, _, answer = press({(A, 'a1'): reply, (B, 'b1'): ([image(2500)], None), (C, 'c1'): ([image(3500)], None)})
    check('502. one version %s is passed over, and said; the others are loaded' % name,
          (answer.get('failed'), answer.get('came'), answer.get('ended')), ([why], 2, ''))
    check('502.    and in the console', last_said('%d failed: %s' % (A, why)), True)

# The limit met only as the images' resources are asked for, which lists them by version alone.
three()
lookups.append(limited(Retry_After='36'))
unnamed = {**image(1550), 'meta': {'prompt': 'cat', 'civitaiResources': [{'modelVersionId': 4242}]}}
_, _, answer = press({(A, 'a1'): ([unnamed], None), (B, 'b1'): ([image(2550)], None)})
check('502. a 429 at the resources\' names alone: the press goes on',
      (answer.get('ended'), answer.get('came'), [v for v, _, _ in asked], slept), ('', 2, [A, B, C], []))
lookups.pop()

# Only images already stored: nothing came, and the cursor has moved on.
library(a=(None, None))
db.store_images(A, 1, [image(1600)])
answers = {(A, None): ([image(1600)], 'p1'), **{(A, 'p%d' % n): ([image(1600)], 'p%d' % (n + 1)) for n in range(1, 9)}}
images, _, answer = press(answers)
check('502. only images already stored: none came, more are left, the next press goes on from there',
      (answer.get('came'), answer.get('on_civitai'), tile_ids(images), cursor_of(A)),
      (0, 1, [[]], 'p%d' % images_api.LOAD_MORE_BATCHES))

# The page drops the request while the first version is asked; at 200 images, its second 100 is not asked either.
three()
opts.model_manager_mm_images_per_page = 200
held, let_go = threading.Event(), threading.Event()
def slow():
    held.set()
    let_go.wait(5)
    return [image(1700)], 'a2'
plan.clear()
plan.update({(A, 'a1'): slow, (B, 'b1'): ([image(2700)], None), (C, 'c1'): ([image(3700)], None)})
asked.clear()
ended = []
work = getattr(api_gallery, 'more_from_civitai', None)

async def drop():
    def run(stop, send):
        try:
            return work(stop, send, db, 'all', search=SEARCH)
        finally:
            ended.append(True)
    reading = asyncio.ensure_future(read(api_gallery.draw_lines(run)))
    for _ in range(300):
        if held.is_set() or ended:
            break
        await asyncio.sleep(0.01)
    reading.cancel()
    try:
        await reading
    except asyncio.CancelledError:
        pass

async def read(lines):
    async for _ in lines:
        pass

if work:
    asyncio.run(drop())
    let_go.set()
    for _ in range(300):
        if ended:
            break
        threading.Event().wait(0.01)
check('502. the page gone: the batch being fetched is stored, no other is asked',
      ([(v, c) for v, c, _ in asked], stored(A)), ([(A, 'a1')], [1700]))

# The setting changed while a press runs: it keeps the number it started with.
library(a=('a1', OLD), b=('b1', NEW))
opts.model_manager_mm_images_per_page = 20
def changed():
    opts.model_manager_mm_images_per_page = 60
    return [image(1710)], None
press({(A, 'a1'): changed, (B, 'b1'): ([image(2710)], None)})
check('502. the setting changed in the middle of a press: the next press goes by it', [n for _, _, n in asked], [20, 20])
opts.model_manager_mm_images_per_page = 100

# A failure of the press itself is named as its own in the console.
real = getattr(api_gallery, 'more_from_civitai', None)
def broken(*args, **kwargs):
    raise RuntimeError('broken')
api_gallery.more_from_civitai = broken
_, _, answer = press({})
check('502. a press that fails whole answers so, and the console names it',
      (answer.get('success'), last_said('Load more from Civitai: broken')), (False, True))
api_gallery.more_from_civitai = real

# ------------------------------------------------------------ what it is asked with
status = lambda **fields: web.post('/model-manager/gallery/more', data={'search': SEARCH, **fields}).status_code
check('502. a level, an order, a mode or a filter there is none of: refused',
      [status(levels='3'), status(order='best'), status(nsfw_images='bogus'), status(media='["sound"]')], [400] * 4)
opts.model_manager_gallery_tab = False
check('502. the tab off: refused', status(), 403)
opts.model_manager_gallery_tab = True

# ------------------------------------------------------------ guard: the Model Manager's Load More
library(a=('a1', OLD))
answers = iter([limited(Retry_After='36'), ([image(1800)], 'a2')])
plan.clear()
plan[(A, 'a1')] = lambda: next(answers)
asked.clear()
slept.clear()
try:
    brought = images_api.download_more(db, db.get_version_by_id(A))
except civitai.CivitaiAPIError as e:
    brought = {'downloaded_count': str(e)}
check('guard. Load More still sits out a 429 and asks again, 100 images, with a client of its own',
      (slept, [limit for _, _, limit in asked], brought['downloaded_count'], cursor_of(A)), ([36], [100, 100], 1, 'a2'))

if fails:
    print('%d FAILED' % len(fails))
    for f in fails:
        print(' FAIL ' + f)
    sys.exit(1)
print('All checks passed')
