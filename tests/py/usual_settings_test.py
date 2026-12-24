"""
What a checkpoint picked in the Resources dialog is usually run with (#378):
`usual_settings.usual()` and its route, `GET /model-manager/send/usual`.

The user's own generations with the pick answer when 5 or more record
settings, while the Generations tab is on; else its version's stored Civitai
images - naming it, or in its gallery and naming no checkpoint - when 5 or
more do. Each setting's most used value, with
its count out of the uses that record one, split by Send's own rule and
matched to this WebUI's lists; a fifth row, Distilled CFG Scale or Shift,
where the pick's UI preset takes one. Counted from the settings rows each
image and generation keeps (v48), through the indexes that find a
checkpoint's images, never another image's record.
"""
import os
import sys
import types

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
import model_manager.forge_host as host                  # noqa: E402
import model_manager.identity_store as store             # noqa: E402
import model_manager.send as send                        # noqa: E402
import model_manager.send_plan as sp                     # noqa: E402
import model_manager.tabs as tabs                        # noqa: E402
import model_manager.api.common as common                # noqa: E402
from model_manager.api import setup_api                  # noqa: E402

WORK = os.path.join(TESTS, 'work', 'usual_settings')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


# Looked up, not imported: on the code before #378 its checks fail, rather than the suite.
try:
    import model_manager.usual_settings as us
except ImportError:
    us = types.SimpleNamespace(usual=lambda *a: {}, most_used=lambda *a: None)


db, facts = fixtures.build(WORK)
dbmod._db_instance = db
raw = db._get_connection()
SD = facts['models_dir']
path_of = {os.path.basename(p): p for p in facts['linked_paths']}
A = path_of['model_1003_v0.safetensors']             # version 2005
B = path_of['model_1004_v0.safetensors']             # version 2006
C = path_of['model_1005_v0.safetensors']             # version 2007
D = path_of['model_1006_v0.safetensors']             # version 2008
F = path_of['model_1002_v0.safetensors']             # version 2003: Flux
G = path_of['model_1002_v1.safetensors']             # version 2004: Z-Image
X = path_of['model_1001_v0.safetensors']             # version 2001: SDXL
H = path_of['model_1001_v1.safetensors']             # version 2002: Flux, from Civitai
# A second file of D's version, in a folder only the other WebUI is given,
# spelt in the library in a case of its own; a file Civitai does not know;
# another file of A's version.
D2 = os.path.join(facts['directory'], 'Other', 'Models', 'Stable-diffusion', 'Model_1006_FP16.safetensors')
E = os.path.join(SD, 'Stable-diffusion', 'merged_at_home.safetensors')
A2 = os.path.join(SD, 'Stable-diffusion', 'model_1003_v0_fp16.safetensors')
# A file no sync has read: no architecture.
E2 = os.path.join(SD, 'Stable-diffusion', 'just_copied_in.safetensors')
raw.executemany("INSERT INTO files (file_path, file_name, version_id) VALUES (?, ?, ?)",
                [(D2, os.path.basename(D2), 2008), (E, os.path.basename(E), None), (A2, os.path.basename(A2), 2005),
                 (E2, os.path.basename(E2), None)])
raw.execute("UPDATE files SET file_type = 'Checkpoint'")
raw.commit()

PICKS = {'ck_a': A, 'ck_a2': A2, 'ck_b': B, 'ck_c': C, 'ck_d': D.upper(), 'ck_e': E, 'ck_f': F, 'ck_g': G,
         'ck_x': X, 'ck_h': H, 'ck_e2': E2}
host.checkpoint_file = lambda name: PICKS.get(name)
host.checkpoint_name = lambda path: next((n for n, p in PICKS.items() if p.lower() == str(path).lower()), None)
sp._ask_civitai = lambda kind, value: None                 # a suite asks Civitai nothing
store.needs_check = lambda db_, path: None                 # read already, as stored
# An ask reads no file: a file's header read would show here.
files_read = []
real_record_architecture = sp.record_architecture
sp.record_architecture = lambda db_, path, *a, **k: files_read.append(path)
PRESETS = {A: 'sd', B: None, C: 'sd', D: 'sd', E: 'sd', F: 'flux', G: 'zit', X: 'xl', H: 'flux'}
for path, preset in PRESETS.items():
    if preset:
        db.set_architecture(path, preset, 'Model', False, False, '1234', file_type='Checkpoint')

SAMPLERS = [('Euler', ['k_euler', 'euler']), ('Euler a', ['k_euler_a', 'euler_ancestral']),
            ('DPM++ 2M', ['k_dpmpp_2m', 'dpmpp_2m'])]
SCHEDULERS = [('Karras', ['karras']), ('Simple', ['simple']), ('SGM Uniform', ['sgm_uniform'])]
real_forge_lists = send.forge_lists
send.forge_lists = lambda: (SAMPLERS, SCHEDULERS)

# Neo's presets module, as forge_host_test stands it in.
presets = types.ModuleType('modules_forge.presets')
presets.use_distill = lambda arch: arch in ('flux',)
presets.use_shift = lambda arch: arch in ('xl', 'lumina', 'zit', 'wan', 'anima', 'ernie', 'pid', 'krea', 'moss')
sys.modules['modules_forge.presets'] = presets
host.is_neo = lambda: True

generations_on = [True]
real_on = tabs.on
tabs.on = lambda area: generations_on[0] if area == 'generations' else real_on(area)

# The image sent: a Civitai image whose checkpoint is of another model, which
# the library lacks.
OTHER_MODEL = {'kind': 'civitai', 'image': 7001, 'version_ids': '2999', 'image_model': 999}
db.store_images(2999, page=1, images=[{
    'id': 7001, 'url': 'https://example.invalid/7001.jpeg', 'nsfwLevel': 1, 'modelVersionIds': [2999],
    'meta': {'prompt': 'the image sent', 'sampler': 'Euler a', 'Schedule type': 'Simple', 'steps': 28,
             'cfgScale': 4.5, 'Denoising strength': 0.4, 'Hires upscale': 1.5,
             'civitaiResources': [{'type': 'checkpoint', 'modelVersionId': 2999}]}}])

made = [0]


def line(sampler=None, schedule=None, steps=None, cfg=None, more=''):
    fields = [('Steps', steps), ('Sampler', sampler), ('Schedule type', schedule), ('CFG scale', cfg)]
    return 'a prompt\nNegative prompt: bad\n' + ', '.join(
        ['%s: %s' % (k, v) for k, v in fields if v is not None] + ['Seed: 1', 'Size: 512x512'] +
        ([more] if more else []))


def generation(checkpoint, text, images=1, own=None, meta=None, **paths):
    """A generation as the recorder hands it to the writer: `own` its own
    text where it differs from its images', `paths` its Hires fix checkpoint
    or refiner."""
    made[0] += 1
    g = {'created_at': '2026-01-01T00:%02d:%02d' % divmod(made[0], 60), 'mode': 'txt2img', 'image_count': images,
         'checkpoint_path': checkpoint, 'infotext': text if own is None else own, **paths}
    rows = [{'position': n, 'path': os.path.join(WORK, 'out', '%d-%d.png' % (made[0], n)), 'meta': meta or {},
             'prompt_nsfw_level': 1, **({'infotext': text} if text is not None else {})} for n in range(images)]
    return g, rows, [[] for _ in rows]


