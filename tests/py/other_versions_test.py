"""
The versions of an image's checkpoint's model the library holds (#278): what
a stopped Send's Resources dialog offers to send with when the image's own
checkpoint is missing - and sending a Civitai image with one, picked in the
Resources dialog's list by Forge's name for it (`use_checkpoint`, #377; a
version id, `use_version`, until then).

Any version of the model, whatever its base model, each naming its own;
newest first by Civitai's stored order, one Civitai no longer lists last;
only checkpoint files held here.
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

webui_stub.install()

try:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
except ImportError:
    print('fastapi is not installed; run this with the WebUI\'s python')
    sys.exit(0)

import fixtures                                          # noqa: E402
import model_manager.db.database as dbmod                # noqa: E402
from model_manager.civitai.client import CivitaiClient  # noqa: E402
import model_manager.forge_host as host                  # noqa: E402
import model_manager.model_dirs as dirs                  # noqa: E402
from model_manager.api import setup_api                  # noqa: E402

WORK = os.path.join(TESTS, 'work', 'other_versions')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, facts = fixtures.build(WORK)
dbmod._db_instance = db
raw = db._get_connection()

# The fixture's first checkpoint model holds two versions, v1 and v2.
MODEL = facts['checkpoint_ids'][0]
V1, V2 = facts['version_ids'][0], facts['version_ids'][1]
P1, P2 = facts['linked_paths'][0], facts['linked_paths'][1]
IMAGE_VERSION = 2999                     # the image's, which the library lacks
raw.execute("UPDATE files SET file_type = 'Checkpoint' WHERE file_path IN (?, ?)", (P1, P2))
raw.commit()
not_here = set()
dirs.loads_here = lambda path, *a, **k: path not in not_here
db.store_civitai_versions(MODEL, [{'id': IMAGE_VERSION, 'name': 'v3'}, {'id': V2, 'name': 'v2'},
                                  {'id': V1, 'name': 'v1'}], from_civitai=True)

from model_manager import resources                      # noqa: E402

# Looked up, not imported: on the code before #278 its checks fail, rather than the suite.
other_versions = getattr(resources, 'other_versions', lambda *args: [])


def ids(found):
    return [v['version_id'] for v in found]


found = other_versions(db, IMAGE_VERSION, MODEL)
check('the image used v3, the library holds v1 and v2: both offered, newest first by Civitai\'s order',
      ids(found), [V2, V1])
check('each with its name, base model and file',
      found[:1], [{'version_id': V2, 'version_name': 'v2', 'base_model': 'SDXL 1.0', 'file_name': os.path.basename(P2)}])
check('the image\'s own version is never offered', ids(other_versions(db, V2, MODEL)), [V1])

db.store_civitai_versions(MODEL, [{'id': V1, 'name': 'v1'}, {'id': V2, 'name': 'v2'}], from_civitai=True)
check('Civitai\'s order, not the library\'s', ids(other_versions(db, IMAGE_VERSION, MODEL)), [V1, V2])
db.store_civitai_versions(MODEL, [{'id': IMAGE_VERSION, 'name': 'v3'}, {'id': V1, 'name': 'v1'}], from_civitai=True)
check('a version Civitai no longer lists comes last', ids(other_versions(db, IMAGE_VERSION, MODEL)), [V1, V2])
# Newest published first (#463), where Civitai lists the older first - by
# its index, as Civitai answers: a list without one is stored newest first.
db.store_civitai_versions(MODEL, [{'id': V1, 'name': 'v1', 'index': 0, 'publishedAt': '2025-01-01T10:00:00.000Z'},
                                  {'id': V2, 'name': 'v2', 'index': 1, 'publishedAt': '2026-01-01T10:00:00.000Z'}],
                          from_civitai=True)
check('463. newest published first, not Civitai\'s order', ids(other_versions(db, IMAGE_VERSION, MODEL)), [V2, V1])
db.store_civitai_versions(MODEL, [{'id': IMAGE_VERSION, 'name': 'v3'}, {'id': V1, 'name': 'v1'}], from_civitai=True)

raw.execute("UPDATE versions SET base_model = 'SD 1.5' WHERE id = ?", (V1,))
raw.commit()
check('a version made for another base model is offered too, naming its own',
      [(v['version_id'], v['base_model']) for v in other_versions(db, IMAGE_VERSION, MODEL)],
      [(V1, 'SD 1.5'), (V2, 'SDXL 1.0')])

not_here.add(P1)
check('a file in a folder only the other WebUI loads is not offered', ids(other_versions(db, IMAGE_VERSION, MODEL)), [V2])
not_here.clear()

raw.execute("UPDATE files SET file_type = 'VAE' WHERE file_path = ?", (P1,))
raw.commit()
check('a VAE filed under the model is not offered', ids(other_versions(db, IMAGE_VERSION, MODEL)), [V2])
raw.execute("UPDATE files SET file_type = 'Checkpoint' WHERE file_path = ?", (P1,))
raw.commit()

check('a model the library holds nothing of: nothing', other_versions(db, IMAGE_VERSION, 999999), [])

# ------------------------------------------------------------- the routes
client = TestClient((lambda app: (setup_api(app), app)[1])(FastAPI()))
check('its route is gone: the list of your checkpoints suggests them (#377)',
      client.get('/model-manager/other-versions', params={'version_id': IMAGE_VERSION, 'model_id': MODEL}).status_code,
      404)

# A Civitai image's Send, from a LoRA's gallery: the image names v3, which
# the library lacks; asked with use_checkpoint, the checkpoint is the very
# file picked, and the answer names it and what it is to the image.
import model_manager.identity_store as store             # noqa: E402
import model_manager.send_plan as sp                       # noqa: E402
sp._ask_civitai = lambda kind, value: None                 # a suite asks Civitai nothing
store.needs_check = lambda db_, path: None                 # read already, as stored
for path in (P1, P2):
    db.set_architecture(path, 'sd', 'SD1', False, False, '1234', file_type='Checkpoint')
host.installed_modules = lambda: {}
host.saved_modules = lambda preset: []
host.checkpoint_name = lambda path: {P1: 'model_v0.safetensors [1111]'}.get(path)
host.checkpoint_file = lambda name: {'model_v0.safetensors [1111]': P1}.get(name)
LORA = [p for p in facts['linked_paths'] if os.sep + 'Lora' + os.sep in p][0]
image = {'file_path': LORA, 'version_ids': str(IMAGE_VERSION), 'model_name': 'v3_checkpoint'}


def plan(**params):
    """A Civitai image's plan as its own route answered it until #302 removed the route."""
    from model_manager import send
    p = {**image, **params}
    return json.loads(json.dumps(send.civitai_plan(
        db, p.get('file_path', ''), p.get('base_model', ''), p.get('version_ids', ''), p.get('hashes', ''),
        p.get('model_name', ''), p.get('vae', ''), list(p.get('module') or []), p.get('use_checkpoint') or '',
        None, p.get('image_model'))))


