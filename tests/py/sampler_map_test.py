"""
What Send puts in a generation's own text for a sampler or schedule type it
names in another tool's way (#507): the last step of `send.settings`; and the
person's stand-ins for names this WebUI has none of.

A Civitai image's text is built with this WebUI's names (send_text_test's
507); a generation's own is as the WebUI that made it wrote it, and Forge's
paste reads it by Forge's own names alone. So a name this WebUI has under
another is written in its place, and every other byte of the text stays.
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
# ------------------- the person's stand-ins for what this WebUI lacks (#507)
# The setting's text, as Forge holds it; and the samplers hidden in Forge's settings.
SETTING, real_setting = 'model_manager_send_stand_ins', forge_host.setting
chosen, hidden = [''], []
from modules import sd_samplers                          # noqa: E402
sd_samplers.samplers_hidden = ['LCM', 'Heun']
check('16. the samplers hidden in Forge\'s settings are read from Forge (guard)', forge_host.hidden_samplers(), ['LCM', 'Heun'])
del sd_samplers.samplers_hidden
try:
    got = forge_host.hidden_samplers()
except AttributeError as e:
    got = 'raised %s' % e
check('    none where Forge keeps no such list (guard)', got, [])
forge_host.setting = lambda key: chosen[0] if key == SETTING else real_setting(key)
forge_host.hidden_samplers = lambda: list(hidden)


def with_chosen(samplers, schedule_types=None, beside=None):
    """`beside`: the schedule type picked beside a sampler."""
    chosen[0] = json.dumps({'samplers': samplers, 'schedule_types': schedule_types or {}, **({'sampler_types': beside} if beside else {})})


def used(found):
    return [(u['name'], u['kind'], u['as'], *([u['with']] if u.get('with') else [])) for u in found.get('stand_ins') or []]


def rows_of(found):
    """The table's rows the notice's link opens with."""
    return [(r['name'], r['kind']) for r in found.get('rows') or []]


with_chosen({'DPM2 a': 'Euler a'})
A_FOR_2A = [('DPM2 a', 'sampler', 'Euler a')]
found, missing = sent(NEO, 'Sampler: DPM2 a, Schedule type: Karras')
check('10. a sampler this WebUI lacks, chosen for: your generation is sent with the stand-in, and the answer says so',
      [shown(NEO, 'Sampler: DPM2 a, Schedule type: Karras'), used(found)],
      [['Sampler: Euler a, Schedule type: Karras', 'Karras', []], A_FOR_2A])


class Civitai(object):
    def filled_records(self, ids):
        return [{'meta': {'prompt': 'a lighthouse', 'steps': 20, 'seed': 1, 'cfgScale': 7, **self.meta}, 'width': 512, 'height': 512}]


def civitai(lists, usual=None, **meta):
    db = Civitai()
    db.meta = meta
    restore = forge_names.install(forge_host, lists)
    other, send._other_model = send._other_model, lambda *a: False
    try:
        return send.settings(db, {'kind': 'civitai', 'image': 1}, usual=usual)
    finally:
        send._other_model = other
        restore()


found = civitai(NEO, sampler='dpm2_a', scheduler='karras')
check('    a Civitai image, its name in another spelling',
      ['Sampler: Euler a, Schedule type: Karras,' in found['text'], found['scheduler'], used(found)],
      [True, 'Karras', [('dpm2_a', 'sampler', 'Euler a')]])
db = Db(None, {'prompt': 'a lighthouse', 'sampler': 'DPM2 a', 'steps': 20, 'cfgScale': 7, 'seed': 1})
restore = forge_names.install(forge_host, NEO)
found = send.settings(db, {'kind': 'generation', 'generation': 1, 'image': 1})
restore()
check('    an image with its prompts alone', ['Sampler: Euler a' in found['text'], used(found)], [True, A_FOR_2A])
check('32. a sampler is chosen for by its whole name: DPM2 a\'s pick is not DPM2 a Karras\'s, whose row the link opens',
      [[used(f), rows_of(f), missing] for f, missing in [sent(NEO, 'Sampler: DPM2 a Karras')]], [[[], [('DPM2 a Karras', 'sampler')], ['DPM2 a']]])
with_chosen({'DPM2 a Karras': 'Euler a'})
found, missing = sent(NEO, 'Sampler: DPM2 a Karras')
check('12. chosen for: the schedule type at the end of the name is kept, and said with it',
      [found['text'], used(found), rows_of(found), missing],
      [AT_END % ('Sampler: Euler a, ', 'Karras'), [('DPM2 a Karras', 'sampler', 'Euler a', 'Karras')], [], []])
check('32. nor is its pick DPM2 a\'s', used(sent(NEO, 'Sampler: DPM2 a')[0]), [])
found = civitai(NEO, sampler='dpm2_a_karras')
check('    a Civitai image: by the name as it gives it, though its text is built with the two apart',
      ['Sampler: Euler a, Schedule type: Karras,' in found['text'], used(found)], [True, [('dpm2_a_karras', 'sampler', 'Euler a', 'Karras')]])
db = Db(None, {'prompt': 'a lighthouse', 'sampler': 'DPM2 a Karras', 'steps': 20, 'cfgScale': 7, 'seed': 1})
restore = forge_names.install(forge_host, NEO)
found = send.settings(db, {'kind': 'generation', 'generation': 1, 'image': 1})
restore()
check('    an image with its prompts alone, the same', used(found), [('DPM2 a Karras', 'sampler', 'Euler a', 'Karras')])

# A name that holds a sampler of yours, and a schedule type this WebUI lacks: the sampler is filled in.
HOLDS = 'er_sde_beta57'
chosen[0] = ''
for found in (civitai(NEO, sampler=HOLDS), sent(NEO, 'Sampler: ' + HOLDS)[0]):
    check('33. nothing chosen: its sampler is used, and the link opens the row of the whole name',
          ['Sampler: ER SDE, ' in found['text'], used(found), rows_of(found)], [True, [], [(HOLDS, 'sampler')]])
with_chosen({}, {'beta57': 'Beta'})
found = civitai(NEO, sampler=HOLDS)
check('    the other list\'s beta57 is for images that give it in a field of its own, not for this name',
      [found['scheduler'], used(found), rows_of(found)], ['beta57', [], [(HOLDS, 'sampler')]])
with_chosen({}, beside={HOLDS: 'Beta'})
for found in (civitai(NEO, sampler=HOLDS), sent(NEO, 'Sampler: ' + HOLDS)[0]):
    check('    a schedule type picked beside it: in the text, set after the paste, and said with the sampler',
          ['Schedule type: Beta' in found['text'], 'Sampler: ER SDE, ' in found['text'], found['scheduler'], used(found), rows_of(found)],
          [True, True, 'Beta', [(HOLDS, 'sampler', 'ER SDE', 'Beta')], []])
with_chosen({HOLDS: 'Euler a'})
found, missing = sent(NEO, 'Sampler: ' + HOLDS)
check('    another sampler picked for it: that one, the schedule type still missing',
      ['Sampler: Euler a, ' in found['text'], used(found), rows_of(found), missing],
      [True, [(HOLDS, 'sampler', 'Euler a')], [(HOLDS, 'sampler')], ['beta57']])
with_chosen({HOLDS: ''})
with_chosen({HOLDS: ''}, beside={HOLDS: 'Beta'})
check('    edited to nothing by hand: its sampler is still this WebUI\'s, with the schedule type beside it',
      [[f['scheduler'], 'Sampler: ER SDE, ' in f['text']] for f in [civitai(NEO, sampler=HOLDS)]], [['Beta', True]])
check('    a schedule type missing in a field of its own: the link opens its row in the other list',
      [rows_of(f) for f in (sent(NEO, 'Sampler: Euler, Schedule type: my_own')[0], civitai(NEO, sampler='Euler', scheduler='my_own'))],
      [[('my_own', 'schedule type')]] * 2)

# The schedule type beside a sampler: used last, where the image comes to none.
with_chosen({'DPM2 a': 'Euler a'}, {'chosen_for': 'Simple'}, {'DPM2 a': 'Beta'})
BESIDE = [('DPM2 a', 'sampler', 'Euler a', 'Beta')]
for line, want in (
        ('', ['Euler a', 'Beta', BESIDE]),
        (', Schedule type: Automatic', ['Euler a', 'Beta', BESIDE]),
        (', Schedule type: Karras', ['Euler a', 'Karras', A_FOR_2A]),
        (', Schedule type: karras', ['Euler a', 'Karras', A_FOR_2A]),
        (', scheduler: sgm_uniform', ['Euler a', 'SGM Uniform', A_FOR_2A]),
        (', Schedule type: ddim_uniform', ['Euler a', 'DDIM', A_FOR_2A]),
        (', Schedule type: my_own', ['Euler a', 'Beta', A_FOR_2A + [('my_own', 'schedule type', 'Beta')]]),
        (', scheduler: my_own', ['Euler a', 'Beta', A_FOR_2A + [('my_own', 'schedule type', 'Beta')]]),
        (', Schedule type: chosen_for', ['Euler a', 'Simple', A_FOR_2A + [('chosen_for', 'schedule type', 'Simple')]])):
    got = boxes(NEO, 'Sampler: DPM2 a' + line)
    check('34. the schedule type beside a sampler, where the image gives %s' % (line[2:] or 'none'),
          [*got[:2], used(sent(NEO, 'Sampler: DPM2 a' + line)[0]), got[2]], want + [[]])
check('    a Civitai image: its own, and none', [[f['scheduler'], used(f)] for f in (civitai(NEO, sampler='DPM2 a', scheduler='karras'), civitai(NEO, sampler='DPM2 a'))],
      [['Karras', A_FOR_2A], ['Beta', BESIDE]])
check('    the usual settings gave one: not over theirs, and Automatic is none given',
      [[f['scheduler'], used(f)] for f in (sent(NEO, 'Sampler: DPM2 a', {'schedule_type': 'Automatic'})[0], sent(NEO, 'Sampler: DPM2 a', {'schedule_type': 'Karras'})[0],
                                           civitai(NEO, {'schedule_type': 'Automatic'}, sampler='DPM2 a'))],
      [['Beta', BESIDE], ['Karras', A_FOR_2A], ['Beta', BESIDE]])
with_chosen({'euler_capitanZiT': 'Heun'})


def picked_line(found):
    fields = send.image_text.line_params(found['text'], send.RE_PARAM)
    return [fields.get('Sampler'), fields.get('Schedule type')]


HEUN = [('euler_capitanZiT', 'sampler', 'Heun')]
check('34. a name that holds one of your samplers, another chosen for it: the one chosen, from a generation and from Civitai',
      [[picked_line(f), used(f)] for f in (sent(NEO, 'Sampler: euler_capitanZiT')[0], civitai(NEO, sampler='euler_capitanZiT'),
                                           civitai(NEO, sampler='euler_capitanZiT', scheduler='karras'))],
      [[['Heun', 'capitanZiT'], HEUN], [['Heun', 'capitanZiT'], HEUN], [['Heun', 'Karras'], HEUN]])
with_chosen({'DPM2 a Karras': 'Heun'})
found = civitai(NEO, {'schedule_type': 'Simple'}, sampler='dpm2_a_karras')
check('    a usual schedule type alone: the sampler is still looked up by its whole name, and nothing internal is answered',
      ['Sampler: Heun, ' in found['text'], found['scheduler'], used(found), 'given' in found], [True, 'Simple', [('dpm2_a_karras', 'sampler', 'Heun')], False])
with_chosen({'DPM2 a': 'Euler a'}, {'chosen_for': 'Simple'}, {'DPM2 a': 'Beta'})
check('    the usual sampler this one, no schedule type with it: beside it', [[f['scheduler'], used(f)] for f in (
      sent(NEO, 'Sampler: Euler', {'sampler': 'DPM2 a'})[0], civitai(NEO, {'sampler': 'DPM2 a'}, sampler='Euler'))], [['Beta', BESIDE]] * 2)
with_chosen({'DPM2 a Karras': 'Euler a'}, beside={'DPM2 a Karras': 'Beta'})
check('    never over the one its name ends in', [boxes(NEO, 'Sampler: DPM2 a Karras')[:2], civitai(NEO, sampler='dpm2_a_karras')['scheduler']], [['Euler a', 'Karras'], 'Karras'])
with_chosen({}, beside={'DPM2 a': 'Beta', 'Flux Realistic': 'Beta', 'Euler': 'Beta'})
found, missing = sent(NEO, 'Sampler: DPM2 a')
check('    nor with no sampler to go with', [found['scheduler'], used(found), missing, rows_of(found)], ['Automatic', [], ['DPM2 a'], [('DPM2 a', 'sampler')]])
check('    beside an exact match: used', [[f['scheduler'], used(f)] for f in [sent(NEO, 'Sampler: Flux Realistic')[0]]],
      [['Beta', [('Flux Realistic', 'sampler', 'DPM++ 2s a RF', 'Beta')]]])
check('    beside a sampler this WebUI has: not (guard)', [[f['scheduler'], used(f)] for f in [sent(NEO, 'Sampler: Euler')[0]]], [['Automatic', []]])
with_chosen({'DPM2 a': 'Euler a'}, beside={'DPM2 a': 'No such type'})
check('    one gone from this WebUI: not', [[f['scheduler'], used(f)] for f in [sent(NEO, 'Sampler: DPM2 a')[0]]], [['Automatic', A_FOR_2A]])

# An exact match inside a longer name is that name's own, whatever its short name was chosen.
with_chosen({'Flux Realistic': 'Heun'}, {'ddim_uniform': 'Karras'})
check('35. Flux Realistic and ddim_uniform chosen otherwise: names that hold them are still matched, as their rows show',
      [boxes(NEO, 'Sampler: ' + name)[:2] for name in ('Flux Realistic_beta', 'Euler a_ddim_uniform')], [['DPM++ 2s a RF', 'Beta'], ['Euler a', 'DDIM']])
with_chosen({'DPM2 a': 'Euler a'}, {'beta57': 'Beta'})
check('    both at once', used(sent(NEO, 'Sampler: DPM2 a, Schedule type: beta57')[0]), A_FOR_2A + [('beta57', 'schedule type', 'Beta')])
found, _ = sent(NEO, 'Sampler: DPM2 a, Schedule type: Karras', {'sampler': 'UniPC', 'schedule_type': 'Simple'})
check('13. the usual settings replaced the sampler: no stand-in is named (guard)',
      ['Sampler: UniPC, Schedule type: Simple,' in found['text'], used(found)], [True, []])
with_chosen({'Euler': 'UniPC', 'k_euler': 'UniPC'}, {'karras': 'Simple'})
check('14. a name this WebUI has is its own, whatever is chosen for it (guard)',
      [shown(NEO, 'Sampler: Euler, Schedule type: karras')[0], used(sent(NEO, 'Sampler: Euler, Schedule type: karras')[0])],
      ['Sampler: Euler, Schedule type: karras', []])
with_chosen({'euler_ancestral': 'UniPC', 'k_dpmpp_2m': 'UniPC'}, {'sgm_uniform': 'Simple'})
check('    nor is one of Forge\'s other names for it (guard)',
      [[shown(NEO, line)[0], used(sent(NEO, line)[0])] for line in
       ('Sampler: euler_ancestral, Schedule type: sgm_uniform', 'Sampler: dpmpp_2m, Schedule type: Karras')],
      [['Sampler: Euler a, Schedule type: SGM Uniform', []], ['Sampler: DPM++ 2M, Schedule type: Karras', []]])
# A name with a comma, a colon or a line's quotes is quoted in the text, as Forge quotes one.
COMMA = 'my mix, v2: one'
with_chosen({COMMA: 'Euler a'}, {'two, stage': 'Beta'})
found, missing = sent(NEO, 'Sampler: "%s", Schedule type: Karras' % COMMA)
check('10. a sampler with a comma and a colon in its name, chosen for: the stand-in, and said under its own name',
      ['Sampler: Euler a, Schedule type: Karras,' in found['text'], used(found), missing], [True, [(COMMA, 'sampler', 'Euler a')], []])
found = civitai(NEO, sampler=COMMA, scheduler='two, stage')
check('    a Civitai image, and its schedule type',
      ['Sampler: Euler a, ' in found['text'], found['scheduler'], used(found)],
      [True, 'Beta', [(COMMA, 'sampler', 'Euler a'), ('two, stage', 'schedule type', 'Beta')]])
chosen[0] = ''
check('    not chosen for: missing under that name, the text byte for byte as it was',
      shown(NEO, 'Sampler: "%s", Schedule type: Karras' % COMMA)[::2], ['Sampler: "%s", Schedule type: Karras' % COMMA, [COMMA]])
# ComfyUI's `scheduler` alone: Neo's parser writes Simple in beside it, the original Forge's Automatic.
check('24. a missing schedule type in the scheduler field alone is named, in both WebUIs',
      [sent(lists, 'Sampler: %s, scheduler: beta57' % name)[1] for lists in (NEO, ORIGINAL) for name in ('Euler', 'ipndm')],
      [['beta57'], ['ipndm', 'beta57']] * 2)
check('    one beside a schedule type of the text\'s own, Simple too, is not; nor is any where the text has none (guard)',
      [sent(NEO, line)[1] for line in ('Sampler: Euler, Schedule type: Simple, scheduler: beta57', 'Sampler: Euler', 'Sampler: Euler Karras')],
      [[], [], []])
with_chosen({}, {'beta57': 'Beta'})
found, missing = sent(NEO, 'Sampler: Euler, scheduler: beta57')
check('    chosen for: said once, as its stand-in (guard)', [found['scheduler'], used(found), missing],
      ['Beta', [('beta57', 'schedule type', 'Beta')], []])
with_chosen({'Flux Realistic': ''}, {'ddim_uniform': ''})
check('15. an exact match set to Not mapped is missing',
      shown(NEO, 'Sampler: Flux Realistic, Schedule type: ddim_uniform')[::2],
      ['Sampler: Flux Realistic, Schedule type: ddim_uniform', ['Flux Realistic', 'ddim_uniform']])
with_chosen({'Flux Realistic': 'Euler'}, {'ddim_uniform': 'Uniform'})
found, missing = sent(NEO, 'Sampler: Flux Realistic, Schedule type: ddim_uniform')
check('    set to another, that one is used, and said',
      ['Sampler: Euler, Schedule type: Uniform,' in found['text'], used(found), missing],
      [True, [('Flux Realistic', 'sampler', 'Euler'), ('ddim_uniform', 'schedule type', 'Uniform')], []])
for label, pick, hides in (('gone', 'RES4LYF deis_2m', []), ('hidden in Forge\'s settings', 'Euler', ['Euler'])):
    with_chosen({'Flux Realistic': pick, 'DPM2 a': pick}, {'ddim_uniform': 'No such type'})
    hidden[:] = hides
    check('16. a stand-in that is %s is not used: the exact match again, any other name missing (guard)' % label,
          [shown(NEO, 'Sampler: Flux Realistic, Schedule type: ddim_uniform'), shown(NEO, 'Sampler: DPM2 a, Schedule type: Karras')],
          [['Sampler: DPM++ 2s a RF, Schedule type: DDIM', 'DDIM', []], ['Sampler: DPM2 a, Schedule type: Karras', 'Karras', ['DPM2 a']]])
    hidden[:] = []
with_chosen({'heunpp2': 'Heun'})
check('17. chosen for heunpp2, used for heunpp2_gpu and HeunPP2',
      [used(sent(NEO, 'Sampler: ' + n)[0]) for n in ('heunpp2_gpu', 'HeunPP2')],
      [[('heunpp2_gpu', 'sampler', 'Heun')], [('HeunPP2', 'sampler', 'Heun')]])
with_chosen({'heunpp2_gpu': 'Heun'})
check('    and the other way round', used(sent(NEO, 'Sampler: heunpp2')[0]), [('heunpp2', 'sampler', 'Heun')])
with_chosen({}, {'beta57': 'Beta'})
found = civitai(NEO, sampler='Euler a Karras', scheduler='beta57')
check('18. a missing scheduler beside a schedule type of yours at the sampler\'s end: that one, no stand-in (guard)',
      [found['scheduler'], used(found)], ['Karras', []])
chosen[0] = ''
check('31. a name with a part before / is missing until it is chosen for (guard)',
      shown(NEO, 'Sampler: multistep/dpmpp_2m, Schedule type: Simple')[2], ['multistep/dpmpp_2m'])
with_chosen({'multistep/dpmpp_2m': 'DPM++ 2M'})
check('    then sent as that', used(sent(NEO, 'Sampler: multistep/dpmpp_2m')[0]), [('multistep/dpmpp_2m', 'sampler', 'DPM++ 2M')])
# What the settings' table is drawn from.
def choices(lists, *asked):
    restore = forge_names.install(forge_host, lists)
    try:
        return send.stand_in_choices(*asked) if hasattr(send, 'stand_in_choices') else {g: {} for g in ('samplers', 'schedule_types')}
    finally:
        restore()


def row(name, key, use=None, exact=False, type=None, ending=None):
    """A row of the samplers' list, as the page is given it."""
    return {'name': name, 'key': key, 'as': use, 'exact': exact, 'type': type, 'ending': ending}


