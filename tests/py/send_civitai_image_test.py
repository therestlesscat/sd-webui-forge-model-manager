"""
A Civitai Browser image's record, fetched for a Send (#458): the Browser's
images are never stored, so a Send of one (`live`) asks Civitai for it by id
- the images route with its public meta, then its resources' details - once
for the request, with one try, a short time limit and no wait on a 429, and
keeps nothing. With or without an API key, and never Civitai's website route
(#459). What it answers is the record a stored copy would be; where Civitai
cannot give one, why: gone, no data, or failed.

Civitai is stood in (civitai_image_stub): the client's own get_image,
resource_details and once() run over its answers. Each check fails on code
without the fetch.
"""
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

import civitai_image_stub                                # noqa: E402
from model_manager import comfy_graph, send              # noqa: E402
from model_manager.civitai.client import (CivitaiAPIError, CivitaiAuthError,  # noqa: E402
                                          CivitaiNotFoundError, CivitaiRateLimitError)

fails = []


def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


def attempt(fn):
    """What fn gives, or the error it raised - so a check fails, not the suite."""
    try:
        return fn()
    except Exception as e:                               # noqa: BLE001
        return 'raised %s: %s' % (type(e).__name__, e)


fetch = getattr(send, 'fetch_civitai_image', None)
record_of = getattr(send, 'image_record', None)
stand = civitai_image_stub.install()

# The images route's item, as Civitai answers one (the stored records'
# fields), and its generation data, which the stand-in gives in the item's
# public meta (civitai_image_stub.public_meta); what Civitai says of each
# version its resources name, as /models gives it.
IMAGE = {'id': 7101, 'url': 'https://image.civitai.com/x/7101.jpeg', 'hash': 'U00', 'width': 832, 'height': 1216,
         'nsfwLevel': 'None', 'browsingLevel': 1, 'nsfw': False, 'type': 'image', 'baseModel': 'SDXL 1.0',
         'createdAt': '2026-11-30T10:00:00.000Z', 'postId': 55, 'username': 'someone', 'modelVersionIds': [4001],
         'stats': {}, 'thumbnail': None, 'meta': None}
DATA = {'type': 'image', 'onSite': False, 'meta': {'prompt': 'a lighthouse at dusk', 'negativePrompt': 'blurry',
                                                     'steps': 24, 'sampler': 'Euler a', 'cfgScale': 6, 'seed': 42},
        'resources': [{'modelId': 300, 'modelName': 'Base XL', 'modelType': 'Checkpoint', 'versionId': 4001,
                       'versionName': 'v1'},
                      {'modelId': 301, 'modelName': 'Sea Spray', 'modelType': 'LORA', 'versionId': 4002,
                       'versionName': 'v2', 'strength': 0.8}]}


VERSIONS = {4001: {'type': 'Checkpoint', 'name': 'Base XL', 'modelId': 300, 'modelVersionName': 'v1'},
            4002: {'type': 'LORA', 'name': 'Sea Spray', 'modelId': 301, 'modelVersionName': 'v2'}}


def serve(image=IMAGE, data=DATA):
    stand.clear()
    if image is not None:
        stand.images[image['id']] = dict(image)
    if data is not None:
        stand.data[(image or IMAGE)['id']] = data
    stand.versions.update(VERSIONS)


# --------------------------------------------- 1. the record, one fetch
serve()
got = attempt(lambda: fetch(7101))
record, problem = got if isinstance(got, tuple) else (got, 'not fetched')
want_meta = {**DATA['meta'], 'civitaiResources': [
    {'modelVersionId': 4001, 'type': 'Checkpoint', 'name': 'Base XL', 'modelId': 300, 'modelVersionName': 'v1'},
    {'modelVersionId': 4002, 'weight': 0.8, 'type': 'LORA', 'name': 'Sea Spray', 'modelId': 301,
     'modelVersionName': 'v2'}]}
bare = lambda r: {k: v for k, v in (r or {}).items() if k not in ('metaAt', 'metaPublicAt')}
check('1. one image fetched: the images route\'s item, its public meta read as a page\'s is, its resources filled',
      (problem, bare(record)), (None, {**IMAGE, 'meta': want_meta}))
