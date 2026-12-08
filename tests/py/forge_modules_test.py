"""
Picking the text encoders and VAE a model needs, from what is installed.

An image's generation data never names a Flux model's CLIP-L and T5-XXL or a
Qwen-Image model's Qwen2.5-VL - they were loaded already. So each module
file is told apart by what it is: a text encoder by its token embedding
(vocabulary by width) and whether it has a vision tower, a VAE by its latent
channels or its Wan-style layout. A model's architecture says which kinds it
needs; what its file bundles is left out; the rest are picked, Forge's saved
choice for the preset first when it is the right kind.
"""
import gzip
import json
import os
import struct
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
import model_manager.file_identity as fi                 # noqa: E402
import model_manager.forge_host as host                  # noqa: E402
import model_manager.forge_modules as fm                 # noqa: E402
from model_manager.api import setup_api                  # noqa: E402

WORK = os.path.join(TESTS, 'work', 'forge_modules')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


def te(vocab, width, dtype='F16', vision=False, name='model.embed_tokens.weight'):
    shapes = {name: ((vocab, width), dtype), 'model.norm.weight': ((width,), dtype)}
    if vision:
        shapes['visual.blocks.0.attn.qkv.weight'] = ((3072, 1024), dtype)
    return shapes


def vae(channels=None, wan=False):
    if wan:
        return {'decoder.middle.0.residual.0.gamma': ((384, 1, 1, 1), 'F16'),
                **({'decoder.conv1.weight': ((384, channels, 3, 3, 3), 'F16')} if channels else {})}
    return {'decoder.conv_in.weight': ((512, channels, 3, 3), 'F16'),
            'encoder.conv_in.weight': ((128, 3, 3, 3), 'F16')}


# ------------------------------------------------------------- telling apart
HF_T5 = {'encoder.block.0.layer.0.SelfAttention.k.weight': ((4096, 4096), 'F16')}
check('text encoders are told apart by their embedding',
      [fi.classify(s) for s in (
          te(49408, 768, name='text_model.embeddings.token_embedding.weight'),
          te(49408, 1280, name='text_model.embeddings.token_embedding.weight'),
          {**te(32128, 4096, name='shared.weight'), **HF_T5},
          {**te(256384, 4096, name='shared.weight'), **HF_T5},
          te(151936, 1024), te(151936, 2560), te(151936, 4096),
          te(152064, 3584, vision=True), te(256000, 2304), te(131072, 3072))],
      ['clip_l', 'clip_g', 't5xxl', 'umt5xxl', 'qwen3_06b', 'qwen3_4b', 'qwen3_8b',
       'qwen25_7b', 'gemma2_2b', 'ministral3_3b'])
# T5 and UMT5 only in the layout Forge's loader takes: Hugging Face's, which
# it finds by encoder.block...SelfAttention. The same UMT5-XXL saved in Wan's
# own layout has the right embedding and would never load, so it must count
# as missing rather than be picked.
HF_T5 = {'encoder.block.0.layer.0.SelfAttention.k.weight': ((4096, 4096), 'F16')}
check('UMT5-XXL in Hugging Face\'s layout is UMT5-XXL',
      fi.classify({**te(256384, 4096, name='shared.weight'), **HF_T5}), 'umt5xxl')
check('as is a quantized one',
      fi.classify({**te(32128, 4096, name='shared.weight'),
                   'encoder.block.0.layer.0.SelfAttention.k.qweight': ((4096, 512), 'I32')}), 't5xxl')
check('but the same encoder in Wan\'s own layout is not a module Forge can load',
      fi.classify({'token_embedding.weight': ((256384, 4096), 'BF16'),
                   'blocks.0.attn.k.weight': ((4096, 4096), 'BF16'),
                   'blocks.0.ffn.gate.0.weight': ((10240, 4096), 'BF16')}), None)
check('and by a vision tower: Qwen3-VL is not Qwen3',
      fi.classify(te(151936, 2560, vision=True)), 'qwen3vl_4b')
check('VAEs by their latent channels, or the Wan-style layout',
      [fi.classify(vae(4)), fi.classify(vae(16)), fi.classify(vae(32)), fi.classify(vae(wan=True))],
      ['vae_sd', 'vae_ae', 'vae_flux2', 'vae_wan21'])
check('a whole checkpoint in the VAE folder is not a module',
      fi.classify({'model.diffusion_model.x': ((1,), 'F16'),
                   'first_stage_model.decoder.conv_in.weight': ((512, 4, 3, 3), 'F16')}), None)
check('nor is anything else', fi.classify({'emb_params': ((8, 768), 'F16')}), None)

# ------------------------------------------ the newer families' files (#441)
# Published files' headers (tests/family_headers.json.gz: names and shapes,
# never weights). Qwen-Image 2.1's text encoder read as Klein 9B's Qwen3 8B
# and its VAE as Qwen-Image's; MOSS-Image's text encoder as nothing.
with gzip.open(os.path.join(TESTS, 'family_headers.json.gz'), 'rt', encoding='utf-8') as f:
    HEADERS = {name: {n: (tuple(s), 'F16') for n, s in entry['tensors'].items()}
               for name, entry in json.load(f)['files'].items()}


def kinds_of(*names):
    return {fi.classify(HEADERS[name]) for name in names}


check('441. Qwen3-VL 8B, plain, int8, w4a8 and fp8, is not Qwen3 8B',
      kinds_of('qwen3vl8_bf16', 'qwen3vl8_int8', 'qwen3vl8_w4a8', 'qwen3vl8_fp8'), {'qwen3vl_8b'})
check('441. Klein 9B\'s Qwen3 8B is, as before', kinds_of('klein_te'), {'qwen3_8b'})
check('441. Qwen3.5 9B, plain, int8 and w4a8, is a text encoder',
      kinds_of('moss_te_bf16', 'moss_te_int8', 'moss_te_w4a8'), {'qwen35_9b'})
check('441. without its vision part too, as Neo\'s loader takes it: in its own layout and as a GGUF',
      [fi.classify(te(248320, 4096, name=name))
       for name in ('model.language_model.embed_tokens.weight', 'token_embd.weight')], ['qwen35_9b'] * 2)
check('441. a Qwen3-VL 8B without its vision part, as a GGUF is, reads as Qwen3 8B, as before',
      fi.classify(te(151936, 4096, name='token_embd.weight')), 'qwen3_8b')
check('441. Qwen-Image 2.1\'s VAE, decoding 64 channels, is not Qwen-Image\'s',
      kinds_of('q21_vae', 'q21_vae_fix'), {'vae_qwen21'})
check('441. nor is Wan 2.2\'s, decoding 48', kinds_of('wan22_vae'), {'vae_wan22'})
check('441. Qwen-Image\'s and Wan 2.1\'s, decoding 16, are one kind, as before',
      kinds_of('qwen_vae', 'wan_vae'), {'vae_wan21'})
check('441. as is one whose first convolution is not there, or decodes another number',
      (fi.classify(vae(wan=True)), fi.classify(vae(32, wan=True))), ('vae_wan21', 'vae_wan21'))
check('441. MOSS-Image\'s VAE is the Flux.2 VAE, as before', kinds_of('moss_vae', 'moss_vae_small'), {'vae_flux2'})
MODULE_FILES = ('q21_vae', 'q21_vae_fix', 'qwen_vae', 'wan_vae', 'wan22_vae', 'moss_vae', 'moss_vae_small', 'klein_te',
                'qwen3vl8_bf16', 'qwen3vl8_int8', 'qwen3vl8_w4a8', 'qwen3vl8_fp8', 'moss_te_bf16', 'moss_te_int8',
                'moss_te_w4a8')
told = {name: fi.identify_shapes(HEADERS[name], guess=lambda s: (_ for _ in ()).throw(ValueError()))
        for name in MODULE_FILES}
check('441. each file is a text encoder or a VAE',
      ({name for name, found in told.items() if found.file_type == 'VAE'},
       {found.file_type for found in told.values()}),
      ({'q21_vae', 'q21_vae_fix', 'qwen_vae', 'wan_vae', 'wan22_vae', 'moss_vae', 'moss_vae_small'},
       {'VAE', 'Text Encoder'}))
check('441. each is filed under the one family that uses it; one that several use, under none',
      {preset: {name for name, found in told.items() if found.preset == preset}
       for preset in {found.preset for found in told.values()}},
      {'klein': {'klein_te'}, 'moss': {'moss_te_bf16', 'moss_te_int8', 'moss_te_w4a8'},
       'qwen21': {'q21_vae', 'q21_vae_fix', 'qwen3vl8_bf16', 'qwen3vl8_int8', 'qwen3vl8_w4a8', 'qwen3vl8_fp8'},
       None: {'qwen_vae', 'wan_vae', 'wan22_vae', 'moss_vae', 'moss_vae_small'}})
