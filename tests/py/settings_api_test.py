"""
The settings window's endpoints: what they say, and what a save does.

The window edits the WebUI's own settings, so the settings are registered here
exactly as the WebUI registers them - on_ui_settings() against an Options that
behaves as modules/options.py does: add_option, set() with its onchange, save()
to a file. What is checked:

- every Model Manager setting is described, from the WebUI's registry;
- the API key is never sent, only whether one is set;
- a save is all or nothing, checked against each setting's range and choices;
- it goes through opts.set(), so onchange runs (the NSFW settings restamp),
  and the settings file is written only when something changed.
"""
import json
import os
import re
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                       # noqa: E402

webui_stub.install()

try:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    import gradio                                       # noqa: F401
except ImportError:
    print('fastapi or gradio is not installed; run this with the WebUI\'s python')
    sys.exit(0)

from modules import shared                              # noqa: E402  (the stub's)

WORK = os.path.join(TESTS, 'work', 'settings_api')
os.makedirs(WORK, exist_ok=True)
CONFIG = os.path.join(WORK, 'config.json')
if os.path.exists(CONFIG):
    os.remove(CONFIG)

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


# ------------------------------------------------ the WebUI's options, as it has them
class OptionInfo(object):
    def __init__(self, default=None, label="", component=None, component_args=None,
                 onchange=None, section=None, refresh=None, comment_before='',
                 comment_after='', infotext=None, restrict_api=False, category_id=None):
        self.default = default
        self.label = label
        self.component = component
        self.component_args = component_args
        self.onchange = onchange
        self.section = section
        self.do_not_save = False
        self.comment_before = comment_before
        self.comment_after = comment_after

    def info(self, info):
        self.comment_after += "<span class='info'>(%s)</span>" % info
        return self


class OptionHTML(OptionInfo):
    def __init__(self, text):
        super().__init__(str(text).strip(), label='')
        self.do_not_save = True


class Options(object):
    typemap = {int: float}

    def __init__(self):
        object.__setattr__(self, 'data', {})
        object.__setattr__(self, 'data_labels', {})
        object.__setattr__(self, 'saves', 0)

    def __getattr__(self, key):
        if key in self.data:
            return self.data[key]
        if key in self.data_labels:
            return self.data_labels[key].default
        raise AttributeError(key)

    def __setattr__(self, key, value):
        self.data[key] = value

    def add_option(self, key, info):
        self.data_labels[key] = info
        if key not in self.data and not info.do_not_save:
            self.data[key] = info.default

    def set(self, key, value, is_api=False, run_callbacks=True):
        oldval = self.data.get(key, None)
        if oldval == value:
            return False
        option = self.data_labels[key]
        if option.do_not_save:
            return False
        self.data[key] = value
        if run_callbacks and option.onchange is not None:
            option.onchange()
        return True

    def save(self, filename):
        object.__setattr__(self, 'saves', self.saves + 1)
        with open(filename, 'w', encoding='utf8') as f:
            json.dump(self.data, f, indent=4)

    def same_type(self, x, y):
        if x is None or y is None:
            return True
        return self.typemap.get(type(x), type(x)) == self.typemap.get(type(y), type(y))


opts = Options()
shared.opts = opts
shared.OptionInfo = OptionInfo
shared.OptionHTML = OptionHTML
shared.config_filename = CONFIG
# A setting from elsewhere in the WebUI, which the window must not show.
opts.add_option('sd_model_checkpoint', OptionInfo('x', 'Checkpoint', section=('sd', 'Stable Diffusion')))

from model_manager.ui import settings as ui_settings     # noqa: E402

# Page sizes per tab (#230): saved as the one setting they were split from,
# and one of the new already saved - as a config.json from 0.59.7 with one
# setting moved after updating would be.
OLD_PAGES = 'model_manager_gallery_page_size'
PAGE_KEYS = ('model_manager_mm_images_per_page', 'model_manager_cb_images_per_page',
             'model_manager_mm_generations_per_page', 'model_manager_sync_images_per_version')
opts.data[OLD_PAGES] = 50
opts.data['model_manager_cb_images_per_page'] = 20

ui_settings.on_ui_settings()

# The restamp onchange starts, counted rather than run.
import model_manager.prompt_levels as prompt_levels      # noqa: E402

restamps = []
prompt_levels.start_in_background = lambda: restamps.append(1)

import model_manager.db.database as dbmod                # noqa: E402
import fixtures                                          # noqa: E402