def record(*made_):
    return db.record_generations(list(made_))


def civitai(version, metas, first_id, gallery=None):
    """Civitai images naming `version` as their checkpoint, stored in its gallery."""
    db.store_images(gallery or version, page=1, images=[{
        'id': first_id + n, 'url': 'https://example.invalid/%d.jpeg' % (first_id + n), 'nsfwLevel': 1,
        'modelVersionIds': [version],
        'meta': {'prompt': 'a stored image', **meta,
                 'civitaiResources': meta.get('civitaiResources') or [{'type': 'checkpoint', 'modelVersionId': version}]}}
        for n, meta in enumerate(metas)])


def usual(name, source=None):
    return us.usual(db, name, source or OTHER_MODEL)


def row(answer, key):
    """One setting of an answer; {} where it has none, so a break fails a check rather than the suite."""
    return next((r for r in answer.get('settings') or [] if r.get('key') == key), {})


def top(answer, key):
    r = row(answer, key)
    return (r.get('value'), r.get('count'), r.get('of'))


# ------------------------------------------------ 1. each setting's most used
ids_a = record(generation(A, line('DPM++ 2M', 'Karras', 20, 7), images=4),
               generation(A, line('DPM++ 2M', 'Karras', 20, '7.0')),
               generation(A, line('DPM++ 2M', None, 30, 7)),
               generation(A, line('Euler a', 'Karras', 20, 5)),
               generation(A, line('Euler a', None, 30, 5)),
               generation(A, line('DPM++ 2M', 'Karras', 0, 0)))
a = usual('ck_a')
check('1. six generations, one a batch of four: the source is yours, each counted once',
      (a.get('applies'), a.get('source'), a.get('uses')), (True, 'yours', 6))
check('   the sampler most used, with its count of those recording one', top(a, 'sampler'), ('DPM++ 2M', 4, 6))
check('   steps and CFG by their most used value, not a median', (top(a, 'steps'), top(a, 'cfg')),
      ((20, 3, 5), (7, 3, 5)))
first_batch = db.get_generation(ids_a[0])
db.delete_generation_image(first_batch['images'][-1]['id'])
check('   one of the batch\'s images deleted: the same answer', top(usual('ck_a'), 'sampler'), ('DPM++ 2M', 4, 6))

# ---------------------------------------------------- 3. what counts, and how
check('3. a generation with no schedule type counts in the sampler\'s row alone; under 5 is thin',
      (top(a, 'schedule_type'), row(a, 'schedule_type').get('thin'), row(a, 'sampler').get('thin')),
      (('Karras', 4, 4), True, False))
check('   CFG 7 and 7.0 one value, shown 7', (row(a, 'cfg').get('value'), type(row(a, 'cfg').get('value'))), (7, int))
check('   a steps or CFG of 0 is not recorded: of 5, not 6', (row(a, 'steps').get('of'), row(a, 'cfg').get('of')),
      (5, 5))
check('   an SD 1.x pick: the four, no fifth', ([r.get('key') for r in a.get('settings') or []], a.get('extra')),
      (['sampler', 'schedule_type', 'steps', 'cfg'], None))
check('   the image\'s own values beside, by the same readings, and that it had Hires fix',
      a.get('image'), {'sampler': 'Euler a', 'schedule_type': 'Simple', 'steps': 28, 'cfg': 4.5,
                       'distilled_cfg': None, 'shift': None, 'hires': True})

# ------------------------------------------------------- 2. which source
EULER = line('Euler', 'Simple', 25, 4)
record(generation(B, EULER), generation(B, EULER),
       # Recording none of the settings counted: no use of them.
       generation(B, line(more='Clip skip: 2')),
       # By what Sync images read from its file name, with no text at all.
       generation(B, None, meta={'Sampler': 'Euler', 'Steps': '25', 'CFG scale': '4'}),
       # Its own text empty, its image's not.
       generation(B, EULER, own=''))
civitai(2006, [{'sampler': 'DPM++ 2M Karras', 'steps': 30, 'cfgScale': 6}] * 30, 8001)
b = usual('ck_b')
check('2. 4 of your generations and 30 Civitai images: Civitai answers, and says so',
      (b.get('source'), b.get('uses'), top(b, 'sampler'), top(b, 'cfg')), ('civitai', 30, ('DPM++ 2M', 30, 30), (6, 30, 30)))
record(generation(B, EULER))
b = usual('ck_b')
check('   at 5, yours answer - one by its file name, one by its image\'s text among them',
      (b.get('source'), b.get('uses'), top(b, 'sampler'), top(b, 'steps'), top(b, 'cfg')),
      ('yours', 5, ('Euler', 5, 5), (25, 5, 5), (4, 5, 5)))
generations_on[0] = False
check('   the Generations tab off: Civitai answers, whatever yours hold', usual('ck_b').get('source'), 'civitai')
generations_on[0] = True

# ------------------------------------------- 4. Send's split, and 7. missing
def civitai_round(metas, first_id):
    db.clear_version_images(2007)
    civitai(2007, metas, first_id)
    c = usual('ck_c')
    return top(c, 'sampler')[0], top(c, 'schedule_type')[0], row(c, 'sampler').get('missing'), \
        row(c, 'schedule_type').get('missing')


check('4. DPM++ 2M Karras with no schedule type: DPM++ 2M and Karras',
      civitai_round([{'sampler': 'DPM++ 2M Karras'}] * 5, 9101), ('DPM++ 2M', 'Karras', False, False))
check('   Euler a_simple: Euler a and Simple', civitai_round([{'sampler': 'Euler a_simple'}] * 5, 9111),
      ('Euler a', 'Simple', False, False))
check('   Undefined: Euler, as both WebUIs paste it', civitai_round([{'sampler': 'Undefined'}] * 5, 9121),
      ('Euler', None, False, False))
check('   ComfyUI\'s lowercase scheduler: by its name in Forge\'s list',
      civitai_round([{'sampler': 'euler', 'scheduler': 'karras'}] * 5, 9131), ('Euler', 'Karras', False, False))
check('   Schedule type Automatic: kept, and never missing',
      civitai_round([{'sampler': 'Euler', 'Schedule type': 'Automatic'}] * 5, 9141),
      ('Euler', 'Automatic', False, False))
check('   ComfyUI\'s lowercase scheduler this WebUI lists none of: by its name, missing - never dropped',
      civitai_round([{'sampler': 'euler', 'scheduler': 'bong_tangent'}] * 3 + [{'sampler': 'euler', 'scheduler': 'karras'}] * 2,
                    9135), ('Euler', 'bong_tangent', False, True))
check('7. a sampler and a schedule type this WebUI does not list: missing',
      civitai_round([{'sampler': 'Heun Plus', 'Schedule type': 'Bong Tangent'}] * 5, 9151),
      ('Heun Plus', 'Bong Tangent', True, True))

