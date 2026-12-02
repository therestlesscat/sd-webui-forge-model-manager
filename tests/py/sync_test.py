"""
Syncing a library with Civitai: identifying files, then refreshing what they are.

Two different jobs live here. sync_all() reads every byte of every file to hash
it and asks Civitai which version those bytes are; sync_metadata() takes the
ids that answered and refreshes their descriptions, tags, stats and licences a
hundred models per request. The first is slow and only has to happen once.

IMPORTANT: sync_metadata() writes a `.civitai.info` beside each model file it
refreshes, taking the path from the database row - so a stubbed database over a
real library will overwrite real sidecars. Everything here runs against the
fixture, whose paths are under tests/work, and the client is always injected.
Never point this at a real models directory.
"""
import io
import json
import os
import shutil
import sys
import threading

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402

opts = webui_stub.install()

import fixtures                                          # noqa: E402
import model_manager.db.database as dbmod                # noqa: E402
from model_manager.civitai import (                      # noqa: E402
    CivitaiAPIError, CivitaiClient, CivitaiNotFoundError, CivitaiRateLimitError,
    TokenBucketRateLimiter,
)
from model_manager.hashing import HashResult, ModelHasher  # noqa: E402
from model_manager.sync_estimates import (               # noqa: E402
    SYNC_WINDOWS, estimate_metadata_sync, sync_window_counts, window_cutoff,
)
from model_manager.sync_service import (                 # noqa: E402
    SyncProgress, SyncService, configured_hash_threads,
)

WORK = os.path.join(TESTS, 'work', 'sync')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, facts = fixtures.build(WORK)
dbmod._db_instance = db

LINKED = facts['linked_paths'][0]
LOCAL_ONLY = facts['local_only_paths'][0]
CHECKPOINT_ID = facts['checkpoint_ids'][0]
VERSION_ID = facts['version_ids'][0]


# ------------------------------------------------------------- a stub Civitai
class Client:
    """Stands in for CivitaiClient, answering whatever the test set."""

    def __init__(self, **answers):
        self.by_hash = answers.get('by_hash', {})
        self.model = answers.get('model')
        # A model asked alone, by id: its payload, None for a 404, or what it raises.
        self.singles = answers.get('singles', {})
        self.models = answers.get('models', {})
        self.images = answers.get('images', {'images': [], 'next_cursor': None})
        self.limits = []
        self.types = answers.get('types', {})
        self.generation = answers.get('generation', {})
        self.raises = answers.get('raises')
        self.models_raises = answers.get('models_raises')
        self.images_raises = answers.get('images_raises')
        self.types_raises = answers.get('types_raises')
        self.asked = []
        self.rate_limiter = TokenBucketRateLimiter(1000.0, 100)

    def get_model_by_hash(self, value):
        self.asked.append(('by_hash', value))
        if self.raises is not None:
            raise self.raises
        if value in self.by_hash:
            return self.by_hash[value]
        raise CivitaiNotFoundError('no such hash')

    def get_model(self, model_id):
        self.asked.append(('model', model_id))
        if model_id in self.singles:
            answer = self.singles[model_id]
            if isinstance(answer, Exception):
                raise answer
            return answer
        return self.model

    def get_models_by_ids(self, ids, nsfw=True):
        self.asked.append(('models' if nsfw else 'models without nsfw', list(ids)))
        if self.models_raises is not None:
            raise self.models_raises
        return self.models

    # The client's own, over the answers above: the batches, then alone.
    get_models_or_gone = getattr(CivitaiClient, 'get_models_or_gone', None)

    def get_model_images(self, version_id, cursor=None, limit=None):
        self.asked.append(('images', version_id))
        self.limits.append(limit)
        if self.images_raises is not None:
            raise self.images_raises
        # Image ids are unique across Civitai and the cache is keyed on them,
        # so a test refreshing two galleries must hand out different ones.
        if callable(self.images):
            return self.images(version_id)
        return self.images

    def get_generation_data(self, ids, workers=1, errors=None):
        self.asked.append(('generation', list(ids)))
        return self.generation

    def get_checkpoint_types(self, ids):
        self.asked.append(('types', list(ids)))
        if self.types_raises is not None:
            raise self.types_raises
        return self.types

    def close(self):
        self.asked.append(('close',))


def version_payload(version_id, model_id):
    """What the by-hash endpoint returns: a version, with its model nested."""
    return {'id': version_id, 'modelId': model_id, 'name': 'v1',
            'baseModel': 'SDXL 1.0', 'nsfwLevel': 1, 'trainedWords': ['trigger'],
            'publishedAt': '2026-03-01T00:00:00Z',
            'stats': {'downloadCount': 11, 'thumbsUpCount': 2}}


def model_payload(model_id, version_ids, model_type='Checkpoint', **extra):
    """What the model endpoint returns."""
    payload = {
        'id': model_id, 'name': 'Model %d' % model_id, 'type': model_type,
        'description': '<p>fresh</p>', 'tags': ['t'], 'nsfw': False,
        'nsfwLevel': 1, 'creator': {'username': 'someone', 'image': 'i.png'},
        'stats': {'downloadCount': 99, 'thumbsUpCount': 8, 'thumbsDownCount': 2},
        'allowNoCredit': True, 'allowCommercialUse': ['Image'],
        'allowDerivatives': True, 'allowDifferentLicense': False,
        'supportsGeneration': True,
        'modelVersions': [version_payload(v, model_id) for v in version_ids],
    }
    payload.update(extra)
    return payload



def payloads(rows):
    """Each model's payload, listing every version of it among these rows: a
    model listing one of two leaves the other's file to be filed as it."""
    ids = {}
    for r in rows:
        ids.setdefault(r['model_id'], []).append(r['id'])
    return {model_id: model_payload(model_id, versions) for model_id, versions in ids.items()}

def service(**answers):
    """A SyncService with an injected client, so nothing reaches the network."""
    client = Client(**answers)
    return SyncService(client=client), client


# --------------------------------------------------------------- the hashes
sync, client = service()
hashes = sync.calculate_hashes(LINKED)
check('a file is hashed', len(hashes.sha256 or ''), 64)
check('first, SHA-256 and what comes free with it', all(getattr(hashes, kind) for kind in ('sha256', 'autov2')),
      True)
check('and nothing that costs a read of its own until it is needed', (hashes.blake3, hashes.crc32), (None, None))
check('and they survive the round trip to the database',
      HashResult.from_stored(sync._hashes_to_dict(hashes)).sha256, hashes.sha256)

# -------------------------------------------------------- finding it by hash
found = version_payload(70001, 70000)
sync, client = service(by_hash={hashes.sha256: found})
data, kind, value = sync._lookup_by_hash_with_fallback(LINKED, hashes)
check('the first hash that answers wins', kind, 'sha256')
check('carrying the version', data['id'], 70001)
check('and the value that matched', value, hashes.sha256)

full = ModelHasher.calculate_all(LINKED)
first = sync.calculate_hashes(LINKED)
sync, client = service(by_hash={full.crc32: found})
data, kind, _ = sync._lookup_by_hash_with_fallback(LINKED, first)
check('a later kind is tried when none of the first answers', kind, 'crc32')
# AutoV1 needs more than a megabyte, and AutoV3 a safetensors header, which
# the fixture's zero-filled files have neither of: no value, so not asked.
check('having tried the first ones it had a value for, then the rest, read from the file',
      [a[1] for a in client.asked], [full.sha256, full.autov2, full.blake3, full.crc32])
check('which it now holds', (first.blake3, first.crc32), (full.blake3, full.crc32))

sync, client = service()
check('a file Civitai knows nothing about answers nothing',
      sync._lookup_by_hash_with_fallback(LINKED, hashes), (None, None, None))

# Only a 404 says Civitai does not know a file. An outage said so too, and
# every file looked up during one was skipped by every sync after.
sync, client = service(raises=CivitaiAPIError('server said no'))
try:
    sync._lookup_by_hash_with_fallback(LINKED, hashes)
    outage = None
except CivitaiAPIError as e:
    outage = str(e)
check('an API error on every kind is no answer, and says so',
      bool(outage) and 'could not be asked' in outage, True)