db, _facts = fixtures.build(os.path.join(WORK, 'db'))
dbmod._db_instance = db

from model_manager.api import setup_api                  # noqa: E402

app = FastAPI()
setup_api(app)
client = TestClient(app)

KEY = 'model_manager_civitai_api_key'
SECRET = 'abcd-secret-1234'


def get():
    return client.get('/model-manager/settings').json()


def post(values):
    r = client.post('/model-manager/settings', json={'values': values})
    return r.status_code, r.json()


# ------------------------------------------------------------- what is described
# Each group is a section of its own (#320): model_manager_<group>.
# And the one the window alone draws, kept off Forge's page (#470).
from model_manager.settings_registry import all_settings as _all     # noqa: E402
WINDOW_ONLY = {s.key for s in _all() if not getattr(s, 'on_page', True)}
ours = [k for k, i in opts.data_labels.items()
        if ((i.section and str(i.section[0]).startswith('model_manager')) or k in WINDOW_ONLY) and not i.do_not_save]
answer = get()
check('it answers', answer.get('success'), True)
check('with every Model Manager setting, in the order they were registered', answer['order'], ours)
check('and nothing from the rest of the WebUI', 'sd_model_checkpoint' in answer['settings'], False)
check('nor the explanation, which is not a setting',
      'model_manager_modules_explanation' in answer['settings'], False)

s = answer['settings']
check('a slider is a number with its bounds',
      {k: s['model_manager_page_size'].get(k) for k in ('kind', 'minimum', 'maximum', 'step', 'value')},
      {'kind': 'number', 'minimum': 5, 'maximum': 50, 'step': 5, 'value': 20})
check('each tab\'s page size and the sync\'s is a slider from 5 to 200, in steps of 5 (#230)',
      [{k: s.get(key, {}).get(k) for k in ('kind', 'minimum', 'maximum', 'step')} for key in PAGE_KEYS],
      [{'kind': 'number', 'minimum': 5, 'maximum': 200, 'step': 5}] * 4)
check('the old setting saved at 50 is carried over, one new already saved keeps its own',
      [opts.data.get(key) for key in PAGE_KEYS], [50, 20, 50, 50])
check('and the old setting is gone: from the saved settings, and from the window',
      (OLD_PAGES in opts.data, OLD_PAGES in s), (False, False))
carry = getattr(ui_settings, 'carry_over_page_sizes', lambda data: None)
nothing_saved, new_saved = {}, {'model_manager_mm_images_per_page': 30}
carry(nothing_saved)
carry(new_saved)
check('nothing saved, nothing carried: each starts at its default; the new saved alone, nothing changes',
      (nothing_saved, new_saved), ({}, {'model_manager_mm_images_per_page': 30}))
check('a radio is a choice, with each choice\'s value',
      [s['model_manager_nsfw_detection']['kind'],
       [c[1] for c in s['model_manager_nsfw_detection']['choices']]],
      ['choice', ['model', 'words']])
# Sync images' level for images without infotext (#233) is a dropdown on the
# Settings page; the window drew it as a text box, taking any word.
check('a dropdown is a choice too, with each choice\'s value',
      [s['model_manager_image_sync_level']['kind'],
       [c[1] for c in s['model_manager_image_sync_level'].get('choices', [])]],
      ['choice', ['PG', 'PG-13', 'R', 'X', 'XXX', 'Unknown']])
check('a checkbox is on or off', s['model_manager_gallery_hide_nsfw']['kind'], 'bool')
check('Model cards: play videos is a checkbox, on by default (#220)',
      [s.get('model_manager_card_videos_play', {}).get(k) for k in ('kind', 'value')], ['bool', True])
check('Combine LoRA kinds is a checkbox, off by default (#341)',
      [s.get('model_manager_combine_lora_kinds', {}).get(k) for k in ('kind', 'value')], ['bool', False])
# How many of Civitai's images load at once (#213): a box, at least 1 and no
# maximum - so the settings window draws no slider beside it.
check('a box is a number with no maximum',
      {k: s.get('model_manager_civitai_images_at_once', {}).get(k) for k in ('kind', 'minimum', 'maximum', 'step', 'value')},
      {'kind': 'number', 'minimum': 1, 'maximum': None, 'step': 1, 'value': 64})
check('the help text is the Settings page\'s, without its markup',
      s['model_manager_hash_threads']['info'].startswith('How many model files a sync hashes at the same time'), True)
