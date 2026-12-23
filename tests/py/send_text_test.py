"""
What a Civitai image's Send pastes, built on the server (#302): the VAEs an
image names, the infotext, its size, and what the loader sets in the paste's
own event.

All of it was the page's until #302 (vaeFromMeta, modulesFromMeta,
buildInfotext, unquotePrompt, the Size filled in sendGalleryImageTo,
withVideoParams), and these checks were the page's suites' - vae_meta_test.js
and forge_preset_test.mjs's reading of the pasted text. Every stored image's
text is compared with the page's old code by hand (tests/work/r302/, check 1).
"""
import json
import os
import re
import sys
import time
import types

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402

webui_stub.install()

from model_manager import send                           # noqa: E402
from model_manager.scheduler import load                 # noqa: E402

real_lists = send.forge_lists                            # before the checks below stand in for it
fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


# ------------------------------------------------------- the VAE an image names
# Every spelling Civitai uses for a VAE, and every placeholder that only looks
# like one. Counts from 67,458 stored images.
v = send.named_vae
check('VAE, the usual field (11,304 images)', v({'VAE': 'blessed2.vae'}), 'blessed2.vae')
check('vaes, a ComfyUI list (2,392 images, none of which have VAE)',
      v({'vaes': ['qwen_image_vae.safetensors']}), 'qwen_image_vae.safetensors')
check('vae, lowercase', v({'vae': 'aaaAnimeSDXLVAE_v15'}), 'aaaAnimeSDXLVAE_v15')
check('vae_name, a real one', v({'vae_name': 'sdxl_vae.safetensors'}), 'sdxl_vae.safetensors')
check('resources, a VAE among them', v({'resources': [{'type': 'vae', 'name': 'x.safetensors'}]}), 'x.safetensors')
for label, meta in (('Default (model), 131 images', {'VAE': 'Default (model)'}), ('Default, 14 images', {'VAE': 'Default'}),
                    ('Baked VAE, 5 images', {'VAE': 'Baked VAE'}), ('Baked VAE under Vae', {'Vae': 'Baked VAE'}),
                    ('automatic, 30 images', {'vae_name': 'automatic'}), ('None', {'VAE': 'None'}),
                    ('a placeholder inside the list', {'vaes': ['automatic']}),
                    ('VAE hash alone is not a name', {'VAE hash': '235745af8d'}), ('empty data', {}),
                    ('no data at all', None), ('an empty list', {'vaes': []}), ('a blank string', {'VAE': '   '}),
                    ('ADetailer fields are not the main VAE', {'ADetailer VAE': 'vae-ft-mse-840000-ema-pruned.ckpt'})):
    check(f'no VAE: {label}', v(meta), None)
check('VAE outranks the list', v({'VAE': 'a.safetensors', 'vaes': ['b.safetensors']}), 'a.safetensors')
check('a placeholder in VAE falls through to the list', v({'VAE': 'Default', 'vaes': ['b.safetensors']}), 'b.safetensors')
check('surrounding whitespace is trimmed', v({'VAE': '  c.safetensors  '}), 'c.safetensors')

# Forge writes its VAE / Text Encoder selection as Module 1, Module 2, ...:
# 4,277 stored images name their modules only so (#204).
m = send.named_modules
check('an image naming its VAE only as Module 1 gives it', m({'Module 1': 'sdxl_vae'}), ['sdxl_vae'])
check('every Module N, in order of its number, after the VAE key',
      m({'VAE': 'ae', 'Module 2': 'qwen_3_06b_base', 'Module 10': 'x', 'Module 1': 'qwen_image_vae'}),
      ['ae', 'qwen_image_vae', 'qwen_3_06b_base', 'x'])
check('each once, whatever its case', m({'VAE': 'sdxl_vae', 'Module 1': 'SDXL_VAE'}), ['sdxl_vae'])
check('a placeholder is no module', m({'Module 1': 'Automatic'}), [])
check('an image naming none gives none', m({'prompt': 'x'}), [])

# ------------------------------------------------------------- the infotext
SAMPLERS = ['Euler a', 'Euler', 'DPM++ 2M']
SCHEDULERS = ['Karras', 'Simple', 'SGM Uniform']


def text(meta, width=832, height=1216, **kw):
    return send.civitai_infotext({'meta': meta, 'width': width, 'height': height}, SAMPLERS, SCHEDULERS, **kw)


def settings(t):
    return t.split('\n')[-1]


IMAGE = {'prompt': 'a lighthouse at dusk', 'negativePrompt': 'blurry', 'steps': 20, 'sampler': 'Euler a',
         'cfgScale': 7, 'seed': 1, 'Size': '832x1216'}
check('the prompt, the negative prompt, then the settings line',
      text(IMAGE), 'a lighthouse at dusk\nNegative prompt: blurry\n'
      'Steps: 20, Sampler: Euler a, CFG scale: 7, Seed: 1, Size: 832x1216, ADetailer enable: False')
# Some tools give Civitai the prompt as a quoted string. Pasted as it is, a
# model reading prompts as instructions took the whole as one quotation and
# drew noise; the quotes around the whole go, and only those.
check('a prompt and a negative prompt quoted whole go in without the quotes',
      text({**IMAGE, 'prompt': ' "a lighthouse at dusk, (fog:1.2)" ', 'negativePrompt': '"blurry"'}).split('\n')[:2],
      ['a lighthouse at dusk, (fog:1.2)', 'Negative prompt: blurry'])
check('a prompt with quotes of its own inside keeps every one',
      text({**IMAGE, 'prompt': '"a sign" reading "open"'}).split('\n')[0], '"a sign" reading "open"')
check('as does one quoted only in part', text({**IMAGE, 'prompt': 'a sign reading "open"'}).split('\n')[0],
      'a sign reading "open"')
check('seed 0 is a seed (#310)', 'Seed: 0,' in settings(text({**IMAGE, 'seed': 0})), True)
check('the sampler\'s name read for its schedule type, as Forge names both',
      'Sampler: Euler a, Schedule type: Karras' in settings(text({**IMAGE, 'sampler': 'euler_a_karras'})), True)
# ComfyUI and Civitai's own generator name the schedule type under a
# lowercase `scheduler` (#308): 5,226 of 107,469 stored images, with no
# `Schedule type`. Read, it is Forge's by case and `_ - +` as spaces.
check('a schedule type under `scheduler`, as Forge lists it',
      'Sampler: Euler a, Schedule type: Karras' in settings(text({**IMAGE, 'scheduler': 'karras'})), True)
check('`scheduler` matched with `_` as a space', 'Schedule type: SGM Uniform' in settings(text({**IMAGE, 'scheduler': 'sgm_uniform'})), True)
check('`scheduler` wins over the one the sampler\'s name ends in; the sampler is still split from it',
      'Sampler: DPM++ 2M, Schedule type: Simple' in settings(text({**IMAGE, 'sampler': 'DPM++ 2M Karras', 'scheduler': 'simple'})), True)
check('`Schedule type` wins over `scheduler`',
      'Schedule type: Simple' in settings(text({**IMAGE, 'Schedule type': 'Simple', 'scheduler': 'karras'})), True)
check('one Forge does not list: the sampler\'s name read, as before',
      'Schedule type: Karras' in settings(text({**IMAGE, 'sampler': 'euler_a_karras', 'scheduler': 'beta57'})), True)
check('one Forge does not list, and none in the sampler\'s name: no schedule type',
      'Schedule type' in settings(text({**IMAGE, 'scheduler': 'beta57'})), False)
check('the raw field stays in the settings line, as it was', 'scheduler: karras' in settings(text({**IMAGE, 'scheduler': 'karras'})), True)
# Forge's paste reads the last line as settings only with three fields or
# more (`re_param`, the same rule in both WebUIs); else it is prompt text
# (#313): 2,846 of 107,469 stored images give a prompt and nothing else.
check('a line of two fields: the size as Size-1 and Size-2, three fields Forge reads as settings',
      text({'prompt': 'a lighthouse', 'civitaiResources': [{'type': 'checkpoint'}]}, 1152, 2016),
      'a lighthouse\nSize-1: 1152, Size-2: 2016, ADetailer enable: False')
check('into the negative prompt the same', settings(text({'prompt': 'a', 'negativePrompt': 'blurry'}, 1152, 2016)),
      'Size-1: 1152, Size-2: 2016, ADetailer enable: False')
check('three fields or more: Size as it was', 'Size: 832x1216' in settings(text({'prompt': 'a', 'steps': 20})), True)
# A value with a line break split the line, and what came before it was
# prompt text (#313: 88 images; Template, Hires prompt, ADetailer prompt).
check('a value with a line break is quoted as Forge writes it, the line kept whole',
      settings(text({**IMAGE, 'Template': 'a red\nlighthouse'})).endswith(', Template: "a red\\nlighthouse"'), True)
check('one without is written as it is', settings(text({**IMAGE, 'Template': 'a red lighthouse'})).endswith(', Template: a red lighthouse'), True)
# A value with a comma was cut at it: Forge splits the line at every comma
# outside quotes (#316: 1,611 images; ADetailer prompt 268, Hires prompt 185).
# It is quoted as Forge quotes one - a comma, a colon or a line break - and
# read back here as Forge's paste reads the line: its pattern, then unquote.
RE_PARAM = re.compile(r'\s*([\w\s\-\/]+):\s*("(?:\\.|[^\\"])+"|[^,]*)(?:,|$)')