check('   sent as a reader takes it: no half\'s time stamp in it', 'metaPublicAt' in (record or {}), False)
check('   two requests: the image by id, with every level asked and its meta, then its resources\' versions',
      [(route, asked) for route, asked, _ in stand.calls],
      [('image', {'imageId': 7101, 'nsfw': 'X', 'withMeta': 'true'}), ('models', [4001, 4002])])
check('   each tried once, 7 s at most, a 429 not waited out',
      [{k: v for k, v in settings.items() if k != 'turn_timeout'} for _, _, settings in stand.calls],
      [{'tries': 1, 'timeout': 7.0, 'wait_on_rate_limit': False}] * 2)
check('   the whole fetch within 18 s: each waits for its turn what is left, less 7 s for itself and each after it',
      [round(settings.get('turn_timeout', 0), 1) for _, _, settings in stand.calls], [4.0, 11.0])
serve()
stand.delay['image'] = 0.5
attempt(lambda: fetch(7101))
check('   a slow first answer leaves the second request\'s turn less',
      [round(settings.get('turn_timeout', 0), 1) for _, _, settings in stand.calls], [4.0, 10.5])
check('   its client closed after', [c.closed for c in stand.clients], [True])
check('   the stood-in data not changed by the fetch', stand.images[7101]['meta'], None)

# An image the images route answers with its prompt (withMeta=true) is sent
# as Civitai gave it: the website's route, which Civitai refuses (403, then a
# 429 asking an hour), is not asked, and its failure cannot stop the Send.
with_prompt = {**IMAGE, 'meta': {'prompt': 'a harbour at dawn', 'civitaiResources': [
    {'type': 'checkpoint', 'modelVersionId': 4001}]}}
serve(image=with_prompt, data=None)
got = attempt(lambda: fetch(7101))
public = with_prompt['meta']
check('   an image that came with its prompt is sent as it came: its public meta, resolved',
      (bare(got[0]) if isinstance(got, tuple) else got, got[1] if isinstance(got, tuple) else None),
      ({**with_prompt, 'meta': public}, None))
check('   the website\'s route is not asked: the image, then its resources\' batch (0.92.9), nothing else',
      [route for route, _, _ in stand.calls], ['image', 'models'])
# One whose public half holds no prompt: sent with what it holds, the
# website's route not asked (#459).
serve(image={**IMAGE, 'meta': {'clipSkip': 2}})
got = attempt(lambda: fetch(7101))
check('   an image whose public half has no prompt: sent with its public half alone, the website not asked',
      ((got[0] or {}).get('meta') if isinstance(got, tuple) else got, [c[0] for c in stand.calls]),
      ({'clipSkip': 2}, ['image']))

# ------------------------------------------------ 2. what Civitai cannot give
def problem_of():
    """The fetch's problem, or what it gave instead - a check fails on it, the suite goes on."""
    out = attempt(lambda: fetch(7101))
    return out[1] if isinstance(out, tuple) else out


def reason_of(problem):
    return problem.get('reason') if isinstance(problem, dict) else problem


serve(image=None)
check('2. an id Civitai does not know (an empty page): gone, and its data not asked',
      (problem_of(), [c[0] for c in stand.calls]),
      ({'reason': 'gone', 'message': 'Civitai no longer has this image, so it cannot be sent.'}, ['image']))
serve()
stand.fail['image'] = CivitaiNotFoundError('Not found: /images')
check('   a 404 from the images route: gone too', reason_of(problem_of()), 'gone')
serve()
stand.key = None
out = attempt(lambda: fetch(7101))
check('   no API key: fetched and sent all the same, Civitai asked as with one (#459)',
      ((out[1], (out[0] or {}).get('meta', {}).get('prompt')) if isinstance(out, tuple) else out,
       [c[0] for c in stand.calls]),
      ((None, DATA['meta']['prompt']), ['image', 'models']))
serve(data=None)
check('   an image Civitai gives no meta for: no_data',
      problem_of(), {'reason': 'no_data',
                     'message': 'Civitai gave no generation data for this image, so there is nothing to send.'})
serve(image={**IMAGE, 'meta': {'id': IMAGE['id'], 'meta': None}}, data=None)
check('488. one Civitai answers by its id as `{id, meta: null}`: no_data too',
      (problem_of() or {}).get('reason'), 'no_data')