check('and no help text keeps a tag', any(re.search(r'</?[a-z]+[\s>/]', e['info']) for e in s.values()), False)
# An example tag in the text itself is the text (#205): escaped for Forge's page, read back whole.
check('an example <lora:...> tag in a description is shown as written',
      '<lora:anime_style_v2:0.8> becomes <lora:AnimeStyle-v2.0:0.8>' in s.get('model_manager_send_rename_loras', {}).get('info', ''), True)
check('the database in use is named', answer.get('database_in_use'), db.db_path)
check('and how many words ship with the extension', isinstance(answer.get('bundled_nsfw_words'), int)
      and answer['bundled_nsfw_words'] > 0, True)
# Each folder setting left empty: the folder its code would use, as a full
# path, for its box's hint (#345) - thumbnails and start images beside the
# database, queued tasks' images in the WebUI's folder.
from model_manager import generation_inputs, thumbnails                     # noqa: E402
from model_manager.scheduler import capture                                  # noqa: E402
from model_manager.api import settings as settings_api                       # noqa: E402
from model_manager import download_service as downloads_                     # noqa: E402
check('what a download may hold in memory, as the download counts it (#492)', answer.get('download_memory'),
      {'stretch': downloads_.STRETCH, 'ahead': downloads_.AHEAD})
folders = answer.get('default_folders') or {}
check('the queued tasks\' folder is empty here, so it is the default', str(opts.data.get(capture.INPUTS_SETTING) or ''), '')
check('each folder setting\'s default folder, in full (#345)',
      [folders.get(thumbnails.FOLDER_SETTING), folders.get(capture.INPUTS_SETTING),
       folders.get(generation_inputs.FOLDER_SETTING)],
      [os.path.abspath(thumbnails.default_folder()), os.path.abspath(capture.inputs_folder()),
       os.path.abspath(generation_inputs.default_folder())])
check('beside the database, and the WebUI\'s queue-inputs',
      [os.path.dirname(folders.get(thumbnails.FOLDER_SETTING, '')) == os.path.dirname(os.path.abspath(dbmod.database_path())),
       os.path.basename(folders.get(capture.INPUTS_SETTING, '')), all(os.path.isabs(f) for f in folders.values())],
      [True, 'queue-inputs', True])
check('and none of them in what the suites\' stand-in answer is made from',
      'default_folders' in settings_api.described(), False)

# ------------------------------------------------------------------ the API key
check('no key, and it says so', s[KEY].get('has_value'), False)
code, answer = post({KEY: '  %s  ' % SECRET})
check('a key can be saved', code, 200)
check('trimmed', opts.data[KEY], SECRET)
text = client.get('/model-manager/settings').text
check('and it is never sent back', SECRET in text, False)
told = get()['settings'][KEY]
check('only that there is one', ({k: told.get(k) for k in ('label', 'kind', 'default', 'has_value')}, 'value' in told),
      ({'label': 'Civitai API key', 'kind': 'secret', 'default': '', 'has_value': True}, False))
check('not even in the answer to the save', SECRET in json.dumps(answer), False)
code, answer = post({KEY: ''})
check('and an empty one removes it', (opts.data[KEY], answer['settings'][KEY]['has_value']), ('', False))

# ------------------------------------------------------------------- checking
before = dict(opts.data)
saves = opts.saves
code, answer = post({
    'model_manager_page_size': 25,                        # fine
    'model_manager_civitai_page_size': 55,                # over the slider's maximum
    'model_manager_card_size': 'big',                     # not a size
    'model_manager_nsfw_detection': 'guess',              # not a choice
    'model_manager_image_sync_level': 'Purple',           # not one of the dropdown's
    'model_manager_gallery_hide_nsfw': 'yes',             # not on or off
    'sd_model_checkpoint': 'y',                           # not ours
})
check('a save with a bad value is refused', (code, answer.get('success')), (400, False))
check('naming each bad value', sorted(answer.get('errors', {})), sorted([
    'model_manager_civitai_page_size', 'model_manager_card_size',
    'model_manager_nsfw_detection', 'model_manager_gallery_hide_nsfw', 'sd_model_checkpoint',
    'model_manager_image_sync_level']))
check('and nothing is saved - not even the good one', (opts.data, opts.saves), (before, saves))

