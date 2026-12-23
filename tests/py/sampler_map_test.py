"""
What Send puts in a generation's own text for a sampler or schedule type it
names in another tool's way (#507): the last step of `send.settings`.

A Civitai image's text is built with this WebUI's names (send_text_test's
507); a generation's own is as the WebUI that made it wrote it, and Forge's
paste reads it by Forge's own names alone. So a name this WebUI has under
another is written in its place, and every other byte of the text stays.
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

import forge_names                                       # noqa: E402
from model_manager import forge_host, send               # noqa: E402
from model_manager.scheduler import load                 # noqa: E402

# Forge's reader of a settings line, with what each WebUI's fills in.
here = [None]                                            # the lists of the WebUI a check runs in
load.parse_generation_parameters = lambda text: forge_names.parsed(text, here[0])

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


class Db(object):
    """One generation, its infotext as its WebUI wrote it."""

    def __init__(self, infotext, meta):
        self.image = {'id': 1, 'infotext': infotext, 'meta': meta}

    def get_generation(self, generation_id):
        return {'id': generation_id, 'mode': 'txt2img', 'inputs': None, 'infotext': None, 'images': [self.image]}


PROMPT = 'a lighthouse, Sampler: none\nNegative prompt: blurry\n'
LINE = 'Steps: 20, %sCFG scale: 7,  Seed: 1, Size: 512x512, Note: "a, b", Version: neo'
SWITCH = ', ADetailer enable: False'                     # what every Send adds to a text that names no ADetailer (#311)
KEYS = (('Sampler', 'sampler'), ('Schedule type', 'Schedule type'))


def sent(lists, written, usual=None):
    """The answer for a generation whose settings line holds `written`, by a WebUI with these lists."""
    fields = dict(f.split(': ', 1) for f in written.split(', '))
    db = Db(PROMPT + LINE % (written + ', '), {'prompt': 'a lighthouse', **{m: fields[k] for k, m in KEYS if k in fields}})
    restore, here[0] = forge_names.install(forge_host, lists), lists
    try:
        found = send.settings(db, {'kind': 'generation', 'generation': 1, 'image': 1}, usual=usual)
        return found, [m['name'] for m in load.unavailable('txt2img', found['text'], {})]
    finally:
        restore()


def shown(lists, written, usual=None):
    """What replaced `written`, the schedule type set after the paste, and what the notice names; the
    whole text where any other byte of it changed."""
    found, missing = sent(lists, written, usual)
    before, after = (PROMPT + LINE + SWITCH).split('%s')
    text = found['text']
    ends = text.startswith(before) and text.endswith(after)
    return [text[len(before):-len(after) - 2] if ends else text, found['scheduler'], missing]


def boxes(lists, written, usual=None):
    """The sampler and schedule type the tab ends up with - Forge's paste of the text, then what
    Send sets after it - and what the notice names."""
    found, missing = sent(lists, written, usual)
    sampler, schedule_type = forge_names.pasted(forge_names.parsed(found['text'], lists), lists)
    values = [schedule_type]
    load.after_paste('txt2img', values, [Box([label for label, _ in lists[1]])], [], found['scheduler'], True)
    return [sampler, values[0], missing]


class Box(object):
    elem_id = 'txt2img_scheduler'

    def __init__(self, choices):
        self.choices = choices


NEO, EXTRA, ORIGINAL = forge_names.neo(), forge_names.neo(extra=True), forge_names.original()

check('5. RES4LYF\'s Beta57 is written as Beta 57, every other byte as it was',
      shown(EXTRA, 'Sampler: Euler, Schedule type: Beta57 (RES4LYF)'),
      ['Sampler: Euler, Schedule type: Beta 57', 'Beta 57', []])
check('   a sampler known by an exact match too',
      shown(NEO, 'Sampler: Euler Ancestral CFG++, Schedule type: Karras'),
      ['Sampler: Euler a CFG++, Schedule type: Karras', 'Karras', []])
check('   both at once', shown(NEO, 'Sampler: Flux Realistic, Schedule type: ddim_uniform'),
      ['Sampler: DPM++ 2s a RF, Schedule type: DDIM', 'DDIM', []])
check('   the half that is here goes in, also where this WebUI lacks the other',
      shown(EXTRA, 'Sampler: DPM2 a, Schedule type: Beta57 (RES4LYF)'),
      ['Sampler: DPM2 a, Schedule type: Beta 57', 'Beta 57', ['DPM2 a']])
for written in ('Sampler: Euler, Schedule type: Karras', 'Sampler: DPM++ 2M Karras, Schedule type: Karras',
                'Sampler: Euler, Schedule type: karras', 'Sampler: DPM2 a Karras, Schedule type: Simple',
                'Sampler: DPM2 a Karras', 'Sampler: DPM2 a, Schedule type: Karras', 'Sampler: Euler, Schedule type: my_own',
                'Sampler: Euler, Schedule type: Automatic', 'Sampler: Undefined'):
    check('   a line this WebUI reads, or finds nothing more in, stays as it was (guard): ' + written,
          shown(NEO, written)[0], written)
check('   and its missing names are named (guard)',
      [shown(NEO, 'Sampler: DPM2 a, Schedule type: Karras')[2], shown(NEO, 'Sampler: Euler, Schedule type: my_own')[2]],
      [['DPM2 a'], ['my_own']])
check('8. DPM++ 2M Karras beside a Schedule type: this WebUI has it, and the notice names nothing',
      shown(NEO, 'Sampler: DPM++ 2M Karras, Schedule type: Karras')[2], [])

# A name that holds both is written as two fields: at the line's end where it has no Schedule type.
AT_END = PROMPT + LINE + SWITCH + ', Schedule type: %s'
found, missing = sent(NEO, 'Sampler: er_sde_beta57')
check('6. er_sde_beta57: ER SDE goes in, and beta57 is named missing',
      [found['text'], missing], [AT_END % ('Sampler: ER SDE, ', 'beta57'), ['beta57']])
found, missing = sent(NEO, 'Sampler: DPM2 a_ddim_uniform')
check('7. a schedule type known by an exact match at the end of a sampler this WebUI lacks: DDIM goes in',
      [found['text'], found['scheduler'], missing], [AT_END % ('Sampler: DPM2 a, ', 'DDIM'), 'DDIM', ['DPM2 a']])

# What the tab ends up with, by Forge's own reading of the text: a name joined
# by `_`, or ComfyUI's, is one Forge's paste does not read, whatever stands beside it.
for lists, written, want in (
        (NEO, 'Sampler: er_sde_sgm_uniform', ['ER SDE', 'SGM Uniform', []]),
        (NEO, 'Sampler: euler_ancestral_karras', ['Euler a', 'Karras', []]),
        (NEO, 'Sampler: euler_ancestral_karras, Schedule type: Karras', ['Euler a', 'Karras', []]),
        (NEO, 'Sampler: er_sde_beta57, Schedule type: Beta', ['ER SDE', 'Beta', []]),
        (EXTRA, 'Sampler: er_sde_beta57', ['ER SDE', 'Beta 57', []]),
        (NEO, 'Sampler: er_sde_beta57', ['ER SDE', 'Automatic', ['beta57']]),
        (ORIGINAL, 'Sampler: heunpp2_karras, Schedule type: Karras', ['HeunPP2', 'Karras', []]),
        (NEO, 'Sampler: euler_ancestral, Schedule type: Beta', ['Euler a', 'Beta', []]),
        (NEO, 'Sampler: heunpp2_beta57', ['DPM++ 2M', 'Automatic', ['heunpp2', 'beta57']]),
        (NEO, 'Sampler: _beta57', ['DPM++ 2M', 'Automatic', ['_beta57']]),
        (NEO, 'Sampler: _simple', ['DPM++ 2M', 'Simple', ['_simple']]),
        (NEO, 'Sampler: _simple, Schedule type: Karras', ['DPM++ 2M', 'Karras', ['_simple']]),
        (NEO, 'Sampler: DPM++ 2M Karras', ['DPM++ 2M', 'Karras', []]),
        (NEO, 'Sampler: Euler, Schedule type: my_own', ['Euler', 'Automatic', ['my_own']])):
    check('   the tab ends up with: %s, in %s' % (written, 'the original' if lists is ORIGINAL else 'Neo'), boxes(lists, written), want)
check('   the usual sampler alone, the schedule type in the replaced name not here: Automatic, not what was on screen',
      boxes(NEO, 'Sampler: er_sde_beta57', {'sampler': 'UniPC'})[:2], ['UniPC', 'Automatic'])
check('   a missing sampler whose name holds both is written as the image writes it',
      sent(NEO, 'Sampler: my_one_ddim_uniform')[0]['text'], AT_END % ('Sampler: my_one, ', 'DDIM'))
check('   the scheduler field Send passes on is read too',
      sent(NEO, 'Sampler: Euler, scheduler: ddim_uniform')[0]['text'], AT_END % ('Sampler: Euler, scheduler: ddim_uniform, ', 'DDIM'))
TWICE = 'x\nSteps: 2, Sampler: Flux Realistic, Seed: 1, Sampler: Euler'
restore = forge_names.install(forge_host, NEO)
check('   Sampler given twice: the last, as Forge reads it (guard)',
      send.settings(Db(TWICE, {}), {'kind': 'generation', 'generation': 1, 'image': 1})['text'], TWICE + SWITCH)
restore()

usual = {'sampler': 'UniPC', 'schedule_type': 'Simple'}
check('   the pick\'s usual settings, in the line already, stay (guard)',
      shown(EXTRA, 'Sampler: Flux Realistic, Schedule type: Beta57 (RES4LYF)', usual),
      ['Sampler: UniPC, Schedule type: Simple', 'Simple', []])
restore = forge_names.install(forge_host, NEO)
check('   a text with no settings line stays, and its answer (guard)',
      send.with_names_here({'text': 'only a prompt', 'scheduler': 'Automatic'}) if hasattr(send, 'with_names_here')
      else {'text': 'only a prompt', 'scheduler': 'Automatic'}, {'text': 'only a prompt', 'scheduler': 'Automatic'})
restore()
restore = forge_names.install(forge_host, ([], []))
check('   with Forge\'s lists unread, the text goes as it is (guard)',
      send.settings(Db(PROMPT + LINE % 'Sampler: Flux Realistic, ', {}), {'kind': 'generation', 'generation': 1})['text'],
      PROMPT + LINE % 'Sampler: Flux Realistic, ' + SWITCH)
restore()

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