# ------------------------------------------------- 6. a tie, the newest wins
check('6. a tie goes to the newest use, in either order',
      [(us.most_used(rows) or {}).get('value') for rows in
       ([('Euler', 3, 10), ('DPM++ 2M', 3, 20)], [('DPM++ 2M', 3, 20), ('Euler', 3, 10)])], ['DPM++ 2M', 'DPM++ 2M'])
check('   through the database, asked twice',
      [civitai_round([{'sampler': 'Euler'}] * 3 + [{'sampler': 'DPM++ 2M'}] * 3, 9161)[0],
       civitai_round([{'sampler': 'DPM++ 2M'}] * 3 + [{'sampler': 'Euler'}] * 3, 9171)[0],
       civitai_round([{'sampler': 'DPM++ 2M'}] * 3 + [{'sampler': 'Euler'}] * 3, 9171)[0]],
      ['DPM++ 2M', 'Euler', 'Euler'])
check('   by each value\'s newest use, its uses in among the other\'s',
      civitai_round([{'sampler': s} for s in ('Euler', 'Euler', 'DPM++ 2M', 'DPM++ 2M', 'DPM++ 2M', 'Euler')], 9175)[0],
      'Euler')
record(*[generation(E2, line(s, 'Simple', 10, 2)) for s in ('Euler', 'Euler', 'DPM++ 2M', 'DPM++ 2M', 'DPM++ 2M', 'Euler')])
check('   and so for your generations', top(usual('ck_e2'), 'sampler'), ('Euler', 3, 6))

# ------------------------------------------- 5. which files and roles count
record(*[generation(D, line('Euler a', 'Karras', 24, 6)) for _ in range(3)],
       *[generation(D2, line('Euler a', 'Karras', 24, 6)) for _ in range(2)],
       generation(X, line('DPM++ 2M', 'Simple', 40, 3), hr_checkpoint_path=D),
       generation(X, line('DPM++ 2M', 'Simple', 40, 3), refiner_path=D))
d = usual('ck_d')
check('5. every file of the version counts, the other WebUI\'s in its own spelling, the pick in another case',
      (d.get('source'), d.get('uses'), top(d, 'sampler')), ('yours', 5, ('Euler a', 5, 5)))
check('   a generation using it as its Hires fix or refiner checkpoint does not', top(d, 'steps'), (24, 5, 5))
record(*[generation(E, line('Euler', 'Simple', 12, 2)) for _ in range(5)])
check('   a file Civitai does not know counts by its path', (usual('ck_e').get('source'), top(usual('ck_e'), 'steps')),
      ('yours', (12, 5, 5)))
# An image naming two checkpoints counts for each: version 2006's gallery, naming 2007 too.
db.clear_version_images(2007)
civitai(2007, [{'sampler': 'Euler'}] * 5, 9181)
civitai(2006, [{'sampler': 'Euler', 'civitaiResources': [{'type': 'checkpoint', 'modelVersionId': 2006},
                                                          {'type': 'checkpoint', 'modelVersionId': 2007}]},
                     # Listing one version twice, as two entries of a record can.
                     {'sampler': 'Euler', 'civitaiResources': [{'type': 'checkpoint', 'modelVersionId': 2007},
                                                               {'type': 'checkpoint', 'modelVersionId': 2007}]}], 9191)
generations_on[0] = False
check('   an image naming two checkpoints counts for each; one naming a version twice, once',
      (usual('ck_c').get('uses'), usual('ck_b').get('uses')), (7, 31))
generations_on[0] = True

# --------------------------------------------------- 8. when it applies
check('8. the image\'s own version, named alone: own, nothing else read',
      usual('ck_a', {'kind': 'civitai', 'image': 7001, 'version_ids': '2005'}), {'applies': False, 'kind': 'own'})
check('   another file of it picked - "Same version, other file" in the list: own to Send too',
      usual('ck_a2', {'kind': 'civitai', 'image': 7001, 'version_ids': '2005'}).get('applies'), False)
check('   a pick Forge no longer lists: none', usual('gone', OTHER_MODEL).get('applies'), False)
real_kind = send._source_pick_kind
kinds = {}
for kind in ('own', 'same', 'file', 'version', 'model'):
    send._source_pick_kind = lambda db_, source, kind=kind: kind
    kinds[kind] = usual('ck_a').get('applies')
send._source_pick_kind = real_kind
check('   false for own and same, true for the rest', kinds,
      {'own': False, 'same': False, 'file': True, 'version': True, 'model': True})
gen_source = {'kind': 'generation', 'generation': ids_a[1], 'image_model': 999}
check('   a generation of yours sent with another version\'s checkpoint: applies, its own values beside',
      (usual('ck_b', gen_source).get('applies'), usual('ck_b', gen_source).get('image')),
      (True, {'sampler': 'DPM++ 2M', 'schedule_type': 'Karras', 'steps': 20, 'cfg': 7, 'distilled_cfg': None,
              'shift': None, 'hires': False}))

# ---------------------------------------- 30, 35, 36. the fifth setting
record(*[generation(F, line('Euler', 'Simple', 20, 1, 'Distilled CFG Scale: 3.5')) for _ in range(5)],
       *[generation(G, line('Euler', 'Simple', 8, 1, 'Shift: 9')) for _ in range(5)])
f, g = usual('ck_f'), usual('ck_g')
check('30. a Flux pick: a Distilled CFG Scale row from the uses that record it',
      (f.get('extra'), [r.get('key') for r in f.get('settings') or []][4:], top(f, 'distilled_cfg')),
      ('distilled', ['distilled_cfg'], (3.5, 5, 5)))
check('    a Z-Image pick: a Shift row', (g.get('extra'), top(g, 'shift')), ('shift', (9, 5, 5)))
host.is_neo = lambda: False
check('    in the original Forge: a Z-Image pick none, a Flux pick its Distilled CFG Scale',
      (usual('ck_g').get('extra'), len(usual('ck_g').get('settings') or []), usual('ck_f').get('extra')),
      (None, 4, 'distilled'))
host.is_neo = lambda: True

record(*[generation(X, line('DPM++ 2M', 'Karras', 30, 6)) for _ in range(4)])
x = usual('ck_x')
check('35. an SDXL pick whose uses record no Shift: no fifth row',
      (x.get('source'), x.get('extra'), len(x.get('settings') or [])), ('yours', None, 4))
record(*[generation(X, line('Euler', 'Simple', 30, 1, 'Shift: 3')) for _ in range(4)])
check('    4 recording one: still none', usual('ck_x').get('extra'), None)
record(generation(X, line('Euler', 'Simple', 30, 1, 'Shift: 3')))
check('    5: a Shift row, of the 5', (usual('ck_x').get('extra'), top(usual('ck_x'), 'shift')), ('shift', (3, 5, 5)))

civitai(2002, [{'sampler': 'Euler', 'cfgScale': 3.5}] * 3 + [{'sampler': 'Euler', 'cfgScale': 2.5,
                                                               'Distilled CFG Scale': 4}] * 2, 9201)