serve(data={'meta': {}, 'resources': DATA['resources'][:1]})
out = attempt(lambda: fetch(7101))
check('   an image whose public meta lists only its resources: a record of them, as a stored one is sent (#459)',
      (out[1], [r.get('name') for r in ((out[0] or {}).get('meta') or {}).get('civitaiResources') or []])
      if isinstance(out, tuple) else out, (None, ['Base XL']))
serve(data={'meta': {'steps': 30, 'seed': 9}})
out = attempt(lambda: fetch(7101))
check('   data with no prompt but other fields: a record, sent as its card allows',
      (out[1], (out[0] or {}).get('meta')) if isinstance(out, tuple) else out, (None, {'steps': 30, 'seed': 9}))
for label, where, error, words in (
        ('limited (a 429 raised, not waited out)', 'image',
         CivitaiRateLimitError('Civitai is limiting requests. Civitai gave no wait time; tried 1 time.'),
         'Could not fetch this image from Civitai (Civitai is limiting requests. Civitai gave no wait time; '
         'tried 1 time). Press Send again to try once more.'),
        ('the key refused', 'image', CivitaiAuthError(401), None),
        ('timing out', 'image', CivitaiAPIError('Request timed out'),
         'Could not fetch this image from Civitai (Request timed out). Press Send again to try once more.'),
        ('any other failure of the images route', 'image', RuntimeError('boom'),
         'Could not fetch this image from Civitai (boom). Press Send again to try once more.')):
    serve()
    stand.fail[where] = error
    got = problem_of()
    said = got.get('message') if isinstance(got, dict) else None
    check('   a request %s: failed, with its error' % label,
          (reason_of(got), said if words else bool(said)), ('failed', words or True))
    check('     and its client closed', all(c.closed for c in stand.clients), True)

# -------------------------------------- 9. filled from its graph, as stored ones
comfy_graph.set_switch_reader(None)
node = lambda kind, **inputs: {'class_type': kind, 'inputs': inputs}  # noqa: E731
GRAPH = {'5': node('EmptyLatentImage', width=512, height=768, batch_size=1),
         '4': node('CheckpointLoaderSimple', ckpt_name='SD\\graph_ck.safetensors'),
         '6': node('CLIPTextEncode', text='a fox at dusk', clip=['4', 1]),
         '7': node('CLIPTextEncode', text='blurry', clip=['4', 1]),
         '3': node('KSampler', seed=7, steps=25, cfg=6.5, sampler_name='euler', scheduler='karras', denoise=1.0,
                   model=['4', 0], positive=['6', 0], negative=['7', 0], latent_image=['5', 0]),
         '8': node('VAEDecode', samples=['3', 0], vae=['4', 2]),
         '9': node('SaveImage', images=['8', 0])}
serve(data={'meta': {'comfy': {'prompt': GRAPH}, 'steps': 20}})
got = attempt(lambda: record_of(None, {'kind': 'civitai', 'image': 7101, 'live': True}))
filled = got[0] if isinstance(got, tuple) and isinstance(got[0], dict) else {'meta': {'prompt': got}}
check('9. a fetched image whose prompt is only in its ComfyUI graph: filled as a stored one is, Civitai\'s steps kept',
      {k: ((filled or {}).get('meta') or {}).get(k) for k in ('prompt', 'steps', 'sampler')},
      {'prompt': 'a fox at dusk', 'steps': 20, 'sampler': 'euler'})
check('   the same as filled_records fills the record',
      (filled or {}).get('meta'), comfy_graph.fill({'comfy': {'prompt': GRAPH}, 'steps': 20}))

# ------------------------------------------- the reader's other branches
stored_db = type('Db', (), {'filled_records': lambda self, ids: [{'id': i, 'meta': {'prompt': 'stored'}} for i in ids]})()
serve()
check('a stored image (no live): the database\'s record, Civitai asked nothing',
      (attempt(lambda: record_of(stored_db, {'kind': 'civitai', 'image': 7101})), stand.calls),
      (({'id': 7101, 'meta': {'prompt': 'stored'}}, None), []))
handed = {'id': 7101, 'meta': {'prompt': 'handed'}}
check('a record handed in - read earlier in the same request - taken as it is, Civitai asked nothing',
      (attempt(lambda: record_of(stored_db, {'kind': 'civitai', 'image': 7101, 'live': True}, handed)), stand.calls),
      ((handed, None), []))
