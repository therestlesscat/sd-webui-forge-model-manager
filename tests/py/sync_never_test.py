"""
Never synced, the Sync dialog's first choice (#466): a metadata sync handed no
model reads the files new to the library and those changed since they were
read, and refreshes nothing. And a search's result that the walk moves while
it is chosen is refreshed still, where it went.
"""
import io
import os
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402
webui_stub.install()

import fixtures                                          # noqa: E402
import model_manager.db.database as dbmod                # noqa: E402
import model_manager.sync_service as sync_module         # noqa: E402
from model_manager.architecture import Architecture     # noqa: E402
from model_manager.civitai import CivitaiNotFoundError, TokenBucketRateLimiter  # noqa: E402
from model_manager.civitai.client import CivitaiClient  # noqa: E402
from model_manager.sync_service import SyncService      # noqa: E402
from modules import paths                                # noqa: E402  (webui_stub's)

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))

db, facts = fixtures.build(os.path.join(TESTS, 'work', 'sync_never'))
dbmod._db_instance = db
models = facts['models_dir']
paths.models_path = models
base = os.path.basename
sync_module.identify = lambda path: Architecture(
    None, None, False, False, 'VAE' if 'vae' in base(path) else
    {'Stable-diffusion': 'Checkpoint', 'Lora': 'LORA', 'VAE': 'VAE'}[base(os.path.dirname(path))], 'for the test')


class Client:
    """Civitai, knowing none of these files; `refreshed` is every model asked for by id."""

    def __init__(self):
        self.refreshed, self.rate_limiter = [], TokenBucketRateLimiter(1000.0, 100)

    def get_model_by_hash(self, value):
        raise CivitaiNotFoundError('no such hash')

    def get_models_by_ids(self, ids):
        self.refreshed += list(ids)
        return {}

    def get_model(self, model_id):
        return None

    get_models_or_gone = CivitaiClient.get_models_or_gone

    def get_checkpoint_types(self, ids):
        return {}


def run(call):
    """A sync: whose bytes it read, by name, and which models it refreshed."""
    read, sync = [], SyncService(client=Client())
    real = sync.calculate_hashes
    sync.calculate_hashes = lambda path: (read.append(base(path)), real(path))[1]
    call(sync)
    return sorted(read), sorted(set(sync.client.refreshed))

def write(folder, name, fill=b'\0'):
    path = os.path.join(models, folder, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    io.open(path, 'wb').write(fill * 64)
    return path

def sql(statement, *values):
    with sqlite3.connect(facts['db_path']) as raw:
        return raw.execute(statement, values).fetchall()


A = facts['linked_paths'][0]
MODEL_A = sql('SELECT v.model_id FROM files f JOIN versions v ON v.id = f.version_id WHERE f.file_path = ?', A)[0][0]
# Every file read once, and every one Civitai does not know asked about: what
# a library is after its first sync.
run(lambda sync: sync.sync_metadata(model_paths=[]))
NEVER = lambda sync: sync.sync_metadata(model_paths=[])

write('Lora', 'copied_in.safetensors', b'n')
check('466. Never synced reads the file copied in, and refreshes no model', run(NEVER), (['copied_in.safetensors'], []))
check('466. a second one, with nothing new, reads nothing: Civitai did not know that file, and is not asked again',
      run(NEVER), ([], []))
io.open(os.path.join(models, 'Lora', 'copied_in.safetensors'), 'wb').write(b'c' * 80)
check('466. a file changed since it was read is read, as every sync does', run(NEVER), (['copied_in.safetensors'], []))

VAE = write('Stable-diffusion', 'a_vae.safetensors', b'v')
run(NEVER)
sql('UPDATE files SET version_id = (SELECT version_id FROM files WHERE file_path = ?) WHERE file_path = ?', A, VAE)
# Another, of another model, moved by the same sync and not among the results.
B = next(p for p in facts['linked_paths'] if sql('SELECT v.model_id FROM files f JOIN versions v ON v.id = f.version_id WHERE f.file_path = ?', p)[0][0] != MODEL_A)
OTHER = write('Stable-diffusion', 'other_vae.safetensors', b'o')
run(NEVER)
sql('UPDATE files SET version_id = (SELECT version_id FROM files WHERE file_path = ?) WHERE file_path = ?', B, OTHER)
_, refreshed = run(lambda sync: sync.sync_metadata(model_paths=[VAE], move_misplaced=True))
now = [row[0] for row in sql("SELECT file_path FROM files WHERE file_path LIKE '%a_vae%'")]
check('466. a search result that the walk moves is in its new folder', [os.path.dirname(p) == os.path.dirname(VAE) for p in now], [False])
check('466.     and is refreshed all the same, alone: another file the walk moved was no result', (refreshed, os.path.exists(OTHER)), ([MODEL_A], False))

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