# Downloads at once (#279): 1 to 10, the same top as Requests per second.
DOWNLOADS = 'model_manager_downloads_at_once'
refused = [post({DOWNLOADS: n}) for n in (0, 11)]
check('downloads at once refuses 0 and 11, saying the bounds',
      [(code, (answer.get('errors') or {}).get(DOWNLOADS)) for code, answer in refused],
      [(400, 'must be at least 1'), (400, 'must be at most 10')])
# Saved, it reaches the queue through its onchange - only a queue already
# made: making one would restore the kept downloads before any tab asked.
from model_manager import download_service as ds          # noqa: E402
ds._download_service = None
code, answer = post({DOWNLOADS: 10})
check('and takes 10, making no download queue', (code, opts.data.get(DOWNLOADS), ds._download_service),
      (200, 10, None))


class ToldQueue:
    def __init__(self):
        self.limits = []

    def set_limit(self, limit):
        self.limits.append(limit)


ds._download_service = told = ToldQueue()
post({DOWNLOADS: 4})
check('saved with a queue made, the queue is told the new number', told.limits, [4])
ds._download_service = None
before, saves = dict(opts.data), opts.saves

# --------------------------------------------------------------------- saving
code, answer = post({'model_manager_page_size': 30.0, 'model_manager_card_size': ' 240 X 320 ',
                     'model_manager_nsfw_prompt_model_percent': 2.5})
check('a good save succeeds', code, 200)
check('saying what changed', sorted(answer['changed']), sorted([
    'model_manager_page_size', 'model_manager_card_size', 'model_manager_nsfw_prompt_model_percent']))
check('a whole number stays an int, as the slider has it',
      (opts.data['model_manager_page_size'], type(opts.data['model_manager_page_size'])), (30, int))
check('a card size is written as the Settings page would read it', opts.data['model_manager_card_size'], '240x320')
check('a fraction stays one', opts.data['model_manager_nsfw_prompt_model_percent'], 2.5)
check('the settings file is written', json.load(open(CONFIG))['model_manager_page_size'], 30)
check('and the answer carries the new values', answer['settings']['model_manager_page_size']['value'], 30)
check('through opts.set: onchange ran for the NSFW setting', len(restamps), 1)

saves = opts.saves
code, answer = post({'model_manager_page_size': 30})
check('saving what is already there changes nothing', answer['changed'], [])
check('and does not write the file', opts.saves, saves)

restamps.clear()
post({'model_manager_nsfw_detection': 'words'})
check('changing the detection judges stored images again', len(restamps), 1)

# ---------------------------------------------------------------- testing a key
# A stand-in for Civitai's /me: one key it takes, one it refuses, and one for
# which it cannot be reached. What each client was made with is noted - the
# key, and whether it would retry.
from model_manager.civitai import CivitaiAPIError, CivitaiAuthError, CivitaiClient   # noqa: E402

tried = []


def whoami(self):
    tried.append((self.api_key, self.MAX_RETRIES))
    if self.api_key == 'good-key':
        return {'username': 'someone', 'tier': 'free'}
    if self.api_key == 'down-key':
        raise CivitaiAPIError('Connection error: no route to host')
    raise CivitaiAuthError(401)


CivitaiClient.whoami = whoami


def test(**body):
    r = client.post('/model-manager/settings/test-key', json=body)
    return r.status_code, r.json(), r.text


opts.data[KEY] = 'good-key'
code, answer, text = test()
check('with nothing typed, the saved key is tested',
      (code, answer.get('result'), answer.get('which'), tried[-1][0]), (200, 'works', 'saved', 'good-key'))
check('and who it belongs to is said', answer.get('username'), 'someone')
check('asked once, not with retries: someone is waiting', tried[-1][1], 0)
check('the key is not in the answer', 'good-key' in text, False)

code, answer, text = test(key='  bad-key  ')
check('a key typed in the window is tested instead, trimmed, before it is saved',
      (answer.get('result'), answer.get('which'), tried[-1][0]), ('refused', 'typed', 'bad-key'))
check('and is not in the answer either', 'bad-key' in text, False)
check('nor saved by being tested', opts.data[KEY], 'good-key')

code, answer, text = test(key='down-key')
check('Civitai not answering is not a refused key',
      (answer.get('result'), answer.get('error')), ('unreachable', 'Connection error: no route to host'))

tried.clear()
check('an empty key is not sent to Civitai', (test(key='')[1].get('result'), tried), ('none', []))
opts.data[KEY] = ''
check('nor is no saved key', (test()[1].get('result'), tried), ('none', []))