with_chosen({'heunpp2_gpu': 'Gone sampler'}, {'ddim_uniform': ''})
hidden[:] = ['LCM']
got = choices(NEO)
check('21. offered: what the two boxes offer, in their order - a hidden sampler left out, and Automatic',
      [got['samplers'].get('offered'), got['schedule_types'].get('offered')],
      [[s[0] for s in NEO[0] if s[0] != 'LCM'], [s[0] for s in NEO[1] if s[0] != 'Automatic']])
hidden[:] = []
check('    the names known by an exact match, each with the one it is and the key its spellings share, one turned off too',
      [got['samplers'].get('exact'), got['schedule_types'].get('exact')],
      [[row('Flux Realistic', 'fluxrealistic', 'DPM++ 2s a RF', True), row('Euler Ancestral CFG++', 'eulerancestralcfg', 'Euler a CFG++', True)],
       [{'name': 'ddim_uniform', 'key': 'ddimuniform', 'as': 'DDIM', 'exact': True}]])
check('    the names chosen for, with their keys, the stand-in here or not',
      [got['samplers'].get('chosen'), got['schedule_types'].get('chosen')],
      [[row('heunpp2_gpu', 'heunpp2')], [{'name': 'ddim_uniform', 'key': 'ddimuniform', 'as': 'DDIM', 'exact': True}]])