def pasted(t):
    unquote = lambda v: json.loads(v) if len(v) > 1 and v[0] == v[-1] == '"' else v  # noqa: E731
    return {k.strip(): unquote(v) for k, v in RE_PARAM.findall(settings(t))}


COMMAS = {**IMAGE, 'Hires prompt': 'a red lighthouse, fog', 'ADetailer prompt': 'a face, smiling', 'ADetailer model': 'face_yolov8n.pt'}
check('a Hires prompt with a comma reaches Forge whole', pasted(text(COMMAS)).get('Hires prompt'), 'a red lighthouse, fog')
check('an ADetailer prompt with a comma reaches ADetailer whole', pasted(text(COMMAS)).get('ADetailer prompt'), 'a face, smiling')
check('the field after it is still its own', pasted(text(COMMAS)).get('ADetailer model'), 'face_yolov8n.pt')
check('a value with a colon is quoted, as Forge writes it',
      settings(text({**IMAGE, 'Template': 'style: red'})).endswith(', Template: "style: red"'), True)
check('a value the data holds quoted already goes as it is, and Forge unquotes it',
      [settings(text({**IMAGE, 'Template': '"a red, lighthouse"'})).endswith(', Template: "a red, lighthouse"'),
       pasted(text({**IMAGE, 'Template': '"a red, lighthouse"'})).get('Template')], [True, 'a red, lighthouse'])
check('one that only starts with a quote is quoted whole',
      pasted(text({**IMAGE, 'Template': '"a red", lighthouse'})).get('Template'), '"a red", lighthouse')
# Some tools store the image's whole settings line inside its negative prompt
# (#313: 138 images), with no settings of the data's own: it is read as the
# image's data, where the data gives none, and the negative prompt is without it.
INNER = {'prompt': 'a lighthouse', 'negativePrompt': 'blurry, lowres\nSteps: 30, Sampler: DPM++ 2M Karras, CFG scale: 6, '
         'Seed: 42, Size: 832x1216, Denoising strength: 0.4, Hires upscale: 2, Lora hashes: "a: 1, b: 2", Hires CFG Scale: 5'}
check('a settings line inside the negative prompt is the image\'s settings, read as its data',
      text(INNER), 'a lighthouse\nNegative prompt: blurry, lowres\nSteps: 30, Sampler: DPM++ 2M, Schedule type: Karras, '
      'CFG scale: 6, Seed: 42, Size: 832x1216, Denoising strength: 0.4, Hires upscale: 2, ADetailer enable: False, Hires CFG Scale: 5')
check('the data\'s own field wins over the line\'s', 'Steps: 20,' in settings(text({**INNER, 'steps': 20})), True)
check('text after the line stays in the negative prompt',
      text({**INNER, 'negativePrompt': INNER['negativePrompt'] + '\nworst quality'}).split('\n')[1:3],
      ['Negative prompt: blurry, lowres', 'worst quality'])
check('a line that only holds Steps further on is negative prompt text',
      text({'prompt': 'a', 'negativePrompt': 'hairy, Steps: 40, Sampler: Euler, Seed: 1'}).split('\n')[1],
      'Negative prompt: hairy, Steps: 40, Sampler: Euler, Seed: 1')
check('the page\'s renamed negative prompt holds the line too: it is read out of that as well',
      text(INNER, negative_prompt=INNER['negativePrompt'].replace('blurry', '<lora:file:1> blurry')).split('\n')[1:],
      settings(text(INNER)) and ['Negative prompt: <lora:file:1> blurry, lowres', settings(text(INNER))])
send.forge_lists = lambda: (SAMPLERS, SCHEDULERS)
plan =send.civitai_settings(type('Db', (), {'filled_records': lambda self, ids: [{'meta': INNER, 'width': 832, 'height': 1216}]})(),
                             {'image': 1})
check('the loader sets the line\'s schedule type and leaves its Hires fix on', [plan['scheduler'], plan['hires']], ['Karras', True])
# Names Forge has under another spelling (#309): ComfyUI's, by the sampler's
# k-diffusion function and Forge's aliases, case and separators aside.
NAMED = [('DPM++ 2M', ['k_dpmpp_2m', 'dpmpp_2m']), ('Euler a', ['k_euler_a', 'euler_ancestral']), ('Euler', ['k_euler', 'euler']),
         ('DPM++ 2M SDE', ['k_dpmpp_2m_sde', 'dpmpp_2m_sde']), ('DPM2', ['k_dpm_2', 'dpm_2'])]
NAMED_SCHEDULERS = [('Karras', ['karras']), ('Uniform', ['uniform']), ('SGM Uniform', ['sgm_uniform', 'SGMUniform']), ('Simple', ['simple']),
                    ('FlowMatchEulerDiscrete', ['flow_match'])]
UPSCALERS = ['Latent', 'None', '4x-UltraSharp', 'RealESRGAN_x4plus', 'R-ESRGAN 4x+ Anime6B']


def named(meta, **kw):
    return settings(send.civitai_infotext({'meta': {**IMAGE, **meta}, 'width': 832, 'height': 1216},
                                          NAMED, NAMED_SCHEDULERS, upscalers=UPSCALERS, **kw))


check('ComfyUI\'s name: the sampler Forge runs', 'Sampler: Euler a, CFG' in named({'sampler': 'euler_ancestral'}), True)
check('with a schedule type after it', 'Sampler: Euler a, Schedule type: Karras,' in named({'sampler': 'euler_ancestral_karras'}), True)
check('ComfyUI\'s _gpu: the same sampler', 'Sampler: DPM++ 2M SDE, CFG' in named({'sampler': 'dpmpp_2m_sde_gpu'}), True)
check('the longest schedule type first: SGM Uniform, not Uniform with sgm left',
      'Sampler: DPM++ 2M, Schedule type: SGM Uniform,' in named({'sampler': 'DPM++ 2M_sgm_uniform'}), True)
check('a schedule type by its alias, no space', 'Sampler: DPM++ 2M, Schedule type: SGM Uniform,' in named({'sampler': 'DPM++ 2M SGMUniform'}), True)
check('a sampler matched where the image gives Schedule type too',
      'Sampler: Euler a, Schedule type: Karras,' in named({'sampler': 'Euler A', 'Schedule type': 'Karras'}), True)
check('one not found, with a Schedule type: as written', 'Sampler: euler_max, Schedule type: Karras,' in named({'sampler': 'euler_max', 'Schedule type': 'Karras'}), True)
check('`scheduler` by Forge\'s alias (#308)', 'Schedule type: SGM Uniform,' in named({'scheduler': 'SGMUniform'}), True)
check('`scheduler` by Forge\'s name for it, not its label', 'Schedule type: FlowMatchEulerDiscrete,' in named({'scheduler': 'flow_match'}), True)
check('a sampler Forge does not have: the longest schedule type\'s label first, as written otherwise',
      'Sampler: heunpp2, Schedule type: SGM Uniform,' in named({'sampler': 'heunpp2_sgm_uniform'}), True)
check('a matched sampler is never split: KDPM2 is DPM2', 'Sampler: DPM2, CFG' in named({'sampler': 'KDPM2'}), True)
UP = {'Denoising strength': 0.4, 'Hires upscale': 2}
check('a Hires upscaler by case and separators, its extension aside',
      ['Hires upscaler: 4x-UltraSharp,' in named({**UP, 'Hires upscaler': u}) for u in ('4xUltrasharp', '4x-UltraSharp.pth', '4x_ultrasharp')],
      [True] * 3)
check('A1111\'s Real-ESRGAN name for the file this WebUI lists', 'Hires upscaler: RealESRGAN_x4plus,' in named({**UP, 'Hires upscaler': 'R-ESRGAN 4x+'}), True)
check('and the file\'s name for A1111\'s', 'Hires upscaler: R-ESRGAN 4x+ Anime6B,' in named({**UP, 'Hires upscaler': 'RealESRGAN_x4plus_anime_6B.pth'}), True)
check('one this WebUI does not have: as written', 'Hires upscaler: 4x-UltraSharpV2,' in named({**UP, 'Hires upscaler': '4x-UltraSharpV2'}), True)
check('an upscaler\'s gallery\'s own over the image\'s, as it was (#134)',
      'Hires upscaler: mine' in named({**UP, 'Hires upscaler': '4xUltrasharp'}, hires_upscaler='mine'), True)
check('the card shows the matched name', send.card_reading({'sampler': 'euler_ancestral_karras'}, NAMED, NAMED_SCHEDULERS),
      {'mm_sampler': 'Euler a', 'mm_scheduler': 'Karras'})
i = lambda meta: send.image_scheduler(meta, SAMPLERS, SCHEDULERS)
check('the schedule type Send sets after the paste: `scheduler` too, and the same order',
      [i({'scheduler': 'karras'}), i({'sampler': 'DPM++ 2M Karras', 'scheduler': 'simple'}),
       i({'Schedule type': 'Simple', 'scheduler': 'karras'}), i({'scheduler': 'beta57'})],
      ['Karras', 'Simple', 'Simple', None])
check('numbers written as the page wrote them: 7.0 as 7',
      'CFG scale: 7,' in settings(text({**IMAGE, 'cfgScale': 7.0})), True)
