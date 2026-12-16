"""
Starting, watching and cancelling the long jobs.

A sync runs on a background thread, and there is at most one
(model_manager.jobs) - so the interesting behaviour is what a second request
gets while the first is still running, what progress says before anything has
been started, and what a job that raises leaves behind.

The services themselves are stubbed and made to block on an event, so "already
in progress" is tested deterministically rather than by racing a real sync.
The estimate endpoint is not stubbed: it runs against the fixture library,
because its numbers are the point of it.
"""
import os
import sys
import threading
import time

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
import model_manager.api.jobs as jobs                    # noqa: E402
from model_manager.api import setup_api                  # noqa: E402
from model_manager.jobs import jobs as registry          # noqa: E402
from model_manager.sync_service import SyncProgress      # noqa: E402

WORK = os.path.join(TESTS, 'work', 'jobs_api')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, facts = fixtures.build(WORK)
dbmod._db_instance = db

app = FastAPI()
setup_api(app)
client = TestClient(app)


def post(url, params=None, **data):
    r = client.post(url, data=data, params=params)
    return r.status_code, r.json()


def get(url, **params):
    r = client.get(url, params=params)
    return r.status_code, r.json()


# ---------------------------------------------------------------- stub services
class Job:
    """A sync that does whatever the test told it to."""

    hold = None          # an Event to wait on, so the job stays "running"
    raises = None
    processed = 0
    asked = []

    def __init__(self):
        self.progress = SyncProgress()
        self.cancelled = False

    def _run(self, name, kwargs):
        Job.asked.append((name, kwargs))
        if Job.hold is not None:
            Job.hold.wait(5)
        self.progress.processed = Job.processed
        if Job.raises is not None:
            raise Job.raises
        self.progress.is_complete = True     # as a service's own run does
        return self.progress

    def sync_all(self, **kwargs):
        return self._run('sync_all', kwargs)

    def sync_metadata(self, **kwargs):
        return self._run('sync_metadata', kwargs)

    def cancel(self):
        self.cancelled = True


jobs.SyncService = Job


def reset(hold=False, raises=None, processed=0):
    """Forget any job, and say how the next one should behave."""
    registry.reset()
    Job.asked = []
    Job.raises = raises
    Job.processed = processed
    Job.hold = threading.Event() if hold else None
    return Job.hold


def finished():
    """Wait for whichever job is running to end."""
    registry.join(5)


# ------------------------------------------------------- nothing started yet
reset()
status, body = get('/model-manager/sync/progress')
check('progress before any sync is None', (status, body['progress']), (200, None))
check('and says so', body['message'], 'No sync in progress')

status, body = post('/model-manager/sync/cancel')
check('cancelling nothing is refused', (status, body['success']), (200, False))
check('saying why', body['error'], 'No sync in progress')


# --------------------------------------------------------------- a full sync
reset()
status, body = post('/model-manager/sync')
finished()
check('a sync starts', (status, body['success']), (200, True))
check('and says so', body['message'], 'Sync started')
name, asked = Job.asked[0]
check('it is the hashing sync that runs', name, 'sync_all')
check('over everything by default: it names no files', 'model_paths' in asked, False)
check('without forcing', asked['force'], False)
check('and targeting all of them', asked['targets'], 'all')
check('its walk reading headers only for new or changed files, and moving nothing',
      (asked['reread_headers'], asked['move_misplaced']), (False, False))
check('and keeping the files it cannot see (#389)', asked.get('forget_unseen'), False)

reset()
post('/model-manager/sync', reread_headers='true', move_misplaced='true', forget_unseen='true')
finished()
check('the Files section\'s boxes reach the sync',
      (Job.asked[0][1]['reread_headers'], Job.asked[0][1]['move_misplaced'], Job.asked[0][1].get('forget_unseen')),
      (True, True, True))

for spelling in ('true', 'True', '1', 'yes'):
    reset()
    post('/model-manager/sync', force=spelling)
    finished()
    check('%r is a yes' % spelling, Job.asked[0][1]['force'], True)

for spelling in ('false', 'no', '', 'nonsense'):
    reset()
    post('/model-manager/sync', force=spelling)
    finished()
    check('%r is not' % spelling, Job.asked[0][1]['force'], False)