# ------------------------------------------------------------- folder template
def example(template):
    return client.get('/model-manager/settings/folder-example', params={'template': template}).json()

got = example('_{baseModel}/{modelName}')
check('a template is shown filled in, by the code a download uses',
      got['subfolder'].replace('\\', '/'), '_SDXL_1.0/Example_Model')
check('with nothing unknown', got['unknown'], [])
check('a placeholder a download would not fill is named',
      example('{basemodel}/{modelName}')['unknown'], ['{basemodel}'])
check('an empty template files a model straight in its type\'s folder', example('')['subfolder'], '')

# ------------------------------------------------------------ saved searches
# Each tab's Save Search: one set of filters, kept in the database, so it is
# the same in every browser and in both WebUIs sharing the database.
def saved(tab):
    return client.get('/model-manager/saved-search', params={'tab': tab}).json()


def keep(body):
    return client.post('/model-manager/saved-search', json=body)


check('with none saved, a tab has none', saved('civitai_browser'), {'success': True, 'filters': None})
FILTERS = {'query': 'lighthouse', 'types': 'LORA', 'nsfw': False, 'min_size': '0.1'}
check('a tab\'s search is saved', keep({'tab': 'civitai_browser', 'filters': FILTERS}).json()['success'], True)
check('and read back as it was', saved('civitai_browser')['filters'], FILTERS)
check('each tab its own', saved('model_manager')['filters'], None)
check('kept in the database, not in the page', json.loads(db.get_info('saved_search:civitai_browser')), FILTERS)
check('forgotten with null', [keep({'tab': 'civitai_browser', 'filters': None}).json()['success'],
                              saved('civitai_browser')['filters'], db.get_info('saved_search:civitai_browser')],
      [True, None, None])
check('a tab there is not, refused', [keep({'tab': 'settings', 'filters': {}}).status_code,
                                      client.get('/model-manager/saved-search', params={'tab': 'x'}).status_code],
      [400, 400])
check('as are filters that are not an object, and a store passed off as one',
      [keep({'tab': 'model_manager', 'filters': ['a']}).status_code,
       keep({'tab': 'model_manager', 'filters': {'x': 'y' * 30000}}).status_code], [400, 400])

# ------------------------------------------------------ the database file
# A path is a file's whole path, in a folder that is there (#136). A note
# pasted with it - "In use: F:\\...", the window's own line under the field -
# was saved, and the next start would have opened no database at all.
DB = 'model_manager_database_path'
db_folder = os.path.join(WORK, 'another')
os.makedirs(db_folder, exist_ok=True)
refused = {
    'a note pasted with the path': 'In use: ' + os.path.join(db_folder, 'models2.db'),
    'a folder, not a file': db_folder,
    'a file in a folder that is not there': os.path.join(WORK, 'not_there', 'models.db'),
    'a name alone, not a whole path': 'models2.db',
}
for why, value in refused.items():
    code, answer = post({DB: value})
    check('the database path refuses %s' % why, (code, DB in answer.get('errors', {})), (400, True))
code, answer = post({DB: '  ' + os.path.join(db_folder, 'models2.db') + ' '})
check('and takes a new file\'s whole path, in a folder that is there, without the spaces around it',
      (code, answer.get('settings', {}).get(DB, {}).get('value')), (200, os.path.join(db_folder, 'models2.db')))
code, answer = post({DB: ''})
check('or nothing: the extension\'s own file', (code, answer.get('settings', {}).get(DB, {}).get('value')), (200, ''))

# ------------------------------------------------------------ Model folders (#470)
# Drawn by the window alone: in its answer, with each kind's roots, and
# checked on save against the roots this WebUI loads.
FOLDERS_KEY = 'model_manager_model_folders'
from model_manager import model_dirs                        # noqa: E402
LORAS_A, LORAS_B = os.path.join(WORK, 'loras_a'), os.path.join(WORK, 'loras_b')
shared.cmd_opts.lora_dir = os.path.join(WORK, 'models', 'Lora')
shared.cmd_opts.lora_dirs = [LORAS_A, LORAS_B]

# Working out the roots reads no disk: a window opening reads none (#470).
disk_calls = []
real_kinds = getattr(model_dirs, 'model_folder_kinds', None)


DISK = [(os, 'stat'), (os, 'listdir'), (os, 'scandir'),
        (os.path, 'isdir'), (os.path, 'exists'), (os.path, 'isfile'), (os.path, 'getsize')]