h = usual('ck_h')
check('36. a Flux pick from Civitai: a record\'s cfgScale is its Distilled CFG Scale, with CFG 1, where it gives none',
      (h.get('source'), top(h, 'distilled_cfg'), top(h, 'cfg')), ('civitai', (3.5, 3, 5), (1, 3, 5)))
check('    one that gives a Distilled CFG Scale is read as it is, its CFG too',
      (top(h, 'distilled_cfg')[:2], top(h, 'cfg')[:2]), ((3.5, 3), (1, 3)))
generations_on[0] = False
check('    a pick of another family is not touched', top(usual('ck_b'), 'cfg'), (6, 30, 30))
generations_on[0] = True

# ----------------------------------------------------- nothing to go by
raw.execute("DELETE FROM generation_params WHERE generation_id IN (%s)" % ', '.join(map(str, ids_a)))
raw.commit()
empty = usual('ck_a')
check('under 5 uses from either source: no source, every setting thin, the image\'s still read',
      (empty.get('applies'), empty.get('source'), empty.get('uses'), [r.get('thin') for r in empty.get('settings') or []],
       (empty.get('image') or {}).get('steps')), (True, None, 0, [True] * 4, 28))

# ------------------------- 37. the version's own gallery (#506)
def shown(version, metas, first_id):
    """Civitai images in `version`'s gallery, each with the resources its meta gives, and none where it gives none."""
    db.store_images(version, page=1, images=[{
        'id': first_id + n, 'url': 'https://example.invalid/%d.jpeg' % (first_id + n), 'nsfwLevel': 1,
        'modelVersionIds': [], 'meta': {'prompt': 'a stored image', **meta}} for n, meta in enumerate(metas)])


def gallery_round(first_id, named=(), gallery=(), elsewhere=()):
    """2007's usual settings with `named` naming it, `gallery` in its gallery and `elsewhere` in 2006's alone."""
    db.clear_version_images(2007)
    db.clear_version_images(2006)                          # an earlier check's name 2007 too
    own = [{'civitaiResources': [{'type': 'checkpoint', 'modelVersionId': 2007}], **m} for m in named]
    shown(2007, own + list(gallery), first_id)
    if elsewhere:
        shown(2006, elsewhere, first_id + 50)
    c = usual('ck_c')
    return c.get('source'), c.get('uses'), top(c, 'sampler')


NAMING = {'sampler': 'Euler', 'steps': 20}
BARE = {'sampler': 'DPM++ 2M', 'steps': 30}


def listing(kind, version=2999):
    """An image listing a LoRA, then `version` as a `kind`."""
    return {**BARE, 'civitaiResources': [{'type': 'lora', 'modelVersionId': 3999}, {'type': kind, 'modelVersionId': version}]}


check('37. 2 images naming the version and 6 in its gallery with no resource list: 8 uses, each once',
      gallery_round(9301, [NAMING] * 2, [BARE] * 6), ('civitai', 8, ('DPM++ 2M', 6, 8)))
check('    5 naming it, enough alone: its gallery counts all the same',
      gallery_round(9351, [NAMING] * 5, [BARE] * 6), ('civitai', 11, ('DPM++ 2M', 6, 11)))
check('    6 in its gallery that list LoRAs and no checkpoint: counted',
      gallery_round(9401, gallery=[listing('lora')] * 6), ('civitai', 6, ('DPM++ 2M', 6, 6)))
check('    a pick only its gallery answers for: a Send with its usual settings applies them',
      us.chosen(db, {**OTHER_MODEL, 'use_checkpoint': 'ck_c', 'usual': True}), {'sampler': 'DPM++ 2M', 'steps': 30})
NOTHING = (None, 0, (None, 0, 0))
check('    6 in its gallery naming another checkpoint: not counted, whatever type it is given, and none',
      [gallery_round(9501, gallery=[listing(kind)] * 6) for kind in ('checkpoint', 'Model', 'DiffusionModel', 'UNET', None)],
      [NOTHING] * 5)
check('    6 in its gallery that name it, as a UNET or a LoRA: each once',
      gallery_round(9661, gallery=[listing('UNET', 2007)] * 3 + [listing('lora', 2007)] * 3),
      ('civitai', 6, ('DPM++ 2M', 6, 6)))
check('    6 with no resource list in another version\'s gallery: not counted',
      gallery_round(9701, elsewhere=[BARE] * 6), (None, 0, (None, 0, 0)))
gallery_round(9741, gallery=[BARE] * 6)
shown(2006, [BARE] * 6, 9741)
generations_on[0] = False
check('    6 in the galleries of two versions: counted for each',
      [(c.get('source'), c.get('uses')) for c in (usual('ck_c'), usual('ck_b'))], [('civitai', 6)] * 2)
generations_on[0] = True
check('    6 in its gallery that record a seed and a size alone: not counted',
      gallery_round(9801, gallery=[{'seed': 7, 'Size': '512x512'}] * 6), (None, 0, (None, 0, 0)))

# ------------------------- 38. a schedule type by another of Forge's names (#506)
gallery_round(9901, [{**NAMING, 'Schedule type': 'karras'}] * 3 + [{**NAMING, 'Schedule type': 'Karras'}] * 2
              + [{**NAMING, 'Schedule type': 'Simple'}] * 4)
c = usual('ck_c')
check('38. karras and Karras are one schedule type, shown as Forge lists it, and not missing',
      (top(c, 'schedule_type'), row(c, 'schedule_type').get('missing')), (('Karras', 5, 9), False))
gallery_round(9921, [{**NAMING, 'Schedule type': 'sgm_uniform'}] * 5)
check('    sgm_uniform is SGM Uniform', top(usual('ck_c'), 'schedule_type'), ('SGM Uniform', 5, 5))
SCHEDULERS += [('Beta', ['beta']), ('Beta+', ['beta_plus'])]
gallery_round(9931, [{**NAMING, 'Schedule type': 'Beta+'}] * 5)
check('    one this WebUI lists stays itself, beside another that differs by a sign alone',
      top(usual('ck_c'), 'schedule_type'), ('Beta+', 5, 5))
del SCHEDULERS[-2:]
gallery_round(9951, [{**NAMING, 'sampler': 'DPM++ 2M Karras', 'Schedule type': 'Karras'}] * 3
              + [{**NAMING, 'sampler': 'DPM++ 2M', 'Schedule type': 'Karras'}] * 2)
c = usual('ck_c')
check('    DPM++ 2M Karras beside a Schedule type counts as DPM++ 2M, and is not missing (#507)',
      (top(c, 'sampler'), row(c, 'sampler').get('missing')), (('DPM++ 2M', 5, 5), False))
db.store_images(2999, page=2, images=[{
    'id': 7002, 'url': 'https://example.invalid/7002.jpeg', 'nsfwLevel': 1, 'modelVersionIds': [2999],
    'meta': {'prompt': 'another image sent', 'sampler': 'Euler', 'Schedule type': 'karras',
             'civitaiResources': [{'type': 'checkpoint', 'modelVersionId': 2999}]}}])
check('    the image\'s own beside it, too',
      (usual('ck_c', {**OTHER_MODEL, 'image': 7002}).get('image') or {}).get('schedule_type'), 'Karras')
