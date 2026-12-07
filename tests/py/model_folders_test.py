"""
Model folders (#470): the roots a download of each type can be filed into,
and the root picked for a type.

A root is a folder the WebUI loads a type from, as Forge defines it: one its
options name, or the type's own folder under models, unless an option
replaced it (#195). Neo's --lora-dir always holds its default and is read
first, so every LoRA landed there whatever --lora-dirs gave. The original
Forge loads --ckpt-dir, --vae-dir and --text-encoder-dir beside its own
folders. Folders a setting names (ControlNet's) and the original Forge's other
upscaler folders are walked and loaded, never filed into: no type's roots.

What is checked: the roots of each type, where each came from, in both
WebUIs; with nothing picked every type goes where it always went (a guard:
it passes on the code before #470); a pick no longer among the type's roots
is ignored; a pick is followed.
"""
import json
import os
import shutil
import sys
from types import SimpleNamespace

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402

webui_stub.install()

from model_manager import model_dirs                    # noqa: E402

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


WORK = os.path.join(TESTS, 'work', 'model_folders')
shutil.rmtree(WORK, ignore_errors=True)
MODELS = os.path.join(WORK, 'webui', 'models')
SHARED = os.path.join(WORK, 'shared')
for folder in ('Lora', 'Stable-diffusion', 'VAE', 'ControlNet', 'ESRGAN'):
    os.makedirs(os.path.join(MODELS, folder))
LORAS_A, LORAS_B = os.path.join(SHARED, 'loras_a'), os.path.join(SHARED, 'loras_b')
CHECKPOINTS = os.path.join(SHARED, 'checkpoints')
for folder in (LORAS_A, LORAS_B, CHECKPOINTS):
    os.makedirs(folder)
own = lambda name: os.path.join(MODELS, name)          # noqa: E731

stored = {'value': ''}
model_dirs.setting = lambda key: stored['value'] if key == 'model_manager_model_folders' else None
model_dirs.forge_setting = lambda key: {'control_net_models_path': os.path.join(SHARED, 'cn_setting')}.get(key)


def pick(**targets):
    stored['value'] = json.dumps({'targets': targets}) if targets else ''


def neo(**options):
    """Neo's options: its singular ones carry their default when not given."""
    values = {'ckpt_dirs': [], 'lora_dirs': [], 'vae_dirs': [], 'text_encoder_dirs': [], 'controlnet_dirs': [],
              'lora_dir': own('Lora'), 'controlnet_dir': own('ControlNet'),
              'esrgan_models_path': own('ESRGAN'), 'embeddings_dir': own('embeddings')}
    values.update(options)
    return SimpleNamespace(**values)


def original(**options):
    """The original Forge's: --ckpt-dir and the like are None when not given."""
    values = {'ckpt_dir': None, 'vae_dir': None, 'text_encoder_dir': None, 'controlnet_dir': None,
              'lora_dir': own('Lora'), 'hypernetwork_dir': own('hypernetworks'),
              'esrgan_models_path': own('ESRGAN'), 'embeddings_dir': os.path.join(WORK, 'webui', 'embeddings')}
    values.update(options)
    return SimpleNamespace(**values)


def as_neo(is_neo):
    model_dirs.is_neo = lambda: is_neo


def roots(kind, opts, is_neo):
    find = getattr(model_dirs, 'download_roots', None)
    return find(kind, opts, MODELS, is_neo) if find else 'no download_roots'


def goes(kind, opts):
    return model_dirs.download_dir(kind, opts, MODELS)


# ------------------------------------------------ nothing picked: as always
# A guard: these held before #470, and hold with nothing picked.
pick()
as_neo(True)
loras = neo(lora_dirs=[LORAS_A, LORAS_B])
check('Neo, nothing picked: a LoRA goes to --lora-dir, holding its default, whatever --lora-dirs gives',
      goes('LORA', loras), own('Lora'))
check('a checkpoint to the first --ckpt-dirs folder that exists',
      goes('Checkpoint', neo(ckpt_dirs=[os.path.join(SHARED, 'not there'), CHECKPOINTS])), CHECKPOINTS)
check('else the WebUI\'s own', goes('Checkpoint', neo()), own('Stable-diffusion'))
check('a ControlNet to --controlnet-dir\'s default', goes('Controlnet', neo(controlnet_dirs=[LORAS_A])),
      own('ControlNet'))