for targets in ('identified', 'unidentified'):
    reset()
    post('/model-manager/sync', targets=targets)
    finished()
    check('choosing %s narrows the set' % targets, Job.asked[0][1]['targets'], targets)
    check('and forces, since choosing a set is the point',
          Job.asked[0][1]['force'], True)

reset()
post('/model-manager/sync', targets='something-else')
finished()
check('a set nobody offers falls back to all', Job.asked[0][1]['targets'], 'all')
check('and does not force', Job.asked[0][1]['force'], False)

# A page loaded before #355 names files by path, comma-joined: cut at a
# comma in a name. Ignored, its scoped sync would run over every file.
OLD_PAGE = (400, {'success': False, 'error': 'This page is older than the extension: reload it.'})
reset()
check('a sync naming files by path is refused, saying to reload',
      post('/model-manager/sync', paths='a.safetensors,b.safetensors'), OLD_PAGE)
check('and nothing runs', Job.asked, [])

# --------------------------------------------------------- one sync at a time
hold = reset(hold=True)
post('/model-manager/sync')
status, body = post('/model-manager/sync')
check('a second sync is refused while one runs', status, 409)
check('saying which', body['error'], 'Sync already in progress')

status, body = get('/model-manager/sync/progress')
check('progress comes from the running service', body['progress'] is not None, True)

status, body = post('/model-manager/sync/cancel')
check('cancelling reaches it', (status, body['success']), (200, True))
check('and it was asked to stop', registry.service('sync').cancelled, True)
hold.set()
finished()

status, body = post('/model-manager/sync')
check('and once it has finished, another can start', status, 200)
finished()

# ------------------------------------------------------- a sync that blows up
# Asked of the endpoint, as the page asks it. The error used to go into a
# record the endpoint never read: the page showed the sync running for ever.
reset(raises=RuntimeError('sync exploded'), processed=3)
post('/model-manager/sync')
finished()
p = get('/model-manager/sync/progress')[1]['progress']
check('a sync that raises is reported finished', p['is_complete'], True)
check('carrying the error where the page shows it - a count, and the message',
      (p['errors'], p['error_messages']), (1, ['sync exploded']))
check('and what it had done before', p['processed'], 3)

# ------------------------------------------------------------ a metadata sync
reset()
status, body = post('/model-manager/sync/metadata')
finished()
check('the metadata sync starts', (status, body['success']), (200, True))
check('and says so', body['message'], 'Metadata sync started')
name, asked = Job.asked[0]
check('it is the no-hashing sync that runs', name, 'sync_metadata')
check('images are left out by default', asked['include_images'], False)
check('with no staleness window', asked['synced_before'], None)
check('its walk reading headers only for new or changed files, and moving nothing',
      (asked['reread_headers'], asked['move_misplaced']), (False, False))
check('and keeping the files it cannot see (#389)', asked.get('forget_unseen'), False)

reset()
post('/model-manager/sync/metadata', reread_headers='true', move_misplaced='true', forget_unseen='true')
finished()
check('the Files section\'s boxes reach the metadata sync too',
      (Job.asked[0][1]['reread_headers'], Job.asked[0][1]['move_misplaced'], Job.asked[0][1].get('forget_unseen')),
      (True, True, True))

reset()
# A page from before 0.94.1 still sends include_prompts: nothing reads it,
# and the sync starts as asked (#459).
status, body = post('/model-manager/sync/metadata', include_images='true',
                    include_prompts='true')
finished()
check('asking for images gets them', Job.asked[0][1]['include_images'], True)
check('and the message says so', body['message'], 'Metadata sync started (with images)')
check('459. an include_prompts from an older page starts the sync all the same, and reaches nothing',
      (status, 'include_prompts' in Job.asked[0][1]), (200, False))

reset()
post('/model-manager/sync/metadata', stale_days=7)
finished()
check('a staleness window becomes a cutoff', bool(Job.asked[0][1]['synced_before']), True)

reset()
check('466. Downloaded in, sent by a page from before it went, is refused: ignored, it would sync every model',
      post('/model-manager/sync/metadata', downloaded_days=7), OLD_PAGE)
check('466.     and nothing runs', Job.asked, [])
check('466.     while its 0, which that page sends with every other choice, is no refusal',
      post('/model-manager/sync/metadata', downloaded_days=0)[0], 200)
finished()

