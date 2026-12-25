"""
Downloading a model: where it lands, what goes wrong, and what is written beside it.

Nothing here reaches Civitai. `requests` is swapped for a fake whose sessions
hand back scripted responses, so the retry rules, the cancel check and the
HTTP error cases can all be driven without a network - including the ones that
only happen when a download fails halfway through.
"""
import io
import json
import os
import shutil
import sys
import time
import types

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

# A failure naming the settings' ⚙ crashed the report on Windows' console
# (cp1252), and hid which check had failed.
sys.stdout.reconfigure(errors='backslashreplace')

import webui_stub                                       # noqa: E402

WORK = os.path.join(TESTS, 'work', 'download')
shutil.rmtree(WORK, ignore_errors=True)
MODELS = os.path.join(WORK, 'models')
CKPT_DIR = os.path.join(MODELS, 'Stable-diffusion')
os.makedirs(CKPT_DIR)

opts = webui_stub.install(models_path=MODELS)
cmd_opts = sys.modules['modules'].shared.cmd_opts

import requests as real_requests                         # noqa: E402
from model_manager import download_service as ds         # noqa: E402
from model_manager.download_service import (             # noqa: E402
    DownloadProgress, DownloadService, get_download_service,
)

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


# What comes back after a restart is kept here, never in a database
# (DownloadService.store): this install's rows, in the list's order.
kept = {'rows': []}
DownloadService.store = (lambda: [dict(row) for row in kept['rows']],
                         lambda rows: kept.__setitem__('rows', [dict(row) for row in rows]))
# The library's files of a Civitai file, by its id - none unless a check puts
# some here (DownloadService.library).
# What each file is, as a sync read it: None, not read, unless a check says.
in_library = {}
file_types = {}
DownloadService.library = lambda file_id: [(path, file_types.get(path)) for path in in_library.get(file_id, [])]

# Retries sleep for three seconds each; the test does not need to.
ds.time = types.SimpleNamespace(sleep=lambda seconds: None)
# A stretch of the example files, 300 bytes of four; and the wait between its
# tries, which starts at a second.
ds.STRETCH = 75
ds.TRY_AGAIN_IN = 0.01


# --------------------------------------------------------------- the progress
p = DownloadProgress(version_id=1)
check('nothing downloaded yet is nought percent', p.percent, 0)
check('and not complete', p.is_complete, False)

p.total_bytes, p.downloaded_bytes = 1000, 333
check('percent is the ratio', round(p.percent, 1), 33.3)
check('and it is rounded on the way out', p.to_dict()['percent'], 33.3)

for status, complete in (('pending', False), ('downloading', False), ('finishing', False),
                         ('complete', True), ('error', True), ('cancelled', True)):
    p.status = status
    check('%s means complete=%s' % (status, complete), p.is_complete, complete)

p = DownloadProgress(version_id=7, file_name='f.safetensors')
check('the dict carries what the UI polls for',
      sorted(p.to_dict()), ['checking', 'downloaded_bytes', 'error', 'eta_seconds', 'file_id', 'file_name', 'file_path',
                            'filed', 'page_url', 'percent', 'speed_bps', 'stalled', 'started_over', 'status', 'sync_error', 'synced',
                            'total_bytes', 'version_id', 'waiting_for', 'waiting_limit'])

# ------------------------------------------------------ how fast, how long (#36)
# Measured where every chunk is seen, over the last 5 seconds, so it does not
# jump with each chunk; nothing said before a second's worth, and nothing for
# 5 seconds is "stalled", not 0 B/s. The clock is the caller's here.
MB = 1024 * 1024
p = DownloadProgress(version_id=8, total_bytes=100 * MB, status='downloading')
p.record(now=0.0)
check('before a second\'s worth, no speed yet', p.rate(now=0.5), (None, None, False))
for t in range(1, 21):                       # 10 MB/s for 2 s, a chunk each 0.1 s
    p.downloaded_bytes = t * MB
    p.record(now=t / 10)
speed, left, stalled = p.rate(now=2.0)
check('a steady 10 MB/s reads as that, with the time left from it',
      [round(speed / MB, 1), round(left), stalled], [10.0, 8, False])
for t in range(21, 71):                      # then 2 MB/s for 25 s: a chunk each 0.5 s
    p.downloaded_bytes = 20 * MB + (t - 20) * MB
    p.record(now=2.0 + (t - 20) * 0.5)
check('after a slowdown, the last 5 seconds decide - not the start',
      round(p.rate(now=27.0)[0] / MB, 1), 2.0)