check('441. Qwen3.5 in a layout Neo\'s loader does not take is a text encoder, and not one to pick',
      [(fi.classify(te(248320, 4096, name=name)), fi.classify(te(248320, 4096, name=name), loadable_only=False))
       for name in ('model.embed_tokens.weight', 'language_model.embed_tokens.weight')], [(None, 'qwen35_9b')] * 2)

# What Send picked with the new files installed: each of another family's
# came first, in the alphabet or by its finer weights.
NEWER = {label: (fi.classify(HEADERS[name]), precision) for label, name, precision in (
    ('qwen_image_vae.safetensors', 'qwen_vae', 2), ('qwen_image_2.1_vae_bf16.safetensors', 'q21_vae', 2),
    ('wan_2.1_vae.safetensors', 'wan_vae', 2), ('wan2.2_vae.safetensors', 'wan22_vae', 2),
    ('qwen_3_8b_fp8mixed.safetensors', 'klein_te', 1), ('qwen3vl_8b_bf16.safetensors', 'qwen3vl8_bf16', 2),
    ('flux2-vae.safetensors', 'moss_vae', 2))}
check('441. Qwen-Image, Krea 2 and Anima keep Qwen-Image\'s VAE beside Qwen-Image 2.1\'s',
      [fm.pick(cls, preset, True, False, NEWER, [])['select']
       for cls, preset in (('QwenImage', 'qwen'), ('Krea2', 'krea'), ('Anima', 'anima'))],
      [['qwen_image_vae.safetensors']] * 3)
check('441. Wan 2.1 keeps its own beside Wan 2.2\'s',
      fm.pick('WAN21_T2V', 'wan', True, False, NEWER, [])['select'], ['wan_2.1_vae.safetensors'])
check('441. Klein 9B keeps Qwen3 8B beside Qwen3-VL 8B',
      fm.pick('Flux2K9B', 'klein', False, False, NEWER, [])['select'],
      ['qwen_3_8b_fp8mixed.safetensors', 'flux2-vae.safetensors'])
NEWER.update({label: (fi.classify(HEADERS[name]), 2) for label, name in (
    ('qwen3.5_9b_int8_convrot.safetensors', 'moss_te_int8'), ('ae2.safetensors', 'moss_vae_small'))})
check('441. Qwen-Image 2.1 gets Qwen3-VL 8B and its own VAE',
      [fm.pick(cls, 'qwen21', False, False, NEWER, [])['select'] for cls in ('QwenImage21', None)],
      [['qwen3vl_8b_bf16.safetensors', 'qwen_image_2.1_vae_bf16.safetensors']] * 2)
check('441. MOSS-Image gets Qwen3.5 9B and the Flux.2 VAE, the one named for it first',
      [fm.pick(cls, 'moss', False, False, NEWER, [])['select'] for cls in ('MOSSImage', None)],
      [['qwen3.5_9b_int8_convrot.safetensors', 'flux2-vae.safetensors']] * 2)
check('441. what is not installed is said missing',
      [fm.pick(cls, preset, False, False, {'flux2-vae.safetensors': ('vae_flux2', 2)}, [])['missing']
       for cls, preset in (('QwenImage21', 'qwen21'), ('MOSSImage', 'moss'))],
      [['qwen3vl_8b', 'vae_qwen21'], ['qwen35_9b']])
check('441. with only the other family\'s VAE installed, its own is said missing',
      fm.pick('QwenImage', 'qwen', True, False, {'qwen_image_2.1_vae_bf16.safetensors':
                                                 NEWER['qwen_image_2.1_vae_bf16.safetensors']}, []),
      {'needed': ['vae_wan21'], 'select': [], 'missing': ['vae_wan21'], 'not_found': [], 'named_unused': []})
check('441. settings and Forge\'s saved choice are kept only where they are the right kind',
      fm.pick('QwenImage', 'qwen', True, False, NEWER, ['qwen_image_2.1_vae_bf16.safetensors'],
              ['qwen_image_2.1_vae_bf16.safetensors'])['select'], ['qwen_image_vae.safetensors'])