K = os.path.join(SD, 'Stable-diffusion', 'only_yours.safetensors')
raw.execute("INSERT INTO files (file_path, file_name, file_type) VALUES (?, ?, 'Checkpoint')", (K, os.path.basename(K)))
raw.commit()
PICKS['ck_k'] = K
record(*[generation(K, line('Euler', 'karras', 20, 7)) for _ in range(3)],
       *[generation(K, line('Euler', 'Karras', 20, 7)) for _ in range(2)])
yours = usual('ck_k')
check('    in your own generations too',
      (yours.get('source'), top(yours, 'schedule_type'), row(yours, 'schedule_type').get('missing')),
      ('yours', ('Karras', 5, 5), False))
db.clear_version_images(2007)
civitai(2007, [{'sampler': 'Euler'}] * 5, 9181)

# ---------------------------------------- 26. answered from the index
# With no statistics, SQLite takes `role = 'checkpoint'` as the way into
# generations' rows once two paths are asked - D's version has two files -
# and walks every checkpoint row of the library.
def plan_of(name, word, args):
    statements = []
    raw.set_trace_callback(statements.append)
    us.usual(db, name, OTHER_MODEL)
    raw.set_trace_callback(None)
    sql = next((s for s in statements if word in s and 'GROUP BY' in s), None)
    if sql is None:
        return []
    return [r[3] for r in raw.execute('EXPLAIN QUERY PLAN ' + sql, args[:sql.count('?')])]


civitai_plan = plan_of('ck_c', 'image_params', (2007,))
yours_plan = plan_of('ck_d', 'generation_params', db.generation_gallery_files(D))
check('    (two files asked for yours)', len(db.generation_gallery_files(D)), 2)
check('26. Civitai\'s read: the version\'s rows from its index alone, each settings row by its key',
      (any('COVERING INDEX idx_image_resources_version' in s for s in civitai_plan),
       any('INTEGER PRIMARY KEY' in s for s in civitai_plan)), (True, True))
check('    its gallery\'s from an index alone, and each one\'s resources by the image',
      (any(s.startswith('SEARCH g USING COVERING INDEX') and 'version_id=?' in s for s in civitai_plan),
       any(s.startswith('SEARCH o ') and 'image_id=?' in s for s in civitai_plan),
       [s for s in civitai_plan if s.startswith('SCAN ') and s != 'SCAN made']),
      (True, True, []))
check('    yours: the paths\' rows from their index alone, the role read from it',
      any('COVERING INDEX idx_resources_path' in s for s in yours_plan), True)

# --------------------------- 27. no record or text but the source's own
asked = {'records': [], 'generations': []}
real_records, real_generation = db.filled_records, db.get_generation
inside = [False]


def records(ids):
    asked['records'].append(list(ids))
    inside[0] = True
    try:
        return real_records(ids)
    finally:
        inside[0] = False


def get_generation(generation_id):
    asked['generations'].append(generation_id)
    inside[0] = True
    try:
        return real_generation(generation_id)
    finally:
        inside[0] = False


db.filled_records, db.get_generation = records, get_generation
outside = []
raw.set_trace_callback(lambda s: outside.append(s) if not inside[0] and any(
    t in s for t in ('image_records', 'generation_details', 'generation_image_details')) else None)
us.usual(db, 'ck_h', OTHER_MODEL)
us.usual(db, 'ck_d', {'kind': 'generation', 'generation': ids_a[1], 'image_model': 999})
raw.set_trace_callback(None)
db.filled_records, db.get_generation = real_records, real_generation
check('27. a pick reads the settings rows, and only the source\'s own record or generation',
      (asked['records'], sorted(set(asked['generations'])), outside), ([[7001]], [ids_a[1]], []))

# ------------------------------------- the image's own, and no file read
W = record(generation(X, line('DPM++ 2M', 'Karras', 22, 6), own=line('Euler', 'Simple', 11, 3)))[0]
whole = {'kind': 'generation', 'generation': W, 'image_model': 999}
check('236. the image\'s own values, with `whole` as a page loaded before the update sends it from a card or not',
      [(usual('ck_b', {**whole, 'whole': w}).get('image') or {}).get('steps') for w in (True, False)], [22, 22])
# The pick's own file. (Telling the pick's kind reads, as Send's plan does,
# a file of the image's own version no sync has read - not this image's.)
files_read.clear()
check('the pick\'s file is not read, one no sync has read included: no fifth row, never a header read',
      (usual('ck_e2').get('extra'), files_read), (None, []))

# -------------------------------------------------------- 9. the route
client = TestClient((lambda app: (setup_api(app), app)[1])(FastAPI()))
params = {'checkpoint': 'ck_d', 'kind': 'civitai', 'image': 7001, 'version_ids': '2999', 'image_model': 999}
answer = client.get('/model-manager/send/usual', params=params)
body = answer.json() if answer.status_code == 200 else {}
check('9. the route answers as the function does', (body.pop('success', None), body),
      (True, us.usual(db, 'ck_d', {**OTHER_MODEL, 'hashes': '', 'generation': 0, 'whole': False})))
real_gate_on = common.on
common.on = lambda area: area != 'send'
check('   refused with Send\'s tabs off', client.get('/model-manager/send/usual', params=params).status_code, 403)
common.on = real_gate_on
generations_on[0] = False
check('   a generation\'s refused while the Generations tab is off, as send/plan refuses it',
      client.get('/model-manager/send/usual', params={'checkpoint': 'ck_b', 'kind': 'generation',
                                                       'generation': ids_a[1]}).status_code, 403)
generations_on[0] = True

# ----------------------------------------- Send, with the tick (#378, 0.75.3)
# D's usual settings come from 5 of your generations: Euler a, Karras, 24
# steps, CFG 6. The image sent has Euler a, Simple, 28 and 4.5.
def line_of(found):
    return ((found or {}).get('text') or '').split('\n')[-1] if isinstance(found, dict) else str(found)


def sent(name, usual_on, **source):
    """Send's settings as its callers ask them: the ticked usual ones first (usual_settings.chosen)."""
    source = {**OTHER_MODEL, 'use_checkpoint': name, **({'usual': True} if usual_on else {}), **source}
    try:
        # Without the tick, as Send was called before #378's.
        return send.settings(db, source, False, getattr(us, 'chosen', lambda *a: None)(db, source)) if usual_on \
            else send.settings(db, source)
    except Exception as e:                               # noqa: BLE001 - a break fails a check, not the suite
        return 'raised %s' % type(e).__name__


def picked(line, *keys):
    return [f for f in line.split(', ') if f.split(': ')[0] in keys]


SETTINGS4 = ('Steps', 'Sampler', 'Schedule type', 'CFG scale')
check('10. Send with the tick: the usual four in the paste, worked out again at the Send',
      picked(line_of(sent('ck_d', True)), *SETTINGS4),
      ['Steps: 24', 'Sampler: Euler a', 'Schedule type: Karras', 'CFG scale: 6'])