# What came before its turn counts as it comes, and once: not again as it is written (#492).
early = DownloadProgress(version_id=9, total_bytes=100 * MB, status='downloading')
early.record(now=0.0)
came = [early.to_dict()['downloaded_bytes']]
for step in ('arrive', 'add', 'arrive', 'let_go'):
    if hasattr(early, step):
        getattr(early, step)(*([30 * MB] if step != 'let_go' else []))
    came.append(early.to_dict()['downloaded_bytes'] // MB)
    if step == 'add':
        came.append(early.to_dict()['percent'])
check('bytes waiting for their turn count on the row as they come, once, and are dropped with the rest of them',
      came, [0, 30, 30, 30.0, 60, 30])
real_clock, ds._clock = ds._clock, (lambda: at_second)
early = DownloadProgress(version_id=10, total_bytes=100 * MB, status='downloading')
early.record(now=0.0)
for at_second in range(1, 11):                # 3 MB/s, none of it written yet; then all of it at once
    (early.arrive if hasattr(early, 'arrive') else (lambda count: early.record()))(3 * MB)
before = early.rate()
early.add(30 * MB)
check('and so does the speed: what is written at once, its turn come, is no burst, and waiting for it no stall',
      [[round((speed or 0) / MB, 1), round(left or 0), stalled] for speed, left, stalled in (before, early.rate())],
      [[3.0, 23, False]] * 2)
ds._clock = lambda: 27.0
sent = p.to_dict()
ds._clock = real_clock
check('and the page is sent it, in whole bytes a second and seconds',
      [sent['speed_bps'], sent['eta_seconds'], sent['stalled']], [2 * MB, round(30 * MB / (2 * MB)), False])
check('nothing for 5 seconds is stalled: no speed, no time left', p.rate(now=32.5), (None, None, True))
p.restart_rate()
p.downloaded_bytes = 0
p.record(now=40.0)
check('a retry starts the measure afresh', p.rate(now=40.5), (None, None, False))
check('and no data at all for 5 seconds is stalled too', p.rate(now=45.0), (None, None, True))
for status in ('pending', 'finishing', 'complete', 'error', 'cancelled'):
    p.status = status
    check(f'{status}: no speed at all', p.rate(now=40.5), (None, None, False))


# ------------------------------------------------------------ which file to take
FILES = [{'id': 11, 'name': 'full.safetensors'},
         {'id': 22, 'name': 'pruned.safetensors', 'primary': True},
         {'id': 33, 'name': 'other.safetensors'}]
pick = ds.pick_file_index
check('an id wins, wherever it sits in the list', pick(FILES, file_id=33), 2)
check('an id beats an index too', pick(FILES, file_index=0, file_id=33), 2)
check('an id nobody has falls back to the index', pick(FILES, file_index=0, file_id=99), 0)
check('an index is honoured', pick(FILES, file_index=2), 2)
check('an index off the end falls back to the primary', pick(FILES, file_index=9), 1)
check('and with neither, the primary', pick(FILES), 1)
check('with no primary marked, the first',
      pick([{'id': 1}, {'id': 2}]), 0)
check('and an empty list is still an index', pick([]), 0)

# ---------------------------------------------------------- the folder template
service = DownloadService(max_concurrent=2)
MODEL = {'id': 42, 'name': 'A Model: Mk/2', 'creator': {'username': 'some one'}}
VERSION = {'baseModel': 'SDXL 1.0'}

check('no template, no subfolder', ds.apply_folder_template('', MODEL, VERSION), '')
check('the placeholders are filled and made safe',
      ds.apply_folder_template('{baseModel}/{modelName}', MODEL, VERSION),
      os.path.join('SDXL_1.0', 'A_Model_Mk_2'))
check('the creator too',
      ds.apply_folder_template('{creator}', MODEL, VERSION), 'some_one')
check('and the id, which needs no sanitising',
      ds.apply_folder_template('{modelId}', MODEL, VERSION), '42')
check('a model with no creator still lands somewhere',
      ds.apply_folder_template('{creator}', {'id': 1, 'name': 'n'}, VERSION),
      'Unknown')
check('and one with no base model',
      ds.apply_folder_template('{baseModel}', MODEL, {}), 'Unknown')
check('backslashes and doubled slashes collapse',
      ds.apply_folder_template('a\\\\b//c/', MODEL, VERSION),
      os.path.join('a', 'b', 'c'))
long_name = ds.apply_folder_template('{modelName}', {'name': 'x' * 300}, VERSION)
check('an absurd name is cut to something a filesystem will take',
      len(long_name), 100)

# ------------------------------------------------- the folders a download made
# What a delete may remove once they are empty (#196): the template's folders
# for this model, and only while the file sits in them. A name-match against
# the file's own name never matched a folder the template made.
DEFAULT_TEMPLATE = '_{baseModel}/{modelName}'
TYPE_DIR = os.path.join(WORK, 'Lora')
STORED_MODEL = {'id': 42, 'name': 'A Model: Mk/2', 'creator_username': 'some one'}
STORED_VERSION = {'model_id': 42, 'base_model': 'SDXL 1.0'}
MADE = os.path.join(TYPE_DIR, '_SDXL_1.0', 'A_Model_Mk_2')


def made_folders(path, root=TYPE_DIR, model=STORED_MODEL, version=STORED_VERSION,
                 template=DEFAULT_TEMPLATE):
    find = getattr(ds, 'template_folders', None)
    return find(path, root, model, version, template) if find else 'no template_folders'


check('a download by the template made both its folders, deepest first',
      made_folders(os.path.join(MADE, 'x.safetensors')),
      [MADE, os.path.join(TYPE_DIR, '_SDXL_1.0')])
check('spelt another way on disk, they are still its own, as spelt there',
      made_folders(os.path.join(TYPE_DIR, '_sdxl_1.0', 'a_model_mk_2', 'x.safetensors')),
      [os.path.join(TYPE_DIR, '_sdxl_1.0', 'a_model_mk_2'), os.path.join(TYPE_DIR, '_sdxl_1.0')])
check('another template would have put it elsewhere: none are ours',
      made_folders(os.path.join(MADE, 'x.safetensors'), template='{creator}'), [])
check('with no template, a download makes no folder',
      made_folders(os.path.join(MADE, 'x.safetensors'), template=''), [])
check('a file with no model cannot be matched',
      made_folders(os.path.join(MADE, 'x.safetensors'), model=None), [])
check('a file in the type\'s own folder has none',
      made_folders(os.path.join(TYPE_DIR, 'x.safetensors')), [])
check('the template\'s folders under another folder are not the template\'s',
      made_folders(os.path.join(TYPE_DIR, 'mine', '_SDXL_1.0', 'A_Model_Mk_2', 'x.safetensors')), [])
check('a file outside every type\'s folder has none',
      made_folders(os.path.join(MADE, 'x.safetensors'), root=None), [])
check('a model renamed since is no longer matched',
      made_folders(os.path.join(MADE, 'x.safetensors'), model=dict(STORED_MODEL, name='Renamed')), [])
check('the creator and the id fill in as a download fills them',
      made_folders(os.path.join(TYPE_DIR, 'some_one', '42', 'x.safetensors'),
                   template='{creator}/{modelId}'),
      [os.path.join(TYPE_DIR, 'some_one', '42'), os.path.join(TYPE_DIR, 'some_one')])
check('a base model never stored reads as a download without one did',
      made_folders(os.path.join(TYPE_DIR, '_Unknown', 'A_Model_Mk_2', 'x.safetensors'),
                   version={'model_id': 42, 'base_model': None}),
      [os.path.join(TYPE_DIR, '_Unknown', 'A_Model_Mk_2'), os.path.join(TYPE_DIR, '_Unknown')])

# ------------------------------------------------------------- where it lands
check('a known type has a folder', service.get_base_path('LORA'), os.path.join(MODELS, 'Lora'))
check('an unknown type goes to Other', service.get_base_path('Nonsense'), os.path.join(MODELS, 'Other'))

check('embeddings land under the models path',
      service.get_base_path('TextualInversion'),
      os.path.join(MODELS, 'embeddings'))

check('a type with no override falls back to the models path',
      service.get_base_path('Upscaler'), os.path.join(MODELS, 'ESRGAN'))

cmd_opts.ckpt_dir = CKPT_DIR
check('a command-line directory that exists wins',
      service.get_base_path('Checkpoint'), CKPT_DIR)

cmd_opts.ckpt_dir = os.path.join(WORK, 'not-there')
check('but one that does not is ignored',
      service.get_base_path('Checkpoint'), os.path.join(MODELS, 'Stable-diffusion'))
cmd_opts.ckpt_dir = CKPT_DIR

# Text encoders are scanned beside VAEs but are never a download target.
ENCODERS = os.path.join(WORK, 'text_encoder')
os.makedirs(ENCODERS)
cmd_opts.text_encoder_dirs = [ENCODERS]
cmd_opts.vae_dir = None
check('a VAE is never written into the text encoder directory',
      service.get_base_path('VAE'), os.path.join(MODELS, 'VAE'))

LORA_DIR = os.path.join(WORK, 'loras')
os.makedirs(LORA_DIR)
cmd_opts.lora_dirs = [LORA_DIR]
check('the LoRA variants share one directory',
      (service.get_base_path('LoCon'), service.get_base_path('DoRA')),
      (LORA_DIR, LORA_DIR))

# The WebUIs name these folders too; a download used to ignore both options.
UPSCALERS = os.path.join(WORK, 'upscalers')
CONTROLNETS = os.path.join(WORK, 'controlnets')
os.makedirs(UPSCALERS)
os.makedirs(CONTROLNETS)
cmd_opts.esrgan_models_path = UPSCALERS
cmd_opts.controlnet_dirs = [CONTROLNETS]
check('an upscaler goes where --esrgan-models-path says',
      service.get_base_path('Upscaler'), UPSCALERS)
check('a ControlNet where Neo\'s --controlnet-dirs says',
      service.get_base_path('Controlnet'), CONTROLNETS)
cmd_opts.esrgan_models_path = None
cmd_opts.controlnet_dirs = None

# ------------------------------------------------------------ the progress bars
first = service._allocate_tqdm_position(1)
second = service._allocate_tqdm_position(2)
check('each download gets its own line', (first, second), (0, 1))
service._release_tqdm_position(1)
check('and a freed line is reused', service._allocate_tqdm_position(3), 0)
service._release_tqdm_position(2)
service._release_tqdm_position(3)
check('releasing one nobody holds is harmless',
      service._release_tqdm_position(99), None)

# ---------------------------------------------------------------- cancelling
check('nothing is cancelled to start with', service._is_cancelled(5), False)
service.cancel(5)
check('until it is', service._is_cancelled(5), True)

# Found by the file, never the version (#374): file ids apart from version ids.
service._active_downloads = {100006: DownloadProgress(version_id=6, file_id=100006),
                             100007: DownloadProgress(version_id=7, file_id=100007)}
service.cancel_all()
check('cancel all reaches every active download',
      (service._is_cancelled(100006), service._is_cancelled(100007)), (True, True))
check('progress is readable by its file', service.get_progress(100006).version_id, 6)
check('not by its version', service.get_progress(6), None)
check('one nobody is downloading is None', service.get_progress(404), None)
check('and all of it at once', len(service.get_all_progress()), 2)
service._active_downloads = {}
service._cancel_flags = {}


# --------------------------------------------------------------- a fake Civitai
class FakeResponse:
    """A reply: its chunks - a callable among them runs between two, say to pause - and its status."""
    def __init__(self, chunks=(), total=None, error=None, status_code=200):
        self.chunks = list(chunks)
        self.error = error
        self.status_code = status_code
        size = total if total is not None else sum(len(c) for c in self.chunks if not callable(c))
        self.headers = {'content-length': str(size)}

    def raise_for_status(self):
        if self.error:
            raise self.error

    def close(self):
        self.closed = True

    def iter_content(self, chunk_size=None):
        for chunk in self.chunks:
            if callable(chunk):
                chunk()
            else:
                yield chunk


class FakeSession:
    def get(self, url, headers=None, stream=False, timeout=None):
        FakeSession.asked.append((url, headers))
        reply = FakeSession.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply


def civitai_says(*replies):
    """Script the next N session.get() calls."""
    FakeSession.replies = list(replies)
    FakeSession.asked = []


ds.requests = types.SimpleNamespace(Session=FakeSession,
                                    exceptions=real_requests.exceptions)


def http_error(status, body='', url=None, headers=None):
    """A refusal; `url`: who gave it, where a redirect was followed first."""
    response = types.SimpleNamespace(status_code=status, text=body, url=url, headers=headers or {})
    return real_requests.exceptions.HTTPError('http %s' % status, response=response)


TARGET = os.path.join(WORK, 'out.safetensors')


def bytes_of(path):
    """A file's bytes, or None when it is not there - a check fails, not the suite."""
    return io.open(path, 'rb').read() if path and os.path.exists(path) else None


def remove_target():
    if os.path.exists(TARGET):
        os.remove(TARGET)


def download(*replies, **kwargs):
    """Run one _download_file against a scripted Civitai, and report."""
    civitai_says(*replies)
    version_id = kwargs.pop('version_id', 100)
    progress = DownloadProgress(version_id=version_id, file_id=100000 + version_id)
    ok = service._download_file('https://example.invalid/f', TARGET, {}, progress)
    return ok, progress


# ------------------------------------------------------------------- happy path
ok, progress = download(FakeResponse([b'abc', b'def']))
check('a clean download succeeds', ok, True)
check('the file is on disk', io.open(TARGET, 'rb').read(), b'abcdef')
check('and the byte count is reported', progress.downloaded_bytes, 6)
check('against the total the server gave', progress.total_bytes, 6)
os.remove(TARGET)

# A server that does not say how long the file is still works.
ok, progress = download(FakeResponse([b'abc'], total=0))
check('an unknown length is not an error', ok, True)
check('and no size check is made', progress.total_bytes, 0)
os.remove(TARGET)

# -------------------------------------------------------------------- truncated
# A file that ends short with no error is a dropped connection seen late
# (#291): retried from what came. Both WebUIs' urllib3 raise on a short body
# themselves; an older one, or a proxy that closes cleanly, would not.
ok, progress = download(FakeResponse([b'abc'], total=6), FakeResponse([b'def'], status_code=206))
check('a short file is retried for the rest', [ok, len(FakeSession.asked), bytes_of(TARGET)],
      [True, 2, b'abcdef'])
check('asked from where it ended', [(h or {}).get('Range') for _, h in FakeSession.asked], [None, 'bytes=3-'])
remove_target()

ok, progress = download(FakeResponse([b'abc'], total=9),
                        FakeResponse([b'de'], total=6, status_code=206),
                        FakeResponse([b'f'], total=4, status_code=206))
check('short three times: it pauses, keeping what came', [ok, progress.status, bytes_of(TARGET)],
      [False, 'paused', b'abcdef'])
check('named as such', 'Incomplete download' in (progress.error or ''), True)
remove_target()

# ------------------------------------------------------------------- cancelled
civitai_says(FakeResponse([b'a' * 10] * 5))
progress = DownloadProgress(version_id=200, file_id=100200)
service.cancel(100200)
ok = service._download_file('https://example.invalid/f', TARGET, {}, progress)
check('a cancelled download stops', ok, False)
check('and says so', progress.status, 'cancelled')
check('taking the half-written file with it', os.path.exists(TARGET), False)
service._cancel_flags.pop(100200, None)

# ---------------------------------------------------------------- refused
ok, progress = download(FakeResponse(error=http_error(401, 'no key')))
check('a 401 fails', ok, False)
check('asking for an API key', 'API key' in (progress.error or ''), True)
check('without retrying - the answer will not change', len(FakeSession.asked), 1)

ok, progress = download(FakeResponse(error=http_error(403)))
check('a 403 fails too', ok, False)
check('blaming permissions', 'Access denied' in (progress.error or ''), True)
check('and does not retry either', len(FakeSession.asked), 1)

# Civitai says why it refused (#224): a creator who turned downloads off, a
# login it asks for. Only the login is a key's to fix, and only with none set.
DISABLED = '{"error":"Unauthorized","message":"The creator of this asset has disabled downloads on this file"}'
LOGIN = '{"error":"Unauthorized","message":"The creator of this asset requires you to be logged in to download it"}'
ok, progress = download(FakeResponse(error=http_error(401, DISABLED)))
check("a 401 for downloads turned off says Civitai's words, and nothing of a key", progress.error,
      'Civitai refused the download: The creator of this asset has disabled downloads on this file')
check('without retrying', len(FakeSession.asked), 1)

ok, progress = download(FakeResponse(error=http_error(401, LOGIN)))
check('one asking for a login, with no key set, says so, and where a key goes', progress.error,
      'Civitai refused the download: The creator of this asset requires you to be logged in to download it. '
      'An API key logs you in. Add one in the settings (⚙ at the top right of the Model Manager or '
      'Civitai Browser tab), under Civitai account.')

opts.model_manager_civitai_api_key = 'test-key'
ok, progress = download(FakeResponse(error=http_error(401, LOGIN)))
check("with a key set, Civitai's words alone: the key was sent", progress.error,
      'Civitai refused the download: The creator of this asset requires you to be logged in to download it')
ok, progress = download(FakeResponse(error=http_error(401)))
check('and one that says nothing, with a key set, does not blame a missing key', progress.error,
      'Civitai refused the download (HTTP 401) without saying why.')
opts.model_manager_civitai_api_key = ''

ok, progress = download(*[FakeResponse(error=http_error(500))] * 3)
check('a server error fails after retrying', ok, False)
check('reporting the status', 'HTTP 500' in (progress.error or ''), True)
check('having tried three times', len(FakeSession.asked), 3)

ok, progress = download(FakeResponse(error=http_error(500)),
                        FakeResponse([b'ok']))
check('and a retry that succeeds is a success', ok, True)
os.remove(TARGET)

# -------------------------------------------------------------- the network
timeout = real_requests.exceptions.ConnectionError('no route')
ok, progress = download(timeout, timeout, timeout)
check('a connection that never opens fails', ok, False)
check('after the attempts it promised',
      'after 3 attempts' in (progress.error or ''), True)

ok, progress = download(timeout, FakeResponse([b'second time lucky']))
check('but one that opens on the retry succeeds', ok, True)
os.remove(TARGET)

# --------------------------------------------- a connection that drops (#291)
# A drop mid-file raises ChunkedEncodingError in both WebUIs' requests (a
# server closing after 1 MB of 10, cleanly or with a reset). The retry asks
# for the rest, as Resume does, and keeps what came: it started from 0.
import hashlib                                           # noqa: E402
TWENTY = b'0123456789abcdefghij'


def drop():
    raise real_requests.exceptions.ChunkedEncodingError('Connection broken: IncompleteRead')


def ranges():
    return [(headers or {}).get('Range') for _, headers in FakeSession.asked]


ok, progress = download(FakeResponse([TWENTY[:11], drop], total=20), FakeResponse([TWENTY[11:]], status_code=206))
check('a connection that drops mid-file: the retry asks for the rest', ranges(), [None, 'bytes=11-'])
check('and the file is whole, its SHA-256 the whole file\'s',
      [ok, bytes_of(TARGET), progress.sha256],
      [True, TWENTY, hashlib.sha256(TWENTY).hexdigest().upper()])
remove_target()

civitai_says(FakeResponse([TWENTY[:11], drop], total=20))
progress = DownloadProgress(version_id=101)
bar = []
FakeSession.replies.append(FakeResponse([lambda: bar.append(progress.downloaded_bytes), TWENTY[11:]], status_code=206))
service._download_file('https://example.invalid/f', TARGET, {}, progress)
check('the bar stays where the drop left it as the retry starts', bar, [11])
remove_target()

io.open(TARGET, 'wb').write(TWENTY[:11])
civitai_says(FakeResponse(error=http_error(503)), FakeResponse([TWENTY[11:]], status_code=206))
progress = DownloadProgress(version_id=102)
ok = service._download_file('https://example.invalid/f', TARGET, {}, progress, 11)
check('a resume answered 503 keeps what it had: both tries ask from it',
      [ok, ranges(), bytes_of(TARGET)], [True, ['bytes=11-', 'bytes=11-'], TWENTY])
remove_target()

ok, progress = download(FakeResponse([TWENTY[:5], drop], total=20),
                        FakeResponse([TWENTY[5:9], drop], status_code=206, total=15),
                        FakeResponse([TWENTY[9:12], drop], status_code=206, total=11))
check('three drops, each after some bytes: each try asks from where the last stopped', ranges(),
      [None, 'bytes=5-', 'bytes=9-'])
check('and it pauses, keeping what came, saying why and what to do',
      [ok, progress.status, bytes_of(TARGET), 'after 3 attempts' in (progress.error or ''),
       (progress.error or '').endswith('Resume to try again.')],
      [False, 'paused', TWENTY[:12], True, True])
remove_target()

ok, progress = download(FakeResponse([TWENTY[:11], drop], total=20),
                        *[FakeResponse([TWENTY], status_code=200) for _ in range(3)])
check('a drop, then a storage that sends the whole file for the rest: asked three times, then started over',
      [ranges(), ok, bytes_of(TARGET), progress.started_over],
      [[None, 'bytes=11-', 'bytes=11-', 'bytes=11-'], True, TWENTY, True])
remove_target()

ok, progress = download(FakeResponse([TWENTY[:11], drop], total=20), FakeResponse(error=http_error(401)))
check('a drop, then a 401: no more tries, Error, and nothing left',
      [ok, progress.status, len(FakeSession.asked), os.path.exists(TARGET)], [False, 'error', 2, False])

# A 416: the server cannot serve the range - the .partial as long as the file,
# or the file smaller since. Kept, every try and every Resume would get it again.
io.open(TARGET, 'wb').write(TWENTY[:11])
civitai_says(FakeResponse(error=http_error(416)), FakeResponse([TWENTY]))
progress = DownloadProgress(version_id=103)
ok = service._download_file('https://example.invalid/f', TARGET, {}, progress, 11)
check('a 416 drops the .partial: the next try asks for the whole file, and finishes',
      [ok, ranges(), bytes_of(TARGET), progress.status != 'paused'],
      [True, ['bytes=11-', None], TWENTY, True])
check('and says it started over', progress.started_over, True)
remove_target()

ok, progress = download(RuntimeError('something else entirely'))
check('anything else fails at once', ok, False)
check('carrying the message', 'something else entirely' in (progress.error or ''), True)
check('with no retry', len(FakeSession.asked), 1)

check('and every position it took was given back', service._tqdm_positions, {})


# ------------------------------------------------------- a whole version
def version(**extra):
    """
    A version with one file, whose id is never the version's (#374):
    100000 + the version id, so a check reading one for the other fails.
    """
    data = {'id': 500, 'baseModel': 'SDXL 1.0'}
    data.update(extra)
    data.setdefault('files', [{'id': F(data['id']), 'name': 'model.safetensors', 'primary': True,
                               'downloadUrl': 'https://example.invalid/model'}])
    return data


def F(version_id):
    """The file id version() gives a version's one file."""
    return 100000 + version_id


CHECKPOINT = {'id': 42, 'name': 'Subject', 'type': 'Checkpoint',
              'description': '<p>d</p>', 'tags': ['t'], 'nsfw': False,
              'nsfwLevel': 1, 'creator': {'username': 'someone'},
              'stats': {'downloadCount': 3}}

synced = []
handed = []


def fake_sync(path, progress=None, known=None):
    synced.append(path)
    handed.append((known, progress.status if progress else None, progress.synced if progress else None))


service._sync_downloaded_file = fake_sync

civitai_says(FakeResponse([b'weights']))
progress = service.download_version(500, CHECKPOINT, version())
check('the download completes', progress.status, 'complete')
check('landing in the checkpoint directory',
      os.path.dirname(progress.file_path), CKPT_DIR)
check('under the name Civitai gave it',
      os.path.basename(progress.file_path), 'model.safetensors')
check('and it was handed to the database', synced, [progress.file_path])
check('while it was, the download said finishing, not complete',
      handed[-1][1:], ('finishing', False))
check('and complete and synced arrive together, after it', (progress.status, progress.synced),
      ('complete', True))
check('with no Civitai hash to trust, the sync is told nothing: it hashes the file itself',
      handed[-1][0], None)

info = os.path.splitext(progress.file_path)[0] + '.civitai.info'
written = json.loads(io.open(info, encoding='utf-8').read())
check('a sidecar is written beside it', written['id'], 42)
check('with the model id repeated where other extensions look',
      written['modelId'], 42)
check('the type', written['type'], 'Checkpoint')
check('and the one version that was fetched',
      [v['id'] for v in written['modelVersions']], [500])
# Written through storage.py now (#64): the same sidecar, byte for byte.
check('the sidecar is exactly as it was written before',
      io.open(info, encoding='utf-8').read(),
      json.dumps({'id': 42, 'modelId': 42, 'name': 'Subject', 'description': '<p>d</p>',
                  'type': 'Checkpoint', 'nsfw': False, 'nsfwLevel': 1, 'tags': ['t'],
                  'creator': {'username': 'someone'}, 'stats': {'downloadCount': 3},
                  'modelVersions': [version()]}, indent=2))

# the same file again
civitai_says(FakeResponse([b'weights']))

# ------------------------------------------------ hashed while downloading
# After a download, the library sync read the whole file again to hash it -
# 10 s for a 7 GB checkpoint - while the Civitai Browser showed the download
# as finished but without its "Show in MM". Civitai lists the file's hashes;
# the download hashes the bytes as they arrive and, when its SHA-256 is
# Civitai's, hands Civitai's list to the sync with the version and model.
import hashlib                                           # noqa: E402
BODY = b'hashed weights'
SHA = hashlib.sha256(BODY).hexdigest().upper()


def hashed(version_id, sha256):
    return version(id=version_id, files=[{
        'id': F(version_id), 'name': 'hashed_%d.safetensors' % version_id, 'primary': True,
        'downloadUrl': 'https://example.invalid/h',
        'hashes': {'SHA256': sha256, 'AutoV2': sha256[:10], 'BLAKE3': 'B' * 64, 'CRC32': 'C' * 8}}])


civitai_says(FakeResponse([BODY[:6], BODY[6:]]))
del synced[:]
good = service.download_version(510, CHECKPOINT, hashed(510, SHA))
known = handed[-1][0] or {}
check('the file is hashed as it is written, in pieces', good.sha256, SHA)
check('and matching Civitai, its list is what the sync is given',
      [getattr(known.get('hashes'), 'sha256', None), getattr(known.get('hashes'), 'blake3', None),
       getattr(known.get('hashes'), 'crc32', None)], [SHA, 'B' * 64, 'C' * 8])
check('with the version and the model the download had',
      [(known.get('version') or {}).get('id'), (known.get('model') or {}).get('id')], [510, 42])
check('and it completes', (good.status, good.synced), ('complete', True))

civitai_says(FakeResponse([BODY]))
del synced[:]
bad = service.download_version(511, CHECKPOINT, hashed(511, 'F' * 64))
check('a file whose SHA-256 is not Civitai\'s is corrupt: an error, not a model',
      (bad.status, 'SHA-256' in (bad.error or '')), ('error', True))
check('removed', os.path.exists(os.path.join(CKPT_DIR, 'hashed_511.safetensors')), False)
check('its .partial too', os.path.exists(os.path.join(CKPT_DIR, 'hashed_511.safetensors.partial')), False)
check('and never added to the library', synced, [])
again = service.download_version(500, CHECKPOINT, version())
check('downloading it twice is refused', again.status, 'error')
check('saying why', 'already exists' in (again.error or ''), True)
check('and points at what is already there', again.file_path, progress.file_path)
os.remove(progress.file_path)
os.remove(info)

# ------------------------------------------------ already on disk
# A file already where the download would put it - downloaded before, and
# forgotten by a scan that never looked in its folder - is the one Civitai
# lists if its SHA-256 is Civitai's: added to the library, not fetched again.
# One with other bytes under that name is refused, and said to be another.
import contextlib                                        # noqa: E402
fetched = []
civitai_says(FakeResponse([b'never sent']))
real_download_file = service._download_file
service._download_file = lambda *a, **k: fetched.append(a) or real_download_file(*a, **k)
del synced[:]
there = service.download_version(510, CHECKPOINT, hashed(510, SHA))
check('a file already there with Civitai\'s SHA-256 is added to the library',
      (there.status, there.synced, synced), ('complete', True, [good.file_path]))
check('without downloading it again', fetched, [])
check('the sync is given Civitai\'s hashes, as after a download',
      getattr((handed[-1][0] or {}).get('hashes'), 'sha256', None), SHA)

other = os.path.join(CKPT_DIR, 'hashed_512.safetensors')
io.open(other, 'wb').write(b'some other weights')
said = io.StringIO()
with contextlib.redirect_stdout(said):
    clash = service.download_version(512, CHECKPOINT, hashed(512, SHA))
check('one with other bytes under that name is refused, and said to be a different file',
      (clash.status, (clash.error or '').startswith('A different file named hashed_512.safetensors')),
      ('error', True))
check('and left alone', io.open(other, 'rb').read(), b'some other weights')
check('a failed download is said in the console, with why',
      'Download of hashed_512.safetensors failed: A different file named' in said.getvalue(), True)
service._download_file = real_download_file
os.remove(other)

# a template that puts it in a subfolder
opts.model_manager_civitai_folder_template = '{baseModel}/{modelName}'
civitai_says(FakeResponse([b'weights']))
nested = service.download_version(501, CHECKPOINT, version(id=501))
check('the template makes the subfolder',
      os.path.relpath(os.path.dirname(nested.file_path), CKPT_DIR),
      os.path.join('SDXL_1.0', 'Subject'))
shutil.rmtree(os.path.join(CKPT_DIR, 'SDXL_1.0'))
opts.model_manager_civitai_folder_template = ''

# --------------------------------------------------------------- refused early
# A paid version (#43) is refused before anything is fetched only without an
# API key. With one it is tried - whether the account bought it, no public
# route says (#474) - and Civitai's own refusal ends it.
civitai_says()
paid = service.download_version(502, CHECKPOINT,
                                version(paidAccess={'permanent': True}))
check('with no API key, a paid version is refused, saying a key is what lets a bought one download',
      [paid.status, 'With an API key set' in (paid.error or '')], ['error', True])
check('and where it is on Civitai', paid.page_url, 'https://civitai.com/models/42?modelVersionId=502')

opts.model_manager_civitai_api_key = 'test-key'
asked_owned = []
# Gone since #474: nothing asks whether the account bought a version.
real_owned = getattr(ds, 'owned_versions', None)
def owned_says(answer):
    """The account's answer, set where the code before #474 read it - so its
    run asks no Civitai, and refuses where it did. Nothing reads it since."""
    if real_owned is None:
        return
    def owned(ids):
        asked_owned.append(list(ids))
        return answer
    ds.owned_versions = owned
owned_says({503: False})
civitai_says(FakeResponse(error=http_error(403, '{"error":"Early Access","message":"This asset is in Early Access."}')))
early = service.download_version(503, CHECKPOINT, version(paidAccess={'permanent': True}))
check('474. with a key, a paid version is tried: Civitai is asked for its file, and its 403 ends it in its own words',
      [len(FakeSession.asked), early.status, early.error, early.page_url],
      [1, 'error', 'Civitai refused the download: This asset is in Early Access.',
       'https://civitai.com/models/42?modelVersionId=503'])

owned_says(None)
civitai_says(FakeResponse([b'bought weights']))
bought = service.download_version(509, CHECKPOINT, version(id=509, paidAccess={'permanent': True}))
check('one the account bought downloads like any other', [bought.status, len(FakeSession.asked)], ['complete', 1])
if bought.file_path:
    os.remove(bought.file_path)
    os.remove(os.path.splitext(bought.file_path)[0] + '.civitai.info')
if real_owned:
    ds.owned_versions = real_owned
opts.model_manager_civitai_api_key = ''

empty = service.download_version(504, CHECKPOINT, version(files=[]))
check('a version with no files is an error', empty.error, 'No files available for download')

no_url = service.download_version(505, CHECKPOINT,
                                  version(files=[{'id': 1, 'name': 'x.safetensors'}]))
check('and one with no URL to fetch', no_url.error, 'No download URL available')

# a failure inside the download is reported, not raised
del synced[:]
civitai_says(*[FakeResponse(error=http_error(500))] * 3)
failed = service.download_version(506, CHECKPOINT, version(id=506))
check('a download that fails comes back as an error', failed.status, 'error')
check('and nothing was synced', synced, [])

# anything unexpected is caught rather than escaping to the queue
broken = service.download_version(507, CHECKPOINT, None)
check('a malformed version is an error, not a crash', broken.status, 'error')

check('no download leaves its cancel flag behind', service._cancel_flags, {})

# ------------------------------------------------------------- the API key
opts.model_manager_civitai_api_key = 'secret-key'
civitai_says(FakeResponse([b'weights']))
authorised = service.download_version(508, CHECKPOINT, version(id=508))
check('the key is sent as a bearer token',
      FakeSession.asked[0][1].get('Authorization'), 'Bearer secret-key')
os.remove(authorised.file_path)
os.remove(os.path.splitext(authorised.file_path)[0] + '.civitai.info')

# A key pasted with a space or a newline worked for the API, which trims it,
# and went into the download's header as pasted.
opts.model_manager_civitai_api_key = '  secret-key \n'
civitai_says(FakeResponse([b'weights']))
padded = service.download_version(510, CHECKPOINT, version(id=510))
check('a key pasted with spaces around it is sent trimmed',
      FakeSession.asked[0][1].get('Authorization'), 'Bearer secret-key')
os.remove(padded.file_path)
os.remove(os.path.splitext(padded.file_path)[0] + '.civitai.info')

opts.model_manager_civitai_api_key = '   '
civitai_says(FakeResponse([b'weights']))
blank = service.download_version(511, CHECKPOINT, version(id=511))
check('and a key of spaces alone is no key',
      'Authorization' in FakeSession.asked[0][1], False)
os.remove(blank.file_path)
os.remove(os.path.splitext(blank.file_path)[0] + '.civitai.info')

opts.model_manager_civitai_api_key = ''
civitai_says(FakeResponse([b'weights']))
anonymous = service.download_version(509, CHECKPOINT, version(id=509))
check('and without one, no header at all',
      'Authorization' in FakeSession.asked[0][1], False)
os.remove(anonymous.file_path)
os.remove(os.path.splitext(anonymous.file_path)[0] + '.civitai.info')

# ------------------------------------------------------------------ the queue (#37)
# The service's own: up to max_concurrent running, the rest waiting in order.
# A waiting one can be started at once - over the limit, which only paces the
# queue - moved up or down, paused, or cancelled before it starts.
import threading                                         # noqa: E402
queued = []
gates = {}


class Queueing(DownloadService):
    """Each download runs until its gate opens."""
    def download_version(self, version_id, model_data, version_data,
                         file_index=None, file_id=None, resume=False):
        queued.append((version_id, file_index, file_id, resume))
        # Found by its file, as the real one finds it (#374).
        key = ds.download_key(version_id, version_data, file_index, file_id)
        progress = self._active_downloads[key]
        progress.status = 'downloading'
        gates.setdefault(version_id, threading.Event()).wait(5)
        # As the chunk loop does: asked to pause, it stops paused.
        progress.status = 'paused' if self._is_paused(key) else 'complete'
        return progress


def release(*ids):
    for version_id in ids:
        gates.setdefault(version_id, threading.Event()).set()


def settle():
    time.sleep(0.05)


def states(q):
    return {p['version_id']: (p['status'], p.get('queue_position')) for p in q.get_all_progress()}


queue = Queueing(max_concurrent=2)
handle = queue.queue_download(600, CHECKPOINT, version(id=600), file_id=1)
check('the queued download is named before it starts', handle.file_name, 'model.safetensors')
check('and is visible to the poller straight away, by its file', queue.get_progress(F(600)) is handle, True)
nameless = queue.queue_download(601, CHECKPOINT, version(id=601, files=[]))
check('a version with no files is still queued', nameless.file_name, 'Unknown')
queue.queue_download(602, CHECKPOINT, version(id=602))
queue.queue_download(603, CHECKPOINT, version(id=603))
settle()
check('two run, the rest wait, each with its place', states(queue),
      {600: ('downloading', None), 601: ('downloading', None), 602: ('pending', 1), 603: ('pending', 2)})
order = lambda q: [p['version_id'] for p in q.get_all_progress()]         # noqa: E731
check('moved up, a waiting one changes places, in the list too',
      [queue.move(F(603), -1), states(queue)[603], states(queue)[602], order(queue)],
      [True, ('pending', 1), ('pending', 2), [600, 601, 603, 602]])
check('not past the top', queue.move(F(603), -1), False)
check('a running one is not in the queue to move', queue.move(F(600), 1), False)
check('started now, it runs at once, over the limit - and keeps its row',
      [queue.start_now(F(602)), settle(), states(queue)[602], order(queue)],
      [True, None, ('downloading', None), [600, 601, 603, 602]])
queue.cancel(F(603))
check('a waiting one cancelled never starts, and keeps its row until dismissed',
      [states(queue)[603], queue._waiting(), order(queue)], [('cancelled', None), [], [600, 601, 603, 602]])
queue.queue_download(604, CHECKPOINT, version(id=604))
queue.queue_download(605, CHECKPOINT, version(id=605))
kept_605 = os.path.join(WORK, 'kept_605.safetensors.partial')
open(kept_605, 'wb').close()
queue._jobs[F(605)]['partial_path'] = kept_605
check('paused while waiting, it is not waiting, and keeps its row',
      [queue.pause(F(605)), states(queue)[605], queue._waiting(), order(queue)[-2:]],
      [True, ('paused', None), [F(604)], [604, 605]])
check('resumed, it waits where its row is - behind one above it, not at the front',
      [queue.resume(F(605)), states(queue)[604], states(queue)[605], order(queue)[-2:]],
      [True, ('pending', 1), ('pending', 2), [604, 605]])
release(600, 601, 602)
for _ in range(100):
    if states(queue)[605][0] == 'downloading':
        break
    settle()
# Two places free at once, so both start; which thread records itself first
# is the scheduler's (it failed 1 run in 20 when this asserted 605 last).
check('when places free up, they start from the top - the resumed one told it is resuming',
      [states(queue)[604], states(queue)[605], [q[3] for q in queued if q[0] == 605]],
      [('downloading', None), ('downloading', None), [True]])
release(605)
release(604)
queue.wait()
# Each by the id of the file chosen when it was queued - Civitai's primary,
# unless one was asked for - so a list fetched again after a restart, in
# another order, picks the same file (#187). A version with no files has none.
check('each ran with its own file', sorted(q[:3] for q in queued),
      [(600, None, F(600)), (601, None, None), (602, None, F(602)), (604, None, F(604)), (605, None, F(605))])

# Pause all holds the waiting ones too, so none starts in the places it frees.
queue.queue_download(610, CHECKPOINT, version(id=610))
queue.queue_download(611, CHECKPOINT, version(id=611))
queue.queue_download(612, CHECKPOINT, version(id=612))
settle()
queue.pause_all()
check('Pause all: the running ones asked to pause, the waiting one paused',
      [queue._is_paused(F(610)), queue._is_paused(F(611)), states(queue)[612]], [True, True, ('paused', None)])
release(610, 611)
queue.wait()
gates.update({610: threading.Event(), 611: threading.Event()})     # to run again, until let go
queue.resume_all()
settle()
check('Resume all: the top two run, the third waits - and no row moved',
      [states(queue)[610][0], states(queue)[611][0], states(queue)[612]], ['downloading', 'downloading', ('pending', 1)])
release(610, 611, 612)
queue.wait()

# Asked again for a version on its way - the Resources dialog asking for one
# the Civitai Browser started, or for a gone version whose newest is already
# coming - the queue answers what it has (#119). It used to drop the row and
# queue it afresh, so a running download started over.
again = Queueing(max_concurrent=1)
running = again.queue_download(620, CHECKPOINT, version(id=620))
waiting = again.queue_download(621, CHECKPOINT, version(id=621))
held = again.queue_download(622, CHECKPOINT, version(id=622))
settle()
again.pause(F(622))
check('asked again for one running, waiting or paused, the queue answers the download it has',
      [again.queue_download(620, CHECKPOINT, version(id=620)) is running,
       again.queue_download(621, CHECKPOINT, version(id=621)) is waiting,
       again.queue_download(622, CHECKPOINT, version(id=622)) is held],
      [True, True, True])
check('nothing started over or moved: one run of the running one, the rows in their order, the paused one paused',
      [[q[0] for q in queued].count(620), order(again), states(again)[621], states(again)[622]],
      [1, [620, 621, 622], ('pending', 1), ('paused', None)])
release(620, 621)
again.wait()
afresh = again.queue_download(620, CHECKPOINT, version(id=620))
again.cancel(F(622))
again.wait()
check('a finished one asked again is queued afresh, and runs again',
      [afresh is running, [q[0] for q in queued].count(620)], [False, 2])



# ------------------------------------------------- syncing what was downloaded
class Result:
    def __init__(self, success, error=None):
        self.success = success
        self.error = error


class FakeSync:
    result = Result(True)

    def sync_model(self, file_path, force=False, known=None):
        FakeSync.asked = (file_path, force)
        FakeSync.known = known
        if isinstance(FakeSync.result, Exception):
            raise FakeSync.result
        return FakeSync.result


import model_manager.sync_service as sync_module          # noqa: E402
import model_manager.db as db_module                      # noqa: E402

sync_module.SyncService = FakeSync
stamped = []
pruned = []
db_module.get_models_db = lambda: types.SimpleNamespace(
    set_downloaded_at=lambda path: stamped.append(path),
    prune_orphans=lambda: (pruned.append(True), (0, 0))[1])

real = DownloadService()


def sync_now(path, known=None):
    # It runs in the download's own thread now, and is done when it returns.
    progress = DownloadProgress(version_id=1)
    real._sync_downloaded_file(path, progress, known)
    return progress


done = sync_now('/models/x.safetensors', known={'hashes': 'h', 'version': {}})
check('a downloaded file is synced', FakeSync.asked, ('/models/x.safetensors', True))
check('with what the download knew', FakeSync.known, {'hashes': 'h', 'version': {}})
check('with no complaint', done.sync_error, None)
check('and the download is dated', stamped, ['/models/x.safetensors'])
check('and what no file names any more is cleared, once (#200)', pruned, [True])

FakeSync.result = Result(False, 'not on Civitai')
done = sync_now('/models/y.safetensors')
check('a sync that fails says why', done.sync_error, 'not on Civitai')

FakeSync.result = RuntimeError('database is locked')
done = sync_now('/models/z.safetensors')
check('and one that raises does not escape', done.sync_error, 'database is locked')

FakeSync.result = Result(True)
real._sync_downloaded_file('/models/w.safetensors')
check('syncing without a progress record works too',
      FakeSync.asked[0], '/models/w.safetensors')

# -------------------------------------------------- with no progress bars
# tqdm ships with the WebUI, but the download must work without it.
sys.modules['tqdm'] = None
ok, bare = download(FakeResponse([b'no bar here']))
check('a download with no tqdm still succeeds', ok, True)
check('and still counts the bytes', bare.downloaded_bytes, 11)
os.remove(TARGET)
del sys.modules['tqdm']

# ------------------------------------------------------------- the singleton
check('the service is made once', get_download_service() is get_download_service(), True)

# Asked for by two requests at once - the page's first poll on the event loop,
# a Download on a worker thread - it could be made twice, each with its own
# queue; and it was handed out before it had restored what was paused (#68).
made_once = ds._download_service
real_init, real_restore = DownloadService.__init__, DownloadService.restore
restored, built = set(), []


def slow_init(self, *args, **kwargs):
    built.append(1)
    time.sleep(0.05)
    real_init(self, *args, **kwargs)


def slow_restore(self):
    time.sleep(0.1)
    real_restore(self)
    restored.add(id(self))


got, ready = [], threading.Barrier(8)


def ask_for_it():
    ready.wait(5)
    asked = get_download_service()
    got.append((id(asked), id(asked) in restored))


DownloadService.__init__, DownloadService.restore = slow_init, slow_restore
ds._download_service = None
try:
    askers = [threading.Thread(target=ask_for_it) for _ in range(8)]
    for asker in askers:
        asker.start()
    for asker in askers:
        asker.join(5)
finally:
    DownloadService.__init__, DownloadService.restore = real_init, real_restore
    ds._download_service = made_once
check('asked for by eight requests at once, it is made once', (len(built), len({made for made, _ in got})), (1, 1))
check('and handed to none of them before it has restored what was paused',
      [r for _, r in got], [True] * 8)

# ---------------------------------------------------------------- .partial
# A download is written as <name>.partial and renamed once whole and its
# SHA-256 checked: a download that fails never leaves a file under the
# model's own name, and what it removes is only ever its own .partial.
del synced[:]
written_to = []
real_download_file = service._download_file
def watched_download_file(url, path, *rest):
    written_to.append(path)
    return real_download_file(url, path, *rest)
service._download_file = watched_download_file

name = 'partial_%d.safetensors'
def partial_version(version_id, sha=SHA):
    return version(id=version_id, files=[{'id': F(version_id), 'name': name % version_id, 'primary': True,
                                          'downloadUrl': 'https://example.invalid/p',
                                          'hashes': {'SHA256': sha}}])

civitai_says(FakeResponse([BODY]))
done_ = service.download_version(520, CHECKPOINT, partial_version(520))
final = os.path.join(CKPT_DIR, name % 520)
check('the download is written as .partial', written_to[-1], final + '.partial')
check('and ends under its own name, with no .partial left',
      [done_.status, os.path.exists(final), os.path.exists(final + '.partial')], ['complete', True, False])

left = os.path.join(CKPT_DIR, name % 521) + '.partial'
io.open(left, 'wb').write(b'the start of a download the WebUI was closed in the middle of')
civitai_says(FakeResponse([BODY]))
again_ = service.download_version(521, CHECKPOINT, partial_version(521))
check('a .partial left by a download cut short is written over, and the download finishes',
      [again_.status, io.open(os.path.join(CKPT_DIR, name % 521), 'rb').read(), os.path.exists(left)],
      ['complete', BODY, False])

arrived = os.path.join(CKPT_DIR, name % 522)
def arriving(url, path, *rest):
    ok = real_download_file(url, path, *rest)
    io.open(arrived, 'wb').write(b'put there by someone else meanwhile')
    return ok
service._download_file = arriving
civitai_says(FakeResponse([BODY]))
raced = service.download_version(522, CHECKPOINT, partial_version(522))
check('a file that appears under the name meanwhile is not replaced',
      [raced.status, (raced.error or '').startswith('A file named %s appeared' % (name % 522)),
       io.open(arrived, 'rb').read()], ['error', True, b'put there by someone else meanwhile'])
check('and the download\'s own .partial is removed', os.path.exists(arrived + '.partial'), False)

service._download_file = watched_download_file
civitai_says(FakeResponse([BODY]))
wrong = service.download_version(523, CHECKPOINT, partial_version(523, 'F' * 64))
check('a download whose SHA-256 is not Civitai\'s leaves nothing: no file, no .partial',
      [wrong.status, os.path.exists(os.path.join(CKPT_DIR, name % 523)),
       os.path.exists(os.path.join(CKPT_DIR, name % 523) + '.partial')], ['error', False, False])
service._download_file = real_download_file

# ---------------------------------------------------- pause and resume (#38)
# Paused, a download keeps its .partial and is kept in the database (here,
# `kept`) to be resumed after a restart. Resumed, the rest is asked for with a
# Range request - Civitai answers 206 - and added to the file, the hash
# continued from what was there. A server that sends the whole file instead
# is taken from the start.
FULL = b'first part|second part|third part'
FULL_SHA = hashlib.sha256(FULL).hexdigest().upper()


def pause_it(version_id):
    return lambda: service._pause_flags.__setitem__(F(version_id), True)


kept['rows'] = []
civitai_says(FakeResponse([FULL[:11], pause_it(530), FULL[11:]], total=len(FULL)))
paused = service.download_version(530, CHECKPOINT, hashed(530, FULL_SHA))
partial = os.path.join(CKPT_DIR, 'hashed_530.safetensors.partial')
saved = kept['rows']
check('paused mid-download, it stops, says so, and keeps what it had',
      [paused.status, io.open(partial, 'rb').read(), os.path.exists(partial[:-len('.partial')])],
      ['paused', FULL[:11], False])
check('kept to resume after a restart: which version, model and file, and where its .partial is',
      [(e['version_id'], e['model_id'], e['partial_path'], e['total_bytes']) for e in saved],
      [(530, 42, partial, len(FULL))])
civitai_says(FakeResponse([FULL[11:]], status_code=206))
resumed = service.download_version(530, CHECKPOINT, hashed(530, FULL_SHA), resume=True)
check('resumed, only the rest is asked for', FakeSession.asked[0][1].get('Range'), 'bytes=11-')
check('and added on: the whole file, its hash Civitai\'s, complete',
      [resumed.status, io.open(resumed.file_path, 'rb').read() if resumed.file_path else None,
       resumed.sha256, resumed.started_over],
      ['complete', FULL, FULL_SHA, False])
check('and no longer kept to resume', kept['rows'], [])
check('the progress the page followed is the same one throughout', resumed is paused, True)

# Civitai's storage now and then ignores the range - with an API key, 1 of 8
# resumes in one measurement - and a fresh request is answered: asked again,
# up to three times, before starting over.
civitai_says(FakeResponse([FULL[:11], pause_it(532), FULL[11:]], total=len(FULL)))
service.download_version(532, CHECKPOINT, hashed(532, FULL_SHA))
ignored = FakeResponse([FULL], status_code=200)
civitai_says(ignored, FakeResponse([FULL[11:]], status_code=206))
again = service.download_version(532, CHECKPOINT, hashed(532, FULL_SHA), resume=True)
check('a whole file once, then the rest: asked again for the rest, and resumed - not started over',
      [[a[1].get('Range') for a in FakeSession.asked], getattr(ignored, 'closed', False), again.started_over,
       io.open(again.file_path, 'rb').read() if again.file_path else None],
      [['bytes=11-', 'bytes=11-'], True, False, FULL])

civitai_says(FakeResponse([FULL[:11], pause_it(531), FULL[11:]], total=len(FULL)))
service.download_version(531, CHECKPOINT, hashed(531, FULL_SHA))
civitai_says(*[FakeResponse([FULL], status_code=200) for _ in range(3)])
over = service.download_version(531, CHECKPOINT, hashed(531, FULL_SHA), resume=True)
check('a server that sends the whole file every time: taken from the start, and said so',
      [len(FakeSession.asked), over.status, io.open(over.file_path, 'rb').read() if over.file_path else None,
       over.started_over],
      [3, 'complete', FULL, True])

# Three drops (#291): paused, not failed - kept to resume, as a pause is.
kept['rows'] = []
civitai_says(FakeResponse([FULL[:5], drop], total=len(FULL)),
             FakeResponse([FULL[5:11], drop], status_code=206, total=len(FULL) - 5),
             FakeResponse([FULL[11:15], drop], status_code=206, total=len(FULL) - 11))
dropped = service.download_version(533, CHECKPOINT, hashed(533, FULL_SHA))
partial = os.path.join(CKPT_DIR, 'hashed_533.safetensors.partial')
check('three drops: paused, saying to resume, with what came kept and saved',
      [dropped.status, (dropped.error or '').endswith('Resume to try again.'), bytes_of(partial),
       [(e['version_id'], e['partial_path']) for e in kept['rows']]],
      ['paused', True, FULL[:15], [(533, partial)]])
civitai_says(FakeResponse([FULL[15:]], status_code=206))
back = service.download_version(533, CHECKPOINT, hashed(533, FULL_SHA), resume=True)
check('and Resume carries on from there to the whole file, its hash Civitai\'s',
      [ranges(), back.status, bytes_of(back.file_path), back.sha256],
      [['bytes=15-'], 'complete', FULL, FULL_SHA])

# After a restart: what was kept comes back paused - one that was running
# when the WebUI stopped too - and one whose .partial is gone is forgotten.
left = os.path.join(CKPT_DIR, 'left_behind.safetensors.partial')
io.open(left, 'wb').write(b'12345')
kept['rows'] = ([
    {'version_id': 540, 'model_id': 42, 'file_id': F(540), 'file_index': None, 'file_name': 'left_behind.safetensors',
     'partial_path': left, 'total_bytes': 50},
    {'version_id': 541, 'model_id': 42, 'file_id': F(541), 'file_index': None, 'file_name': 'gone.safetensors',
     'partial_path': os.path.join(CKPT_DIR, 'gone.safetensors.partial'), 'total_bytes': 50}])
restarted = DownloadService(max_concurrent=2)
restarted.restore()
check('after a restart, a kept download is back, paused, as far as its .partial got',
      [(p['version_id'], p['status'], p['downloaded_bytes'], p['total_bytes']) for p in restarted.get_all_progress()],
      [(540, 'paused', 5, 50)])
check('and one whose .partial is gone is forgotten', [e['version_id'] for e in kept['rows']], [540])
check('it knows its ids only, to fetch from Civitai when resumed',
      {k: (restarted._jobs.get(F(540)) or {}).get(k) for k in ('version_id', 'model_id', 'file_id', 'version_data')},
      {'version_id': 540, 'model_id': 42, 'file_id': F(540), 'version_data': None})
restarted.cancel(F(540))
check('cancelled while paused, it goes, its .partial with it',
      [getattr(restarted.get_progress(F(540)), 'status', None), os.path.exists(left), kept['rows']], ['cancelled', False, []])

# --------------------------------------------- the queue across a restart (#187)
# Every download not over is kept - waiting ones too - in the list's order, and
# comes back paused. Only one with a .partial was, and one is named only once
# its thread begins: queue ten, two running, and a restart forgot the other eight.
import model_manager.console as console                  # noqa: E402


def kept_ids():
    return [row['version_id'] for row in kept['rows']]


one_place = Queueing(max_concurrent=1)
one_place.queue_download(660, CHECKPOINT, version(id=660))
one_place.queue_download(661, CHECKPOINT, version(id=661))
check('kept the moment it is queued, before any download has begun', kept_ids(), [660, 661])
release(660, 661)
one_place.wait()


class Begun(DownloadService):
    """As download_version does: running, its .partial named, kept and begun - until let go."""
    def download_version(self, version_id, model_data, version_data,
                         file_index=None, file_id=None, resume=False):
        progress = self._active_downloads[file_id]
        progress.status = 'downloading'
        path = os.path.join(CKPT_DIR, 'begun_%d.safetensors.partial' % version_id)
        io.open(path, 'wb').write(b'123')
        self._jobs[file_id]['partial_path'] = path
        self._save()
        gates.setdefault(version_id, threading.Event()).wait(5)
        progress.status = 'paused'
        return progress


def sized(version_id, file_id, size_kb):
    """A version whose one file Civitai sizes, and names by its own id."""
    return version(id=version_id, files=[{'id': file_id, 'name': 'sized_%d.safetensors' % version_id,
                                          'primary': True, 'sizeKB': size_kb,
                                          'downloadUrl': 'https://example.invalid/s'}])


kept['rows'] = []
before = Begun(max_concurrent=2)
for version_id in (650, 651, 652):
    before.queue_download(version_id, CHECKPOINT, version(id=version_id))
before.queue_download(653, CHECKPOINT, sized(653, 77, 2.0))
settle()
before.move(77, -1)
restarted = DownloadService(max_concurrent=2)
restarted.restore()
check('after a restart, the running ones and the queued ones are back, paused, in their order',
      [(p['version_id'], p['status'], p['downloaded_bytes']) for p in restarted.get_all_progress()],
      [(650, 'paused', 3), (651, 'paused', 3), (653, 'paused', 0), (652, 'paused', 0)])
check('a queued one knows its model, the file chosen and its size, to fetch from Civitai when resumed',
      [{k: (restarted._jobs.get(77) or {}).get(k)
        for k in ('version_id', 'model_id', 'file_id', 'version_data', 'partial_path')},
       getattr(restarted.get_progress(77), 'total_bytes', None)],
      [{'version_id': 653, 'model_id': 42, 'file_id': 77, 'version_data': None, 'partial_path': None}, 2048])
check('and the restart starts none of them by itself', [restarted._running, restarted._threads], [set(), []])
restarted.cancel(F(652))
check('cancelled while queued, it is kept no longer', kept_ids(), [650, 651, 653])


def gone_from_civitai(key, job):
    restarted._active_downloads[key].status = 'error'
    return key


restarted._fetch_job = gone_from_civitai
restarted.resume(77)
restarted.wait()
check('resumed, and Civitai no longer listing it, it fails and is kept no longer',
      [getattr(restarted.get_progress(77), 'status', None), kept_ids()], ['error', [650, 651]])
before.cancel(F(652))
before.cancel(77)
release(650, 651)
before.wait()
for version_id in (650, 651):
    restarted.cancel(F(version_id))

# Already downloaded - since, by hand, or in the other tab - it is not brought
# back: the library has the very file, on disk, in this WebUI's folders. A row
# whose file is gone, or a file in a folder this WebUI does not load from,
# does not count. Nor does anything for a download with no file id - one
# 0.51.8 kept from the Resources dialog: the version's other file is not it.
ELSEWHERE = os.path.join(WORK, 'elsewhere')
os.makedirs(ELSEWHERE, exist_ok=True)


def on_disk(folder, name):
    path = os.path.join(folder, name)
    io.open(path, 'wb').write(b'weights')
    return path


def row(version_id, file_id, partial=None):
    return {'version_id': version_id, 'model_id': 42, 'file_id': file_id, 'file_index': None,
            'file_name': 'kept_%d.safetensors' % version_id, 'partial_path': partial, 'total_bytes': 0}


here = on_disk(CKPT_DIR, 'held_670.safetensors')
away = on_disk(ELSEWHERE, 'held_672.safetensors')
dropped_partial = on_disk(CKPT_DIR, 'kept_670.safetensors.partial')
kept_partial = on_disk(CKPT_DIR, 'kept_674.safetensors.partial')
no_id_partial = on_disk(CKPT_DIR, 'kept_675.safetensors.partial')
in_library.update({70: [here], 71: [os.path.join(CKPT_DIR, 'deleted.safetensors')], 72: [away], None: [here]})
kept['rows'] = [row(670, 70, dropped_partial), row(671, 71), row(672, 72), row(674, 74, kept_partial),
                row(675, None, no_id_partial)]
said_from = console.said()
restarted = DownloadService(max_concurrent=2)
restarted.restore()
check('at a restart, one whose file the library has is not brought back, and its .partial goes',
      [[p['version_id'] for p in restarted.get_all_progress()], kept_ids(), os.path.exists(dropped_partial)],
      [[671, 672, 674, 675], [671, 672, 674, 675], False])
check('one with no file id comes back, its .partial kept', os.path.exists(no_id_partial), True)
check('found by a stand-in, its version negated, its file left for its turn to name (#374)',
      [getattr(restarted.get_progress(-675), 'version_id', None), (restarted._jobs.get(-675) or {}).get('file_id')],
      [675, None])
check('the console says which', any('kept_670.safetensors' in line['text'] and 'Already in your library' in line['text']
                                    for line in console.since(said_from)[0]), True)

# Resumed, it is asked again: it may have arrived since the restart.
fetched = []
restarted._fetch_job = lambda key, job: fetched.append(key) or key
in_library[74] = [here]
restarted.resume(74)
restarted.wait()
found = restarted.get_progress(74)
check('resumed when the library has it now: complete, that file, nothing fetched, its .partial gone',
      [getattr(found, 'status', None), getattr(found, 'file_path', None), getattr(found, 'filed', None),
       fetched, os.path.exists(kept_partial), kept_ids()],
      ['complete', here, 'Already in your library', [], False, [671, 672, 675]])
# The page follows a complete download until it is synced: in the library.
check('and synced, so the page stops following it', getattr(found, 'synced', None), True)
for key in (71, 72, -675):
    restarted.cancel(key)
in_library.clear()
for path in (here, away):
    os.remove(path)

# ------------------------------------------------- the library first (#276)
# A download looked only at the path it would file to: a copy moved into a
# subfolder of one's own, or filed by an older template, was fetched again
# beside it, and a file deleted by hand came back somewhere else, a second
# row. The library is asked first, by the Civitai file id, at the download's
# turn - the file may have arrived while it waited.
fetched = []
service._download_file = lambda *a, **k: fetched.append(a[1]) or real_download_file(*a, **k)
templated = os.path.join(CKPT_DIR, 'model.safetensors')


def tidy(*paths):
    for path in paths:
        for p in (path, os.path.splitext(path)[0] + '.civitai.info'):
            if os.path.exists(p):
                os.remove(p)


mine = os.path.join(CKPT_DIR, 'mine')
os.makedirs(mine, exist_ok=True)
moved = on_disk(mine, 'model.safetensors')
in_library[F(540)] = [moved]
del synced[:]
tidy(templated)
civitai_says(FakeResponse([b'weights']))
held =service.download_version(540, CHECKPOINT, version(id=540))
check('a file the library holds in a subfolder of its own is not fetched again: already there',
      (held.status, held.file_path, getattr(held, 'filed', None), held.synced, fetched,
       os.path.exists(templated)),
      ('complete', moved, 'Already in your library', True, [], False))
check('nothing is added to the library: it is there', synced, [])

gone = os.path.join(CKPT_DIR, 'deleted by hand', 'renamed.safetensors')
in_library[F(541)] = [os.path.join(ELSEWHERE, 'model.safetensors'), gone]
tidy(templated)
civitai_says(FakeResponse([b'weights']))
back =service.download_version(541, CHECKPOINT, version(id=541))
check('one the library lists, gone from disk, comes back where it was, under its name there',
      (back.status, back.file_path, open(gone, 'rb').read() if os.path.exists(gone) else None,
       synced[-1] if synced else None, os.path.exists(templated)),
      ('complete', gone, b'weights', gone, False))
check('its folder made again; another WebUI\'s row, not on disk, gives no path',
      (os.path.isdir(os.path.dirname(gone)), fetched[-1] if fetched else None), (True, gone + '.partial'))
tidy(gone)
shutil.rmtree(os.path.dirname(gone), ignore_errors=True)

in_library[F(542)] = [gone, moved]
fetched = []
service._download_file = lambda *a, **k: fetched.append(a[1]) or real_download_file(*a, **k)
tidy(templated)
civitai_says(FakeResponse([b'weights']))
both =service.download_version(542, CHECKPOINT, version(id=542))
check('one file on two rows, one held here, one gone: held, not fetched',
      (both.status, both.file_path, fetched), ('complete', moved, []))
os.remove(moved)

theirs = on_disk(ELSEWHERE, 'model.safetensors')
in_library[F(543)] = [theirs]
tidy(templated)
civitai_says(FakeResponse([b'weights']))
other_webui =service.download_version(543, CHECKPOINT, version(id=543))
check('a copy only in a folder this WebUI does not load is fetched here, as before (#188)',
      (other_webui.status, other_webui.file_path), ('complete', templated))
tidy(templated, theirs)

# An embedding in a LoRA folder, a LoRA in the embeddings folder (#503): Forge
# loads neither from there, so its chip said it was missing - and its download
# that it was here, with nothing fetched.
EMBEDDINGS = os.path.join(WORK, 'embeddings')
os.makedirs(EMBEDDINGS, exist_ok=True)
embeddings_before = getattr(cmd_opts, 'embeddings_dir', None)
cmd_opts.embeddings_dir = EMBEDDINGS
fetched = []
service._download_file = lambda *a, **k: fetched.append(a[1]) or real_download_file(*a, **k)


def asked_with(version_id, at, file_type, model_type):
    """A download of a file the library holds at `at`: (held at the press, status, where, fetched)."""
    in_library[F(version_id)] = [at]
    file_types[at] = file_type
    del fetched[:]
    civitai_says(FakeResponse([b'weights']))
    place = service.library_place(F(version_id))[0]
    got = service.download_version(version_id, dict(CHECKPOINT, type=model_type), version(id=version_id))
    return place, got.status, got.file_path, len(fetched)


stray_embedding = on_disk(LORA_DIR, 'model.safetensors')
to_embeddings = os.path.join(EMBEDDINGS, 'model.safetensors')
check('#503: an embedding held only in a LoRA folder is downloaded, to the embeddings folder',
      asked_with(546, stray_embedding, 'TextualInversion', 'TextualInversion'), (None, 'complete', to_embeddings, 1))
check('and the one in the LoRA folder is left there', os.path.exists(stray_embedding), True)
on_disk(EMBEDDINGS, 'model.safetensors')
check('one in its own folder is not fetched again',
      asked_with(547, to_embeddings, 'TextualInversion', 'TextualInversion'), ('held', 'complete', to_embeddings, 0))
tidy(stray_embedding, to_embeddings)
stray_lora = on_disk(EMBEDDINGS, 'model.safetensors')
check('#503: a LoRA held only in the embeddings folder is downloaded, to the LoRA folder',
      asked_with(548, stray_lora, 'LoCon', 'LORA'), (None, 'complete', os.path.join(LORA_DIR, 'model.safetensors'), 1))
tidy(stray_lora, os.path.join(LORA_DIR, 'model.safetensors'))
stray_checkpoint = on_disk(LORA_DIR, 'model.safetensors')
check('a checkpoint in another type\'s folder is held, as before: no prompt names one',
      asked_with(549, stray_checkpoint, 'Checkpoint', 'Checkpoint'), ('held', 'complete', stray_checkpoint, 0))
tidy(stray_checkpoint)
cmd_opts.embeddings_dir = embeddings_before
file_types.clear()

# Paused while fetched back, and a sync forgot its row meanwhile - or the
# folder template changed: the resume carries on where its .partial is. It
# started over at the template's path, its .partial left behind.
os.makedirs(os.path.dirname(gone), exist_ok=True)
kept_part = on_disk(os.path.dirname(gone), 'renamed.safetensors.partial')
in_library.clear()
service._jobs[F(544)] = {'partial_path': kept_part}
resumed_at = []
service._download_file = lambda url, path, headers, progress, resume_from=0: resumed_at.append((path, resume_from)) or False
service.download_version(544, CHECKPOINT, version(id=544), resume=True)
check('a resume carries on where its .partial is, from its size, not at the template\'s path',
      resumed_at, [(kept_part, len(b'weights'))])
os.remove(kept_part)
shutil.rmtree(os.path.dirname(gone), ignore_errors=True)
service._jobs.pop(F(544), None)

# Resumed when the library holds it now: nothing fetched, its .partial gone.
moved = on_disk(mine, 'model.safetensors')
held_part = on_disk(CKPT_DIR, 'model.safetensors.partial')
in_library[F(545)] = [moved]
service._jobs[F(545)] = {'partial_path': held_part}
resumed = service.download_version(545, CHECKPOINT, version(id=545), resume=True)
check('resumed when the library holds it: complete, that file, its .partial gone',
      (resumed.status, resumed.file_path, os.path.exists(held_part)), ('complete', moved, False))
os.remove(moved)
in_library.clear()
service._download_file = real_download_file

leftovers = [os.path.join(root, f) for root, _, files in os.walk(MODELS) for f in files if f.endswith('.partial')]
check('after every download here, failed ones included, no .partial is left anywhere', leftovers, [])

# ------------------------------------------------- filed by what it is (#54)
# The folder is chosen before the file exists, from Civitai's type - the
# uploader's: a VAE shared as a "Checkpoint" landed in Stable-diffusion, where
# Forge offers it as a checkpoint. Read once it has arrived, it goes where a
# VAE goes. The header is stood in for: the bytes here are no model.
import model_manager.file_identity as file_identity      # noqa: E402
from model_manager.architecture import Architecture      # noqa: E402
real_identify = file_identity.identify
file_identity.identify = lambda path, *a, **k: Architecture(None, None, False, False, 'VAE', 'the test')
VAE_DIR = os.path.join(MODELS, 'VAE')
in_vae = os.path.join(VAE_DIR, 'model.safetensors')
in_ckpt = os.path.join(CKPT_DIR, 'model.safetensors')


def clear():
    for path in (in_vae, in_ckpt):
        for p in [path] + [os.path.splitext(path)[0] + '.civitai.info']:
            if os.path.exists(p):
                os.remove(p)


clear()
civitai_says(FakeResponse([b'weights']))
filed = service.download_version(530, CHECKPOINT, version(id=530))
check('a VAE listed under a Checkpoint model is filed in VAE',
      (filed.status, filed.file_path, os.path.exists(in_vae), os.path.exists(in_ckpt)),
      ('complete', in_vae, True, False))
check('with its .civitai.info beside it', os.path.exists(os.path.splitext(in_vae)[0] + '.civitai.info'), True)
check('added to the library where it is', synced[-1], in_vae)
check('and the download says where it went, and why', (getattr(filed, 'filed', None) or '').startswith('Filed in'), True)

# The same file already in its folder: this copy - made moments ago - goes,
# and the one there is the one the library adds.
clear()
os.makedirs(VAE_DIR, exist_ok=True)
io.open(in_vae, 'wb').write(b'weights')
civitai_says(FakeResponse([b'weights']))
twin = service.download_version(531, CHECKPOINT, version(id=531))
check('the same file already in VAE: this copy goes, that one is added',
      (twin.status, twin.file_path, os.path.exists(in_ckpt), open(in_vae, 'rb').read()),
      ('complete', in_vae, False, b'weights'))
check('saying so', (getattr(twin, 'filed', None) or '').startswith('Already in'), True)

# A different file of that name: nothing is written over; this one stays
# where it landed, and says why.
clear()
io.open(in_vae, 'wb').write(b'someone else')
civitai_says(FakeResponse([b'weights']))
namesake = service.download_version(532, CHECKPOINT, version(id=532))
check('a different file of that name in VAE: left alone, and the download stays where it landed',
      (namesake.status, namesake.file_path, open(in_vae, 'rb').read()),
      ('complete', in_ckpt, b'someone else'))
check('saying why', (getattr(namesake, 'filed', None) or '').startswith('Left in'), True)

# Held by another program while it is moved (#422): Windows refuses the
# move's rename, and shutil.move copies the file, then cannot remove the
# original. Held here for real, by the stand-in for the file's header, with
# open(), which refuses rename and delete as another program's does; let go
# as soon as the download returns.
filing_held = []


def identify_holding(path, *a, **k):
    filing_held.append(io.open(path, 'rb'))
    return Architecture(None, None, False, False, 'VAE', 'the test')


clear()
synced_before = len(synced)
file_identity.identify = identify_holding
civitai_says(FakeResponse([b'weights']))
try:
    held_move = service.download_version(534, CHECKPOINT, version(id=534))
finally:
    while filing_held:
        filing_held.pop().close()
check('#422: held while moved to its type\'s folder: complete, left where it landed, no copy in VAE',
      (held_move.status, held_move.file_path, os.path.exists(in_ckpt), os.path.exists(in_vae)),
      ('complete', in_ckpt, True, False))
check('its .civitai.info beside it, added to the library there, saying why it was not moved',
      (os.path.exists(os.path.splitext(in_ckpt)[0] + '.civitai.info'), synced[synced_before:],
       (getattr(held_move, 'filed', None) or '').startswith('Left in') and 'could not be moved' in held_move.filed),
      (True, [in_ckpt], True))

clear()
io.open(in_vae, 'wb').write(b'weights')
synced_before = len(synced)
file_identity.identify = identify_holding
civitai_says(FakeResponse([b'weights']))
try:
    held_twin = service.download_version(535, CHECKPOINT, version(id=535))
finally:
    while filing_held:
        filing_held.pop().close()
check('the same file already in VAE, this copy held: complete, the one there is the library\'s, this copy '
      'left, saying so',
      (held_twin.status, held_twin.file_path, os.path.exists(in_ckpt),
       'could not be removed' in (getattr(held_twin, 'filed', None) or ''), synced[synced_before:],
       os.path.exists(os.path.splitext(in_vae)[0] + '.civitai.info')),
      ('complete', in_vae, True, True, [in_vae], True))

# What the file cannot say about itself keeps Civitai's folder.
clear()
file_identity.identify = lambda path, *a, **k: Architecture(None, None, False, False, 'Unknown', '')
civitai_says(FakeResponse([b'weights']))
unread = service.download_version(533, CHECKPOINT, version(id=533))
check('a file of unknown type stays in Civitai\'s folder', (unread.file_path, getattr(unread, 'filed', None)), (in_ckpt, None))
clear()
file_identity.identify = real_identify

# ------------------------------------------------ the root picked (#470)
# Model folders names the root a type's downloads go to. Neo's --lora-dir
# always holds its default, read first: LoRAs landed there whatever
# --lora-dirs gave.
import json as _json                                      # noqa: E402
LORA = dict(CHECKPOINT, type='LORA')
OWN_LORA = os.path.join(MODELS, 'Lora')
FIRST_LORAS = os.path.join(WORK, 'first_loras')
PICKED_LORAS = os.path.join(WORK, 'picked_loras')
for folder in (OWN_LORA, FIRST_LORAS, PICKED_LORAS):
    os.makedirs(folder, exist_ok=True)
cmd_opts.lora_dir, cmd_opts.lora_dirs = OWN_LORA, [FIRST_LORAS, PICKED_LORAS]


def pick(**targets):
    opts.model_manager_model_folders = _json.dumps({'targets': targets}) if targets else ''


pick()
check('#470: nothing picked, a LoRA goes where it always went: --lora-dir, holding its default',
      service.get_base_path('LORA'), OWN_LORA)
pick(LORA=PICKED_LORAS)
civitai_says(FakeResponse([b'weights']))
landed = service.download_version(560, LORA, version(id=560))
check('#470: the second --lora-dirs folder picked: a LoRA download lands there, under the template\'s folders',
      (landed.status, os.path.dirname(landed.file_path or '')),
      ('complete', os.path.join(PICKED_LORAS, ds.apply_folder_template(
          ds.setting('model_manager_civitai_folder_template'), LORA, version(id=560))).rstrip('\\/')))
check('#470: LoCon and DoRA follow LoRA\'s pick', (service.get_base_path('LoCon'), service.get_base_path('DoRA')),
      (PICKED_LORAS, PICKED_LORAS))
shutil.rmtree(os.path.join(PICKED_LORAS, '_SDXL_1.0'), ignore_errors=True)

pick(LORA=os.path.join(WORK, 'a folder the start file no longer gives'))
check('#470: a picked root no longer among the type\'s roots: where it would go without a pick',
      service.get_base_path('LORA'), OWN_LORA)

AWAY_LORAS = os.path.join(WORK, 'away_loras')
cmd_opts.lora_dirs = [FIRST_LORAS, AWAY_LORAS]
pick(LORA=AWAY_LORAS)
civitai_says(FakeResponse([b'weights']))
refused = service.download_version(561, LORA, version(id=561))
check('#470: the picked root not there at the turn: an Error row naming the folder, nothing created',
      (refused.status, AWAY_LORAS in (refused.error or ''), 'not there' in (refused.error or ''),
       os.path.exists(AWAY_LORAS)), ('error', True, True, False))
os.makedirs(AWAY_LORAS, exist_ok=True)
civitai_says(FakeResponse([b'weights']))
again = service.download_version(561, LORA, version(id=561))
check('#470: and once it is there, downloaded into it', (again.status, (again.file_path or '').startswith(AWAY_LORAS)),
      ('complete', True))
shutil.rmtree(AWAY_LORAS, ignore_errors=True)
cmd_opts.lora_dirs = [FIRST_LORAS, PICKED_LORAS]

# Filed by what it is, into the root picked for that type.
PICKED_VAES = os.path.join(WORK, 'picked_vaes')
FIRST_VAES = os.path.join(WORK, 'first_vaes')
for folder in (FIRST_VAES, PICKED_VAES):
    os.makedirs(folder, exist_ok=True)
cmd_opts.vae_dirs = [FIRST_VAES, PICKED_VAES]
pick(VAE=PICKED_VAES)
file_identity.identify = lambda path, *a, **k: Architecture(None, None, False, False, 'VAE', 'the test')
clear()
civitai_says(FakeResponse([b'weights']))
filed_picked = service.download_version(562, CHECKPOINT, version(id=562))
check('#470: a VAE listed under a Checkpoint goes to the VAE root picked, not the first VAE folder',
      (filed_picked.status, filed_picked.file_path), ('complete', os.path.join(PICKED_VAES, 'model.safetensors')))
tidy(os.path.join(PICKED_VAES, 'model.safetensors'), os.path.join(PICKED_VAES, 'model.civitai.info'))
shutil.rmtree(PICKED_VAES, ignore_errors=True)
clear()
civitai_says(FakeResponse([b'weights']))
stays = service.download_version(563, CHECKPOINT, version(id=563))
check('#470: the VAE root picked not there: it stays where it landed, saying why, nothing created',
      (stays.status, stays.file_path, 'not there' in (getattr(stays, 'filed', None) or ''),
       os.path.exists(PICKED_VAES)), ('complete', in_ckpt, True, False))
clear()
file_identity.identify = real_identify
cmd_opts.vae_dirs = []

# A paused download resumes where its .partial is, whatever is picked since.
pick(LORA=FIRST_LORAS)
kept_lora = on_disk(PICKED_LORAS, 'kept.safetensors.partial')
service._jobs[F(564)] = {'partial_path': kept_lora}
resumed_at = []
real_file = service._download_file
service._download_file = lambda url, path, headers, progress, resume_from=0: resumed_at.append(path) or False
service.download_version(564, LORA, version(id=564), resume=True)
service._download_file = real_file
check('#470: paused, then another root picked: it resumes in its own folder', resumed_at, [kept_lora])
os.remove(kept_lora)
service._jobs.pop(F(564), None)
pick()
cmd_opts.lora_dirs = []

# A file the library had and lost goes back where it was, whatever is picked.
OTHER_CKPTS = os.path.join(WORK, 'other_checkpoints')
os.makedirs(OTHER_CKPTS, exist_ok=True)
cmd_opts.ckpt_dirs = [OTHER_CKPTS]
pick(Checkpoint=OTHER_CKPTS)
lost = os.path.join(CKPT_DIR, 'lost', 'back.safetensors')
in_library[F(565)] = [lost]
civitai_says(FakeResponse([b'weights']))
back_again = service.download_version(565, CHECKPOINT, version(id=565))
check('#470: a file the library lost goes back to its folder, not to the root picked',
      (back_again.status, back_again.file_path), ('complete', lost))
tidy(lost)
shutil.rmtree(os.path.dirname(lost), ignore_errors=True)
in_library.clear()
pick()
cmd_opts.ckpt_dirs = []

# ------------------------------------------- queued by its ids, retried (#223)
# Named by model and version, a press joins the queue at once, by its ids:
# Civitai is asked at its turn, as for a download brought back after a
# restart. Asking first cost each press about 0.4 s. A failure there is the
# row's, and Retry puts it back at the end of the queue, asking afresh.
import model_manager.civitai as civitai_pkg               # noqa: E402


class TurnClient:
    """Civitai as a download's turn asks it: the model, or a failure."""
    model = None
    fails = None
    asked = []

    @classmethod
    def from_settings(cls):
        return cls()

    def get_model(self, model_id):
        TurnClient.asked.append(model_id)
        if TurnClient.fails:
            raise TurnClient.fails
        return TurnClient.model

    def close(self):
        pass


def queue_by_ids(q, version_id, **extra):
    try:
        return q.queue_download(version_id, None, None, file_id=F(version_id), model_id=42, **extra)
    except TypeError:               # a queue that takes no ids: the checks below say so
        return None


def job_of(q, version_id):
    return {k: (q._jobs.get(F(version_id)) or {}).get(k)
            for k in ('version_id', 'model_id', 'file_id', 'model_data', 'version_data')}


real_client = civitai_pkg.CivitaiClient
civitai_pkg.CivitaiClient = TurnClient
by_ids = Queueing(max_concurrent=0)
row = queue_by_ids(by_ids, 680, file_name='from the page.safetensors', size_kb=2.0)
check('queued by its ids: the row shows the name and size the page sent, waiting',
      [getattr(row, 'file_name', None), getattr(row, 'total_bytes', None), getattr(row, 'status', None)],
      ['from the page.safetensors', 2048, 'pending'])
check('its job holds the ids alone, for its turn', job_of(by_ids, 680),
      {'version_id': 680, 'model_id': 42, 'file_id': F(680), 'model_data': None, 'version_data': None})

TurnClient.model, TurnClient.asked = dict(CHECKPOINT, modelVersions=[version(id=680)]), []
release(680)
by_ids.max_concurrent = 1
by_ids._pump()
by_ids.wait()
check('at its turn, Civitai is asked for the model, then that version downloads',
      [TurnClient.asked, queued[-1], getattr(by_ids.get_progress(F(680)), 'status', None)],
      [[42], (680, None, F(680), False), 'complete'])

TurnClient.fails = RuntimeError('Civitai is busy')
queue_by_ids(by_ids, 681)
by_ids.wait()
failed = by_ids.get_progress(F(681))
check('a fetch that fails at its turn: an Error row saying what it could not do',
      [getattr(failed, 'status', None), getattr(failed, 'error', None)],
      ['error', 'Could not ask Civitai about this version: Civitai is busy'])

# Refused at its turn - paid, not bought, say - after Civitai answered: the
# answer is kept on the job. A retry must not reuse it.
TurnClient.fails = None
by_ids.max_concurrent = 0
by_ids.queue_download(683, CHECKPOINT, version(id=683), file_id=F(683))
by_ids.get_progress(F(683)).status, by_ids.get_progress(F(683)).error = 'error', 'Not bought'
queue_by_ids(by_ids, 682)
retry = getattr(by_ids, 'retry', lambda version_id: None)
check('Retry on an Error row: waiting again, its error cleared, last in the list',
      [retry(F(683)), [(p['version_id'], p['status'], p['error']) for p in by_ids.get_all_progress()][-2:]],
      [True, [(682, 'pending', None), (683, 'pending', None)]])
check('its job back to its ids alone, so its turn asks Civitai afresh', job_of(by_ids, 683),
      {'version_id': 683, 'model_id': 42, 'file_id': F(683), 'model_data': None, 'version_data': None})
check('Retry on a row that is not in error changes nothing',
      [retry(F(682)), retry(F(680)), [p['version_id'] for p in by_ids.get_all_progress()]],
      [False, False, [680, 681, 682, 683]])

TurnClient.model, TurnClient.asked = dict(CHECKPOINT, modelVersions=[version(id=682), version(id=683)]), []
release(682, 683)
by_ids.max_concurrent = 1
by_ids._pump()
by_ids.wait()
check('the retried one\'s turn asks Civitai again, then it downloads',
      [TurnClient.asked, queued[-1], getattr(by_ids.get_progress(F(683)), 'status', None)],
      [[42, 42], (683, None, F(683), False), 'complete'])
civitai_pkg.CivitaiClient = real_client

# ------------------------------------------ how many run at once, a setting (#279)
# How many downloads in parallel: 1 to 10, the same top as Civitai's requests per second.
# The queue is made with it, and follows a change at once: a higher number
# starts waiting downloads now; a lower one stops nothing, and starts none
# until fewer than it run. It was 2, fixed in the code.
reader = getattr(ds, 'configured_downloads_at_once', None)


def reads(value):
    opts.model_manager_downloads_at_once = value
    return reader() if reader else None


check('the setting reads as a whole number from 1 to 10; unreadable is the default',
      [reads(3), reads(0), reads(20), reads('many')], [3, 1, 10, 2])

kept_before, kept['rows'] = kept['rows'], []
opts.model_manager_downloads_at_once = 3
ds._download_service = None
check('the queue, first made, takes the saved number', ds.get_download_service().max_concurrent, 3)
ds._download_service = None
kept['rows'] = kept_before


def until(what, cond, seconds=3.0):
    deadline = time.time() + seconds
    while time.time() < deadline and not cond():
        time.sleep(0.01)
    return cond()


def statuses(q, ids):
    return [getattr(q.get_progress(F(v)), 'status', None) for v in ids]


AT_ONCE = [690, 691, 692, 693]
limited = Queueing(max_concurrent=2)
for version_id in AT_ONCE:
    limited.queue_download(version_id, CHECKPOINT, version(id=version_id))
until('two running', lambda: statuses(limited, AT_ONCE) == ['downloading', 'downloading', 'pending', 'pending'])
set_limit = getattr(limited, 'set_limit', lambda limit: None)
set_limit(3)
check('raised from 2 to 3: one more starts at once, the last still waits',
      [until('three running', lambda: statuses(limited, AT_ONCE)[2] == 'downloading') and statuses(limited, AT_ONCE)],
      [['downloading', 'downloading', 'downloading', 'pending']])

set_limit(1)
settle()
check('lowered to 1 with 3 running: none is paused or stopped',
      statuses(limited, AT_ONCE), ['downloading', 'downloading', 'downloading', 'pending'])
release(690)
until('one ended', lambda: statuses(limited, AT_ONCE)[0] == 'complete')
release(691)
until('two ended', lambda: statuses(limited, AT_ONCE)[1] == 'complete')
settle()
check('none starts while as many as the number still run - one does',
      statuses(limited, AT_ONCE), ['complete', 'complete', 'downloading', 'pending'])
release(692)
check('the last starts once fewer than 1 run',
      until('the last running', lambda: statuses(limited, AT_ONCE)[3] in ('downloading', 'complete')), True)
release(693)
limited.wait()
# Saving the setting tells a queue already made: settings_api_test.py.

# ------------------------- a large file over several connections (#282, #492)
# Civitai's storage holds each connection to about 60 MB/s, so a large file
# is fetched over several: each takes the next stretch of it nobody has, and
# the stretches are written in order into the one .partial. Until 0.105.1 each
# fetched one long part into a file of its own - part N .partial.N - and they
# were joined at the end; a download left so is still joined. The storage here
# answers each request by the Range it asks. A connection has at least PART_MIN
# of the file, made small so a 300-byte file is a "large" one.
import threading                                         # noqa: E402

STORAGE = 'https://storage.invalid/signed'
PARTS_URL = 'https://example.invalid/parts'


class PartResponse(FakeResponse):
    """A stretch of the file, in 10-byte chunks, with what a check puts between them."""
    def __init__(self, data, start, end, total, status_code=206, between=None, half=None, wait=0.0):
        def pieces(stretch):
            for at in range(0, len(stretch), 10):
                if wait:
                    yield lambda: time.sleep(wait)
                yield stretch[at:at + 10]
        half = len(data) // 2 if half is None else half
        chunks = (list(pieces(data[:half])) + [between] + list(pieces(data[half:])) if between is not None
                  else list(pieces(data)))
        super().__init__(chunks, total=len(data), status_code=status_code)
        if status_code == 206:
            self.headers['content-range'] = 'bytes %d-%d/%d' % (start, end, total)
        self.url = PartsSession.storage
        self.counted = True

    def close(self):
        if self.counted:
            self.counted = False
            with PartsSession.lock:
                PartsSession.open_now -= 1
        super().close()


class PartsSession:
    """Civitai's address and its storage, answering by the Range asked - or as `script` says."""
    body = b''
    asked = []
    storage = STORAGE                                   # where Civitai's address redirects
    script = None
    wait = 0.0
    lock = threading.Lock()
    open_now = 0
    most_open = 0

    def get(self, url, headers=None, stream=False, timeout=None):
        asked = (headers or {}).get('Range')
        body = PartsSession.body
        start, end = 0, len(body) - 1
        if asked:
            first, last = asked[len('bytes='):].split('-')
            start, end = int(first), (int(last) if last else len(body) - 1)
        with PartsSession.lock:
            PartsSession.asked.append((url, asked))
            nth = sum(1 for _, r in PartsSession.asked if r and int(r[6:].split('-')[0]) // 75 == start // 75)
        what = PartsSession.script(url, start, end, nth) if PartsSession.script else None
        if isinstance(what, Exception):
            raise what
        if what == 'whole' or not asked:
            reply = PartResponse(body, 0, len(body) - 1, len(body), status_code=200, wait=PartsSession.wait)
        else:
            # Half way through the part asked: an open first request runs on
            # past its part, which ends at the next multiple of 75.
            part_end = min(end, (start // 75) * 75 + 74)
            extra = 20 if what == 'longer' else 0
            reply = PartResponse(body[start:end + 1 + extra], start, end, len(body),
                                 between=what if callable(what) else None, half=(part_end - start + 1) // 2,
                                 wait=PartsSession.wait)
            if what == 'no size':
                reply.headers['content-range'] = 'bytes %d-%d/*' % (start, end)
        with PartsSession.lock:
            PartsSession.open_now += 1
            PartsSession.most_open = max(PartsSession.most_open, PartsSession.open_now)
        return reply


def storage_says(body, script=None, wait=0.0):
    PartsSession.body, PartsSession.script, PartsSession.wait = body, script, wait
    PartsSession.asked = []
    PartsSession.storage = STORAGE
    PartsSession.open_now = PartsSession.most_open = 0


def in_parts(version_id, body):
    return version(id=version_id, files=[{
        'id': F(version_id), 'name': 'parts_%d.safetensors' % version_id, 'primary': True,
        'downloadUrl': PARTS_URL, 'sizeKB': len(body) / 1024,
        'hashes': {'SHA256': hashlib.sha256(body).hexdigest().upper()}}])


def part_files(version_id):
    partial = os.path.join(CKPT_DIR, 'parts_%d.safetensors.partial' % version_id)
    return sorted(n for n in os.listdir(CKPT_DIR) if n.startswith(os.path.basename(partial)))


real_part_min = getattr(ds, 'PART_MIN', None)
ds.PART_MIN = 10
ds.requests = types.SimpleNamespace(Session=PartsSession, exceptions=real_requests.exceptions)
BIG = bytes(range(256)) + bytes(range(44))           # 300 bytes: four parts of 75
BIG_SHA = hashlib.sha256(BIG).hexdigest().upper()
kept['rows'] = []

storage_says(BIG)
whole = service.download_version(700, CHECKPOINT, in_parts(700, BIG))
ranges = [r for _, r in PartsSession.asked]
check('a large file: four requests, the first at Civitai\'s address for the first stretch, the rest at the '
      'storage for theirs',
      [len(ranges), PartsSession.asked[0] if PartsSession.asked else None,
       sorted((u, r) for u, r in PartsSession.asked[1:])],
      [4, (PARTS_URL, 'bytes=0-74'),
       [(STORAGE, 'bytes=150-224'), (STORAGE, 'bytes=225-299'), (STORAGE, 'bytes=75-149')]])
check('written in order: the file, its SHA-256 Civitai\'s, complete, nothing left beside it',
      [whole.status, io.open(whole.file_path, 'rb').read() == BIG if whole.file_path else None, whole.sha256,
       part_files(700)], ['complete', True, BIG_SHA, []])

storage_says(BIG, script=lambda url, start, end, nth: 'whole')
taken = service.download_version(701, CHECKPOINT, in_parts(701, BIG))
check('a storage that sends the whole file for the first stretch: one connection, with one more request',
      [PartsSession.asked, taken.status, io.open(taken.file_path, 'rb').read() == BIG if taken.file_path else None,
       part_files(701)], [[(PARTS_URL, 'bytes=0-74'), (PARTS_URL, None)], 'complete', True, []])

storage_says(BIG[:15])
small = service.download_version(702, CHECKPOINT, in_parts(702, BIG[:15]))
check('a file under two parts: one request with no Range, today\'s one connection',
      [[r for _, r in PartsSession.asked], small.status], [[None], 'complete'])

opts.model_manager_download_in_parts = False
storage_says(BIG)
off = service.download_version(703, CHECKPOINT, in_parts(703, BIG))
check('the switch off: one request with no Range, whatever the count',
      [[r for _, r in PartsSession.asked], off.status], [[None], 'complete'])
opts.model_manager_download_in_parts = True


def sizes(version_id):
    partial = os.path.join(CKPT_DIR, 'parts_%d.safetensors.partial' % version_id)
    return [os.path.getsize(p) if os.path.exists(p) else None
            for p in [partial] + ['%s.%d' % (partial, n) for n in (2, 3, 4)]]


def lay_parts(version_id, *lengths):
    """What a version before 0.105.1 left paused: parts of 75 bytes, each as far as `lengths` says; None, none."""
    partial = os.path.join(CKPT_DIR, 'parts_%d.safetensors.partial' % version_id)
    for n, length in enumerate(lengths):
        if length is not None:
            io.open(partial + ('.%d' % (n + 1) if n else ''), 'wb').write(BIG[n * 75:n * 75 + length])
    return partial


def pause_when_half(version_id, whole_stretches):
    """
    A script: the stretches in `whole_stretches` (0 to 3) come whole; the
    others stop half way until every one has, and the whole ones before them
    are written; then the download is paused.
    """
    half, written = [], 75 * next(n for n in range(5) if n not in whole_stretches)

    def between():
        with PartsSession.lock:
            half.append(1)
        until('the others half way', lambda: len(half) >= 4 - len(whole_stretches)
              and (sizes(version_id)[0] or 0) >= written)
        service._pause_flags[F(version_id)] = True

    return lambda url, start, end, nth: None if start // 75 in whole_stretches else between


def in_a_thread(version_id, seconds=5):
    """A download a break might never end: given up on after `seconds`, and cancelled."""
    running_ = threading.Thread(target=lambda: service.download_version(version_id, CHECKPOINT, in_parts(version_id, BIG)),
                                daemon=True)
    running_.start()
    running_.join(seconds)
    row = service.get_progress(F(version_id))
    seen = (row.status, row.error, sizes(version_id)[0], row.sha256)
    if running_.is_alive():
        service._cancel_flags[F(version_id)] = True
        running_.join(3)
    return seen


storage_says(BIG, script=pause_when_half(704, {0, 1}))
paused_big = service.download_version(704, CHECKPOINT, in_parts(704, BIG))
# The third stretch's half is 37 bytes; a chunk on its way as Pause is pressed may still be written.
got_to = sizes(704)[0] or 0
check('paused with two stretches whole, two half way: what came in order kept, in one file, the row saying how far',
      [paused_big.status, paused_big.to_dict()['downloaded_bytes'] - got_to, 150 <= got_to <= 197, bytes_of(os.path.join(CKPT_DIR, 'parts_704.safetensors.partial'))
       == BIG[:got_to], part_files(704)], ['paused', 0, True, True, ['parts_704.safetensors.partial']])
check('kept to resume after a restart, by its .partial',
      [(r['version_id'], os.path.basename(r['partial_path'] or '')) for r in kept['rows'] if r['version_id'] == 704],
      [(704, 'parts_704.safetensors.partial')])
after_restart = DownloadService(max_concurrent=2)
after_restart.restore()
check('after a restart, it is back paused, as far as it got',
      [getattr(after_restart.get_progress(F(704)), 'status', None),
       getattr(after_restart.get_progress(F(704)), 'downloaded_bytes', None)], ['paused', got_to])

storage_says(BIG)
on_again = service.download_version(704, CHECKPOINT, in_parts(704, BIG), resume=True)
check('resumed: the first request asks from where it got to, at Civitai\'s address; the rest at the storage, nothing '
      'fetched twice',
      [PartsSession.asked[0] if PartsSession.asked else None, sorted(PartsSession.asked[1:])],
      [(PARTS_URL, 'bytes=%d-%d' % (got_to, got_to + 74)),
       [(STORAGE, 'bytes=%d-%d' % (at, min(at + 74, 299))) for at in range(got_to + 75, 300, 75)]])
check('and the file itself is whole, what was kept in it, its SHA-256 Civitai\'s',
      [on_again.status, bytes_of(on_again.file_path) == BIG, on_again.sha256, part_files(704)],
      ['complete', True, BIG_SHA, []])

# A resumed large download that Civitai refuses with a 401 or 403 starts
# over, as before #474: what it kept removed. (One connection's: "a resumed
# paid download Civitai refuses with a 403", further down.)
for refused_id, code in ((718, 403), (719, 401)):
    storage_says(BIG, script=pause_when_half(refused_id, {0, 1}))
    held = service.download_version(refused_id, CHECKPOINT, in_parts(refused_id, BIG))
    held_then = [held.status, part_files(refused_id)]
    storage_says(BIG, script=lambda url, start, end, nth, code=code: http_error(
        code, '{"error":"Early Access","message":"This asset is in Early Access."}'))
    refused_big = service.download_version(refused_id, CHECKPOINT, in_parts(refused_id, BIG), resume=True)
    check('a resumed large download Civitai refuses with a %d: an error, what it kept removed' % code,
          [held_then, refused_big.status, part_files(refused_id)],
          [['paused', ['parts_%d.safetensors.partial' % refused_id]], 'error', []])

# Turned off while paused: the rest over one connection.
storage_says(BIG, script=pause_when_half(705, {0, 1}))
service.download_version(705, CHECKPOINT, in_parts(705, BIG))
opts.model_manager_download_in_parts = False
storage_says(BIG, wait=0.005)
one_by_one = service.download_version(705, CHECKPOINT, in_parts(705, BIG), resume=True)
check('the switch turned off while paused: the rest over one connection, the file whole',
      [PartsSession.most_open, len(PartsSession.asked), (PartsSession.asked[0][1] or '').endswith('-'),
       PartsSession.asked[0][1] != 'bytes=0-', one_by_one.sha256], [1, 1, True, True, BIG_SHA])
opts.model_manager_download_in_parts = True

# The count lowered while paused: at most that many connections at once.
storage_says(BIG, script=pause_when_half(706, set()))
service.download_version(706, CHECKPOINT, in_parts(706, BIG))
opts.model_manager_connections_per_file = 2
storage_says(BIG, wait=0.005)
two_at_once = service.download_version(706, CHECKPOINT, in_parts(706, BIG), resume=True)
check('four stretches half way, the count set to 2, resumed: at most two at once, the file whole',
      [PartsSession.most_open <= 2, len(PartsSession.asked), two_at_once.sha256], [True, 4, BIG_SHA])
check('and it reads the count anew at each start: two did run at once', PartsSession.most_open, 2)

# The count changed while a download runs: it keeps what it began with.
opts.model_manager_connections_per_file = 4
arrived = []


def lower_meanwhile(url, start, end, nth):
    def between():
        with PartsSession.lock:
            arrived.append(start)
        until('all four running', lambda: len(arrived) >= 4)
        opts.model_manager_connections_per_file = 2
    return between


storage_says(BIG, script=lower_meanwhile)
kept_on = service.download_version(707, CHECKPOINT, in_parts(707, BIG))
check('the count lowered while it runs: its four connections carry on, the file whole',
      [len(arrived), PartsSession.most_open, kept_on.sha256], [4, 4, BIG_SHA])
opts.model_manager_connections_per_file = 4

# A connection drops: its stretch alone asks again, from where it got to - the
# storage, as its link still holds.
def drop_stretch_3(url, start, end, nth):
    if start // 75 == 2 and nth == 1:
        def broken():
            raise real_requests.exceptions.ConnectionError('dropped')
        return broken
    return None


storage_says(BIG, script=drop_stretch_3)
dropped = service.download_version(708, CHECKPOINT, in_parts(708, BIG))
asked_3 = [(u, r) for u, r in PartsSession.asked if r and int(r[6:].split('-')[0]) // 75 == 2]
check('a connection drops: its stretch asks the storage again from where it got to; no other stretch again',
      [asked_3, len(PartsSession.asked), dropped.sha256],
      [[(STORAGE, 'bytes=150-224'), (STORAGE, 'bytes=187-224')], 5, BIG_SHA])

# A stretch the storage sends whole every time: asked three times - Civitai's
# address after the first, for a fresh link - then the rest in long parts; the
# first of them refused alike, the download pauses, saying why, every byte
# before it kept.
storage_says(BIG, script=lambda url, start, end, nth: 'whole' if start // 75 == 2 else None)
status, error, _, _ = in_a_thread(709)
check('a stretch the storage will not send: asked three times, then as the first long part, then paused, saying why, '
      'every byte before it kept',
      [[(u, r) for u, r in PartsSession.asked if r and int(r[6:].split('-')[0]) // 75 == 2], status,
       error, sizes(709)[0]],
      [[(STORAGE, 'bytes=150-224')] + [(PARTS_URL, 'bytes=150-224')] * 2 + [(PARTS_URL, 'bytes=150-')] * 3, 'paused',
       "Civitai's storage would not send part 1 of 7. Resume to try again.", 150])

# The stretches keep failing and long requests do not: the rest comes in long
# parts, as many as the settings give connections, joined to what is kept.
def short_refused(since, also=None):
    """The storage refuses a stretch from `since` on, by its length; a long request it answers, as `also` says."""
    def script(url, start, end, nth):
        if start >= since and (end + 1) % 75 == 0 and end - start < 75 and end < 299:
            return http_error(404, url=STORAGE)
        return also(url, start, end, nth) if also and start >= since else None
    return script


def all_parts(version_id):
    """Each part file's number and size, the .partial as 1."""
    stem = 'parts_%d.safetensors.partial' % version_id
    return {int(n[len(stem) + 1:] or 1): os.path.getsize(os.path.join(CKPT_DIR, n)) for n in part_files(version_id)}


real_read, reads = service._read_kept, []
service._read_kept = lambda *args, **kwargs: (reads.append(1), real_read(*args, **kwargs))[1]
for version_id, since, connections in ((7511, 75, 4), (7512, 150, 4), (7513, 150, 2), (7514, 75, 3)):
    opts.model_manager_connections_per_file = connections
    storage_says(BIG, script=short_refused(since), wait=0.005)
    status, error, _, sha = in_a_thread(version_id)
    ranges = [r for _, r in PartsSession.asked]
    long_ones = ranges[ranges.index('bytes=%d-' % since):] if 'bytes=%d-' % since in ranges else []
    check('stretches refused from byte %d on, %d connections: the rest in %d long requests, the file whole, no part left'
          % (since, connections, connections),
          [status, error, sha if bytes_of(service.get_progress(F(version_id)).file_path) == BIG else None,
           len(long_ones), part_files(version_id)],
          ['complete', None, BIG_SHA, connections, []])
check('and what was kept is not read again for it', reads, [])
service._read_kept = real_read
opts.model_manager_connections_per_file = 4

# Too little left for two connections: one long request, and no part beside.
ds.PART_MIN, beside = 80, []
storage_says(BIG, script=short_refused(150, lambda url, start, end, nth: lambda: beside.extend(part_files(7515))))
status, _, _, sha = in_a_thread(7515)
check('too little left for two connections: one long request, nothing beside the .partial',
      [status, sha, set(beside)], ['complete', BIG_SHA, {'parts_7515.safetensors.partial'}])
ds.PART_MIN = 10

# Paused in long parts, the WebUI restarted, resumed: each part goes on from
# where it got to.
halves = []


def pause_in_parts(url, start, end, nth):
    def between():
        halves.append(start)
        until('every part half way', lambda: len(halves) >= 4)
        service._pause_flags[F(7516)] = True
    return between


storage_says(BIG, script=short_refused(150, pause_in_parts))
status, _, _, _ = in_a_thread(7516)
left_then = all_parts(7516)
again_ = DownloadService(max_concurrent=2)
again_.restore()
shown = getattr(again_.get_progress(F(7516)), 'downloaded_bytes', None)
storage_says(BIG, script=short_refused(150))
went_on = again_.download_version(7516, CHECKPOINT, in_parts(7516, BIG), resume=True)
starts = sorted(int(r[6:].split('-')[0]) for _, r in PartsSession.asked)
check('paused in long parts, then a restart: back as far as it got, every part kept',
      [status, sorted(left_then), shown == sum(left_then.values()) > 150], ['paused', [1, 5, 6, 7], True])
check('resumed: each part from where it got to, and the file itself whole',
      [starts, went_on.status, went_on.sha256 if bytes_of(went_on.file_path) == BIG else None, part_files(7516)],
      [[at + left_then.get(n, 0) if n > 1 else left_then.get(1) for n, at in ((1, 0), (5, 171), (6, 214), (7, 257))],
       'complete', BIG_SHA, []])

# Cancelled in long parts: everything goes.
storage_says(BIG, script=short_refused(150, lambda url, start, end, nth: (
    lambda: service._cancel_flags.__setitem__(F(7517), True))))
status, _, _, _ = in_a_thread(7517)
check('cancelled in long parts: the .partial and every part gone', [status, part_files(7517)], ['cancelled', []])
service._cancel_flags.pop(F(7517), None)

# Cancelled while it runs: the file goes.
def cancel_in_part_2(url, start, end, nth):
    if start // 75 == 1:
        return lambda: service._cancel_flags.__setitem__(F(710), True)
    return None


storage_says(BIG, script=cancel_in_part_2)
gone_parts = service.download_version(710, CHECKPOINT, in_parts(710, BIG))
check('cancelled over several connections: the .partial gone',
      [gone_parts.status, part_files(710)], ['cancelled', []])
service._cancel_flags.pop(F(710), None)

# A join cut short by a restart: part 2 added and gone, part 3 added in part
# and still there. It goes on, nothing downloaded again.
for version_id, added in ((711, 180), (7518, 150)):
    gap = lay_parts(version_id, 0, None, 75, 75)
    io.open(gap, 'wb').write(BIG[:added])
    storage_says(BIG)
    joined_on = service.download_version(version_id, CHECKPOINT, in_parts(version_id, BIG), resume=True)
    check('a join cut short with %d bytes of 300 in: carried on, one request for the size, and whole' % added,
          [PartsSession.asked, joined_on.status, joined_on.sha256, part_files(version_id)],
          [[(PARTS_URL, 'bytes=%d-' % added)], 'complete', BIG_SHA, []])

# A part missing between two: they do not add up, and the download starts again.
lay_parts(7519, 75, 75, None, 75)
storage_says(BIG)
started_again = service.download_version(7519, CHECKPOINT, in_parts(7519, BIG), resume=True)
check('part 3 of 4 missing: started again, and whole',
      [PartsSession.asked[0] if PartsSession.asked else None, started_again.sha256, part_files(7519)],
      [(PARTS_URL, 'bytes=0-74'), BIG_SHA, []])

# Civitai redirects a resume to the storage and the storage refuses it: paused,
# what it has kept - of one file, and of parts, the first asked or a later one.
for version_id, lengths, at, left_there in ((7520, (150,), 0, [150, None, None, None]),
                                            (7521, (40, 20, 20, 20), 0, [40, 20, 20, 20]),
                                            (7522, (75, 20, 75, 75), 80, [75, 20, 75, 75])):
    io.open(lay_parts(version_id, *lengths), 'wb').write(BIG[:lengths[0]])
    storage_says(BIG, script=lambda url, start, end, nth, at=at: http_error(403, url=STORAGE) if start >= at else None)
    turned_away = service.download_version(version_id, CHECKPOINT, in_parts(version_id, BIG), resume=True)
    check('resumed from %s, the storage refusing it: paused, all of it kept' % (lengths,),
          [turned_away.status, 'HTTP 403' in (turned_away.error or ''), sizes(version_id)],
          ['paused', True, left_there])

# A failed request's words end with the address it asked - the storage's is
# signed, and opens the file for whoever has it. Neither the row nor the
# console says it, whichever way the file was fetched.
SIGNED = '/file?X-Amz-Expires=86400&X-Amz-Signature=0a1b2c'


def busy_and_signed(url, start, end, nth):
    error = http_error(503)
    error.args = ('503 Server Error: Slow Down for url: https://storage.invalid' + SIGNED,)
    return error


def unreached_and_signed(url, start, end, nth):
    return real_requests.exceptions.ConnectionError(
        "HTTPSConnectionPool(host='storage.invalid', port=443): Max retries exceeded with url: " + SIGNED
        + " (Caused by ConnectTimeoutError('timed out'))")


patience, ds.LINE_DOWN_FOR = getattr(ds, 'LINE_DOWN_FOR', None), 0.3
version_id = 7530
for what, lengths, since, in_parts_on in (('over one connection', (150,), 0, False),
                                          ('in order, its first request', (150,), 0, True),
                                          ('in order, a later one, and the long parts after', (75,), 150, True),
                                          ('in parts, its first request', (40, 20, 20, 20), 0, True),
                                          ('in parts, a later one', (75, 20, 75, 75), 80, True)):
    for failing_so, reason in ((busy_and_signed, 'Slow Down'), (unreached_and_signed, 'timed out')):
        version_id += 1
        io.open(lay_parts(version_id, *lengths), 'wb').write(BIG[:lengths[0]])
        opts.model_manager_download_in_parts = in_parts_on
        storage_says(BIG, script=lambda url, start, end, nth, since=since, failing_so=failing_so: (
            failing_so(url, start, end, nth) if start >= since else None))
        printed = io.StringIO()
        with contextlib.redirect_stdout(printed):
            signed_row = service.download_version(version_id, CHECKPOINT, in_parts(version_id, BIG), resume=True)
        said = (signed_row.error or '', printed.getvalue())
        check('resumed %s, failing (%s): the row and the console say why, and no address' % (what, reason),
              [signed_row.status, [(reason in text or 'HTTP 503' in text, 'X-Amz' in text) for text in said]],
              ['paused', [(True, False), (True, False)]])
opts.model_manager_download_in_parts = True
ds.LINE_DOWN_FOR = patience

# Nor the API key, which requests quotes when a line break in it keeps it from being sent.
key_said = getattr(ds, '_said', str)(real_requests.exceptions.InvalidHeader(
    "Invalid leading whitespace, reserved character(s), or return character(s) in header value: 'Bearer abc\\ndef'"))
check('an API key that cannot be sent is not quoted', ['header value' in key_said, 'abc' in key_said, 'def' in key_said],
      [True, False, False])

# Cancel or Pause pressed while the line is down, as the first request is
# tried: heard at once, not after the three tries, and Cancel is not a pause.
version_id = 7545
for what, lengths, in_parts_on in (('over one connection', (150,), False), ('in order', (150,), True),
                                   ('in parts', (40, 20, 20, 20), True)):
    for flags, then in (('_cancel_flags', 'cancelled'), ('_pause_flags', 'paused')):
        version_id += 1
        io.open(lay_parts(version_id, *lengths), 'wb').write(BIG[:lengths[0]])
        opts.model_manager_download_in_parts = in_parts_on

        def pressed(url, start, end, nth, version_id=version_id, flags=flags):
            getattr(service, flags)[F(version_id)] = True
            return real_requests.exceptions.ConnectionError('the line is down')

        storage_says(BIG, script=pressed)
        stopped_row = service.download_version(version_id, CHECKPOINT, in_parts(version_id, BIG), resume=True)
        check('%s, its first request failing, then pressed: %s, nothing asked after' % (what, then),
              [stopped_row.status, len(PartsSession.asked), bool(part_files(version_id)), stopped_row.error],
              [then, 1, then == 'paused', None if then == 'paused' else 'Download cancelled'])
        getattr(service, flags).pop(F(version_id), None)
opts.model_manager_download_in_parts = True

# One file from start to end: never a second beside it, as the parts were.
seen_files = []
storage_says(BIG, script=lambda url, start, end, nth: lambda: seen_files.extend(part_files(720)))
one_file = service.download_version(720, CHECKPOINT, in_parts(720, BIG))
check('over four connections: one file on the disk from start to end, and it is right',
      [one_file.status, one_file.sha256, sorted(set(seen_files))],
      ['complete', BIG_SHA, ['parts_720.safetensors.partial']])

# The first stretch arrives last: the others wait for it.
while_held = []


def first_last(url, start, end, nth):
    def between():
        until('the rest asked', lambda: len(PartsSession.asked) >= 4)
        until('the rest here', lambda: service.get_progress(F(721)).to_dict()['downloaded_bytes'] >= 225 + 30, 1.0)
        while_held.append((sizes(721)[0], service.get_progress(F(721)).to_dict()['downloaded_bytes'] >= 225 + 30))
    return between if start == 0 else None


storage_says(BIG, script=first_last)
in_turn = service.download_version(721, CHECKPOINT, in_parts(721, BIG))
check('the first stretch arrives last: nothing of the others is written before it, the row counts them, and the '
      'file is right', [in_turn.sha256, [(size <= 75, counted) for size, counted in while_held]],
      [BIG_SHA, [(True, True)]])

# How many stretches are taken ahead: two past the connections, no more and no less.
ds.STRETCH = 20
opts.model_manager_connections_per_file = 2
meanwhile = []


def slow_first(url, start, end, nth):
    def between():
        time.sleep(0.3)
        meanwhile.append(len(PartsSession.asked))
    return between if start == 0 else None


storage_says(BIG, script=slow_first)
_, _, _, sha = in_a_thread(722)
check('the first stretch slow, two connections: four stretches asked for meanwhile, two past the connections',
      [sha, meanwhile], [BIG_SHA, [4]])
ds.STRETCH = 75
opts.model_manager_connections_per_file = 4

# How long a connection may bring nothing.
real_get, limits = PartsSession.get, set()
PartsSession.get = lambda self, url, headers=None, stream=False, timeout=None: (
    limits.add((url, timeout)), real_get(self, url, headers, stream, timeout))[1]
storage_says(BIG)
try:
    service.download_version(723, CHECKPOINT, in_parts(723, BIG))
finally:
    PartsSession.get = real_get
check('a connection to the storage may be silent for 10 s; Civitai itself has 60 to answer',
      sorted(limits), [(PARTS_URL, (60, 60)), (STORAGE, (60, 10))])

# The line down for a while is waited out; down for good, the download pauses.
down = []


def line_down(times):
    del down[:]

    def script(url, start, end, nth):
        if 150 <= start < 225 and len(down) < times:
            down.append(url)
            return real_requests.exceptions.ConnectionError('the line is down')
        return None
    return script


storage_says(BIG, script=line_down(6))
status, error, _, sha = in_a_thread(724)
check('the line fails six times, then is back: the storage asked twice, then Civitai, and the file whole',
      [status, sha, down], ['complete', BIG_SHA, [STORAGE, STORAGE] + [PARTS_URL] * 4])
real_patience, ds.LINE_DOWN_FOR = getattr(ds, 'LINE_DOWN_FOR', None), 0.3
storage_says(BIG, script=line_down(10 ** 9))
status, error, so_far, _ = in_a_thread(725)
check('the line down for good: paused, saying why, what came before kept',
      [status, 'line is down' in (error or ''), so_far], ['paused', True, 150])
ds.LINE_DOWN_FOR = real_patience
# The long parts tried meanwhile brought nothing: no split is left to keep to.
left_after = all_parts(725)
opts.model_manager_connections_per_file = 2
storage_says(BIG, wait=0.005)
back_on = service.download_version(725, CHECKPOINT, in_parts(725, BIG), resume=True)
check('the line back, resumed: in order again, by the connections as they are now, and whole',
      [left_after, sorted(r for _, r in PartsSession.asked), PartsSession.most_open <= 2, back_on.sha256],
      [{1: 150}, ['bytes=150-224', 'bytes=225-299'], True, BIG_SHA])
opts.model_manager_connections_per_file = 4

# The time is since the last byte, not since the stretch began: one that came
# slowly, then fails a few times, is not given up on.
ds.LINE_DOWN_FOR, slow_then = 0.3, []


def slow_then_down(url, start, end, nth):
    if 150 <= start < 225:
        slow_then.append(start)
        if len(slow_then) == 1:
            def between():
                time.sleep(0.5)
            return between
        if len(slow_then) < 6:
            return real_requests.exceptions.ConnectionError('down')
    return None


class CutShort(PartResponse):
    """An answer whose connection drops before its last chunk."""
    def iter_content(self, chunk_size=None):
        came = list(self.chunks)
        for chunk in came[:-1]:
            if callable(chunk):
                chunk()
            else:
                yield chunk
        raise real_requests.exceptions.ConnectionError('dropped')


real_get = PartsSession.get


def cut_first(self, *args, **kwargs):
    reply = real_get(self, *args, **kwargs)
    if len(slow_then) == 1 and not hasattr(PartsSession, 'cut'):
        PartsSession.cut = True
        reply.__class__ = CutShort
    return reply


PartsSession.get = cut_first
storage_says(BIG, script=slow_then_down)
try:
    status, _, _, sha = in_a_thread(734)
finally:
    PartsSession.get = real_get
    if hasattr(PartsSession, 'cut'):
        del PartsSession.cut
check('a stretch that came for longer than a line may be down, then fails four times: carried on, and whole',
      [status, sha, len(slow_then)], ['complete', BIG_SHA, 6])
ds.LINE_DOWN_FOR = real_patience

# Dropped again and again, bytes coming each time: asked again at once, never
# with the waits of a line that is down.
ds.TRY_AGAIN_IN, drops = 0.3, []


def drops_on(url, start, end, nth):
    if start // 75 == 2 and len(drops) < 5:
        def broken():
            drops.append(1)
            raise real_requests.exceptions.ConnectionError('dropped')
        return broken
    return None


storage_says(BIG, script=drops_on)
began = time.time()
status, _, _, sha = in_a_thread(735, 10)
check('dropped five times, bytes coming each time: asked again at once, and whole',
      [status, sha, len(drops), time.time() - began < 1.0], ['complete', BIG_SHA, 5, True])
ds.TRY_AGAIN_IN = 0.01

# A refusal that mends: the second try at once, the third after a wait.
ds.TRY_AGAIN_IN = 0.2
tries = []


def mends(url, start, end, nth):
    if start // 75 == 2:
        tries.append(time.time())
        if len(tries) < 3:
            return http_error(404, url=STORAGE)
    return None


storage_says(BIG, script=mends)
mended = service.download_version(726, CHECKPOINT, in_parts(726, BIG))
check('refused twice: asked again at once, then after a wait, and whole',
      [mended.sha256, len(tries), tries[1] - tries[0] < 0.15 if len(tries) > 1 else None,
       tries[2] - tries[1] >= 0.15 if len(tries) > 2 else None], [BIG_SHA, 3, True, True])

# A server too busy to answer is no refusal: waited out, longer each time, and
# asked again where it was, not through Civitai.
busy = []


def too_busy(times, status, after=None):
    del busy[:]

    def script(url, start, end, nth):
        if start // 75 == 2:
            busy.append((time.time(), url))
            if len(busy) <= times:
                return http_error(status, url=url, headers={'Retry-After': after} if after else {})
        return None
    return script


def gaps():
    return [late[0] - early[0] for early, late in zip(busy, busy[1:])]


ds.TRY_AGAIN_IN = 0.05
for version_id, code in ((7501, 503), (7502, 429), (7503, 500)):
    storage_says(BIG, script=too_busy(4, code, 'Wed, 21 Oct 2026 07:28:00 GMT'))
    status, _, _, sha = in_a_thread(version_id)
    check('a %d four times: waited out, longer each time, the storage alone asked, and whole' % code,
          [status, sha, {u for _, u in busy}, [gap >= least for gap, least in zip(gaps(), (0.04, 0.09, 0.19, 0.39))]],
          ['complete', BIG_SHA, {STORAGE}, [True] * 4])
ds.TRY_AGAIN_IN = 0.01

storage_says(BIG, script=too_busy(1, 429, '1'))
status, _, _, sha = in_a_thread(7504)
check('a busy server that asks for a second: given it, and the file whole',
      [status, sha, [0.9 <= gap < 3 for gap in gaps()]], ['complete', BIG_SHA, [True]])

ds.LINE_DOWN_FOR = 0.3
for version_id, after in ((7505, None), (7506, '3600')):
    storage_says(BIG, script=too_busy(10 ** 9, 503, after))
    began = time.time()
    status, error, so_far, _ = in_a_thread(version_id)
    check('busy for good%s: given up on once the time is up, the long parts too, then paused, saying why, what came '
          'before kept'
          % (', asking for an hour' if after else ''),
          [status, error, so_far, 0.25 <= time.time() - began < 3, len(busy) > 1],
          ['paused', 'Download failed (HTTP 503): http 503. Resume to try again.', 150, True, True])
ds.LINE_DOWN_FOR = real_patience

# Cancelled while a connection keeps failing: it asks no more.
opts.model_manager_connections_per_file = 2


def failing(url, start, end, nth):
    if start >= 75:
        time.sleep(0.8)
        return real_requests.exceptions.ConnectionError('gone')
    return lambda: (time.sleep(0.1), service._cancel_flags.__setitem__(F(727), True))


storage_says(BIG, script=failing)
given_up = service.download_version(727, CHECKPOINT, in_parts(727, BIG))
asked_then = len(PartsSession.asked)
time.sleep(1.5)
check('cancelled while a connection keeps failing: nothing is asked after',
      [given_up.status, len(PartsSession.asked) - asked_then], ['cancelled', 0])
opts.model_manager_connections_per_file = 4

# Paused with four connections open.
open_then = []


def pause_with_four(url, start, end, nth):
    def between():
        open_then.append(1)
        until('four half way', lambda: len(open_then) >= 4)
        service._pause_flags[F(728)] = True
        time.sleep(0.3)
    return between


storage_says(BIG, script=pause_with_four)
let_off = service.download_version(728, CHECKPOINT, in_parts(728, BIG))
check('paused with four connections open: each is closed by the time it says paused',
      [let_off.status, len(open_then), PartsSession.open_now], ['paused', 4, 0])

# The API key is Civitai's alone: never sent to the storage it redirects to.
real_key, real_get, carried = ds.api_key_from_settings, PartsSession.get, set()
ds.api_key_from_settings = lambda: 'a-key'
PartsSession.get = lambda self, url, headers=None, stream=False, timeout=None: (
    carried.add((url, 'a-key' in str(headers))), real_get(self, url, headers, stream, timeout))[1]
storage_says(BIG)
try:
    service.download_version(736, CHECKPOINT, in_parts(736, BIG))
finally:
    PartsSession.get, ds.api_key_from_settings = real_get, real_key
check('the API key goes to Civitai\'s address, never to the storage', sorted(carried),
      [(PARTS_URL, True), (STORAGE, False)])

# The storage's link expires while it runs: a fresh one from Civitai, used by
# every connection from then on.
ds.STRETCH, NEW_LINK = 20, STORAGE + '-again'


def expires(url, start, end, nth):
    if start >= 100:
        PartsSession.storage = NEW_LINK
        if url == STORAGE:
            return http_error(403, url=STORAGE)
    return None


storage_says(BIG, script=expires)
_, _, _, sha = in_a_thread(737)
late = [u for u, r in PartsSession.asked if r and int(r[6:].split('-')[0]) >= 240]
check('the storage\'s link expires: Civitai gives a fresh one, and the stretches after use it',
      [sha, set(late)], [BIG_SHA, {NEW_LINK}])
ds.STRETCH = 75

# Refused through Civitai's address too: by the storage it redirects to, the
# download pauses and keeps what it has; by Civitai itself, it is an error.
for version_id, who, then in ((738, STORAGE, ['paused', 'Download failed (HTTP 403): http 403. Resume to try again.',
                                              [150, None, None, None]]),
                              (739, None, ['error', 'Civitai refused the download: Not for you', [None] * 4])):
    storage_says(BIG, script=lambda url, start, end, nth, who=who: http_error(
        403, '{"message": "Not for you"}', url=who if url == PARTS_URL else STORAGE) if start >= 150 else None)
    status, error, _, _ = in_a_thread(version_id)
    check('refused a stretch by %s, through Civitai\'s address: %s' % ('the storage' if who else 'Civitai', then[0]),
          [status, error, sizes(version_id)], then)

# A connection that fails in a way of its own - out of memory, say - and one
# that cannot even begin: paused, what is written kept, never waited on.
def out_of_memory(url, start, end, nth):
    def between():
        raise MemoryError()
    return between if start // 75 == 2 else None


storage_says(BIG, script=out_of_memory)
status, error, _, _ = in_a_thread(740)
check('a connection out of memory: paused, saying so, what is written kept',
      [status, error, sizes(740)[0]], ['paused', 'Download error: MemoryError(). Resume to try again.', 187])


class NoMoreSessions(PartsSession):
    """Only the first one asked for can be had: the other connections cannot begin."""
    made = 0

    def __init__(self):
        NoMoreSessions.made += 1
        if NoMoreSessions.made > 1:
            raise OSError('too many open files')


ds.requests = types.SimpleNamespace(Session=NoMoreSessions, exceptions=real_requests.exceptions)
storage_says(BIG, wait=0.005)
status, error, _, _ = in_a_thread(741)
ds.requests = types.SimpleNamespace(Session=PartsSession, exceptions=real_requests.exceptions)
check('a connection that cannot begin: paused, saying so, not waited for',
      [status, 'too many open files' in (error or '')], ['paused', True])

# A resume whose range is ignored: asked again, and once only where that is
# answered; ignored every time, the whole file over one connection.
for version_id, times, want in ((742, 1, ['complete', True, False, ['bytes=100-174'] * 2]),
                                (743, 99, ['complete', True, True, ['bytes=100-174'] * 3])):
    io.open(os.path.join(CKPT_DIR, 'parts_%d.safetensors.partial' % version_id), 'wb').write(BIG[:100])
    ignored_ = []
    storage_says(BIG, script=lambda url, start, end, nth, times=times, ignored_=ignored_: (
        ignored_.append(1), 'whole')[1] if start == 100 and len(ignored_) < times else None)
    sent_whole = service.download_version(version_id, CHECKPOINT, in_parts(version_id, BIG), resume=True)
    check('resumed, the range ignored %s: %s' % (('once', 'asked again, and carried on') if times == 1 else
                                                 ('every time', 'started over over one connection, and whole')),
          [sent_whole.status, sent_whole.sha256 == BIG_SHA, sent_whole.started_over,
           [r for _, r in PartsSession.asked][:len(want[3])]], want)

# More than was asked for: cut.
storage_says(BIG, script=lambda url, start, end, nth: 'longer' if end < 280 else None)
_, _, _, sha = in_a_thread(744)
check('answers longer than what was asked: cut, and the file right', sha, BIG_SHA)

# The storage cannot send the rest: started over, as over one connection (#291).
partial = os.path.join(CKPT_DIR, 'parts_729.safetensors.partial')
io.open(partial, 'wb').write(BIG[:290] + b'x' * 10)
storage_says(BIG, script=lambda url, start, end, nth: http_error(416) if start >= len(BIG) else None)
afresh = service.download_version(729, CHECKPOINT, in_parts(729, BIG), resume=True)
check('the rest cannot be sent (416): started over, saying so, and whole',
      [afresh.status, afresh.sha256, afresh.started_over, afresh.downloaded_bytes, afresh.total_bytes],
      ['complete', BIG_SHA, True, 300, 300])

# An answer that gives no size cannot be cut up: carried on over one connection.
io.open(os.path.join(CKPT_DIR, 'parts_730.safetensors.partial'), 'wb').write(BIG[:100])
storage_says(BIG, script=lambda url, start, end, nth: 'no size' if nth == 1 and end < 299 else None)
unsized = service.download_version(730, CHECKPOINT, in_parts(730, BIG), resume=True)
check('resumed, an answer that gives no size: carried on from there over one connection, and whole',
      [unsized.status, unsized.sha256, [r for _, r in PartsSession.asked]],
      ['complete', BIG_SHA, ['bytes=100-174', 'bytes=100-']])


class FullDisk:
    """The unfinished file on a disk that fills up after its first bytes."""
    def __init__(self, handle):
        self.handle, self.taken = handle, 0

    def __enter__(self):
        return self

    def __exit__(self, *how):
        self.close()

    def close(self):
        self.handle.close()

    def write(self, block):
        self.taken += len(block)
        if self.taken > 100:
            raise OSError(28, 'No space left on device')
        return self.handle.write(block)


real_open = open
ds.open = lambda path, mode='r', *more, **named: (FullDisk if mode in ('ab', 'wb') else (lambda handle: handle))(
    real_open(path, mode, *more, **named))
storage_says(BIG, wait=0.005)
try:
    filled = service.download_version(731, CHECKPOINT, in_parts(731, BIG))
finally:
    del ds.open
check('the disk fills up: paused saying so, what was written kept, no connection left open',
      [filled.status, 'What was downloaded is kept' in (filled.error or ''), part_files(731), PartsSession.open_now],
      ['paused', True, ['parts_731.safetensors.partial'], 0])

# Left in parts by a version before 0.105.1: only what no part holds is fetched.
lay_parts(732, 75, 75, 37, 37)
storage_says(BIG)
left_so = service.download_version(732, CHECKPOINT, in_parts(732, BIG), resume=True)
check('left in parts, resumed: only what no part holds is fetched, the file whole, no part left',
      [left_so.sha256, sorted(r for _, r in PartsSession.asked[1:]), part_files(732)],
      [BIG_SHA, ['bytes=187-224', 'bytes=262-299'], []])
lay_parts(733, 75, 75, 37, 37)
opts.model_manager_download_in_parts = False
storage_says(BIG, wait=0.005)
left_so = service.download_version(733, CHECKPOINT, in_parts(733, BIG), resume=True)
check('left in parts, the switch off since: one connection at a time, nothing fetched twice, the file whole',
      [left_so.sha256, PartsSession.most_open, sorted(r for _, r in PartsSession.asked[1:])],
      [BIG_SHA, 1, ['bytes=187-224', 'bytes=262-299']])
opts.model_manager_download_in_parts = True

ds.requests = types.SimpleNamespace(Session=FakeSession, exceptions=real_requests.exceptions)
if real_part_min is not None:
    ds.PART_MIN = real_part_min

# ------------------------------------------- a download is one file (#374)
# Found by its Civitai file id, never its version: two files of one version
# are two downloads, each acted on alone, kept apart across a restart; one
# file listed under two versions - a shared VAE - is one download.
def two_files(version_id, first, second):
    return version(id=version_id, files=[
        {'id': first, 'name': 'model_%d.safetensors' % first, 'primary': True, 'downloadUrl': 'https://example.invalid/a'},
        {'id': second, 'name': 'vae_%d.safetensors' % second, 'downloadUrl': 'https://example.invalid/b'}])


def by_file(q):
    return {p['file_id']: (p['version_id'], p['status']) for p in q.get_all_progress()}


queued.clear()
pair = Queueing(max_concurrent=2)
model_file = pair.queue_download(900, CHECKPOINT, two_files(900, 9001, 9002), file_id=9001)
vae_file = pair.queue_download(900, CHECKPOINT, two_files(900, 9001, 9002), file_id=9002)
settle()
check('two files of one version asked for: two downloads, both running',
      [model_file is vae_file, by_file(pair)], [False, {9001: (900, 'downloading'), 9002: (900, 'downloading')}])
check('each row says its file to the page', [model_file.to_dict()['file_id'], vae_file.to_dict()['file_id']], [9001, 9002])
check('one asked again while on its way is answered with the download it has',
      pair.queue_download(900, CHECKPOINT, two_files(900, 9001, 9002), file_id=9002) is vae_file, True)
release(900)
pair.wait()
check('both land, each with its own file', [sorted(q[2] for q in queued if q[0] == 900), by_file(pair)],
      [[9001, 9002], {9001: (900, 'complete'), 9002: (900, 'complete')}])
check('dismissing one leaves the other', [pair.dismiss(9001), by_file(pair)], [[9001], {9002: (900, 'complete')}])

shared = Queueing(max_concurrent=0)
first_asker = shared.queue_download(901, CHECKPOINT, two_files(901, 9011, 9050), file_id=9050)
second_asker = shared.queue_download(902, CHECKPOINT, two_files(902, 9021, 9050), file_id=9050)
check('one file listed under two versions, asked from both: one download, filed as the first asked',
      [second_asker is first_asker, by_file(shared)], [True, {9050: (901, 'pending')}])
shared.cancel(9050)

# Every action names a file, and leaves the version's other file as it was.
gates.pop(903, None)
steer = Queueing(max_concurrent=1)
steer.queue_download(903, CHECKPOINT, two_files(903, 9031, 9032), file_id=9031)
steer.queue_download(903, CHECKPOINT, two_files(903, 9031, 9032), file_id=9032)
steer.queue_download(904, CHECKPOINT, version(id=904))
settle()
check('one runs, the version\'s other file waits behind it',
      by_file(steer), {9031: (903, 'downloading'), 9032: (903, 'pending'), F(904): (904, 'pending')})
check('moved down, only that file moves', [steer.move(9032, 1), [p['file_id'] for p in steer.get_all_progress()]],
      [True, [9031, F(904), 9032]])
check('paused while waiting, only that file is paused',
      [steer.pause(9032), by_file(steer).get(9031), by_file(steer).get(9032)], [True, (903, 'downloading'), (903, 'paused')])
check('resumed, only that file waits again', [steer.resume(9032), by_file(steer).get(9032)], [True, (903, 'pending')])
check('started now, only that file starts', [steer.start_now(9032), settle(), by_file(steer).get(9032)],
      [True, None, (903, 'downloading')])
steer.cancel(F(904))
steer.pause(9031)
check('asked to pause, only that file is told to', [steer._is_paused(9031), steer._is_paused(9032)], [True, False])
release(903, 904)
steer.wait()
# Its turn asks Civitai afresh, as a retry does.
civitai_pkg.CivitaiClient = TurnClient
TurnClient.fails, TurnClient.model = None, dict(CHECKPOINT, modelVersions=[two_files(903, 9031, 9032)])
gates[903] = threading.Event()
refused_row = steer.get_progress(9032)
if refused_row is not None:          # a break that merged the two files: the checks say so
    refused_row.status, refused_row.error = 'error', 'Not bought'
check('retried, only that file is queued again, the other left paused',
      [steer.retry(9032), by_file(steer).get(9031), [p['file_id'] for p in steer.get_all_progress()][-1]],
      [True, (903, 'paused'), 9032])
gates[903] = threading.Event()
release(903)
steer.wait()
civitai_pkg.CivitaiClient = real_client
steer.cancel(9031)
check('cancelled, only that file is', [by_file(steer).get(9031), by_file(steer).get(9032)], [(903, 'cancelled'), (903, 'complete')])

# Kept across a restart one row per file, and brought back so.
kept['rows'] = []
gates.pop(905, None)
keeping = Queueing(max_concurrent=0)
keeping.queue_download(905, CHECKPOINT, two_files(905, 9051, 9052), file_id=9051)
keeping.queue_download(905, CHECKPOINT, two_files(905, 9051, 9052), file_id=9052)
check('kept one row per file', [(r['version_id'], r['file_id']) for r in kept['rows']], [(905, 9051), (905, 9052)])
back_again = DownloadService(max_concurrent=1)
back_again.restore()
check('after a restart both files of the version are back, paused, each by its file',
      by_file(back_again), {9051: (905, 'paused'), 9052: (905, 'paused')})
keeping.cancel(9051)
keeping.cancel(9052)

# A stand-in - a row kept with no file id - is named at its turn, and goes on
# under its file; one whose file is already in the list is not fetched twice.
civitai_pkg.CivitaiClient = TurnClient
TurnClient.fails, TurnClient.asked = None, []
TurnClient.model = dict(CHECKPOINT, modelVersions=[two_files(906, 9061, 9062), two_files(907, 9071, 9072)])
queued.clear()
gates.pop(906, None)
kept['rows'] = [{'version_id': 906, 'model_id': 42, 'file_id': None, 'file_index': None,
                 'file_name': 'unnamed.safetensors', 'partial_path': None, 'total_bytes': 0},
                {'version_id': 907, 'model_id': 42, 'file_id': -907, 'file_index': None,
                 'file_name': 'stand-in.safetensors', 'partial_path': None, 'total_bytes': 0},
                {'version_id': 907, 'model_id': 42, 'file_id': 9071, 'file_index': None,
                 'file_name': 'named.safetensors', 'partial_path': None, 'total_bytes': 0}]
named_later = Queueing(max_concurrent=1)
named_later.restore()
check('rows with no file id come back under stand-ins', [p['file_id'] for p in named_later.get_all_progress()],
      [-906, -907, 9071])
release(906)
named_later.resume(-906)
named_later.wait()
check('at its turn its file is named - the primary - and it goes on under it, in its place',
      [[p['file_id'] for p in named_later.get_all_progress()], [q[2] for q in queued if q[0] == 906],
       getattr(named_later.get_progress(9061), 'status', None), [r['file_id'] for r in kept['rows']]],
      [[9061, -907, 9071], [9061], 'complete', [-907, 9071]])
named_later.resume(-907)
named_later.wait()
check('one whose file is already in the list is not fetched: it says so, and ends',
      [getattr(named_later.get_progress(-907), 'status', None), getattr(named_later.get_progress(-907), 'error', None),
       [q[0] for q in queued].count(907)],
      ['error', 'This file is already in the list', 0])
named_later.cancel(9071)
civitai_pkg.CivitaiClient = real_client

# ------------------------------------------- a finished download kept (#390)
# Another program holding a finished download - an antivirus scan, the search
# indexer, a backup tool - makes Windows refuse its rename and its deletion
# (WinError 32). Held here for real: a file this process keeps open with
# open() is refused both, as for another program; one opened with
# _winapi.CreateFile sharing nothing cannot even be read. Every hold is let go
# in a `finally`, so a failure leaves no held file for the checks after.
import _winapi                                           # noqa: E402
held = []


def hold(path):
    held.append(io.open(path, 'rb'))


def hold_against_reading(path):
    held.append(_winapi.CreateFile(path, 0x80000000, 0, 0, 3, 0x80, 0))   # GENERIC_READ, no sharing


def let_go():
    while held:
        handle = held.pop()
        handle.close() if hasattr(handle, 'close') else _winapi.CloseHandle(handle)


waits = []
real_wait = getattr(ds, '_wait', None)
ds._wait = lambda seconds: waits.append(seconds)


def whole_version(version_id, sha=SHA, **extra):
    hashes = {'SHA256': sha} if sha else {}
    data = version(id=version_id, files=[{'id': F(version_id), 'name': 'whole_%d.safetensors' % version_id,
                                          'primary': True, 'downloadUrl': 'https://example.invalid/w',
                                          'hashes': hashes}])
    data.update(extra)
    return data


def whole_path(version_id):
    return os.path.join(CKPT_DIR, 'whole_%d.safetensors' % version_id)


def fresh():
    """A service as a restart leaves it, its sync stood in for."""
    restarted = DownloadService(max_concurrent=2)
    restarted._sync_downloaded_file = fake_sync
    return restarted


def kept_row(version_id, partial, total, file_id=None):
    return {'version_id': version_id, 'model_id': 42, 'file_id': F(version_id) if file_id is None else file_id,
            'file_index': None, 'file_name': os.path.basename(partial)[:-len('.partial')],
            'partial_path': partial, 'total_bytes': total}


def asked_ranges():
    return [(headers or {}).get('Range') for _, headers in FakeSession.asked]


def kept_for(file_id):
    return [r.get('partial_path') for r in kept['rows'] if r['file_id'] == file_id]


# 1. Held for every try: paused, the file kept; let go and resumed, it is put
# in place and nothing is asked of Civitai.
del synced[:]
waits.clear()
target = whole_path(1201)
civitai_says(FakeResponse([BODY[:5], lambda: hold(target + '.partial'), BODY[5:]]))
try:
    first = service.download_version(1201, CHECKPOINT, whole_version(1201))
    check('#390: a checked file Windows will not rename is paused, kept whole, and not under its name',
          [first.status, bytes_of(target + '.partial'), os.path.exists(target), waits],
          ['paused', BODY, False, [0.5, 1, 2, 4]])
    check('saying why, and that Resume puts it in place without downloading it again',
          ['WinError 32' in (first.error or ''), "matches Civitai's SHA-256" in (first.error or ''),
           'Resume puts it in place without downloading it again' in (first.error or '')], [True, True, True])
    check('kept across a restart, its size the file\'s', [kept_for(F(1201)), first.total_bytes],
          [[target + '.partial'], len(BODY)])
finally:
    let_go()
civitai_says()
again = service.download_version(1201, CHECKPOINT, whole_version(1201), resume=True)
check('let go and resumed: in place, complete, added to the library, and Civitai asked nothing',
      [again.status, bytes_of(target), os.path.exists(target + '.partial'), synced[-1:], FakeSession.asked],
      ['complete', BODY, False, [target], []])

# 2. Held for the first try only: the second try puts it in place.
waits.clear()
ds._wait = lambda seconds: (waits.append(seconds), let_go())
target = whole_path(1202)
civitai_says(FakeResponse([BODY[:5], lambda: hold(target + '.partial'), BODY[5:]]))
try:
    second = service.download_version(1202, CHECKPOINT, whole_version(1202))
finally:
    let_go()
ds._wait = lambda seconds: waits.append(seconds)
check('held for a moment only: tried again, and complete, never paused',
      [second.status, bytes_of(target), waits], ['complete', BODY, [0.5]])

# 7. Pause pressed during the tries pauses at once; Cancel removes the file.
waits.clear()
ds._wait = lambda seconds: (waits.append(seconds), service._pause_flags.__setitem__(F(1207), True))
target = whole_path(1207)
civitai_says(FakeResponse([BODY[:5], lambda: hold(target + '.partial'), BODY[5:]]))
try:
    paused_in_tries = service.download_version(1207, CHECKPOINT, whole_version(1207))
finally:
    let_go()
check('Pause pressed between tries: paused at once, the file kept',
      [paused_in_tries.status, bytes_of(target + '.partial'), waits], ['paused', BODY, [0.5]])
waits.clear()
ds._wait = lambda seconds: (waits.append(seconds), service._cancel_flags.__setitem__(F(1207), True), let_go())
target = whole_path(1207)
os.remove(target + '.partial')
civitai_says(FakeResponse([BODY[:5], lambda: hold(target + '.partial'), BODY[5:]]))
try:
    cancelled_in_tries = service.download_version(1207, CHECKPOINT, whole_version(1207))
finally:
    let_go()
ds._wait = lambda seconds: waits.append(seconds)
check('Cancel pressed between tries: cancelled, the file removed once let go',
      [cancelled_in_tries.status, os.path.exists(target + '.partial'), os.path.exists(target)],
      ['cancelled', False, False])

# 8. A stray part file beside a fresh one-connection download is cleared at
# its start: paused and resumed, it carries on from where it stopped.
target = whole_path(1208)
io.open(target + '.partial.3', 'wb').write(b'a stray part a join left')
civitai_says(FakeResponse([BODY[:5], lambda: service._pause_flags.__setitem__(F(1208), True), BODY[5:]]))
stray = service.download_version(1208, CHECKPOINT, whole_version(1208))
civitai_says(FakeResponse([BODY[5:]], status_code=206))
stray = service.download_version(1208, CHECKPOINT, whole_version(1208), resume=True)
check('a stray part beside a fresh download is cleared; Resume carries on from where it stopped',
      [os.path.exists(target + '.partial.3'), asked_ranges(), stray.status, bytes_of(target)],
      [False, ['bytes=5-'], 'complete', BODY])

# 9. No SHA-256 from Civitai: a transfer that came to its full length is kept
# and paused the same way, and Resume puts it in place.
waits.clear()
target = whole_path(1209)
civitai_says(FakeResponse([BODY[:5], lambda: hold(target + '.partial'), BODY[5:]]))
try:
    unlisted = service.download_version(1209, CHECKPOINT, whole_version(1209, sha=None))
finally:
    let_go()
check('with no SHA-256 listed, a whole file is kept and paused too, saying it came to its full length',
      [unlisted.status, bytes_of(target + '.partial'), 'came to its full length' in (unlisted.error or '')],
      ['paused', BODY, True])
civitai_says()
unlisted = service.download_version(1209, CHECKPOINT, whole_version(1209, sha=None), resume=True)
check('and Resume puts it in place, asking nothing', [unlisted.status, bytes_of(target), FakeSession.asked],
      ['complete', BODY, []])

# 3 and 4. After a restart: a whole .partial is read again - Civitai's, it is
# put in place with nothing fetched; not Civitai's, it starts over.
target = whole_path(1203)
io.open(target + '.partial', 'wb').write(BODY)
kept['rows'] = [kept_row(1203, target + '.partial', len(BODY))]
restarted = fresh()
restarted.restore()
civitai_says(FakeResponse(error=http_error(416)), FakeResponse([BODY]))
back = restarted.download_version(1203, CHECKPOINT, whole_version(1203), resume=True)
check('after a restart, a whole checked .partial resumed: read again, put in place, no download request',
      [back.status, bytes_of(target), len(FakeSession.asked)], ['complete', BODY, 0])

target = whole_path(1204)
io.open(target + '.partial', 'wb').write(b'X' * len(BODY))
kept['rows'] = [kept_row(1204, target + '.partial', len(BODY))]
restarted = fresh()
restarted.restore()
civitai_says(FakeResponse([BODY]), FakeResponse([BODY]), FakeResponse([BODY]))
wrong = restarted.download_version(1204, CHECKPOINT, whole_version(1204), resume=True)
check('a whole-length .partial that is not Civitai\'s file is never put in place: downloaded again, right',
      [wrong.status, bytes_of(target)], ['complete', BODY])
check('started over at once: the first request asks for the whole file, no Range', asked_ranges()[:1], [None])

# 4b. A whole .partial that cannot be read to check it - another program
# holds it against reading - is kept and paused, never taken for wrong bytes.
target = whole_path(1210)
io.open(target + '.partial', 'wb').write(BODY)
kept['rows'] = [kept_row(1210, target + '.partial', len(BODY))]
restarted = fresh()
restarted.restore()
civitai_says()
hold_against_reading(target + '.partial')
try:
    unread = restarted.download_version(1210, CHECKPOINT, whole_version(1210), resume=True)
    check('a whole .partial that cannot be read to check it: paused, kept, nothing asked',
          [unread.status, 'could not be read' in (unread.error or ''), FakeSession.asked], ['paused', True, []])
finally:
    let_go()
check('its bytes untouched', bytes_of(target + '.partial'), BODY)
unread = restarted.download_version(1210, CHECKPOINT, whole_version(1210), resume=True)
check('let go: Resume reads it, and puts it in place', [unread.status, bytes_of(target), FakeSession.asked],
      ['complete', BODY, []])

# 1b. A server that gave no size: the paused file's size is recorded as its own,
# so Resume can tell it whole.
target = whole_path(1211)
civitai_says(FakeResponse([BODY[:5], lambda: hold(target + '.partial'), BODY[5:]], total=0))
try:
    unsized = service.download_version(1211, CHECKPOINT, whole_version(1211))
    check('no size from the server: paused, its size recorded as the file\'s',
          [unsized.status, unsized.total_bytes, kept_for(F(1211))], ['paused', len(BODY), [target + '.partial']])
finally:
    let_go()
civitai_says()
unsized = service.download_version(1211, CHECKPOINT, whole_version(1211), resume=True)
check('and Resume puts it in place, asking nothing', [unsized.status, bytes_of(target), FakeSession.asked],
      ['complete', BODY, []])

# 17, 18, 19, 25, 31. After a restart a resumed download first asks Civitai
# about its version, at its turn.
civitai_pkg.CivitaiClient = TurnClient


class CancellingClient(TurnClient):
    """Civitai as asked while the page's Cancel is pressed: then it answers, or fails."""
    cancel = None

    def get_model(self, model_id):
        CancellingClient.cancel()
        return super().get_model(model_id)


TurnClient.fails, TurnClient.asked = Exception('Civitai is down'), []
target = whole_path(1217)
io.open(target + '.partial', 'wb').write(BODY[:5])
kept['rows'] = [kept_row(1217, target + '.partial', len(BODY))]
turns = fresh()
turns.restore()
turns.resume(F(1217))
turns.wait()
half = turns.get_progress(F(1217))
check('Civitai not answering a resumed download\'s turn: paused, saying so, its bytes kept and still kept',
      [getattr(half, 'status', None), 'Could not ask Civitai' in (getattr(half, 'error', '') or ''),
       bytes_of(target + '.partial'), kept_for(F(1217))],
      ['paused', True, BODY[:5], [target + '.partial']])
TurnClient.fails, TurnClient.model = None, dict(CHECKPOINT, modelVersions=[whole_version(1217)])
civitai_says(FakeResponse([BODY[5:]], status_code=206))
turns.resume(F(1217))
turns.wait()
check('once Civitai answers, Resume asks for the rest from where it stopped',
      [getattr(turns.get_progress(F(1217)), 'status', None), asked_ranges(), bytes_of(target)],
      ['complete', ['bytes=5-'], BODY])

TurnClient.fails, TurnClient.asked = Exception('Civitai is down'), []
target = whole_path(1218)
io.open(target + '.partial', 'wb').write(BODY)
kept['rows'] = [kept_row(1218, target + '.partial', len(BODY))]
turns = fresh()
turns.restore()
turns.resume(F(1218))
turns.wait()
check('a whole one, Civitai not answering: paused, kept',
      [getattr(turns.get_progress(F(1218)), 'status', None), bytes_of(target + '.partial')], ['paused', BODY])
TurnClient.fails, TurnClient.model = None, dict(CHECKPOINT, modelVersions=[whole_version(1218)])
civitai_says()
turns.resume(F(1218))
turns.wait()
check('once Civitai answers, it is put in place, no download request',
      [getattr(turns.get_progress(F(1218)), 'status', None), bytes_of(target), FakeSession.asked, len(TurnClient.asked)],
      ['complete', BODY, [], 2])

TurnClient.fails = Exception('Civitai is down')
target = whole_path(1219)
io.open(target + '.partial', 'wb').write(BODY[:5])
kept['rows'] = [kept_row(1219, target + '.partial', len(BODY))]
turns = fresh()
turns.restore()
os.remove(target + '.partial')
turns.resume(F(1219))
turns.wait()
check('one whose .partial was deleted while it sat paused: an error, as before',
      getattr(turns.get_progress(F(1219)), 'status', None), 'error')

target = whole_path(1225)
io.open(target + '.partial', 'wb').write(BODY[:5])
kept['rows'] = [kept_row(1225, target + '.partial', len(BODY))]
turns = fresh()
turns.restore()
civitai_pkg.CivitaiClient = CancellingClient
CancellingClient.cancel = lambda: turns.cancel(F(1225))
turns.resume(F(1225))
turns.wait()
check('Cancel pressed while Civitai is asked, and Civitai failing: cancelled, the .partial removed',
      [getattr(turns.get_progress(F(1225)), 'status', None), os.path.exists(target + '.partial')],
      ['cancelled', False])

TurnClient.fails, TurnClient.model = None, dict(CHECKPOINT, modelVersions=[whole_version(1231)])
target = whole_path(1231)
io.open(target + '.partial', 'wb').write(BODY[:5])
kept['rows'] = [kept_row(1231, target + '.partial', len(BODY))]
turns = fresh()
turns.restore()
CancellingClient.cancel = lambda: turns.cancel(F(1231))
civitai_says(FakeResponse([BODY[5:]], status_code=206))
turns.resume(F(1231))
turns.wait()
check('Cancel pressed while Civitai is asked, and Civitai answering: cancelled, the .partial removed, '
      'nothing downloaded',
      [getattr(turns.get_progress(F(1231)), 'status', None), os.path.exists(target + '.partial'), FakeSession.asked],
      ['cancelled', False, []])
civitai_pkg.CivitaiClient = TurnClient

# 26, 27. A download kept from before 0.73.0 under a stand-in, whose file is
# already in another row: kept only where that row has begun at another place.
TurnClient.fails, TurnClient.model = None, dict(CHECKPOINT, modelVersions=[whole_version(1226)])
mine = whole_path(1226) + '.partial'
theirs = os.path.join(ELSEWHERE, 'whole_1226.safetensors.partial')
for path in (mine, theirs):
    io.open(path, 'wb').write(BODY[:5])
kept['rows'] = [kept_row(1226, mine, 0, file_id=-1226), kept_row(1226, theirs, len(BODY))]
stand = fresh()
stand.restore()
stand.resume(-1226)
stand.wait()
standing = stand.get_progress(-1226)
check('a stand-in whose file is already in a row begun elsewhere: paused, saying so, its .partial kept',
      [getattr(standing, 'status', None), 'already in the list' in (getattr(standing, 'error', '') or ''),
       os.path.exists(mine), kept_for(-1226)], ['paused', True, True, [mine]])
stand.cancel(-1226)
check('and its Cancel removes only its own .partial', [os.path.exists(mine), os.path.exists(theirs)], [False, True])

for others in ([kept_row(1226, mine, 0, file_id=-1226), dict(kept_row(1226, theirs, 0), partial_path=None)],
               [kept_row(1226, mine, 0, file_id=-1226), kept_row(1226, mine, len(BODY))]):
    io.open(mine, 'wb').write(BODY[:5])
    kept['rows'] = others
    stand = fresh()
    stand.restore()
    stand.resume(-1226)
    stand.wait()
    check('the other row not begun, or writing the very same .partial: an error, nothing removed',
          [getattr(stand.get_progress(-1226), 'status', None), os.path.exists(mine)], ['error', True])
    if others[1]['partial_path'] == mine:
        civitai_says(FakeResponse([BODY[5:]], status_code=206))
        stand.resume(F(1226))
        stand.wait()
        check('and the other download, writing that .partial, completes with its own bytes',
              [getattr(stand.get_progress(F(1226)), 'status', None), bytes_of(whole_path(1226))],
              ['complete', BODY])
        if os.path.exists(whole_path(1226)):
            os.remove(whole_path(1226))

# The other row over - finished, failed or cancelled, not yet dismissed: no
# download's file is at stake, so the stand-in keeps its own and pauses.
io.open(mine, 'wb').write(BODY[:5])
kept['rows'] = [kept_row(1226, mine, 0, file_id=-1226), dict(kept_row(1226, theirs, 0), partial_path=None)]
stand = fresh()
stand.restore()
stand.get_progress(F(1226)).status = 'complete'
stand.resume(-1226)
stand.wait()
check('the other row over, not yet dismissed: the stand-in pauses, its .partial kept',
      [getattr(stand.get_progress(-1226), 'status', None), os.path.exists(mine)], ['paused', True])
stand.cancel(-1226)
io.open(mine, 'wb').write(BODY[:5])
kept['rows'] = [kept_row(1226, mine, 0, file_id=-1226), dict(kept_row(1226, theirs, 0), partial_path=None)]
stand = fresh()
stand.restore()
civitai_pkg.CivitaiClient = CancellingClient
CancellingClient.cancel = lambda: stand.cancel(-1226)
stand.resume(-1226)
stand.wait()
civitai_pkg.CivitaiClient = TurnClient
check('and with Cancel pressed meanwhile, still nothing removed', os.path.exists(mine), True)
os.remove(theirs)

# 28, 30. A resumed paid download Civitai refuses with a 401 or 403 starts
# over, as before #474: the refusal removes its .partial and ends it in
# Civitai's words. One cut short any other way keeps it (the checks above).
opts.model_manager_civitai_api_key = 'test-key'
owned_says(None)
TurnClient.fails, TurnClient.asked = None, []
TurnClient.model = dict(CHECKPOINT, modelVersions=[whole_version(1228, paidAccess={'permanent': True})])
target = whole_path(1228)
io.open(target + '.partial', 'wb').write(BODY[:5])
kept['rows'] = [kept_row(1228, target + '.partial', len(BODY))]
turns = fresh()
turns.restore()
real_template = opts.model_manager_civitai_folder_template
opts.model_manager_civitai_folder_template = 'moved_{modelId}'
civitai_says(FakeResponse(error=http_error(403, '{"error":"Early Access","message":"This asset is in Early Access."}')))
turns.resume(F(1228))
turns.wait()
refused_row = turns.get_progress(F(1228))
check('a resumed paid download Civitai refuses with a 403: an error in its words, its .partial removed',
      [getattr(refused_row, 'status', None), getattr(refused_row, 'error', None), os.path.exists(target + '.partial')],
      ['error', 'Civitai refused the download: This asset is in Early Access.', False])
opts.model_manager_civitai_folder_template = real_template
if real_owned:
    ds.owned_versions = real_owned
opts.model_manager_civitai_api_key = ''

for version_id, refusal, said in ((1229, {'files': []}, 'No files available for download'),
                                  (1232, {'files': [{'id': F(1232), 'name': 'whole_1232.safetensors'}]},
                                   'No download URL available')):
    TurnClient.asked = []
    TurnClient.model = dict(CHECKPOINT, modelVersions=[dict(whole_version(version_id), **refusal)])
    target = whole_path(version_id)
    io.open(target + '.partial', 'wb').write(BODY[:5])
    kept['rows'] = [kept_row(version_id, target + '.partial', len(BODY))]
    turns = fresh()
    turns.restore()
    turns.resume(F(version_id))
    turns.wait()
    turns.resume(F(version_id))
    turns.wait()
    refused_row = turns.get_progress(F(version_id))
    check('refused as "%s": paused, its .partial kept, and a second Resume asks Civitai again' % said,
          [getattr(refused_row, 'status', None), said in (getattr(refused_row, 'error', '') or ''),
           os.path.exists(target + '.partial'), len(TurnClient.asked)], ['paused', True, True, 2])
    turns.cancel(F(version_id))

# Try download (#436): a paid version not bought is asked of Civitai's
# download anyway; Civitai's word is the row's, and Retry tries again so.
EARLY = '{"error":"Early Access","message":"This asset is in Early Access."}'
SAID = 'Civitai refused the download: This asset is in Early Access.'
# What Civitai answers a paid version's download without a key (4 of 4, 2026-11-24).
LOGIN = '{"error":"Unauthorized","message":"The creator of this asset requires you to be logged in to download it"}'
SAID_LOGIN = ('Civitai refused the download: The creator of this asset requires you to be logged in to download it. '
              'An API key logs you in. ' + ds._ADD_A_KEY)


def tried(q, version_id, **extra):
    try:
        q.queue_download(version_id, None, None, file_id=F(version_id), model_id=42, **extra)
    except TypeError:               # a queue that cannot be told: the checks below say so
        q.queue_download(version_id, None, None, file_id=F(version_id), model_id=42)
    q.wait()
    found = q.get_progress(F(version_id))
    return [getattr(found, 'status', None), getattr(found, 'error', None)]


TurnClient.fails, TurnClient.asked = None, []
for version_id, key, label, refusal, said in (
        (1233, 'test-key', 'not bought, with a key', (403, EARLY), SAID),
        (1234, '', 'with no API key', (401, LOGIN), SAID_LOGIN)):
    opts.model_manager_civitai_api_key = key
    owned_says({version_id: False})
    asked_owned.clear()
    TurnClient.model = dict(CHECKPOINT, modelVersions=[whole_version(version_id, paidAccess={'permanent': True})])
    turns = fresh()
    civitai_says(FakeResponse(error=http_error(*refusal)))
    plain = tried(turns, version_id)
    if key:
        check('474. a paid version, %s: tried where Try download was not pressed too, Civitai\'s words the error'
              % label, [plain, len(FakeSession.asked)], [['error', said], 1])
    else:
        check('a paid version, %s: refused as ever where Try download was not pressed, the file not asked for'
              % label, [plain[0], plain[1] != said, len(FakeSession.asked)], ['error', True, 0])
    asked_owned.clear()
    civitai_says(FakeResponse(error=http_error(*refusal)))
    check('Try download, %s: Civitai is asked for the file once, and its own words are the error' % label,
          [tried(turns, version_id, try_paid=True), len(FakeSession.asked), asked_owned],
          [['error', said], 1, []])
    civitai_says(FakeResponse([BODY]))
    turns.retry(F(version_id))
    turns.wait()
    check('its Retry asks Civitai for the file again, and what Civitai sends is downloaded, %s' % label,
          [getattr(turns.get_progress(F(version_id)), 'status', None), len(FakeSession.asked),
           bytes_of(whole_path(version_id)), asked_owned], ['complete', 1, BODY, []])

# Not kept across a restart: one still waiting comes back unmarked, and is
# tried as any paid version with a key (#474).
opts.model_manager_civitai_api_key = 'test-key'
owned_says({1235: False})
TurnClient.model = dict(CHECKPOINT, modelVersions=[whole_version(1235, paidAccess={'permanent': True})])
waiting = DownloadService(max_concurrent=0)
try:
    waiting.queue_download(1235, None, None, file_id=F(1235), model_id=42, try_paid=True)
except TypeError:
    waiting.queue_download(1235, None, None, file_id=F(1235), model_id=42)
waits = [row['file_id'] for row in kept['rows']]
turns = fresh()
turns.restore()
civitai_says(FakeResponse(error=http_error(403, EARLY)))
turns.resume(F(1235))
turns.wait()
back = turns.get_progress(F(1235))
check('474. a Try download still waiting at a restart: kept, then tried as any paid version with a key',
      [waits, getattr(back, 'status', None), getattr(back, 'error', None), len(FakeSession.asked)],
      [[F(1235)], 'error', SAID, 1])

# The folder is made once Civitai sends the file: a refusal leaves none. The
# one on the way to it, made of a plain file here, is no folder to make it in.
MADE_ABOVE = os.path.join(CKPT_DIR, 'made_42')
MADE_IN = os.path.join(MADE_ABOVE, 'inner')
real_template, opts.model_manager_civitai_folder_template = opts.model_manager_civitai_folder_template, 'made_{modelId}/inner'
for code, body in ((403, EARLY), (401, LOGIN), (404, '')):
    civitai_says(FakeResponse(error=http_error(code, body)), FakeResponse(error=http_error(code, body)),
                 FakeResponse(error=http_error(code, body)))
    refused = service.download_version(1236, CHECKPOINT, whole_version(1236))
    check('refused with a %d: no folder is left' % code, [refused.status, os.path.isdir(MADE_ABOVE)], ['error', False])
civitai_says(FakeResponse([BODY]))
sent = service.download_version(1237, CHECKPOINT, whole_version(1237))
check('sent: its folder is made, and the file is in it',
      [sent.status, bytes_of(os.path.join(MADE_IN, 'whole_1237.safetensors'))], ['complete', BODY])
shutil.rmtree(MADE_ABOVE, ignore_errors=True)
io.open(MADE_ABOVE, 'wb').write(b'not a folder')
civitai_says(FakeResponse([BODY]), FakeResponse([BODY]), FakeResponse([BODY]))
barred = service.download_version(1238, CHECKPOINT, whole_version(1238))
check('a folder that cannot be made: an error row saying so, nothing written',
      [barred.status, bool(barred.error), bytes_of(MADE_ABOVE)], ['error', True, b'not a folder'])
os.remove(MADE_ABOVE)
opts.model_manager_civitai_folder_template = real_template
if real_owned:
    ds.owned_versions = real_owned
opts.model_manager_civitai_api_key = ''

TurnClient.model = dict(CHECKPOINT, modelVersions=[whole_version(1230, files=[])])
target = whole_path(1230)
io.open(target + '.partial', 'wb').write(BODY[:5])
kept['rows'] = [kept_row(1230, target + '.partial', len(BODY))]
turns = fresh()
turns.restore()
os.remove(target + '.partial')
turns.resume(F(1230))
turns.wait()
check('one whose .partial is gone from disk, refused: an error, as before, and kept no longer',
      [getattr(turns.get_progress(F(1230)), 'status', None), kept_for(F(1230))], ['error', []])
civitai_pkg.CivitaiClient = real_client

# 5, 6, 20, 23, 24. Left in parts, all four whole: a part held at the join.
ds.PART_MIN = 10
ds.requests = types.SimpleNamespace(Session=PartsSession, exceptions=real_requests.exceptions)
real_join = service._join_parts


def join_holding(*which, reading=False, keep=False):
    """The join, with the parts `which` (0 for the .partial) held from its start - let go after it, unless kept."""
    def join(paths, hasher):
        for index in which:
            (hold_against_reading if reading else hold)(paths[index])
        try:
            return real_join(paths, hasher)
        finally:
            if not keep:
                let_go()
    return join


# A .partial left behind that Windows would not remove as the download began:
# written over, not added to - its SHA-256, of what came, said the file was right.
hold(lay_parts(7560, 40))
storage_says(BIG, script=lambda url, start, end, nth: let_go() if start >= 225 else None)
over_old = service.download_version(7560, CHECKPOINT, in_parts(7560, BIG))
let_go()
check('begun over a leftover Windows would not remove: complete, and the file itself is right',
      [over_old.status, bytes_of(over_old.file_path) == BIG if over_old.file_path else None], ['complete', True])

# A part left behind the same way, the stretches failing: the rest over one
# connection, the stray never read as a part.
lay_parts(7561, None, 33)
hold(os.path.join(CKPT_DIR, 'parts_7561.safetensors.partial.2'))
storage_says(BIG, script=short_refused(150, lambda url, start, end, nth: let_go() if start == 150 else None))
past_stray = service.download_version(7561, CHECKPOINT, in_parts(7561, BIG))
let_go()
check('a stray part Windows will not remove, the stretches failing: one long request, and the file right',
      [past_stray.status, past_stray.sha256, PartsSession.asked[-1][1], part_files(7561)],
      ['complete', BIG_SHA, 'bytes=150-', []])

lay_parts(1205, 75, 75, 75, 75)
storage_says(BIG)
service._join_parts = join_holding(1)
try:
    joined = service.download_version(1205, CHECKPOINT, in_parts(1205, BIG), resume=True)
finally:
    service._join_parts = real_join
    let_go()
check('a part Windows will not remove once joined is left, and the download completes, the part removed after',
      [joined.status, bytes_of(joined.file_path) == BIG if joined.file_path else None, part_files(1205)],
      ['complete', True, []])

lay_parts(1206, 75, 75, 75, 75)
storage_says(BIG)
service._join_parts = join_holding(1, 0, keep=True)
try:
    joined = service.download_version(1206, CHECKPOINT, in_parts(1206, BIG), resume=True)
    check('a part held through the join and the rename refused: paused, the joined file kept whole',
          [joined.status, sizes(1206)[0]], ['paused', 300])
finally:
    service._join_parts = real_join
    let_go()
storage_says(BIG)
joined = service.download_version(1206, CHECKPOINT, in_parts(1206, BIG), resume=True)
check('let go and resumed: in place, the part removed, no download request',
      [joined.status, part_files(1206), PartsSession.asked], ['complete', [], []])

lay_parts(1220, 75, 75, 75, 75)
storage_says(BIG)
service._join_parts = join_holding(2, reading=True)
try:
    joining = service.download_version(1220, CHECKPOINT, in_parts(1220, BIG), resume=True)
    check('part 3 of 4 held against reading when the join starts: paused, every part kept, nothing joined',
          [joining.status, sizes(1220), 'part 3' in (joining.error or '')], ['paused', [75, 75, 75, 75], True])
finally:
    service._join_parts = real_join
    let_go()
storage_says(BIG)
joining = service.download_version(1220, CHECKPOINT, in_parts(1220, BIG), resume=True)
check('let go: Resume joins them - one request for the size, no part downloaded again - and puts it in place',
      [joining.status, PartsSession.asked, joining.sha256, part_files(1220)],
      ['complete', [(PARTS_URL, 'bytes=75-')], BIG_SHA, []])

lay_parts(1223, 75, 75, 75, 75)
storage_says(BIG)
service._join_parts = join_holding(0, reading=True, keep=True)
try:
    joining = service.download_version(1223, CHECKPOINT, in_parts(1223, BIG), resume=True)
    check('part 1 held when the join starts: paused, every part kept',
          [joining.status, sizes(1223)], ['paused', [75, 75, 75, 75]])
    service._join_parts = real_join
    storage_says(BIG)
    joining = service.download_version(1223, CHECKPOINT, in_parts(1223, BIG), resume=True)
    check('still held at the first Resume: paused again, nothing deleted',
          [joining.status, sizes(1223)], ['paused', [75, 75, 75, 75]])
finally:
    service._join_parts = real_join
    let_go()
storage_says(BIG)
joining = service.download_version(1223, CHECKPOINT, in_parts(1223, BIG), resume=True)
check('let go: the next Resume joins them and puts the file in place',
      [joining.status, joining.sha256, part_files(1223)], ['complete', BIG_SHA, []])

lay_parts(1224, 75, 75, 75, 75)
said_from = console.said()
storage_says(BIG)
plain = service.download_version(1224, CHECKPOINT, in_parts(1224, BIG), resume=True)
check('a plain parts download leaves no part, and no part was refused its removal',
      [plain.status, part_files(1224),
       any('Could not remove' in line['text'] for line in console.since(said_from)[0])],
      ['complete', [], False])

ds.requests = types.SimpleNamespace(Session=FakeSession, exceptions=real_requests.exceptions)
if real_part_min is not None:
    ds.PART_MIN = real_part_min
if real_wait is not None:
    ds._wait = real_wait
let_go()

# ----------------------------------- what a resume kept, read first (#492)
# A resumed download reads what it has, for its SHA-256. It asked Civitai
# first, so the connection waited, and the row said "stalled" while a hard
# disk read for minutes. Read before anything is asked now, the row says so,
# and Pause, Cancel and a file another program holds are met there.
p = DownloadProgress(version_id=1, total_bytes=100, status='downloading')
p.record(now=0.0)
p.checking = True
check('#492: reading what is kept, with a speed left from before the pause: no speed, and not stalled',
      p.rate(now=100.0), (None, None, False))

ds.PART_MIN = 10


def kept_one(version_id):
    """A download over one connection, paused five bytes in."""
    partial = whole_path(version_id) + '.partial'
    io.open(partial, 'wb').write(BODY[:5])
    ds.requests = types.SimpleNamespace(Session=FakeSession, exceptions=real_requests.exceptions)
    civitai_says(FakeResponse([BODY[5:]], status_code=206))
    return partial, whole_version(version_id), FakeSession


def kept_several(version_id):
    """One over several connections, paused 100 bytes in."""
    partial = os.path.join(CKPT_DIR, 'parts_%d.safetensors.partial' % version_id)
    io.open(partial, 'wb').write(BIG[:100])
    ds.requests = types.SimpleNamespace(Session=PartsSession, exceptions=real_requests.exceptions)
    storage_says(BIG)
    return partial, in_parts(version_id, BIG), PartsSession


def kept_parts(version_id, lengths=(75, 75, 37, 37)):
    """One left in four parts, each as far as `lengths` says."""
    partial = lay_parts(version_id, *lengths)
    ds.requests = types.SimpleNamespace(Session=PartsSession, exceptions=real_requests.exceptions)
    storage_says(BIG)
    return partial, in_parts(version_id, BIG), PartsSession


for lay, version_id, how, so_far in ((kept_one, 1401, 'over one connection', 5),
                                     (kept_several, 1414, 'over several connections', 100),
                                     (kept_parts, 1402, 'in parts', 75 + 75 + 37 + 37)):
    partial, wanted, session = lay(version_id)
    reading = {}
    real_paused = service._is_paused

    def look(key):
        row = service.get_progress(F(version_id))
        if row is not None and getattr(row, 'checking', False):
            reading.setdefault('row', [row.to_dict()['checking'], row.rate(now=1e12)[2], row.downloaded_bytes])
            reading.setdefault('asked', len(session.asked))
        return real_paused(key)

    service._is_paused = look
    try:
        read_first = service.download_version(version_id, CHECKPOINT, wanted, resume=True)
    finally:
        service._is_paused = real_paused
    check('#492: resumed %s: what is kept is read before anything is asked, the row saying so, with all '
          'it has; then it is whole' % how,
          [read_first.status, reading.get('row'), reading.get('asked'),
           getattr(read_first, 'checking', None)],
          ['complete', [True, False, so_far], 0, False])

# Read once, however many tries follow: not again after a drop, nor before
# each try while Civitai cannot be reached.
real_open = open


def reads_of(version_id, *replies):
    """One resumed over one connection, answered so: how it ended, and how often what it kept was read."""
    partial, wanted, _ = kept_one(version_id)
    civitai_says(*replies)
    reads = []

    def counting(path, mode='r', *args, **kwargs):
        if path == partial and mode.startswith('r'):
            reads.append(mode)
        return real_open(path, mode, *args, **kwargs)

    ds.open = counting
    try:
        ended = service.download_version(version_id, CHECKPOINT, wanted, resume=True)
    finally:
        del ds.open
    return ended, len(reads)


def drop():
    raise real_requests.exceptions.ConnectionError('dropped')


ended, reads = reads_of(1410, FakeResponse([BODY[5:7], drop], total=len(BODY) - 5, status_code=206),
                        FakeResponse([BODY[7:9], drop], total=len(BODY) - 7, status_code=206),
                        FakeResponse([BODY[9:]], status_code=206))
check('#492: resumed, then dropped twice: what it kept is read once, and the file is whole',
      [ended.status, bytes_of(whole_path(1410)), asked_ranges(), reads],
      ['complete', BODY, ['bytes=5-', 'bytes=7-', 'bytes=9-'], 1])
ended, reads = reads_of(1411, *[FakeResponse(error=real_requests.exceptions.ConnectionError('down')) for _ in range(3)])
check('#492: resumed while Civitai cannot be reached: three tries, what it kept read once at most, paused and kept',
      [ended.status, len(FakeSession.asked), reads <= 1, bytes_of(whole_path(1411) + '.partial')],
      ['paused', 3, True, BODY[:5]])
service.cancel(F(1411))

# The speed from before the pause says nothing while Civitai is asked either -
# nor with nothing kept yet, so nothing to read.
for version_id, so_far in ((1403, 5), (1412, 0)):
    partial, wanted, session = kept_one(version_id)
    if not so_far:
        io.open(partial, 'wb').close()
        civitai_says(FakeResponse([BODY]))
    row = DownloadProgress(version_id=version_id, file_id=F(version_id), file_name='x', status='paused')
    row.record(now=0.0)
    service._active_downloads[F(version_id)] = row
    said = []
    real_get = FakeSession.get
    FakeSession.get = lambda self, *args, **kwargs: (said.append(row.rate(now=1e12)[2]),
                                                     real_get(self, *args, **kwargs))[1]
    try:
        service.download_version(version_id, CHECKPOINT, wanted, resume=True)
    finally:
        FakeSession.get = real_get
    check('#492: the first request of a resume with %d bytes kept: not stalled by the speed from before the pause'
          % so_far, said, [False])

# Pause and Cancel pressed as the reading begins.
for version_id, flags, then in ((1404, '_pause_flags', 'paused'), (1405, '_cancel_flags', 'cancelled')):
    partial, wanted, session = kept_one(version_id)
    real_cancelled, pressed = service._is_cancelled, []

    def press(key):
        if not pressed:
            pressed.append(1)
            getattr(service, flags)[key] = True
        return real_cancelled(key)

    service._is_cancelled = press
    try:
        heard = service.download_version(version_id, CHECKPOINT, wanted, resume=True)
    finally:
        service._is_cancelled = real_cancelled
    check('#492: %s while what is kept is read: nothing asked, its file %s' % (
        then, 'kept' if then == 'paused' else 'removed'),
          [heard.status, len(session.asked), os.path.exists(partial)], [then, 0, then == 'paused'])

# Heard within the reading, not only after it: the first block of three.
for pressed_flag, then in (('_pause_flags', 'paused'), ('_cancel_flags', 'cancelled')):
    partial = os.path.join(CKPT_DIR, 'blocks_1406.partial')
    io.open(partial, 'wb').write(bytes(12 * 1024 * 1024))
    row = DownloadProgress(version_id=1406, file_id=F(1406), file_name='blocks_1406', status='downloading')
    fed = []

    class PressedAtFirst:
        """A hash that sees the button pressed as it takes its first block."""
        def update(self, block):
            fed.append(len(block))
            getattr(service, pressed_flag)[F(1406)] = True

    read_on = service._read_kept(partial, PressedAtFirst(), row) if hasattr(service, '_read_kept') else None
    check('#492: %s in the first block of three: the reading stops there' % then,
          [read_on, fed, row.status, os.path.exists(partial)], [False, [4 * 1024 * 1024], then, then == 'paused'])
    getattr(service, pressed_flag).pop(F(1406), None)
    if os.path.exists(partial):
        os.remove(partial)

# A file already whole, only to be checked, is read the same way.
partial = whole_path(1407) + '.partial'
io.open(partial, 'wb').write(BODY)
ds.requests = types.SimpleNamespace(Session=FakeSession, exceptions=real_requests.exceptions)
kept['rows'] = [kept_row(1407, partial, len(BODY))]
restarted = fresh()
restarted.restore()
civitai_says()
real_cancelled, pressed = restarted._is_cancelled, []


def press_pause(key):
    if not pressed:
        pressed.append(getattr(restarted.get_progress(F(1407)), 'checking', None))
        restarted._pause_flags[key] = True
    return real_cancelled(key)


restarted._is_cancelled = press_pause
whole_paused = restarted.download_version(1407, CHECKPOINT, whole_version(1407), resume=True)
restarted._is_cancelled = real_cancelled
check('#492: Pause while a whole file is checked: the row says it is reading, paused, kept, nothing asked',
      [pressed, whole_paused.status, whole_paused.error, bytes_of(partial), kept_for(F(1407))],
      [[True], 'paused', None, BODY, [partial]])
whole_paused = restarted.download_version(1407, CHECKPOINT, whole_version(1407), resume=True)
check('#492: and Resume checks it and puts it in place, asking nothing',
      [whole_paused.status, bytes_of(whole_path(1407)), FakeSession.asked], ['complete', BODY, []])

# Only checked, it is not added to: a program that lets it be read is no hindrance.
partial = whole_path(1413) + '.partial'
io.open(partial, 'wb').write(BODY)
kept['rows'] = [kept_row(1413, partial, len(BODY))]
restarted = fresh()
restarted.restore()
civitai_says()
held.append(_winapi.CreateFile(partial, 0x80000000, 1 | 4, 0, 3, 0x80, 0))
try:
    only_checked = restarted.download_version(1413, CHECKPOINT, whole_version(1413), resume=True)
finally:
    let_go()
check('#492: a whole file another program lets us read, not write: checked and put in place',
      [only_checked.status, bytes_of(whole_path(1413)), FakeSession.asked], ['complete', BODY, []])

# Another program lets the unfinished file be read, but not written: met
# before anything is asked. Met once the bytes came, it was an error, and all
# that was kept was deleted - in parts too, with part 1 not yet whole.
for lay, version_id, how in ((kept_one, 1408, 'over one connection'),
                             (kept_several, 1415, 'over several connections'),
                             (lambda v: kept_parts(v, (37, 75, 37, 37)), 1409, 'in parts')):
    partial, wanted, session = lay(version_id)
    held.append(_winapi.CreateFile(partial, 0x80000000, 1 | 4, 0, 3, 0x80, 0))    # reading and deleting shared
    try:
        not_ours = service.download_version(version_id, CHECKPOINT, wanted, resume=True)
        check('#492: resumed %s, its file read-only to us while another program holds it: paused, saying so, kept, '
              'nothing asked' % how,
              [not_ours.status, 'Another program' in (not_ours.error or ''), os.path.exists(partial), len(session.asked)],
              ['paused', True, True, 0])
    finally:
        let_go()
    not_ours = service.download_version(version_id, CHECKPOINT, wanted, resume=True)
    check('#492: let go: Resume %s finishes it' % how, [not_ours.status, os.path.exists(partial)], ['complete', False])

ds.requests = types.SimpleNamespace(Session=FakeSession, exceptions=real_requests.exceptions)
if real_part_min is not None:
    ds.PART_MIN = real_part_min

# ------------------------------------- one .partial, one download (#395)
# Two different files with one name, bound for one folder - two versions of a
# model shipping one file name - wrote one .partial at once, and one could end
# checked and complete holding both downloads' bytes. A download whose
# .partial another on its way writes - running, paused, queued to resume -
# does not start. The second here is started from inside the first's transfer.
OTHER = b'another file, same name'


def named_version(version_id, name, body=BODY, url='https://example.invalid/n', size_kb=None):
    entry = {'id': F(version_id), 'name': name, 'primary': True, 'downloadUrl': url,
             'hashes': {'SHA256': hashlib.sha256(body).hexdigest().upper()}}
    if size_kb is not None:
        entry['sizeKB'] = size_kb
    return version(id=version_id, files=[entry])


second_try = {}


def start_second(version_id, name, body=OTHER):
    def start():
        second_try['row'] = service.download_version(version_id, CHECKPOINT, named_version(version_id, name, body))
    return start


# 11. The second started while the first downloads.
target = os.path.join(CKPT_DIR, 'same_1311.safetensors')
civitai_says(FakeResponse([BODY[:5], start_second(1312, 'same_1311.safetensors'), BODY[5:]]),
             FakeResponse([OTHER]))
first = service.download_version(1311, CHECKPOINT, named_version(1311, 'same_1311.safetensors'))
refused_second = second_try.get('row')
check('#395: a second file of the same name, started while the first downloads, does not start',
      [getattr(refused_second, 'status', None), (getattr(refused_second, 'error', '') or '').startswith(
          'Not started: same_1311.safetensors, another download in the list')], ['error', True])
check('and the first completes with its own bytes, Civitai\'s SHA-256',
      [first.status, bytes_of(target), first.sha256], ['complete', BODY, SHA])
check('the second asked Civitai for nothing', len(FakeSession.asked), 1)

# 12. A paused download's .partial, and a new download of another file of the same name.
target = os.path.join(CKPT_DIR, 'same_1313.safetensors')
civitai_says(FakeResponse([BODY[:5], lambda: service._pause_flags.__setitem__(F(1313), True), BODY[5:]]))
paused_first = service.download_version(1313, CHECKPOINT, named_version(1313, 'same_1313.safetensors'))
civitai_says(FakeResponse([OTHER]))
newcomer = service.download_version(1314, CHECKPOINT, named_version(1314, 'same_1313.safetensors', OTHER))
check('a paused download\'s .partial: a new download of another file with its name is refused, the bytes kept',
      [paused_first.status, newcomer.status, bytes_of(target + '.partial'), len(FakeSession.asked)],
      ['paused', 'error', BODY[:5], 0])
civitai_says(FakeResponse([BODY[5:]], status_code=206))
paused_first = service.download_version(1313, CHECKPOINT, named_version(1313, 'same_1313.safetensors'), resume=True)
check('and the paused one resumes and completes', [paused_first.status, bytes_of(target)], ['complete', BODY])

# 14. The same name in another case is the same file on Windows, where the
# suite runs (normcase folds case there alone).
target = os.path.join(CKPT_DIR, 'Case_1315.safetensors')
civitai_says(FakeResponse([BODY[:5], lambda: service._pause_flags.__setitem__(F(1315), True), BODY[5:]]))
service.download_version(1315, CHECKPOINT, named_version(1315, 'Case_1315.safetensors'))
civitai_says(FakeResponse([OTHER]))
other_case = service.download_version(1316, CHECKPOINT, named_version(1316, 'case_1315.safetensors', OTHER))
check('the same name in another case: refused, the paused one\'s bytes kept',
      [other_case.status, bytes_of(target + '.partial')], ['error', BODY[:5]])
service.cancel(F(1315))

# 11b. The second started in the moment after the first's look, before its
# .partial is recorded: only the claim taken with the look keeps it out.
claim_window = {}
real_api_key = ds.api_key_from_settings


def key_starting_second():
    if not claim_window:
        claim_window['row'] = service.download_version(1324, CHECKPOINT,
                                                       named_version(1324, 'same_1323.safetensors', OTHER))
    return real_api_key()


ds.api_key_from_settings = key_starting_second
civitai_says(FakeResponse([BODY]), FakeResponse([OTHER]))
try:
    claimed = service.download_version(1323, CHECKPOINT, named_version(1323, 'same_1323.safetensors'))
finally:
    ds.api_key_from_settings = real_api_key
check('the second started before the first has recorded its .partial: refused by the first\'s claim',
      [getattr(claim_window.get('row'), 'status', None), claimed.status,
       bytes_of(os.path.join(CKPT_DIR, 'same_1323.safetensors'))], ['error', 'complete', BODY])

# 11c. An earlier download of the same file, kept from before 0.73.0 under a
# stand-in and paused, holding the .partial: the new one says so, truly.
earlier = os.path.join(CKPT_DIR, 'same_1325.safetensors.partial')
io.open(earlier, 'wb').write(BODY[:5])
kept['rows'] = [kept_row(1325, earlier, 0, file_id=-1325)]
standing = fresh()
standing.restore()
civitai_says(FakeResponse([BODY]))
pressed_again = standing.download_version(1325, CHECKPOINT, named_version(1325, 'same_1325.safetensors'))
check('pressed again while its earlier download sits paused: not started, saying so, its bytes kept',
      [pressed_again.status, pressed_again.error, bytes_of(earlier), len(FakeSession.asked)],
      ['error', 'Not started: an earlier download of same_1325.safetensors is paused in the list. '
                'Resume it, or Cancel it and press Retry.', BODY[:5], 0])
standing.cancel(-1325)

# 15. The first already being added to the library: the second finds its file
# there, and is answered as one after the other is.
added_meanwhile = {}


def sync_starting_second(path, progress=None, known=None):
    fake_sync(path, progress, known)
    if not added_meanwhile:
        civitai_says(FakeResponse([OTHER]))
        added_meanwhile['row'] = service.download_version(1318, CHECKPOINT,
                                                          named_version(1318, 'same_1317.safetensors', OTHER))


service._sync_downloaded_file = sync_starting_second
civitai_says(FakeResponse([BODY]))
being_added = service.download_version(1317, CHECKPOINT, named_version(1317, 'same_1317.safetensors'))
service._sync_downloaded_file = fake_sync
check('the first being added to the library: the second finds its file there, a different file, and says so',
      [being_added.status, getattr(added_meanwhile.get('row'), 'status', None),
       (getattr(added_meanwhile.get('row'), 'error', '') or '').startswith('A different file named same_1317')],
      ['complete', 'error', True])

# 16. Two different names in one folder, at once: both complete.
civitai_says(FakeResponse([BODY[:5], start_second(1320, 'apart_1320.safetensors'), BODY[5:]]),
             FakeResponse([OTHER]))
side = service.download_version(1319, CHECKPOINT, named_version(1319, 'apart_1319.safetensors'))
check('two different names in one folder at once: both complete',
      [side.status, getattr(second_try.get('row'), 'status', None),
       bytes_of(os.path.join(CKPT_DIR, 'apart_1320.safetensors'))], ['complete', 'complete', OTHER])

# 13. In parts: the second does not remove the first's part files.
ds.PART_MIN = 10
ds.requests = types.SimpleNamespace(Session=PartsSession, exceptions=real_requests.exceptions)
same_parts = os.path.join(CKPT_DIR, 'same_parts.safetensors.partial')


def part_sizes():
    return [os.path.getsize(p) if os.path.exists(p) else None
            for p in [same_parts] + ['%s.%d' % (same_parts, n) for n in (2, 3, 4)]]


half_way = []


def pause_parts_half(url, start, end, nth):
    def between():
        with PartsSession.lock:
            half_way.append(1)
        until('every part half way', lambda: len(half_way) >= 4)
        service._pause_flags[F(1321)] = True
    return between


storage_says(BIG, script=pause_parts_half)
parts_first = service.download_version(1321, CHECKPOINT, named_version(1321, 'same_parts.safetensors', BIG,
                                                                       url=PARTS_URL, size_kb=len(BIG) / 1024))
kept_sizes = part_sizes()
storage_says(BIG)
parts_second = service.download_version(1322, CHECKPOINT, named_version(1322, 'same_parts.safetensors', BIG,
                                                                        url=PARTS_URL, size_kb=len(BIG) / 1024))
check('in parts: the second, of the same name, is refused, and the paused one\'s parts are untouched',
      [parts_first.status, parts_second.status, part_sizes() == kept_sizes, PartsSession.asked],
      ['paused', 'error', True, []])
service.cancel(F(1321))

# In parts, the folder is made once Civitai sends the file too (#436).
opts.model_manager_civitai_folder_template = 'made_{modelId}/inner'


def parts_once(version_id):
    return service.download_version(version_id, CHECKPOINT, named_version(
        version_id, 'made_parts.safetensors', BIG, url=PARTS_URL, size_kb=len(BIG) / 1024))


for code in (403, 401):
    storage_says(BIG, script=lambda *_: http_error(code, EARLY))
    refused = parts_once(1324)
    check('in parts, refused with a %d: no folder is left' % code,
          [refused.status, len(PartsSession.asked), os.path.isdir(MADE_ABOVE)], ['error', 1, False])
storage_says(BIG)
sent = parts_once(1325)
check('in parts, sent: its folder is made, and the file is in it',
      [sent.status, bytes_of(os.path.join(MADE_IN, 'made_parts.safetensors'))], ['complete', BIG])
shutil.rmtree(MADE_ABOVE, ignore_errors=True)
io.open(MADE_ABOVE, 'wb').write(b'not a folder')
storage_says(BIG)
barred = parts_once(1326)
check('in parts, a folder that cannot be made: an error row, nothing written, no connection left open',
      [barred.status, bool(barred.error), bytes_of(MADE_ABOVE), PartsSession.open_now], ['error', True, b'not a folder', 0])
os.remove(MADE_ABOVE)
opts.model_manager_civitai_folder_template = real_template
ds.requests = types.SimpleNamespace(Session=FakeSession, exceptions=real_requests.exceptions)
if real_part_min is not None:
    ds.PART_MIN = real_part_min

# ------------------------------------------- a root's own At once (#470)
# Roots without their own number share the global one; a root with its own
# runs that many. A download asks Civitai at its turn, then claims a place in
# its folder's group before any byte: with no room it waits in its place.
import json as _json2                                     # noqa: E402
D_ROOT, E_ROOT = os.path.join(WORK, 'hdd_loras'), os.path.join(WORK, 'nvme_loras')
# Roots this WebUI loads, as a start file gives them: a saved root it does not load does nothing.
cmd_opts.lora_dirs = [D_ROOT, E_ROOT]
claim_gates = {}


class Claiming(DownloadService):
    """Claims its folder's place as the real one does, then holds until its gate opens."""
    def download_version(self, version_id, model_data, version_data,
                         file_index=None, file_id=None, resume=False):
        key = ds.download_key(version_id, version_data, file_index, file_id)
        job = self._jobs.setdefault(key, {})
        progress = self._active_downloads[key]
        if not self._claim(key, version_data['folder'], job, forced=job.pop('forced', False)):
            progress.status = 'pending'
            progress.waiting_for, progress.waiting_limit = version_data['folder'], 1
            return progress
        progress.status = 'downloading'
        claim_gates.setdefault(version_id, threading.Event()).wait(5)
        progress.status = 'complete'
        return progress


def numbers(**roots):
    opts.model_manager_model_folders = _json2.dumps({'folders': roots}) if roots else ''


def into(folder, version_id):
    return version(id=version_id, folder=folder)


def running(q):
    return sorted(p['version_id'] for p in q.get_all_progress() if p['status'] == 'downloading')


def until(what, cond, seconds=3.0):
    end = time.time() + seconds
    while time.time() < end:
        if cond():
            return True
        time.sleep(0.02)
    return False


numbers(**{D_ROOT: {'at_once': 1}})
own = Claiming(max_concurrent=2)
# Each on its own thread: the first has to run before the second is queued, or the second can take the place.
own.queue_download(700, CHECKPOINT, into(D_ROOT, 700))
until('700 runs', lambda: running(own) == [700])
for vid, folder in ((701, D_ROOT), (702, E_ROOT)):
    own.queue_download(vid, CHECKPOINT, into(folder, vid))
until('two running', lambda: running(own) == [700, 702])
# The second for D frees its shared place at its claim, starting 702, a moment before its row says why it waits.
until('701 says why', lambda: getattr(own.get_progress(F(701)), 'waiting_for', None) is not None)
check('#470: global 2, D at once 1: the first for D and the one for elsewhere run, the second for D waits',
      running(own), [700, 702])
waiting = own.get_progress(F(701))
check('#470: saying why, its folder kept, so it is not asked of Civitai again',
      (waiting.status, getattr(waiting, 'waiting_for', None), own._jobs.get(F(701), {}).get('folder')),
      ('pending', D_ROOT, D_ROOT))
claim_gates.setdefault(700, threading.Event()).set()
until('701 starts', lambda: running(own) == [701, 702])
check('#470: when the first for D ends, the second starts', running(own), [701, 702])
for vid in (701, 702):
    claim_gates.setdefault(vid, threading.Event()).set()
until('all done', lambda: not running(own))

numbers(**{D_ROOT: {'at_once': 4}})
many = Claiming(max_concurrent=2)
for vid, folder in ((710, D_ROOT), (711, D_ROOT), (712, D_ROOT), (713, D_ROOT), (714, E_ROOT), (715, E_ROOT)):
    many.queue_download(vid, CHECKPOINT, into(folder, vid))
until('six running', lambda: len(running(many)) == 6)
check('#470: global 2, D at once 4: four run into D beside two elsewhere', running(many),
      [710, 711, 712, 713, 714, 715])

# Lowered while they run: none stops; none of D's starts until fewer run.
numbers(**{D_ROOT: {'at_once': 2}})
many.folders_changed()
many.queue_download(716, CHECKPOINT, into(D_ROOT, 716))
settle()
check('#470: D lowered to 2 with four running: none stopped, the new one waits', running(many),
      [710, 711, 712, 713, 714, 715])
for vid in (710, 711):
    claim_gates.setdefault(vid, threading.Event()).set()
settle()
check('#470: two of D\'s ended, two still run: the new one still waits, D at 2', 716 in running(many), False)
numbers(**{D_ROOT: {'at_once': 3}})
many.folders_changed()
until('716 starts', lambda: 716 in running(many))
check('#470: raised to 3: it starts at once', 716 in running(many), True)
for vid in (712, 713, 714, 715, 716):
    claim_gates.setdefault(vid, threading.Event()).set()
until('all done', lambda: not running(many))

# Connections: a root's own, for a file written under it; else the global one.
numbers(**{D_ROOT: {'connections': 8}})


def connections(path):
    try:
        return ds.configured_connections_per_file(path)
    except TypeError:                                    # code that reads no folder's number
        return 'no number by folder'


check('#470: a file under a root with its own Connections uses it, another the global number',
      (connections(os.path.join(D_ROOT, 'x', 'a.safetensors.partial')),
       connections(os.path.join(E_ROOT, 'a.safetensors.partial'))),
      (8, ds.configured_connections_per_file()))
# The real claim, in download_version: the second download for a folder at its number goes back to waiting,
# saying which folder, Civitai's answer and its folder kept, and finishes once the place frees.
hold = threading.Event()


class Held(DownloadService):
    def _download_file(self, url, path, headers, progress, resume_from=0):
        hold.wait(5)
        return DownloadService._download_file(self, url, path, headers, progress, resume_from)


def named(vid):
    return version(id=vid, files=[{'id': F(vid), 'name': f'claim_{vid}.safetensors', 'primary': True,
                                   'downloadUrl': 'https://example.invalid/claim'}])


numbers(**{CKPT_DIR: {'at_once': 1}})
civitai_says(FakeResponse([b'one']), FakeResponse([b'two']))
real_q = Held(max_concurrent=2)
real_q.queue_download(810, CHECKPOINT, named(810))
until('810 has the place', lambda: real_q._groups.get(F(810)) == CKPT_DIR)
real_q.queue_download(811, CHECKPOINT, named(811))
until('the second waits', lambda: real_q.get_progress(F(811)).status == 'pending'
      and getattr(real_q.get_progress(F(811)), 'waiting_for', None))
second = real_q.get_progress(F(811))
check('#470: the real claim: the second for a folder at its number waits, saying which folder and its number, '
      'Civitai\'s answer and its folder kept',
      (second.status, getattr(second, 'waiting_for', None), getattr(second, 'waiting_limit', None),
       real_q._jobs.get(F(811), {}).get('version_data') is not None, bool(real_q._jobs.get(F(811), {}).get('folder'))),
      ('pending', CKPT_DIR, 1, True, True))
# Meanwhile checkpoints are picked to go elsewhere: the one waiting keeps the folder it claimed.
cmd_opts.ckpt_dirs = [OTHER_CKPTS]
opts.model_manager_model_folders = _json2.dumps({'folders': {CKPT_DIR: {'at_once': 1}},
                                                 'targets': {'Checkpoint': OTHER_CKPTS}})
hold.set()
until('both done', lambda: real_q.get_progress(F(811)).status == 'complete')
cmd_opts.ckpt_dirs = []
check('#470: once the place frees, it downloads into the folder it claimed',
      (real_q.get_progress(F(811)).status, os.path.dirname(real_q.get_progress(F(811)).file_path or '')
       == os.path.dirname(real_q.get_progress(F(810)).file_path or 'x')), ('complete', True))
for vid in (810, 811):
    tidy(real_q.get_progress(F(vid)).file_path or '')

# The root it waited for taken away meanwhile: it is never made again - an Error row saying which, as for a
# download at its turn.
PICKED_AWAY = os.path.join(WORK, 'picked_then_away')
os.makedirs(PICKED_AWAY, exist_ok=True)
cmd_opts.ckpt_dirs = [PICKED_AWAY]
opts.model_manager_model_folders = _json2.dumps({'folders': {PICKED_AWAY: {'at_once': 1}},
                                                 'targets': {'Checkpoint': PICKED_AWAY}})
hold.clear()
civitai_says(FakeResponse([b'one']), FakeResponse([b'two']))
away_q = Held(max_concurrent=2)
away_q.queue_download(812, CHECKPOINT, named(812))
until('812 has the place', lambda: away_q._groups.get(F(812)) == PICKED_AWAY)
away_q.queue_download(813, CHECKPOINT, named(813))
until('813 waits', lambda: getattr(away_q.get_progress(F(813)), 'waiting_for', None) == PICKED_AWAY
      and F(813) not in away_q._running)
removed = shutil.rmtree(PICKED_AWAY, ignore_errors=True) or not os.path.isdir(PICKED_AWAY)
away_q.start_now(F(813))
until('813 ends', lambda: away_q.get_progress(F(813)).status not in ('pending', 'downloading'))
check('#470: the root it waited for taken away: an Error naming it, and the folder not made again',
      (removed, away_q.get_progress(F(813)).status, 'not there' in (away_q.get_progress(F(813)).error or ''),
       os.path.isdir(PICKED_AWAY)), (True, 'error', True, False))
hold.set()
until('812 ends', lambda: away_q.get_progress(F(812)).status not in ('pending', 'downloading'))
cmd_opts.ckpt_dirs = []
shutil.rmtree(PICKED_AWAY, ignore_errors=True)

# Start now runs a waiting download over its folder's number too.
numbers(**{D_ROOT: {'at_once': 1}})
forced = Claiming(max_concurrent=2)
forced.queue_download(820, CHECKPOINT, into(D_ROOT, 820))
until('820 runs', lambda: running(forced) == [820])
forced.queue_download(821, CHECKPOINT, into(D_ROOT, 821))
until('821 waits', lambda: forced.get_progress(F(821)).status == 'pending' and F(821) not in forced._running)
forced.start_now(F(821))
until('821 runs', lambda: 821 in running(forced))
check('#470: Start now runs one over its folder\'s number', running(forced), [820, 821])
for vid in (820, 821):
    claim_gates.setdefault(vid, threading.Event()).set()
until('all done', lambda: not running(forced))

# Queued by its ids, its folder unknown, while a root has a number of its own and the shared group is full
# (#470): one asks at a time, in the place kept for asking; one whose folder is full fetches no byte, and
# starts later without asking Civitai again.
ask_gate = threading.Event()


class AskHeld(Claiming):
    def _fetch_job(self, key, job):
        ask_gate.wait(5)
        return Claiming._fetch_job(self, key, job)


civitai_pkg.CivitaiClient = TurnClient
TurnClient.fails, TurnClient.asked = None, []
TurnClient.model = dict(CHECKPOINT, modelVersions=[into(D_ROOT, v) for v in (901, 902, 911, 914, 917, 920)])
numbers(**{D_ROOT: {'at_once': 1}})
asking = AskHeld(max_concurrent=1)
asking.queue_download(900, CHECKPOINT, into(E_ROOT, 900))
until('900 runs', lambda: running(asking) == [900])
queue_by_ids(asking, 901)
queue_by_ids(asking, 902)
until('901 asks', lambda: asking._asking == F(901))
check('#470: queued by ids with the shared group full: one asks, in the place kept for asking, the next waits',
      (asking._asking, F(901) in asking._running, F(902) in asking._running), (F(901), True, False))
ask_gate.set()
until('902 waits for D', lambda: getattr(asking.get_progress(F(902)), 'waiting_for', None) == D_ROOT
      and F(902) not in asking._running)
check('#470: each asked once; the first into D runs, the second waits for D\'s place, Civitai\'s answer kept',
      (TurnClient.asked, running(asking), (asking._jobs.get(F(902)) or {}).get('version_data') is not None),
      ([42, 42], [900, 901], True))
claim_gates.setdefault(901, threading.Event()).set()
until('902 runs', lambda: 902 in running(asking))
check('#470: once D\'s place frees, it starts without asking Civitai again', (running(asking), TurnClient.asked),
      ([900, 902], [42, 42]))

# Cancelled while it asks: once its turn ends, nothing is left counted, and the next may ask.
ask_gate.clear()
queue_by_ids(asking, 911)
until('911 asks', lambda: asking._asking == F(911))
asking.cancel(F(911))
ask_gate.set()
until('911 ended', lambda: F(911) not in asking._running)
check('#470: cancelled while it asks: cancelled, the asking place free, in no group',
      (getattr(asking.get_progress(F(911)), 'status', None), asking._asking, F(911) in asking._groups),
      ('cancelled', None, False))

# Pause, Dismiss and Start now pressed while it asks: none takes it from its turn, and after it nothing is left
# counted - it waits for D's place like any other.
ask_gate.clear()
queue_by_ids(asking, 914)
until('914 asks', lambda: asking._asking == F(914))
pressed = (asking.pause(F(914)), asking.dismiss(F(914)), asking.start_now(F(914)))
ask_gate.set()
until('914 waits for D', lambda: F(914) not in asking._running and getattr(asking.get_progress(F(914)), 'waiting_for', None))
check('#470: Pause, Dismiss and Start now while it asks do nothing; after its turn it waits for D, counted nowhere',
      (pressed, asking._asking, F(914) in asking._groups, getattr(asking.get_progress(F(914)), 'status', None),
       getattr(asking.get_progress(F(914)), 'waiting_for', None)), ((False, [], False), None, False, 'pending', D_ROOT))

# Queued with no file named, by a stand-in key: its turn's answer names the file, and the asking place
# follows it - no stand-in left counted.
ask_gate.clear()
asking.queue_download(917, None, None, model_id=42)
until('917 asks', lambda: asking._asking is not None and asking._asking < 0)
ask_gate.set()
until('917 named and waiting', lambda: F(917) not in asking._running
      and getattr(asking.get_progress(F(917)), 'waiting_for', None) == D_ROOT)
check('#470: a stand-in renamed by its turn: the asking place free, no stand-in in any group, it waits for D',
      (asking._asking, sorted(k for k in set(asking._running) | set(asking._groups) if k < 0),
       getattr(asking.get_progress(F(917)), 'waiting_for', None)), (None, [], D_ROOT))
for vid in (900, 902, 914, 917):
    claim_gates.setdefault(vid, threading.Event()).set()
until('all done', lambda: not running(asking) and not asking._running, seconds=6)

# The same after a restart: a download queued by its ids, kept, brought back paused and resumed, asks Civitai
# at its turn, waits for D's place without a byte, and starts later without asking again.
before_restart = DownloadService(max_concurrent=0)
queue_by_ids(before_restart, 920)
before_restart._save()
after_restart = AskHeld(max_concurrent=2)
after_restart.restore()
restored = getattr(after_restart.get_progress(F(920)), 'status', None)
after_restart.queue_download(921, CHECKPOINT, into(D_ROOT, 921))
until('921 runs in D', lambda: running(after_restart) == [921])
TurnClient.asked = []
after_restart.resume_all()
until('920 waits for D', lambda: F(920) not in after_restart._running
      and getattr(after_restart.get_progress(F(920)), 'waiting_for', None) == D_ROOT)
check('#470: after a restart, resumed: it asks at its turn, then waits for D\'s place',
      (restored, TurnClient.asked, getattr(after_restart.get_progress(F(920)), 'status', None)),
      ('paused', [42], 'pending'))
claim_gates.setdefault(921, threading.Event()).set()
until('920 runs', lambda: 920 in running(after_restart))
check('#470: and once D\'s place frees it starts, without asking again', (running(after_restart), TurnClient.asked),
      ([920], [42]))
claim_gates.setdefault(920, threading.Event()).set()
until('all done', lambda: not after_restart._running, seconds=6)
kept['rows'] = []
civitai_pkg.CivitaiClient = real_client

# One that leaves a root's own group for another - its folder kept from an earlier turn, its file going
# elsewhere - frees that root's place: the next for that root starts.
before_claim = threading.Event()


class ClaimHeld(Claiming):
    def download_version(self, *args, **named):
        before_claim.wait(5)                 # every pump done first: only the claim's own may start the next
        return Claiming.download_version(self, *args, **named)


numbers()
leaving = ClaimHeld(max_concurrent=0)
for vid in (931, 932):
    leaving.queue_download(vid, CHECKPOINT, into(CKPT_DIR, vid))
    leaving._jobs[F(vid)]['folder'] = E_ROOT
numbers(**{E_ROOT: {'at_once': 1}})
leaving.max_concurrent = 2
leaving._pump()
until('931 is the queue\'s', lambda: F(931) in leaving._running)
check('#470: two kept for E, E\'s number 1: one taken, the other waits', 
      (F(931) in leaving._running, F(932) in leaving._running), (True, False))
before_claim.set()
until('both run', lambda: running(leaving) == [931, 932])
check('#470: leaving a root\'s own group frees its place: the next for that root starts', running(leaving), [931, 932])
for vid in (931, 932):
    claim_gates.setdefault(vid, threading.Event()).set()
until('all done', lambda: not running(leaving))

# A file under a root with its own Connections is split into, and fetched over, that many.
numbers(**{CKPT_DIR: {'connections': 2}})
opts.model_manager_connections_per_file = 4
saved_requests, saved_part_min = ds.requests, getattr(ds, 'PART_MIN', None)
ds.PART_MIN = 10
ds.requests = types.SimpleNamespace(Session=PartsSession, exceptions=real_requests.exceptions)
try:
    storage_says(BIG, wait=0.005)
    by_folder = service.download_version(790, CHECKPOINT, in_parts(790, BIG))
    check('#470: a file under a root with its own Connections of 2, the global 4: its four stretches two at a time, whole',
          (len(PartsSession.asked), PartsSession.most_open, by_folder.sha256), (4, 2, BIG_SHA))
    tidy(by_folder.file_path or '')
    # Begun over four connections; the folder's number lowered to 2 while paused: at most two at once,
    # read from the folder's number at the resume.
    numbers(**{CKPT_DIR: {'connections': 4}})
    opts.model_manager_connections_per_file = 4
    storage_says(BIG, script=pause_when_half(791, set()))
    service.download_version(791, CHECKPOINT, in_parts(791, BIG))
    numbers(**{CKPT_DIR: {'connections': 2}})
    storage_says(BIG, wait=0.005)
    resumed = service.download_version(791, CHECKPOINT, in_parts(791, BIG), resume=True)
    check('#470: four stretches half way, the folder\'s number lowered to 2, resumed: two at once, whole',
          (len(PartsSession.asked), PartsSession.most_open, resumed.sha256), (4, 2, BIG_SHA))
    tidy(resumed.file_path or '')

    # In parts by folder (#470, the plan's Part 2b). Global switch on, the folder unticked: one piece, one connection.
    def fetched(vid, **folder):
        numbers(**({CKPT_DIR: folder} if folder else {}))
        storage_says(BIG, wait=0.005)
        got = service.download_version(vid, CHECKPOINT, in_parts(vid, BIG))
        seen = (len(PartsSession.asked), PartsSession.most_open, got.sha256)
        tidy(got.file_path or '')
        return seen

    opts.model_manager_download_in_parts = True
    opts.model_manager_connections_per_file = 4
    check('23. global switch on, the folder unticked: its large file in one piece, over one connection, whole',
          fetched(792, parts=False), (1, 1, BIG_SHA))
    check('29. no choice of its own, the switch on: over four connections as ever', fetched(793), (4, 4, BIG_SHA))
    opts.model_manager_download_in_parts = False
    check('24. global switch off, the folder ticked with Connections 2: its four stretches two at a time, whole',
          fetched(794, parts=True, connections=2), (4, 2, BIG_SHA))
    check('29. no choice of its own, the switch off: one piece as ever', fetched(795), (1, 1, BIG_SHA))
    opts.model_manager_download_in_parts = True

    # Unticked while paused half way: the rest over one connection.
    numbers(**{CKPT_DIR: {'connections': 4}})
    storage_says(BIG, script=pause_when_half(796, set()))
    service.download_version(796, CHECKPOINT, in_parts(796, BIG))
    numbers(**{CKPT_DIR: {'connections': 4, 'parts': False}})
    storage_says(BIG, wait=0.005)
    one_by_one_folder = service.download_version(796, CHECKPOINT, in_parts(796, BIG), resume=True)
    check('25. the folder unticked while paused: the rest over one connection, the file whole',
          (PartsSession.most_open, len(PartsSession.asked), one_by_one_folder.sha256), (1, 1, BIG_SHA))
    tidy(one_by_one_folder.file_path or '')
    numbers()
finally:
    ds.requests = saved_requests
    if saved_part_min is not None:
        ds.PART_MIN = saved_part_min

# Decision 16: the innermost loaded root holding a file decides - its own In parts, else the switch's; an
# untouched inner root does not take an outer root's choice, and a root the start file no longer gives none.
INNER_ROOT = os.path.join(D_ROOT, 'inner')
cmd_opts.lora_dirs = [D_ROOT, E_ROOT, INNER_ROOT]
numbers(**{D_ROOT: {'parts': False}, os.path.join(WORK, 'not given'): {'parts': False}})
check('#470: In parts by the innermost loaded root: the outer root its own, an untouched inner one the switch, '
      'a root no longer given none',
      (ds.folder_parts(os.path.join(D_ROOT, 'a.safetensors.partial')),
       ds.folder_parts(os.path.join(INNER_ROOT, 'a.safetensors.partial')),
       ds.folder_parts(os.path.join(WORK, 'not given', 'a.safetensors.partial'))), (False, None, None))
cmd_opts.lora_dirs = [D_ROOT, E_ROOT]

numbers(**{os.path.join(WORK, 'not given'): {'connections': 8}, D_ROOT: {'at_once': 0}})
check('#470: a number for a root the start file no longer gives, or out of bounds, counts for nothing',
      (ds.folder_numbers('connections'), ds.folder_numbers('at_once')), ({}, {}))
numbers()
cmd_opts.lora_dirs = []

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