with_chosen({'heunpp2': 'Heun'}, beside={'heunpp2': 'Beta', 'er_sde_beta57': 'Beta'})
check('    one with a schedule type alone chosen beside it too, each once',
      choices(NEO)['samplers'].get('chosen'), [row('heunpp2', 'heunpp2'), row('er_sde_beta57', 'ersdebeta57', 'ER SDE', ending='beta57')])
check('    by this WebUI\'s own lists: the original Forge\'s, and one that has the name itself',
      [[e['name'] for g in ('samplers', 'schedule_types') for e in choices(lists)[g].get('exact', [{'name': None}])]
       for lists in (ORIGINAL, (NEO[0], NEO[1] + [('DDIM Uniform', ['ddim_uniform'])]))],
      [['dpmpp_2m_sde_heun', 'ddim_uniform'], ['Flux Realistic', 'Euler Ancestral CFG++']])
# A notice's link, and the card.
def asked(lists, names):
    try:
        got = choices(lists, names)
    except TypeError:                                    # code before the link took names
        return None
    return [[(r['name'], r['key']) if isinstance(r, dict) else r for r in got[group].get('asked') or []] for group in ('samplers', 'schedule_types')]


LINK = [{'name': 'heunpp2_gpu', 'kind': 'sampler'}, {'name': 'beta57', 'kind': 'schedule type'}]
check('24. the names a notice\'s link opens the table for, each in its group with its key',
      asked(NEO, LINK), [[('heunpp2_gpu', 'heunpp2')], [('beta57', 'beta57')]])
