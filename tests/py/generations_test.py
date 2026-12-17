"""
Recording the images you generate: model_manager.generations, driven the way
Forge drives it - its hooks in the order Forge calls them, with stand-ins for
Forge's objects - into the fixture library.

What matters most is which saves are recorded. Forge saves a result, and with
it grids, inpaint masks and the "before hires fix" copies, and ControlNet its
maps; only results are recorded, and a result is known by the object every
script's postprocess_image_after_composite is handed, because the image in it
can be replaced after ours sees it - forge-helpers' hires cap does.
"""
import copy
import dataclasses
import json
import os
import re
import sqlite3
import sys
import types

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
import model_manager.gallery as gallery_module        # noqa: E402
# Pages of one generation, below the settings' 5, to page this suite's few (#230).
gallery_module.MIN_PAGE_SIZE = 1
from model_manager.db.library import LIBRARY             # noqa: E402
from model_manager import generations                    # noqa: E402
from model_manager import console                        # noqa: E402
from model_manager.nsfw import PG, PROMPT_LEVEL          # noqa: E402

WORK = os.path.join(TESTS, 'work', 'generations')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


db, facts = fixtures.build(WORK)
dbmod._db_instance = db
check('the database has the generation tables',
      sorted(r[0] for r in db._get_connection().execute(
          "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'generation%'")),
      ['generation_details', 'generation_image_details', 'generation_images', 'generation_images_removed',
       'generation_input_files', 'generation_params', 'generation_prompts', 'generation_resources',
       'generation_sources',
       'generation_thumbnails',
       'generations'])

# ------------------------------------------------------------ Forge, stood in
CHECKPOINT = facts['linked_paths'][0]
LORA_A = facts['linked_paths'][1]
LORA_B = os.path.join(WORK, 'models', 'Lora', 'not_in_library.safetensors')
VAE = os.path.join(WORK, 'models', 'VAE', 'sdxl_vae.safetensors')
OUT = os.path.join(WORK, 'outputs')

shared = sys.modules['modules.shared']
# Forge spells the checkpoint as it likes; Windows does not mind the case.
shared.sd_model = types.SimpleNamespace(sd_checkpoint_info=types.SimpleNamespace(
    filename=CHECKPOINT.upper() if os.name == 'nt' else CHECKPOINT, sha256='abc123'))
opts.forge_additional_modules = [VAE]

networks = types.ModuleType('networks')
sys.modules['networks'] = networks


def lora(name, path=None):
    """A LoRA Forge loaded, as its LoRA extension makes one: at 1.0 whatever
    the tag said (network.py) - the tag's weight goes only into the model (#392)."""
    return types.SimpleNamespace(name=name, te_multiplier=1.0, unet_multiplier=1.0,
                                 network_on_disk=types.SimpleNamespace(filename=path))


# Forge's parser is not here; this one reads what the tests write.
def parse(infotext):
    lines = infotext.split('\n')
    parsed = {'Prompt': lines[0]}
    for line in lines[1:]:
        if line.startswith('Negative prompt: '):
            parsed['Negative prompt'] = line[len('Negative prompt: '):]
        else:
            for pair in line.split(', '):
                key, _, value = pair.partition(': ')
                parsed[key] = value
    return parsed


generations.parse_generation_parameters = parse


class Image(object):
    """A PIL image, as far as the hooks look at one."""
    def __init__(self, label, size=(832, 1216)):
        self.label, (self.width, self.height) = label, size

    def getpixel(self, xy):
        return 0


@dataclasses.dataclass
class Processing:
    """StableDiffusionProcessingTxt2Img, as far as the hooks look at one."""
    prompt: str = 'a {fox|cat}'
    negative_prompt: str = 'blurry'
    styles: list = dataclasses.field(default_factory=lambda: ['Cinematic'])
    n_iter: int = 2
    batch_size: int = 2
    width: int = 832
    height: int = 1216
    steps: int = 30
    enable_hr: bool = False
    sd_model: object = None
    extra_generation_params: dict = dataclasses.field(default_factory=dict)
    script_args: list = dataclasses.field(default_factory=list)
    scripts: object = None


class PP(object):
    """PostprocessImageArgs: one object, handed to every script in turn."""
    def __init__(self, image, index):
        self.image, self.index = image, index


class Always(object):
    def __init__(self, title, start, end):
        self._title, self.args_from, self.args_to = title, start, end

    def title(self):
        return self._title


def save(p, image, name):
    """images.save_image: the path on the image, then on_image_saved."""
    image.already_saved_as = os.path.join(OUT, name)
    os.makedirs(OUT, exist_ok=True)
    with open(image.already_saved_as, 'wb') as f:
        f.write(b'an image: ' + name.encode())
    generations.image_saved(types.SimpleNamespace(
        image=image, p=p, filename=image.already_saved_as,
        pnginfo={'parameters': getattr(image, 'infotext', None)}))


counter = [0]


def generate(p, prompts, loras_by_iteration, replace=(), extra_saves=True, video=None,
             names=None, seeds=None, subseeds=None):
    """Drive one generation through the hooks, as processing.py does. Its
    files are numbered on from the last, as Forge numbers them, unless names
    says otherwise; its seeds 1000 and 5000 on, unless seeds and subseeds do."""
    generations.before_process(p)
    # Styles are merged, then Dynamic Prompts rewrites the prompts - and p.prompt.
    p.prompt = 'a {fox|cat}, cinematic'
    p.all_prompts = prompts
    p.all_negative_prompts = ['blurry'] * len(prompts)
    p.all_seeds = list(seeds) if seeds else [1000 + i for i in range(len(prompts))]
    p.all_subseeds = list(subseeds) if subseeds else [5000 + i for i in range(len(prompts))]
    generations.process(p)
    for n in range(p.n_iter):
        p.iteration = n
        networks.loaded_networks = loras_by_iteration[n]
        generations.process_batch(p)
        for b in range(p.batch_size):
            index = n * p.batch_size + b
            pp = PP(Image('sampled %d' % index), index)
            generations.result_ready(p, pp)
            if index in replace:                 # a later script's hook
                pp.image = Image('resized %d' % index, (1664, 2432))
            pp.image.infotext = '%s\nNegative prompt: blurry\nSteps: 30, Sampler: Euler, Seed: %d' % (
                prompts[index], p.all_seeds[index])
            if names:
                name = names[index]
            else:
                name = '%05d.png' % counter[0]
                counter[0] += 1
            save(p, pp.image, name)
            if extra_saves:
                mask = Image('mask %d' % index)
                mask.infotext = pp.image.infotext
                save(p, mask, '%05d-mask.png' % index)
    if extra_saves:
        grid = Image('grid')
        grid.infotext = 'grid'
        save(p, grid, 'grid-0001.png')
        # ControlNet saves its maps without p.
        detected = Image('canny')
        detected.already_saved_as = os.path.join(OUT, 'canny.png')
        generations.image_saved(types.SimpleNamespace(image=detected, p=None,
                                                      filename=detected.already_saved_as,
                                                      pnginfo={}))
    return generations.postprocess(p, types.SimpleNamespace(video_path=video))


# ---------------------------------------------------------------- a generation
p = Processing()
p.scripts = types.SimpleNamespace(alwayson_scripts=[Always('ADetailer', 0, 2)])
p.script_args = [True, {'ad_model': 'face_yolov8n.pt', 'image': Image('input')}]
PROMPTS = ['a fox, cinematic <lora:a:0.7>', 'a cat, cinematic <lora:a:0.7>',
           'a fox, cinematic <lora:b:0.5:0.2>', 'a cat, cinematic <lora:b:0.5:0.2>']
generation_id = generate(p, PROMPTS, [[lora('a', LORA_A)], [lora('b', LORA_B)]],
                         replace={1})
check('a generation is recorded', isinstance(generation_id, int))
g = db.get_generation(generation_id)

check('with the prompt as typed, not as styles and Dynamic Prompts left it',
      (g['prompt'], g['negative_prompt'], g['styles']), ('a {fox|cat}', 'blurry', ['Cinematic']))
check('its shape', (g['mode'], g['n_iter'], g['batch_size'], g['width'], g['height'],
                    g['image_count']), ('txt2img', 2, 2, 832, 1216, 4))
check('only its results: not the masks, the grid or ControlNet\'s map',
      [os.path.basename(i['path']) for i in g['images']],
      ['00000.png', '00001.png', '00002.png', '00003.png'])
check('a result a later script replaced is still recorded, at its final size',
      (g['images'][1]['width'], g['images'][1]['height']), (1664, 2432))
check('each with its own prompt, seed and place in the batch',
      [(i['prompt'], i['seed'], i['position'], i['iteration']) for i in g['images']],
      [(PROMPTS[0], 1000, 0, 0), (PROMPTS[1], 1001, 1, 0),
       (PROMPTS[2], 1002, 2, 1), (PROMPTS[3], 1003, 3, 1)])
check('and the infotext written into its file, word for word',
      g['images'][2]['infotext'],
      PROMPTS[2] + '\nNegative prompt: blurry\nSteps: 30, Sampler: Euler, Seed: 1002')
check('read into the shape a Civitai image\'s meta has, for the cards',
      {k: g['images'][2]['meta'].get(k) for k in ('prompt', 'negativePrompt', 'steps', 'sampler', 'seed')},
      {'prompt': PROMPTS[2], 'negativePrompt': 'blurry', 'steps': '30', 'sampler': 'Euler',
       'seed': '1002'})
check('the LoRAs of its own iteration',
      [[l['name'] for l in i['loras']] for i in g['images']], [['a'], ['a'], ['b'], ['b']])

in_library = db.get_version(CHECKPOINT)['file_path']
check('each image is filed under every model file it used, in the library\'s spelling',
      [sorted(i['files']) for i in g['images']][0],
      sorted([in_library, db.get_version(LORA_A)['file_path'], os.path.normpath(VAE)]))
check('a file the library does not hold is filed as Forge named it',
      os.path.normpath(LORA_B) in (g['images'][-1]['files'] if g['images'] else []), True)
check('and an iteration\'s LoRA only under its own images',
      [db.get_version(LORA_A)['file_path'] in i['files'] for i in g['images']],
      [True, True, False, False])
check('the checkpoint and modules are kept as Forge recorded them',
      db._get_connection().execute('SELECT checkpoint_path, modules FROM generation_details '
                                   'WHERE generation_id = ?', (g['id'],)).fetchone()[:],
      (os.path.normpath(os.path.abspath(shared.sd_model.sd_checkpoint_info.filename)),
       json.dumps([os.path.normpath(VAE)])))
check('and read where they are: the checkpoint as the library spells it', (g['checkpoint_path'], g['modules']),
      (in_library, [os.path.normpath(VAE)]))
check('every field of p, by Forge\'s names', (g['params']['steps'], g['params']['prompt']),
      (30, 'a {fox|cat}, cinematic'))
check('but not the loaded model', 'sd_model' in g['params'], False)
check('each always-on script\'s arguments, by its title, images left out and said to be',
      g['script_args'], {'ADetailer': [True, {'ad_model': 'face_yolov8n.pt',
                                              'image': {'omitted': 'Image'}}]})
check('the prompts are judged, as nobody rated these images',
      [i['prompt_nsfw_level'] for i in g['images']], [PG] * 4)

# ------------------------------------------------------- a LoRA's weights (#392)
# Forge's LoRA objects stay at 1.0; the weight is in the tag of the prompt
# Forge loaded the batch's LoRAs from - its first image's.
check('each LoRA is recorded at its tag\'s weight, both of them',
      [[(l['name'], l['te_multiplier'], l['unet_multiplier']) for l in i['loras']] for i in g['images']],
      [[('a', 0.7, 0.7)], [('a', 0.7, 0.7)], [('b', 0.5, 0.2)], [('b', 0.5, 0.2)]])
check('and the index keeps the text encoder\'s, not the UNet\'s',
      [r[0] for r in db._get_connection().execute(
          "SELECT weight FROM generation_resources WHERE generation_id = ? AND role = 'lora' "
          "ORDER BY image_id", (g['id'],))],
      [0.7, 0.7, 0.5, 0.5])


def iteration_loras(prompts, loaded, iteration=0, batch_size=1, hires=None, typed='x', parsed=None):
    """The LoRAs the recorder reads for one batch: (name, te, unet) for the
    base pass, (name, weight) for the hires pass's tags (each its parts).
    `typed` is the prompt as typed, `parsed` the parts of each tag Forge's
    list for the batch holds - neither where a LoRA's weight is (#392)."""
    run = types.SimpleNamespace(
        all_prompts=prompts, iteration=iteration, batch_size=batch_size, enable_hr=bool(hires),
        prompt=typed,
        extra_network_data={'lora': [types.SimpleNamespace(items=i) for i in parsed or []]},
        hr_extra_network_data={'lora': [types.SimpleNamespace(items=i) for i in hires or []]})
    networks.loaded_networks = loaded
    return [(l['name'], l['te_multiplier'], l['unet_multiplier']) if l['pass'] == 'base'
            else (l['name'], l['weight']) for l in generations._iteration_loras(run)]