# Another tool's .cm-info.json is not the file's word: its hashes need not
# be these bytes - 11 of 157 in one library were another file's. None of them
# is asked, whatever its kind (#140).
CM_INFO = os.path.splitext(LINKED)[0] + '.cm-info.json'
SIDECAR = {'SHA256': 'C' * 64, 'BLAKE3': 'D' * 64, 'AutoV3': 'A' * 64, 'Weird': 'B' * 32}
io.open(CM_INFO, 'w', encoding='utf-8').write(json.dumps({'Hashes': SIDECAR}))
by_sidecar = dict.fromkeys(SIDECAR.values(), found)
sync, client = service(by_hash=by_sidecar)
check("a file only another tool's .cm-info.json would find stays unidentified",
      sync._lookup_by_hash_with_fallback(LINKED, sync.calculate_hashes(LINKED)), (None, None, None))
check('and none of its hashes is asked', [a[1] for a in client.asked if a[1] in by_sidecar], [])

# Without the blake3 package - the original Forge has none - the file's own
# BLAKE3 stays empty, and the sidecar's used to be sent in its place. The
# kinds every sidecar in one library held, and no others.
SIDECAR = {'SHA256': 'C' * 64, 'CRC32': 'E' * 8, 'BLAKE3': 'D' * 64}
io.open(CM_INFO, 'w', encoding='utf-8').write(json.dumps({'Hashes': SIDECAR}))
by_sidecar = dict.fromkeys(SIDECAR.values(), found)
import model_manager.hashing as hashing_module                # noqa: E402
had_blake3 = hashing_module.BLAKE3_AVAILABLE
hashing_module.BLAKE3_AVAILABLE = False
try:
    sync, client = service(by_hash=by_sidecar)
    found_as = sync._lookup_by_hash_with_fallback(LINKED, sync.calculate_hashes(LINKED))
    check("without a BLAKE3 of its own, the sidecar's is not asked either",
          [found_as, [a[1] for a in client.asked if a[1] in by_sidecar]], [(None, None, None), []])
finally:
    hashing_module.BLAKE3_AVAILABLE = had_blake3
os.remove(CM_INFO)

# ------------------------------------------------------- syncing one model
# An identified file is skipped while its sidecar is there, as a sync writes
# one. Without it, the file is synced again, which writes it back (#97).
fixtures.sidecar(LINKED, {'id': 1})
sync, client = service()
result = sync.sync_model(LINKED)
check('a model already identified is skipped', result.skipped, True)
check('without asking Civitai anything', client.asked, [])
os.remove(os.path.splitext(LINKED)[0] + '.civitai.info')
sync, client = service()
result = sync.sync_model(LINKED)
check('but not when its sidecar has gone: it is synced again, to write it back', result.skipped, False)

sync, client = service()
db.set_lookup_failed(LOCAL_ONLY)
result = sync.sync_model(LOCAL_ONLY)
check('so is one Civitai has already been asked about and did not know',
      result.skipped, True)
check('again without a request', client.asked, [])

sync, client = service()
result = sync.sync_model(LOCAL_ONLY, force=True)
check('but forcing asks anyway', result.not_found, True)
check('having tried every kind of hash it has', len(client.asked) > 1, True)
db.set_lookup_failed(LOCAL_ONLY, failed=False)

# a file that is not there cannot be hashed
sync, client = service()
result = sync.sync_model(os.path.join(WORK, 'absent.safetensors'))
check('a file that is gone is an error, not a crash',
      result.error, 'Failed to calculate hashes')

# the whole happy path
FRESH = os.path.join(facts['models_dir'], 'Stable-diffusion', 'fresh.safetensors')
io.open(FRESH, 'wb').write(b'fresh weights')
fresh_hashes = sync.calculate_hashes(FRESH)
sync, client = service(
    by_hash={fresh_hashes.sha256: version_payload(70011, 70010)},
    model=model_payload(70010, [70011, 70012]),
    images={'images': [{'id': 1, 'url': 'u1', 'meta': {'prompt': 'p'}},
                       {'id': 2, 'url': 'u2', 'meta': None}],
            'next_cursor': 'more'},
    types={70010: 'Merge'})
opts.model_manager_sync_images_per_version = 40
result = sync.sync_model(FRESH)
opts.model_manager_sync_images_per_version = 100
# A single checkpoint goes all the way through, classification included. It
# used not to: _classify_checkpoints() takes self._progress_lock, which only
# sync_all() and sync_metadata() created, so every download of a checkpoint
# reported "no attribute '_progress_lock'" after writing everything correctly.
check('a file Civitai recognises syncs', result.success, True)
check('with nothing to report', result.error, None)
check('naming the version', result.version_id, 70011)
check('and the model', result.model_id, 70010)
check('with its images counted', result.image_count, 2)

sidecar = os.path.splitext(FRESH)[0] + '.civitai.info'
written = json.loads(io.open(sidecar, encoding='utf-8').read())
check('a sidecar is written', written['id'], 70010)
check('with the version this file actually is put first',
      [v['id'] for v in written['modelVersions']], [70011, 70012])

row = db.get_version(FRESH)
check('the database has the file', row['id'], 70011)
check('marked as identified', row['has_civitai_data'], True)
check('with the hashes that found it', row['file_hashes']['sha256'], fresh_hashes.sha256)
check('its trigger words', row['trained_words'], ['trigger'])
check('and the images are stored', len(db.get_images(70011)), 2)
check('fetched at the sync\'s size set, as a download is synced this way',
      client.limits, [40])
check('and it was asked whether it was trained or merged',
      [a for a in client.asked if a[0] == 'types'], [('types', [70010])])

# A download already knows what a sync would find out: the file's hashes -
# Civitai's list, trusted because the downloaded bytes matched its SHA-256 -
# its version and its model. Given them, the sync neither reads the file to
# hash it (10 s for a 7 GB checkpoint) nor asks Civitai who it is.
KNOWN = os.path.join(facts['models_dir'], 'Stable-diffusion', 'known.safetensors')
io.open(KNOWN, 'wb').write(b'known weights')
known_sync, client = service(images={'images': [{'id': 3, 'url': 'u3', 'meta': {'prompt': 'p'}}],
                                     'next_cursor': None}, types={70030: 'Trained'})
known_sync.calculate_hashes = lambda path: (_ for _ in ()).throw(AssertionError('hashed the file'))
civitai_hashes = HashResult.from_stored({'sha256': 'A' * 64, 'autov2': 'A' * 10,
                                         'blake3': 'B' * 64, 'sha256_12': 'A' * 12})
version = {k: v for k, v in version_payload(70031, 70030).items() if k != 'modelId'}
result = known_sync.sync_model(KNOWN, force=True, known={
    'hashes': civitai_hashes, 'version': version, 'model': model_payload(70030, [70031])})
check('given what a download knows, the file syncs', (result.success, result.error), (True, None))
check('without being hashed, or looked up on Civitai',
      [a[0] for a in client.asked if a[0] in ('by_hash', 'model')], [])
check('naming the version and its model - the model\'s id where the version has none',
      (result.version_id, result.model_id), (70031, 70030))
row = db.get_version(KNOWN)
check('the library stores Civitai\'s hashes for it, every kind',
      [row['file_hashes'].get(k) for k in ('sha256', 'blake3', 'sha256_12')],
      ['A' * 64, 'B' * 64, 'A' * 12])
check('and its gallery is fetched as before', len(db.get_images(70031)), 1)

# Civitai answers the hash but not the model: the version alone is enough.
LONE = os.path.join(facts['models_dir'], 'Lora', 'lone.safetensors')
io.open(LONE, 'wb').write(b'lonely weights')
lone_hashes = sync.calculate_hashes(LONE)
sync, client = service(by_hash={lone_hashes.sha256: version_payload(70021, 70020)},
                       model=None)
result = sync.sync_model(LONE)
check('a model fetch that fails still syncs the version', result.success, True)
check('and it is not a checkpoint, so nothing takes the missing lock',
      result.error, None)
row = db.get_version(LONE)
check('storing what the version knew', row['id'], 70021)
check('and the model it belongs to', row['model_id'], 70020)
check('no checkpoint question is asked, the type is unknown',
      [a for a in client.asked if a[0] == 'types'], [])

# The sidecar cannot be written, so the sync must not claim success.
sync, client = service(by_hash={lone_hashes.sha256: version_payload(70031, 70030)})
real_write = sys.modules['model_manager.sync_service'].write_civitai_info
sys.modules['model_manager.sync_service'].write_civitai_info = lambda path, data: False
result = sync.sync_model(LONE, force=True)
check('a sidecar that cannot be written is a failure',
      result.error, 'Failed to write civitai.info')