# "These results" (#355): the page sends the grid's filters, in the address
# as the grid is asked, and the server finds the files - one whose path holds
# a comma among them, which a comma-joined list cut in two.
import sqlite3                                           # noqa: E402
LORA = facts['lora_ids'][0]
lora_path = [path for path in facts['linked_paths'] if '_%d_' % LORA in path][0]
comma_path = lora_path.replace('.safetensors', ', v2.safetensors')
os.rename(lora_path, comma_path)
with sqlite3.connect(facts['db_path']) as raw:
    raw.execute("UPDATE files SET file_path = ? WHERE file_path = ?", (comma_path, lora_path))
FILTERS = {'search': 'Model %d' % LORA, 'type': '', 'sort_by': 'name'}
results = [comma_path]

reset()
status, body = post('/model-manager/sync/metadata', params=FILTERS, scope='results')
finished()
check('a sync of these results starts', (status, body['success']), (200, True))
check('over exactly the files the filters select, the comma path whole',
      Job.asked[0][1]['model_paths'], results)

reset()
post('/model-manager/sync/metadata', params=FILTERS, scope='new')
finished()
check('466. Never synced refreshes no model: handed no file, whatever the filters', Job.asked[0][1]['model_paths'], [])

reset()
post('/model-manager/sync/metadata', params={'search': 'no such model'}, scope='results')
finished()
check('results that select nothing sync nothing, not every file',
      Job.asked[0][1]['model_paths'], [])

reset()
post('/model-manager/sync/metadata', params=FILTERS)
finished()
check('the filters alone, without the scope, leave every file', Job.asked[0][1]['model_paths'], None)

reset()
check('a metadata sync naming files by path is refused, saying to reload',
      post('/model-manager/sync/metadata', paths=comma_path), OLD_PAGE)
check('and nothing runs', Job.asked, [])

hold = reset(hold=True)
post('/model-manager/sync/metadata')
status, body = post('/model-manager/sync/metadata')
check('and only one of those runs at a time', status, 409)
hold.set()
finished()

reset(raises=RuntimeError('metadata exploded'))
post('/model-manager/sync/metadata')
finished()
p = get('/model-manager/sync/progress')[1]['progress']
check('one that raises reports the error',
      (p['is_complete'], p['error_messages']), (True, ['metadata exploded']))

# ----------------------------------------------------------------- the estimate
reset()
status, body = get('/model-manager/sync/estimate')
check('the estimate answers', (status, body['success']), (200, True))
estimate = body['estimate']
check('counting the versions it would refresh',
      estimate['versions'], fixtures.LINKED_VERSIONS)
check('and the models behind them', estimate['models'], fixtures.MODELS)
check('the requests are broken down by what they are for',
      sorted(estimate['requests']),
      ['checkpoints', 'images', 'lookups', 'metadata', 'total'])
check('metadata is a hundred models a request', estimate['requests']['metadata'], 1)
check('checkpoints cost two more, being inferred from two queries',
      estimate['requests']['checkpoints'], 2)
check('nothing is spent on images unless they are asked for', estimate['requests']['images'], 0)
check('and the total is the sum', estimate['requests']['total'], 3)
check('what all of them would cost is reported whatever the scope',
      estimate['all_versions'], fixtures.LINKED_VERSIONS)
check('and no seconds, which would be a guess', 'seconds' in estimate, False)

check('the staleness windows are counted', len(body['windows']) > 0, True)
check('466. what the images would cost either way is said before they are asked for',
      [estimate['image_options'][way]['requests'] for way in ('first', 'kept')], [fixtures.LINKED_VERSIONS] * 2)
check('466. and no download windows', 'download_windows' in body, False)
check('with the unidentified files costed in files, not requests',
      body['unidentified']['unidentified'], fixtures.LOCAL_ONLY)
check('beside the ones that do resolve',
      body['unidentified']['identified'], fixtures.LINKED_VERSIONS)
check('and none of them has been asked about yet',
      body['unidentified']['asked_not_found'], 0)

status, with_images = get('/model-manager/sync/estimate', include_images='true')
check('adding images costs a request per version',
      with_images['estimate']['requests']['images'], fixtures.LINKED_VERSIONS)

check('459. and nothing more for their prompts, which come with them: no prompts in the requests',
      ('prompts' in with_images['estimate']['requests'],
       with_images['estimate']['requests']['total'] - with_images['estimate']['requests']['images']),
      (False, estimate['requests']['total']))
