"""
Which local file each of an image's resources is - for the chips a send puts
under the prompts, which toggle <lora:...> tags and embedding words.

An image names its resources by Civitai version id (civitaiResources) and by
hash (the infotext's resources). The Resources dialog already turns hashes
into version ids, but not into the file on disk, and it may ask Civitai. The
chips need the file - its stem is what Forge knows it by in a prompt - and
must answer from the library alone, per resource.
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                       # noqa: E402

webui_stub.install()

try:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
except ImportError:
    print('fastapi is not installed; run this with the WebUI\'s python')
    sys.exit(0)

import fixtures                                          # noqa: E402
import model_manager.db.database as dbmod                # noqa: E402
from model_manager.api import setup_api                  # noqa: E402

WORK = os.path.join(TESTS, 'work', 'image_resources')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, facts = fixtures.build(WORK)
dbmod._db_instance = db
app = FastAPI()
setup_api(app)
client = TestClient(app)


def ask(**params):
    r = client.get('/model-manager/image-resources', params=params)
    return r.status_code, r.json()


path_a, path_b = facts['linked_paths'][0], facts['linked_paths'][1]
id_a, id_b = facts['version_ids'][0], facts['version_ids'][1]
db.set_architecture(path_b, None, None, False, False, '1', file_type='LoCon')
stem = lambda p: os.path.splitext(os.path.basename(p))[0]

status, body = ask(version_ids='%d' % id_a)
check('1. a version id this library has gives its file, by the name Forge uses',
      (status, body['versions'].get(str(id_a), {}).get('file_stem')), (200, stem(path_a)))
check('   and its version id back', body['versions'][str(id_a)]['version_id'], id_a)

autov2 = ('%010x' % id_b).upper()
status, body = ask(hashes=autov2)
check('2. a hash gives its file, keyed by the hash in lower case',
      body['hashes'].get(autov2.lower(), {}).get('file_stem'), stem(path_b))
check('   with what the file is, read from the file', body['hashes'][autov2.lower()]['file_type'], 'LoCon')
check('   any hash stored for it answers - SHA256 too',
      ask(hashes=('%064x' % id_b))[1]['hashes'].get('%064x' % id_b, {}).get('file_stem'), stem(path_b))

status, body = ask(version_ids='%d,999999' % id_a, hashes='%s,ffffffffff' % autov2)
check('3. each resource is answered separately, and the unknown ones left out',
      (sorted(body['versions']), sorted(body['hashes'])), ([str(id_a)], [autov2.lower()]))

status, body = ask()
check('4. nothing asked, nothing answered', (status, body['versions'], body['hashes']), (200, {}, {}))
check('   junk in the lists is ignored, not an error',
      ask(version_ids='abc, ,%d' % id_a, hashes=' , ')[0], 200)

# ------------------------------------------------------------- by the file's name
# A file Scan Disk added, that no sync has identified, has neither a Civitai
# id nor a stored hash: Ghibli_v6.safetensors, in one library, which an image
# named as "Ghibli_v6", hash 58549cc3d3 - and every chip said it was missing.
# The name finds it, if the file's own hash is the image's.
import hashlib, json                                        # noqa: E402

local = facts['local_only_paths'][0]
autov2_local = hashlib.sha256(open(local, 'rb').read()).hexdigest()[:10]
named = lambda *entries: json.dumps([{'name': n, 'hash': h} for n, h in entries])

body = ask(names=named((stem(local), autov2_local)))[1]
check('5. a file no id or hash finds is found by its name, when its hash is the image\'s',
      body['names'].get(stem(local).lower(), {}).get('file_stem'), stem(local))
check('   the name matched whatever its case', ask(names=named((stem(local).upper(), autov2_local)))[1]['names']
      .get(stem(local).lower(), {}).get('file_stem'), stem(local))
check('6. but not when the image\'s hash is another file\'s: only a name in common',
      ask(names=named((stem(local), 'ffffffffff')))[1]['names'], {})
check('7. with no hash from the image, a name one file has is enough - as for Forge\'s <lora:name>',
      ask(names=named((stem(local), '')))[1]['names'].get(stem(local).lower(), {}).get('file_stem'), stem(local))
check('8. a hash that found its file already needs no name',
      ask(hashes=autov2, names=named((stem(path_b), autov2)))[1]['names'], {})
db.set_architecture(local, None, None, False, False, '1', file_type='Checkpoint')
check('9. only a LoRA, an embedding, or a file not yet read is taken by name - what a chip is for',
      ask(names=named((stem(local), autov2_local)))[1]['names'], {})

# Several files with one name: epi_noiseoffset2.safetensors and .pt. An image
# naming it without a hash found neither - two files had the name - and its
# chip said it was missing with the files right there. Forge loads one of them
# for <lora:epi_noiseoffset2>: the last its walk of the LoRA folders reaches,
# folders and files in natural order. That one is taken.
lora_dir = os.path.join(WORK, 'models', 'Lora')
os.makedirs(os.path.join(lora_dir, 'zz later'), exist_ok=True)


def lora_file(name, version_id):
    path = os.path.join(lora_dir, name)
    with open(path, 'wb') as f:
        f.write(b'lora')
    db.upsert_version({'id': version_id, 'model_id': 77000, 'file_path': path,
                       'file_name': os.path.basename(name), 'file_size': 4,
                       'file_extension': os.path.splitext(name)[1],
                       'has_civitai_data': True, 'nsfw_level': 1})
    db.set_architecture(path, None, None, False, False, '1', file_type='LORA')
    return path


lora_file('noiseoffset.safetensors', 77001)
lora_file('noiseoffset.pt', 77002)
lora_file('noiseoffset_2.safetensors', 77003)
found = lambda name: ask(names=named((name, '')))[1]['names'].get(name.lower(), {}).get('version_id')
check('10. with no hash, of several files with the name the one Forge loads is taken: '
      'the .safetensors, which its walk reaches after the .pt', found('noiseoffset'), 77001)
check('11. only the whole name matches, as in Forge: noiseoffset_2 is another name',
      found('noiseoffset_2'), 77003)
check('    and a part of one matches nothing', found('noise'), None)
lora_file(os.path.join('zz later', 'noiseoffset.safetensors'), 77004)
check('12. across folders, the one in the folder Forge reaches last', found('noiseoffset'), 77004)

# ------------------------------------------------- embeddings (#179)
# A prompt can name an embedding no resource lists, as a word: the answer
# lists every embedding this WebUI loads, for the page to look for each. Forge
# loads them from its embeddings folder alone; any folder counted, so the
# other WebUI's embedding read as in the library.
from modules import shared                                  # noqa: E402  (webui_stub's)
emb_dir = os.path.join(WORK, 'embeddings')
os.makedirs(emb_dir, exist_ok=True)


def embedding_file(path, version_id, kind):
    with open(path, 'wb') as f:
        f.write(b'emb')
    db.upsert_version({'id': version_id, 'model_id': 78000 + version_id, 'file_path': path,
                       'file_name': os.path.basename(path), 'file_size': 3,
                       'file_extension': os.path.splitext(path)[1],
                       'has_civitai_data': True, 'nsfw_level': 1})
    db.set_architecture(path, kind, None, False, False, '1', file_type='TextualInversion')
    return path


here = embedding_file(os.path.join(emb_dir, 'easynegative.pt'), 79001, 'sd')
there = embedding_file(os.path.join(lora_dir, 'stray_embedding.pt'), 79002, 'xl')
shared.cmd_opts.embeddings_dir = emb_dir
listed = {e['file_stem']: e for e in ask()[1].get('embeddings', [])}
check('13. the answer lists the embeddings in this WebUI\'s embeddings folder, each with its kind',
      (listed.get('easynegative', {}).get('architecture'), listed.get('easynegative', {}).get('version_id')),
      ('sd', 79001))
check('14. not one in another folder, which Forge never loads', 'stray_embedding' in listed, False)
check('15. nor is one there found for a resource by its version: the chip says it is missing',
      (sorted(ask(version_ids='79001,79002')[1]['versions'])), ['79001'])
shared.cmd_opts.embeddings_dir = None
check('16. with the embeddings folder not known - outside a WebUI - every one counts',
      sorted(e['file_stem'] for e in ask()[1].get('embeddings', [])), ['easynegative', 'stray_embedding'])

# ------------------------------------- Installed means held here (#377)
# A checkpoint, a VAE: Installed in the Resources dialog only where this
# WebUI holds the file - on disk, in a folder it loads (model_dirs.held_here).
# The other WebUI's copy, sharing the database, read Installed with no
# Download while Send said this WebUI could not load it; so did a file gone.
paths_module = sys.modules['modules.paths']
paths_module.models_path = facts['models_dir']


def held_file(path, version_id, file_type, on_disk=True):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if on_disk:
        with open(path, 'wb') as f:
            f.write(b'model')
    db.upsert_version({'id': version_id, 'model_id': 81000 + version_id, 'file_path': path,
                       'file_name': os.path.basename(path), 'file_size': 5,
                       'file_extension': os.path.splitext(path)[1], 'has_civitai_data': True, 'nsfw_level': 1})
    db.set_architecture(path, 'xl' if file_type == 'Checkpoint' else None, None, False, False, '1', file_type=file_type)


other_webui = os.path.join(WORK, 'other_webui', 'models')
held_file(os.path.join(facts['models_dir'], 'Stable-diffusion', 'mine.safetensors'), 80001, 'Checkpoint')
held_file(os.path.join(other_webui, 'Stable-diffusion', 'theirs.safetensors'), 80002, 'Checkpoint')
held_file(os.path.join(facts['models_dir'], 'VAE', 'mine_vae.safetensors'), 80003, 'VAE')
held_file(os.path.join(other_webui, 'VAE', 'their_vae.safetensors'), 80004, 'VAE')
held_file(os.path.join(facts['models_dir'], 'Stable-diffusion', 'deleted.safetensors'), 80005, 'Checkpoint', on_disk=False)
check('17. a checkpoint and a VAE held here are Installed; the other WebUI\'s, and one gone from disk, are not',
      sorted(ask(version_ids='80001,80002,80003,80004,80005')[1]['versions']), ['80001', '80003'])

# ------------------------------- what the Model Manager lists (#268)
# The Resources dialog's MM opens the library's own copy in the Model Manager:
# offered for any file on record - the other WebUI's, one gone from disk - as
# the Model Manager lists those too, by the ids asked about alone.
listed_of = lambda **params: ask(**params)[1].get('listed')
check('18. a version on record is listed with its model; one that is not, and its model, are left out',
      listed_of(version_ids='77001,999999', model_ids='77000,999'), {'versions': [77001], 'models': [77000]})
check('19. a model on record in another version alone: the model, not the version',
      listed_of(version_ids='88888', model_ids='77000'), {'versions': [], 'models': [77000]})
check('20. the other WebUI\'s file, and one gone from disk: listed, though not Installed',
      (listed_of(version_ids='80002,80005', model_ids='161002,161005'), ask(version_ids='80002,80005')[1]['versions']),
      ({'versions': [80002, 80005], 'models': [161002, 161005]}, {}))
check('21. an image naming no model id (0): the version, and no model it did not ask about',
      listed_of(version_ids='77001', model_ids='0'), {'versions': [77001], 'models': []})
check('22. nothing on record: both empty', listed_of(version_ids='999999', model_ids='999'), {'versions': [], 'models': []})
check('23. no model ids sent, the chips\' request: nothing said of it, the rest as before',
      ('listed' in ask(version_ids='77001')[1], sorted(ask(version_ids='77001')[1]['versions'])), (False, ['77001']))
paths_module.models_path = ''

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