check('an unknown type to Other', goes('Nonsense', neo()), own('Other'))
as_neo(False)
check('the original Forge, nothing picked: a checkpoint to --ckpt-dir', goes('Checkpoint', original(ckpt_dir=CHECKPOINTS)),
      CHECKPOINTS)
check('a LoRA to --lora-dir', goes('LORA', original()), own('Lora'))

# ---------------------------------------------------------- each type's roots
as_neo(True)
check('#470: Neo\'s LoRA roots: --lora-dir with its default, then each --lora-dirs folder',
      roots('LORA', loras, True),
      [(own('Lora'), '--lora-dir (its default)'), (LORAS_A, '--lora-dirs'), (LORAS_B, '--lora-dirs')])
check('#470: LoCon and DoRA are LoRA\'s', (roots('LoCon', loras, True), roots('DoRA', loras, True)),
      (roots('LORA', loras, True), roots('LORA', loras, True)))
check('#470: a checkpoint\'s: each --ckpt-dirs folder, there or not, then the WebUI\'s own',
      roots('Checkpoint', neo(ckpt_dirs=[CHECKPOINTS, os.path.join(SHARED, 'away')]), True),
      [(CHECKPOINTS, '--ckpt-dirs'), (os.path.join(SHARED, 'away'), '--ckpt-dirs'),
       (own('Stable-diffusion'), "the WebUI's own")])
check('#470: a ControlNet\'s: not the folder its setting names, never filed into',
      roots('Controlnet', neo(), True), [(own('ControlNet'), '--controlnet-dir (its default)')])
check('#470: Neo given --esrgan-models-path: that folder alone, the own one replaced',
      roots('Upscaler', neo(esrgan_models_path=os.path.join(SHARED, 'upscalers')), True),
      [(os.path.join(SHARED, 'upscalers'), '--esrgan-models-path')])
check('#470: one folder named twice, in another spelling, is one root',
      roots('LORA', neo(lora_dirs=[LORAS_A, LORAS_A.upper() if os.name == 'nt' else LORAS_A]), True),
      [(own('Lora'), '--lora-dir (its default)'), (LORAS_A, '--lora-dirs')])
as_neo(False)
check('#470: the original Forge with --ckpt-dir: two checkpoint roots, as it loads both',
      roots('Checkpoint', original(ckpt_dir=CHECKPOINTS), False),
      [(CHECKPOINTS, '--ckpt-dir'), (own('Stable-diffusion'), "the WebUI's own")])
check('#470: and one LoRA root, --lora-dir replacing its own',
      roots('LORA', original(), False), [(own('Lora'), '--lora-dir (its default)')])
check('#470: its upscalers: its own ESRGAN folder, not the other architectures\' folders',
      roots('Upscaler', original(), False), [(own('ESRGAN'), '--esrgan-models-path (its default)')])
kinds = getattr(model_dirs, 'model_folder_kinds', None)
check('#470: every kind a download is filed under, in the table\'s order, LoRA named with its kinds',
      [(k['kind'], k['label']) for k in kinds(original(), MODELS, False)][:3] if kinds else 'no model_folder_kinds',
      [('Checkpoint', 'Checkpoint'), ('LORA', 'LoRA, LoCon, DoRA'), ('VAE', 'VAE')])

# ------------------------------------------------------------ the root picked
as_neo(True)
pick(LORA=LORAS_B)
check('#470: the second --lora-dirs folder picked: LoRAs go there', goes('LORA', loras), LORAS_B)
check('#470: and LoCon with them', goes('LoCon', loras), LORAS_B)
check('#470: other types as ever', goes('Checkpoint', neo()), own('Stable-diffusion'))
pick(LORA=LORAS_B.upper() if os.name == 'nt' else LORAS_B)
check('#470: a pick spelt another way is the same root', goes('LORA', loras), LORAS_B)
pick(LORA=os.path.join(SHARED, 'no longer given'))
check('#470: a pick the start file no longer gives: where it would go with none', goes('LORA', loras), own('Lora'))
stored['value'] = '{not json'
check('#470: a setting that does not read: as if nothing were picked', goes('LORA', loras), own('Lora'))
pick()

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