check('    less one this WebUI has since: only a name it lacks can be chosen for',
      [asked(ORIGINAL, LINK), asked(EXTRA, LINK)], [[[], [('beta57', 'beta57')]], [[('heunpp2_gpu', 'heunpp2')], []]])
WHOLE = [{'name': n, 'kind': 'sampler'} for n in ('er_sde_beta57', 'DPM2 a Karras', 'DPM++ 2M Karras')]
check('    a sampler\'s name whole: the one whose schedule type alone is missing too, until this WebUI has it; never one it reads whole',
      [asked(NEO, WHOLE), asked(EXTRA, WHOLE)],
      [[[('er_sde_beta57', 'ersdebeta57'), ('DPM2 a Karras', 'dpm2akarras')], []], [[('DPM2 a Karras', 'dpm2akarras')], []]])
check('    and nothing that is no name of a kind the table holds',
      asked(NEO, ['x', 3, {'name': 'x'}, {'name': 'x', 'kind': 'Hires upscaler'}, {'name': 3, 'kind': 'sampler'}, {'name': ' ', 'kind': 'sampler'}]),
      [[], []])
check('    nor from what is no list', [asked(NEO, {'name': 'x', 'kind': 'sampler'}), asked(NEO, 'x'), asked(NEO, 3), asked(NEO, None)], [[[], []]] * 4)