check('a `record` inside the source is never read: the source is what the page sent',
      (attempt(lambda: record_of(None, {'kind': 'civitai', 'image': 7101, 'live': True,
                                        'record': {'meta': {'prompt': 'from the page'}}})[0]['meta']['prompt']),
       len(stand.asked('image'))), ('a lighthouse at dusk', 1))
for flag, live in ((True, True), ('true', True), ('1', True), (1, True), (False, False), ('', False), (None, False)):
    check('live read as %r: %s' % (flag, live), attempt(lambda: send.is_live({'live': flag})), live)

# The 0.92.9 fix: an image made on Civitai's generator lists its resources by
# version alone, `{modelVersionId, weight}`; its live record takes each one's
# fields from what Civitai says of the version - one /models request - so Send
# finds its checkpoint. Send asks the batch alone, never a version alone: the
# page waits on the whole fetch. What it leaves out stays as given, as does a
# field given.
generator = {**IMAGE, 'meta': {'prompt': 'a lily field', 'civitaiResources': [
    {'modelVersionId': 4001, 'weight': 1}, {'modelVersionId': 4002, 'weight': 0.6},
    {'type': 'upscaler', 'modelVersionId': 4003}, {'modelVersionId': 4004, 'weight': 1}]}}
serve(image=generator, data=None)
stand.versions.update({4001: {'type': 'Checkpoint', 'name': 'Red Lily', 'modelId': 41, 'modelVersionName': 'v1.0'},
                       4002: {'type': 'LORA', 'name': 'Fairy', 'modelId': 42, 'modelVersionName': 'V1'},
                       4003: {'type': 'Upscaler', 'name': 'Remacri', 'modelId': 43, 'modelVersionName': 'Original'}})
stand.hidden.add(4002)
got = attempt(lambda: fetch(7101))
listed = ((got[0] or {}).get('meta') or {}).get('civitaiResources') if isinstance(got, tuple) else got
check('a live record\'s resources listed by version alone take the website route\'s fields from Civitai',
      listed, [{'modelVersionId': 4001, 'weight': 1, 'type': 'Checkpoint', 'name': 'Red Lily', 'modelId': 41, 'modelVersionName': 'v1.0'},
               {'modelVersionId': 4002, 'weight': 0.6},
               {'type': 'upscaler', 'modelVersionId': 4003, 'name': 'Remacri', 'modelId': 43, 'modelVersionName': 'Original'},
               {'modelVersionId': 4004, 'weight': 1}])
check('   in one /models request, nothing asked alone',
      [(route, asked) for route, asked, _ in stand.calls if route in ('models', 'version')],
      [('models', [4001, 4002, 4003, 4004])])

# ----------------------------------- 10. the plan of a drawn image (#481's follow-up)
# The draw no longer fills a drawn image's resources: the page's copy lists
# its checkpoint by version alone, and sends no id for it. The plan takes the
# checkpoint from the record it fetched and filled, and answers that list,
# for the page to complete its copy. The plan's own lookups are stood in:
# what it is asked with is what is checked.
from model_manager.civitai.prompt_filter import fill_public_resources  # noqa: E402
import copy                                              # noqa: E402
# A fresh copy each time: a fetch fills the record's list in place, and the
# stand-in hands out the image's own meta.
drawn = lambda **extra: copy.deepcopy({**IMAGE, 'meta': {'prompt': 'a lily field', **extra, 'civitaiResources': [  # noqa: E731
    {'modelVersionId': 4001, 'weight': 1}, {'modelVersionId': 4002, 'weight': 0.6},
    {'type': 'upscaler', 'modelVersionId': 4003}, {'modelVersionId': 4004, 'weight': 1}]}})