check('Lora hashes are not pasted: Forge would rename its LoRAs by them',
      'Lora hashes' in text({**IMAGE, 'Lora hashes': '"a: 1234, b: 5678"', 'Version': 'neo'}), False)
check('ADetailer turned on by the image naming its fields',
      'ADetailer enable: True' in text({**IMAGE, 'ADetailer model': 'face_yolov8n.pt'}), True)
check('the page\'s renamed prompt over the image\'s (the chips\' rule)',
      text(IMAGE, prompt='a <lora:local_file:1> lighthouse').split('\n')[0], 'a <lora:local_file:1> lighthouse')

HIRES = {**IMAGE, 'Denoising strength': 0.4, 'Hires upscale': 2, 'Hires upscaler': 'Latent'}
check('an image with no Hires fix: no Denoising strength, so the paste does not turn it on',
      'Denoising strength' in text(IMAGE), False)
check('an upscaler\'s gallery\'s own upscaler, as Hires fix\'s, and no Denoising strength',
      ('Hires upscaler: 4x-UltraSharp' in text(IMAGE, hires_upscaler='4x-UltraSharp'),
       'Denoising strength' in text(IMAGE, hires_upscaler='4x-UltraSharp')), (True, False))
check('an image with Hires fix: the gallery\'s upscaler in place of the image\'s, once',
      settings(text(HIRES, hires_upscaler='4x-UltraSharp')).count('Hires upscaler'), 1)
check('and its Denoising strength', 'Denoising strength: 0.4' in text(HIRES), True)
check('img2img for an image-to-video model: a denoising strength of 1',
      'Denoising strength: 1,' in settings(text(IMAGE, denoising_strength=1)), True)
check('an image-to-video model: Wan\'s size and the video\'s frames',
      ('Size: 1088x1920' in text({**IMAGE, 'Size': '1080x1920'}, 1080, 1920, video=True, frames=81),
       'Batch size: 81' in text(IMAGE, video=True, frames=81)), (True, True))

check('a size Wan can make is kept', send.video_size(832, 480), {'width': 832, 'height': 480})
check('any other goes to the nearest 16', send.video_size(1080, 1920), {'width': 1088, 'height': 1920})
check('never below 16', send.video_size(3, 5), {'width': 16, 'height': 16})
check('halves rounded up, as the page rounded them', send.video_size(8, 24), {'width': 16, 'height': 32})

# ------------------------------------------------- the size (#299, R8)
check('no Size in the data: the picture\'s', 'Size: 832x1216' in text({k: v for k, v in IMAGE.items() if k != 'Size'}), True)
check('the same shape, scaled - Hires fix\'s picture: the data\'s size',
      'Size: 832x1216' in text(IMAGE, 1664, 2432), True)
check('Size alone, of another shape than the picture: the picture\'s',
      'Size: 1536x1024' in text({**IMAGE, 'Size': '512x512'}, 1536, 1024), True)
other = text({**{k: v for k, v in IMAGE.items() if k != 'Size'}, 'width': 512, 'height': 512}, 2304, 1664)
check('width and height of another shape: the picture\'s Size, and neither of them, which Forge reads over it',
      ('Size: 2304x1664' in other, 'width:' in other, 'height:' in other), (True, False, False))
kept = text({**{k: v for k, v in IMAGE.items() if k != 'Size'}, 'width': 416, 'height': 608}, 832, 1216)
check('width and height of the same shape: passed on as they are, and Size is theirs, not the picture\'s (#333)',
      ('width: 416' in kept, 'height: 608' in kept, 'Size: 416x608' in kept), (True, True, True))
check('within 3%: the data\'s', 'Size: 832x1216' in text(IMAGE, 840, 1216), True)

# ------------------------------------ the data's size, in both WebUIs (#333)
# The original Forge's paste reads Size alone; Neo's reads width and height
# after it. They set one size only where Size holds width and height's numbers.
NO_SIZE = {k: v for k, v in IMAGE.items() if k != 'Size'}


def one_size(t):
    """Wherever the line carries width or height, Size holds their numbers."""
    line = settings(t)
    w, h = re.search(r'(?:^|, )width: ([^,]*)', line), re.search(r'(?:^|, )height: ([^,]*)', line)
    if not w and not h:
        return True
    size = re.search(r'(?:^|, )Size: (\d+)x(\d+)(?:,|$)', line)
    return bool(w and h and size and (w.group(1), h.group(1)) == size.groups())


hires = text({**{k: v for k, v in HIRES.items() if k != 'Size'}, 'width': 832, 'height': 1216}, 1664, 2432)
check('Hires fix\'s picture, its data\'s width and height: the data\'s size, Hires fix to enlarge it once',
      ('Size: 832x1216' in hires, 'Hires upscale: 2' in hires, 'Denoising strength: 0.4' in hires), (True, True, True))
as_text = text({**NO_SIZE, 'width': '832', 'height': '1216'}, 1664, 2432)
as_float = text({**NO_SIZE, 'width': 832.0, 'height': 1216.0}, 1664, 2432)
check('width and height written as text, or as 832.0: the data\'s size',
      ('Size: 832x1216' in as_text, 'Size: 832x1216' in as_float), (True, True))
smaller = text({**NO_SIZE, 'width': 832, 'height': 1216}, 416, 608)
check('a picture smaller than the data: the data\'s size', 'Size: 832x1216' in smaller, True)
LINKS = {'width': {'_meta': {'title': 'Width'}, 'inputs': {'value': 832}}, 'height': ['12', 0]}
linked = text({**NO_SIZE, **LINKS}, 1664, 2432)
check('width and height that are links between workflow steps: the picture\'s size, neither written',
      ('Size: 1664x2432' in linked, 'width:' in linked, 'height:' in linked), (True, False, False))
check('the same links, the picture\'s size not known: no Size made of them',
      'Size:' in text({**NO_SIZE, **LINKS}, None, None), False)
zeros = text({**NO_SIZE, 'width': 0, 'height': 0}, 1664, 2432)
check('width and height of 0: the picture\'s size, and neither, which Neo\'s paste would read as 0',
      ('Size: 1664x2432' in zeros, 'width:' in zeros, 'height:' in zeros), (True, False, False))
beside = text({**IMAGE, 'width': 0, 'height': 0})
check('width and height of 0 beside a Size: neither written, whatever Size says',
      ('Size: 832x1216' in beside, 'width:' in beside, 'height:' in beside), (True, False, False))
fraction = text({**NO_SIZE, 'width': 832.5, 'height': 1216}, 1664, 2432)
check('a fraction: the picture\'s size, and neither, which Neo\'s paste would read',
      ('Size: 1664x2432' in fraction, 'width:' in fraction, 'height:' in fraction), (True, False, False))
alone = text({**NO_SIZE, 'width': 832}, 1664, 2432)
check('width alone: the picture\'s size, and no width, which Neo\'s paste would read over it',
      ('Size: 1664x2432' in alone, 'width:' in alone), (True, False))
wan = text({**NO_SIZE, 'width': 830, 'height': 470}, 1660, 940, video=True)
check('a Wan model: the data\'s size rounded to its steps of 16, and no unrounded width and height',
      ('Size: 832x464' in wan, 'width:' in wan, 'height:' in wan), (True, False, False))
check('both WebUIs read one size: wherever width or height is written, Size holds their numbers',
      [one_size(t) for t in (kept, other, hires, as_text, as_float, smaller, linked, zeros, beside, fraction, alone, wan)],
      [True] * 12)
plan = send.civitai_settings(type('Db', (), {'filled_records': lambda self, ids: [
    {'meta': {**NO_SIZE, 'width': 416, 'height': 608}, 'width': 832, 'height': 1216}]})(), {'image': 1})
check('the road every Civitai Send takes, to txt2img and img2img: the data\'s size',
      'Size: 416x608' in plan['text'], True)

# ----------------------------------- what the loader sets in the paste's event
def control(elem_id, choices=None):
    return types.SimpleNamespace(elem_id=elem_id, choices=choices or [])


outputs = [control('txt2img_prompt'), control(None), control('txt2img_scheduler', [('Automatic', 'Automatic'),
                                                                                    ('Karras', 'Karras')])]
names = ['prompt', 'enable_hr']
values = ['x', True, 'Simple']
load.after_paste('txt2img', values, outputs, names, 'Karras', False)
check('the image\'s schedule type, and Hires fix off for an image made without it', values, ['x', False, 'Karras'])
values = ['x', True, 'Simple']
load.after_paste('txt2img', values, outputs, names, 'Exponential', True)
check('a schedule type the dropdown does not offer leaves the paste\'s; Hires fix kept for an image with it',
      values, ['x', True, 'Simple'])
values = ['x', True, 'Simple']
load.after_paste('img2img', values, outputs, names, 'Karras', False)
check('img2img: Hires fix is txt2img\'s alone, and this is not img2img\'s scheduler', values, ['x', True, 'Simple'])