check('and not a success', result.success, False)
sys.modules['model_manager.sync_service'].write_civitai_info = real_write

# the error paths
sync, client = service(raises=CivitaiNotFoundError('gone'))
sync.client.get_model_by_hash = lambda value: (_ for _ in ()).throw(
    CivitaiNotFoundError('gone'))
result = sync.sync_model(LONE, force=True)
check('a lookup that 404s everywhere is not-found', result.not_found, True)
check('and is remembered, so the next run does not re-read the file',
      bool(db.get_version(LONE)['civitai_lookup_failed_at']), True)

sync, client = service(by_hash={lone_hashes.sha256: version_payload(70041, 70040)})
sync.client.get_model = lambda model_id: (_ for _ in ()).throw(
    CivitaiAPIError('rate limited'))
result = sync.sync_model(LONE, force=True)
check('an API error is reported as an error', result.error, 'rate limited')

sync, client = service(by_hash={lone_hashes.sha256: version_payload(70051, 70050)})
sync.client.get_model = lambda model_id: (_ for _ in ()).throw(
    ValueError('something odd'))
result = sync.sync_model(LONE, force=True)
check('and anything else is caught too',
      result.error, 'Unexpected error: something odd')

# a database write that fails must not be reported as a sync
sync, client = service(by_hash={lone_hashes.sha256: version_payload(70061, 70060)},
                       model=model_payload(70060, [70061]))
real_update = sync._update_database
sync._update_database = lambda *a, **k: 'disk is full'
result = sync.sync_model(LONE, force=True)
check('a failed database write is not a successful sync', result.success, False)
check('and says what happened', result.error, 'Database update failed: disk is full')
sync._update_database = real_update

# _update_database's own failure path
broken = sync._update_database(LONE, {'id': 1, 'modelVersions': [{'id': None}]},
                               HashResult())
check('a payload the database rejects yields a message, not an exception',
      isinstance(broken, (str, type(None))), True)

# ---------------------------------------------------------- the version ordering
payload = model_payload(1, [11, 22, 33])
check('the version we hold is moved to the front',
      [v['id'] for v in SyncService._payload_with_version_first(payload, 33)
       ['modelVersions']], [33, 11, 22])
check('a version the model does not list leaves the order alone',
      [v['id'] for v in SyncService._payload_with_version_first(
          model_payload(1, [11, 22]), 99)['modelVersions']], [11, 22])
check('and so does a payload with no versions',
      SyncService._payload_with_version_first({'id': 1}, 11), {'id': 1})
check('or no version to look for',
      [v['id'] for v in SyncService._payload_with_version_first(
          model_payload(1, [11, 22]), None)['modelVersions']], [11, 22])

# ------------------------------------------------------------ what is on disk
sync, client = service()
STRAY = os.path.join(facts['models_dir'], 'Lora', 'stray.safetensors')
io.open(STRAY, 'wb').write(b'stray')
check('a file the database has never seen gets a row',
      sync._record_found_files([STRAY]), 1)
row = db.get_version(STRAY)
check('with its size from disk', row['file_size'], 5)
check('and its name', row['file_name'], 'stray.safetensors')
check('recording it again changes nothing', sync._record_found_files([STRAY]), 0)
if os.path.normcase('A') == os.path.normcase('a'):
    check('nor recording it spelt in other case (#99)', sync._record_found_files([STRAY.upper()]), 0)
check('and a path that is not there is still recorded, at zero bytes',
      sync._record_found_files([os.path.join(WORK, 'imaginary.safetensors')]), 1)

check('a walk that found nothing deletes nothing',
      sync._forget_missing_files([]), 0)
check('and the library is still there', len(db.get_all_version_paths()) > 0, True)

# Windows spells one path many ways, and a walk need not spell a file as the
# row does - another WebUI sharing the database, a folder option typed
# differently. The diff matched spellings exactly, and dropped a file still
# on disk (#52). Only on a case-insensitive disk is the other spelling the
# same file.
if os.path.normcase('A') == os.path.normcase('a'):
    walked_spelling = STRAY.upper()
    found_except_stray = [p for p in db.get_all_version_paths() if p != STRAY] + [walked_spelling]
    check('a row the walk spelt in other case is kept - the file is there',
          (sync._forget_missing_files(found_except_stray), db.get_version(STRAY) is not None), (0, True))

os.remove(STRAY)
everything = [p for p in db.get_all_version_paths() if os.path.exists(p)]
removed = sync._forget_missing_files(everything)
check('a file that is gone is dropped', removed >= 1, True)
check('and it is no longer a row', db.get_version(STRAY), None)

# ------------------------------------------------------- choosing which files
all_paths = facts['linked_paths'] + facts['local_only_paths']
check('the identified ones are the ones with a Civitai model',
      sorted(sync._filter_by_identification(all_paths, 'identified')),
      sorted(facts['linked_paths']))
check('and the rest are unidentified',
      sorted(sync._filter_by_identification(all_paths, 'unidentified')),
      sorted(facts['local_only_paths']))
check('a file nobody has seen counts as unidentified',
      sync._filter_by_identification(['/nowhere/x.safetensors'], 'unidentified'),
      ['/nowhere/x.safetensors'])

# ------------------------------------------------------------------ a full sync
TWO = facts['local_only_paths'][:2]
sync, client = service()
progress = sync.sync_all(model_paths=TWO, force=True, max_workers=2)
check('a sync over two files processes both', progress.processed, 2)
check('finding neither on Civitai', progress.not_found, 2)
check('and finishes', progress.is_complete, True)
check('without walking the disk, so nothing is added',
      (progress.added, progress.removed), (0, 0))

for path in facts['linked_paths'][:3]:
    fixtures.sidecar(path, {'id': 1})
sync, client = service()
progress = sync.sync_all(model_paths=facts['linked_paths'][:3], max_workers=2)
check('files already identified are skipped when not forcing', progress.skipped, 3)
for path in facts['linked_paths'][:3]:
    os.remove(os.path.splitext(path)[0] + '.civitai.info')

sync, client = service()
progress = sync.sync_all(model_paths=all_paths, targets='unidentified', max_workers=2)
check('a target set narrows the work', progress.total, fixtures.LOCAL_ONLY)

sync, client = service()
progress = sync.sync_all(model_paths=all_paths, targets='identified', max_workers=2)
check('as does the other one', progress.total, len(facts['linked_paths']))

# errors are counted and the last ten kept
sync, client = service()
sync.sync_model = lambda path, force=False, classify_checkpoint=True, rehash=False, look_up=True: (
    _failing_result(path))


def _failing_result(path):
    from model_manager.sync_service import SyncResult
    result = SyncResult()
    result.error = 'broke on %s' % os.path.basename(path)
    return result


progress = sync.sync_all(model_paths=facts['linked_paths'], max_workers=4)
check('every failure is counted', progress.errors, len(facts['linked_paths']))
check('but only the last ten messages are kept',
      len(progress.error_messages), 10)

# Cancelling stops it - but only once it is running: sync_all() clears the flag
# as it starts, so cancelling beforehand is not remembered.
sync, client = service()
sync.cancel()
progress = sync.sync_all(model_paths=facts['linked_paths'], max_workers=2)
check('a sync cancelled before it starts runs anyway',
      progress.processed, len(facts['linked_paths']))

sync, client = service()
real_sync_model = sync.sync_model


def cancel_after_one(path, force=False, classify_checkpoint=True, rehash=False, look_up=True):
    sync.cancel()
    return real_sync_model(path, force=force, classify_checkpoint=classify_checkpoint, rehash=rehash,
                           look_up=look_up)


sync.sync_model = cancel_after_one
from model_manager import console                        # noqa: E402
progress = sync.sync_all(model_paths=facts['linked_paths'], max_workers=1)
check('cancelling partway stops it short',
      progress.processed < len(facts['linked_paths']), True)
check('and it still finishes', progress.is_complete, True)
# Said, for the log and the page: what it waits for, each as it is done, and
# how the sync ended.
said = [line['text'] for line in console.since(progress.log_from)[0]]
first = os.path.basename(facts['linked_paths'][0])
check('the progress says it is cancelling, then that it was cancelled',
      (progress.cancelling, progress.cancelled), (True, True))