def card(lists, meta, image=None):
    restore = forge_names.install(forge_host, lists)
    try:
        image = send.stamp_readings([{**(image or {}), 'meta': meta}])[0]
        return [image.get(k) for k in ('mm_sampler', 'mm_sampler_as', 'mm_scheduler', 'mm_scheduler_as')]
    finally:
        restore()


with_chosen({'DPM2 a': 'Euler a', 'ER SDE': 'Euler', 'Flux Realistic': 'Heun'}, {'beta57': 'Beta', 'ddim_uniform': 'Karras'})
check('25. a card whose sampler and schedule type have a stand-in: each beside its own name',
      card(NEO, {'sampler': 'dpm2_a', 'scheduler': 'beta57'}), ['dpm2_a', 'Euler a', 'beta57', 'Beta'])
check('    a name that holds both is looked up whole, as its Send does: neither pick is for it',
      card(NEO, {'sampler': 'dpm2_a_beta57'}), ['dpm2 a', None, 'beta57', None])
held, chosen[0] = chosen[0], ''
with_chosen({'dpm2_a_beta57': 'Euler a', 'DPM2 a Karras': 'Euler a', 'DPM2 a': 'Euler a', 'er_sde_beta57': 'Euler'},
            beside={'dpm2_a_beta57': 'Beta', 'DPM2 a Karras': 'Beta', 'DPM2 a': 'Beta', 'Euler_beta57': 'Simple'})