check('    without it, the image\'s', picked(line_of(sent('ck_d', False)), *SETTINGS4),
      ['Steps: 28', 'Sampler: Euler a', 'Schedule type: Simple', 'CFG scale: 4.5'])
check('14. a pick with nothing to go by, ticked: the image\'s', line_of(sent('ck_a', True)), line_of(sent('ck_a', False)))
check('    an as-made pick, ticked: the image\'s',
      line_of(sent('ck_a', True, version_ids='2005')), line_of(sent('ck_a', False, version_ids='2005')))
text_params = {'kind': 'civitai', 'image': 7001, 'version_ids': '2999', 'image_model': 999, 'use_checkpoint': 'ck_d',
               'text': 1}
# The page writes a source's flag as `true` (fetchSendText).
routed = [client.get('/model-manager/send/plan', params={**text_params, **extra}).json()
          for extra in ({'usual': 'true'}, {'usual': '1'}, {})]
check('12. send/plan?text=1 with usual=true, as the page sends it: the usual text, for Forge\'s own paste button;'
      ' without, the image\'s', [picked(line_of(r), 'Steps') for r in routed], [['Steps: 24'], ['Steps: 24'], ['Steps: 28']])
check('19. its answer names what the text took, for the notice; nothing without the tick',
      [routed[0].get('usual'), 'usual_text' in routed[0], 'usual' in routed[2]],
      [{'sampler': 'Euler a', 'schedule_type': 'Karras', 'steps': 24, 'cfg': 6}, False, False])
# A generation whose text has no settings line takes none of them: the text
# route, which only pastes, names none.
LINELESS = record(generation(X, 'a prompt alone\nSteps: 20'))[0]
lineless = client.get('/model-manager/send/plan', params={'kind': 'generation', 'generation': LINELESS, 'text': 1,
                                                          'use_checkpoint': 'ck_d', 'image_model': 999, 'usual': 'true'}).json()
check('    a generation with no settings line, through the text route: its text, nothing named as applied',
      [lineless.get('text'), 'usual' in lineless], ['a prompt alone\nSteps: 20', False])
# A pick of the checkpoint gallery's own file (#455), from what the page sends
# with it: the image's own there, as that gallery's Send loads it. pick_kind
# went by what the image names alone, and called it another model's.
OWN_GALLERY = {**OTHER_MODEL, 'gallery_file': D}
check('455. a pick of the checkpoint gallery\'s own file: the image\'s own there - not another model\'s, nothing usual',
      [send._source_pick_kind(db, {**OWN_GALLERY, 'use_checkpoint': 'ck_d'}),
       send._other_model(db, {**OWN_GALLERY, 'use_checkpoint': 'ck_d'}),
       us.usual(db, 'ck_d', {**OWN_GALLERY, 'hashes': '', 'generation': 0, 'whole': False}).get('applies')],
      ['own', False, False])
check('     another pick in that gallery, and that file from a gallery that is no checkpoint\'s: as before (guard)',
      [send._source_pick_kind(db, {**OWN_GALLERY, 'use_checkpoint': 'ck_b'}),
       send._source_pick_kind(db, {**OTHER_MODEL, 'gallery_file': 'C:/models/Lora/style.safetensors',
                                   'use_checkpoint': 'ck_d'})],
      ['model', 'model'])
check('     both routes take it: send/usual\'s kind, and the text route\'s other model',
      [client.get('/model-manager/send/usual', params={**params, 'gallery_file': D}).json().get('kind'),
       client.get('/model-manager/send/plan', params={**text_params, 'gallery_file': D}).json().get('other_model')],
      ['own', False])
real_kind = send._source_pick_kind
send._source_pick_kind = lambda db_, source: 'same'
check('14. a same pick - the image\'s file under another model - ticked: nothing applied',
      getattr(us, 'chosen', lambda *a: 'missing')(db, {**OTHER_MODEL, 'use_checkpoint': 'ck_d', 'usual': True}), None)
send._source_pick_kind = real_kind

# -------------------------- the person's stand-ins for a missing name (#507)
# As Forge gives its lists here, DDPM missing from them, and the setting's text.
import json                                              # noqa: E402
import forge_names                                       # noqa: E402
real_setting, stand_ins = host.setting, ['']
host.setting = lambda key: stand_ins[0] if key == 'model_manager_send_stand_ins' else real_setting(key)
restore_lists = forge_names.install(host, forge_names.neo())
send.forge_lists = real_forge_lists
DDPM_FOR = json.dumps({'samplers': {'DDPM': 'Euler a', 'Euler': 'Heun'}, 'schedule_types': {'beta57': 'Beta'}})


def lacking(metas, first_id):
    civitai_round(metas, first_id)
    return usual('ck_c')


answer = lacking([{'sampler': 'ddpm', 'Schedule type': 'beta57', 'steps': 21}] * 4 + [{'sampler': 'Euler a', 'Schedule type': 'Beta'}] * 3, 9161)
check('29. DDPM and beta57, nothing chosen for: missing, as before (guard)',
      [top(answer, 'sampler')[0], row(answer, 'sampler').get('missing'), row(answer, 'schedule_type').get('missing')],
      ['ddpm', True, True])
check('    and a Send applies neither (guard)', us.applied(answer), None)
stand_ins[0] = DDPM_FOR
answer = usual('ck_c')
check('29. chosen for: the name the images give, with what Send uses for it, and not missing',
      [[row(answer, k).get(f) for f in ('value', 'as', 'missing')] for k in ('sampler', 'schedule_type')],
      [['ddpm', 'Euler a', False], ['beta57', 'Beta', False]])
check('30. counted under the image\'s own name: 4 of 7, not 7 of 7 (guard)',
      [top(answer, 'sampler'), top(answer, 'schedule_type')], [('ddpm', 4, 7), ('beta57', 4, 7)])
check('    a sampler this WebUI has, chosen for all the same: its own name (guard)',
      [row(lacking([{'sampler': 'Euler', 'steps': 20}] * 5, 9171), 'sampler').get(f) for f in ('value', 'as', 'missing')],
      ['Euler', None, False])
lacking([{'sampler': 'DDPM', 'Schedule type': 'beta57', 'steps': 21}] * 5, 9181)
check('29. what a Send applies: the names as the images give them, for its last step',
      {k: v for k, v in us.chosen(db, {**OTHER_MODEL, 'use_checkpoint': 'ck_c', 'usual': True}).items() if k != 'stand_ins'},
      {'sampler': 'DDPM', 'schedule_type': 'beta57', 'steps': 21})
found = sent('ck_c', True)
check('29. a Send with them: the stand-ins in the paste and set after it, and named for the notice',
      [picked(line_of(found), 'Sampler', 'Schedule type'), found.get('scheduler'),
       [(u['name'], u['as']) for u in found.get('stand_ins') or []]] if isinstance(found, dict) else found,
      [['Sampler: Euler a', 'Schedule type: Beta'], 'Beta', [('DDPM', 'Euler a'), ('beta57', 'Beta')]])