check('a cancel says what is still in progress, by name',
      'Cancelling: no new file starts; finishing the 1 in progress (%s), then stopping' % first in said, True)
check('and when the last of it is done',
      '%s: finished after the cancel - the last one' % first in said, True)
check('and ends as cancelled, not complete', said[-1].startswith('Sync cancelled: '), True)

# ------------------------------------------------------------ metadata refresh
ONE_PATH = facts['linked_paths'][0]
one_row = db.get_version(ONE_PATH)
sync, client = service(models={one_row['model_id']: model_payload(
    one_row['model_id'], [one_row['id']])})
progress = sync.sync_metadata(model_paths=[ONE_PATH])
check('one path refreshes one version', progress.synced, 1)
check('asking Civitai once for the model',
      [a for a in client.asked if a[0] == 'models'], [('models', [one_row['model_id']])])
check('and no images are fetched', [a for a in client.asked if a[0] == 'images'], [])
check('the description Civitai just gave is stored',
      db.get_civitai_model(one_row['model_id'])['description'], '<p>fresh</p>')

sync, client = service(models={})
progress = sync.sync_metadata(model_paths=[ONE_PATH])
check('a model Civitai no longer lists is not-found', progress.not_found, 1)
check('rather than an error', progress.errors, 0)

sync, client = service(models_raises=RuntimeError('Civitai is down'))
progress = sync.sync_metadata(model_paths=[ONE_PATH])
check('a fetch that fails ends the sync', progress.is_complete, True)
check('saying why', progress.error_messages,
      ["Could not get the models' details from Civitai: Civitai is down. Nothing was refreshed."])
# Counted, so the page shows the reason: it ended "0 errors", the message
# unseen, and nothing refreshed (#208).
check('and counted as an error, which the page shows', progress.errors, 1)

sync, client = service()
progress = sync.sync_metadata(model_paths=['/nothing/here.safetensors'])
check('a scope that matches nothing is complete at once', progress.is_complete, True)
check('with nothing to do', progress.total, 0)

# a row whose file has gone is dropped, on the evidence of that one row
GONE = os.path.join(facts['models_dir'], 'Lora', 'vanishing.safetensors')
io.open(GONE, 'wb').write(b'here for now')
db.upsert_version({'id': 70101, 'model_id': 70100, 'file_path': GONE,
                   'file_name': os.path.basename(GONE), 'file_size': 12,
                   'file_extension': '.safetensors', 'has_civitai_data': True,
                   'nsfw_level': 1})
db.upsert_civitai_model({'id': 70100, 'name': 'Vanishing', 'type': 'LORA',
                         'nsfw_level': 1}, from_civitai=True)
os.remove(GONE)
sync, client = service(models={})
progress = sync.sync_metadata(model_paths=[GONE])
check('a row whose file has gone is removed', progress.removed, 1)
check('and it really is gone', db.get_version(GONE), None)
check('with a message saying so', len(progress.error_messages), 1)

# a write failure per version is an error, not the end of the sync
sync, client = service(models={one_row['model_id']: model_payload(
    one_row['model_id'], [one_row['id']])})
real_write = sys.modules['model_manager.sync_service'].write_civitai_info
sys.modules['model_manager.sync_service'].write_civitai_info = lambda path, data: False
progress = sync.sync_metadata(model_paths=[ONE_PATH])
check('a version whose sidecar will not write is an error', progress.errors, 1)
check('naming it', 'could not write civitai.info' in progress.error_messages[0], True)
check('and the sync still finishes', progress.is_complete, True)
sys.modules['model_manager.sync_service'].write_civitai_info = real_write

# ------------------------------------------------------------ with the galleries
TWO_PATHS = facts['linked_paths'][:2]
rows = [db.get_version(p) for p in TWO_PATHS]
sync, client = service(
    models=payloads(rows),
    images=lambda version_id: {
        'images': [{'id': version_id, 'url': 'u%d' % version_id, 'meta': None}],
        'next_cursor': None},
    generation={r['id']: {'meta': {'prompt': 'fetched'}} for r in rows})
progress = sync.sync_metadata(model_paths=TWO_PATHS, include_images=True)
check('with images, the bar counts both passes', progress.total, 4)
check('a gallery is fetched per version',
      len([a for a in client.asked if a[0] == 'images']), 2)
check('and the prompts behind them in one pooled request',
      len([a for a in client.asked if a[0] == 'generation']), 1)

# A gallery's first page is fetched at the size it is paged in, so opening
# the model after a sync needs no request of its own. It was always 100.
opts.model_manager_sync_images_per_version = 30
sync, client = service(
    models=payloads(rows),
    images=lambda version_id: {
        'images': [{'id': version_id, 'url': 'u%d' % version_id, 'meta': None}],
        'next_cursor': None})
sync.sync_metadata(model_paths=TWO_PATHS, include_images=True)
check('a sync asks for each gallery at the sync\'s size set', client.limits, [30, 30])

# A size set by hand above 200 is kept to it, rather than failing every
# gallery's fetch; and Civitai is asked for at most 100 a request - the
# client asks for no more - so it comes in batches (#103).
opts.model_manager_sync_images_per_version = 300
sync, client = service(
    models=payloads(rows),
    images=lambda version_id: {
        'images': [{'id': version_id, 'url': 'u%d' % version_id, 'meta': None}],
        'next_cursor': None})
sync.sync_metadata(model_paths=TWO_PATHS, include_images=True)
check('a page size above what Civitai gives is asked for in batches of 100', client.limits, [100, 100])
opts.model_manager_sync_images_per_version = 100
stored = db.get_images(rows[0]['id'])
check('the gallery replaced what was there', len(stored), 1)
check('with the prompt that was looked up',
      stored[0]['meta']['prompt'], 'fetched')

# Where Civitai's next page starts is kept, as a sync of one model keeps it.
# Without it "Download More Images" asked for this first page again, and
# showed nothing new until a second click.
sync, client = service(
    models=payloads(rows),
    images=lambda version_id: {
        'images': [{'id': version_id, 'url': 'u%d' % version_id, 'meta': None}],
        'next_cursor': 'after-%d' % version_id})
sync.sync_metadata(model_paths=TWO_PATHS, include_images=True, include_prompts=False)
kept = db.get_version(TWO_PATHS[0])
check('the sync keeps the cursor to the next page of each gallery',
      kept['next_images_cursor'], 'after-%d' % kept['id'])
check('and when the gallery was synced', bool(kept['images_sync_last_date']), True)

# Declining the prompts used to replace each gallery with what /images says,
# which is meta: null - every prompt fetched before was lost. These use two
# single-version models no earlier check has synced, so each file keeps its
# own version and its own gallery.
KEEP_PATHS = facts['linked_paths'][4:6]
keep_rows = [db.get_version(p) for p in KEEP_PATHS]
KEEP_MODELS = payloads(keep_rows)
first = keep_rows[0]['id']


def gallery(url):
    """Each version's gallery: its own id, and one more new to it."""
    return lambda version_id: {
        'images': [{'id': version_id, 'url': url + str(version_id), 'meta': None},
                   {'id': version_id + 50000, 'url': 'new%d' % version_id, 'meta': None}],
        'next_cursor': None}


# A sync with prompts first, so there are prompts stored to lose.
sync, client = service(models=KEEP_MODELS, images=gallery('u'),
                       generation={r['id']: {'meta': {'prompt': 'fetched'}} for r in keep_rows})
sync.sync_metadata(model_paths=KEEP_PATHS, include_images=True)
check('a sync with prompts stores the prompt looked up',
      {img['id']: (img['meta'] or {}).get('prompt') for img in db.get_images(first)},
      {first: 'fetched', first + 50000: None})

sync, client = service(models=KEEP_MODELS, images=gallery('fresh'))
progress = sync.sync_metadata(model_paths=KEEP_PATHS, include_images=True,
                              include_prompts=False)
check('declining the prompts asks for none',
      [a for a in client.asked if a[0] == 'generation'], [])
stored = {img['id']: img for img in db.get_images(first)}
check('but the prompt already stored stays with its image',
      stored[first]['meta'], {'prompt': 'fetched'})
check('while everything else about the image is replaced by the fresh copy',
      stored[first]['url'], 'fresh%d' % first)