check('a tag\'s two weights, as Forge reads them: a second number, te= and unet=, te= over the first',
      iteration_loras(['x <lora:a:0.7:0.4> <lora:b:te=0.7:unet=0.4> <lora:c:0.7:te=0.5>'],
                      [lora('a'), lora('b'), lora('c')]),
      [('a', 0.7, 0.4), ('b', 0.7, 0.4), ('c', 0.5, 0.5)])
check('a tag with no weight: 1, as Forge applies it',
      iteration_loras(['x <lora:a>'], [lora('a')]), [('a', 1.0, 1.0)])
check('a tag whose LoRA did not load is passed over: the next keeps its own',
      iteration_loras(['x <lora:gone:0.3> <lora:b:0.6>'], [lora('b')]), [('b', 0.6, 0.6)])
check('a LoRA Forge left loaded that no tag names: no weight',
      iteration_loras(['x <lora:b:0.6>'], [lora('stale'), lora('b')]),
      [('stale', None, None), ('b', 0.6, 0.6)])
check('one LoRA named twice: each its own weight',
      iteration_loras(['x <lora:a:0.5> <lora:a:0.8>'], [lora('a'), lora('a')]),
      [('a', 0.5, 0.5), ('a', 0.8, 0.8)])
check('a batch\'s LoRAs come from its first prompt, as Forge loads them',
      iteration_loras(['<lora:a:0.3>', '<lora:a:0.9>', '<lora:a:0.4>', '<lora:a:0.9>'],
                      [lora('a')], iteration=1, batch_size=2),
      [('a', 0.4, 0.4)])
# "Add network to prompt" (sd_lora): Forge writes its tag into the prompts,
# while its parsed list for the first batch lacks it.
check('the "Add network to prompt" LoRA, in the first batch and the next',
      [iteration_loras(['a fox <lora:extra:0.6>', 'a cat <lora:extra:0.6>'], [lora('extra')], iteration=n,
                       parsed=[] if n == 0 else [['extra', '0.6']])
       for n in (0, 1)],
      [[('extra', 0.6, 0.6)], [('extra', 0.6, 0.6)]])
check('a tag a style added: in the prompt Forge ran, not the one typed',
      iteration_loras(['a fox, <lora:a:0.6> cinematic'], [lora('a')], typed='a fox', parsed=[['a', '0.6']]),
      [('a', 0.6, 0.6)])
check('a name exactly as the tag spells it: <LORA:...> is no LoRA tag, " b " is not "b"',
      iteration_loras(['<LORA:a:0.7> <lora: b :0.7>'], [lora('a'), lora(' b '), lora('b')]),
      [('a', None, None), (' b ', 0.7, 0.7), ('b', None, None)])
check('a weight schedule, in the second part or the third, or beside a fixed UNet weight: no weight',
      iteration_loras(['<lora:a:1.25@0,0@0.5> <lora:b:0.5:1@0,0@0.5> <lora:c:1.25@0,0@0.5:0.4>'],
                      [lora('a'), lora('b'), lora('c')]),
      [('a', None, None), ('b', None, None), ('c', None, None)])
# The repair of rows written before 0.78.9 leaves a LoRA no tag names as it
# is, and so has to tell it from a tag that gives no fixed weight.
pair = getattr(generations, 'pair_lora_weights', None)
check('pairing tells a LoRA no tag names (None) from a tag with no fixed weight',
      pair(['stale', 'a'], generations.prompt_lora_tags('<lora:a:1.25@0,0@0.5>')) if pair else 'no pairing',
      [None, (None, None)])
hires = iteration_loras(['x'], [], hires=[['h', 'te=0.3'], ['h2', '0.6'], ['h3'], ['h4', '1.25@0,0@0.5']])
check('the hires pass\'s tags, by the same rule: te=', hires[0], ('h', 0.3))
check('a schedule: no weight', hires[3], ('h4', None))
check('a plain weight, as before', hires[1], ('h2', 0.6))
check('and no weight: 1, as Forge applies it', hires[2], ('h3', 1.0))

# ------------------------------------------------------- what is not recorded
p = Processing(n_iter=1)
before = db._get_connection().execute('SELECT COUNT(*) FROM generations').fetchone()[0]


def counted():
    return db._get_connection().execute('SELECT COUNT(*) FROM generations').fetchone()[0] - before


opts.model_manager_record_generations = False
check('with the setting off, nothing is recorded',
      (generate(p, PROMPTS[:2], [[]]), counted()), (None, 0))
opts.model_manager_record_generations = True


def unsaved(p, prompts, loras):
    """"Always save all generated images" off: nothing is saved."""
    generations.before_process(p)
    p.all_prompts = prompts
    generations.process(p)
    p.iteration = 0
    generations.process_batch(p)
    for index in range(len(prompts)):
        generations.result_ready(p, PP(Image('sampled'), index))
    return generations.postprocess(p, types.SimpleNamespace(video_path=None))


check('with nothing saved to disk, nothing is recorded',
      (unsaved(Processing(n_iter=1), PROMPTS[:2], [[]]), counted()), (None, 0))
check('nor a video', (generate(Processing(n_iter=1), PROMPTS[:2], [[]], video='out.mp4'),
                      counted()), (None, 0))
check('and nothing is left on p afterwards', hasattr(p, generations._ATTR), False)

# ------------------------------------------------------------- the prompt words
changed, total = db.restamp_generation_levels(lambda meta: PROMPT_LEVEL
                                              if 'cat' in (meta or {}).get('prompt', '') else PG)
check('when the prompt words change the images are judged again', (changed, total), (2, 4))
g = db.get_generation(generation_id)
check('each by its own prompt', [i['prompt_nsfw_level'] for i in g['images']],
      [PG, PROMPT_LEVEL, PG, PROMPT_LEVEL])
check('and the generation by its most explicit', g['prompt_nsfw_level'], PROMPT_LEVEL)

# ---------------------------------------------------------------- the gallery
# The tab beside a model's Civitai images: a page of generation cards, through
# the same two switches, and an image served only by its record.
try:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    has_fastapi = True
except ImportError:
    has_fastapi = False