# ------------------------------------- a generation's renames and settings (#302)
# The chips' rename (renameLoraTags in chips.mjs), ported: the page sends the
# pairs, the server applies them. Every LoRA tag of the stored generations is
# compared with the page's own function by hand (tests/work/r302/, check 1c).
r = send.rename_lora_tags
check('a tag renamed, its weight kept', r('a <lora:alias:0.8> tower', 'alias', 'file'), 'a <lora:file:0.8> tower')
check('in any case, as the page\'s /i', r('<LORA:Alias:1> and <lora:ALIAS>', 'alias', 'file'), '<lora:file:1> and <lora:file>')
check('only the whole name: a longer one is another LoRA', r('<lora:alias2:1>', 'alias', 'file'), '<lora:alias2:1>')
check('every tag, not the first alone', r('<lora:a:1>, <lora:a:0.5>', 'a', 'b'), '<lora:b:1>, <lora:b:0.5>')
check('a name with a regular expression\'s characters is matched as it is',
      [r('<lora:a.b(1)+:1>', 'a.b(1)+', 'x'), r('<lora:aXb(1)+:1>', 'a.b(1)+', 'x')], ['<lora:x:1>', '<lora:aXb(1)+:1>'])
# JavaScript reads `$` in a replacement string: $$ a dollar, $& the match,
# $` what comes before it, $' what comes after; Python's re would read `\`.
check('$$ in the new name is one dollar', r('<lora:a:1>', 'a', 'x$$y'), '<lora:x$y:1>')
check('$& is the tag matched', r('<lora:a:1>', 'a', 'x$&'), '<lora:x<lora:a:1>')
check('$` and $\' are what is before and after it', r('p <lora:a:1> q', 'a', '[$`|$\']'), 'p <lora:[p |:1> q]:1> q')
check('a lone $, and $1 with no group, stay', r('<lora:a:1>', 'a', 'x$1$'), '<lora:x$1$:1>')
check('a backslash is a backslash', r('<lora:a:1>', 'a', 'x\\1y'), '<lora:x\\1y:1>')
# JavaScript's case-blind match without the u flag: a character past ASCII
# never matches an ASCII one - `ſ` is not `s` there, nor the Kelvin sign `k`;
# Python's re says they are.
check('the long s and the Kelvin sign are not s and k, as in JavaScript',
      [r('<lora:ſun:1>', 'sun', 'x'), r('<lora:Kite:1>', 'kite', 'x')], ['<lora:ſun:1>', '<lora:Kite:1>'])
check('nothing, an empty name or the same name: the text as it is',
      [r('', 'a', 'b'), r(None, 'a', 'b'), r('<lora:a:1>', '', 'b'), r('<lora:a:1>', 'a', ''), r('<lora:a:1>', 'a', 'a')],
      ['', None, '<lora:a:1>', '<lora:a:1>', '<lora:a:1>'])
check('the pairs in their order, each over the last one\'s text',
      send.renamed('<lora:a:1>', [{'from': 'a', 'to': 'b'}, {'from': 'b', 'to': 'c'}]), '<lora:c:1>')

g = send.replays
check('a kept press is replayed into its own tab; into img2img only an img2img one\'s; none kept, none replayed',
      [g({'inputs': {'x': 1}, 'mode': 'txt2img'}, False), g({'inputs': {'x': 1}, 'mode': 'txt2img'}, True),
       g({'inputs': {'x': 1}, 'mode': 'img2img'}, True), g({'inputs': None, 'mode': 'img2img'}, False)],
      [True, False, True, False])


class Generations(object):
    def __init__(self, generations):
        self.generations = generations

    def get_generation(self, generation_id):
        return self.generations.get(generation_id)


db = Generations({7: {'mode': 'txt2img', 'inputs': None, 'infotext': 'the generation\'s own\nSteps: 20', 'images': [
    {'id': 70, 'infotext': 'first <lora:alias:1>\nSteps: 20, Lora hashes: "alias: abc"', 'meta': {'sampler': 'Euler'}},
    {'id': 71, 'infotext': 'second\nSteps: 20, Schedule type: Karras',
     'meta': {'Schedule type': 'Karras', 'Denoising strength': 0.4, 'Hires upscale': 2}}]},
                  8: {'mode': 'txt2img', 'inputs': None, 'infotext': None, 'images': [{'id': 80, 'infotext': None}]}})
s = send.generation_settings
first = s(db, {'generation': 7, 'image': 70, 'renames': [{'from': 'alias', 'to': 'file'}]})
check('an image\'s own text, renamed, its Lora hashes left out; no schedule type named: Automatic; no Hires fix',
      [first['text'], first['scheduler'], first['hires'], first['replay']],
      ['first <lora:file:1>\nSteps: 20', 'Automatic', False, False])
second = s(db, {'generation': 7, 'image': 71})
check('another image of it: its own text, its schedule type, its Hires fix',
      [second['text'].split('\n')[0], second['scheduler'], second['hires']], ['second', 'Karras', True])
check('236. `whole`, as a page loaded before the update sends it from a card: no meaning, the image\'s own text',
      s(db, {'generation': 7, 'image': 70, 'whole': True})['text'], 'first <lora:alias:1>\nSteps: 20')
check('no image named: the first', s(db, {'generation': 7})['text'].split('\n')[0], 'first <lora:alias:1>')
check('no text at all: nothing to paste; no such generation: None',
      [s(db, {'generation': 8})['text'], s(db, {'generation': 9})], ['', None])
check('settings() takes a generation\'s source to it', send.settings(db, {'kind': 'generation', 'generation': 7,
                                                                         'image': 71})['scheduler'], 'Karras')

# ------------------------------------------- the rename switch (#205)
# "Send updates LoRA tags in the prompt to your file names": off, Send pastes
# the image's own tags - a generation's renames and a Civitai image's renamed
# prompts left out - read at each Send, from the setting as it is then.
import model_manager.forge_host as switch_host           # noqa: E402
switch_read = switch_host.setting
renaming = {'on': True}
switch_host.setting = lambda key: renaming['on'] if key == 'model_manager_send_rename_loras' else switch_read(key)
renamed_source = {'kind': 'generation', 'generation': 7, 'image': 70, 'renames': [{'from': 'alias', 'to': 'file'}]}
lora_image = type('Db', (), {'filled_records': lambda self, ids: [{'meta': {**IMAGE, 'prompt': 'a <lora:alias:1>'},
                                                                   'width': 832, 'height': 1216}]})()
civitai_source = {'kind': 'civitai', 'image': 1, 'prompt': 'a <lora:file:1>', 'negative_prompt': 'blurry'}
try:
    on_texts = [send.settings(db, renamed_source)['text'].split('\n')[0],
                send.settings(lora_image, civitai_source)['text'].split('\n')[0]]
    renaming['on'] = False
    off_texts = [send.settings(db, renamed_source)['text'],
                 send.settings(lora_image, civitai_source)['text'].split('\n')[0]]
finally:
    switch_host.setting = switch_read
check('switch on: a generation\'s tags renamed, a Civitai image\'s prompt as the page renamed it',
      on_texts, ['first <lora:file:1>', 'a <lora:file:1>'])
check('switch off: the image\'s own tags, its Lora hashes still left out',
      off_texts, ['first <lora:alias:1>\nSteps: 20', 'a <lora:alias:1>'])

# ------------------------------------------------------- clip skip (#318)
# Civitai stores it as `clipSkip` (65,773 of 107,469 images), which went
# into the text as a field Forge ignores; it is written as Forge's own.
check('clipSkip written as Forge\'s Clip skip, the raw field gone',
      ['Clip skip: 2' in settings(text({**IMAGE, 'clipSkip': 2})), 'clipSkip' in text({**IMAGE, 'clipSkip': 2})], [True, False])
check('CLIP Skip and Clip Skip read alike', ['Clip skip: 3' in settings(text({**IMAGE, k: 3})) for k in ('CLIP Skip', 'Clip Skip')],
      [True, True])
check('Clip slip and clipstopatlayer passed on as they were',
      [settings(text({**IMAGE, 'Clip slip': 2})).endswith(', Clip slip: 2'), 'clipstopatlayer: -2' in settings(text({**IMAGE, 'clipstopatlayer': -2})),
       'Clip skip' in settings(text({**IMAGE, 'Clip slip': 2, 'clipstopatlayer': -2}))], [True, True, False])
# What Send sets Forge's Clip Skip to: the image's, a whole 1 to 12; none
# for Flux, where it changes nothing.
def clip(meta, base='SD 1.5'):
    db = type('Db', (), {'filled_records': lambda self, ids: [{'meta': {**IMAGE, **meta}, 'width': 832, 'height': 1216,
                                                                'baseModel': base}]})()
    return send.civitai_settings(db, {'image': 1})['clip_skip']
check('a Civitai image\'s clip skip, SDXL\'s 1 too; none for Flux, for none given, or for one Forge has no setting for',
      [clip({'clipSkip': 1}), clip({'clipSkip': '2'}), clip({'clipSkip': 1}, 'SDXL 1.0'), clip({'clipSkip': 2}, 'Flux.1 D'),
       clip({}), clip({'clipSkip': 0}), clip({'clipSkip': 13}), clip({'clipSkip': 'two'})],
      [1, 2, 1, None, None, None, None, None])
gen = Generations({20: {'mode': 'txt2img', 'inputs': None, 'infotext': None, 'images': [
    {'id': 200, 'infotext': 'a castle\nSteps: 20, Sampler: Euler, Clip skip: 1', 'meta': {}},
    {'id': 201, 'infotext': 'a castle\nSteps: 20, Sampler: Euler', 'meta': {}}]}})
check('a generation\'s clip skip from its own text; none where it gives none',
      [send.generation_settings(gen, {'generation': 20, 'image': i})['clip_skip'] for i in (200, 201)], [1, None])