check('    chosen for whole: each half beside its stand-in', card(NEO, {'sampler': 'dpm2_a_beta57'}), ['dpm2_a', 'Euler a', 'beta57', 'Beta'])
check('    a schedule type of yours at its end: that one, not the one beside it', card(NEO, {'sampler': 'DPM2 a Karras'}), ['DPM2 a', 'Euler a', 'Karras', None])
check('    no schedule type given: the one beside it, in place of none', card(NEO, {'sampler': 'DPM2 a'}), ['DPM2 a', 'Euler a', None, 'Beta'])
check('    one of its own: that one', card(NEO, {'sampler': 'DPM2 a', 'Schedule type': 'Karras'}), ['DPM2 a', 'Euler a', 'Karras', None])
restore = forge_names.install(forge_host, NEO)
page = send.stamp_readings([{'meta': {'sampler': n}} for n in ('DPM2 a', 'Euler', 'DPM2 a')])
restore()
check('    several on a page: each its own', [(i['mm_sampler'], i.get('mm_sampler_as')) for i in page], [('DPM2 a', 'Euler a'), ('Euler', None), ('DPM2 a', 'Euler a')])
check('    a sampler of yours inside the name, another picked; and none picked, a schedule type beside it',
      [card(NEO, {'sampler': n}) for n in ('er_sde_beta57', 'euler_beta57')], [['ER SDE', 'Euler', 'beta57', None], ['Euler', None, 'beta57', 'Simple']])