body = plan(use_checkpoint='model_v0.safetensors [1111]', image_model=MODEL)
check('use_checkpoint: the checkpoint is the very file picked; the answer names it, another version of the model',
      (body.get('checkpoint'), body.get('instead'), body.get('pick'), body.get('other_model'),
       body.get('checkpoint_problem')),
      ('model_v0.safetensors [1111]', os.path.basename(P1), 'version', False, None))
body = plan(use_checkpoint='model_v0.safetensors [1111]')
check('the image\'s model not known to the page: the pick counts as another model\'s',
      (body.get('pick'), body.get('other_model')), ('model', True))
check('    and its file of another name than the image gives: nothing said of a name', body.get('same_name'), None)
# The file of the name the image gives its checkpoint, Civitai knowing neither
# its version nor its hash (#453): still another model's, as nothing proves it the
# image's, but said to be of the image's name.
P1_NAME = os.path.splitext(os.path.basename(P1))[0]
body = plan(use_checkpoint='model_v0.safetensors [1111]', version_ids='', hashes='0123456789', model_name=P1_NAME)
check('453. a pick of the file of the image\'s name, its model not known: another model\'s, said of the name',
      (body.get('pick'), body.get('other_model'), body.get('same_name')), ('model', True, True))
check('    the name with its folder and in another case: the same',
      plan(use_checkpoint='model_v0.safetensors [1111]', version_ids='', hashes='0123456789',
           model_name='SDXL\\' + P1_NAME.upper()).get('same_name'), True)