# ------------------------------------------------- ADetailer's tabs (#311)
# ADetailer leaves each tab's switch out of what it writes, and Forge's paste
# leaves a field the text lacks as it is on screen: Neo's tabs past the 1st
# stayed off (3,629 of 122,323 images use one), and a tab an earlier Send
# turned on kept its detector. The text says every tab, on or off.
from model_manager import forge_host                     # noqa: E402
# How many tabs ADetailer draws: its saved "Max Tabs", else 2 - as both
# ADetailers read it to draw them, not the 4 they register.
_opts = sys.modules['modules.shared'].opts
_tabs = []
for _data in (None, {}, {'ad_max_models': 4}, {'ad_max_models': '6'}, {'ad_max_models': 'many'}):
    if _data is None:
        _opts.__dict__.pop('data', None)
    else:
        _opts.data = _data
    _tabs.append(getattr(forge_host, 'adetailer_tabs', lambda: None)())
_opts.__dict__.pop('data', None)
check('ADetailer\'s tabs: none saved 2, the saved value, else 2', _tabs, [2, 2, 4, 6, 2])
forge_host.adetailer_tabs = lambda: 4
switches = lambda t: {k: v for k, v in pasted(t).items() if k.startswith('ADetailer tab enable')}  # noqa: E731
OFF4 = {'ADetailer tab enable 3rd': 'False', 'ADetailer tab enable 4th': 'False'}
check('two tabs used, 4 drawn: both on, the other two off',
      switches(text({**IMAGE, 'ADetailer model': 'face_yolov8n.pt', 'ADetailer model 2nd': 'hand_yolov8s.pt'})),
      {'ADetailer tab enable': 'True', 'ADetailer tab enable 2nd': 'True', **OFF4})
check('the 1st tab alone: on, every other off',
      switches(text({**IMAGE, 'ADetailer model': 'face_yolov8n.pt'})),
      {'ADetailer tab enable': 'True', 'ADetailer tab enable 2nd': 'False', **OFF4})
check('only the 2nd tab named: the 1st off, so its old detector does not run',
      switches(text({**IMAGE, 'ADetailer model 2nd': 'hand_yolov8s.pt'})),
      {'ADetailer tab enable': 'False', 'ADetailer tab enable 2nd': 'True', **OFF4})
check('a detector given as None: that tab off',
      switches(text({**IMAGE, 'ADetailer model': 'face_yolov8n.pt', 'ADetailer model 2nd': 'None'})).get('ADetailer tab enable 2nd'),
      'False')
check('a tab past the ones drawn: every tab up to it written, in ADetailer\'s ordinals',
      switches(text({**IMAGE, 'ADetailer model': 'face_yolov8n.pt', 'ADetailer model 12th': 'face_yolov8m.pt'})),
      {'ADetailer tab enable': 'True', **{f'ADetailer tab enable {n}': 'False' for n in
       ('2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th', '11th')}, 'ADetailer tab enable 12th': 'True'})
check('no ADetailer field: ADetailer off, and no switch',
      [switches(text(IMAGE)), pasted(text(IMAGE)).get('ADetailer enable')], [{}, 'False'])
forge_host.adetailer_tabs = lambda: 2
check('2 tabs drawn: the 1st and the 2nd written',
      switches(text({**IMAGE, 'ADetailer model': 'face_yolov8n.pt'})),
      {'ADetailer tab enable': 'True', 'ADetailer tab enable 2nd': 'False'})
forge_host.adetailer_tabs = lambda: 4
check('a short line whose image has ADetailer: read as settings, its size as it was',
      [settings(text({'prompt': 'a', 'ADetailer model': 'face_yolov8n.pt'}, 1152, 2016)).split(', ')[0],
       len(pasted(text({'prompt': 'a', 'ADetailer model': 'face_yolov8n.pt'}, 1152, 2016))) >= 3],
      ['Size: 1152x2016', True])
# A generation's text is Forge's own, which holds neither the switches nor
# ADetailer's on/off box (0 of 11,109 that used ADetailer): sent back, it
# left ADetailer as the page had it.
ad = Generations({30: {'mode': 'txt2img', 'inputs': None, 'infotext': None, 'images': [
    {'id': 300, 'meta': {}, 'infotext': 'a castle\nSteps: 20, Sampler: Euler, ADetailer model: face_yolov8n.pt, '
                                        'ADetailer prompt: "a face, smiling", ADetailer model 2nd: hand_yolov8n.pt'},
    {'id': 301, 'meta': {}, 'infotext': 'a castle\nSteps: 20, Sampler: Euler, Seed: 1'},
    {'id': 302, 'meta': {}, 'infotext': 'a castle'}]}})
g = lambda i: send.generation_settings(ad, {'generation': 30, 'image': i})['text']  # noqa: E731
check('a generation with two tabs: ADetailer on, both tabs on, the other two off, the line otherwise as Forge wrote it',
      [g(300).startswith('a castle\nSteps: 20, Sampler: Euler, ADetailer model: face_yolov8n.pt, '
                         'ADetailer prompt: "a face, smiling", ADetailer model 2nd: hand_yolov8n.pt, '),
       pasted(g(300)).get('ADetailer enable'), switches(g(300)), pasted(g(300)).get('ADetailer prompt')],
      [True, 'True', {'ADetailer tab enable': 'True', 'ADetailer tab enable 2nd': 'True', **OFF4}, 'a face, smiling'])
check('a generation without ADetailer: ADetailer off, no switch',
      [g(301), switches(g(301))], ['a castle\nSteps: 20, Sampler: Euler, Seed: 1, ADetailer enable: False', {}])
check('a text with no settings line is left as it is', g(302), 'a castle')

# ------------------------------------------------- the card's reading (#302)
# The sampler and schedule type an image's card shows, read where its level
# is stamped. The card read them itself; every stored image is compared with
# its code by hand (tests/work/r302/, check 1e).
c = lambda meta: send.card_reading(meta, SAMPLERS + ['Euler a Uniform'], ['Uniform', 'Karras', 'Simple'])
check('a Schedule type is shown as it is, the sampler too', c({'sampler': 'Euler a', 'Schedule type': 'Karras'}),
      {'mm_sampler': 'Euler a', 'mm_scheduler': 'Karras'})
check('else the sampler\'s name read for one, as Forge names both', c({'sampler': 'Euler a Uniform'}),
      {'mm_sampler': 'Euler a', 'mm_scheduler': 'Uniform'})
check('a sampler with no schedule type in its name: as given', c({'sampler': 'Euler'}),
      {'mm_sampler': 'Euler', 'mm_scheduler': None})
check('a schedule type under `scheduler` shown as Forge lists it (#308)', c({'sampler': 'Euler a', 'scheduler': 'karras'}),
      {'mm_sampler': 'Euler a', 'mm_scheduler': 'Karras'})
check('`scheduler` wins over the sampler\'s name, which is still split', c({'sampler': 'Euler a Uniform', 'scheduler': 'simple'}),
      {'mm_sampler': 'Euler a', 'mm_scheduler': 'Simple'})
check('no data: nothing to show', [c({}), c(None)], [{'mm_sampler': None, 'mm_scheduler': None}] * 2)
images = [{'meta': {'sampler': 'euler_a_karras'}}, 'not an image', {'meta': None}]
send.forge_lists = lambda: (SAMPLERS, SCHEDULERS)
check('stamped on each image in place, beside its level', send.stamp_readings(images)[0],
      {'meta': {'sampler': 'euler_a_karras'}, 'mm_sampler': 'Euler a', 'mm_scheduler': 'Karras'})

# ------------------------------------------ the pick's usual settings (#378)
# Ticked in the Resources dialog, Send pastes the picked checkpoint's usual
# settings in place of the image's own (usual_settings.chosen):
# a Civitai image's split first and written as two plain fields, a
# generation's settings line's fields replaced or added; the rest as it was.
# Looked up, not imported: on the code before #378 its checks fail, rather than the suite.
with_line = getattr(send, 'with_usual_line', lambda t, u: t)


def fields(t):
    """A text's settings line as its fields, in order; its other lines apart."""
    head, _, last = t.rpartition('\n')
    return head, [f.split(': ', 1)[0] + ': ' + f.split(': ', 1)[1] for f in re.findall(r'(?:"[^"]*"|[^,])+', last)
                  if ': ' in f]


def without(t, *keys):
    head, line = fields(t)
    return head, [f.strip() for f in line if f.strip().split(': ', 1)[0] not in keys]


def usual_text(meta, usual):
    return attempt(lambda: text(meta, usual=usual))


def attempt(fn):
    try:
        return fn()
    except Exception as e:                               # noqa: BLE001 - a break fails a check, not the suite
        return 'raised %s' % type(e).__name__


FOUR = {'sampler': 'DPM++ 2M', 'schedule_type': 'Simple', 'steps': 30, 'cfg': 5}
KARRAS = {**IMAGE, 'sampler': 'Euler a Karras', 'Hires upscale': 2, 'Denoising strength': 0.4, 'Clip skip': 2}
plain, used = text(KARRAS), usual_text(KARRAS, FOUR)
check('10. a Civitai image\'s paste with the usual four: each the usual one',
      [f for f in (settings(used) if isinstance(used, str) else '').split(', ')
       if f.split(': ')[0] in ('Steps', 'Sampler', 'Schedule type', 'CFG scale')],
      ['Steps: 30', 'Sampler: DPM++ 2M', 'Schedule type: Simple', 'CFG scale: 5'])