chosen[0] = held
check('    the schedule type in a field of its own, under either name',
      [card(NEO, {'sampler': 'Euler', key: 'beta57'}) for key in ('Schedule type', 'scheduler')], [['Euler', None, 'beta57', 'Beta']] * 2)
check('    one this WebUI has: its own name, though a stand-in was chosen for it (guard)',
      card(NEO, {'sampler': 'er_sde', 'scheduler': 'karras'}), ['ER SDE', None, 'Karras', None])
check('    one with an exact match, chosen otherwise for: what was chosen',
      card(NEO, {'sampler': 'Flux Realistic', 'scheduler': 'ddim_uniform'}), ['Flux Realistic', 'Heun', 'ddim_uniform', 'Karras'])
check('    names that hold them, whatever the short ones were chosen: matched', [card(NEO, {'sampler': n}) for n in ('Flux Realistic_beta', 'Euler a_ddim_uniform')],
      [['DPM++ 2s a RF', None, 'Beta', None], ['Euler a', None, 'DDIM', None]])
check('    one with none (guard)', card(NEO, {'sampler': 'ipndm', 'Schedule type': 'my_own'}), ['ipndm', None, 'my_own', None])
check('    the same as its Send: a schedule type of yours at the sampler\'s end, a missing one beside it (guard)',
      card(NEO, {'sampler': 'Euler a Karras', 'scheduler': 'beta57'}), ['Euler a', None, 'Karras', None])
chosen[0] = ''
check('    an exact match, nothing chosen: your name for it alone (guard)',
      card(NEO, {'sampler': 'Flux Realistic', 'scheduler': 'ddim_uniform'}), ['DPM++ 2s a RF', None, 'DDIM', None])
check('    an image stamped before, its stand-in since taken back: its name alone',
      card(NEO, {'sampler': 'DPM2 a'}, {'mm_sampler_as': 'Euler a', 'mm_scheduler_as': 'Beta'}), ['DPM2 a', None, None, None])
for text in ('not json', '[]', '{"samplers": ["DPM2 a"]}', '{"samplers": {"DPM2 a": 1}}', '{"other": {}}', '{"samplers":' * 9000 + '1' + '}' * 9000):
    chosen[0] = text
    try:
        got = shown(NEO, 'Sampler: DPM2 a, Schedule type: Karras')[2]
    except Exception as e:                               # noqa: BLE001
        got = 'raised %s' % type(e).__name__
    check('19. a setting whose text is not of its shape is read as empty%s: %s' % ('' if len(text) > 99 else ' (guard)', text[:40]), got, ['DPM2 a'])
chosen[0] = ''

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
