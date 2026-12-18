"""
Hide on-site-only models (#228): the Civitai Browser's search leaving out a
model whose card shows a version Civitai allows only for generating on its
site - one its download refuses.

Civitai's search does not say which those are; only its lookup by hash does
(`usageControl`, any word but "Download"). So the filter loop asks it once
for the models it will need next, after the free checks and before the
costly ones, and fills the page from the rest. What is held here: which
version is judged (the card's), that a model not known stays, how few
lookups a page makes and that none asks a model twice, that the SFW check
never sees a model with no answer, that a 429 on the lookup stops the page
where Next takes it up while a search's 429 is still waited out, and the
counts the page reads.

The suite drives both search routes over a stand-in Civitai, so on the code
before #228 - which ignores `hide_on_site` - its checks fail rather than
crash.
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
import model_manager.api.civitai as endpoints            # noqa: E402
from model_manager.api import prompts                    # noqa: E402
from model_manager.api import setup_api                  # noqa: E402
from model_manager.civitai import CivitaiClient, CivitaiRateLimitError  # noqa: E402

WORK = os.path.join(TESTS, 'work', 'on_site_filter')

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
client = TestClient(app, raise_server_exceptions=False)

OWNED_MODEL = facts['checkpoint_ids'][0]
OWNED_VERSION = facts['version_ids'][0]


# ------------------------------------------------------------ the models
def sha(version_id):
    return '%064x' % (0xA0000 + version_id)


def version(vid, usage='Download', published='2026-01-01T00:00:00Z', paid=False, hashed=True, size_kb=1000,
            others=0):
    """
    A version as a search lists it; its usageControl is only the lookup's
    (Stub.usage). `others`: that many files more, not primary, one listed
    before the primary and the rest after, each with a hash Civitai knows of
    no version.
    """
    Stub.usage[vid] = usage
    primary = {'id': vid * 10, 'primary': True, 'sizeKB': size_kb,
               'hashes': {'SHA256': sha(vid)} if hashed else {}}
    extra = [{'id': vid * 10 + n, 'primary': False, 'sizeKB': 10, 'hashes': {'SHA256': sha(900000 + vid * 10 + n)}}
             for n in range(1, others + 1)]
    found = {'id': vid, 'name': 'v%d' % vid, 'publishedAt': published, 'availability': 'Public',
             'files': extra[:1] + [primary] + extra[1:]}
    if paid:
        found['earlyAccessDeadline'] = '2099-01-01T00:00:00Z'
    return found


def model(mid, *versions):
    return {'id': mid, 'name': 'model %d' % mid, 'type': 'LORA', 'nsfw': False,
            'modelVersions': list(versions) or [version(mid * 10)]}


def onsite(mid, usage='Generation'):
    return model(mid, version(mid * 10, usage))


# ------------------------------------------------------------ a stub Civitai
class Stub:
    """
    Answers a search page by page (its cursor the place in `listed`), and the
    lookup by hash as Civitai does: each version whose file matches a hash,
    once per matching file, with its usageControl; a hash in `unanswered`, or
    one nothing matches, is left out. Records what it was asked.
    """
    VERSIONS_BY_HASH_BATCH = 100
    wait_on_rate_limit = True
    # The client's own, so the lookup runs as it does; absent before #228.
    no_rate_waiting = getattr(CivitaiClient, 'no_rate_waiting', None)

    listed = []
    usage = {}               # version id -> usageControl
    unanswered = set()       # version ids the lookup leaves out
    galleries = {}           # version id -> images, for the SFW check
    lookup_raises = {}       # lookup number (from 1) -> exception
    searches = []            # (limit, cursor, wait_on_rate_limit, no_rate_wait)
    lookups = []             # each lookup's version ids, by hash
    lookup_waits = []        # no_rate_wait inside each lookup
    images_asked = []        # (version id, whether it had been looked up before)

    @classmethod
    def from_settings(cls):
        return cls()

    def close(self):
        pass

    def _no_wait(self):
        return getattr(getattr(self, '_local', None), 'no_rate_wait', False)

    def search_models(self, limit=20, cursor=None, **kwargs):
        start = int(cursor or 0)
        Stub.searches.append((limit, cursor, self.wait_on_rate_limit, self._no_wait()))
        page = Stub.listed[start:start + limit]
        more = start + limit < len(Stub.listed)
        return {'items': [json.loads(json.dumps(m)) for m in page],
                'nextCursor': str(start + limit) if more else None}

    def get_versions_by_hashes(self, hashes):
        Stub.lookup_waits.append(self._no_wait())
        number = len(Stub.lookups) + 1
        by_hash = {sha(v): v for v in Stub.usage}
        asked = [by_hash.get(h.lower()) for h in hashes]
        Stub.lookups.append(asked)
        if number in Stub.lookup_raises:
            raise Stub.lookup_raises[number]
        return [{'id': v, 'usageControl': Stub.usage[v]} for v in asked
                if v is not None and v not in Stub.unanswered]

    def get_model_images(self, version_id, cursor=None, limit=None):
        looked = any(version_id in asked for asked in Stub.lookups)
        Stub.images_asked.append((version_id, looked))
        return {'images': [dict(i) for i in Stub.galleries.get(version_id, [])], 'next_cursor': None}

    def get_generation_data(self, ids, workers=1, errors=None):
        return {}

    def resource_details(self, ids, alone=True, strict=False):
        return {i: None for i in ids}


endpoints.CivitaiClient = Stub


def civitai(listed, unanswered=(), galleries=None, lookup_raises=None):
    """Set what Civitai answers, and forget what it was asked before."""
    Stub.listed = listed
    Stub.unanswered = set(unanswered)
    Stub.galleries = galleries or {}
    Stub.lookup_raises = lookup_raises or {}
    Stub.searches, Stub.lookups, Stub.lookup_waits, Stub.images_asked = [], [], [], []
    prompts.forget_sfw_verdicts()


def stream(**params):
    """The streaming search: (model ids, filterStats, the progress lines, the models)."""
    params.setdefault('require_prompt', 'false')
    with client.stream('GET', '/model-manager/civitai/models/stream', params=params) as response:
        lines = [json.loads(line) for line in response.iter_lines() if line.strip()]
    found = [line['model'] for line in lines if line['type'] == 'model']
    done = next((line for line in lines if line['type'] == 'done'), {})
    errors = [line for line in lines if line['type'] == 'error']
    if errors:
        fails.append('the stream failed: %r' % errors)
    return ([m.get('id') for m in found], done.get('filterStats') or {},
            [line for line in lines if line['type'] == 'progress'], found, done.get('nextCursor'))


def plain(**params):
    """The plain search: (model ids, filterStats, nextCursor)."""
    response = client.get('/model-manager/civitai/models', params=params)
    body = response.json()
    return [m['id'] for m in body.get('models') or []], body.get('filterStats') or {}, body.get('nextCursor')


def asked_ids():
    """Every version the lookups asked about, by hash; None for a hash Civitai knows of no version."""
    return [v for lookup in Stub.lookups for v in lookup]


def safe(*version_ids):
    return {v: [{'id': v * 100 + n, 'browsingLevel': 1, 'meta': None} for n in range(3)] for v in version_ids}


def unsafe(*version_ids):
    return {v: [{'id': v * 100, 'browsingLevel': 8, 'meta': None}] for v in version_ids}


# ------------------------------------------------ a model on-site only goes
civitai([model(1), onsite(2), model(3), onsite(4, 'ExternalGeneration'), model(5), model(6)])
ids, stats, progress, found, _ = stream(hide_on_site='true', limit=4)
check('ticked: the models whose card\'s version is Generation or ExternalGeneration are left out, '
      'the page filled from the next', ids, [1, 3, 5, 6])
check('   counted for the status line', (stats.get('onSiteFilter'), stats.get('onSite'), stats.get('onSiteUnknown')),
      (True, 2, 0))
check('   the running counts carry them as the page fills',
      max([p.get('on_site', 0) for p in progress] or [0]), 2)
check('   each kept model\'s card\'s version says it may be downloaded',
      [m['modelVersions'][0].get('on_site_only') for m in found], [False, False, False, False])
check('   with the box alone, a search asks for a page, not 100', sorted({s[0] for s in Stub.searches}), [4])

plain_ids, plain_stats, _ = plain(hide_on_site='true', limit=4)
check('the plain route answers the same models and counts',
      (plain_ids, plain_stats.get('onSite'), plain_stats.get('onSiteFilter')), ([1, 3, 5, 6], 2, True))

civitai([model(1), onsite(2), model(3)])
ids, stats, _, _, _ = stream(limit=4)
check('unticked: every model, and no lookup', (ids, Stub.lookups), ([1, 2, 3], []))
check('   nor a count of it', bool(stats.get('onSiteFilter')), False)

# ------------------------------------------------ the card's version is judged
newer_onsite = model(10, version(101, 'Download', '2025-01-01T00:00:00Z'),
                     version(102, 'Generation', '2026-06-01T00:00:00Z'))
older_onsite = model(11, version(111, 'Download', '2026-06-01T00:00:00Z'),
                     version(112, 'Generation', '2025-01-01T00:00:00Z'))
newest_second = model(13, version(131, 'Download', '2025-01-01T00:00:00Z'),
                      version(132, 'Download', '2026-06-01T00:00:00Z'))
three_files = model(14, version(140, 'Generation', others=2))
civitai([newer_onsite, older_onsite, model(12), newest_second, three_files])
ids, _, _, found, _ = stream(hide_on_site='true', limit=5)
check('the newest published version is judged: one whose newest, listed second, is on-site only goes; '
      'one whose older version alone is stays', ids, [11, 12, 13])
check('   asked by the card\'s version\'s hash', sorted(asked_ids(), key=str), [102, 111, 120, 132, 140])
check('   by its primary file\'s, listed among others: the version with three files is left out',
      14 in ids, False)
answers = {v['id']: v.get('on_site_only', 'none') for m in found for v in m['modelVersions']}
check('   the answer is written on the card\'s version, listed second, and not on the other',
      (answers.get(132), answers.get(131)), (False, 'none'))

# Under Only a card stands for its first paid version in Civitai's order (#437).
paid_onsite = model(20, version(201, 'Download', '2026-06-01T00:00:00Z'),
                    version(202, 'Generation', '2025-01-01T00:00:00Z', paid=True))
newest_onsite = model(21, version(211, 'Generation', '2026-06-01T00:00:00Z'),
                      version(212, 'Download', '2025-01-01T00:00:00Z', paid=True))
two_paid = model(22, version(221, 'Download', '2026-06-01T00:00:00Z'),
                 version(222, 'Generation', '2025-03-01T00:00:00Z', paid=True),
                 version(223, 'Download', '2025-01-01T00:00:00Z', paid=True))
civitai([paid_onsite, newest_onsite, two_paid])
ids, _, _, found, _ = stream(hide_on_site='true', paid='only', limit=5)
check('under Only, the paid version the card stands for is judged, not the newest', ids, [21])
check('   the first paid version in Civitai\'s order, not a later one', 22 in ids, False)
answers = {v['id']: v.get('on_site_only', 'none') for m in found for v in m['modelVersions']}
check('   the answer is written on that version, and not on the newest',
      (answers.get(212), answers.get(211)), (False, 'none'))

# ------------------------------------------------ not known stays, asked once
civitai([model(30), onsite(32), model(33), model(34, version(340, hashed=False)), model(35)], unanswered=[300])
ids, stats, _, found, _ = stream(hide_on_site='true', limit=4)
check('a version the lookup does not answer, and one with no SHA-256, keep their models', ids, [30, 33, 34, 35])
check('   counted as not known', stats.get('onSiteUnknown'), 2)
check('   and carry no answer', [m['modelVersions'][0].get('on_site_only', 'none') for m in found],
      ['none', False, 'none', False])
check('   each asked once, and the one with no SHA-256 not at all',
      sorted(asked_ids(), key=str), [300, 320, 330, 350])

no_id = [onsite(36), model(37)]
for m in no_id:
    del m['id']
civitai(no_id + [model(38)])
ids, stats, _, _, _ = stream(hide_on_site='true', limit=5)
check('a model with no id is not asked, so not known: no answer of one is taken for another\'s',
      (len(ids), stats.get('onSite'), stats.get('onSiteUnknown'), sorted(asked_ids(), key=str)), (3, 0, 2, [380]))

# ------------------------------------------------ how many a lookup asks
# Beside Hide models in my library the batch is 100: the lookup asks the page's
# need, not the batch.
civitai([model(40 + n) for n in range(3)] + [onsite(43)] + [model(44 + n) for n in range(96)])
ids, _, _, _, _ = stream(hide_on_site='true', hide_owned='true', limit=5)
check('with no costly check, a lookup asks what the page still needs: 5, then 1 for the one passed over',
      [len(lookup) for lookup in Stub.lookups], [5, 1])
check('   no hash asked twice', len(asked_ids()), len(set(asked_ids())))
check('   beside another free box, a search asks for 100', sorted({s[0] for s in Stub.searches}), [100])
for beside, label in (({'max_size_gb': 1}, 'the size range'), ({'paid': 'hide'}, 'the paid switch\'s Hide')):
    civitai([model(46), model(47)])
    stream(hide_on_site='true', limit=5, **beside)
    check('   beside %s, too' % label, sorted({s[0] for s in Stub.searches}), [100])
check('   the page', ids, [40, 41, 42, 44, 45])

# ------------------------------------------------ the SFW check comes after
listed = [model(50 + n) for n in range(20)]
listed[6] = onsite(56)
civitai(listed, unanswered=[540], galleries={**safe(*[500 + 10 * n for n in range(20)]), **unsafe(500, 510, 520)})
ids, stats, _, _, _ = stream(hide_on_site='true', sfw_only='true', limit=5)
check('with SFW ticked, an on-site-only model past what the page needed at first is left out',
      ids, [53, 54, 55, 57, 58])
check('   no model reached the SFW check before it had an answer',
      [v for v, looked in Stub.images_asked if not looked], [])
check('   the on-site-only model never reached it', 560 in [v for v, _ in Stub.images_asked], False)
check('   counted apart from the unsafe ones', (stats.get('onSite'), stats.get('unsafe')), (1, 3))
check('   one Civitai did not answer, kept past the SFW check, counted not known', stats.get('onSiteUnknown'), 1)

listed = [model(60 + n) for n in range(30)]
civitai(listed, galleries={**safe(*[600 + 10 * n for n in range(30)]),
                           **unsafe(*[600 + 10 * n for n in range(0, 30, 2)])})
ids, _, _, _, _ = stream(hide_on_site='true', sfw_only='true', limit=5)
check('with SFW ticked and a page needing more than one chunk, one lookup asks the batch, once',
      [len(lookup) for lookup in Stub.lookups], [20])
check('   no hash asked twice', len(asked_ids()), len(set(asked_ids())))
check('   the page', ids, [61, 63, 65, 67, 69])

# ------------------------------------------------ free checks first
owned = model(OWNED_MODEL, version(OWNED_VERSION))
paid_shown = model(71, version(710, paid=True))
too_big = model(72, version(720, size_kb=5 * 1024 * 1024))
civitai([owned, paid_shown, too_big, onsite(73), model(74)],
        galleries=safe(730, 740))
ids, stats, _, _, _ = stream(hide_on_site='true', hide_owned='true', paid='hide', max_size_gb=1,
                             sfw_only='true', limit=5)
check('a model the library, the paid switch or the size range passes over is never in a lookup',
      [v for v in (OWNED_VERSION, 710, 720) if v in asked_ids()], [])
check('   a model the lookup passes over never reaches the SFW check', [v for v, _ in Stub.images_asked], [740])
check('   the page, and what passed each over', (ids, stats.get('inLibrary'), stats.get('paid'),
                                                  stats.get('rejected'), stats.get('onSite')), ([74], 1, 1, 1, 1))

# ------------------------------------------------ a 429 on the lookup
civitai([model(80), onsite(81), model(82), model(83), model(84), model(85)],
        lookup_raises={2: CivitaiRateLimitError('Civitai is limiting requests', retry_after=30)})
ids, stats, _, _, cursor = stream(hide_on_site='true', limit=3)
check('a 429 on the lookup stops the page', (ids, stats.get('rateLimited')), ([80, 82], True))
check('   the lookup was asked not to wait it out', Stub.lookup_waits, [True, True])
check('   the searches still wait theirs out, as with the free boxes before',
      [s[2:] for s in Stub.searches], [(True, False), (True, False)])
Stub.lookup_raises = {}
ids, stats, _, _, _ = stream(hide_on_site='true', limit=3, cursor=cursor)
check('   Next starts at the first model not asked, nothing skipped or shown twice', ids, [83, 84, 85])

# A 429 in a pass that has already passed models over: the token stays at the
# model not asked, and Next neither asks nor counts the passed ones again.
civitai([model(OWNED_MODEL, version(OWNED_VERSION)), model(130), onsite(131), model(132), model(133)],
        lookup_raises={2: CivitaiRateLimitError('Civitai is limiting requests', retry_after=30)})
ids, stats, _, _, cursor = stream(hide_on_site='true', hide_owned='true', limit=2)
check('a 429 after models were passed over in the same pass stops the page',
      (ids, stats.get('onSite'), stats.get('rateLimited')), ([130], 1, True))
Stub.lookup_raises = {}
asked_before = len(Stub.lookups)
ids, stats, _, _, _ = stream(hide_on_site='true', hide_owned='true', limit=2, cursor=cursor)
check('   Next starts at the model not asked, and does not ask or count the passed ones again',
      (ids, [v for lookup in Stub.lookups[asked_before:] for v in lookup], stats.get('onSite'), stats.get('inLibrary')),
      ([132, 133], [1320, 1330], 0, 0))

civitai([model(90), model(91), model(92)], lookup_raises={1: RuntimeError('broken pipe')})
ids, stats, _, _, _ = stream(hide_on_site='true', limit=3)
check('any other failure of the lookup keeps its models, counted not known',
      (ids, stats.get('onSiteUnknown'), stats.get('rateLimited')), ([90, 91, 92], 3, False))

# ------------------------------------------------ paging across a passed-over model
civitai([model(100), onsite(101), model(102), model(103), model(104), model(105)])
first, _, _, _, cursor = stream(hide_on_site='true', limit=3)
second, _, _, _, _ = stream(hide_on_site='true', limit=3, cursor=cursor)
check('page 2 starts right after page 1\'s last model', (first, second), ([100, 102, 103], [104, 105]))

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