check('and an image with no prompt stored still has none', stored[first + 50000]['meta'], None)

# With the prompts wanted, only what is still missing is looked up.
sync, client = service(models=KEEP_MODELS, images=gallery('again'),
                       generation={r['id'] + 50000: {'meta': {'prompt': 'looked up'}}
                                   for r in keep_rows})
progress = sync.sync_metadata(model_paths=KEEP_PATHS, include_images=True)
asked_for = sorted(i for a in client.asked if a[0] == 'generation' for i in a[1])
check('the lookup asks only about images with no prompt yet',
      asked_for, sorted(r['id'] + 50000 for r in keep_rows))
stored = {img['id']: (img['meta'] or {}).get('prompt') for img in db.get_images(first)}
check('and both end up with theirs',
      (stored[first], stored[first + 50000]), ('fetched', 'looked up'))

held = sorted(img['id'] for img in db.get_images(kept['id']))
sync, client = service(
    models=payloads(rows),
    images_raises=RuntimeError('gallery gone'))
progress = sync.sync_metadata(model_paths=TWO_PATHS, include_images=True)
check('a gallery that will not load is an error per version', progress.errors, 2)
check('and leaves the gallery it had: a failure says nothing about what the version has',
      (len(held) > 0, sorted(img['id'] for img in db.get_images(kept['id']))), (True, held))
check('and leaves the cursor it had', db.get_version(TWO_PATHS[0])['next_images_cursor'],
      'after-%d' % kept['id'])
check('while the metadata half still succeeded', progress.synced, 2)

# a callback sees the work happen
seen = []
sync, client = service(
    models=payloads(rows))
sync.sync_metadata(model_paths=TWO_PATHS, callback=lambda p: seen.append(p.processed))
# Once before the models are fetched, then once per version.
check('the callback is told before it starts and after each version',
      len(seen), 3)

# cancelling
# As with sync_all, the flag is cleared on entry, so the cancel has to arrive
# while the sync is running - here from the callback, after the first version.
sync, client = service(
    models=payloads(rows),
    images={'images': [], 'next_cursor': None})
progress = sync.sync_metadata(model_paths=TWO_PATHS, include_images=True,
                              callback=lambda p: sync.cancel())
check('a cancelled metadata sync fetches no galleries',
      [a for a in client.asked if a[0] == 'images'], [])
check('and asks no checkpoint question',
      [a for a in client.asked if a[0] == 'types'], [])
check('while still finishing', progress.is_complete, True)

# ------------------------------------------ models the batch leaves out (#262)
# Civitai's batch leaves out models that exist. Each is asked alone, and only
# a 404 is "not on Civitai" - kept on the model, so it is not asked again.
MID, VID = one_row['model_id'], one_row['id']
sidecar_of = sys.modules['model_manager.sync_service'].get_metadata_paths
asking = ('models', 'models without nsfw', 'model')


def gone_at(model_id):
    """When Civitai answered 404 for the model, as stored."""
    try:
        with db._cursor() as cursor:
            cursor.execute("SELECT civitai_gone_at FROM models WHERE id = ?", (model_id,))
            return cursor.fetchone()[0]
    except Exception as error:
        return 'no answer: %s' % error


def kept(stamp):
    return bool(stamp) and not str(stamp).startswith('no answer')


sync, client = service(models={MID: model_payload(MID, [VID])})
progress = sync.sync_metadata(model_paths=[ONE_PATH])
check('a batch that leaves nothing out costs no request more',
      [a for a in client.asked if a[0] in asking], [('models', [MID])])

alone = model_payload(MID, [VID], description='<p>asked alone</p>')
sync, client = service(models={}, singles={MID: alone})
progress = sync.sync_metadata(model_paths=[ONE_PATH])
check('a model the batch leaves out, that exists, is refreshed: asked alone',
      (progress.synced, progress.not_found, progress.errors), (1, 0, 0))
check('its details written from that answer', db.get_civitai_model(MID)['description'], '<p>asked alone</p>')
check('and its sidecar',
      json.loads(io.open(sidecar_of(ONE_PATH)[0], encoding='utf-8').read()).get('description'),
      '<p>asked alone</p>')
check('asked by the batch, then alone - never by a batch without NSFW',
      [a for a in client.asked if a[0] in asking], [('models', [MID]), ('model', MID)])
check('a checkpoint found alone is asked whether it is trained or merged',
      ('types', [MID]) in client.asked, True)

sync, client = service(models={}, singles={MID: None})
progress = sync.sync_metadata(model_paths=[ONE_PATH])
check('one Civitai answers 404 for alone is not on Civitai, not an error',
      (progress.not_found, progress.errors), (1, 0))
check('and its 404 is kept on the model', kept(gone_at(MID)), True)

sync, client = service(models={}, singles={MID: alone})
progress = sync.sync_metadata(model_paths=[ONE_PATH])
check('a model with a kept 404 is not asked alone again', [a for a in client.asked if a[0] == 'model'], [])
check('and is still not on Civitai', (progress.not_found, progress.errors), (1, 0))

# Force sync is the way back: it finds the file by its hashes.
stamped = gone_at(MID)
sync, client = service(by_hash={hashes.sha256: version_payload(VID, MID)}, model=model_payload(MID, [VID]))
sync.sync_all(model_paths=[ONE_PATH], force=True, max_workers=1)
check('Force sync finds a model with a kept 404 by its file, and clears the 404',
      (kept(stamped), gone_at(MID)), (True, None))

for label, raised in (('a timeout', CivitaiAPIError('timed out')),
                      ('a 429 still refused after the waits', CivitaiRateLimitError('too many requests'))):
    sync, client = service(models={}, singles={MID: raised})
    progress = sync.sync_metadata(model_paths=[ONE_PATH])
    said = [line['text'] for line in console.since(progress.log_from)[0]]
    check('%s: a model that could not be asked alone is an error, not "not on Civitai"' % label,
          (progress.not_found, progress.errors), (0, 1))
    check('%s: naming the file' % label,
          any(os.path.basename(ONE_PATH) in m for m in progress.error_messages), True)
    check('%s: the reason in the log' % label, any(str(raised) in t for t in said), True)
    check('%s: and no 404 kept' % label, gone_at(MID), None)

# The identifying sync's sidecar step files a file under a model Civitai
# answers 404 for: that 404 is kept too.
ORPHAN = os.path.join(facts['models_dir'], 'Lora', 'of_a_deleted_model.safetensors')
io.open(ORPHAN, 'wb').write(b'weights of a model Civitai deleted')
orphan_sidecar = fixtures.sidecar(ORPHAN, model_payload(70500, [70501], model_type='LORA'))
sync, client = service(model=None)
sync.sync_model(ORPHAN, force=True)
check('a file filed from its sidecar, its model a 404', (db.get_version(ORPHAN) or {}).get('id'), 70501)
check('keeps that 404 on the model: no metadata sync asks again', kept(gone_at(70500)), True)
db.delete_version(ORPHAN)
os.remove(ORPHAN)
os.remove(orphan_sidecar)

# --------------------------------------------------------- classifying checkpoints
sync, client = service(types={CHECKPOINT_ID: 'Merge'})
check('the checkpoints among a batch are classified',
      sync._classify_checkpoints({CHECKPOINT_ID: {'type': 'Checkpoint'},
                                  999: {'type': 'LORA'}}), 1)
check('and only they were asked about', client.asked[-1], ('types', [CHECKPOINT_ID]))

sync, client = service()
check('a batch with no checkpoints asks nothing',
      sync._classify_checkpoints({1: {'type': 'LORA'}, 2: None}), 0)
check('really nothing', client.asked, [])

sync, client = service(types_raises=RuntimeError('classify failed'))
check('a classification that fails is not a crash',
      sync._classify_checkpoints({CHECKPOINT_ID: {'type': 'Checkpoint'}}), 0)

# --------------------------------------------------------------- the dials
sync, client = service()
sync.client.rate_limiter = TokenBucketRateLimiter(1.0, 1)
check('a slow rate still gets a floor of threads', sync._workers_for_rate(), 4)
sync.client.rate_limiter = TokenBucketRateLimiter(8.0, 8)
check('a faster one gets a thread per request per second',
      sync._workers_for_rate(), 8)