def counted_kinds(*a, **k):
    # os.path's own: under 3.13 on Windows, isdir and exists never pass through os.stat.
    real = [getattr(module, name) for module, name in DISK]
    for (module, name), fn in zip(DISK, real):
        setattr(module, name, lambda *x, _n=name, _f=fn, **y: disk_calls.append(_n) or _f(*x, **y))
    try:
        return real_kinds(*a, **k)
    finally:
        for (module, name), fn in zip(DISK, real):
            setattr(module, name, fn)


if real_kinds:
    model_dirs.model_folder_kinds = counted_kinds
answer = get()
if real_kinds:
    model_dirs.model_folder_kinds = real_kinds
entry = answer.get('settings', {}).get(FOLDERS_KEY, {})
check('#470: Model folders is in the window\'s answer, its kind its own, empty: nothing picked',
      (entry.get('kind'), entry.get('value'), entry.get('group')), ('folders', '', 'downloads'))
lora_kind = next((k for k in answer.get('model_folders', []) if k['kind'] == 'LORA'), {})
check('#470: with each kind\'s roots, where each came from',
      [(r['path'], r['source']) for r in lora_kind.get('roots', [])],
      [(os.path.abspath(shared.cmd_opts.lora_dir), '--lora-dir'),
       (LORAS_A, '--lora-dirs'), (LORAS_B, '--lora-dirs')])
check('#470: and working them out read no disk', (bool(lora_kind.get('roots')), disk_calls), (True, []))

refused = {
    'a folder this WebUI does not load LoRAs from': ({'targets': {'LORA': os.path.join(WORK, 'elsewhere')}},
                                                     'does not load'),
    'a kind it does not know': ({'targets': {'Nonsense': LORAS_A}}, 'does not know'),
    'numbers for a folder that is no root': ({'folders': {os.path.join(WORK, 'elsewhere'): {'at_once': 1}}},
                                             'does not load models from'),
    'an at once of 0': ({'folders': {LORAS_A: {'at_once': 0}}}, 'from 1 to 10'),
    'an at once of 11': ({'folders': {LORAS_A: {'at_once': 11}}}, 'from 1 to 10'),
    'a connections of 1': ({'folders': {LORAS_A: {'connections': 1}}}, 'from 2 to 16'),
    'a connections of 17': ({'folders': {LORAS_A: {'connections': 17}}}, 'from 2 to 16'),
    'a number that is no whole number': ({'folders': {LORAS_A: {'at_once': 2.5}}}, 'whole'),
}
for why, (value, words) in refused.items():
    code, answer = post({FOLDERS_KEY: json.dumps(value)})
    check('#470: Model folders refuses %s, saying why' % why,
          (code, words in answer.get('errors', {}).get(FOLDERS_KEY, '')), (400, True))
# 26. In parts by folder (#470, Part 2b): true or false kept; anything else refused, and a number out of
# range, each with a sentence naming the folder.
code, answer = post({FOLDERS_KEY: json.dumps({'folders': {LORAS_A: {'parts': False}, LORAS_B: {'parts': True}}})})
check('26. In parts kept, on and off', (code, '"parts":false' in str(opts.data.get(FOLDERS_KEY, '')),
                                        '"parts":true' in str(opts.data.get(FOLDERS_KEY, ''))), (200, True, True))
code, answer = post({FOLDERS_KEY: json.dumps({'folders': {LORAS_A: {'parts': 'yes'}}})})
check('26. In parts that is not on or off: refused, naming the folder',
      (code, answer.get('errors', {}).get(FOLDERS_KEY)), (400, f'In parts for {LORAS_A} must be on or off.'))
code, answer = post({FOLDERS_KEY: json.dumps({'folders': {LORAS_A: {'connections': 1}}})})
check('26. a number out of range: the sentence the page shows',
      (code, answer.get('errors', {}).get(FOLDERS_KEY)),
      (400, f'Connections for {LORAS_A} must be a whole number from 2 to 16.'))
code, answer = post({FOLDERS_KEY: 'not JSON'})
check('#470: and text that is not JSON', (code, 'JSON' in answer.get('errors', {}).get(FOLDERS_KEY, '')), (400, True))


class FoldersQueue:
    def __init__(self):
        self.told = 0

    def folders_changed(self):
        self.told += 1