check('    the image\'s model known, another model\'s file of that name: another model\'s, nothing said of a name',
      [plan(use_checkpoint='model_v0.safetensors [1111]', version_ids='', hashes='0123456789', model_name=P1_NAME,
            image_model=999999).get(k) for k in ('pick', 'same_name')], ['model', None])
check('    another version of the image\'s model, of that name: that, nothing said of a name',
      [plan(use_checkpoint='model_v0.safetensors [1111]', image_model=MODEL, model_name=P1_NAME).get(k)
       for k in ('pick', 'same_name')], ['version', None])
# What the loader is told of the same picks (#377: Hires fix's checkpoint and
# the refiner left out for another model's), read from what the page sends
# with the source rather than from the plan's answer.
from model_manager import send                           # noqa: E402
SOURCE = {'kind': 'civitai', 'use_checkpoint': 'model_v0.safetensors [1111]', 'version_ids': str(IMAGE_VERSION),
          'hashes': ''}
check('the loader: another version of the image\'s model is not another model\'s',
      send._other_model(db, {**SOURCE, 'image_model': MODEL}), False)
check('    the image\'s model not known to the page: another model\'s',
      send._other_model(db, SOURCE), True)
check('    no pick, a pick Forge no longer lists, no such generation: not another model\'s',
      [send._other_model(db, s) for s in ({'kind': 'civitai'}, {**SOURCE, 'use_checkpoint': 'gone.safetensors [0000]'},
                                          {'kind': 'generation', 'generation': 999999, 'use_checkpoint': SOURCE['use_checkpoint']})],
      [False, False, False])
check('    the kind it reads, as the plan names it',
      [send._source_pick_kind(db, {**SOURCE, 'image_model': MODEL}), send._source_pick_kind(db, SOURCE),
       send._source_pick_kind(db, {'kind': 'civitai'})],
      ['version', 'model', None])
check('a name Forge no longer lists: the stop, as for the image\'s own',
      plan(use_checkpoint='gone.safetensors [0000]').get('checkpoint_problem'),
      {'reason': 'missing', 'name': 'gone.safetensors [0000]'})
body = plan()
check('without it: the image\'s own checkpoint, missing, as before, and nothing said instead',
      (body.get('checkpoint_problem'), 'instead' in body), ({'reason': 'missing', 'name': 'v3_checkpoint'}, False))
check('and an empty use_checkpoint answers exactly as none', plan(use_checkpoint=''), plan())
# A version holding an fp32 and an fp16 (#233): the very file picked, though
# Forge lists the version's other file first - a version id could not say.
P1_FP16 = os.path.join(os.path.dirname(P1), 'model_v0_fp16.safetensors')
raw.execute("INSERT INTO files (file_path, file_name, version_id, file_type) VALUES (?, ?, ?, 'Checkpoint')",
            (P1_FP16, os.path.basename(P1_FP16), V1))
raw.commit()
db.set_architecture(P1_FP16, 'sd', 'SD1', False, False, '1234', file_type='Checkpoint')
host.checkpoint_name = lambda path: {P1: 'model_v0.safetensors [1111]', P1_FP16: 'model_v0_fp16.safetensors [2222]'}.get(path)
host.checkpoint_file = lambda name: {'model_v0.safetensors [1111]': P1,
                                     'model_v0_fp16.safetensors [2222]': P1_FP16}.get(name)
body = plan(use_checkpoint='model_v0_fp16.safetensors [2222]', image_model=MODEL)
check('7. an fp16 picked where its version also has an fp32 Forge lists first: the fp16 itself',
      (body.get('checkpoint'), body.get('instead')), ('model_v0_fp16.safetensors [2222]', os.path.basename(P1_FP16)))