sync.client.rate_limiter = TokenBucketRateLimiter(100.0, 100)
check('and it is capped', sync._workers_for_rate(), 12)
sync.client.rate_limiter = None
check('a client with no limiter falls back to the default',
      sync._workers_for_rate(), 4)

opts.model_manager_hash_threads = 6
check('the hash thread count comes from the setting', configured_hash_threads(), 6)
opts.model_manager_hash_threads = 0
check('a nonsense setting is brought back into range',
      configured_hash_threads() >= 1, True)
opts.model_manager_hash_threads = 999
check('and so is an absurd one', configured_hash_threads() <= 32, True)
opts.model_manager_hash_threads = 4

# --------------------------------------------------------------- the windows
check('the windows are offered shortest first',
      [days for _, days in SYNC_WINDOWS], sorted(days for _, days in SYNC_WINDOWS))
check('a cutoff is a timestamp in the past', window_cutoff(1) < window_cutoff(0), True)

counts = sync_window_counts()
check('every window is counted', len(counts), len(SYNC_WINDOWS))
check('each with its label and number',
      sorted(counts[0]), ['days', 'label', 'versions'])
check('a longer window selects no more than a shorter one',
      counts[-1]['versions'] <= counts[0]['versions'], True)

downloaded = sync_window_counts(basis='downloaded')
check('the download windows run the other way, and are counted separately',
      len(downloaded), len(SYNC_WINDOWS))
check('narrowing to one path narrows every window',
      all(w['versions'] <= 1 for w in sync_window_counts([ONE_PATH])), True)

# ------------------------------------------ a file filed by its bytes (#460)
# A row the metadata sync finds under a version whose list does not hold its
# bytes, or a version its model no longer lists, is asked about by hash again
# and filed where Civitai's lookup names its bytes - never written as the
# model's first listed version, as before. Civitai's answer is kept while the
# WebUI runs, so it is asked once.
import model_manager.sync_service as sync_mod            # noqa: E402
from model_manager.hashing import fingerprint            # noqa: E402
from model_manager.remembered import Remembered          # noqa: E402
from model_manager.storage import get_metadata_paths     # noqa: E402

HASHER = SyncService(client=None)
OTHER = 'ab' * 32


def forget_answers():
    """A WebUI started afresh: no answer of Civitai's kept."""
    sync_mod.LOOKED_UP = Remembered(5000)


def placed(name, model_id, version_id, file_id=None, mark=True, not_found=False):
    """A held file and its row as an earlier sync left them, its sidecar marked."""
    path = os.path.join(facts['models_dir'], 'Lora', name)
    io.open(path, 'wb').write(('the bytes of ' + name).encode())
    found = HASHER.calculate_hashes(path)
    db.upsert_civitai_model({'id': model_id, 'name': 'Stored %d' % model_id, 'type': 'LORA',
                             'description': 'old'}, from_civitai=True)
    db.upsert_version({'file_path': path, 'file_name': name, 'id': version_id, 'model_id': model_id,
                       'civitai_file_id': file_id, 'has_civitai_data': True,
                       'file_hashes': HASHER._hashes_to_dict(found),
                       'hashes_checked': fingerprint(path) if mark else None})
    if not_found:
        db.set_lookup_failed(path)
    io.open(get_metadata_paths(path)[0], 'w', encoding='utf-8').write('{"marker": "%s"}' % name)
    return path, found


def listing(version_id, model_id, *files):
    """A version as Civitai lists it, its files (id, SHA-256 or None) - upper case, as Civitai sends it."""
    version = version_payload(version_id, model_id)
    version['files'] = [{'id': file_id, 'name': 'f%d.safetensors' % file_id, 'type': 'Model',
                         'hashes': {'SHA256': sha.upper()} if sha else {}} for file_id, sha in files]
    return version


def model_of(model_id, *versions):
    payload = model_payload(model_id, [], model_type='LORA')
    payload['modelVersions'] = list(versions)
    return payload


def sidecar(path):
    return json.load(io.open(get_metadata_paths(path)[0], encoding='utf-8'))


def stored_gallery(version_id, image_id):
    db.replace_first_page(version_id, [{'id': image_id, 'url': 'kept%d' % image_id, 'meta': None}], None)


by_hash_asked = lambda c: [a[1] for a in c.asked if a[0] == 'by_hash']
no_images = lambda version_id: {'images': [], 'next_cursor': None}
row_of = lambda path: (db.get_version(path) or {})

# A version of another model holds its bytes - its version moved between models on Civitai.
forget_answers()
MOVED, moved = placed('moved_away.safetensors', 96100, 96102, file_id=961011)
x_version = listing(96201, 96200, (962011, moved.sha256))
sync, client = service(models={96100: model_of(96100, listing(96102, 96100, (961021, OTHER)))},
                       by_hash={moved.sha256: x_version}, model=model_of(96200, x_version),
                       images=lambda version_id: {'images': [{'id': version_id + 1, 'url': 'n%d' % version_id,
                                                              'meta': None}], 'next_cursor': None})
progress = sync.sync_metadata(model_paths=[MOVED], include_images=True)
check('another model\'s version holds its bytes: filed there, with that file\'s id, its sidecar that version\'s',
      (row_of(MOVED).get('id'), row_of(MOVED).get('civitai_file_id'),
       (sidecar(MOVED).get('modelVersions') or [{}])[0].get('id')), (96201, 962011, 96201))
check('and the model it was filed under, holding no other file, forgotten', db.get_civitai_model(96100), None)
check('the version it was filed under: its gallery not asked for; the one Civitai named, once',
      [a for a in client.asked if a[0] == 'images'], [('images', 96201)])
check('the bar ends with every step counted', (progress.processed, progress.total, progress.errors),
      (progress.total, progress.total, 0))
check('and Civitai\'s answer is kept nowhere Send reads', db.resolved_hashes([moved.sha256.lower()]), {})

# Another version of the same model holds its bytes.
forget_answers()
SAME, same = placed('same_model.safetensors', 96300, 96301)
other_version = listing(96302, 96300, (963021, same.sha256))
both = model_of(96300, listing(96301, 96300, (963011, OTHER)), other_version)
sync, client = service(models={96300: both}, by_hash={same.sha256: other_version}, model=both)
sync.sync_metadata(model_paths=[SAME])
check('another version of its model holds its bytes: filed there',
      (row_of(SAME).get('id'), row_of(SAME).get('civitai_file_id')), (96302, 963021))

# Its version gone from its model's list, Civitai having named that version: left as it is.
forget_answers()
KEPT, kept_hashes = placed('kept_version.safetensors', 96400, 96401)
stored_gallery(96401, 964019)
sync_mod.LOOKED_UP[kept_hashes.sha256.lower()] = 96401
sync, client = service(models={96400: model_of(96400, listing(96402, 96400, (964021, OTHER)))},
                       images=no_images)
sync.sync_metadata(model_paths=[KEPT], include_images=True)
check('its version no longer listed, Civitai having named it: its version, sidecar and gallery kept',
      (row_of(KEPT).get('id'), sidecar(KEPT), [img['id'] for img in db.get_images(96401)]),
      (96401, {'marker': 'kept_version.safetensors'}, [964019]))
check('and its model\'s own fields refreshed all the same',
      (db.get_civitai_model(96400) or {}).get('description'), '<p>fresh</p>')

# The full sync, the lookup's version not in its model's list.
forget_answers()
UNLISTED, unlisted = placed('unlisted_full.safetensors', 96500, 96501)
stored_gallery(96501, 965019)
u_version = listing(96501, 96500, (965011, unlisted.sha256))
sync, client = service(by_hash={unlisted.sha256: u_version},
                       model=model_of(96500, listing(96502, 96500, (965021, OTHER))), images=no_images)
sync.sync_model(UNLISTED, force=True)
listed_now, _ = db.get_civitai_versions(96500)
check('the full sync, the lookup\'s version not in its model\'s list: filed as that version',
      (row_of(UNLISTED).get('id'), row_of(UNLISTED).get('civitai_file_id')), (96501, 965011))
check('with its model\'s row from the model, its stored list Civitai\'s',
      ((db.get_civitai_model(96500) or {}).get('name'), [v.get('id') for v in listed_now or []]),
      ('Model 96500', [96502]))
check('its sidecar the model\'s payload with that version first',
      ((sidecar(UNLISTED).get('modelVersions') or [{}])[0].get('id'), sidecar(UNLISTED).get('name')),
      (96501, 'Model 96500'))