# ------------------------------------------------------------------- picking
MODULES = {
    'clip_l.safetensors': ('clip_l', 2),
    't5xxl_fp8.safetensors': ('t5xxl', 1),
    't5xxl_fp16.safetensors': ('t5xxl', 2),
    'ae.safetensors': ('vae_ae', 2),
    'qwen_image_vae.safetensors': ('vae_wan21', 2),
    'wan_2.1_vae.safetensors': ('vae_wan21', 2),
    'sdxl_vae.safetensors': ('vae_sd', 2),
}
got = fm.pick('Flux', 'flux', False, False, MODULES, [])
check('a Flux diffusion model alone needs CLIP-L, T5-XXL and the Flux VAE',
      (got['needed'], got['select'], got['missing']),
      (['clip_l', 't5xxl', 'vae_ae'],
       ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors'], []))
check('the finer weights win: fp16 over fp8', 't5xxl_fp16.safetensors' in got['select'])
check('but Forge\'s saved choice for the preset wins over that',
      fm.pick('Flux', 'flux', False, False, MODULES, ['t5xxl_fp8.safetensors'])['select'][1],
      't5xxl_fp8.safetensors')
check('a saved choice of the wrong kind is not kept - it is simply not picked',
      fm.pick('Flux', 'flux', False, False, MODULES, ['sdxl_vae.safetensors'])['select'],
      ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors'])
check('an all-in-one file needs nothing', fm.pick('Flux', 'flux', True, True, MODULES, [])['select'], [])
check('one bringing only its encoders needs only the VAE',
      fm.pick('Flux', 'flux', True, False, MODULES, [])['select'], ['ae.safetensors'])
check('where two files share a layout, the one named for the architecture is picked',
      (fm.pick('WAN21_T2V', 'wan', True, False, MODULES, [])['select'],
       fm.pick('QwenImage', 'qwen', True, False, MODULES, [])['select']),
      (['wan_2.1_vae.safetensors'], ['qwen_image_vae.safetensors']))
got = fm.pick('QwenImage', 'qwen', False, False, MODULES, [])
check('what nothing installed is, is reported, not guessed at',
      (got['select'], got['missing']), (['qwen_image_vae.safetensors'], ['qwen25_7b']))
check('with only a preset known, its class is assumed',
      fm.pick(None, 'flux', False, False, MODULES, [])['needed'], ['clip_l', 't5xxl', 'vae_ae'])

# What a model must be given from outside, said once (#464): pick() looks for
# these, and a press of several checkpoints compares them - two checkpoints
# of one preset can need different kinds. Written out here, not read back from
# pick(), which calls the same function: each class with each pair of what
# its file brings itself (text encoders, VAE), the list in pick()'s order.
NEEDED = {
    ('Flux', 'flux'): {(False, False): ['clip_l', 't5xxl', 'vae_ae'], (True, False): ['vae_ae'],
                       (False, True): ['clip_l', 't5xxl'], (True, True): []},
    ('Chroma', 'flux'): {(False, False): ['t5xxl', 'vae_ae'], (True, False): ['vae_ae'],
                         (False, True): ['t5xxl'], (True, True): []},
    ('Flux2K4B', 'klein'): {(False, False): ['qwen3_4b', 'vae_flux2'], (True, False): ['vae_flux2'],
                            (False, True): ['qwen3_4b'], (True, True): []},
    ('Flux2K9B', 'klein'): {(False, False): ['qwen3_8b', 'vae_flux2'], (True, False): ['vae_flux2'],
                            (False, True): ['qwen3_8b'], (True, True): []},
    ('SD15', 'sd'): {(False, False): [], (True, False): [], (False, True): [], (True, True): []},
    (None, 'flux'): {(False, False): ['clip_l', 't5xxl', 'vae_ae'], (True, False): ['vae_ae'],
                     (False, True): ['clip_l', 't5xxl'], (True, True): []},
}
check('needed_kinds: each class, and a preset alone, with what its file brings itself',
      {key: {pair: fm.needed_kinds(*key, *pair) for pair in pairs} for key, pairs in NEEDED.items()}, NEEDED)

# ---------------------------------------------------- the settings' choice
# A person names the files a preset should use - an fp8 text encoder where
# the full one does not fit their card. Named files beat everything else of
# their kind; only the right kind is taken, so one list can serve every
# model of a preset.
check('a setting is read as file names: commas or lines, folders dropped, no repeats',
      fm.parse_file_names(' t5xxl_fp8.safetensors,\nsub\\dir/ae.safetensors, ,ae.safetensors'),
      ['t5xxl_fp8.safetensors', 'ae.safetensors'])
got = fm.pick('Flux', 'flux', False, False, MODULES, ['t5xxl_fp16.safetensors'],
              ['T5XXL_FP8'])
check('a file named in the settings beats Forge\'s saved choice and finer weights; '
      'case and extension do not matter',
      got['select'], ['clip_l.safetensors', 't5xxl_fp8.safetensors', 'ae.safetensors'])
got = fm.pick('Flux', 'flux', False, False, MODULES, [],
              ['sdxl_vae.safetensors', 'ae.safetensors'])
check('one of a kind the model does not need is left out',
      got['select'], ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors'])
check('as a Flux setting\'s CLIP-L is for Chroma, which does not use it',
      fm.pick('Chroma', 'flux', False, False, MODULES, [], ['clip_l'])['select'],
      ['t5xxl_fp16.safetensors', 'ae.safetensors'])
got = fm.pick('Flux', 'flux', False, False, MODULES, [], ['t5xxl_q8.gguf'])
check('a name nothing installed has is reported, and the pick goes on without it',
      (got['select'], got['not_found']),
      (['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors'], ['t5xxl_q8.gguf']))
odd = {**MODULES, 'my_qwen_encoder.safetensors': (None, 0)}
got = fm.pick('QwenImage', 'qwen', False, False, odd, [], ['my_qwen_encoder'])
check('a named file this cannot identify is selected anyway, and nothing called missing',
      (got['select'], got['missing']),
      (['qwen_image_vae.safetensors', 'my_qwen_encoder.safetensors'], []))
check('but an unidentified file nobody named is never selected',
      fm.pick('QwenImage', 'qwen', False, False, odd, [])['missing'], ['qwen25_7b'])
check('nor is a named one for a model that needs nothing',
      fm.pick('Flux', 'flux', True, True, odd, [], ['my_qwen_encoder'])['select'], [])

# ------------------------------------------------------ reading module files
path = os.path.join(TESTS, 'work', 'forge_modules_t5.sft')
os.makedirs(os.path.dirname(path), exist_ok=True)
raw = json.dumps({'shared.weight': {'dtype': 'BF16', 'shape': [32128, 4096], 'data_offsets': [0, 0]},
                  'encoder.block.0.layer.0.SelfAttention.k.weight':
                      {'dtype': 'BF16', 'shape': [4096, 4096], 'data_offsets': [0, 0]}}).encode()
open(path, 'wb').write(struct.pack('<Q', len(raw)) + raw)
check('a module file is read and classified, .sft included', fi.classify_file(path), ('t5xxl', 2))

# -------------------------------------------------------------- the endpoint
db, facts = fixtures.build(WORK)
dbmod._db_instance = db
client = TestClient((lambda app: (setup_api(app), app)[1])(FastAPI()))


def forge_modules(params=None, **more):
    """A Civitai image's plan as its own route answered it until #302 removed
    the route: send.civitai_plan, through JSON, with the modules the page sent."""
    from model_manager import send
    p = {**(params or {}), **more}
    args = (db, p.get('file_path', ''), p.get('base_model', ''), p.get('version_ids', ''), p.get('hashes', ''),
            p.get('model_name', ''), p.get('vae', ''), list(p.get('module') or []), p.get('use_checkpoint') or '')
    picked = {'image_model': p['image_model']} if 'image_model' in p else {}
    try:
        answer = send.civitai_plan(*args, **({'vae_keys': p['vae_keys']} if 'vae_keys' in p else {}), **picked)
    except TypeError:                                    # before #326, which added the keys
        answer = send.civitai_plan(*args)
    return json.loads(json.dumps(answer))

host.installed_modules = lambda: {label: label for label in MODULES}
fi.classify_file = lambda path: MODULES[path]
host.saved_modules = lambda preset: []
settings = {}
fm.preferred_modules = lambda preset: fm.parse_file_names(settings.get(preset, ''))

flux_path = facts['linked_paths'][4]
db.set_architecture(flux_path, 'flux', 'Flux', False, False, '9999', file_type='Checkpoint')
import model_manager.identity_store as store             # noqa: E402
store.needs_check = lambda db_, p: None                   # already read, as stored
body = forge_modules({'file_path': flux_path})
check('for a checkpoint read as Flux: its preset, and what to select, from the file',
      (body['preset'], body['source'], body['manage_modules'], body['select']),
      ('flux', 'file', True, ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors']))

settings['flux'] = 't5xxl_fp8.safetensors, t5xxl_gone.safetensors'
body = forge_modules({'file_path': flux_path})
check('the endpoint takes the preset\'s setting, and says which names are not installed',
      (body['select'], body['not_found']),
      (['clip_l.safetensors', 't5xxl_fp8.safetensors', 'ae.safetensors'], ['t5xxl_gone.safetensors']))
settings.clear()

body = forge_modules({'base_model': 'Flux.1 D'})
check('a gallery that is not a checkpoint\'s goes by Civitai\'s baseModel',
      (body['preset'], body['source'], body['select'][:1]), ('flux', 'civitai', ['clip_l.safetensors']))

body = forge_modules({'base_model': 'Illustrious'})
check('SD and SDXL bring their own: modules are left to the image\'s VAE, as before',
      (body['preset'], body['manage_modules'], body['select']), ('xl', False, []))

body = forge_modules({'base_model': 'HiDream'})
check('and with no preset to go by, nothing is set up', (body['preset'], body['manage_modules']),
      (None, False))

# What Send makes the VAE / Text Encoder control hold: `target`, exactly - the
# page changes only what differs from it. For a model whose modules are
# managed, what pick() selects; for SD and SDXL, the image's own VAE as Forge
# lists it, or nothing.
body = forge_modules({'file_path': flux_path})
check('a managed model\'s target is what is picked for it', body['target'], body['select'])
body = forge_modules({'base_model': 'Illustrious',
                                                          'vae': 'sdxl_vae'})
check('an SDXL image\'s is its own VAE, found by its bare name',
      (body['target'], body.get('modules_not_found')), (['sdxl_vae.safetensors'], []))
body = forge_modules({'base_model': 'Illustrious',
                                                          'vae': 'vae_i_do_not_have'})
check('a VAE not installed is said, and nothing is its target',
      (body['target'], body.get('modules_not_found')), ([], ['vae_i_do_not_have']))
body = forge_modules({'base_model': 'Illustrious'})
check('and an image that names none has nothing to hold', body['target'], [])

# A VAE of another family, read from the file's own tensors, is left out and
# said (#303): an Illustrious image naming `VAE: ae` had the Flux VAE selected,
# whose 16 latent channels cannot decode an SD or SDXL model's 4.
body = forge_modules({'base_model': 'Illustrious', 'vae': 'ae'})
check('an SDXL image naming the Flux VAE: not its target, said with its kind',
      (body['target'], body.get('modules_unfit'), body.get('modules_not_found')),
      ([], [{'name': 'ae.safetensors', 'kind': 'vae_ae'}], []))
body = forge_modules({'base_model': 'SD 1.5', 'vae': 'wan_2.1_vae', 'module': ['sdxl_vae', 'qwen_image_vae']})
check('an SD image: each VAE of another family out, an SD/SDXL VAE kept',
      (body['target'], [u['name'] for u in body.get('modules_unfit') or []]),
      (['sdxl_vae.safetensors'], ['wan_2.1_vae.safetensors', 'qwen_image_vae.safetensors']))
check('nothing left out where nothing is of another family', forge_modules({'base_model': 'Illustrious', 'vae': 'sdxl_vae'}).get('modules_unfit'), [])
unread = {**MODULES, 'mystery.safetensors': (None, 0)}
host.installed_modules = lambda: {label: label for label in unread}
fi.classify_file = lambda path: unread[path]
check('a file whose kind cannot be read: selected as named',
      forge_modules({'base_model': 'Illustrious', 'vae': 'mystery'})['target'], ['mystery.safetensors'])
host.installed_modules = lambda: {label: label for label in MODULES}
fi.classify_file = lambda path: MODULES[path]

# What Forge wrote as `Module 1`, `Module 2` (#204): the only place 4,277
# stored images name their modules. Each is set up, by its kind.
def plan(**params):
    return forge_modules(params)


body = plan(base_model='Illustrious', module=['sdxl_vae'])
check('an SDXL image naming `Module 1: sdxl_vae` has it as its target',
      (body.get('target'), body.get('modules_not_found')), (['sdxl_vae.safetensors'], []))
extra = {**MODULES, 'clipG_ill.safetensors': ('clip_g', 2), 'qwen_3_06b_base.safetensors': ('qwen3_06b', 2),
         'qwen_3_06b_other.safetensors': ('qwen3_06b', 2)}
host.installed_modules = lambda: {label: label for label in extra}
fi.classify_file = lambda path: extra[path]
body = plan(base_model='Illustrious', module=['sdxl_vae', 'clipG_ill'])
check('one naming a VAE and a CLIP-G has both', body.get('target'), ['sdxl_vae.safetensors', 'clipG_ill.safetensors'])
alone = plan(base_model='Anima')['target']
body = plan(base_model='Anima', module=['wan_2.1_vae', 'qwen_3_06b_other'])
check('an Anima image\'s own VAE and text encoder take their kinds\' places, over the plan\'s pick',
      (alone, body.get('target')),
      (['qwen_3_06b_base.safetensors', 'qwen_image_vae.safetensors'],
       ['qwen_3_06b_other.safetensors', 'wan_2.1_vae.safetensors']))
settings['anima'] = 'qwen_image_vae.safetensors'
body = plan(base_model='Anima', module=['wan_2.1_vae'])
check('and over the file the settings prefer, which still fills a kind the image does not name',
      body.get('target'), ['qwen_3_06b_base.safetensors', 'wan_2.1_vae.safetensors'])
settings.clear()
body = plan(base_model='Anima', module=['clip_l', 'qwen_image_vae'])
check('a module of a kind the model does not use is left out',
      (body.get('target'), body.get('named_unused')),
      (['qwen_3_06b_base.safetensors', 'qwen_image_vae.safetensors'], ['clip_l.safetensors']))
import model_manager.send as send_said                   # noqa: E402
said, was_said = [], send_said.say
send_said.say = said.append
try:
    plan(base_model='Flux.1 D', vae='sdxl_vae')
finally:
    send_said.say = was_said
check('and the console says so, naming it: a Flux image naming an SDXL VAE',
      [line for line in said if 'sdxl_vae.safetensors' in line and 'does not use' in line] != [], True)
body = plan(base_model='Anima', module=['gone_vae', 'qwen_image_vae'])
check('one Forge does not list is said, and its kind is picked as ever',
      (body.get('target'), body.get('modules_not_found')),
      (['qwen_3_06b_base.safetensors', 'qwen_image_vae.safetensors'], ['gone_vae']))
check('232. and its stand-in is not named: a Civitai image\'s notice stays as it was', 'modules_instead' in body, False)
host.installed_modules = lambda: {label: label for label in MODULES}
fi.classify_file = lambda path: MODULES[path]

# A checkpoint that carries its own text encoders and VAE - an all-in-one
# Flux.1 or Krea 2 - gets none of them selected, and the page is told which
# it brings, to say so: an empty control read as a send that had failed.
body = forge_modules({'file_path': flux_path})
check('a checkpoint without them brings nothing', body['bundled'], [])
db.set_architecture(flux_path, 'flux', 'Flux', True, True, '9999', file_type='Checkpoint')
body = forge_modules({'file_path': flux_path})
check('an all-in-one Flux.1 brings its text encoders and VAE, and none is selected',
      (body['bundled'], body['select'], body['target']), (['clip_l', 't5xxl', 'vae_ae'], [], []))
db.set_architecture(flux_path, 'flux', 'Flux', True, False, '9999', file_type='Checkpoint')
body = forge_modules({'file_path': flux_path})
check('one with its text encoders alone gets only the VAE',
      (body['bundled'], body['select']), (['clip_l', 't5xxl'], ['ae.safetensors']))
body = forge_modules({'base_model': 'Illustrious'})
check('and SD or SDXL, which always bring their own, are not said to', body['bundled'], [])
db.set_architecture(flux_path, 'flux', 'Flux', False, False, '9999', file_type='Checkpoint')

# The gallery's own file is the primary (#134): sent from a VAE's gallery,
# that VAE is selected, whatever would have been picked; from a text
# encoder's, that encoder in its kind's place. The rest is picked as ever.
own_vae, own_sd_vae, own_te, lora_path = facts['linked_paths'][:4]
db.set_architecture(own_vae, None, None, False, False, '9999', file_type='VAE')
db.set_architecture(own_sd_vae, None, None, False, False, '9999', file_type='VAE')
db.set_architecture(own_te, None, None, False, False, '9999', file_type='Text Encoder')
db.set_architecture(lora_path, 'flux', None, False, False, '9999', file_type='LORA')
OWN = {own_vae: ('ae_own.safetensors', ('vae_ae', 1)), own_sd_vae: ('sd_own.safetensors', ('vae_sd', 2)),
       own_te: ('t5_own.safetensors', ('t5xxl', 1))}
listed = {label: label for label in MODULES}
listed.update({label: path for path, (label, _) in OWN.items()})
kinds = {**MODULES, **{path: kind for path, (_, kind) in OWN.items()}}
host.installed_modules = lambda: dict(listed)
fi.classify_file = lambda path: kinds[path]
flux_id = db.get_version(flux_path)['id']
host.checkpoint_name = lambda path: None          # no Forge here to list checkpoints


def sent_from(path, **params):
    return forge_modules({'file_path': path, **params})


body = sent_from(own_vae, version_ids=str(flux_id))
check('a VAE\'s gallery, a Flux image: that VAE, in place of the one picked, the rest as picked',
      (body['preset'], body['target']),
      ('flux', ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae_own.safetensors']))
body = sent_from(own_sd_vae, version_ids=str(flux_id))
check('a VAE takes the VAE\'s place whatever kind it is: the gallery\'s is the one asked for',
      (body['target'], body['missing']),
      (['clip_l.safetensors', 't5xxl_fp16.safetensors', 'sd_own.safetensors'], []))
body = sent_from(own_te, version_ids=str(flux_id))
check('a text encoder\'s gallery: that encoder, in its kind\'s place',
      body['target'], ['clip_l.safetensors', 't5_own.safetensors', 'ae.safetensors'])
body = sent_from(own_sd_vae, base_model='Illustrious', vae='sdxl_vae')
check('an SDXL image from a VAE\'s gallery: that VAE, not the one the image names',
      (body['preset'], body['target'], body.get('modules_not_found')), ('xl', ['sd_own.safetensors'], []))
del listed['ae_own.safetensors']
body = sent_from(own_vae, version_ids=str(flux_id))
check('a gallery\'s file Forge does not list is said, and the rest picked as ever',
      (body.get('own_not_listed'), body['target']),
      (os.path.basename(own_vae), ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors']))
listed['ae_own.safetensors'] = own_vae

# And the image's checkpoint, which a gallery that is not a checkpoint's
# never loaded: by the name Forge lists it under - or, where it cannot be
# loaded, why, for the page to say rather than send.
import model_manager.model_dirs as dirs                    # noqa: E402
import model_manager.send_plan as sp                       # noqa: E402
names = {flux_path: 'flux.safetensors [abcd1234]'}
host.checkpoint_name = lambda path: names.get(path)
body = sent_from(lora_path, version_ids=str(flux_id))
check('a LoRA\'s gallery, the image\'s checkpoint in the library: Forge\'s name for it, nothing wrong',
      (body.get('checkpoint'), body.get('checkpoint_problem')), ('flux.safetensors [abcd1234]', None))
# A checkpoint's gallery asks the same of its own file: the page guessed
# its name from a folder named Stable-diffusion, and one in any other
# folder Forge was given was never selected (#323).
body = sent_from(flux_path)
check('a checkpoint\'s gallery: its own file, by the name Forge lists it under',
      (body.get('checkpoint'), body.get('checkpoint_problem')), ('flux.safetensors [abcd1234]', None))
names.clear()
check('its own file Forge does not list, outside this WebUI\'s folders: where it is, as the gallery\'s',
      (sent_from(flux_path).get('checkpoint'), sent_from(flux_path).get('checkpoint_problem')),
      (None, {'reason': 'elsewhere', 'name': os.path.basename(flux_path), 'path': flux_path, 'own': True}))
os.rename(flux_path, flux_path + '.away')
try:
    body = sent_from(flux_path)
finally:
    os.rename(flux_path + '.away', flux_path)
check('its own file gone from disk: gone, as the gallery\'s',
      body.get('checkpoint_problem'),
      {'reason': 'gone', 'name': os.path.basename(flux_path), 'path': flux_path, 'own': True})
body = sent_from(lora_path, version_ids=str(flux_id))
check('one Forge does not list, outside this WebUI\'s folders: where it is',
      (body.get('checkpoint'), body.get('checkpoint_problem')),
      (None, {'reason': 'elsewhere', 'name': os.path.basename(flux_path), 'path': flux_path}))
here = dirs.loads_here
dirs.loads_here = sp.loads_here = lambda path, *a, **k: True
body = sent_from(lora_path, version_ids=str(flux_id))
check('one in this WebUI\'s folders that Forge does not list yet: said so',
      (body.get('checkpoint_problem') or {}).get('reason'), 'not_listed')
check('and the gallery\'s own file there, not listed yet: said so, as the gallery\'s',
      [(sent_from(flux_path).get('checkpoint_problem') or {}).get(key) for key in ('reason', 'own')],
      ['not_listed', True])

# Its file not there (#418): the row kept by a sync while its drive is away.
# Asked before Forge's list, which may still name a file whose drive went
# after its last refresh - the load would fail.
def unmapped_drive():
    import string
    return next((d + ':\\' for d in reversed(string.ascii_uppercase) if not os.path.isdir(d + ':\\')), None)


AWAY = os.path.join(unmapped_drive() or 'Q:\\', 'sd', os.path.basename(flux_path))
db.move_version(flux_path, AWAY)
names[AWAY] = 'flux.safetensors [abcd1234]'
try:
    check('a checkpoint\'s gallery, its file\'s drive away, Forge still listing it: unseen, as the gallery\'s',
          (sent_from(AWAY).get('checkpoint'), sent_from(AWAY).get('checkpoint_problem')),
          (None, {'reason': 'unseen', 'name': os.path.basename(AWAY), 'path': AWAY, 'own': True}))
    body = sent_from(lora_path, version_ids=str(flux_id))
    check('an image naming it, from another gallery: unseen, by where it was - not "not listed yet"',
          (body.get('checkpoint'), body.get('checkpoint_problem')),
          (None, {'reason': 'unseen', 'name': os.path.basename(AWAY), 'path': AWAY}))
    # A second copy of the same version, on disk: Send takes it.
    COPY = os.path.join(os.path.dirname(flux_path), 'flux_copy.safetensors')
    names[COPY] = 'flux_copy.safetensors [cc]'
    open(COPY, 'wb').write(b'copy')
    row = db.get_version(AWAY)
    db.upsert_version({'id': row['id'], 'model_id': row['model_id'], 'file_path': COPY, 'file_name': 'flux_copy.safetensors',
                       'file_size': 4, 'file_extension': '.safetensors', 'has_civitai_data': True})
    db.set_architecture(COPY, 'flux', row.get('architecture_class'), False, False, '9999', file_type='Checkpoint')
    body = sent_from(lora_path, version_ids=str(flux_id))
    check('the library holding a copy on disk: sent with it, not stopped for the one away',
          (body.get('checkpoint'), body.get('checkpoint_problem')), ('flux_copy.safetensors [cc]', None))
finally:
    if db.get_version(COPY):
        db.delete_version(COPY)
    if os.path.exists(COPY):
        os.remove(COPY)
    names.pop(COPY, None)
    names.pop(AWAY, None)
    db.move_version(AWAY, flux_path)
dirs.loads_here = sp.loads_here = here
body = sent_from(lora_path, model_name='a_checkpoint_i_lack', hashes='0123456789')
check('one the library lacks: missing, by its name',
      body.get('checkpoint_problem'), {'reason': 'missing', 'name': 'a_checkpoint_i_lack'})
body = sent_from(lora_path, version_ids=str(db.get_version(own_vae)['id']))
check('what it names as a checkpoint is not one: said so',
      body.get('checkpoint_problem'), {'reason': 'not_checkpoint'})
# An image that names none (#455): a stop for a pick, as one of your
# generations' (#408). It answered nothing, and a press that got past the
# page's disabled Send went out on whatever Forge had loaded. Decided before
# any lookup, so a lookup's failure cannot answer nothing again.
check('455. and an image that names none: a stop for a pick, nothing to load',
      (sent_from(lora_path).get('checkpoint'), sent_from(lora_path).get('checkpoint_problem')),
      (None, {'reason': 'not_named'}))
check('     a name of spaces alone, or a version id that is no number, names none either',
      sent_from(lora_path, model_name='  ', version_ids='abc').get('checkpoint_problem'), {'reason': 'not_named'})
looked_up = sp.image_checkpoint


def lookup_fails(*args, **kwargs):
    raise RuntimeError('the lookup failed')


sp.image_checkpoint = lookup_fails
try:
    names_none = sent_from(lora_path)
    names_one = sent_from(lora_path, model_name='a_checkpoint_i_lack')
finally:
    sp.image_checkpoint = looked_up
check('     its lookup failing: still a stop for a pick, never nothing to say',
      (names_none.get('checkpoint'), names_none.get('checkpoint_problem')), (None, {'reason': 'not_named'}))
check('     one that names a checkpoint, its lookup failing: nothing to say, as before (guard)',
      (names_one.get('checkpoint'), names_one.get('checkpoint_problem')), (None, None))

# An upscaler's gallery: that upscaler, as Hires fix's, by the name Forge
# lists it under (forge_host.upscaler_name); one it does not list is said.
upscaler_path = facts['linked_paths'][5]
db.set_architecture(upscaler_path, None, None, False, False, '9999', file_type='Upscaler')
upscalers = {upscaler_path: '4x-UltraSharp'}
host.upscaler_name = lambda path: upscalers.get(path)
body = sent_from(upscaler_path, version_ids=str(flux_id))
check('an upscaler\'s gallery: Forge\'s name for it, and the image\'s checkpoint as from any other',
      (body.get('upscaler'), body.get('upscaler_not_listed'), (body.get('checkpoint_problem') or {}).get('reason')),
      ('4x-UltraSharp', None, 'elsewhere'))
upscalers.clear()
body = sent_from(upscaler_path, version_ids=str(flux_id))
check('one Forge does not list: said, by its file', (body.get('upscaler'), body.get('upscaler_not_listed')),
      (None, os.path.basename(upscaler_path)))
check('and any other gallery has no upscaler to set',
      (sent_from(lora_path).get('upscaler'), sent_from(lora_path).get('upscaler_not_listed')), (None, None))

# The same upscaler twice - the WebUI's own folder and the one its
# --esrgan-models-path names - and Forge lists only the copy in the folder
# it was given. The gallery's card shows the other: it was "not listed"
# though Forge offers it (#138). Forge's name is found by any copy.
shown = db.get_version(upscaler_path) or {}
db.upsert_version({'file_path': upscaler_path, 'file_name': os.path.basename(upscaler_path), 'id': shown.get('id'),
                   'model_id': shown.get('model_id'), 'civitai_file_id': 2037845, 'has_civitai_data': True})
given = os.path.join(facts['directory'], 'given', os.path.basename(upscaler_path))
db.upsert_version({'file_path': given, 'file_name': os.path.basename(given), 'id': shown.get('id'),
                   'model_id': shown.get('model_id'), 'civitai_file_id': 2037845, 'has_civitai_data': True})
db.set_architecture(given, None, None, False, False, '9999', file_type='Upscaler')
upscalers.clear()
upscalers[given] = '4x-UltraSharp'
body = sent_from(upscaler_path, version_ids=str(flux_id))
check('the gallery\'s copy not listed, another copy of the file listed: Forge\'s name, by that copy',
      (body.get('upscaler'), body.get('upscaler_not_listed')), ('4x-UltraSharp', None))
upscalers.clear()
body = sent_from(upscaler_path, version_ids=str(flux_id))
check('no copy listed: said, by the gallery\'s file, as before',
      (body.get('upscaler'), body.get('upscaler_not_listed')), (None, os.path.basename(upscaler_path)))
upscalers[upscaler_path] = 'own copy'
upscalers[given] = 'other copy'
check('the gallery\'s own copy listed: its name, first',
      sent_from(upscaler_path, version_ids=str(flux_id)).get('upscaler'), 'own copy')
# Copies whose Civitai file id was never learned: found by their version.
nameless_shown, nameless_given = (os.path.join(facts['directory'], d, 'nameless_up.pth') for d in ('own', 'given'))
for path in (nameless_shown, nameless_given):
    db.upsert_version({'file_path': path, 'file_name': 'nameless_up.pth', 'id': 777001, 'model_id': 777000,
                       'has_civitai_data': True})
    db.set_architecture(path, None, None, False, False, '9999', file_type='Upscaler')
upscalers.clear()
upscalers[nameless_given] = 'by version'
check('copies with no file id: found by their version',
      sent_from(nameless_shown, version_ids=str(flux_id)).get('upscaler'), 'by version')
# A version of two files - this one, and a sibling - both listed: the very
# file's copy is Forge's name, not the sibling's, stored first though it is.
trio = {d: os.path.join(facts['directory'], d, f) for d, f in
        (('shown', 'x4.pth'), ('sibling', 'x2.pth'), ('exact', 'x4.pth'))}
for key, file_id in (('shown', 888011), ('sibling', 888012), ('exact', 888011)):
    db.upsert_version({'file_path': trio[key], 'file_name': os.path.basename(trio[key]), 'id': 888001,
                       'model_id': 888000, 'civitai_file_id': file_id, 'has_civitai_data': True})
    db.set_architecture(trio[key], None, None, False, False, '9999', file_type='Upscaler')
upscalers.clear()
upscalers.update({trio['sibling']: 'sibling x2', trio['exact']: 'exact x4'})
check('the very file before another of its version',
      sent_from(trio['shown'], version_ids=str(flux_id)).get('upscaler'), 'exact x4')
host.installed_modules = lambda: {label: label for label in MODULES}
fi.classify_file = lambda path: MODULES[path]

labels = ['sdxl_vae.safetensors', 'vae-ft-mse-840000-ema-pruned.safetensors', 'ae.safetensors']
check('a VAE name is matched as the file, the file less its extension, or the start of one',
      [getattr(fm, 'match_module', getattr(fm, 'match_vae', None))(n, labels) for n in ('ae.safetensors', 'SDXL_VAE', 'vae-ft-mse-840000', 'nope', '')],
      ['ae.safetensors', 'sdxl_vae.safetensors', 'vae-ft-mse-840000-ema-pruned.safetensors', None, None])

# What Forge holds, to check a change took: its setting, as the labels it shows.
shared = sys.modules['modules.shared']
shared.opts.forge_additional_modules = ['C:/models/VAE/ae.safetensors', 'C:/models/text_encoder/clip_l.safetensors']
check('what Forge holds is read from its setting, by file name',
      client.get('/model-manager/forge-modules/current').json()['modules'],
      ['ae.safetensors', 'clip_l.safetensors'])
del shared.opts.forge_additional_modules
check('and where there is no such setting, nothing is claimed',
      client.get('/model-manager/forge-modules/current').json()['modules'], None)

# ------------------------------------------------- one plan for every Send (#302)
from model_manager.send import named_modules            # noqa: E402

# The VAEs an image names, read as the page read them (modulesFromMeta in
# send.mjs, ported): JavaScript's truth - an empty list is true - its order
# of fields, and Module N by number.
check('a VAE field naming the checkpoint\'s own names nothing',
      named_modules({'VAE': 'Default (model)'}), [])
check('a VAE named is trimmed', named_modules({'VAE': ' sdxl_vae.safetensors '}), ['sdxl_vae.safetensors'])
check('the first field that says anything is the one read, as `||` read it: a number there, and none',
      named_modules({'Vae': 5, 'vae': 'later.safetensors'}), [])
check('an empty list says something too', named_modules({'VAE': [], 'vae_name': 'later.safetensors'}), [])
check('else a ComfyUI list\'s first file, else a VAE among the resources',
      (named_modules({'vaes': ['automatic', 'ae.safetensors']}),
       named_modules({'resources': [{'type': 'lora', 'name': 'x'}, {'type': 'vae', 'name': 'res_vae'}]})),
      (['ae.safetensors'], ['res_vae']))
check('then each Module N by its number, each name once whatever its case',
      named_modules({'VAE': 'ae', 'Module 10': 'c', 'Module 2': 'b', 'Module 1': 'AE'}), ['ae', 'b', 'c'])

# An image's VAE named another way (#326): with a folder in front (927 of one
# library's images), another extension (500), a Civitai version (554 AIR ids,
# 1,245 civitaiResources entries) or a hash (97 resources entries, 287 A1111
# `VAE hash`). Forge lists a file by its name alone.
mm = getattr(fm, 'match_module', None)
check('a name with a folder in front, either slash, or an AIR id\'s Hugging Face path: its file',
      [mm(n, labels) for n in ('Wan\\ae.safetensors', 'SDXL/sdxl_vae', 'qwen\\vae-ft-mse-840000',
                              'urn:air:other:vae:huggingface:Comfy-Org/x@main/split_files/vae/ae.safetensors')],
      ['ae.safetensors', 'sdxl_vae.safetensors', 'vae-ft-mse-840000-ema-pruned.safetensors', 'ae.safetensors'])
check('a name in another model format: the same name in the format listed',
      [mm('sdxl_vae.ckpt', labels), mm('XL\\sdxl_vae.pt', labels), mm('sdxl_vae.vae.pt', labels)],
      ['sdxl_vae.safetensors', 'sdxl_vae.safetensors', None])
check('of two formats of one name, the .safetensors file; of neither, the first Forge lists',
      [mm('vae-ft.pt', ['vae-ft.ckpt', 'vae-ft.safetensors']), mm('b.bin', ['b.pt', 'b.ckpt'])],
      ['vae-ft.safetensors', 'b.ckpt'])
check('a name that is no file here still matches nothing', [mm('Wan\\nope.safetensors', labels), mm('nope.ckpt', labels)],
      [None, None])

from model_manager import send as send_mod             # noqa: E402
keys = getattr(send_mod, 'vae_keys', lambda meta: None)
check('the hashes an image gives for its VAE, and the VAE versions civitaiResources lists',
      keys({'VAE': 'renamed.safetensors', 'VAE hash': '735e4c3a44',
            'resources': [{'type': 'vae', 'name': 'other', 'hash': 'aaaa'}, {'type': 'lora', 'name': 'l', 'hash': 'bbbb'}],
            'civitaiResources': [{'type': 'VAE', 'modelVersionId': 88156}, {'type': 'LORA', 'modelVersionId': 1}]}),
      {'name': 'renamed.safetensors', 'hashes': ['735e4c3a44'], 'versions': [88156]})
check('a resources entry\'s hash is its VAE\'s, where that entry names it',
      keys({'resources': [{'type': 'vae', 'name': 'Concepts/SDXL_VAE', 'hash': 'f723fec0b7d3'}]}),
      {'name': 'Concepts/SDXL_VAE', 'hashes': ['f723fec0b7d3'], 'versions': []})
check('no data, nothing', keys(None), {'name': None, 'hashes': [], 'versions': []})

sd_own_version = db.get_version(own_sd_vae)['id']
db.store_file_hashes(own_sd_vae, {'SHA256': '735E4C3A447A' + '0' * 52, 'AutoV2': '735E4C3A44', 'AutoV3': 'F723FEC0B7D3'}, None)
host.installed_modules = lambda: dict(listed)          # the library's own SD VAE among Forge's list
fi.classify_file = lambda path: kinds[path]
ill = {'base_model': 'Illustrious'}
by = lambda **kw: forge_modules({**ill, **kw})          # noqa: E731
body = by(vae='renamed_copy.safetensors', module=['renamed_copy.safetensors'],
          vae_keys={'name': 'renamed_copy.safetensors', 'hashes': ['735e4c3a44'], 'versions': []})
check('a VAE named by no file here, found by its A1111 hash: selected, not said missing',
      (body['target'], body.get('modules_not_found')), (['sd_own.safetensors'], []))
body = by(module=['Concepts/Styles/SDXL_VAE_-_SDXL-VAE'],
          vae_keys={'name': 'Concepts/Styles/SDXL_VAE_-_SDXL-VAE', 'hashes': ['F723FEC0B7D3'], 'versions': []})
check('or by its resources entry\'s AutoV3', (body['target'], body.get('modules_not_found')), (['sd_own.safetensors'], []))
body = by(module=['sdxl_vae'], vae_keys={'name': 'sdxl_vae', 'hashes': ['735e4c3a44'], 'versions': []})
check('a name that finds a file wins over the hash: A1111\'s VAE hash named the other family 277 times in 449',
      body['target'], ['sdxl_vae.safetensors'])
body = by(module=['sdxl_vae'], vae_keys={'name': 'sdxl_vae', 'hashes': ['0123456789'], 'versions': []})
check('a hash no file here has: the name, as before', body['target'], ['sdxl_vae.safetensors'])
air = f'urn:air:sdxl:vae:civitai:1@{sd_own_version}'
body = by(module=[air], vae_keys={'name': air, 'hashes': [], 'versions': []})
check('a Civitai AIR id: the library\'s file of that version', (body['target'], body.get('modules_not_found')),
      (['sd_own.safetensors'], []))
body = by(module=['urn:air:sdxl:vae:civitai:1@99999999'], vae_keys={'name': 'urn:air:sdxl:vae:civitai:1@99999999', 'hashes': [], 'versions': []})
check('one of a version the library lacks: said missing, as before', (body['target'], body.get('modules_not_found')),
      ([], ['urn:air:sdxl:vae:civitai:1@99999999']))
body = by(vae_keys={'name': None, 'hashes': [], 'versions': [sd_own_version]})
check('no VAE named, its version in civitaiResources: the library\'s file of it',
      (body['target'], body.get('modules_not_found')), (['sd_own.safetensors'], []))
body = by(module=['sdxl_vae'], vae_keys={'name': 'sdxl_vae', 'hashes': [], 'versions': [sd_own_version]})
check('a VAE found by its name wins over civitaiResources', body['target'], ['sdxl_vae.safetensors'])
body = by(module=['gone_vae'], vae_keys={'name': 'gone_vae', 'hashes': [], 'versions': [sd_own_version]})
check('a name found nowhere: civitaiResources\' version, the name not said missing',
      (body['target'], body.get('modules_not_found')), (['sd_own.safetensors'], []))
db.store_images(flux_id, 1, [{'id': 990003, 'url': 'https://image.civitai.com/x/990003.jpeg', 'width': 512, 'height': 512,
                              'nsfwLevel': 1, 'type': 'image',
                              'meta': {'prompt': 'a lighthouse',
                                       'civitaiResources': [{'type': 'VAE', 'modelVersionId': sd_own_version}]}}])
check('the route reads them from the image\'s stored record',
      client.get('/model-manager/send/plan', params={'kind': 'civitai', 'image': 990003, **ill}).json().get('target'),
      ['sd_own.safetensors'])
host.installed_modules = lambda: {label: label for label in MODULES}
fi.classify_file = lambda path: MODULES[path]

# A Civitai image sent from a LoRA's gallery: the new route reads the image's
# VAEs from its stored record, and answers what the old one did when the
# page sent them.
db.store_images(flux_id, 1, [{'id': 990001, 'url': 'https://image.civitai.com/x/990001.jpeg', 'width': 512,
                              'height': 512, 'nsfwLevel': 1, 'type': 'image',
                              'meta': {'prompt': 'a lighthouse', 'vaes': ['ae.safetensors'], 'Module 1': 'clip_l',
                                       'Module 2': 'gone_te'}}])
host.checkpoint_name = lambda path: 'flux.safetensors [abcd1234]' if path == flux_path else None
asked = {'file_path': lora_path, 'base_model': 'Flux.1 D', 'version_ids': str(flux_id)}
new = client.get('/model-manager/send/plan', params={'kind': 'civitai', 'image': 990001, **asked}).json()
old = forge_modules({**asked, 'module': ['ae.safetensors', 'clip_l', 'gone_te']})
check('a Civitai image\'s plan from the one route is civitai_plan\'s with the modules its record names, its kind and its VAE',
      new, {**old, 'kind': 'civitai', 'named_vae': 'ae.safetensors'})
check('and it reads the image\'s modules from its record: one this WebUI lacks is named',
      (new['checkpoint'], new['target'], new['modules_not_found']),
      ('flux.safetensors [abcd1234]', ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors'], ['gone_te']))
check('an image the library has no record of: 404',
      client.get('/model-manager/send/plan', params={'kind': 'civitai', 'image': 990002, **asked}).status_code, 404)
check('a kind there is none of: 400',
      client.get('/model-manager/send/plan', params={'kind': 'painting'}).status_code, 400)

# A weight Forge's paste would refuse (#315), named by the plan before
# anything in Forge changes, with its closest number; and the text route,
# which Forge's own paste button uses, sends it mended when asked. Forge's
# reader stood in (weight_reader).
import weight_reader                                     # noqa: E402
restore_reader = weight_reader.install(host)
db.store_images(flux_id, 1, [{'id': 990004, 'url': 'https://image.civitai.com/x/990004.jpeg', 'width': 512,
                              'height': 512, 'nsfwLevel': 1, 'type': 'image',
                              'meta': {'prompt': 'a lighthouse, (stormy sky:.1.1)', 'negativePrompt': 'lowres',
                                       'vaes': ['ae.safetensors'], 'steps': 20, 'sampler': 'Euler', 'cfgScale': 7}}])
refused_plan = client.get('/model-manager/send/plan', params={'kind': 'civitai', 'image': 990004, **asked}).json()
check('315. a Civitai image\'s plan names the weight Forge cannot read, and its closest number',
      refused_plan.get('prompt_problem'),
      {'weights': [{'was': '(stormy sky:.1.1)', 'now': '(stormy sky:1.1)', 'negative': False}], 'mendable': True,
       'error': "could not convert string to float: '.1.1'"})


def refuses_mended_too(text):
    # A reader that refuses the mended text as well, as for a weight the record's prompt does not hold.
    if '(stormy sky:1.1)' in text:
        raise ValueError("could not convert string to float: '..'")
    return weight_reader.parse_generation_parameters(text)


host.parse_generation_parameters = refuses_mended_too
check('    where Forge refuses the mended text too, the weights are named, not mendable',
      (client.get('/model-manager/send/plan', params={'kind': 'civitai', 'image': 990004, **asked}).json()
       .get('prompt_problem') or {}).get('mendable'), False)
host.parse_generation_parameters = weight_reader.parse_generation_parameters
check('    one with nothing refused has no such key: its plan unchanged (guard)',
      'prompt_problem' in client.get('/model-manager/send/plan',
                                     params={'kind': 'civitai', 'image': 990001, **asked}).json(), False)
texts = {mend: client.get('/model-manager/send/plan', params={'kind': 'civitai', 'image': 990004, 'text': 1,
                                                              **({'mend': 'true'} if mend else {})}).json()
         for mend in (False, True)}
check('    the text route sends it mended when asked, and as stored when not',
      [texts[True].get('text', '').split('\n')[0], texts[False].get('text', '').split('\n')[0]],
      ['a lighthouse, (stormy sky:1.1)', 'a lighthouse, (stormy sky:.1.1)'])
check('    and answers no prompts of its own', 'prompts' in texts[True], False)

# ------------------------------------ a Civitai Browser image, fetched (#458)
# Never stored: its Send names it `live`, and the plan and the text are built
# from its record fetched from Civitai for each request, once - two requests -
# never the database. Civitai stood in (civitai_image_stub): 990010 holds the
# record stored above as 990004, so each answer can be held to the stored
# one's; 990004 is held there with other data, which a stored Send must not
# read; 990011 Civitai does not have.
import civitai_image_stub                                # noqa: E402
stand = civitai_image_stub.install()
stored_990004 = db.filled_records([990004])[0]
live_item = {k: v for k, v in stored_990004.items() if k != 'meta'}
stand.images[990010] = {**live_item, 'id': 990010, 'meta': None}
stand.data[990010] = {'meta': {k: v for k, v in stored_990004['meta'].items()}}
stand.images[990004] = {**live_item, 'meta': None}
stand.data[990004] = {'meta': {'prompt': 'another prompt at Civitai', 'steps': 50}}
live_plan = client.get('/model-manager/send/plan',
                       params={'kind': 'civitai', 'image': 990010, 'live': 'true', **asked}).json()
# Live, the plan also hands back the record's resource list as filled, for
# the page to complete its copy (#481's follow-up): everything else the stored copy's.
check('458. a Browser image\'s plan: the stored copy\'s, its weight question (#315) included - and its resource list',
      ({k: v for k, v in live_plan.items() if k != 'resources'}, live_plan.get('resources')),
      (refused_plan, stored_990004['meta'].get('civitaiResources') or []))
check('    Civitai asked once for the request - the image, with its data (#459) - the weight check included',
      [c[0] for c in stand.calls], ['image'])
stand.calls.clear()
live_text = client.get('/model-manager/send/plan', params={'kind': 'civitai', 'image': 990010, 'text': 1,
                                                           'live': 'true', 'usual': 'true',
                                                           'use_checkpoint': 'flux.safetensors [abcd1234]'}).json()
stored_text = client.get('/model-manager/send/plan', params={'kind': 'civitai', 'image': 990004, 'text': 1,
                                                             'usual': 'true',
                                                             'use_checkpoint': 'flux.safetensors [abcd1234]'}).json()
check('    its text for Forge\'s paste button: the stored copy\'s', live_text, stored_text)
check('    Civitai asked once for it, a pick\'s usual settings asking nothing more',
      [c[0] for c in stand.calls], ['image'])
stand.calls.clear()
check('    a stored image\'s Send reads the database, though Civitai holds other data for its id (guard)',
      (client.get('/model-manager/send/plan', params={'kind': 'civitai', 'image': 990004, **asked}).json(),
       stand.calls), (refused_plan, []))
gone_words = 'Civitai no longer has this image, so it cannot be sent.'
check('    one Civitai no longer has: the plan answers why, and nothing else',
      client.get('/model-manager/send/plan', params={'kind': 'civitai', 'image': 990011, 'live': 'true',
                                                     **asked}).json(),
      {'success': True, 'kind': 'civitai', 'image_problem': {'reason': 'gone', 'message': gone_words}})
gone_text = client.get('/model-manager/send/plan', params={'kind': 'civitai', 'image': 990011, 'text': 1,
                                                           'live': 'true'})
check('    and the text route says it, for the page to say',
      (gone_text.status_code, gone_text.json()),
      (200, {'success': False, 'error': gone_words, 'image_problem': {'reason': 'gone', 'message': gone_words}}))
stand.restore()
restore_reader()

# The library's checkpoint the image names is looked up once a plan: the
# model to set up for and the checkpoint to load both start from it.
named_by = db.versions_named_by
lookups = []
db.versions_named_by = lambda *args, **kw: lookups.append(args) or named_by(*args, **kw)
forge_modules(asked)
db.versions_named_by = named_by
check('from a LoRA\'s gallery, the image\'s checkpoint looked up once, not once for each', len(lookups), 1)

# ------------------------------------------ a checkpoint picked (#377)
# Picked in the Resources dialog, by Forge's name: it stands for the image's
# checkpoint. A pick of another model takes none of the image's VAE and text
# encoders - its family's instead - and the model is "another" where the
# page knows none for the image.
xl_path = facts['linked_paths'][6]
db.set_architecture(xl_path, 'xl', 'SDXL', False, False, '9999', file_type='Checkpoint')
xl_id = db.get_version(xl_path)['id']
FORGE = {'flux.safetensors [abcd1234]': flux_path, 'sdxl.safetensors [5678]': xl_path}
host.checkpoint_file = lambda name: FORGE.get(name)
host.checkpoint_name = lambda path: next((n for n, p in FORGE.items() if p == path), None)
host.installed_modules = lambda: dict(listed)
fi.classify_file = lambda path: kinds[path]
flux_model = db.get_version(flux_path)['model_id']
flux_image = {'file_path': lora_path, 'version_ids': '2999', 'module': ['ae.safetensors', 'clip_l.safetensors',
                                                                    't5xxl_fp8.safetensors']}
body = forge_modules({**flux_image, 'use_checkpoint': 'sdxl.safetensors [5678]', 'image_model': flux_model})
check('5. a Flux image sent with an SDXL pick: the pick\'s family, named instead, none of the image\'s T5, CLIP or ae',
      (body['preset'], body['checkpoint'], body['instead'], body['pick'], body['other_model'], body['target']),
      ('xl', 'sdxl.safetensors [5678]', os.path.basename(xl_path), 'model', True, []))
body = forge_modules({'file_path': lora_path, 'version_ids': str(xl_id), 'module': ['sdxl_vae.safetensors'],
                      'use_checkpoint': 'flux.safetensors [abcd1234]', 'image_model': 1})
check('   an SDXL image sent with a Flux pick: the Flux pick\'s ae and T5 picked, not the image\'s SDXL VAE',
      (body['preset'], body['target']), ('flux', ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors']))
body = forge_modules({**flux_image, 'use_checkpoint': 'flux.safetensors [abcd1234]', 'image_model': flux_model})
check('7. a pick of the image\'s own model: its modules kept, as named',
      (body['pick'], body['other_model'], body['target']),
      ('version', False, ['clip_l.safetensors', 't5xxl_fp8.safetensors', 'ae.safetensors']))
body = forge_modules({**flux_image, 'use_checkpoint': 'flux.safetensors [abcd1234]'})
check('8. the same pick, the page knowing no model for the image\'s checkpoint: another model\'s, modules dropped',
      (body['pick'], body['other_model'], body['target']),
      ('model', True, ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors']))
body = forge_modules({'file_path': lora_path, 'use_checkpoint': 'flux.safetensors [abcd1234]'})
check('455. an image that names no checkpoint, sent with a pick: the pick, no stop, another model\'s (guard)',
      (body.get('checkpoint'), body.get('checkpoint_problem'), body.get('pick'), body.get('other_model')),
      ('flux.safetensors [abcd1234]', None, 'model', True))
# A pick of the checkpoint gallery's own file (#455): the image's own there, as
# that gallery's Send loads it - pick_kind went by what the image names alone,
# and called it another model's.
body = forge_modules({'file_path': xl_path, 'use_checkpoint': 'sdxl.safetensors [5678]'})
check('455. a pick of a checkpoint gallery\'s own file: the image\'s own there, nothing said instead',
      (body.get('checkpoint'), body.get('instead'), body.get('pick'), body.get('other_model')),
      ('sdxl.safetensors [5678]', None, None, False))
body = forge_modules({'file_path': xl_path, 'use_checkpoint': 'flux.safetensors [abcd1234]'})
check('10. a pick in a checkpoint\'s gallery takes the gallery file\'s place',
      (body['checkpoint'], body['preset'], body['checkpoint_problem']), ('flux.safetensors [abcd1234]', 'flux', None))
# A pick no sync has recorded (#404): Forge lists it, the library has no row.
# Its header is read, nothing stored - with no family it got no preset and no
# modules, while the notice said they were its family's.
from model_manager.architecture import Architecture    # noqa: E402
unrecorded = os.path.join(os.path.dirname(flux_path), 'flux_unrecorded.safetensors')
unreadable = os.path.join(os.path.dirname(flux_path), 'odd_unrecorded.safetensors')
for path in (unrecorded, unreadable):
    open(path, 'wb').write(b'x')
FORGE.update({'flux_unrecorded.safetensors [u1]': unrecorded, 'odd_unrecorded.safetensors [u2]': unreadable})
real_identify = fi.identify
fi.identify = lambda path, *a, **k: (Architecture('flux', 'Flux', False, False) if path == unrecorded
                                     else Architecture(None, None, False, False, 'Unknown') if path == unreadable
                                     else real_identify(path, *a, **k))
try:
    body = forge_modules({**flux_image, 'version_ids': str(xl_id), 'module': ['sdxl_vae.safetensors'],
                          'use_checkpoint': 'flux_unrecorded.safetensors [u1]', 'image_model': 1})
    check('404. an SDXL image sent with a Flux pick no sync has recorded: its file read, the Flux preset and modules',
          (body['preset'], body['pick'], body['target']),
          ('flux', 'model', ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors']))
    check('    and nothing stored: the library still has no row for it', db.get_version(unrecorded), None)
    body = forge_modules({**flux_image, 'version_ids': str(xl_id), 'module': ['sdxl_vae.safetensors'],
                          'use_checkpoint': 'odd_unrecorded.safetensors [u2]', 'image_model': 1})
    check('    one whose header gives no family: no preset, no modules, as before - the notice says why',
          (body['preset'], body['pick'], body['target']), (None, 'model', []))
finally:
    fi.identify = real_identify
    for name, path in (('flux_unrecorded.safetensors [u1]', unrecorded), ('odd_unrecorded.safetensors [u2]', unreadable)):
        FORGE.pop(name, None)
        os.remove(path)
body = sent_from(own_sd_vae, version_ids=str(xl_id), use_checkpoint='flux.safetensors [abcd1234]')
check('    in an SD VAE\'s gallery, a Flux pick: the gallery\'s VAE left out and said, Flux\'s ae in its place',
      (body['target'], body['modules_unfit']),
      (['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors'], [{'name': 'sd_own.safetensors', 'kind': 'vae_sd'}]))
body = sent_from(own_vae, version_ids=str(xl_id), use_checkpoint='flux.safetensors [abcd1234]')
check('    a Flux VAE\'s gallery, a Flux pick: kept, the family takes it',
      (body['target'], body['modules_unfit']), (['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae_own.safetensors'], []))
body = sent_from(own_te, version_ids=str(flux_id), use_checkpoint='sdxl.safetensors [5678]')
check('    a text encoder\'s gallery, an SDXL pick: the encoder left out and said - SDXL brings its own',
      (body['target'], body['modules_unfit']), ([], [{'name': 't5_own.safetensors', 'kind': 't5xxl'}]))
body = sent_from(own_sd_vae, version_ids=str(flux_id), use_checkpoint='sdxl.safetensors [5678]')
check('    an SD VAE\'s gallery, an SDXL pick: kept', (body['target'], body['modules_unfit']), (['sd_own.safetensors'], []))
picked_route = client.get('/model-manager/send/plan', params={
    'kind': 'civitai', 'image': 990001, 'file_path': lora_path, 'version_ids': str(flux_id),
    'use_checkpoint': 'sdxl.safetensors [5678]', 'image_model': 1}).json()
check('5. on the one route: no VAE named for a WebUI without the VAE / Text Encoder control - it is the image\'s',
      (picked_route.get('other_model'), picked_route.get('named_vae')), (True, None))
host.installed_modules = lambda: {label: label for label in MODULES}
fi.classify_file = lambda path: MODULES[path]

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