# The image's checkpoint, missing, may be a file the library holds under
# another Civitai model - one checkpoint uploaded twice (#304). The Resources
# dialog's answer about the missing version names it, matched by the file's
# own hash, never its name.
SHA = 'AB' * 32
raw.execute("UPDATE files SET file_hashes = ? WHERE file_path = ?", (json.dumps({'sha256': SHA, 'autov2': SHA[:10]}), P1))
raw.commit()
REUPLOAD, ITS_VERSION = 777001, 777002


class Civitai(object):
    def __init__(self, hashes, name='reupload.safetensors'):
        self.hashes, self.name = hashes, name

    def get_models_by_ids(self, ids, nsfw=True):
        return {REUPLOAD: {'type': 'Checkpoint', 'name': 'A re-upload', 'modelVersions': [
            {'id': ITS_VERSION, 'name': 'v1.0', 'files': [{'name': self.name, 'primary': True, 'type': 'Model',
                                                          'hashes': self.hashes}]}]}}

    # The client's own, over the answers above (#262).
    get_models_or_gone = CivitaiClient.get_models_or_gone

    def get_model(self, model_id):
        return None


def missing(hashes, name='reupload.safetensors'):
    resources._MISSING_FILES.clear()
    answer = resources.missing_files(db, [{'version_id': ITS_VERSION, 'model_id': REUPLOAD}], [],
                                     lambda: Civitai(hashes, name))
    return (answer['versions'].get(str(ITS_VERSION)) or {}).get('same_file')


same = missing({'SHA256': SHA})
check('the same SHA-256: the library\'s version and file named, as the dialog\'s Send uses it',
      [(same or {}).get('version_id'), (same or {}).get('file_name')], [V1, os.path.basename(P1)])
check('Civitai giving no SHA-256: its AutoV2', (missing({'AutoV2': SHA[:10]}) or {}).get('version_id'), V1)
check('another hash, the same file name: not the same file', missing({'SHA256': 'CD' * 32}, os.path.basename(P1)), None)
held = dirs.held_here
dirs.held_here = lambda path: False
check('the same file, but not held here: nothing to send with', missing({'SHA256': SHA}), None)
dirs.held_here = held


class CivitaiOwn(Civitai):
    """Civitai's answer for the library's own version, V1, whose file is P1."""
    def get_models_by_ids(self, ids, nsfw=True):
        return {MODEL: {'type': 'Checkpoint', 'name': 'The model', 'modelVersions': [
            {'id': V1, 'name': 'v1', 'files': [{'name': os.path.basename(P1), 'primary': True, 'type': 'Model',
                                               'hashes': {'SHA256': SHA}}]}]}}


# Seen live on 7870 (#377): the image's own version, held, came back as "the
# same file", and the list tagged the image's own file "Same file" too.
resources._MISSING_FILES.clear()
answer = resources.missing_files(db, [{'version_id': V1, 'model_id': MODEL}], [], lambda: CivitaiOwn({'SHA256': SHA}))
check('the version asked about, held: its own file, not the same file under another model',
      (answer['versions'].get(str(V1)) or {}).get('same_file'), None)

# Picked from the list's "Same file" (#377): the image names that version
# alone, no hash. It is the image's very file, so its VAE and text encoders
# go with it, and the notice says the same file - it was sent as another
# model's pick, the image's modules dropped.
missing({'SHA256': SHA})
body = plan(version_ids=str(ITS_VERSION), use_checkpoint='model_v0.safetensors [1111]', image_model=REUPLOAD)
check('a "Same file" pick, the image named by its version alone: the same file, not another model\'s',
      (body.get('pick'), body.get('other_model')), ('same', False))
resources._MISSING_FILES.clear()
body = plan(version_ids=str(ITS_VERSION), use_checkpoint='model_v0.safetensors [1111]', image_model=REUPLOAD)
check('    Civitai\'s hash for the version not asked: another model\'s, as it cannot be told',
      (body.get('pick'), body.get('other_model')), ('model', True))