check('its stored gallery as it was, not asked for',
      ([img['id'] for img in db.get_images(96501)], [a for a in client.asked if a[0] == 'images']),
      ([965019], []))

# Asked once: an answer naming its own version, and a 404, are not asked again.
forget_answers()
OWN, own = placed('own_answer.safetensors', 96600, 96601)
MARKED, marked = placed('not_known.safetensors', 96700, 96701, not_found=True)
own_version = listing(96601, 96600, (966011, OTHER))
lists = {96600: model_of(96600, own_version), 96700: model_of(96700, listing(96701, 96700, (967011, OTHER)))}
sync, client = service(models=lists, by_hash={own.sha256: own_version}, model=lists[96600])
sync.sync_metadata(model_paths=[OWN, MARKED])
first_asks = by_hash_asked(client)
io.open(get_metadata_paths(OWN)[0], 'w', encoding='utf-8').write('{"marker": "before the second sync"}')
sync, client = service(models=lists, by_hash={own.sha256: own_version}, model=lists[96600])
sync.sync_metadata(model_paths=[OWN, MARKED])
check('asked once: its own version named, then not asked again; a file Civitai knew none of, never',
      (first_asks, by_hash_asked(client)), ([own.sha256], []))
check('the one its own version named is written as ever by the next sync: its sidecar the model\'s',
      sidecar(OWN).get('name'), 'Model 96600')
forget_answers()
sync, client = service(models=lists, by_hash={own.sha256: own_version}, model=lists[96600])
sync.sync_metadata(model_paths=[OWN, MARKED])
check('the WebUI started again: asked once more, the not-known file still not', by_hash_asked(client), [own.sha256])

# Nothing compared, so nothing asked: a list with a file Civitai gives no
# SHA-256, a many-models answer carrying no hashes at all, hashes not read
# from the file, a file changed since its hashes were read.
forget_answers()
NOSHA, _ = placed('no_sha_listed.safetensors', 97300, 97301)
NOHASHES, _ = placed('no_hashes_at_all.safetensors', 97400, 97401)
UNMARKED, _ = placed('unmarked_listed.safetensors', 97500, 97501, mark=False)
CHANGED_SINCE, _ = placed('changed_since.safetensors', 97600, 97601)
io.open(CHANGED_SINCE, 'ab').write(b' and more')
bare = listing(97401, 97400, (974011, None))
lists = {97300: model_of(97300, listing(97301, 97300, (973011, OTHER), (973012, None))),
         97400: model_of(97400, bare),
         97500: model_of(97500, listing(97501, 97500, (975011, OTHER))),
         97600: model_of(97600, listing(97601, 97600, (976011, OTHER)))}
sync, client = service(models=lists, by_hash={})
sync.sync_metadata(model_paths=[NOSHA, NOHASHES, UNMARKED])
check('a listed file without a SHA-256, a list without hashes, hashes not the file\'s own: nothing asked, each written as ever',
      (by_hash_asked(client), [sidecar(p).get('name') for p in (NOSHA, NOHASHES, UNMARKED)]),
      ([], ['Model 97300', 'Model 97400', 'Model 97500']))
sync, client = service(models=lists, by_hash={})
sync._sync_files = lambda paths, **kw: None
sync.sync_metadata(model_paths=[CHANGED_SINCE])
check('a file changed since its hashes were read: not asked about here, written as ever',
      (list(getattr(sync, '_recheck', [])), sidecar(CHANGED_SINCE).get('name')), ([], 'Model 97600'))

# Found by its BLAKE3, the SHA-256 unknown: the answer kept by its SHA-256 all the same.
forget_answers()
OTHERKIND, otherkind = placed('other_kind.safetensors', 96900, 96901)
ok_version = listing(96901, 96900, (969011, OTHER))
whole = ModelHasher.calculate_all(OTHERKIND)
for _ in range(2):
    sync, client = service(models={96900: model_of(96900, ok_version)}, by_hash={whole.blake3: ok_version},
                           model=model_of(96900, ok_version))
    sync.sync_metadata(model_paths=[OTHERKIND])
check('found by its BLAKE3: kept by its SHA-256, and not asked again', by_hash_asked(client), [])

# Found by part of its bytes alone - AutoV2, SHA-256's first ten characters -
# under another version: not moved, and not asked again.
forget_answers()
PARTIAL, partial = placed('partial_match.safetensors', 97700, 97701)
p_list = model_of(97700, listing(97701, 97700, (977011, OTHER)))
elsewhere = listing(97801, 97800, (978011, None))
for _ in range(2):
    sync, client = service(models={97700: p_list}, by_hash={partial.autov2: elsewhere},
                           model=model_of(97800, elsewhere))
    sync.sync_metadata(model_paths=[PARTIAL])
check('found by part of its bytes alone under another version: left where it is, not asked again',
      (row_of(PARTIAL).get('id'), by_hash_asked(client)), (97701, []))

# A file id its version's list says it is not: what an earlier move left on
# it, another version's file and its details. Emptied, the six of them, where
# its own bytes are none of its version's listed files, each with a SHA-256.
SIX = ('civitai_file_id', 'civitai_file_type', 'fp', 'size', 'format', 'civitai_primary')


def held_another(path, file_id):
    """The row as a move left it: another version's file id and its details."""
    with db._cursor() as cursor:
        cursor.execute("UPDATE files SET civitai_file_id = ?, civitai_file_type = 'Model', fp = 'fp16', "
                       "size = 'pruned', format = 'SafeTensor', civitai_primary = 1 WHERE file_path = ?",
                       (file_id, path))


file_fields = lambda path: tuple(row_of(path).get(c) for c in SIX)
HELD = (998877, 'Model', 'fp16', 'pruned', 'SafeTensor', 1)
EMPTY = (None,) * 6

forget_answers()
STALE, stale = placed('stale_id.safetensors', 98100, 98101)
held_another(STALE, 998877)
NAMED, named = placed('f981021.safetensors', 98100, 98102)
held_another(NAMED, 981021)
s_list = model_of(98100, listing(98101, 98100, (981011, OTHER)), listing(98102, 98100, (981021, OTHER)))
sync_mod.LOOKED_UP[stale.sha256.lower()] = 98101
sync_mod.LOOKED_UP[named.sha256.lower()] = 98102
sync, client = service(models={98100: s_list})
sync.sync_metadata(model_paths=[STALE, NAMED])
check('its own bytes none of its version\'s files, Civitai naming that version: its six file fields emptied',
      (row_of(STALE).get('id'), file_fields(STALE)), (98101, EMPTY))
check('a listed file of its name, its bytes another\'s: emptied all the same',
      (row_of(NAMED).get('id'), file_fields(NAMED)), (98102, EMPTY))

# Asked about by hash, Civitai naming its own version: emptied as it is written.
forget_answers()
ASKED, asked = placed('stale_asked.safetensors', 98200, 98201)
held_another(ASKED, 998877)
a_version = listing(98201, 98200, (982011, OTHER))
sync, client = service(models={98200: model_of(98200, a_version)}, by_hash={asked.sha256: a_version},
                       model=model_of(98200, a_version))
sync.sync_metadata(model_paths=[ASKED])
check('asked about by hash, Civitai naming its own version: its six file fields emptied',
      (by_hash_asked(client), row_of(ASKED).get('id'), file_fields(ASKED)), ([asked.sha256], 98201, EMPTY))

# Nothing to compare by, or hashes not the file's own: kept.
forget_answers()
PART_LIST, part_list = placed('partly_hashed.safetensors', 98300, 98301)
held_another(PART_LIST, 998877)
p_version = listing(98301, 98300, (983011, None), (983012, OTHER))
sync, client = service(by_hash={part_list.sha256: p_version}, model=model_of(98300, p_version))
sync.sync_model(PART_LIST, force=True)
check('a listed file without a SHA-256: the file fields kept', file_fields(PART_LIST), HELD)

forget_answers()
BARE, bare_hashes = placed('bare_list.safetensors', 98400, 98401)
held_another(BARE, 998877)
UNTRUSTED, _ = placed('untrusted_held.safetensors', 98500, 98501, mark=False)
held_another(UNTRUSTED, 998877)
sync_mod.LOOKED_UP[bare_hashes.sha256.lower()] = 98401
sync, client = service(models={98400: model_of(98400, listing(98401, 98400, (984011, None))),
                               98500: model_of(98500, listing(98501, 98500, (985011, OTHER)))})
