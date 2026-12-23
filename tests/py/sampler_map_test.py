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


def with_chosen(samplers, schedule_types=None):
    chosen[0] = json.dumps({'samplers': samplers, 'schedule_types': schedule_types or {}})


def used(found):
    return [(u['name'], u['kind'], u['as']) for u in found.get('stand_ins') or []]


with_chosen({'DPM2 a': 'Euler a'})
A_FOR_2A = [('DPM2 a', 'sampler', 'Euler a')]
found, missing = sent(NEO, 'Sampler: DPM2 a, Schedule type: Karras')
check('10. a sampler this WebUI lacks, chosen for: your generation is sent with the stand-in, and the answer says so',
      [shown(NEO, 'Sampler: DPM2 a, Schedule type: Karras'), used(found)],
      [['Sampler: Euler a, Schedule type: Karras', 'Karras', []], A_FOR_2A])


class Civitai(object):
    def filled_records(self, ids):
        return [{'meta': {'prompt': 'a lighthouse', 'steps': 20, 'seed': 1, 'cfgScale': 7, **self.meta}, 'width': 512, 'height': 512}]


def civitai(lists, **meta):
    db = Civitai()
    db.meta = meta
    restore = forge_names.install(forge_host, lists)
    other, send._other_model = send._other_model, lambda *a: False
    try:
        return send.settings(db, {'kind': 'civitai', 'image': 1})
    finally:
        send._other_model = other
        restore()


found = civitai(NEO, sampler='dpm2_a', scheduler='karras')
check('    a Civitai image, its name in another spelling',
      ['Sampler: Euler a, Schedule type: Karras,' in found['text'], found['scheduler'], used(found)],
      [True, 'Karras', [('dpm2 a', 'sampler', 'Euler a')]])
db = Db(None, {'prompt': 'a lighthouse', 'sampler': 'DPM2 a', 'steps': 20, 'cfgScale': 7, 'seed': 1})
restore = forge_names.install(forge_host, NEO)
found = send.settings(db, {'kind': 'generation', 'generation': 1, 'image': 1})
restore()
check('    an image with its prompts alone', ['Sampler: Euler a' in found['text'], used(found)], [True, A_FOR_2A])
found, missing = sent(NEO, 'Sampler: DPM2 a Karras')
check('12. the schedule type at the end of the name is kept',
      [found['text'], used(found), missing], [AT_END % ('Sampler: Euler a, ', 'Karras'), A_FOR_2A, []])
with_chosen({}, {'beta57': 'Beta'})
found = civitai(NEO, sampler='er_sde_beta57')
check('    a schedule type chosen for, at the end of a sampler this WebUI has: in the text, and set after the paste',
      ['Sampler: ER SDE, Schedule type: Beta,' in found['text'], found['scheduler'], used(found)],
      [True, 'Beta', [('beta57', 'schedule type', 'Beta')]])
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
check('    then sent as that', used(sent(NEO, 'Sampler: multistep/dpmpp_2m_simple')[0]), [('multistep/dpmpp_2m', 'sampler', 'DPM++ 2M')])
# What the settings' table is drawn from.
def choices(lists, *asked):
    restore = forge_names.install(forge_host, lists)
    try:
        return send.stand_in_choices(*asked) if hasattr(send, 'stand_in_choices') else {g: {} for g in ('samplers', 'schedule_types')}
    finally:
        restore()


with_chosen({'heunpp2_gpu': 'Gone sampler'}, {'ddim_uniform': ''})
hidden[:] = ['LCM']
got = choices(NEO)
check('21. offered: what the two boxes offer, in their order - a hidden sampler left out, and Automatic',
      [got['samplers'].get('offered'), got['schedule_types'].get('offered')],
      [[s[0] for s in NEO[0] if s[0] != 'LCM'], [s[0] for s in NEO[1] if s[0] != 'Automatic']])
hidden[:] = []
check('    the names known by an exact match, each with the one it is and the key its spellings share, one turned off too',
      [got['samplers'].get('exact'), got['schedule_types'].get('exact')],
      [[{'name': 'Flux Realistic', 'key': 'fluxrealistic', 'as': 'DPM++ 2s a RF'},
        {'name': 'Euler Ancestral CFG++', 'key': 'eulerancestralcfg', 'as': 'Euler a CFG++'}],
       [{'name': 'ddim_uniform', 'key': 'ddimuniform', 'as': 'DDIM'}]])
check('    the names chosen for, with their keys, the stand-in here or not',
      [got['samplers'].get('chosen'), got['schedule_types'].get('chosen')],
      [{'heunpp2_gpu': 'heunpp2'}, {'ddim_uniform': 'ddimuniform'}])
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
    return [got['samplers'].get('asked'), got['schedule_types'].get('asked')]


LINK = [{'name': 'heunpp2_gpu', 'kind': 'sampler'}, {'name': 'beta57', 'kind': 'schedule type'}]
check('24. the names a notice\'s link opens the table for, each in its group with its key',
      asked(NEO, LINK), [{'heunpp2_gpu': 'heunpp2'}, {'beta57': 'beta57'}])
check('    less one this WebUI has since: only a name it lacks can be chosen for',
      [asked(ORIGINAL, LINK), asked(EXTRA, LINK)], [[{}, {'beta57': 'beta57'}], [{'heunpp2_gpu': 'heunpp2'}, {}]])
check('    and nothing that is no name of a kind the table holds',
      asked(NEO, ['x', 3, {'name': 'x'}, {'name': 'x', 'kind': 'Hires upscaler'}, {'name': 3, 'kind': 'sampler'}, {'name': ' ', 'kind': 'sampler'}]),
      [{}, {}])
check('    nor from what is no list', [asked(NEO, {'name': 'x', 'kind': 'sampler'}), asked(NEO, 'x'), asked(NEO, 3), asked(NEO, None)], [[{}, {}]] * 4)


def card(lists, meta, image=None):
    restore = forge_names.install(forge_host, lists)
    try:
        image = send.stamp_readings([{**(image or {}), 'meta': meta}])[0]
        return [image.get(k) for k in ('mm_sampler', 'mm_sampler_as', 'mm_scheduler', 'mm_scheduler_as')]
    finally:
        restore()


with_chosen({'DPM2 a': 'Euler a', 'ER SDE': 'Euler', 'Flux Realistic': 'Heun'}, {'beta57': 'Beta', 'ddim_uniform': 'Karras'})
check('25. a card whose sampler and schedule type have a stand-in: each beside its own name',
      card(NEO, {'sampler': 'dpm2_a_beta57'}), ['dpm2_a', 'Euler a', 'beta57', 'Beta'])
check('    the schedule type in a field of its own, under either name',
      [card(NEO, {'sampler': 'Euler', key: 'beta57'}) for key in ('Schedule type', 'scheduler')], [['Euler', None, 'beta57', 'Beta']] * 2)
check('    one this WebUI has: its own name, though a stand-in was chosen for it (guard)',
      card(NEO, {'sampler': 'er_sde', 'scheduler': 'karras'}), ['ER SDE', None, 'Karras', None])
check('    one with an exact match, chosen otherwise for: what was chosen',
      card(NEO, {'sampler': 'Flux Realistic', 'scheduler': 'ddim_uniform'}), ['Flux Realistic', 'Heun', 'ddim_uniform', 'Karras'])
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