asked_plans = []
real = send.civitai_plan, send.civitai_settings, send.prompt_problem
send.civitai_plan = lambda db, file_path, base_model, version_ids, *rest, **kw: asked_plans.append(version_ids) or {}
send.civitai_settings = lambda *a, **kw: {}
send.prompt_problem = lambda settings: None
try:
    serve(image=drawn(), data=None)
    stand.versions.update({4001: {'type': 'Checkpoint', 'name': 'Red Lily', 'modelId': 41, 'modelVersionName': 'v1.0'}})
    answer = attempt(lambda: send.plan(None, {'kind': 'civitai', 'image': 7101, 'live': True}))
    check('10. a drawn image\'s plan, the page naming no checkpoint: looked up by the one its filled record types',
          asked_plans[-1:], ['4001'])
    check('    its answer lists the resources as filled, for the page to complete its copy',
          [(r.get('modelVersionId'), r.get('type')) for r in (answer or {}).get('resources') or []]
          if isinstance(answer, dict) else answer, [(4001, 'Checkpoint'), (4002, 'LORA'), (4003, 'upscaler'), (4004, None)])
    serve(image=drawn(), data=None)
    attempt(lambda: send.plan(None, {'kind': 'civitai', 'image': 7101, 'live': True, 'version_ids': '4001,9'}))
    check('    the page\'s ids kept, each once, the record\'s added', asked_plans[-1:], ['4001,9'])
    stored = attempt(lambda: send.plan(stored_db, {'kind': 'civitai', 'image': 7101, 'version_ids': '77'}))
    check('    a stored image\'s plan: the page\'s ids alone, and no list',
          (asked_plans[-1:], 'resources' in (stored or {}) if isinstance(stored, dict) else stored), (['77'], False))
finally:
    send.civitai_plan, send.civitai_settings, send.prompt_problem = real

# A fill Civitai refuses at Send: where nothing else names the checkpoint,
# said - not "names no checkpoint"; where a hash names it, Send goes on.
serve(image=drawn(), data=None)
stand.fail['models'] = CivitaiRateLimitError('Civitai is limiting requests. It asked to wait 20 s; tried 1 time.')
got = attempt(lambda: fetch(7101))
check('    the fill refused, the checkpoint listed by version alone: a problem, said as Civitai not saying',
      (reason_of(got[1]) if isinstance(got, tuple) else got,
       'did not say what this image\'s resources are' in str((got[1] or {}).get('message')) if isinstance(got, tuple) else got),
      ('resources', True))
serve(image=drawn(**{'Model hash': 'abcd1234'}), data=None)
stand.fail['models'] = CivitaiRateLimitError('Civitai is limiting requests. It asked to wait 20 s; tried 1 time.')
got = attempt(lambda: fetch(7101))
check('    refused where a hash names the checkpoint: the record, sent on',
      (got[1], ((got[0] or {}).get('meta') or {}).get('Model hash')) if isinstance(got, tuple) else got, (None, 'abcd1234'))


# Its ComfyUI graph naming the checkpoint: judged as the page judges it, the
# graph filled in first - sent on, looked up by that name.
serve(image=drawn(comfy={'prompt': GRAPH}), data=None)
stand.fail['models'] = CivitaiRateLimitError('Civitai is limiting requests. It asked to wait 20 s; tried 1 time.')
got = attempt(lambda: fetch(7101))
check('    refused where its ComfyUI graph names the checkpoint: the record, sent on',
      got[1] if isinstance(got, tuple) else got, None)


class Refusing:
    def resource_details(self, version_ids, alone=True, strict=False):
        raise RuntimeError('refused')


bare_images = [{'metaPublic': {'civitaiResources': [{'modelVersionId': 4001}]}}]
check('    a sync\'s fill refused: said and passed, as before', attempt(lambda: fill_public_resources(Refusing(), bare_images)), 0)

# A checkpoint Civitai's own generator types "diffusionmodel" (#480): the
# server's readers of a record take it as the page's isCheckpoint does - the
# version a live image's Send adds to the page's, and the name a stop gives it.
generated = {'civitaiResources': [
    {'type': 'diffusionmodel', 'modelVersionId': 3301, 'name': 'Night Bloom', 'modelVersionName': 'v2'},
    {'type': 'LORA', 'modelVersionId': 3302, 'name': 'Sea Spray', 'modelVersionName': 'v1'}]}
check('480. a checkpoint typed "diffusionmodel": its version read, and its name for a stop',
      [attempt(lambda: send.record_checkpoint_ids(generated)), attempt(lambda: send.checkpoint_names(generated))],
      [[3301], {3301: 'Night Bloom - v2'}])

stand.restore()
print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