stand_in_for = getattr(us, 'with_stand_ins', lambda values: values)
check('29. what sets the controls itself: the stand-ins, with the names they replace',
      stand_in_for(us.applied(usual('ck_c'))),
      ({'sampler': 'Euler a', 'schedule_type': 'Beta', 'steps': 21}, {'sampler': 'DDPM', 'schedule_type': 'beta57'}))
check('    one with none to replace, none of them, and no settings at all', [stand_in_for(v) for v in ({'sampler': 'Euler'}, {}, None)],
      [({'sampler': 'Euler'}, {}), ({}, {}), (None, {})])


# The table's rows are of whole names, and a usual sampler is counted less the schedule type at its
# names' ends (#507, the owner, 2026-12-23): what is chosen for those names, in all three places.
from model_manager import checkpoint_pick                # noqa: E402
next_id = [9300]


def in_all_three(samplers, metas, beside=None, types=None):
    """With these chosen, a checkpoint's images as `metas`, (count, settings): the dialog's two rows; what the
    top bar's button sets, and Queue for N checkpoints; and a Send's text, with what its notice names."""
    stand_ins[0] = json.dumps({'samplers': samplers, 'sampler_types': beside or {}, 'schedule_types': types or {}}) \
        if samplers or beside or types else ''
    next_id[0] += 50
    answer = lacking([dict(meta) for count, meta in metas for _ in range(count)], next_id[0])
    button = checkpoint_pick.usual_answer(db, 'ck_c')
    queue = stand_in_for(us.chosen(db, {**OTHER_MODEL, 'use_checkpoint': 'ck_c', 'usual': True}))
    found = sent('ck_c', True)
    found = found if isinstance(found, dict) else {}
    return {'dialog': [[row(answer, k).get(f) for f in ('value', 'as', 'missing')] for k in ('sampler', 'schedule_type')],
            'button': [button['values'], button['in_place_of']] if (button['values'], button['in_place_of']) == tuple(queue)
            or (button['values'], queue[0]) == ({}, None) else ['the button and the queue differ', button, queue],
            'send': [f.split(': ')[1] for f in picked(line_of(found), 'Sampler', 'Schedule type')],
            'said': [(u['name'], u['as'], *([u['with']] if u.get('with') else [])) for u in found.get('stand_ins') or []]}


TWO = [(4, {'sampler': 'DPM2 a Karras'}), (3, {'sampler': 'DPM2 a', 'Schedule type': 'Karras'})]
BOTH = {'DPM2 a Karras': 'Heun', 'DPM2 a': 'Euler a'}
for what, samplers, want, name in (
        ('the most of them, both names chosen for', BOTH, 'Heun', 'DPM2 a Karras'),
        ('that name alone chosen for', {'DPM2 a Karras': 'Heun'}, 'Heun', 'DPM2 a Karras'),
        ('the other alone chosen for', {'DPM2 a': 'Euler a'}, 'Euler a', 'DPM2 a')):
    check('35. DPM2 a, counted from DPM2 a Karras 4 times and DPM2 a 3 times: what is chosen for ' + what, in_all_three(samplers, TWO),
          {'dialog': [['DPM2 a', want, False], ['Karras', None, False]],
           'button': [{'sampler': want, 'schedule_type': 'Karras'}, {'sampler': 'DPM2 a'}],
           'send': [want, 'Karras'], 'said': [(name, want)]})
check('    the plain name the more used: its own', in_all_three(BOTH, [(3, TWO[0][1]), (4, TWO[1][1])])['said'], [('DPM2 a', 'Euler a')])
check('    counted from a name with an ending alone, and only the plain name chosen for: that',
      in_all_three({'DPM2 a': 'Euler a'}, [(5, TWO[0][1])])['said'], [('DPM2 a', 'Euler a')])
check('    counted over its groups, not by the largest: 2 and 2 with other steps, against 3',
      in_all_three(BOTH, [(2, {**TWO[0][1], 'steps': 20}), (2, {**TWO[0][1], 'steps': 30}), (3, TWO[1][1])])['said'], [('DPM2 a Karras', 'Heun')])
check('    the schedule type is the usual one, Automatic here, not the one at that name\'s end',
      in_all_three(BOTH, [(3, TWO[0][1]), (2, {'sampler': 'DPM2 a'}), (4, {'sampler': 'Euler', 'Schedule type': 'Automatic'})]),
      {'dialog': [['DPM2 a', 'Heun', False], ['Automatic', None, False]],
       'button': [{'sampler': 'Heun', 'schedule_type': 'Automatic'}, {'sampler': 'DPM2 a'}],
       'send': ['Heun', 'Automatic'], 'said': [('DPM2 a Karras', 'Heun')]})
check('    what a Send says it applied is the settings alone', (sent('ck_c', True) or {}).get('usual_text'),
      {'sampler': 'DPM2 a', 'schedule_type': 'Automatic'})
check('    another sampler\'s name never answers for it, though used more than any one of its own',
      in_all_three({'DDPM Karras': 'Heun', 'DPM2 a': 'Euler a'}, [(2, {'sampler': 'DPM2 a'}), (2, {'sampler': 'DPM2 a SGM Uniform'}), (3, {'sampler': 'DDPM Karras'})])['button'],
      [{'sampler': 'Euler a', 'schedule_type': 'Karras'}, {'sampler': 'DPM2 a'}])
check('35. one of yours inside a name another is chosen for: the one chosen',
      in_all_three({'euler_capitanZiT': 'Heun'}, [(5, {'sampler': 'euler_capitanZiT'})]),
      {'dialog': [['Euler', 'Heun', False], ['capitanZiT', None, True]], 'button': [{'sampler': 'Heun'}, {'sampler': 'Euler'}],
       'send': ['Heun', 'Simple'], 'said': [('euler_capitanZiT', 'Heun')]})
# The schedule type chosen beside the sampler: where the usual one is none, or none this WebUI has.
PLAIN, BESIDE = {'DPM2 a': 'Euler a'}, {'DPM2 a': 'Beta'}
for given, types, dialog, button, send_, said in (
        ('Automatic', None, ['Automatic', 'Beta', False], [{'sampler': 'Euler a', 'schedule_type': 'Beta'}, {'sampler': 'DPM2 a', 'schedule_type': 'Automatic'}],
         ['Euler a', 'Beta'], [('DPM2 a', 'Euler a', 'Beta')]),
        ('my_own', None, ['my_own', 'Beta', False], [{'sampler': 'Euler a', 'schedule_type': 'Beta'}, {'sampler': 'DPM2 a', 'schedule_type': 'my_own'}],
         ['Euler a', 'Beta'], [('DPM2 a', 'Euler a'), ('my_own', 'Beta')]),
        ('my_own', {'my_own': 'Simple'}, ['my_own', 'Simple', False], [{'sampler': 'Euler a', 'schedule_type': 'Simple'}, {'sampler': 'DPM2 a', 'schedule_type': 'my_own'}],
         ['Euler a', 'Simple'], [('DPM2 a', 'Euler a'), ('my_own', 'Simple')]),
        ('Karras', None, ['Karras', None, False], [{'sampler': 'Euler a', 'schedule_type': 'Karras'}, {'sampler': 'DPM2 a'}],
         ['Euler a', 'Karras'], [('DPM2 a', 'Euler a')])):
    check('35. the schedule type chosen beside it, the usual one %s%s' % (given, ', chosen for in the other list' if types else ''),
          in_all_three(PLAIN, [(5, {'sampler': 'DPM2 a', 'Schedule type': given})], BESIDE, types),
          {'dialog': [['DPM2 a', 'Euler a', False], dialog], 'button': button, 'send': send_, 'said': said})