sync.sync_metadata(model_paths=[BARE, UNTRUSTED])
check('a list without hashes, and hashes not the file\'s own: the file fields kept',
      (file_fields(BARE), file_fields(UNTRUSTED)), (HELD, HELD))

# Civitai knowing none of its hashes (its not-found mark), its version listing others: emptied too.
forget_answers()
UNKNOWN_HERE, _ = placed('stale_not_found.safetensors', 98600, 98601, not_found=True)
held_another(UNKNOWN_HERE, 998877)
sync, client = service(models={98600: model_of(98600, listing(98601, 98600, (986011, OTHER)))})
sync.sync_metadata(model_paths=[UNKNOWN_HERE])
check('Civitai knowing none of its hashes, its version listing others\': its six file fields emptied',
      (by_hash_asked(client), file_fields(UNKNOWN_HERE)), ([], EMPTY))

# The full sync, the lookup naming a version its model does not list, holding others' bytes: emptied.
forget_answers()
GONE_LIST, gone_list = placed('stale_unlisted.safetensors', 98700, 98701)
held_another(GONE_LIST, 998877)
g_version = listing(98701, 98700, (987011, OTHER))
sync, client = service(by_hash={gone_list.sha256: g_version},
                       model=model_of(98700, listing(98702, 98700, (987021, OTHER))))
sync.sync_model(GONE_LIST, force=True)
check('the full sync, its version not in its model\'s list and holding others\' bytes: emptied',
      (row_of(GONE_LIST).get('id'), file_fields(GONE_LIST)), (98701, EMPTY))

# Kept: a version listing no files, and a file changed since its hashes were read.
forget_answers()
NO_FILES, _ = placed('no_files_listed.safetensors', 98800, 98801)
held_another(NO_FILES, 998877)
nf_version = listing(98801, 98800)
sync, client = service(by_hash={_.sha256: nf_version}, model=model_of(98800, nf_version))
sync.sync_model(NO_FILES, force=True)
CHANGED_HELD, changed_held = placed('changed_held.safetensors', 98900, 98901)
held_another(CHANGED_HELD, 998877)
io.open(CHANGED_HELD, 'ab').write(b' and more')
sync_mod.LOOKED_UP[changed_held.sha256.lower()] = 98901
sync, client = service(models={98900: model_of(98900, listing(98901, 98900, (989011, OTHER)))})
sync._sync_files = lambda paths, **kw: None
sync.sync_metadata(model_paths=[CHANGED_HELD])
check('a version listing no files, and a file changed since its hashes were read: the file fields kept',
      (file_fields(NO_FILES), file_fields(CHANGED_HELD)), (HELD, HELD))

# Found by part of its bytes alone - a modified copy, its CRC32 a listed file's: that file's id kept.
forget_answers()
COPY, _ = placed('modified_copy.safetensors', 99000, 99001)
copy_all = ModelHasher.calculate_all(COPY)
c_version = listing(99001, 99000, (990011, OTHER))
c_version['files'][0]['hashes']['CRC32'] = copy_all.crc32.upper()
sync, client = service(by_hash={copy_all.crc32: c_version}, model=model_of(99000, c_version))
sync.sync_model(COPY, force=True)
check('found by part of its bytes alone, a listed file\'s CRC32: that file\'s id kept',
      (row_of(COPY).get('id'), row_of(COPY).get('civitai_file_id')), (99001, 990011))

# A model of two files: one listed by its bytes, one on a dropped version.
forget_answers()
LISTED_A, a_hashes = placed('two_files_a.safetensors', 96800, 96801)
DROPPED_B, b_hashes = placed('two_files_b.safetensors', 96800, 96802)
two = model_of(96800, listing(96801, 96800, (968011, a_hashes.sha256)))
sync, client = service(models={96800: two}, by_hash={}, model=two)
sync.sync_metadata(model_paths=[LISTED_A, DROPPED_B])
check('a model of two files: the listed one written as ever, the dropped one asked about',
      (row_of(LISTED_A).get('civitai_file_id'), sidecar(LISTED_A).get('name'), by_hash_asked(client)[:1]),
      (968011, 'Model 96800', [b_hashes.sha256]))

# Civitai cannot be asked.
forget_answers()
ERRED, erred = placed('civitai_down.safetensors', 97000, 97001)
e_list = model_of(97000, listing(97001, 97000, (970011, OTHER)))
sync, client = service(models={97000: e_list}, raises=CivitaiAPIError('Civitai is down'), model=e_list)
sync.client.patiently = lambda: __import__('contextlib').nullcontext()
sync.sync_metadata(model_paths=[ERRED])
check('Civitai cannot be asked: row and sidecar untouched, asked again, no answer kept',
      (row_of(ERRED).get('id'), sidecar(ERRED), by_hash_asked(client).count(erred.sha256) >= 2,
       sync_mod.LOOKED_UP.get(erred.sha256.lower())),
      (97001, {'marker': 'civitai_down.safetensors'}, True, None))

# Untrusted hashes on a dropped version, and a 404 on one: left as they are.
forget_answers()
UNTRUSTED, untrusted = placed('untrusted.safetensors', 97100, 97101, mark=False)
stored_gallery(97101, 971019)
sync, client = service(models={97100: model_of(97100, listing(97102, 97100, (971021, OTHER)))},
                       images=no_images)
sync.sync_metadata(model_paths=[UNTRUSTED], include_images=True)
check('hashes not read from the file, its version dropped: not asked about, and left as it is',
      (by_hash_asked(client), row_of(UNTRUSTED).get('id'), sidecar(UNTRUSTED), [i['id'] for i in db.get_images(97101)]),
      ([], 97101, {'marker': 'untrusted.safetensors'}, [971019]))

forget_answers()
NOTFOUND, notfound = placed('dropped_404.safetensors', 97200, 97201)
stored_gallery(97201, 972019)
nf_list = model_of(97200, listing(97202, 97200, (972021, OTHER)))
for _ in range(2):
    sync, client = service(models={97200: nf_list}, by_hash={}, model=nf_list, images=no_images)
    sync.sync_metadata(model_paths=[NOTFOUND], include_images=True)
check('its version dropped and Civitai knowing none of its hashes: left as it is at the next sync too',
      (row_of(NOTFOUND).get('id'), sidecar(NOTFOUND), [i['id'] for i in db.get_images(97201)], by_hash_asked(client)),
      (97201, {'marker': 'dropped_404.safetensors'}, [972019], []))

# ------------------------------------------------------------- the progress dict
progress = SyncProgress(total=10, processed=4, synced=3, not_found=1)
check('progress reports what the bar needs',
      sorted(progress.to_dict()),
      ['added', 'cancelled', 'cancelling', 'current_model', 'error_messages', 'errors', 'found_twice', 'is_complete',
       'kept_unseen', 'log_from', 'moved', 'not_found', 'not_moved', 'processed', 'removed', 'skipped', 'synced',
       'total'])

# ------------------------------------------------------- a payload with no type
# A sync stored a model whose payload had no type as a Checkpoint: a type it
# made up, which the no-clobber rule took for a real one - a LORA already
# known became a Checkpoint. No type is Unknown, which keeps what is stored.
TYPED = os.path.join(facts['models_dir'], 'Lora', 'typed_lora.safetensors')
io.open(TYPED, 'wb').write(b'typed')
db.upsert_civitai_model({'id': 90100, 'name': 'Known LoRA', 'type': 'LORA'}, from_civitai=True)
untyped = model_payload(90100, [90101])
del untyped['type']
SyncService(client=None)._update_database(TYPED, untyped, HashResult.from_stored({}))
check('a payload with no type leaves a known type alone', db.get_civitai_model(90100)['type'], 'LORA')

FRESH_FILE = os.path.join(facts['models_dir'], 'Lora', 'fresh_untyped.safetensors')
io.open(FRESH_FILE, 'wb').write(b'fresh')
fresh = model_payload(90200, [90201])
del fresh['type']
SyncService(client=None)._update_database(FRESH_FILE, fresh, HashResult.from_stored({}))
check('and a new model with no type is Unknown, not a Checkpoint',
      db.get_civitai_model(90200)['type'], 'Unknown')

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