check('    every other line and field byte for byte the text without it',
      attempt(lambda: without(used, 'Steps', 'Sampler', 'Schedule type', 'CFG scale')),
      without(plain, 'Steps', 'Sampler', 'Schedule type', 'CFG scale'))
only = usual_text(KARRAS, {'sampler': 'DPM++ 2M'})
check('    only the sampler usual: the schedule type folded into the image\'s sampler is kept',
      [f for f in settings(only if isinstance(only, str) else '').split(', ') if f.split(': ')[0] in ('Sampler', 'Schedule type')],
      ['Sampler: DPM++ 2M', 'Schedule type: Karras'])
comfy = usual_text({**IMAGE, 'sampler': 'euler', 'scheduler': 'simple'}, {'schedule_type': 'Karras'})
unlisted = usual_text({**IMAGE, 'sampler': 'euler', 'scheduler': 'beta'}, {'sampler': 'DPM++ 2M'})
check('    ComfyUI\'s scheduler this WebUI lists none of, only the sampler usual: kept, for Send\'s notice (#307)',
      [f for f in settings(unlisted if isinstance(unlisted, str) else '').split(', ') if f.lower().startswith('sched')],
      ['scheduler: beta'])
check('    ComfyUI\'s lowercase scheduler: none left beside the usual schedule type',
      [f for f in settings(comfy if isinstance(comfy, str) else '').split(', ') if f.lower().startswith(('sampler', 'schedule', 'scheduler'))],
      ['Sampler: Euler', 'Schedule type: Karras'])
record = {'meta': KARRAS, 'width': 832, 'height': 1216}
one = type('Db', (), {'filled_records': lambda self, ids: [record]})()
pasted_with = attempt(lambda: send.civitai_settings(one, {'image': 1}, FOUR))
check('    the schedule type the paste\'s event sets is the one written, and the answer names what went',
      [pasted_with.get('scheduler'), pasted_with.get('usual')] if isinstance(pasted_with, dict) else pasted_with,
      ['Simple', FOUR])

FLUX = {**IMAGE, 'Distilled CFG Scale': 3, 'Shift': 2, 'shift': 2}
distilled = usual_text(FLUX, {'distilled_cfg': 3.5, 'cfg': 1})
check('32. a usual Distilled CFG Scale under its name, in place of the image\'s, the image\'s Shift left out',
      [f for f in settings(distilled if isinstance(distilled, str) else '').split(', ')
       if f.split(': ')[0].lower() in ('distilled cfg scale', 'shift', 'cfg scale')],
      ['CFG scale: 1', 'Distilled CFG Scale: 3.5'])
kept_fifth = usual_text(FLUX, FOUR)
check('    the usual four alone: the image\'s own Distilled CFG Scale and Shift kept',
      [f for f in settings(kept_fifth if isinstance(kept_fifth, str) else '').split(', ')
       if f.split(': ')[0].lower() in ('distilled cfg scale', 'shift')], ['Distilled CFG Scale: 3', 'Shift: 2', 'shift: 2'])
shifted = usual_text(FLUX, {'shift': 9})
check('    a usual Shift the same way, the image\'s Distilled CFG Scale left out',
      [f for f in settings(shifted if isinstance(shifted, str) else '').split(', ')
       if f.split(': ')[0].lower() in ('distilled cfg scale', 'shift')], ['Shift: 9'])

LINE = 'a tower\nNegative prompt: fog\nSteps: 20, Sampler: Euler a, CFG scale: 7, Seed: 3, Size: 512x768, ' \
       'Lora hashes: "a: 1, b: 2", Version: f2.0'
check('11. a generation\'s paste: the line\'s fields replaced, a missing Schedule type added, every other byte as before',
      attempt(lambda: with_line(LINE, FOUR)),
      'a tower\nNegative prompt: fog\nSteps: 30, Sampler: DPM++ 2M, CFG scale: 5, Seed: 3, Size: 512x768, '
      'Lora hashes: "a: 1, b: 2", Version: f2.0, Schedule type: Simple')
check('    a value Forge quotes is quoted', attempt(lambda: with_line(LINE, {'sampler': 'Odd, sampler'})).split('\n')[-1],
      'Steps: 20, Sampler: "Odd, sampler", CFG scale: 7, Seed: 3, Size: 512x768, Lora hashes: "a: 1, b: 2", Version: f2.0')
check('32. a usual Shift in place of the line\'s Distilled CFG Scale, wherever it stands; the last field left with no comma',
      [attempt(lambda: with_line('p\nSteps: 4, Distilled CFG Scale: 3.5, Seed: 1, Size: 512x512', {'shift': 9})),
       attempt(lambda: with_line('p\nSteps: 4, Seed: 1, Size: 512x512, Distilled CFG Scale: 3.5', {'shift': 9}))],
      ['p\nSteps: 4, Seed: 1, Size: 512x512, Shift: 9', 'p\nSteps: 4, Seed: 1, Size: 512x512, Shift: 9'])
check('    a text with no settings line left as it is', attempt(lambda: with_line('a prompt\nSteps: 20', FOUR)),
      'a prompt\nSteps: 20')
check('    one ending in a line break: its settings line given them, as Forge reads it stripped; the break kept',
      attempt(lambda: with_line('p\nSteps: 20, Sampler: Euler, Seed: 1\r\n', {'steps': 30})),
      'p\nSteps: 30, Sampler: Euler, Seed: 1\r\n')
check('    the usual four alone: the line\'s own Distilled CFG Scale kept',
      attempt(lambda: with_line('p\nSteps: 4, Distilled CFG Scale: 3.5, Seed: 1', {'steps': 8})),
      'p\nSteps: 8, Distilled CFG Scale: 3.5, Seed: 1')
check('    a line ending in a comma: one comma before what is added',
      attempt(lambda: with_line('p\nSteps: 4, Seed: 1, Distilled CFG Scale: 3.5,', {'shift': 9})),
      'p\nSteps: 4, Seed: 1, Shift: 9')
lined = Generations({9: {'mode': 'txt2img', 'inputs': None, 'infotext': None, 'images': [
    {'id': 90, 'infotext': 'third\nSteps: 20, Sampler: Euler, Schedule type: Karras, Seed: 4', 'meta': {}}]}})
gen_used = attempt(lambda: send.generation_settings(lined, {'generation': 9, 'image': 90}, False, FOUR))
bare = Generations({10: {'mode': 'txt2img', 'inputs': None, 'infotext': None, 'images': [
    {'id': 100, 'infotext': 'a prompt alone\nSteps: 20', 'meta': {'Schedule type': 'Karras'}}]}})
no_line = attempt(lambda: send.generation_settings(bare, {'generation': 10}, False, FOUR))
check('    a text with no settings line: the paste\'s schedule type the image\'s, as the text it goes with;'
      ' the usual ones for the replay, none as what the text took',
      [no_line.get('scheduler'), no_line.get('usual'), 'usual_text' in no_line] if isinstance(no_line, dict) else no_line,
      ['Karras', FOUR, False])
check('15. without the tick, the answers as before: no key of the usual settings in them',
      ['usual' in send.generation_settings(db, {'generation': 7, 'image': 71}),
       'usual' in send.civitai_settings(one, {'image': 1})], [False, False])
check('    the answer: the usual schedule type for the paste\'s event, and the usual ones for the replay',
      [gen_used.get('text'), gen_used.get('scheduler'), gen_used.get('usual')] if isinstance(gen_used, dict) else gen_used,
      ['third\nSteps: 30, Sampler: DPM++ 2M, Schedule type: Simple, Seed: 4, CFG scale: 5, ADetailer enable: False',
       'Simple', FOUR])
check('    and what its text took, for the notice', gen_used.get('usual_text') if isinstance(gen_used, dict) else gen_used,
      FOUR)
check('    a Civitai image\'s text takes them always: the same for the notice',
      pasted_with.get('usual_text') if isinstance(pasted_with, dict) else pasted_with, FOUR)

# 14. `usual` with no pick, or a pick it does not apply to: the image's values
# (usual_settings.chosen, which Send's callers ask and hand to send.settings).
real_usual = None
try:
    import model_manager.usual_settings as us
    real_usual = us.usual
    us.usual = lambda db_, name, source, own=True: {'applies': False, 'kind': 'own'}
except ImportError:
    pass
chosen = getattr(us, 'chosen', lambda *a: 'missing') if real_usual else (lambda *a: 'missing')
check('14. usual with no pick, an as-made pick, or a row thin or missing: none of it applied',
      [chosen(None, {'usual': True}), chosen(None, {'usual': True, 'use_checkpoint': 'x'})], [None, None])
if real_usual:
    us.usual = lambda db_, name, source, own=True: {'applies': True, 'settings': [
        {'key': 'sampler', 'value': 'Euler', 'thin': False, 'missing': False},
        {'key': 'schedule_type', 'value': 'Karras', 'thin': True, 'missing': False},
        {'key': 'steps', 'value': 30, 'thin': False, 'missing': False},
        {'key': 'cfg', 'value': None, 'thin': True, 'missing': False},
        {'key': 'distilled_cfg', 'value': 3.5, 'thin': False, 'missing': False}]}