check('35. too few record one: the button and the queue take the one beside it; a Send keeps the image\'s own',
      in_all_three(PLAIN, [(3, {'sampler': 'DPM2 a'}), (4, {'sampler': 'DPM2 a', 'Schedule type': 'Karras'})], BESIDE),
      {'dialog': [['DPM2 a', 'Euler a', False], ['Karras', None, False]],
       'button': [{'sampler': 'Euler a', 'schedule_type': 'Beta'}, {'sampler': 'DPM2 a', 'schedule_type': None}],
       'send': ['Euler a', 'Simple'], 'said': [('DPM2 a', 'Euler a')]})
db.store_images(2998, page=1, images=[{'id': 7090, 'url': 'https://example.invalid/7090.jpeg', 'nsfwLevel': 1, 'modelVersionIds': [2998],
                                       'meta': {'prompt': 'no schedule type', 'sampler': 'Euler', 'steps': 28}}])
check('    and takes it where the image gives none (guard)', picked(line_of(sent('ck_c', True, image=7090, version_ids='2998')), 'Sampler', 'Schedule type'),
      ['Sampler: Euler a', 'Schedule type: Beta'])
check('    a whole name with a schedule type alone, and the sampler from the plain name\'s row: that row\'s',
      in_all_three(BOTH, [(5, {'sampler': 'DPM2 a_capitanZiT'})], {'DPM2 a_capitanZiT': 'Simple', 'DPM2 a': 'Beta'})['button'][0],
      {'sampler': 'Euler a', 'schedule_type': 'Beta'})
check('35. the schedule type is of the row the sampler came by',
      in_all_three({**BOTH, 'DPM2 a_capitanZiT': 'Heun'}, [(5, {'sampler': 'DPM2 a_capitanZiT'})], {'DPM2 a_capitanZiT': 'Simple', 'DPM2 a': 'Beta'})['button'],
      [{'sampler': 'Heun', 'schedule_type': 'Simple'}, {'sampler': 'DPM2 a', 'schedule_type': 'capitanZiT'}])
check('    with no sampler chosen for it: not used, and both missing (guard)',
      in_all_three({}, [(5, {'sampler': 'DPM2 a', 'Schedule type': 'my_own'})], BESIDE)['dialog'], [['DPM2 a', None, True], ['my_own', None, True]])
real_names, host.sampler_names = host.sampler_names, lambda: 1 / 0
check('    Forge\'s samplers not read: nothing stands in', send.usual_here(['DPM2 a Karras'], 'DPM2 a', None)['as'] if hasattr(send, 'usual_here') else 'none', {})
host.sampler_names = real_names
check('    nothing chosen at all: as they were (guard)',
      [in_all_three({}, TWO), 'stand_ins' in usual('ck_c'), us.applied(usual('ck_c'))],
      [{'dialog': [['DPM2 a', None, True], ['Karras', None, False]], 'button': [{'schedule_type': 'Karras'}, {}],
        'send': ['Euler a', 'Karras'], 'said': []}, False, {'schedule_type': 'Karras'}])
stand_ins[0] = ''
restore_lists()
host.setting, send.forge_lists = real_setting, lambda: (SAMPLERS, SCHEDULERS)

# ------------------------------------ a Civitai Browser image, fetched (#458)
# Its record is fetched from Civitai for send/usual's view of one pick, the
# one place the image's own values are shown; the usual settings a Send or
# several checkpoints apply (chosen) read none, and fetch nothing. Civitai
# stood in (civitai_image_stub), holding image 7001 with its steps changed, so
# a value read from the database shows.
import civitai_image_stub                                # noqa: E402


def attempt(fn):
    """What fn gives, or the error it raised - so a check fails, not the suite."""
    try:
        return fn()
    except Exception as e:                               # noqa: BLE001
        return 'raised %s: %s' % (type(e).__name__, e)


stand = civitai_image_stub.install()
stored_7001 = db.filled_records([7001])[0]
stand.images[7001] = {**{k: v for k, v in stored_7001.items() if k != 'meta'}, 'meta': None}
stand.data[7001] = {'meta': {**stored_7001['meta'], 'steps': 33}}
LIVE = {**OTHER_MODEL, 'hashes': '', 'generation': 0, 'whole': False, 'live': True}
live_answer = attempt(lambda: us.usual(db, 'ck_d', LIVE)) or {}
stored_answer = us.usual(db, 'ck_d', {**LIVE, 'live': False})
check('458. send/usual for a Browser image: the image\'s own read from its record fetched from Civitai',
      [(a.get('image') or {}).get('steps') if isinstance(a, dict) else a for a in (live_answer, stored_answer)],
      [33, 28])
check('    the rest as for a stored copy', {k: v for k, v in live_answer.items() if k != 'image'}
      if isinstance(live_answer, dict) else live_answer, {k: v for k, v in stored_answer.items() if k != 'image'})
check('    Civitai asked once: the image with its data (#459), then its resources\' versions (0.92.9)',
      [c[0] for c in stand.calls], ['image', 'models'])
stand.calls.clear()
routed_live = client.get('/model-manager/send/usual', params={**params, 'live': 'true'}).json()
check('    the route takes `live` as the page writes it, and asks Civitai once',
      ((routed_live.get('image') or {}).get('steps'), [c[0] for c in stand.calls]), (33, ['image', 'models']))
stand.calls.clear()
ticked = {**LIVE, 'use_checkpoint': 'ck_d', 'usual': True}
check('    the usual settings a Send applies: as for a stored copy, and Civitai asked nothing',
      (attempt(lambda: us.chosen(db, ticked)), stand.calls), (us.chosen(db, {**ticked, 'live': False}), []))
stand.calls.clear()
live_texts = [client.get('/model-manager/send/plan', params={**text_params, 'live': 'true', **extra}).json()
              for extra in ({'usual': 'true'}, {})]
check('    its text with a pick whose usual settings apply, ticked: the usual ones in it; unticked, the fetched image\'s',
      [picked(line_of(r), 'Steps') for r in live_texts], [['Steps: 24'], ['Steps: 33']])
check('    Civitai asked once for each, the usual settings asking nothing more',
      [c[0] for c in stand.calls], ['image', 'models'] * 2)
del stand.images[7001]
gone_answer = attempt(lambda: us.usual(db, 'ck_d', LIVE)) or {}
check('    one Civitai no longer has: no own values, the problem said, the pick\'s settings still given',
      [gone_answer.get('image'), (gone_answer.get('image_problem') or {}).get('reason'),
       gone_answer.get('settings') == stored_answer.get('settings')] if isinstance(gone_answer, dict) else gone_answer,
      [None, 'gone', True])
stand.restore()

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