check('costed against the images that are actually there',
      with_images['estimate']['images'],
      fixtures.LINKED_VERSIONS * fixtures.IMAGES_PER_VERSION)

status, narrow = get('/model-manager/sync/estimate', scope='results', **FILTERS)
check('these results cost their own version, the comma path\'s',
      (narrow['estimate']['versions'], narrow['estimate']['models']), (1, 1))
# Every model last refreshed long ago, so each window holds them all - then
# one model's files two months ago, outside the two longest.
from datetime import datetime, timedelta                 # noqa: E402
with sqlite3.connect(facts['db_path']) as raw:
    raw.execute("UPDATE models SET civitai_synced_at = '2020-01-01T00:00:00'")
check('466. and the staleness windows stay the whole library\'s, as that choice takes them',
      {w['versions'] for w in get('/model-manager/sync/estimate', scope='results', **FILTERS)[1]['windows']},
      {fixtures.LINKED_VERSIONS})
with sqlite3.connect(facts['db_path']) as raw:
    raw.execute("UPDATE models SET civitai_synced_at = ? WHERE id = ?",
                ((datetime.now() - timedelta(days=60)).isoformat(), facts['checkpoint_ids'][0]))
check('466. each window counts what was last refreshed before it: 1, 2, 7 and 30 days hold a model of 60 days ago, 90 and 180 do not',
      [w['versions'] - fixtures.LINKED_VERSIONS for w in get('/model-manager/sync/estimate')[1]['windows']], [0, 0, 0, 0, -2, -2])

two_files = facts['checkpoint_ids'][0]
status, one_model = get('/model-manager/sync/estimate', model_id=two_files)
check('a model\'s Sync costs that model\'s files, both of them',
      (one_model['estimate']['versions'], one_model['estimate']['models']), (2, 1))

check('an estimate naming files by path is refused, saying to reload',
      get('/model-manager/sync/estimate', paths=facts['linked_paths'][0]), OLD_PAGE)

status, stale = get('/model-manager/sync/estimate', stale_days=1)
check('a staleness window can only narrow it',
      stale['estimate']['versions'] <= estimate['versions'], True)

real_estimate = jobs.estimate_metadata_sync
jobs.estimate_metadata_sync = lambda **kwargs: 1 / 0
status, body = get('/model-manager/sync/estimate')
check('an estimate that fails is a 500', status, 500)
check('with the reason', 'division by zero' in body['error'], True)
jobs.estimate_metadata_sync = real_estimate

# ------------------------------------------------- what the Files section reads
# The dialog walked every model folder for a count as it opened; the sync says
# it now, as it finds it (#369).
status, body = get('/model-manager/sync/new-files')
check('no route walks the folders for the dialog', status, 404)
from modules import paths                                # noqa: E402  (webui_stub's)
paths.models_path = ''
status, body = get('/model-manager/sync/misplaced')
check('the sync dialog can list the files in another type\'s folder: none here',
      (status, body['success'], body['files']), (200, True, []))

# A finished job stays reportable: the page's last poll reads it.
reset()
post('/model-manager/sync')
finished()
status, body = get('/model-manager/sync/progress')
check('the last sync is still reportable once it has finished',
      body['progress']['is_complete'] if body['progress'] else None, True)

# ------------------------------------------------------------- the sync's log
# The console's lines, for the panel: since the one asked from, and -1 from
# where the sync began (its progress's log_from).
from model_manager import console                        # noqa: E402
check('without `since`, no log', 'log' in body, False)
registry.service('sync').progress.log_from = console.said()
console.say('Reading your model folders: 3 files')
console.say('Error calculating hashes for broken.safetensors')
status, body = get('/model-manager/sync/progress', since=-1)
check('-1 asks for the lines from where the sync began',
      [line['text'] for line in body['log']],
      ['Reading your model folders: 3 files', 'Error calculating hashes for broken.safetensors'])
check('with the number to ask from next', body['log_next'], console.said())
status, body = get('/model-manager/sync/progress', since=body['log_next'])
check('asked from there, nothing new', body['log'], [])

# ------------------------------------------------------------- no Scan Disk
# Every sync walks the library (0.48); Scan Disk and its endpoints are gone.
for method, url in ((post, '/model-manager/scan'), (get, '/model-manager/scan/progress'),
                    (get, '/model-manager/scan/misplaced'), (post, '/model-manager/scan/cancel')):
    check('%s is gone' % url, method(url)[0], 404)

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