check('    only what 5 or more uses record and this WebUI lists',
      chosen(None, {'usual': True, 'use_checkpoint': 'x'}), {'sampler': 'Euler', 'steps': 30, 'distilled_cfg': 3.5})
check('    without the tick, nothing asked', chosen(None, {'use_checkpoint': 'x'}), None)
if real_usual:
    us.usual = lambda db_, name, source, own=True: {'applies': True, 'settings': [
        {'key': 'sampler', 'value': 'Gone sampler', 'thin': False, 'missing': True}]}
check('    a value this WebUI lacks: none', chosen(None, {'usual': True, 'use_checkpoint': 'x'}), None)
if real_usual:
    us.usual = lambda db_, name, source, own=True: 1 / 0
check('    their read failing: none, the Send going with the image\'s',
      attempt(lambda: chosen(None, {'usual': True, 'use_checkpoint': 'x'})), None)
if real_usual:
    us.usual = real_usual

with_meta = getattr(send, 'with_usual_meta', lambda meta, usual, *a: meta)
check('15. no usual: a Civitai image\'s data and a generation\'s line as they are, the very objects',
      [with_meta(KARRAS, None, SAMPLERS, SCHEDULERS) is KARRAS, with_line(LINE, None) is LINE], [True, True])

# ------------------------------------------- a prompts-only image's text (#408)
# Sync images stores another tool's prompts, a Made with row, the size and
# what the file name gave, under Forge's names: built as a Civitai image's is.
from model_manager.image_text import line_params   # noqa: E402
PO_SAMPLERS, PO_SCHEDULERS = ['Euler a', 'DPM++ 2M'], ['Automatic', 'Karras']
PROMPTS_ONLY = {'prompt': 'a cat', 'negativePrompt': 'dog', 'Made with': 'SwarmUI', 'Model': 'mx',
                'Steps': '30', 'Sampler': 'Euler a', 'Size': '64x64'}
po = send.prompts_only_text(PROMPTS_ONLY, PO_SAMPLERS, PO_SCHEDULERS)
check('408. a prompts-only image\'s text: its prompts, the file name\'s settings as Forge names them, no Made with',
      po, 'a cat\nNegative prompt: dog\nSteps: 30, Sampler: Euler a, Size: 64x64, Model: mx, ADetailer enable: False')
check('232. Read from, where the data came from, stays out of the text, as Made with does',
      send.prompts_only_text({**PROMPTS_ONLY, 'Read from': 'text in the file, file name'}, PO_SAMPLERS, PO_SCHEDULERS),
      po)
check('408. a size alone: Size-1, Size-2 and ADetailer\'s switch, three fields Forge reads as settings',
      send.prompts_only_text({'prompt': 'a cat', 'Size': '64x64'}, PO_SAMPLERS, PO_SCHEDULERS),
      'a cat\nSize-1: 64, Size-2: 64, ADetailer enable: False')
po_usual = send.prompts_only_text(PROMPTS_ONLY, PO_SAMPLERS, PO_SCHEDULERS, {'sampler': 'DPM++ 2M', 'steps': 40})
check('408. with the pick\'s usual settings ticked, Forge\'s pattern reads the pick\'s sampler and steps, '
      'not the file name\'s', {k: line_params(po_usual).get(k) for k in ('Sampler', 'Steps')},
      {'Sampler': 'DPM++ 2M', 'Steps': '40'})
po_schedule = send.prompts_only_text(PROMPTS_ONLY, PO_SAMPLERS, PO_SCHEDULERS, {'schedule_type': 'Karras'})
check('408. with only the usual schedule type ticked, the file name\'s sampler stays',
      {k: line_params(po_schedule).get(k) for k in ('Sampler', 'Schedule type')},
      {'Sampler': 'Euler a', 'Schedule type': 'Karras'})
check('408. no negative: no Negative prompt line',
      'Negative prompt' in send.prompts_only_text({'prompt': 'a cat', 'Size': '64x64'}, PO_SAMPLERS, PO_SCHEDULERS),
      False)
check('408. a prompt wholly in quotes is kept as written - Civitai\'s unquoting is Civitai\'s',
      send.prompts_only_text({'prompt': '"a cat"', 'negativePrompt': '"dog"', 'Size': '64x64'},
                             PO_SAMPLERS, PO_SCHEDULERS).split('\n')[:2],
      ['"a cat"', 'Negative prompt: "dog"'])
check('and a Civitai image\'s still loses them, as before',
      send.build_infotext({'prompt': '"a cat"', 'Size': '64x64'}, PO_SAMPLERS, PO_SCHEDULERS).split('\n')[0], 'a cat')

# ------------------------- a weight Forge's reader refuses, mended (#315)
# Send with these: the text the loader builds has each weight Forge cannot
# read as a number in its closest number's place; without `mend`, as stored.
# Forge's reader stood in (weight_reader).
import weight_reader                                     # noqa: E402
from model_manager import forge_host                     # noqa: E402
restore_reader = weight_reader.install(forge_host)
send.forge_lists = lambda: (SAMPLERS, SCHEDULERS)
REFUSED = {'prompt': 'a lighthouse, (stormy sky:.1.1), (gold:1.2)', 'negativePrompt': '(blurry:.0.4), lowres',
           'sampler': 'Euler', 'steps': 20, 'cfgScale': 7, 'seed': 1, 'Size': '512x512'}
civitai_db = type('Db', (), {'filled_records': lambda self, ids: [{'meta': REFUSED, 'width': 512, 'height': 512}]})()
as_stored = attempt(lambda: send.civitai_settings(civitai_db, {'image': 1})['text'].split('\n')[:2])
mended_civitai = attempt(lambda: send.civitai_settings(civitai_db, {'image': 1, 'mend': True})['text'].split('\n')[:2])
check('315. a Civitai image sent with mend: its weights replaced by their closest numbers',
      mended_civitai, ['a lighthouse, (stormy sky:1.1), (gold:1.2)', 'Negative prompt: (blurry:0.4), lowres'])
check('    without mend, as stored (guard)', as_stored,
      ['a lighthouse, (stormy sky:.1.1), (gold:1.2)', 'Negative prompt: (blurry:.0.4), lowres'])
renamed_db = type('Db', (), {'filled_records': lambda self, ids: [
    {'meta': {**REFUSED, 'prompt': '(<lora:alias:1> stormy sky:.1.1)'}, 'width': 512, 'height': 512}]})()
check('    and the page\'s renamed prompt is the one walked and mended, a rename inside the bracket too',
      attempt(lambda: send.civitai_settings(renamed_db, {'image': 1, 'mend': True,
                                                         'prompt': '(<lora:file:1> stormy sky:.1.1)'})['text']
              .split('\n')[0]), '(<lora:file:1> stormy sky:1.1)')
refused_gen = Generations({40: {'mode': 'txt2img', 'inputs': None, 'infotext': None, 'images': [
    {'id': 400, 'infotext': 'a lighthouse, (stormy sky:.1.1) <lora:alias:1>\nNegative prompt: (blurry:.0.4)\n'
                            'Steps: 20, Sampler: Euler, CFG scale: 7',
     'meta': {'prompt': 'a lighthouse, (stormy sky:.1.1) <lora:alias:1>', 'negativePrompt': '(blurry:.0.4)'}}]}})
RENAMES = [{'from': 'alias', 'to': 'file'}]
check('    a generation sent with mend: the same, its renames applied too',
      attempt(lambda: send.generation_settings(refused_gen, {'generation': 40, 'image': 400, 'renames': RENAMES,
                                                             'mend': True})['text'].split('\n')[:2]),
      ['a lighthouse, (stormy sky:1.1) <lora:file:1>', 'Negative prompt: (blurry:0.4)'])
check('    without mend, as stored (guard)',
      attempt(lambda: send.generation_settings(refused_gen, {'generation': 40, 'image': 400})['text'].split('\n')[:2]),
      ['a lighthouse, (stormy sky:.1.1) <lora:alias:1>', 'Negative prompt: (blurry:.0.4)'])
restore_reader()

# --------------------- names other tools give this WebUI's samplers (#507)
# Read by the lists each Forge has, under forge_lists, which adds the exact
# matches; a name is matched as an image gives it, and named missing or not as
# Send's notice names it.
import forge_names                                       # noqa: E402
send.forge_lists = real_lists


def read(lists, sampler=None, schedule_type=None, scheduler=None):
    """An image's names, as Send reads them, and what its notice names as missing."""
    restore = forge_names.install(forge_host, lists)
    try:
        given = {k: v for k, v in (('sampler', sampler), ('Schedule type', schedule_type), ('scheduler', scheduler)) if v}
        named = send.sampler_and_scheduler(given, *send.forge_lists())
        line = {'Sampler': sampler, 'Schedule type': schedule_type, 'scheduler': scheduler}
        return [named['sampler'], named['scheduler'], [m['name'] for m in send.missing_names(line, *send.forge_lists())]]
    finally:
        restore()


NEO, EXTRA, ORIGINAL = forge_names.neo(), forge_names.neo(extra=True), forge_names.original()
FORBIDDEN = forge_names.neo(forbidden=True)
check('507.1 an exact match: ComfyUI\'s ddim_uniform is DDIM, in Neo', read(NEO, 'Euler', scheduler='ddim_uniform'), ['Euler', 'DDIM', []])
check('    and in the original Forge', read(ORIGINAL, 'Euler', scheduler='ddim_uniform'), ['Euler', 'DDIM', []])
check('    dpmpp_2m_sde_heun is DPM++ 2M SDE Heun, in the original Forge',
      read(ORIGINAL, 'dpmpp_2m_sde_heun'), ['DPM++ 2M SDE Heun', None, []])