# The family a checkpoint's row names (#439): the library's own checkpoint file
# of the version - what puts it under its tab - else the base model's.
FAMILY_MODEL, LACKED, UNMAPPED, NO_BASE, GONE_VERSION = 778001, 778002, 778003, 778004, 778005
GONE_MODEL, GONE_MODELS_VERSION = 778006, 778007
MIXED, ENCODER_ONLY, NO_PRESET, OTHER = 778008, 778009, 778010, 778011
BASES = {LACKED: 'Pony', UNMAPPED: 'HiDream', NO_BASE: None, MIXED: 'SD 1.5', ENCODER_ONLY: 'Illustrious',
         NO_PRESET: 'SDXL 1.0', OTHER: 'Other'}


class Families(Civitai):
    def __init__(self):
        pass

    def get_models_by_ids(self, ids, nsfw=True):
        return {FAMILY_MODEL: {'type': 'Checkpoint', 'name': 'Families', 'modelVersions': [
            {'id': v, 'name': 'v', 'baseModel': base, 'files': []} for v, base in BASES.items()]}}


def hold(version_id, name, file_type, preset):
    path = os.path.join(os.path.dirname(P1), name)
    raw.execute("INSERT OR IGNORE INTO versions (id, model_id) VALUES (?, ?)", (version_id, FAMILY_MODEL))
    raw.execute("INSERT INTO files (file_path, file_name, version_id, file_type, architecture, architecture_checked) "
                "VALUES (?, ?, ?, ?, ?, '1234')", (path, name, version_id, file_type, preset))
    raw.commit()


def family(version_id, model_id=FAMILY_MODEL):
    answer = resources.missing_files(db, [{'version_id': version_id, 'model_id': model_id}], [], Families)
    found = answer['versions'].get(str(version_id))
    return found.get('family', 'none') if found else 'no answer'


resources._MISSING_FILES.clear()
check('the family of one the library lacks: its base model\'s', family(LACKED), 'xl')
try:
    answer = resources.missing_files(db, [{'version_id': 10 ** 21, 'model_id': FAMILY_MODEL},
                                          {'version_id': LACKED, 'model_id': FAMILY_MODEL}], [], Families)
except OverflowError:
    answer = {'versions': {}}
check('    beside a version id no database can hold: answered all the same',
      answer['versions'].get(str(LACKED), {}).get('family'), 'xl')
check('    none where no preset is for its base model, or Civitai gives none',
      [family(UNMAPPED), family(NO_BASE), family(GONE_VERSION), family(GONE_MODELS_VERSION, GONE_MODEL)], ['none'] * 4)
hold(LACKED, 'a_lacked.safetensors', 'Checkpoint', 'sd')
check('    once it is in the library, its file\'s, though Civitai\'s answer is the one remembered', family(LACKED), 'sd')
hold(OTHER, 'a_other.safetensors', 'Checkpoint', 'sd')
check('    its file\'s where the base model says nothing', family(OTHER), 'sd')
hold(NO_PRESET, 'a_unknown.safetensors', 'Checkpoint', None)
check('    none where its file was read and no preset found, whatever the base model', family(NO_PRESET), 'none')
hold(MIXED, 'a_encoder.safetensors', 'Text Encoder', 'flux')
hold(MIXED, 'a_mixed.safetensors', 'Checkpoint', 'xl')
check('    a version holding a text encoder and a checkpoint: the checkpoint\'s', family(MIXED), 'xl')
hold(ENCODER_ONLY, 'a_encoder_only.safetensors', 'Text Encoder', 'flux')
check('    held as a text encoder alone: its base model\'s', family(ENCODER_ONLY), 'xl')
hold(GONE_VERSION, 'a_gone.safetensors', 'Checkpoint', 'xl')
hold(GONE_MODELS_VERSION, 'a_gone_model.safetensors', 'Checkpoint', 'sd')
check('    a deleted version and a deleted model, in the library: their files\'',
      [family(GONE_VERSION), family(GONE_MODELS_VERSION, GONE_MODEL)], ['xl', 'sd'])

print('\n'.join('FAIL ' + f for f in fails) if fails else 'All checks passed.')
sys.exit(1 if fails else 0)