if has_fastapi:
    from model_manager.api import setup_api                       # noqa: E402
    app = FastAPI()
    setup_api(app)
    client = TestClient(app)

    def page(path, **params):
        return client.get('/model-manager/generations/page', params={'path': path, **params}).json()

    # A page is a slice of the gallery's generations, newest first - its size
    # the Your generations per page setting (#230) - before the switches.
    newer = generate(Processing(n_iter=1), PROMPTS[:2], [[]], extra_saves=False)
    opts.model_manager_mm_generations_per_page = 1
    first = page(CHECKPOINT, nsfw_images='all', hide_promptless_images='false')
    second = page(CHECKPOINT, page=2, nsfw_images='safe', hide_promptless_images='false')
    opts.model_manager_mm_generations_per_page = 100
    check('at one generation a page, page 1 is the newest, and more come after it',
          ([c['id'] for c in first['generations']], first['page']['more']), ([newer], True))
    check('page 2 the one before it, the last',
          ([c['id'] for c in second['generations']], second['page']['more']), ([generation_id], False))
    check('each page\'s note counts its own images',
          {k: second['page'][k] for k in ('number', 'generations', 'count', 'shown', 'hidden_nsfw')},
          {'number': 2, 'generations': 1, 'count': 4, 'shown': 2, 'hidden_nsfw': 2})
    db.delete_generation(newer)

    # The prompt words above made images 1 and 3 explicit.
    body = page(CHECKPOINT, nsfw_images='all', hide_promptless_images='false')
    card = body['generations'][0]
    check('the checkpoint\'s gallery holds the generation, as one card',
          (len(body['generations']), card['id'], card['matching_count']), (1, generation_id, 4))
    check('whose preview is its first four images, in order',
          [i['position'] for i in card['images']], [0, 1, 2, 3])
    check('each with what a card draws', sorted(card['images'][0]) == sorted(
        ['id', 'generation_id', 'position', 'iteration', 'seed', 'width', 'height', 'meta',
         'infotext', 'url', 'exists', 'thumb', 'mm_level', 'mm_level_from_prompt', 'user_level',
         'mm_sampler', 'mm_scheduler']), True)
    check('and the file is there', card['images'][0]['exists'], True)
    # Its LoRAs and embeddings as a Civitai image lists them, for Send's chips:
    # the LoRAs Forge loaded for its own iteration, at their weight.
    check('each image lists the LoRAs of its own iteration, as a Civitai image lists its resources',
          [i['meta']['resources'] for i in card['images'][1:3]],
          [[{'type': 'lora', 'name': 'a', 'weight': 0.7, 'hash': ''}],
           [{'type': 'lora', 'name': 'b', 'weight': 0.5, 'hash': ''}]])
    from model_manager.api.generations import image_resources          # noqa: E402
    check('with each LoRA\'s hash from the infotext, and its embeddings from "TI hashes"',
          image_resources({'loras': [{'name': 'add_detail', 'te_multiplier': 0.6}],
                           'meta': {'Lora hashes': 'add_detail: 47aaaf0d2945, other: 1234abcd',
                                    'TI hashes': '"easynegative: c74b4e810b"'}}),
          [{'type': 'lora', 'name': 'add_detail', 'weight': 0.6, 'hash': '47aaaf0d2945'},
           {'type': 'lora', 'name': 'other', 'weight': None, 'hash': '1234abcd'},
           {'type': 'embedding', 'name': 'easynegative', 'weight': None, 'hash': 'c74b4e810b'}])

    body = page(CHECKPOINT, nsfw_images='safe', hide_promptless_images='true')
    check('the NSFW switch hides the explicit ones, as in the Civitai gallery',
          [i['position'] for i in body['generations'][0]['images']], [0, 2])
    check('and how many generations are filed here, filtered or not, for the tab\'s label',
          body['state']['stored_generations'], 1)
    check('and the banner is told what it hid',
          {k: body['state'][k] for k in ('total', 'filtered', 'hidden_nsfw', 'nsfw_count')},
          {'total': 4, 'filtered': 2, 'hidden_nsfw': 2, 'nsfw_count': 2})

    # NSFW only (#363): the safe images hidden, the explicit ones alone, in a
    # model's Your generations as in every gallery.
    body = page(CHECKPOINT, nsfw_images='nsfw', hide_promptless_images='false')
    check('NSFW only shows a card its explicit images alone',
          ([i['position'] for i in body['generations'][0]['images']], body['generations'][0]['matching_count']),
          ([1, 3], 2))
    check('and tells the banner the safe ones it hid, and each kind\'s number',
          {k: body['state'][k] for k in ('filtered', 'hidden_nsfw', 'hidden_safe', 'nsfw_count', 'safe_count')},
          {'filtered': 2, 'hidden_nsfw': 0, 'hidden_safe': 2, 'nsfw_count': 2, 'safe_count': 2})
    check('and the page\'s note what it hid on that page',
          {k: body['page'][k] for k in ('shown', 'hidden_nsfw', 'hidden_safe')},
          {'shown': 2, 'hidden_nsfw': 0, 'hidden_safe': 2})
    check('it answers the mode it was asked, for the page to draw',
          body['state'].get('nsfw_images'), 'nsfw')
    check('every button\'s number is the same in every mode: one press changes none',
          {mode: tuple(page(CHECKPOINT, nsfw_images=mode, hide_promptless_images='false')['state'][k]
                       for k in ('safe_count', 'nsfw_count', 'total')) for mode in ('safe', 'all', 'nsfw')},
          {mode: (2, 2, 4) for mode in ('safe', 'all', 'nsfw')})
    # An image both switches hide is counted apart, as in the Civitai gallery
    # (api_test.py): each switch's number is what it alone hides.
    from model_manager.api.generations import _filtered                 # noqa: E402
    rows = [{'level': 1, 'prompt_length': 40}, {'level': 8, 'prompt_length': 40},
            {'level': 1, 'prompt_length': 0}, {'level': 8, 'prompt_length': 0}]
    _, both_hiding = _filtered(rows, True, True)
    _, nsfw_shown = _filtered(rows, False, True)
    check('your generations: what each switch alone hides, and what both do',
          [both_hiding[k] for k in ('hidden_nsfw', 'hidden_promptless', 'hidden_both', 'hidden')], [1, 1, 1, 3])
    check('the NSFW switch\'s number, hiding, is what it shows once ticked',
          both_hiding['hidden_nsfw'], nsfw_shown['nsfw_count'])
    check('and the prompt switch\'s every image with an unusable prompt, either way',
          [both_hiding['promptless_total'], nsfw_shown['promptless_total']], [2, 2])
    check('an image made with a LoRA is in the LoRA\'s gallery too, and only those that used it',
          [i['position'] for i in page(LORA_A, nsfw_images='all')['generations'][0]['images']],
          [0, 1])
    check('a model nobody generated with has an empty gallery',
          page(facts['linked_paths'][2])['generations'], [])

    body = client.get('/model-manager/generations/%d/images' % generation_id,
                      params={'path': CHECKPOINT, 'nsfw_images': 'all'}).json()
    check('"Show all" brings every image of the generation the gallery shows',
          [i['position'] for i in body['images']], [0, 1, 2, 3])
    check('each with its card\'s sampler and schedule type, as the cards\' are (#302)',
          all('mm_sampler' in i and 'mm_scheduler' in i for i in body['images']), True)

    first = card['images'][0]
    served = client.get(first['url'])
    check('an image is served by its record', (served.status_code, served.content),
          (200, b'an image: 00000.png'))
    check('an id nobody recorded is not found',
          client.get('/model-manager/generations/images/999999/file').status_code, 404)

    details = client.get('/model-manager/models/details', params={'path': CHECKPOINT}).json()
    check('the details say how many generations the model has, for the tab\'s label',
          details['model']['generations_count'], 1)

    # Deleting: the records always, the files only when asked.
    kept = generate(Processing(n_iter=1), PROMPTS[:2], [[]], extra_saves=False)
    kept_paths = [i['path'] for i in db.get_generation(kept)['images']]
    body = client.post('/model-manager/generations/%d/delete' % kept).json()
    check('delete removes the records', (body['success'], db.get_generation(kept)), (True, None))
    check('from the index too', db.count_generations([in_library]), 1)
    check('and leaves the files, unless asked', all(os.path.isfile(p) for p in kept_paths), True)
    gone = generate(Processing(n_iter=1), PROMPTS[:2], [[]], extra_saves=False)
    gone_paths = [i['path'] for i in db.get_generation(gone)['images']]
    body = client.post('/model-manager/generations/%d/delete' % gone, data={'delete_files': 'true'}).json()
    check('asked, it deletes its image files as well',
          (body['deleted_files'], any(os.path.isfile(p) for p in gone_paths)), (2, False))
    check('and only those: the other generation\'s are still there',
          all(os.path.isfile(i['path']) for i in db.get_generation(generation_id)['images']), True)

    # Forge saved over an earlier image's file (replace action Override):
    # deleting the later generation must not take the earlier one's image.
    first_path = db.get_generation(generation_id)['images'][0]['path']
    over = generate(Processing(n_iter=1, batch_size=1), PROMPTS[:1], [[]], extra_saves=False,
                    names=[os.path.basename(first_path)])
    body = client.post('/model-manager/generations/%d/delete' % over, data={'delete_files': 'true'}).json()
    check('a file another record still names is not deleted with it',
          (body['deleted_files'], os.path.isfile(first_path)), (0, True))

    # A file gone from disk leaves its record, which can still be sent.
    os.remove(db.get_generation(generation_id)['images'][3]['path'])
    body = page(CHECKPOINT, nsfw_images='all')
    check('an image whose file is gone keeps its record, marked missing',
          [i['exists'] for i in body['generations'][0]['images']], [True, True, True, False])
    check('and its file is not found', client.get(body['generations'][0]['images'][3]['url']).status_code,
          404)

    # -------------------------------------------------- the Generations tab
    # Every generation, whatever model made it: a tile each - its first four
    # images, and how many it has. The tab scrolls and has no page notes, so
    # images are filtered first and the parts cut from what is left.
    def browse(**params):
        return client.get('/model-manager/generations/browse', params=params).json()

    single = generate(Processing(n_iter=1, batch_size=1), PROMPTS[:1], [[]], extra_saves=False)
    # Unsent, the switch is the tab's own setting, not the image gallery's.
    setattr(shared.opts, 'model_manager_gallery_hide_nsfw', True)
    setattr(shared.opts, 'model_manager_generations_hide_nsfw', False)
    check('the Generations tab opens as its own setting says, not the image gallery\'s',
          browse()['state']['hidden_nsfw'], 0)
    setattr(shared.opts, 'model_manager_generations_hide_nsfw', True)
    check('and hides its explicit images when that says to',
          browse()['state']['hidden_nsfw'] > 0, True)
    body = browse(nsfw_images='all')
    tiles = {t['generation']['id']: t for t in body['tiles']}
    check('every generation is a tile, the newest first, whatever model made it',
          (body['tiles'][0]['generation']['id'], single in tiles, generation_id in tiles), (single, True, True))
    check('a generation of four: its four images, and how many it has',
          ([i['position'] for i in tiles[generation_id]['images']], tiles[generation_id]['matching_count']),
          ([0, 1, 2, 3], 4))
    check('with what a tile says of its generation',
          (tiles[generation_id]['generation']['mode'], tiles[generation_id]['generation']['image_count']),
          ('txt2img', 4))
    check('and every generation recorded is counted', body['state']['stored_generations'],
          db.count_generations(None))

    body = browse(nsfw_images='safe')
    tile = next(t for t in body['tiles'] if t['generation']['id'] == generation_id)
    check('the NSFW switch leaves a generation what it does not hide',
          ([i['position'] for i in tile['images']], tile['matching_count']), ([0, 2], 2))

    # NSFW only (#363): the tab's every level keeps the explicit images alone -
    # an image no rule has judged among them, as Safe mode hides it.
    images_now = db.get_generation(generation_id)['images']
    connection = db._get_connection()
    connection.execute('UPDATE generation_images SET prompt_nsfw_level = NULL WHERE id = ?', (images_now[3]['id'],))
    connection.commit()
    body = browse(nsfw_images='nsfw')
    tile = next(t for t in body['tiles'] if t['generation']['id'] == generation_id)
    check('NSFW only leaves a generation its explicit images, an Unknown one among them',
          ([i['position'] for i in tile['images']], [i['mm_level'] for i in tile['images']], tile['matching_count']),
          ([1, 3], [PROMPT_LEVEL, None], 2))
    explicit = lambda image: image['mm_level'] is None or image['mm_level'] > 3
    check('and no tile of the tab shows a safe image',
          [i['mm_level'] for t in body['tiles'] for i in t['images'] if not explicit(i)], [])
    check('the banner counts the safe images it hides, not as hidden for NSFW',
          (body['state']['hidden_nsfw'], body['state']['hidden_safe'], body['state']['safe_count'] > 0),
          (0, body['state']['safe_count'], True))
    batch = browse(generation=generation_id, nsfw_images='nsfw')
    check('a batch opened in NSFW mode: its explicit images, a tile each',
          [t['images'][0]['position'] for t in batch['tiles']], [1, 3])
    by_prompt = {t['group']['value']: t for t in browse(group='prompt', nsfw_images='nsfw')['tiles']}
    every = {t['group']['value']: t for t in browse(group='prompt', nsfw_images='all')['tiles']}
    # Every image of a group of up to four is on its tile: its explicit ones counted from there.
    whole = {k: sum(1 for i in t['images'] if explicit(i)) for k, t in every.items() if t['matching_count'] <= 4}
    check('a group\'s number in NSFW mode is its explicit images alone, a group with none left out',
          {k: by_prompt[k]['matching_count'] if k in by_prompt else 0 for k in whole}, whole)
    check('among them groups with explicit images and groups without', (min(whole.values()), max(whole.values()) > 0),
          (0, True))
    connection.execute('UPDATE generation_images SET prompt_nsfw_level = ? WHERE id = ?',
                       (images_now[3]['prompt_nsfw_level'], images_now[3]['id']))
    connection.commit()

    # Grouped: a tile per group of images, whatever generation each is of -
    # a group opens onto its generations, a generation onto its images.
    def groups(by):
        return {t['group']['value']: t for t in browse(group=by, nsfw_images='all')['tiles']}

    body = browse(group='prompt', nsfw_images='all')
    check('grouped, every tile is a group', {t['kind'] for t in body['tiles']}, {'group'})
    fox = groups('prompt')[PROMPTS[0]]
    check('by the prompt each image was made with: two generations\' images in one group',
          (fox['matching_count'], fox['group']['generations']), (2, 2))
    check('its other prompts a group each', all(groups('prompt')[p]['matching_count'] == 1 for p in PROMPTS[1:]),
          True)
    written = groups('prompt_written')['a {fox|cat}']
    check('by the prompt as written, a wildcard batch stays together', written['matching_count'] >= 4, True)
    check('by the LoRAs each image used, the same set a group whatever the weight, none a group too',
          {k: v['matching_count'] for k, v in groups('loras').items() if k in ('a', 'b', '')},
          {'a': 2, 'b': 2, '': 1})
    check('by size, an image a later script enlarged in a group of its own',
          groups('size')['1664×2432']['matching_count'], 1)
    check('by model, the checkpoint by its name',
          os.path.splitext(os.path.basename(CHECKPOINT))[0].lower() in {k.lower() for k in groups('model')}, True)
    check('by day, the day each was made', all(len(k) == 10 for k in groups('day')), True)
    # By base model: the checkpoint's, as the library holds it - what the
    # Model Manager's Base Model filter reads (#35).
    library_base = db._get_connection().execute(
        f'SELECT base_model FROM {LIBRARY} WHERE file_path = ? COLLATE NOCASE',
        (db.get_generation(generation_id)['checkpoint_path'],)
    ).fetchone()
    check('by base model, the checkpoint\'s in the library',
          [library_base and library_base[0], sum(t['matching_count'] for k, t in groups('base_model').items()
                                                 if library_base and k == library_base[0]) > 0],
          ['SDXL 1.0', True])

    inside = browse(group='prompt', in_group=fox['group']['id'], nsfw_images='all')
    check('a group opens onto its generations, each a tile of the images it has there',
          (sorted(t['generation']['id'] for t in inside['tiles']), {t['kind'] for t in inside['tiles']},
           [t['matching_count'] for t in inside['tiles']]),
          (sorted([generation_id, single]), {'generation'}, [1, 1]))
    check('saying what the group is, for its header', (inside['scope']['value'], inside['scope']['count'],
                                                      inside['scope']['grouping']),
          (PROMPTS[0], 2, 'Prompt, as generated'))
    batch = browse(generation=generation_id, nsfw_images='all')
    check('a generation opens onto its images, a tile each',
          ([t['kind'] for t in batch['tiles']], [t['images'][0]['position'] for t in batch['tiles']],
           batch['scope']['generation']['id']), (['image'] * 4, [0, 1, 2, 3], generation_id))
    deeper = browse(group='prompt', in_group=fox['group']['id'], generation=generation_id,
                    nsfw_images='all')
    check('and a generation opened inside a group shows only its images in that group',
          [t['images'][0]['position'] for t in deeper['tiles']], [0])
    check('an unknown grouping groups nothing', {t['kind'] for t in browse(group='nonsense')['tiles']},
          {'generation'})

    # Grouped twice, "LoRA combination, then Prompt": the top level is the
    # prompts' groups, in sections by LoRA set - each tile says its section -
    # and a prompt's group opens straight onto its batches.
    top = browse(group='loras>prompt', nsfw_images='all')['tiles']
    by_section = {}
    for t in top:
        by_section.setdefault(t['section']['value'], []).append(t)
    check('grouped twice, the top level is the second grouping\'s groups, each in a section of the first',
          [{t['kind'] for t in top}, {t['group']['by'] for t in top}, {t['section']['by'] for t in top},
           set(by_section) >= {'a', 'b'}],
          [{'group'}, {'prompt'}, {'loras'}, True])
    check('a section\'s groups are one run of tiles, not scattered',
          [t['section']['value'] for t in top],
          [v for v in dict.fromkeys(t['section']['value'] for t in top) for _ in by_section[v]])
    with_a = by_section['a']
    check('a section counts its images and groups, and its groups add up to the LoRA set\'s',
          [with_a[0]['section']['count'], with_a[0]['section']['groups'], sum(t['matching_count'] for t in with_a),
           {t['group']['value'] for t in with_a} <= set(PROMPTS)],
          [groups('loras')['a']['matching_count'], len(with_a), groups('loras')['a']['matching_count'], True])
    fox_with_a = next(t for t in with_a if t['group']['value'] == PROMPTS[0])
    batches = browse(group='loras>prompt', in_group=fox_with_a['section']['id'],
                     in_subgroup=fox_with_a['group']['id'], nsfw_images='all')
    check('a group opens onto its batches, of the images in it and its section',
          [{t['kind'] for t in batches['tiles']}, sum(t['matching_count'] for t in batches['tiles']),
           batches['scope']['grouping'], [v['value'] for v in batches['scope']['values']]],
          [{'generation'}, fox_with_a['matching_count'], 'LoRA combination › Prompt, as generated', ['a', PROMPTS[0]]])
    one_batch = batches['tiles'][0]['generation']['id']
    inner = browse(group='loras>prompt', in_group=fox_with_a['section']['id'], in_subgroup=fox_with_a['group']['id'],
                   generation=one_batch, nsfw_images='all')
    check('a batch opened there shows its images in both groups',
          [{t['kind'] for t in inner['tiles']}, len(inner['tiles'])],
          [{'image'}, batches['tiles'][0]['matching_count']])
    check('three groupings, or one unknown in a pair, group nothing',
          [{t['kind'] for t in browse(group='loras>prompt>day')['tiles']},
           {t['kind'] for t in browse(group='loras>nonsense')['tiles']}], [{'generation'}, {'generation'}])

    # Each tile says its checkpoint, for "Show model in Model Manager" - a
    # group only if every image of it had the same one - and each image its own.
    recorded = db.get_generation(generation_id)['checkpoint_path']
    tile = next(t for t in browse(nsfw_images='all')['tiles'] if t['generation']['id'] == generation_id)
    check('a generation\'s tile names its checkpoint, and so does each image',
          (tile['checkpoint_path'], {i['checkpoint_path'] for i in tile['images']}), (recorded, {recorded}))
    # For the menus, by version and model (#42): another tab is asked for
    # those, not for a path. A LoRA the library does not hold says so.
    library = db.get_version(CHECKPOINT)
    check('its checkpoint by version and model, as the library knows it',
          {k: tile['checkpoint'][k] for k in ('version_id', 'model_id', 'in_library')},
          {'version_id': library['id'], 'model_id': library['model_id'], 'in_library': True})
    loras = {l['name']: l for l in tile['loras']}
    lora_a = db.get_version(LORA_A)
    check('and each LoRA its images used: one the library has by version, one it has not, not in the library',
          [(loras[os.path.splitext(os.path.basename(LORA_A))[0]]['version_id'],
            loras[os.path.splitext(os.path.basename(LORA_A))[0]]['in_library']),
           (loras['not_in_library']['version_id'], loras['not_in_library']['in_library'])],
          [(lora_a['id'], True), (None, False)])
    check('each image too, with its own LoRAs only',
          [len(i['loras']) for i in tile['images']], [len(i['meta']['resources']) for i in tile['images']])
    real_info = shared.sd_model.sd_checkpoint_info
    shared.sd_model = types.SimpleNamespace(sd_checkpoint_info=types.SimpleNamespace(
        filename=facts['linked_paths'][2], sha256='def456'))
    other = generate(Processing(n_iter=1, batch_size=1), PROMPTS[:1], [[]], extra_saves=False)
    shared.sd_model = types.SimpleNamespace(sd_checkpoint_info=real_info)
    today = next(iter(groups('day').values()))
    check('a group of images made with two checkpoints names none', today['checkpoint_path'], None)
    check('while its images keep their own', len({i['checkpoint_path'] for i in
          browse(generation=other, nsfw_images='all')['tiles'][0]['images']}), 1)
    db.delete_generation(other)

    # Rating: a person's own NSFW level for an image, over its prompt's - one
    # image, or what a batch or group shows, and never what a switch hid.
    def rate(**data):
        return client.post('/model-manager/generations/rate', data=data)

    def user_levels():
        return [i['user_nsfw_level'] for i in db.get_generation(generation_id)['images']]

    images = db.get_generation(generation_id)['images']
    first_id = images[0]['id']
    body = rate(image_id=first_id, level=8, nsfw_images='safe').json()
    check('one image rated X is X, as rated, not as its prompt says',
          (body['rated'], body['image']['mm_level'], body['image']['user_level'],
           body['image']['mm_level_from_prompt']), (1, 8, 8, False))
    check('its card drawn again with its sampler and schedule type (#302)',
          ('mm_sampler' in body['image'], 'mm_scheduler' in body['image']), (True, True))
    check('and with the NSFW switch on, is said to be hidden now', body['visible'], False)
    body = rate(image_id=first_id, level='', nsfw_images='safe').json()
    check('a rating cleared, it goes back to its prompt\'s level, and shows again',
          (body['image']['user_level'], body['image']['mm_level'], body['visible']), (None, PG, True))
    check('a level nobody can choose is refused', rate(image_id=first_id, level=5).status_code, 400)
    check('and so is a rating of nothing in particular', rate(level=8).status_code, 400)

    body = rate(generation=generation_id, level=4, nsfw_images='safe').json()
    check('a batch rated: the images of it the tab shows, and not those the switch hid',
          (body['rated'], user_levels()), (2, [4, None, 4, None]))
    tile = next(t for t in browse(nsfw_images='all')['tiles'] if t['generation']['id'] == generation_id)
    check('a tile of mixed levels shows none as the one they share', (tile['level'], tile['user_level']), (None, None))
    rate(generation=generation_id, level=1, nsfw_images='all')
    tile = next(t for t in browse(nsfw_images='all')['tiles'] if t['generation']['id'] == generation_id)
    check('one they all share, it does', (tile['level'], tile['user_level'], user_levels()), (PG, PG, [PG] * 4))
    # A batch rated answers with its tile as a part now draws it, and the
    # banner's totals: the tab swaps that one tile and asks for nothing more,
    # where it loaded every part again (#239).
    body = rate(generation=generation_id, level=4, nsfw_images='all').json()
    part = browse(nsfw_images='all')
    drawn = next(t for t in part['tiles'] if t['generation']['id'] == generation_id)
    check('a batch rated answers with its tile, as a part draws it', body.get('tile'), drawn)
    check('and the banner\'s totals and the level\'s header, as a part has them',
          (body.get('state'), body.get('scope')), (part['state'], part['scope']))
    body = rate(generation=generation_id, level=8, nsfw_images='safe').json()
    hidden = browse(nsfw_images='safe')
    check('rated X with the NSFW switch on, every image hidden: no tile, the totals counting them hidden',
          ('tile' in body, body.get('tile'), body.get('state')), (True, None, hidden['state']))
    rate(generation=generation_id, level=1, nsfw_images='all')
    refused = rate(group='prompt', in_group=groups('prompt')[PROMPTS[1]]['group']['id'], level=16,
                   nsfw_images='all')
    check('a group is not rated whole: its images are of any prompt, and easily misrated',
          (refused.status_code, user_levels()), (400, [PG] * 4))
    body = rate(group='prompt', in_group=groups('prompt')[PROMPTS[1]]['group']['id'], generation=generation_id,
                level=16, nsfw_images='all').json()
    check('a batch opened from a group is: its images in that group', (body['rated'], user_levels()),
          (1, [PG, 16, PG, PG]))
    in_group = groups('prompt')[PROMPTS[1]]['group']['id']
    drawn = next(t for t in browse(group='prompt', in_group=in_group, nsfw_images='all')['tiles']
                 if t['generation']['id'] == generation_id)
    check('and answers with its tile as that group\'s level draws it, counted within the group',
          body.get('tile'), drawn)
    body = rate(path=CHECKPOINT, generation=generation_id, level=2, nsfw_images='all',
                hide_promptless_images='false').json()
    check('a card\'s answer has no tile, which is the Generations tab\'s', 'tile' in body, False)
    check('a card of a model\'s "Your generations": its images that gallery shows', user_levels(), [2] * 4)

    # A rating in that gallery answers with the card, as its page now draws it,
    # and the gallery's totals: the page swaps that card alone, where it loaded
    # page 1 again (#257).
    def rated_page(**data):
        answer = rate(path=CHECKPOINT, generation=generation_id, hide_promptless_images='false', **data).json()
        drawn = page(CHECKPOINT, nsfw_images=data['nsfw_images'], hide_promptless_images='false')
        return answer, next((c for c in drawn['generations'] if c['id'] == generation_id), None), drawn['state']

    extra = generate(Processing(n_iter=1), PROMPTS[:2], [[]], extra_saves=False)
    body, drawn, totals = rated_page(level=4, nsfw_images='all')
    check('a card rated answers with it, as its page draws it, and the gallery\'s totals over every generation',
          (drawn is not None, body.get('card') == drawn, body.get('state')), (True, True, totals))
    every = client.get(f'/model-manager/generations/{generation_id}/images', params={
        'path': CHECKPOINT, 'nsfw_images': 'all', 'hide_promptless_images': 'false'}).json()['images']
    from model_manager.api import generations as api_generations        # noqa: E402
    preview, api_generations.PREVIEW_IMAGES = api_generations.PREVIEW_IMAGES, 2
    body, drawn, _ = rated_page(level=4, nsfw_images='all', whole='true')
    api_generations.PREVIEW_IMAGES = preview
    check('an opened card\'s has every image of it, as "Show images" has them, its preview still the first ones',
          (len(every), body['card'].get('all') == every, body['card']['images'] == drawn['images'], len(drawn['images']))
          if 'card' in body else 'no card', (4, True, True, 2))
    body, drawn, _ = rated_page(level=1, nsfw_images='all', image_id=first_id)
    check('one image of it rated: the card, its images sharing no level now',
          (body['rated'], body.get('card') == drawn, (body.get('card') or {}).get('level', 'no card')), (1, True, None))
    body, drawn, totals = rated_page(level=8, nsfw_images='safe', image_id=first_id)
    check('the last image the NSFW switch shows rated X: no card, the totals counting it hidden',
          ('card' in body, body.get('card'), drawn, body.get('state')), (True, None, None, totals))
    # The rest of the card's scope: a LoRA's gallery holds the images that used it, and the prompt switch hides two.
    rate(generation=generation_id, level=2, nsfw_images='all')
    body = rate(path=LORA_A, generation=generation_id, level=1, nsfw_images='all', hide_promptless_images='false').json()
    drawn = page(LORA_A, nsfw_images='all', hide_promptless_images='false')
    check('a card rated in a LoRA\'s gallery: that gallery\'s card and totals, its images that used the LoRA and no others',
          ((body.get('card') or {}).get('matching_count'), body.get('card') == drawn['generations'][0],
           body.get('state') == drawn['state'], user_levels()), (2, True, True, [1, 1, 2, 2]))
    bare = generate(Processing(n_iter=1), [PROMPTS[0], 'x'], [[]], extra_saves=False)
    answers = {}
    for hide in ('true', 'false'):
        body = rate(path=CHECKPOINT, generation=bare, level=1, nsfw_images='all', hide_promptless_images=hide).json()
        drawn = page(CHECKPOINT, nsfw_images='all', hide_promptless_images=hide)
        answers[hide] = ((body.get('card') or {}).get('matching_count'), body.get('state') == drawn['state'],
                         body.get('card') == next(c for c in drawn['generations'] if c['id'] == bare))
    check('a card with an unusable prompt: the prompt switch hides that image from the answer\'s card, as from the page\'s',
          answers, {'true': (1, True, True), 'false': (2, True, True)})
    db.delete_generation(bare)
    body = rate(image_id=first_id, level=2, nsfw_images='all').json()
    check('an image rated with no model\'s file, as the Generations tab rates it: no card', 'card' in body, False)
    rate(generation=generation_id, level=2, nsfw_images='all')
    db.delete_generation(extra)
    db.restamp_generation_levels(lambda meta: PG)
    check('the prompt words changing leaves a rating as it was', user_levels(), [2] * 4)
    rate(generation=generation_id, level='', nsfw_images='all')
    check('and a batch\'s ratings clear together', user_levels(), [None] * 4)

    # Rated in NSFW mode (#363), as in Safe mode turned round: an image made
    # safe is hidden now, one made explicit is shown.
    body = rate(image_id=first_id, level=1, nsfw_images='nsfw').json()
    check('one image rated PG in NSFW mode is said to be hidden now', body['visible'], False)
    body = rate(image_id=first_id, level=8, nsfw_images='nsfw').json()
    check('and rated X, shown', body['visible'], True)
    body = rate(image_id=first_id, level=8, nsfw_images='all').json()
    check('with every image shown, shown whatever its level', body['visible'], True)
    body = rate(generation=generation_id, level=1, nsfw_images='nsfw').json()
    check('a batch rated PG in NSFW mode, every image hidden: no tile, the totals counting them hidden',
          ('tile' in body, body.get('tile'), body.get('state')), (True, None, browse(nsfw_images='nsfw')['state']))
    rate(generation=generation_id, level='', nsfw_images='all')

    # A group is not deleted whole: its images are of any number of generations.
    before_group = groups('loras')['']['matching_count']
    refused = client.post('/model-manager/generations/group/delete', data={
        'group': 'loras', 'in_group': groups('loras')['']['group']['id']})
    check('there is no deleting a group: it is refused, and nothing goes',
          (refused.status_code != 200, groups('loras')['']['matching_count']), (True, before_group))

    gallery_module.TILE_PART = 1
    parts = [browse(page=n, nsfw_images='all') for n in (1, 2)]
    last = browse(page=db.count_generations(None), nsfw_images='all')
    gallery_module.TILE_PART = 100
    check('parts of a fixed size (TILE_PART, #230), one after another, until there are no more',
          ([len(p['tiles']) for p in parts], parts[0]['more'], last['more'],
           parts[1]['tiles'][0]['generation']['id'] != parts[0]['tiles'][0]['generation']['id']),
          ([1, 1], True, False, True))

    body = client.get('/model-manager/generations/%d/images' % generation_id,
                      params={'nsfw_images': 'all'}).json()
    check('a tile opens out into every image of its generation, with no model to go by',
          [i['position'] for i in body['images']], [0, 1, 2, 3])

    # Deleting one image: its record, the generation's with its last, and its
    # file only when asked.
    pair = generate(Processing(n_iter=1), PROMPTS[:2], [[]], extra_saves=False)
    first_image, second_image = db.get_generation(pair)['images']
    body = client.post('/model-manager/generations/images/%d/delete' % first_image['id']).json()
    after = db.get_generation(pair)
    check('one image of a generation is deleted alone, and its generation stays',
          (body['success'], body['generation_deleted'], [i['id'] for i in after['images']],
           after['image_count']), (True, None, [second_image['id']], 1))
    check('with its file, unless asked', os.path.isfile(first_image['path']), True)
    body = client.post('/model-manager/generations/images/%d/delete' % second_image['id'],
                       data={'delete_files': 'true'}).json()
    check('the last image takes its generation with it, and its file when asked',
          (body['generation_deleted'], db.get_generation(pair), body['deleted_files'],
           os.path.isfile(second_image['path'])), (pair, None, 1, False))
    check('an image nobody recorded is nothing to delete',
          client.post('/model-manager/generations/images/999999/delete').json()['generation_deleted'],
          None)
    db.delete_generation(single)

    # Select's one Delete: generations whole and single images, in one
    # request, by the single deletes' rules - records always, files only when
    # asked, and only files no other record names.
    three = generate(Processing(n_iter=1, batch_size=3), PROMPTS[:3], [[]], extra_saves=False)
    two = generate(Processing(n_iter=1), PROMPTS[:2], [[]], extra_saves=False)
    other = generate(Processing(n_iter=1), PROMPTS[:2], [[]], extra_saves=False)
    three_paths = [i['path'] for i in db.get_generation(three)['images']]
    two_first, two_second = db.get_generation(two)['images']
    body = client.post('/model-manager/generations/delete-many', data={
        'generation_ids': str(three), 'image_ids': str(two_first['id'])}).json()
    check('a generation whole and an image alone, in one request: every record named, the rest kept',
          (body['success'], body['images'], db.get_generation(three),
           [i['id'] for i in db.get_generation(two)['images']], len(db.get_generation(other)['images'])),
          (True, 4, None, [two_second['id']], 2))
    check('and the files kept, unless asked', all(os.path.isfile(p) for p in three_paths + [two_first['path']]),
          True)
    other_first = db.get_generation(other)['images'][0]
    body = client.post('/model-manager/generations/delete-many', data={
        'generation_ids': f'{other},{two}', 'image_ids': str(other_first['id']),
        'delete_files': 'true'}).json()
    check('an image of a generation also named is counted once, and the files go when asked',
          (body['images'], body['deleted_files'], db.get_generation(other), db.get_generation(two),
           os.path.isfile(other_first['path']), os.path.isfile(two_second['path'])),
          (3, 3, None, None, False, False))
    body = client.post('/model-manager/generations/delete-many', data={'generation_ids': '999999'}).json()
    check('ids nobody recorded delete nothing, and fail nothing', (body['success'], body['images']), (True, 0))

    # Sending one back: Forge set up as it was made with, from its record -
    # the checkpoint's preset, the name Forge lists it under, exactly the
    # modules it loaded. Neo ignores an infotext's checkpoint and modules by
    # default, so the paste alone set up none of it.
    import model_manager.identity_store as store               # noqa: E402
    import model_manager.forge_host as host                    # noqa: E402
    sd_models = types.ModuleType('modules.sd_models')
    sd_models.checkpoints_list = {'m': types.SimpleNamespace(filename=CHECKPOINT, title='linked/m.safetensors [abc]')}
    sys.modules['modules.sd_models'] = sd_models
    sys.modules['modules'].sd_models = sd_models
    db.set_architecture(CHECKPOINT, 'sd', 'SD15', True, True, '1', file_type='Checkpoint')
    real_check, real_installed = store.needs_check, host.installed_modules
    store.needs_check = lambda db_, p: None                     # read already, as stored
    host.installed_modules = lambda: {'sdxl_vae.safetensors': VAE}
    try:
        plan_of = lambda gid: client.get('/model-manager/send/plan', params={'kind': 'generation', 'generation': gid})
        plan = plan_of(generation_id).json()
        check('a generation is sent back set up as it was made: preset, checkpoint as Forge lists it, '
              'exactly its modules',
              {k: plan[k] for k in ('preset', 'checkpoint', 'checkpoint_missing', 'target', 'modules_missing')},
              {'preset': 'sd', 'checkpoint': 'linked/m.safetensors [abc]', 'checkpoint_missing': None,
               'target': ['sdxl_vae.safetensors'], 'modules_missing': []})
        check('on Send\'s one route, with its kind (#302)', plan['kind'], 'generation')
        sd_models.checkpoints_list = {}
        host.installed_modules = lambda: {}
        plan = plan_of(generation_id).json()
        check('what Forge no longer lists is named, and not asked for',
              (plan['checkpoint'], plan['checkpoint_missing'].lower(), plan['target'], plan['modules_missing']),
              (None, os.path.basename(CHECKPOINT).lower(), [], ['sdxl_vae.safetensors']))
        check('a generation nobody recorded has no plan',
              plan_of(999999).status_code, 404)

        # A weight Forge's paste would refuse (#315): named by the plan for
        # the text the paste would get - the image's, or the generation's own
        # with `whole` - and not where its kept press is set back, which no
        # paste reads. Forge's reader stood in (weight_reader).
        import weight_reader                                     # noqa: E402
        restore_reader = weight_reader.install(host)
        line = '\nSteps: 20, Sampler: Euler, CFG scale: 7'

        made_315 = [0]

        def refused_generation(inputs=None, same_text=True):
            # Its own text names (own:.2.2) and is its first image's, unless
            # same_text is off - then that image names (first:.4.4); (sky:.1.1)
            # is on its second image alone; its
            # prompt as typed, before styles and wildcards, names another.
            own = '(own:.2.2) lighthouse\nNegative prompt: lowres' + line
            generation = {'created_at': '2026-02-02T00:00:00', 'mode': 'txt2img', 'image_count': 2,
                          'prompt': '(typed:.3.3) lighthouse', 'negative_prompt': 'lowres', 'infotext': own}
            if inputs:
                generation['inputs'] = inputs
            images = []
            for position, prompt in enumerate(('(own:.2.2) lighthouse' if same_text else '(first:.4.4) lighthouse',
                                               '(sky:.1.1) lighthouse')):
                made_315[0] += 1
                images.append({'position': position, 'path': os.path.join(OUT, 'p315', '%d.png' % made_315[0]),
                               'prompt': prompt, 'negative_prompt': 'lowres',
                               'infotext': prompt + '\nNegative prompt: lowres' + line,
                               'meta': {'prompt': prompt, 'negativePrompt': 'lowres'}})
            return db.record_generation(generation, images, [[], []])

        def problem(weights, error):
            return {'weights': [{'was': w, 'now': w.replace(':.', ':'), 'negative': False} for w in weights],
                    'mendable': bool(weights), 'error': "could not convert string to float: '%s'" % error}

        try:
            pasted, other_text = refused_generation(), refused_generation(same_text=False)
            kept_press = refused_generation(inputs='{"prompt": "kept"}')
            asked = lambda gid, **kw: client.get('/model-manager/send/plan', params={
                'kind': 'generation', 'generation': gid, **kw}).json().get('prompt_problem')
            image_of = lambda gid, at: db.get_generation(gid)['images'][at]['id']
            check('315. a generation\'s plan names the weight Forge cannot read in the picked image\'s text',
                  [asked(pasted, image=image_of(pasted, 1)), asked(pasted, image=image_of(pasted, 0))],
                  [problem(['(sky:.1.1)'], '.1.1'), problem(['(own:.2.2)'], '.2.2')])
            check('    with whole, its own text\'s, by its first image\'s reading of the same text - not the '
                  'prompt as typed', asked(pasted, whole='true'), problem(['(own:.2.2)'], '.2.2'))
            check('    with whole and a first image of another text: a refusal, none named, by no prompt as typed',
                  asked(other_text, whole='true'), problem([], '.2.2'))
            check('    none where its kept press is set back, which no paste reads (guard)',
                  asked(kept_press, image=image_of(kept_press, 1)), None)
            check('    named where that press is sent into img2img: a txt2img press is not set back there, '
                  'its text is pasted', asked(kept_press, image=image_of(kept_press, 1), into=1),
                  problem(['(sky:.1.1)'], '.1.1'))
        finally:
            restore_reader()

        # Its checkpoint in the library, its folder away (#418): Forge may
        # still list it - its load would fail - so Send stops, saying why;
        # one deleted through the panel - no row - is missing, as before.
        import model_manager.model_dirs as dirs_mod             # noqa: E402
        real_here = dirs_mod.loads_here
        dirs_mod.loads_here = lambda path, *a, **k: True
        sd_models.checkpoints_list = {'m': types.SimpleNamespace(filename=CHECKPOINT, title='linked/m.safetensors [abc]')}
        folder = os.path.dirname(CHECKPOINT)
        os.rename(folder, folder + '_away')
        try:
            plan = plan_of(generation_id).json()
            check('its checkpoint\'s folder away, Forge still listing it: stopped, unseen, by where it was',
                  (plan.get('checkpoint'), plan.get('checkpoint_missing'), plan.get('checkpoint_problem')),
                  (None, os.path.basename(CHECKPOINT),
                   {'reason': 'unseen', 'name': os.path.basename(CHECKPOINT), 'path': CHECKPOINT}))
            # The part the queue's Load to UI shares goes by Forge's list, as before (Decided 10).
            import model_manager.send as send_mod                 # noqa: E402
            check('the queue\'s part, plan_for: Forge\'s name, as before - its load fails as Forge\'s own would',
                  send_mod.plan_for(db, CHECKPOINT, [])['checkpoint'], 'linked/m.safetensors [abc]')
            # No row - deleted or forgotten - and Forge still listing it: missing, not selected.
            row = db.get_version(CHECKPOINT)
            db.delete_version(CHECKPOINT)
            try:
                plan = plan_of(generation_id).json()
                check('its checkpoint with no row, Forge still listing it: missing, by its name - not selected',
                      (plan.get('checkpoint'), plan.get('checkpoint_problem')),
                      (None, {'reason': 'missing', 'name': os.path.basename(CHECKPOINT)}))
            finally:
                db.upsert_version(row)
                db.set_architecture(CHECKPOINT, 'sd', 'SD15', True, True, '1', file_type='Checkpoint')
        finally:
            os.rename(folder + '_away', folder)
            dirs_mod.loads_here = real_here
            sd_models.checkpoints_list = {}

        # Sent with a checkpoint picked in the Resources dialog (#377): one of
        # another model takes none of the recorded modules - its family's
        # instead, as a Civitai image's Send picks them.
        import model_manager.file_identity as fi                # noqa: E402
        flux_pick = os.path.join(os.path.dirname(CHECKPOINT), 'flux_pick.safetensors')
        open(flux_pick, 'wb').write(b'flux')
        sd_pick = os.path.join(os.path.dirname(CHECKPOINT), 'sd_pick.safetensors')
        open(sd_pick, 'wb').write(b'sd')
        for path, version_id in ((flux_pick, 93001), (sd_pick, 93002)):
            db.upsert_version({'id': version_id, 'model_id': 94000 + version_id, 'file_path': path,
                               'file_name': os.path.basename(path), 'file_size': 4, 'file_extension': '.safetensors',
                               'has_civitai_data': True, 'nsfw_level': 1})
        db.set_architecture(flux_pick, 'flux', 'Flux', False, False, '1', file_type='Checkpoint')
        db.set_architecture(sd_pick, 'sd', 'SD15', True, True, '1', file_type='Checkpoint')
        listed = {'m': types.SimpleNamespace(filename=CHECKPOINT, title='linked/m.safetensors [abc]'),
                  'f': types.SimpleNamespace(filename=flux_pick, title='flux_pick.safetensors [f1]'),
                  's': types.SimpleNamespace(filename=sd_pick, title='sd_pick.safetensors [s1]')}
        sd_models.checkpoints_list = listed
        sd_models.checkpoint_aliases = {info.title: info for info in listed.values()}
        kinds = {'sdxl_vae.safetensors': ('vae_sd', 2), 'clip_l.safetensors': ('clip_l', 2),
                 't5xxl_fp16.safetensors': ('t5xxl', 2), 'ae.safetensors': ('vae_ae', 2)}
        host.installed_modules = lambda: {label: label for label in kinds}
        real_classify, real_saved = fi.classify_file, host.saved_modules
        fi.classify_file = lambda path: kinds.get(os.path.basename(path), (None, 0))
        host.saved_modules = lambda preset: []
        try:
            picked = lambda name: client.get('/model-manager/send/plan', params={
                'kind': 'generation', 'generation': generation_id, 'use_checkpoint': name}).json()
            plan = picked('flux_pick.safetensors [f1]')
            check('6. an SD generation sent with a Flux pick: none of its recorded SD VAE, the Flux family\'s modules',
                  (plan['preset'], plan['checkpoint'], plan['instead'], plan['pick'], plan['other_model'], plan['target']),
                  ('flux', 'flux_pick.safetensors [f1]', 'flux_pick.safetensors', 'model', True,
                   ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors']))
            plan = picked('sd_pick.safetensors [s1]')
            check('   and with an SD checkpoint of another model: none of its recorded modules either',
                  (plan['preset'], plan['other_model'], plan['target']), ('sd', True, []))
            plan = picked('linked/m.safetensors [abc]')
            check('   its own checkpoint picked: as it was made, its modules kept, nothing said instead',
                  (plan['other_model'], plan['target'], 'instead' in plan), (False, ['sdxl_vae.safetensors'], False))

            # A pick no sync has recorded (#404): Forge lists it, the library has
            # no row. Its header is read, nothing stored, and its family's
            # modules picked - none were, while the notice said they were.
            from model_manager.architecture import Architecture   # noqa: E402
            from model_manager.send_plan import SendModel         # noqa: E402
            import model_manager.forge_modules as fm              # noqa: E402
            import model_manager.send as send_mod                 # noqa: E402
            new_pick = os.path.join(os.path.dirname(CHECKPOINT), 'flux_new.safetensors')
            open(new_pick, 'wb').write(b'flux')
            listed['n'] = types.SimpleNamespace(filename=new_pick, title='flux_new.safetensors [n1]')
            sd_models.checkpoint_aliases = {info.title: info for info in listed.values()}
            real_identify = fi.identify
            fi.identify = lambda path, *a, **k: (Architecture('flux', 'Flux', False, False)
                                                  if os.path.basename(path) == 'flux_new.safetensors'
                                                  else real_identify(path, *a, **k))
            flux_modules = ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors']
            try:
                plan = picked('flux_new.safetensors [n1]')
                check('404. an SD generation sent with a Flux pick no sync has recorded: its file read, '
                      'the Flux family\'s modules',
                      (plan['preset'], plan['pick'], plan['target']), ('flux', 'model', flux_modules))
                check('    and nothing stored: the library still has no row for it', db.get_version(new_pick), None)
            finally:
                fi.identify = real_identify
                del listed['n']
                sd_models.checkpoint_aliases = {info.title: info for info in listed.values()}
                os.remove(new_pick)

            # Forge offering no T5 (#411): the kind is handed to the page, which
            # names it - as a Civitai image's plan always did.
            host.installed_modules = lambda: {label: label for label in kinds if label != 't5xxl_fp16.safetensors'}
            plan = picked('flux_pick.safetensors [f1]')
            check('411. a Flux pick, Forge offering no T5: T5 handed on as missing, the rest selected',
                  (plan.get('missing'), plan['target'], plan['modules_missing']),
                  (['t5xxl'], ['clip_l.safetensors', 'ae.safetensors'], []))
            host.installed_modules = lambda: {label: label for label in kinds}

            # An all-in-one pick: the kinds it brings itself are handed on, for
            # the page to say why the box is empty.
            db.set_architecture(flux_pick, 'flux', 'Flux', True, True, '1', file_type='Checkpoint')
            try:
                plan = picked('flux_pick.safetensors [f1]')
                check('    a Flux pick that brings its own text encoders and VAE: those kinds handed on, none selected',
                      (plan.get('bundled'), plan['target']), (['clip_l', 't5xxl', 'vae_ae'], []))
            finally:
                db.set_architecture(flux_pick, 'flux', 'Flux', False, False, '1', file_type='Checkpoint')

            # Send's settings naming a file Forge does not list, for the family.
            real_preferred = fm.preferred_modules
            fm.preferred_modules = lambda preset: ['t5_elsewhere.safetensors'] if preset == 'flux' else []
            try:
                plan = picked('flux_pick.safetensors [f1]')
                check('    the settings naming a T5 file Forge does not list: that name handed on as not found',
                      plan.get('not_found'), ['t5_elsewhere.safetensors'])
            finally:
                fm.preferred_modules = real_preferred

            # The real family_pick, which both Queue for several suites stand in
            # for: the same two lists, and for a family not known nothing of
            # Forge's modules read - Change's window hands an unread row's.
            check('    the real family_pick: the labels to select and the kinds missing, as before',
                  send_mod.family_pick(db, flux_pick), (flux_modules, []))
            check('    handed what the file is: the same, the file not read again',
                  send_mod.family_pick(db, flux_pick, SendModel(preset='flux', model_class='Flux')), (flux_modules, []))

            def no_read(path):
                raise AssertionError('a module read for a family not known')
            fi.classify_file = no_read
            check('    handed no family: nothing, and no module read',
                  send_mod.family_pick(db, flux_pick, SendModel()), ([], []))
            fi.classify_file = lambda path: kinds.get(os.path.basename(path), (None, 0))
        finally:
            fi.classify_file, host.saved_modules = real_classify, real_saved
    finally:
        store.needs_check, host.installed_modules = real_check, real_installed

# ------------------------------------------------------ a failure costs nothing
p = Processing(n_iter=1)
real = db.record_generation
db.record_generation = lambda *a: (_ for _ in ()).throw(RuntimeError('disk full'))
try:
    check('a failure while recording is not the generation\'s: it is printed, not raised',
          generate(p, PROMPTS[:2], [[]]), None)
finally:
    db.record_generation = real

# --------------------------------------- a file Sync images brought in, recorded
# Sync images (#233) may have read a file from its folder before the recorder
# writes it - a result saved while a sync runs. The full record wins: the
# sync's row for that file goes, and only the recorder's remains.
synced = os.path.join(OUT, 'synced-0.png')
db.record_generation({'created_at': '2026-01-01T00:00:00', 'mode': 'txt2img', 'image_count': 1,
                      'source_id': db.image_source_id(OUT)},
                     [{'position': 0, 'path': synced, 'meta': {'Steps': '30'}}], [[]])
generate(Processing(n_iter=1), PROMPTS[:2], [[]], extra_saves=False, names=['synced-0.png', 'synced-1.png'])
check('the recorder replaces the row a sync wrote for its file',
      [tuple(r) for r in db._get_connection().execute(
          "SELECT g.source_id IS NULL, d.infotext IS NOT NULL FROM generation_images gi "
          "JOIN generations g ON g.id = gi.generation_id JOIN generation_image_details d ON d.image_id = gi.id "
          "WHERE gi.path = ?", (synced,)).fetchall()],
      [(1, 1)])
# Forge takes a typed seed of 2^63 (its box rounds 9223372036854775808 to
# ...6000, and torch takes up to 2^64 - 1); binding it failed the write, and
# the recorder lost the generation, after taking the synced row away (#232).
big_synced = os.path.join(OUT, 'big-0.png')
db.record_generation({'created_at': '2026-01-01T00:00:00', 'mode': 'txt2img', 'image_count': 1,
                      'source_id': db.image_source_id(OUT)},
                     [{'position': 0, 'path': big_synced, 'meta': {'Steps': '30'}}], [[]])
big_id = generate(Processing(n_iter=1, batch_size=1), PROMPTS[:1], [[]], extra_saves=False, names=['big-0.png'],
                  seeds=[2 ** 63], subseeds=[2 ** 64 - 2])
big = db.get_generation(big_id) if isinstance(big_id, int) else {'images': [{}]}
check('232. a seed of 2^63 and a variation seed past it: recorded, neither stored, its infotext whole, the synced '
      'row replaced',
      (isinstance(big_id, int), big['images'][0].get('seed'), big['images'][0].get('subseed'),
       'Seed: %d' % 2 ** 63 in (big['images'][0].get('infotext') or ''),
       [tuple(r) for r in db._get_connection().execute(
           "SELECT g.source_id IS NULL FROM generation_images gi JOIN generations g ON g.id = gi.generation_id "
           "WHERE gi.path = ?", (big_synced,)).fetchall()]),
      (True, None, None, True, [(1,)]))

# ------------------------------------------ a prompt goes with its last user (#248)
# Each prompt's text is one row of `prompts`, shared by every generation and
# image that names it, and by the prompts it heads as their tidied text. A
# delete removes the prompts it leaves unnamed, in its own transaction.
raw = db._get_connection()
UNUSED = ("SELECT p.id FROM generation_prompts p "
          "WHERE NOT EXISTS (SELECT 1 FROM generations g WHERE g.prompt_id = p.id OR g.negative_id = p.id) "
          "AND NOT EXISTS (SELECT 1 FROM generation_images i WHERE i.prompt_id = p.id OR i.negative_id = p.id) "
          "AND NOT EXISTS (SELECT 1 FROM generation_prompts q WHERE q.grouped_as = p.id AND q.id <> p.id)")


def prompt_row(text):
    row = raw.execute("SELECT id, grouped_as FROM generation_prompts WHERE text = ?", (text,)).fetchone()
    return tuple(row) if row else None


serial = [0]


def keep(prompt, negative=None, images=None, files=None):
    """A generation of `prompt`: one image of its own, or one per text of `images`."""
    images = images if images is not None else [prompt]
    rows = []
    for position, text in enumerate(images):
        serial[0] += 1
        rows.append({'position': position, 'path': os.path.join(OUT, 'p248', '%d.png' % serial[0]),
                     'prompt': text, 'negative_prompt': negative})
    generation = {'created_at': '2026-02-01T00:00:00', 'mode': 'txt2img', 'image_count': len(rows),
                  'prompt': prompt, 'negative_prompt': negative}
    if files:
        generation['checkpoint_path'] = files[0]
    return db.record_generation(generation, rows, [list(files or []) for _ in rows])


def image_ids(generation_id):
    return [i['id'] for i in db.get_generation(generation_id)['images']]


g = keep('p248 alone', 'p248 alone, its negative')
db.delete_generation(g)
check('a generation deleted takes its prompt and negative prompt, which nothing else names',
      (prompt_row('p248 alone'), prompt_row('p248 alone, its negative')), (None, None))

# The other names it as its own prompt alone: its image was made from a wildcard.
g, other = keep('p248 shared'), keep('p248 shared', images=['p248 shared, drawn'])
before = prompt_row('p248 shared')
db.delete_generation(g)
check('a prompt another generation names stays, under its number', prompt_row('p248 shared'), before)
db.delete_generation(other)

g = keep('p248 template __colour__', images=['p248 red', 'p248 blue'])
red, blue = image_ids(g)
db.delete_generation_image(red)
check("one image of a wildcard batch deleted takes its own prompt; the batch's stays",
      (prompt_row('p248 red'), prompt_row('p248 blue') is not None,
       prompt_row('p248 template __colour__') is not None), (None, True, True))
db.delete_generation_image(blue)
check("the batch's last image takes the generation's prompt with it",
      (prompt_row('p248 blue'), prompt_row('p248 template __colour__')), (None, None))

head_user = keep('p248 a b')
g = keep('p248 a  b')
check('a prompt with loose spacing is grouped under its tidied text',
      prompt_row('p248 a  b')[1], prompt_row('p248 a b')[0])
head = prompt_row('p248 a b')
db.delete_generation(g)
check('a member deleted goes; its head, which an image names, stays',
      (prompt_row('p248 a  b'), prompt_row('p248 a b')), (None, head))
db.delete_generation(head_user)

g = keep('p248 c  d')
db.delete_generation(g)
check('a member deleted takes its head, when nothing else names the head',
      (prompt_row('p248 c  d'), prompt_row('p248 c d')), (None, None))

g, sibling = keep('p248 e  f'), keep('p248 e   f')
head = prompt_row('p248 e f')
db.delete_generation(g)
check("a head another member still names stays", prompt_row('p248 e f'), head)
db.delete_generation(sibling)
check('and goes with the last of them', prompt_row('p248 e f'), None)

if has_fastapi:
    whole = [keep('p248 selected one'), keep('p248 selected two')]
    batch = keep('p248 selected batch', images=['p248 selected a', 'p248 selected b', 'p248 selected c'])
    body = client.post('/model-manager/generations/delete-many', data={
        'generation_ids': ','.join(map(str, whole)), 'image_ids': ','.join(map(str, image_ids(batch)))}).json()
    check('Delete selected - two generations and three images in one press - takes their prompts',
          (body['images'], [prompt_row(t) for t in ('p248 selected one', 'p248 selected two', 'p248 selected batch',
                                                     'p248 selected a', 'p248 selected b', 'p248 selected c')]),
          (5, [None] * 6))

check('no delete above left a prompt nothing names', [r[0] for r in raw.execute(UNUSED)], [])

# Another writer - the other WebUI on a shared database, or this one's Delete -
# removes a prompt between the recorder's lookup and its write. The recorder
# holds the write lock from before its lookup, so the delete waits.
first = keep('p248 raced')
ops = db._generations
real_lookup = ops._prompt_id
other_writer = sqlite3.connect(db.db_path, timeout=0.2)
raced = []


def lookup_then_raced(cursor, text):
    found = real_lookup(cursor, text)
    if text == 'p248 raced' and not raced:
        try:
            other_writer.execute('DELETE FROM generation_images WHERE generation_id = ?', (first,))
            other_writer.execute('DELETE FROM generations WHERE id = ?', (first,))
            other_writer.execute('DELETE FROM generation_prompts WHERE id = ?', (found,))
            other_writer.commit()
            raced.append('deleted')
        except sqlite3.OperationalError:
            other_writer.rollback()
            raced.append('waited')
    return found


ops._prompt_id = lookup_then_raced
try:
    second = keep('p248 raced')
finally:
    ops._prompt_id = real_lookup
    other_writer.close()
check("a delete between the recorder's lookup and its write waits; the generation keeps its prompt",
      (raced, db.get_generation(second)['prompt']), (['waited'], 'p248 raced'))
db.delete_generation(second)
if raced == ['waited']:
    db.delete_generation(first)


# What a delete reads must not grow with the library: the prompts it frees are
# looked up through an index, and its resource rows found by its images.
def steps(call):
    count = [0]

    def tick():
        count[0] += 1
    raw.set_progress_handler(tick, 1)
    try:
        call()
    finally:
        raw.set_progress_handler(None, 1)
    return count[0]


def deletes(tag):
    """Steps to delete a generation whose prompt another names, and one whose prompt then goes."""
    used = keep('p248 steps, used', files=[CHECKPOINT])
    still = keep('p248 steps, used', files=[CHECKPOINT])
    alone = keep('p248 steps, alone ' + tag, 'p248 steps, its negative ' + tag, files=[CHECKPOINT])
    out = (steps(lambda: db.delete_generation(used)), steps(lambda: db.delete_generation(alone)))
    db.delete_generation(still)
    return out


small = deletes('small')
db.record_generations([({'created_at': '2026-02-02T00:00:00', 'mode': 'txt2img', 'image_count': 2,
                         'prompt': 'p248 filler %d' % n, 'negative_prompt': 'p248 filler negative %d' % n,
                         'checkpoint_path': CHECKPOINT},
                        [{'position': p, 'path': os.path.join(OUT, 'p248', 'filler-%d-%d.png' % (n, p)),
                          'prompt': 'p248 filler %d' % n, 'negative_prompt': 'p248 filler negative %d' % n}
                         for p in range(2)], [[CHECKPOINT], [CHECKPOINT]]) for n in range(1500)])
large = deletes('large')
check("deleting a generation reads only its own: as many steps with 3,000 more images (its resource rows by image)",
      large[0] <= small[0] + 50, True)
check('deleting one whose prompts then go: as many steps with 3,000 more images (each looked up by an index)',
      large[1] <= small[1] + 50, True)
if large[0] > small[0] + 50 or large[1] > small[1] + 50:
    print('   steps, with a prompt still named and with one freed: %r before, %r after' % (small, large))

# ------------------------------------- ADetailer ends a copy of the run (#241)
def adetailer_generate(p, prompts):
    """A generation through the hooks with ADetailer's calls on copies of the
    run, made in its postprocess_image before ours sees the result: at a
    batch's first image every script's end hook on a copy, so others can clean
    up before its own pass; at its last, the start hooks on another."""
    generations.before_process(p)
    p.all_prompts = prompts
    p.all_negative_prompts = ['blurry'] * len(prompts)
    p.all_seeds = [1000 + i for i in range(len(prompts))]
    p.all_subseeds = [5000 + i for i in range(len(prompts))]
    generations.process(p)
    for n in range(p.n_iter):
        p.iteration = n
        networks.loaded_networks = []
        generations.process_batch(p)
        for b in range(p.batch_size):
            if b == 0:
                generations.postprocess(copy.copy(p), types.SimpleNamespace(video_path=None))
            if b == p.batch_size - 1:
                twin = copy.copy(p)
                generations.before_process(twin)
                generations.process(twin)
            index = n * p.batch_size + b
            pp = PP(Image('sampled %d' % index), index)
            generations.result_ready(p, pp)
            pp.image.infotext = '%s\nSteps: 30, Seed: %d' % (prompts[index], 1000 + index)
            save(p, pp.image, '%05d.png' % counter[0])
            counter[0] += 1
    return generations.postprocess(p, types.SimpleNamespace(video_path=None))


def generation_count():
    return db._get_connection().execute('SELECT COUNT(*) FROM generations').fetchone()[0]


said_from = console.said()
for n_iter, prompts in ((1, PROMPTS[:2]), (2, PROMPTS), (3, PROMPTS + PROMPTS[:2])):
    before = generation_count()
    made = adetailer_generate(Processing(n_iter=n_iter, batch_size=2), prompts)
    check('ADetailer at batch count %d: one generation, its %d images once' % (n_iter, len(prompts)),
          (generation_count() - before, db.get_generation(made)['image_count'] if made else None),
          (1, len(prompts)))
lines = [line['text'] for line in console.since(said_from)[0]]
check('and a copy\'s end hook says nothing: three "Recorded generation" lines, no "not recorded"',
      (sum(t.startswith('Recorded generation') for t in lines), sum(t.startswith('Generation not recorded') for t in lines)),
      (3, 0))

# Every way to delete images runs the step: a method that deletes them, or calls
# one that does, also calls drop_unused_prompts.
import ast                                               # noqa: E402

DELETERS = {'remove', '_delete_image'}
missing = []
for module in ('generations_ops.py', 'database.py'):
    with open(os.path.join(ROOT, 'model_manager', 'db', module), encoding='utf-8') as source:
        tree = ast.parse(source.read())
    for node in ast.walk(tree):
        if not isinstance(node, ast.FunctionDef) or node.name in DELETERS:
            continue
        # Ours: self.remove(), self._generations.remove() - not a list's or a task's.
        ours = {c.func.attr for c in ast.walk(node) if isinstance(c, ast.Call) and isinstance(c.func, ast.Attribute)
                and ast.unparse(c.func.value) in ('self', 'self._generations')}
        texts = [c.value for c in ast.walk(node) if isinstance(c, ast.Constant) and isinstance(c.value, str)]
        deletes_images = bool(ours & DELETERS) or any(re.search(r'DELETE FROM generation_images\b', t) for t in texts)
        if deletes_images and 'drop_unused_prompts' not in ours:
            missing.append('%s %s' % (module, node.name))
check('each method that deletes images runs the step that drops their unused prompts', missing, [])

# ------------------------------------------------- a generation's settings row
# What each generation was made with (#378), one row a generation, written
# with it and gone with it, whichever way it goes.
SETS = os.path.join(WORK, 'settings')
LINE = 'a cat\nNegative prompt: blurry\nSteps: 20, Sampler: Euler a, CFG scale: 7, Seed: 1, Size: 512x512'


def settings_of(generation_id):
    row = db._get_connection().execute("SELECT sampler, steps, cfg FROM generation_params WHERE generation_id = ?",
                                       (generation_id,)).fetchone()
    return tuple(row) if row else None


def orphan_settings():
    return db._get_connection().execute("SELECT COUNT(*) FROM generation_params WHERE generation_id NOT IN "
                                        "(SELECT id FROM generations)").fetchone()[0]


def a_generation(name, line=LINE, images=1, source=None, meta=None):
    generation = {'created_at': '2026-02-01T00:00:00', 'mode': 'txt2img', 'image_count': images}
    if line is not None:
        generation['infotext'] = line
    if source is not None:
        generation['source_id'] = source
    rows = [{'position': i, 'path': os.path.join(SETS, '%s-%d.png' % (name, i)), 'meta': meta or {},
             'prompt_nsfw_level': 1,
             **({'infotext': line} if line is not None else {})} for i in range(images)]
    return generation, rows, [[] for _ in rows]


recorded = db.record_generation(*a_generation('recorded'))
check('a recorded generation gets its settings row, from its settings line',
      settings_of(recorded), ('Euler a', 20, 7.0))
named = db.record_generation(*a_generation('named', line=None,
                                           meta={'Sampler': 'DPM++ 2M', 'Steps': '28', 'CFG scale': '5'}))
check('    one with no text, by what Sync images read from its file name', settings_of(named), ('DPM++ 2M', 28, 5.0))
bare = db.record_generation(*a_generation('bare', line='just a prompt'))
check('    one whose text gives no setting: no row', settings_of(bare), None)

SYNCED = os.path.join(SETS, 'synced')
source = db.image_source_id(SYNCED)
one, two, three = db.record_generations([a_generation('s1', source=source), a_generation('s2', source=source, images=2),
                                         a_generation('s3', source=source)])
check('synced generations each get one', [settings_of(g) is not None for g in (one, two, three)], [True] * 3)
again = db.replace_synced_generations([a_generation('s1', source=source,
                                                    line='x\nSteps: 30, Sampler: Euler, CFG scale: 4')])
check('Force sync: the old row goes with its generation, the new one has the new settings',
      (settings_of(one), settings_of(again[0]) if again else None, orphan_settings()), (None, ('Euler', 30, 4.0), 0))

images = [i['id'] for i in db.get_generation(two)['images']]
db.delete_generation_image(images[0])
check('one of a generation\'s images deleted: its settings stay', settings_of(two), ('Euler a', 20, 7.0))
db.delete_generation_image(images[1])
check('    its last image deleted: they go with it', (settings_of(two), orphan_settings()), (None, 0))
db.delete_generation(recorded)
check('a generation deleted: its settings go', (settings_of(recorded), orphan_settings()), (None, 0))

four, five = db.record_generations([a_generation('s4', source=source), a_generation('s5', source=source)])
db.drop_synced_copies([(db.get_generation(four)['images'][0]['id'], db.get_generation(five)['images'][0]['id'])])
check('Sync images dropping a copy, the generation\'s last image: its settings go',
      (settings_of(four), settings_of(five) is not None, orphan_settings()), (None, True, 0))
db.replace_imported_images([os.path.join(SETS, 's5-0.png')])
check('the recorder replacing a synced row: the synced generation\'s settings go',
      (settings_of(five), orphan_settings()), (None, 0))
db.delete_synced_from(SYNCED)
check('Remove folder: every synced generation\'s settings go, before its generation',
      (settings_of(three), orphan_settings()), (None, 0))

task = db.add_task({'install': 'install-here', 'forge': 'neo', 'mode': 'txt2img', 'inputs': {'prompt': 'p'},
                    'checkpoints': [{'checkpoint': 'model.safetensors', 'modules': []}]})
made_by_task = db.record_generation(*a_generation('task'))
db.link_task_generation(task, made_by_task)
db.delete_task(task, True)
check('a task deleted with its data: its generations\' settings go',
      (settings_of(made_by_task), orphan_settings()), (None, 0))

from model_manager.repairs import recorded_twice      # noqa: E402
early = db.record_generation(*a_generation('twice'))
kept = db.record_generation(*a_generation('twice'))
recorded_twice.remove(db, [early])
check('the recorded-twice repair removing an early copy: its settings go, the copy kept keeps its own',
      (settings_of(early), settings_of(kept), orphan_settings()), (None, ('Euler a', 20, 7.0), 0))

# And any way of deleting a generation's row added later: a method whose SQL
# deletes from generations deletes its settings row too.
unmatched = []
for folder, _, names in os.walk(os.path.join(ROOT, 'model_manager')):
    for name in names:
        if not name.endswith('.py') or name == 'migrations.py':
            continue
        with open(os.path.join(folder, name), encoding='utf-8') as source_file:
            tree = ast.parse(source_file.read())
        for node in ast.walk(tree):
            if isinstance(node, ast.FunctionDef):
                texts = [c.value for c in ast.walk(node) if isinstance(c, ast.Constant) and isinstance(c.value, str)]
                if any(re.search(r'DELETE FROM generations\b', t) for t in texts) \
                        and not any('DELETE FROM generation_params' in t for t in texts):
                    unmatched.append('%s %s' % (name, node.name))
check('each method that deletes a generation\'s row deletes its settings row', unmatched, [])

# ---------------------------------------------------------------- a run rated inside a task (#401)
# Opened, a task of several checkpoints lists its runs; rating one names the
# task, so the tile comes back named by its checkpoint, and the header counts
# the task's images - not the level above it.
if has_fastapi:
    import generation_fixture                            # noqa: E402
    tdb, gid = generation_fixture.several_library(os.path.join(WORK, 'several'), ROOT)
    held_db = dbmod._db_instance
    dbmod._db_instance = tdb
    try:
        # g21 is linked to tasks 104 and 105, and is 104's: inside 105 it is not there to rate.
        not_its = rate(generation=gid[21], task=105, level=4, nsfw_images='all').json()
        inside = rate(generation=gid[6], task=100, level=4, nsfw_images='all').json()
        outside = rate(generation=gid[6], level=1, nsfw_images='all').json()
        # A task's tile rated whole (#401): the generations it stood for, no `generation`.
        def rate_tile(gs, level, nsfw):
            return rate(generations=','.join(str(gid[g]) for g in gs), level=level, nsfw_images=nsfw).json()
        whole = rate_tile([18, 16, 11, 8], 1, 'all')
        task_103 = [i for g in (8, 11, 16, 18) for i in tdb.get_generation(gid[g])['images']]
        hidden = rate_tile([18, 16, 11, 8], 8, 'safe')
        part_of = rate_tile([16, 11], 4, 'all')
        # Through the NSFW switch: only the images it lets through are rated.
        shown_110 = [i['id'] for g in (3, 14) for i in tdb.get_generation(gid[g])['images']
                     if (i['user_nsfw_level'] if i['user_nsfw_level'] is not None else i['prompt_nsfw_level'] or 99) <= 3]
        through = rate_tile([14, 3], 2, 'safe')
        rated_110 = [i['id'] for g in (3, 14) for i in tdb.get_generation(gid[g])['images'] if i['user_nsfw_level'] == 2]
        nothing = rate(generations='abc,,', level=4, nsfw_images='all')
        rated_ids = {i['id'] for g in (11, 16) for i in tdb.get_generation(gid[g])['images'] if i['user_nsfw_level'] == 4}
        others = {i['id'] for g in (8, 18) for i in tdb.get_generation(gid[g])['images'] if i['user_nsfw_level'] == 4}
        # A tile of task 106 drawn with g26 alone: its Delete takes g26, and g28 - a run not on it - stays.
        deleted = client.post('/model-manager/generations/delete-many',
                              data={'generation_ids': f'{gid[26]}', 'delete_files': 'false'}).json()
        task_row_kept = tdb.get_task(106) is not None
        gone = [tdb.get_generation(gid[g]) is None for g in (26, 28)]
    finally:
        dbmod._db_instance = held_db
        tdb.close()
    check('a run rated inside its task: every image of it, its tile named by its checkpoint, the header the task\'s',
          [inside.get('rated'), (inside.get('tile') or {}).get('checkpoint_name'),
           (inside.get('scope') or {}).get('count'), (inside.get('scope') or {}).get('task')],
          [3, 'b', 6, {'id': 100, 'checkpoints': 3}])
    check('a generation two tasks link, rated inside the higher: nothing rated, no tile',
          [not_its.get('rated'), not_its.get('tile')], [0, None])
    check('a task\'s tile rated whole: every image of its runs shown, the tile back, rated, one task\'s',
          [whole.get('rated'), len(task_103), [(t['kind'], t.get('task', {}).get('id'), t['user_level'])
                                              for t in whole.get('tiles', [])]],
          [9, 9, [('task', 103, 1)]])
    check('rated X with NSFW hidden: every image now hidden, no tile', hidden.get('tiles'), [])
    check('the generations the tile stood for alone: a run that is not among them is not rated, and two of one '
          'checkpoint come back as batches', [len(rated_ids), len(others),
                                              [t['kind'] for t in part_of.get('tiles', [])]],
          [5, 0, ['generation', 'generation']])
    check('Delete of a task tile, through delete-many: every image of its generations gone, a run not on it '
          'kept, the task\'s row kept', [deleted.get('images'), gone, task_row_kept], [3, [True, False], True])
    check('rated through the NSFW switch: the images it shows alone', [through.get('rated'), sorted(rated_110)],
          [len(shown_110), sorted(shown_110)])
    check('which are not all of them: the check can tell',
          0 < len(shown_110) < sum(len(tdb.get_generation(gid[g])['images']) for g in (3, 14)), True)
    check('a list holding no generation is nothing to rate, as a server before it answers',
          [nothing.status_code, nothing.json().get('error')], [400, 'Nothing to rate'])
    check('the same run rated outside the task: the header counts the whole level',
          [(outside.get('scope') or {}).get('count', 0) > 6, 'task' in (outside.get('scope') or {})], [True, False])

# ------------------------------- a weight Forge's reader refuses (#315)
# Forge's reader raises on a weight float() cannot read - (sky:.1.1) - in either
# prompt. A generation made with one (on an engine that takes it, or with
# Emphasis "None") is recorded all the same, its prompts and infotext as written.
import weight_reader                                     # noqa: E402
import model_manager.forge_host as host_315              # noqa: E402
plain_parse = generations.parse_generation_parameters


def refusing(text):
    parsed = plain_parse(text)
    weight_reader.parse_prompt_attention(parsed.get('Prompt', ''))
    weight_reader.parse_prompt_attention(parsed.get('Negative prompt', ''))
    return parsed


def meta_of(*args):
    try:
        return generations.infotext_meta(*args)
    except Exception as e:                               # noqa: BLE001
        return 'raised %s' % type(e).__name__


restore_reader = weight_reader.install(host_315)
generations.parse_generation_parameters = refusing
try:
    made = generate(Processing(n_iter=1, batch_size=1), ['(sky:.1.1) a lighthouse'], [[]], extra_saves=False)
    kept = db.get_generation(made)['images'][0] if made else {}
    check('315. a generation whose prompt Forge refuses is recorded, its prompt and infotext as written',
          [bool(made), (kept.get('meta') or {}).get('prompt'), (kept.get('infotext') or '').split('\n')[0]],
          [True, '(sky:.1.1) a lighthouse', '(sky:.1.1) a lighthouse'])
    TEXT = ('(sky:.1.1) a lighthouse,\n at dusk\nNegative prompt: (haze:.2.2) blurry\n'
            'Steps: 30, Sampler: Euler, Seed: 1')
    read = meta_of(TEXT)
    check('    a text Forge refuses is read from its own lines, nothing in it changed: the prompt over its two lines, '
          'the negative, the settings',
          [read.get(k) for k in ('prompt', 'negativePrompt', 'steps', 'sampler', 'seed')] if isinstance(read, dict) else read,
          ['(sky:.1.1) a lighthouse,\n at dusk', '(haze:.2.2) blurry', '30', 'Euler', '1'])
    generations.parse_generation_parameters = lambda text: {**plain_parse(text), 'Prompt': plain_parse(text)['Prompt']
                                                            .replace(', cinematic', '')}
    check('    a text Forge reads is Forge\'s reading, as before - a saved style taken out (guard)',
          (meta_of('a lighthouse, cinematic\nNegative prompt: blurry\nSteps: 30, Sampler: Euler, Seed: 1') or {})
          .get('prompt'), 'a lighthouse')
finally:
    generations.parse_generation_parameters = plain_parse
    restore_reader()

# ------------------------------------------- a queued run stays one generation (#168)
# A queued task is made one call of Generate's function a batch; each later
# call's batch goes into the generation its run's first call made. The
# runner names that generation for the call's id before it (name_generation);
# the recorder adds to it, or notes the generation it made. Driven here under
# a queue's id for each call, as the runner would.
from model_manager import forge_host                     # noqa: E402
from model_manager.scheduler import runner as queue_runner   # noqa: E402

name_generation = getattr(queue_runner, 'name_generation', lambda *a: None)
take_made = getattr(queue_runner, 'take_made', lambda job: None)
generation_for = getattr(queue_runner, 'generation_for', lambda job: None)
held_job = (generations.current_job, forge_host.current_job)
queued = db.add_task({'install': 'test', 'mode': 'txt2img', 'inputs': {'fixed': {}}})


def as_call(call):
    """Run what follows under the queue's id for the task's call `call`."""
    job = 'task(mmq-%d-17000000000%02d)' % (queued, call)
    generations.current_job = forge_host.current_job = lambda: job
    return job


def ran(job, prompts, **named):
    p = Processing(n_iter=1, batch_size=2)
    return generate(p, prompts, [[]], extra_saves=False, **named)


def linked(generation_id):
    return db._get_connection().execute('SELECT COUNT(*) FROM task_generations WHERE task_id = ? '
                                        'AND generation_id = ?', (queued, generation_id)).fetchone()[0]


try:
    job = as_call(0)
    first = ran(job, PROMPTS[:2], seeds=[2000, 2001])
    check('168. a run\'s first call: a generation, noted under the call\'s id',
          (isinstance(first, int), take_made(job), linked(first)), (True, first, 1))

    rows_before = generation_count()
    job = as_call(1)
    name_generation(job, first, 1)
    added = ran(job, PROMPTS[2:4], seeds=[2002, 2003])
    g = db.get_generation(first)
    check('168. a later call, its run\'s generation named: the batch goes into it - images 4, positions 2 and 3, '
          'iteration 1, Batch count 2; no new row',
          (added, g['image_count'], [(i['position'], i['iteration'], i['seed']) for i in g['images']], g['n_iter'],
           generation_count() - rows_before),
          (first, 4, [(0, 0, 2000), (1, 0, 2001), (2, 1, 2002), (3, 1, 2003)], 2, 0))
    check('168. and it notes no new generation', take_made(job), None)

    real_level = generations.generated_level
    generations.generated_level = lambda meta: PROMPT_LEVEL if 'explicit' in ((meta or {}).get('prompt') or '') else PG
    try:
        job = as_call(2)
        name_generation(job, first, 2)
        ran(job, ['an explicit fox', 'an explicit cat'], seeds=[2004, 2005])
    finally:
        generations.generated_level = real_level
    check('168. an added batch more explicit than the generation: the generation takes the higher level',
          db.get_generation(first)['prompt_nsfw_level'], PROMPT_LEVEL)

    db.delete_generation_image(db.get_generation(first)['images'][1]['id'])
    job = as_call(3)
    name_generation(job, first, 3)
    ran(job, PROMPTS[:2], seeds=[2006, 2007])
    g = db.get_generation(first)
    check('168. an image deleted between calls moves nothing: the next batch at positions 6 and 7, iteration 3',
          [(i['position'], i['iteration']) for i in g['images']][-2:], [(6, 3), (7, 3)])

    said_from = console.said()
    db.delete_generation(first)
    job = as_call(4)
    name_generation(job, first, 4)
    remade = ran(job, PROMPTS[:2], seeds=[2008, 2009])
    lines = [line['text'] for line in console.since(said_from)[0]]
    check('168. the generation deleted before the call: a new one, linked to the task, said in the console, noted, '
          "its images in the run's numbering",
          (isinstance(remade, int) and remade != first, linked(remade) if isinstance(remade, int) else 0,
           any('is gone' in t for t in lines), take_made(job),
           [(i['position'], i['iteration']) for i in db.get_generation(remade)['images']]
           if isinstance(remade, int) else None),
          (True, 1, True, remade, [(8, 4), (9, 4)]))

    job = as_call(5)
    name_generation(job, remade, 5)
    count_before = db.get_generation(remade)['image_count']
    unsaved(Processing(n_iter=1, batch_size=2), PROMPTS[:2], [[]])
    check('168. a later call that records nothing (saving off): the run\'s generation as it was, nothing noted',
          (db.get_generation(remade)['image_count'], take_made(job)), (count_before, None))

    job = as_call(6)
    made_first = ran(job, PROMPTS[:2])
    check('168. a call whose run had no generation yet (its first recorded nothing): it makes the generation',
          (isinstance(made_first, int), take_made(job)), (True, made_first))

    opened = []
    real_sources = generations._inputs_and_sources
    generations._inputs_and_sources = lambda *a: (opened.append(a), real_sources(*a))[1]
    try:
        job = as_call(7)
        name_generation(job, made_first, 1)
        before_inputs = db._get_connection().execute('SELECT COUNT(*) FROM generation_input_files').fetchone()[0]
        ran(job, PROMPTS[2:4])
        after_inputs = db._get_connection().execute('SELECT COUNT(*) FROM generation_input_files').fetchone()[0]
    finally:
        generations._inputs_and_sources = real_sources
    check("168. a later call adds its batch with no inputs read and no starting image kept: the first call's",
          (opened, after_inputs - before_inputs, db.get_generation(made_first)['image_count']), ([], 0, 4))

    synced = os.path.join(OUT, 'queued-synced-1.png')
    db.record_generation({'created_at': '2026-01-01T00:00:00', 'mode': 'txt2img', 'image_count': 1,
                          'source_id': db.image_source_id(OUT)},
                         [{'position': 0, 'path': synced, 'meta': {'Steps': '30'}}], [[]])
    job = as_call(8)
    name_generation(job, made_first, 2)
    ran(job, PROMPTS[:2], names=['queued-synced-0.png', 'queued-synced-1.png'])
    check("168. a sync's copy of a file the added batch saved: replaced, as for any press",
          [tuple(r) for r in db._get_connection().execute(
              'SELECT generation_id FROM generation_images WHERE path = ?', (synced,)).fetchall()],
          [(made_first,)])

    job = as_call(10)
    name_generation(job, made_first, 3)
    generate(Processing(n_iter=2, batch_size=2), PROMPTS, [[], []], extra_saves=False)
    g = db.get_generation(made_first)
    check("168. a later call of two batches (the rest of a run in one call): positions 6 to 9, iterations 3 and 4, "
          'Batch count 5', ([(i['position'], i['iteration']) for i in g['images']][-4:], g['n_iter']),
          ([(6, 3), (7, 3), (8, 4), (9, 4)], 5))

    job = as_call(11)
    name_generation(job, made_first, 5)
    count_before = db.get_generation(made_first)['image_count']
    generations._owners[job] = 0     # another run owns the call's id: this one is a pass inside it
    not_owner = ran(job, PROMPTS[:2])
    check("168. a run under the call's id that is not its owner, its images saved: it adds nothing to the run's "
          'generation and notes nothing', (not_owner != made_first, db.get_generation(made_first)['image_count'],
                                           take_made(job)), (True, count_before, None))
    generations._owners.pop(job, None)

    job = as_call(9)
    name_generation(job, made_first, 3)
    before = generation_count()
    added_ad = adetailer_generate(Processing(n_iter=1, batch_size=2), PROMPTS[:2])
    check("168. ADetailer's pass under the call's id, not the owner: the hand-over left to the run's own - its batch "
          'added, nothing else made', (added_ad, generation_count() - before, generation_for(job)),
          (made_first, 0, (made_first, 3)))
    take_made(job)

    generations.current_job = forge_host.current_job = lambda: 'task(person-1)'
    before = generation_count()
    own = ran('task(person-1)', PROMPTS[:2])
    check('168. a press of your own: a generation of its own, as before (guard)',
          (isinstance(own, int), generation_count() - before), (True, 1))
finally:
    generations.current_job, forge_host.current_job = held_job

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