check('    its _gpu too, a schedule type after it',
      read(ORIGINAL, 'dpmpp_2m_sde_heun_gpu_karras'), ['DPM++ 2M SDE Heun', 'Karras', []])
check('    Euler Ancestral CFG++ is Euler a CFG++, in Neo', read(NEO, 'Euler Ancestral CFG++'), ['Euler a CFG++', None, []])
check('    Flux Realistic is DPM++ 2s a RF, in Neo', read(NEO, 'Flux Realistic'), ['DPM++ 2s a RF', None, []])
check('    and the other way with Neo\'s Forbidden Knowledge on', read(FORBIDDEN, 'DPM++ 2s a RF'), ['Flux Realistic', None, []])
check('    Beta57 (RES4LYF) is Beta 57, with Neo\'s extra samplers extension',
      read(EXTRA, 'Euler', 'Beta57 (RES4LYF)'), ['Euler', 'Beta 57', []])
check('507.2 a name whose sampler this WebUI lacks stays missing (guard)',
      [read(NEO, 'dpmpp_2m_sde_heun')[2], read(ORIGINAL, 'Euler Ancestral CFG++')[2], read(ORIGINAL, 'Flux Realistic')[2],
       read(NEO, 'Euler', 'Beta57 (RES4LYF)')[2]],
      [['dpmpp_2m_sde_heun'], ['Euler Ancestral CFG++'], ['Flux Realistic'], ['Beta57 (RES4LYF)']])
check('    and the label Neo shows is its own under either setting (guard)',
      [read(NEO, 'DPM++ 2s a RF'), read(FORBIDDEN, 'Flux Realistic')],
      [['DPM++ 2s a RF', None, []], ['Flux Realistic', None, []]])
OWN = (ORIGINAL[0] + [('Heun by an extension', ['dpmpp_2m_sde_heun'])], ORIGINAL[1])
check('    and a name a sampler of Forge\'s own has is that one\'s, not the exact match\'s (guard)',
      read(OWN, 'dpmpp_2m_sde_heun')[0], 'Heun by an extension')
OWN = (NEO[0], NEO[1] + [('Own uniform', ['ddim_uniform'])])
check('    nor a schedule type\'s, which is found by that name', read(OWN, 'Euler', 'ddim_uniform')[1], 'Own uniform')
check('507.3 names that are close to one of Neo\'s, and not the same, are missing (guard)',
      [read(EXTRA, n)[2] for n in ('gradient_estimation_cfg_pp', 'linear/euler', 'dpmpp_2s_ancestral', 'multistep/dpmpp_2m')],
      [['gradient_estimation_cfg_pp'], ['linear/euler'], ['dpmpp_2s_ancestral'], ['multistep/dpmpp_2m']])


def card(lists, meta):
    """The sampler and schedule type on an image's card."""
    restore = forge_names.install(forge_host, lists)
    try:
        image = send.stamp_readings([{'meta': meta}])[0]
        return [image['mm_sampler'], image['mm_scheduler']]
    finally:
        restore()


check('507.4 an image\'s Schedule type, matched as its scheduler is: karras is Karras on its card',
      card(NEO, {'sampler': 'Euler', 'Schedule type': 'karras'}), ['Euler', 'Karras'])
check('    an exact match on its card', card(NEO, {'sampler': 'Euler Ancestral CFG++', 'scheduler': 'ddim_uniform'}), ['Euler a CFG++', 'DDIM'])
restore = forge_names.install(forge_host, NEO)
plan = send.civitai_settings(type('Db', (), {'filled_records': lambda self, ids: [
    {'meta': {**IMAGE, 'sampler': 'Euler Ancestral CFG++', 'scheduler': 'ddim_uniform'}, 'width': 832, 'height': 1216}]})(), {'image': 1})
restore()
check('    and in what its Send pastes and sets',
      ['Sampler: Euler a CFG++, Schedule type: DDIM,' in settings(plan['text']), plan['scheduler']], [True, 'DDIM'])
check('    one listed as the image writes it stays, where another differs by a sign alone (guard)',
      card((NEO[0], [('Beta', ['beta']), ('Beta+', ['beta_plus'])]), {'sampler': 'Euler', 'Schedule type': 'Beta+'}), ['Euler', 'Beta+'])
check('    and one this WebUI lacks, as written (guard)', card(NEO, {'sampler': 'Euler', 'Schedule type': 'my_own'}), ['Euler', 'my_own'])
check('507.6 a schedule type this WebUI lacks at the end of a sampler\'s name: the sampler found, the other named missing',
      read(NEO, 'er_sde_beta57'), ['ER SDE', 'beta57', ['beta57']])
ENDINGS = ('ddim_uniform', 'linear_quadratic', 'kl_optimal', 'beta57', 'bong_tangent', 'FlowMatchEulerDiscreteScheduler',
           'MOSS Shift Scheduler', 'beta_1_1', 'capitanZiT', 'ays_30+', 'sigmoid_offset')
for ending in ENDINGS:
    check('    a known one, the sampler missing too: ' + ending,
          read(([('Euler', ['euler'])], [('Karras', ['karras']), ('Beta', ['beta'])]), 'my one_' + ending), ['my one', ending, ['my one', ending]])
check('    an add-on\'s, after a sampler this WebUI has: only the schedule type is missing',
      [read(NEO, n) for n in ('euler_capitanZiT', 'res_multistep_MOSS Shift Scheduler', 'Euler a sigmoid_offset')],
      [['Euler', 'capitanZiT', ['capitanZiT']], ['Res Multistep', 'MOSS Shift Scheduler', ['MOSS Shift Scheduler']],
       ['Euler a', 'sigmoid_offset', ['sigmoid_offset']]])
check('    one an extension brings here is that one, and nothing is missing (guard)',
      read((NEO[0], NEO[1] + [('FlowMatchEulerDiscreteScheduler', ['flow_match_euler_discrete'])]), 'Euler_FlowMatchEulerDiscreteScheduler'),
      ['Euler', 'FlowMatchEulerDiscreteScheduler', []])
check('    a sampler whose name ends in custom is whole (guard)',
      read(NEO, 'my_sharp_custom')[1:], [None, ['my_sharp_custom']])
check('507.7 Euler a_ddim_uniform is Euler a and DDIM, not Uniform', read(NEO, 'Euler a_ddim_uniform'), ['Euler a', 'DDIM', []])
check('    nor after a sampler this WebUI lacks', read(NEO, 'heunpp2_ddim_uniform'), ['heunpp2', 'DDIM', ['heunpp2']])
check('507.8 DPM++ 2M Karras beside a Schedule type is DPM++ 2M, and nothing is missing',
      read(NEO, 'DPM++ 2M Karras', 'Karras'), ['DPM++ 2M', 'Karras', []])
check('    the Schedule type given is the one kept', read(NEO, 'DPM++ 2M Karras', 'Beta'), ['DPM++ 2M', 'Beta', []])
check('    Automatic is none given: the name\'s own is used, as Forge\'s paste does',
      read(NEO, 'DPM++ SDE Karras', 'Automatic'), ['DPM++ SDE', 'Karras', []])
check('    a sampler this WebUI lacks is named without the ending',
      read(NEO, 'DPM2 a Karras', 'Karras'), ['DPM2 a', 'Karras', ['DPM2 a']])
check('507.9 the longest schedule type comes off (guard)',
      [read(NEO, 'heunpp2_sgm_uniform')[:2], read(NEO, 'DPM++ 2M_sgm_uniform')[:2]], [['heunpp2', 'SGM Uniform'], ['DPM++ 2M', 'SGM Uniform']])
check('    a schedule type by another of its names; the first of two that share one, as Forge reads it',
      read((NEO[0], [('First', ['one name']), ('Second', ['one name'])]), 'my own_one_name'), ['my own', 'First', ['my own']])
check('    a schedule type with no sampler before it is read, and named whole (guard)',
      read(NEO, '_simple'), ['', 'Simple', ['_simple']])
check('    and nothing that is no schedule type does (guard)',
      [read(NEO, n)[:2] for n in ('some_new_sampler', 'my own one')], [['some new sampler', None], ['my own one', None]])

check('    nor a known one with no sampler before it, nor a schedule type beside another (guard)',
      [read(NEO, '_beta57')[2], read(NEO, '_simple', 'Karras')], [['_beta57'], ['_simple', 'Karras', ['_simple']]])
check('    a sampler whose own label ends in a schedule type is that one (guard)',
      send.sampler_and_scheduler({'sampler': 'My Karras', 'Schedule type': 'Automatic'}, ['My', 'My Karras'], ['Karras', 'Simple']),
      {'sampler': 'My Karras', 'scheduler': 'Automatic'})
check('    and with Forge\'s lists unread nothing comes off (guard)',
      send.split_sampler('er_sde_beta57', [], []), {'sampler': 'er sde beta57', 'scheduler': None})
began = time.perf_counter()
read(NEO, 'a ' * 10000 + 'b')
check('    a name of 10,000 words is read in no time: the text is an uploader\'s (guard)', time.perf_counter() - began < 0.5)

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