ds._download_service = queue = FoldersQueue()
good = {'targets': {'LORA': LORAS_B.upper() if os.name == 'nt' else LORAS_B},
        'folders': {LORAS_A: {'at_once': 1, 'connections': 8}}}
code, answer = post({FOLDERS_KEY: json.dumps(good)})
saved = opts.data.get(FOLDERS_KEY)
check('#470: a good one saves, written in one fixed order with no spaces, the root as this WebUI spells it',
      (code, saved), (200, json.dumps({'folders': {LORAS_A: {'at_once': 1, 'connections': 8}},
                                         'targets': {'LORA': LORAS_B}}, sort_keys=True, separators=(',', ':'))))
check('#470: through opts.set: the queue is told', queue.told, 1)
code, answer = post({FOLDERS_KEY: json.dumps({'targets': {}, 'folders': {}})})
check('#470: nothing picked is saved as nothing', (code, opts.data.get(FOLDERS_KEY)), (200, ''))
ds._download_service = None
shared.cmd_opts.lora_dirs = []

# ----------------------- what Send uses for missing samplers (#507)
STAND_INS = 'model_manager_send_stand_ins'
entry = get().get('settings', {}).get(STAND_INS, {})
check('19. the setting is in the window\'s answer, in Send, a table of its own, empty',
      (entry.get('kind'), entry.get('value'), entry.get('group')), ('stand_ins', '', 'send'))
from model_manager import forge_host, send                 # noqa: E402
import forge_names                                         # noqa: E402
restore = forge_names.install(forge_host, forge_names.neo())
opts.data[STAND_INS] = '{"samplers":{"heunpp2_gpu":"Heun"}}'
choices = get().get('stand_ins') or {}
check('21. with it this WebUI\'s lists, the exact matches and the names chosen for, by group',
      {g: [len(c['offered']), *([e['name'] if isinstance(e, dict) else e for e in c[of]] for of in ('exact', 'chosen'))] for g, c in choices.items()},
      {'samplers': [20, ['Flux Realistic', 'Euler Ancestral CFG++'], ['heunpp2_gpu']],
       'schedule_types': [12, ['ddim_uniform'], []]})
opts.data[STAND_INS] = ''
opened = lambda names: client.get('/model-manager/settings', params={'names': names}).json()
asked = {g: [r['name'] if isinstance(r, dict) else r for r in c.get('asked') or []] for g, c in (opened('[{"name": "DPM2 a", "kind": "sampler"}, {"name": "Euler", "kind": "sampler"}]')
                                        .get('stand_ins') or {}).items()}
check('24. opened by a notice\'s link: the names it carries that this WebUI lacks', asked, {'samplers': ['DPM2 a'], 'schedule_types': []})
check('24. a link whose names are no JSON opens the window all the same (guard)', opened('not json').get('success'), True)
restore()
for why, (value, words) in {
        'text that is not JSON': ('DPM2 a: Euler a', 'JSON'),
        'a list': ('["DPM2 a"]', 'alone'),
        'a group it does not know': ('{"hires": {"DPM2 a": "Euler a"}}', 'alone'),
        'names that are no pairs': ('{"samplers": ["DPM2 a"]}', 'each name in samplers'),
        'a stand-in that is no name': ('{"schedule_types": {"beta57": 1}}', 'each name in schedule_types'),
        'a name of nothing': ('{"samplers": {" ": "Euler a"}}', 'each name in samplers')}.items():
    code, answer = post({STAND_INS: value})
    check('19. it refuses %s, saying why' % why, (code, words in answer.get('errors', {}).get(STAND_INS, '')), (400, True))
code, answer = post({STAND_INS: '{ "schedule_types": {"ddim_uniform": ""}, "samplers": {"heunpp2": "Gone sampler", "DPM2 a": "Euler a"}, '
                                '"sampler_types": {"DPM2 a": "Beta"} }'})
check('19. a good one is saved, sorted, with no spaces - a stand-in this WebUI does not have now included',
      (code, opts.data.get(STAND_INS)),
      (200, '{"sampler_types":{"DPM2 a":"Beta"},"samplers":{"DPM2 a":"Euler a","heunpp2":"Gone sampler"},"schedule_types":{"ddim_uniform":""}}'))
code, answer = post({STAND_INS: '{"samplers": {}, "schedule_types": {}}'})
check('19. nothing chosen is saved as nothing', (code, opts.data.get(STAND_INS)), (200, ''))

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
