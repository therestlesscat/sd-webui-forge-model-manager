"""
What the page and the server both write down, held equal (#86).

The page draws NSFW badges, the NSFW filter and the settings window before
any answer of the server's could come, so it keeps its own copy of the NSFW
levels and of the setting keys it reads; the server has the originals
(nsfw.py, forge_host.DEFAULTS). The copies were by hand, and in three places
for the level names - nsfw.mjs's ratings, its badge's own Blocked, and the
Model Manager's two tables. Now the page has one table of levels, in
nsfw.mjs, and what is checked: it is nsfw.py's, name for name; Unknown, the
work-safe ceiling and the levels one can rate are nsfw.py's; no other file of
the page names a level; and every setting key the page writes is one the
server has. So with the types that name a checkpoint in an image's resource
lists (#480): the page's isCheckpoint and the server's CHECKPOINT_TYPES are
the same three, and neither side compares a type with one of them by hand.
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402

webui_stub.install()

from model_manager import nsfw                           # noqa: E402
from model_manager.forge_host import DEFAULTS           # noqa: E402

# The page's files: from MM_ROOT when a check is shown failing on other code.
PAGE = os.path.join(os.environ.get('MM_ROOT') or ROOT, 'javascript')

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


def read(path):
    with open(path, encoding='utf-8') as f:
        text = f.read()
    return re.sub(r'/\*[\s\S]*?\*/', '', re.sub(r'(^|[^:])//[^\n]*', r'\1', text))


files = {}
for folder in (PAGE, os.path.join(PAGE, 'shared')):
    for name in sorted(os.listdir(folder)):
        if name.endswith('.mjs'):
            files[os.path.relpath(os.path.join(folder, name), PAGE).replace('\\', '/')] = read(os.path.join(folder, name))

# ------------------------------------------------------------- the levels
page = files['shared/nsfw.mjs']
table = re.search(r'export const NSFW_LEVELS = \[([\s\S]*?)\];', page)
levels = [(int(v), n) for v, n in re.findall(r"\[(\d+), '([^']+)'\]", table.group(1))] if table else []
check('the page has one table of levels: nsfw.py\'s, name for name', levels, sorted(nsfw.LEVEL_TO_NAME.items()))

def number(name):
    m = re.search(r'export const %s = (\d+);' % name, page)
    return int(m.group(1)) if m else None

check('Unknown is nsfw.py\'s', number('NSFW_UNKNOWN'), nsfw.UNKNOWN)
check('and the work-safe ceiling', number('NSFW_SFW_MAX'), nsfw.SFW_MAX)
rated = re.search(r'const USER_LEVELS = \[([\d, ]*)\];', page)
check('and the levels one can rate', [int(v) for v in rated.group(1).split(',')] if rated else None,
      list(nsfw.USER_LEVELS))

names = '|'.join(re.escape(n) for n in nsfw.LEVEL_TO_NAME.values() if n not in ('R', 'X', 'Unknown'))
check('no other file of the page names a level',
      sorted(f for f, text in files.items() if f != 'shared/nsfw.mjs' and re.search(r"'(%s)'" % names, text)), [])

# ------------------------------------------------------------ family names
# What a family a UI preset runs is called, one table on the server (#377):
# the settings window's presets, the Resources dialog's list and the chips'
# "made for SDXL". The chips kept three of their own (EMBEDDING_KINDS), the
# settings window ten in other spellings; the page now reads them from
# ui-options.
from model_manager.forge_modules import FAMILY_NAMES, MODULE_PRESETS   # noqa: E402
check('the settings window\'s presets are named from the one table',
      [label for _, label, _ in MODULE_PRESETS], [FAMILY_NAMES[preset] for preset, _, _ in MODULE_PRESETS])
family_words = '|'.join(re.escape(n) for n in FAMILY_NAMES.values())
check('no file of the page names a family: it reads them from ui-options',
      sorted(f for f, text in files.items() if re.search(r"'(%s)'" % family_words, text)), [])
webui_api = open(os.path.join(ROOT, 'model_manager', 'api', 'webui.py'), encoding='utf-8').read()
check('ui-options hands the table to the page', '"family_names": FAMILY_NAMES' in webui_api, True)

# ------------------------------------------------------------- module kinds
# Send's notices name a kind of VAE or text encoder; one the page has no name
# for would be shown by its code (#441).
import model_manager.file_identity as fi                              # noqa: E402
kinds = {*fi._EMBEDDINGS.values(), *fi._LATENT_CHANNELS.values(), *fi._WAN_LATENT_CHANNELS.values()}
names_at = files['shared/send.mjs']
named = dict(re.findall(r"(\w+): '([^']+)'", re.search(r'MODULE_KIND_NAMES = \{(.*?)\};', names_at, re.S).group(1)))
check('the page names every kind of module the server tells apart', sorted(kinds - set(named)), [])
check('each by its own name', sorted(n for n in named.values() if list(named.values()).count(n) > 1), [])
check('441. the four told apart since', [named.get(k) for k in ('qwen3vl_8b', 'qwen35_9b', 'vae_wan22', 'vae_qwen21')],
      ['Qwen3-VL 8B', 'Qwen3.5 9B', 'Wan 2.2 VAE', 'Qwen-Image 2.1 VAE'])

# ------------------------------------------------------------ checkpoint types
# An image's resource lists name its checkpoint by type: the Resources dialog
# and Send's reading test it with isCheckpoint (resources.mjs), the server
# with comfy_graph.CHECKPOINT_TYPES. Before #480 Send and the server each
# compared a type by hand, with fewer spellings than the dialog, and an image
# typing its checkpoint "diffusionmodel" was read by none of them.
from model_manager.comfy_graph import CHECKPOINT_TYPES               # noqa: E402
rule = re.search(r'const isCheckpoint = \(type\) => /\^\(([^)]*)\)\$/i', files['shared/resources.mjs'])
check('480. the page\'s isCheckpoint reads the server\'s CHECKPOINT_TYPES, type for type',
      sorted(rule.group(1).split('|')) if rule else None, sorted(CHECKPOINT_TYPES))
BY_HAND = re.compile(r'\btype\b[^\n]*?[!=]==?\s*[\'"](checkpoint|model)[\'"]', re.I)
by_hand = {name: open(os.path.join(ROOT, 'model_manager', name), encoding='utf-8').read()
           for name in ('send.py', 'comfy_graph.py')}
by_hand.update({name: files[name] for name in ('shared/resources.mjs', 'shared/send.mjs')})
check('480. and no file compares a resource\'s type with a checkpoint\'s by hand',
      sorted('%s: %s' % (name, m.group(0)) for name, text in by_hand.items() for m in BY_HAND.finditer(text)), [])
check('480. the lines it must not take for one are there to pass by',
      ["fileTypeOf(version, model) === 'Checkpoint'" in files['shared/send.mjs'],
       "kind === 'model'" in files['shared/send.mjs'], "{ type: 'Checkpoint'" in files['shared/resources.mjs']],
      [True, True, True])

# ------------------------------------------------------------ setting keys
# A DOM id shares the prefix; so does the start of the modules' keys, which
# the settings window adds a preset's name to.
NOT_KEYS = {'model_manager_app', 'model_manager_modules_'}
written = {m for text in files.values() for m in re.findall(r"['\"`](model_manager_[a-z0-9_]+)['\"`]", text)}
check('the page writes setting keys', len(written - NOT_KEYS) > 10, True)
check('and every one is a setting the server has', sorted(written - NOT_KEYS - set(DEFAULTS)), [])

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
