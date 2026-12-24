// The settings window: one window for both tabs, grouped, showing only what
// applies, saving only what changed - and telling the Settings page, whose
// Apply button would otherwise send back the values it loaded with.
import { readFileSync } from 'fs';
import { ROOT, answerQuestions, call, checker, escape, forgeRefreshButtons, mountTab, sharedModule, startTab, tabEntries, tabMarkup }
    from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
// The page's waits, shortened (TIMING): the preview's, the restamp's poll, a redraw's.
// The restamp's poll stays slower than waitFor's look (50 ms), which reads each state it passes through.
// Forge's refresh, given up on in 0.3 s rather than 30 (#368).
window.mmTiming = { previewWait: 30, restampPoll: 120, drawRetry: 25, refreshMax: 300 };
// The Settings page's result line is watched for; linkedom has the observer,
// the harness does not make it global.
globalThis.MutationObserver = window.MutationObserver;
const { check, waitFor, done } = checker();

// ------------------------------------------------ the server's settings
// As the server describes them (#320): the registry's answer at every default
// (settings_answer.json, written by tools/settings_answer.py and held to the
// registry by settings_registry_test.py), with the values this suite starts
// from: the word list chosen, and two presets naming files.
const ANSWER = JSON.parse(readFileSync(`${ROOT}/tests/js/settings_answer.json`, 'utf8'));
const SETTINGS = structuredClone(ANSWER.settings);
SETTINGS.model_manager_nsfw_detection.value = 'words';
SETTINGS.model_manager_modules_flux.value = 'old_t5.safetensors';
SETTINGS.model_manager_modules_lumina.value = 'ae_fp8.safetensors';
const ORDER = [...ANSWER.order];
const PLACING = { groups: ANSWER.groups, tag_labels: ANSWER.tag_labels, badge_labels: ANSWER.badge_labels,
                  download_memory: ANSWER.download_memory };
// Where the server says each folder setting, left empty, puts its files (#345).
const DEFAULT_FOLDERS = { model_manager_thumbnails_folder: 'C:\\library\\thumbnails',
                          model_manager_queue_inputs_dir: 'C:\\webui\\queue-inputs',
                          model_manager_generations_inputs_dir: 'C:\\library\\generation-inputs' };
// Each type's roots, as the server works them out (#470): made-up folders,
// one with a name past ASCII, as a Python save writes it.
const MODEL_FOLDERS = [
    { kind: 'Checkpoint', label: 'Checkpoint', roots: [{ path: 'D:\\models\\Stable-diffusion', source: '--ckpt-dirs' },
                                                       { path: 'C:\\webui\\models\\Stable-diffusion', source: "the WebUI's own" }] },
    { kind: 'LORA', label: 'LoRA, LoCon, DoRA', roots: [{ path: 'C:\\webui\\models\\Lora', source: '--lora-dir (its default)' },
                                                        { path: 'D:\\モデル\\Lora', source: '--lora-dirs' },
                                                        { path: 'E:\\loras_b', source: '--lora-dirs' }] },
    { kind: 'VAE', label: 'VAE', roots: [{ path: 'C:\\webui\\models\\VAE', source: "the WebUI's own" }] },
    { kind: 'TextualInversion', label: 'Embedding', roots: [] },
    { kind: 'Upscaler', label: 'Upscaler', roots: [{ path: 'F:\\Ａ', source: '--esrgan-models-path' },
                                                   { path: 'F:\\😀', source: "the WebUI's own" }] },
];
// A save of Model folders naming a folder the answer does not list is refused, as the server's check refuses it.
const folderRefusals = {};
const listedRoots = MODEL_FOLDERS.flatMap((k) => k.roots.map((r) => r.path));
const posted = [];

// What the settings' table of stand-ins is drawn from (#507), as
// send.stand_in_choices gives it: this WebUI's lists, and rows - a name, the
// key its spellings share, and what it is with nothing chosen - for the exact
// matches, the names the saved setting holds and those a link names.
const STAND_INS = 'model_manager_send_stand_ins';
const nameKey = (name) => name.toLowerCase().replace(/[\s_\-+.]/g, '').replace(/gpu$/, '');
const CHOICES = {
    samplers: { offered: ['DPM++ 2M', 'Euler a', 'Euler', 'Heun', 'DPM++ 2s a RF'],
                exact: ['Flux Realistic'] },
    schedule_types: { offered: ['Karras', 'DDIM', 'Beta'], exact: ['ddim_uniform'] },
};
// As send._table_row reads the names below; any other name is one with nothing known of it.
const KNOWN = { 'Flux Realistic': { as: 'DPM++ 2s a RF', exact: true }, ddim_uniform: { as: 'DDIM', exact: true }, 'DDIM Uniform': { as: 'DDIM', exact: true },
                'DPM2 a Karras': { type: 'Karras' }, euler_capitanZiT: { as: 'Euler', ending: 'capitanZiT' } };
const tableRow = (name) => ({ name, key: nameKey(name), as: null, exact: false, type: null, ending: null, ...KNOWN[name] });
let choicesUnread = false;
let namesOpenedWith = '';        // the names a link opened the window with, as the server is asked
const standInChoices = () => Object.fromEntries(Object.entries(CHOICES).map(([group, of]) => {
    let text = {};
    try { text = JSON.parse(SETTINGS[STAND_INS].value || '{}'); } catch (e) { /* none, as the server reads it */ }
    const picked = { ...text[group], ...(group === 'samplers' ? text.sampler_types : {}) };
    return [group, { offered: choicesUnread ? [] : of.offered, exact: choicesUnread ? [] : of.exact.map(tableRow),
                     chosen: Object.keys(picked).map(tableRow),
                     asked: JSON.parse(namesOpenedWith || '[]')
                         .filter((n) => (n.kind === 'sampler') === (group === 'samplers')).map((n) => tableRow(n.name)) }];
}));
// The button's answer, held while a check looks, or a failure.
const NAMES = { samplers: [['heunpp2_gpu', 1031], ['DPM2 a', 412], ['deis_2m', 18], ['"><i id="mm_injected_name">', 3]],
                schedule_types: [['beta57', 77], ['ddim_uniform', 52]] };
let namesAsked = 0;
let namesHeld = null;
let namesAnswer = null;

// The text encoder and VAE table, as the server describes it: this WebUI has
// no Klein preset. Two copies of the Flux VAE are installed, and Lumina's
// setting names the fp8 one; Wan's VAE and Qwen-Image's are the same shape.
const cand = (label, precision = 'full') => ({ label, precision });
const AE = [cand('ae.safetensors'), cand('ae_fp8.safetensors', 'fp8')];
const WAN_SHAPE = [cand('qwen_image_vae.safetensors'), cand('qwen_image_vae_fp8.safetensors', 'fp8'),
                   cand('wan_2.1_vae.safetensors')];
// Kinds as classify() names them: shapes, which two files can share.
const KINDS = { ae: 'vae_ae', wan21_vae: 'vae_wan21', qwen_image_vae: 'vae_wan21' };
const fileRow = (file, label, candidates, automatic, selected = null, used_by = []) => ({
    file, label, kind: KINDS[file] || file, used_by, candidates, automatic, selected,
    links: [[`${file} download`, `https://example.invalid/${file}`]] });
const preset = (name, label, rows, kept = [], classes = [label]) => ({
    preset: name, label, note: '', setting: `model_manager_modules_${name}`, classes, rows, kept });
// The server's reading of a setting's text, as forge_modules.describe_presets
// does it: each name to the first row it is a candidate for, else kept.
function readInto(rows, text) {
    const kept = [];
    String(text || '').split(',').map((n) => n.trim()).filter(Boolean).forEach((name) => {
        const plain = (label) => label.replace(/\.safetensors$/, '');
        const row = rows.find((r) => !r.selected && r.candidates.some((c) => c.label === name || plain(c.label) === name));
        if (row) row.selected = row.candidates.find((c) => c.label === name || plain(c.label) === name).label;
        else kept.push({ name, why: 'not installed' });
    });
    return kept;
}
function describe(drafts = {}) {
    const text = (name) => drafts[name] ?? SETTINGS[`model_manager_modules_${name}`].value;
    const build = (name, label, rows, classes) => {
        const kept = readInto(rows, text(name));
        return preset(name, label, rows, kept, classes);
    };
    return [
        build('flux', 'Flux.1 / Chroma', [
            fileRow('clip_l', 'CLIP-L', [cand('clip_l.safetensors')], 'clip_l.safetensors', null, ['Flux.1']),
            fileRow('t5xxl', 'T5-XXL', [cand('t5xxl_fp16.safetensors'), cand('t5xxl_fp8.safetensors', 'fp8'),
                                        ...(newT5 ? [cand('t5xxl_new.safetensors')] : [])],
                't5xxl_fp16.safetensors', null, ['Flux.1', 'Chroma']),
            fileRow('ae', 'Flux VAE (ae)', AE, 'ae.safetensors', null, ['Flux.1', 'Chroma']),
        ], ['Flux.1', 'Chroma']),
        build('lumina', 'Lumina Image 2.0', [
            // A second link that is not http or https: drawn as its words alone (S2).
            { ...fileRow('gemma2_2b', 'Gemma 2 2B', [], null),
              links: [['gemma2_2b download', 'https://example.invalid/gemma2_2b'], ['a mirror', 'ftp://example.invalid/g']] },
            fileRow('ae', 'Flux VAE (ae)', AE, 'ae.safetensors'),
        ]),
        build('zit', 'Z-Image', [
            fileRow('qwen3_4b', 'Qwen3 4B', [cand('qwen_3_4b.safetensors')], 'qwen_3_4b.safetensors'),
            fileRow('ae', 'Flux VAE (ae)', AE, 'ae.safetensors'),
        ]),
        build('wan', 'Wan', [fileRow('wan21_vae', 'Wan 2.1 VAE', WAN_SHAPE, 'wan_2.1_vae.safetensors')]),
        build('qwen', 'Qwen-Image', [fileRow('qwen_image_vae', 'Qwen-Image VAE', WAN_SHAPE, 'qwen_image_vae.safetensors')]),
    ];
}
const tableAsked = [];
// The table held back until a check lets it through, or failing; and a T5
// put in its folder by hand, which Forge lists once refreshed (#368).
let tableHeld = Promise.resolve();
let releaseTable = () => {};
let tableFails = false;
let newT5 = false;
const keyTested = [];
// What the server says of judging stored images again, one answer per ask;
// the last is repeated. Nothing is running when the page loads.
let restampStates = [{ state: 'idle' }];
let keyAnswerReady = Promise.resolve();
const modelsAsked = [];
const libraryModel = (id) => ({ id, name: `M${id}`, display_name: `Model ${id}`, model_type: 'LORA',
                                file_path: `C:/m/${id}.safetensors`, has_civitai_data: true });
let settingsAsked = 0;
// A save the server refuses, or a server not reached (settings.save, #357).
let saveRefused = null;
let saveUnreached = false;
let saveFailed = null;

// Notes to the user, as the server lists them for "What's new": newest first.
const NOTES = [
    { id: 'b', version: '0.40.13', kind: 'feature', title: 'Pin the models you come back to',
      text: 'Pinned ones have a tab of their own.', dismissed: false },
    { id: 'a', version: '0.40.11', kind: 'action', title: 'Run Scan Disk once',
      text: 'With Re-evaluate file headers ticked.', dismissed: true },
];
// Move's routes (#470): what the dialog asked, the start's answer, and the job's answers in turn.
const moveAsked = [];
let moveStart = { success: true };
let moveAnswers = [];
let moveStartHeld = null;
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    if (href.includes('/model-manager/folders/move')) {
        moveAsked.push(`${init.method || 'GET'} ${href.replace(/^.*\/folders\/move/, '') || '/'} ${String(init.body || '')}`);
        if (href.endsWith('/progress')) {
            const progress = moveAnswers.length > 1 ? moveAnswers.shift() : moveAnswers[0];
            return { ok: true, json: async () => ({ success: true, progress }) };
        }
        if (href.endsWith('/cancel')) return { ok: true, json: async () => ({ success: true }) };
        if (moveStartHeld) await moveStartHeld;
        return { ok: true, json: async () => moveStart };
    }
    if (href.includes('/model-manager/notes')) {
        return { ok: true, json: async () => ({ success: true, notes: NOTES }) };
    }
    if (href.includes('/model-manager/settings/nsfw-levels')) {
        const state = restampStates.length > 1 ? restampStates.shift() : restampStates[0];
        return { ok: true, json: async () => ({ success: true, ...state }) };
    }
    if (href.includes('/model-manager/settings/test-key')) {
        const body = JSON.parse(init.body);
        keyTested.push(body);
        await keyAnswerReady;
        const key = body.key ?? 'good-key';
        const result = key === 'good-key' ? { result: 'works', username: 'someone' }
            : key === '' ? { result: 'none' }
            : key === 'down-key' ? { result: 'unreachable', error: 'Connection error' }
            : { result: 'refused' };
        return { ok: true, json: async () => ({ success: true, which: 'key' in body ? 'typed' : 'saved', ...result }) };
    }
    if (href.includes('/model-manager/settings/modules')) {
        const drafts = new URL(href, 'http://webui').searchParams.get('drafts');
        tableAsked.push(drafts);
        await tableHeld;
        if (tableFails) return { ok: true, json: async () => ({ success: false, error: 'no headers' }) };
        return { ok: true, json: async () => ({ success: true, presets: describe(drafts ? JSON.parse(drafts) : {}) }) };
    }
    if (href.includes('/model-manager/settings/missing-names')) {
        namesAsked += 1;
        const answer = namesAnswer || { success: true, ...Object.fromEntries(Object.entries(NAMES)
            .map(([group, names]) => [group, names.map(([name, count]) => ({ name, key: nameKey(name), count }))])) };
        await namesHeld;
        if (answer === 'unreached') throw new Error('Failed to fetch');
        return { ok: true, json: async () => answer };
    }
    if (href.includes('/model-manager/settings/folder-example')) {
        return { ok: true, json: async () => ({ success: true, subfolder: '_SDXL_1.0/Example_Model',
                                                unknown: [] }) };
    }
    if (href.includes('/model-manager/settings')) {
        if (init.method === 'POST') {
            const { values } = JSON.parse(init.body);
            posted.push(values);
            if (saveUnreached) throw new Error('Failed to fetch');
            if (values.model_manager_model_folders) {
                const data = JSON.parse(values.model_manager_model_folders);
                const named = [...Object.values(data.targets || {}), ...Object.keys(data.folders || {})];
                const stray = named.find((p) => !listedRoots.includes(p));
                if (stray) {
                    folderRefusals[stray] = true;
                    return { ok: false, status: 400, json: async () => ({ success: false,
                        errors: { model_manager_model_folders: `names a folder this WebUI does not load models from: ${stray}` } }) };
                }
                // As check_model_folders: every folder's numbers in the whole text, within their bounds.
                const BOUNDS = { at_once: ['At once', 1, 10], connections: ['Connections', 2, 16] };
                for (const [path, numbers] of Object.entries(data.folders || {})) {
                    for (const [name, [label, low, high]] of Object.entries(BOUNDS)) {
                        const v = numbers[name];
                        if (v === undefined || (Number.isInteger(v) && v >= low && v <= high)) continue;
                        folderRefusals[path] = true;
                        return { ok: false, status: 400, json: async () => ({ success: false,
                            errors: { model_manager_model_folders: `${label} for ${path} must be a whole number from ${low} to ${high}.` } }) };
                    }
                }
            }
            if (saveFailed) return { ok: false, status: 500, json: async () => ({ success: false, error: saveFailed }) };
            if (saveRefused) return { ok: false, status: 400, json: async () => ({ success: false, errors: saveRefused }) };
            const changed = Object.keys(values);
            changed.forEach((key) => {
                if (SETTINGS[key].kind === 'secret') SETTINGS[key].has_value = Boolean(values[key]);
                else SETTINGS[key].value = values[key];
            });
            return { ok: true, json: async () => ({ success: true, settings: SETTINGS, order: ORDER, ...PLACING,
                                                    changed, database_in_use: 'C:/models.db',
                                                    model_folders: MODEL_FOLDERS, stand_ins: standInChoices() }) };
        }
        settingsAsked += 1;
        namesOpenedWith = new URL(href, 'http://webui').searchParams.get('names') || '';
        return { ok: true, json: async () => ({ success: true, settings: SETTINGS, order: ORDER, ...PLACING,
                                                database_in_use: 'C:/models.db', bundled_nsfw_words: 99,
                                                default_folders: DEFAULT_FOLDERS, model_folders: MODEL_FOLDERS,
                                                stand_ins: standInChoices() }) };
    }
    if (href.includes('/model-manager/models?') && href.includes('page_size=')) {
        const n = Number(new URL(href, 'http://webui').searchParams.get('page_size'));
        modelsAsked.push(String(n));
        return { ok: true, json: async () => ({ success: true, total: 40, page: 1, page_size: n,
            models: Array.from({ length: n }, (_, i) => libraryModel(i + 1)) }) };
    }
    return { ok: true, json: async () => ({ success: true, models: [], total: 0 }) };
};

// The Settings page's own fields, as Gradio draws them.
const page = document.createElement('div');
page.innerHTML = `
    <div id="setting_model_manager_page_size"><input type="number" value="20"><input type="range" value="20"></div>
    <div id="setting_model_manager_gallery_hide_nsfw"><input type="checkbox" checked></div>
    <button id="settings_submit">Apply settings</button><div id="settings_result"></div>
    <div id="setting_model_manager_nsfw_detection">
        <input type="radio" name="d" value="model"><input type="radio" name="d" value="words" checked></div>`;
document.body.appendChild(page);
const heard = [];
['input', 'change'].forEach((type) => page.addEventListener(type, (e) => heard.push(`${type}:${e.target.closest('[id]').id}`)));

// Each question answered as confirmAnswer says (#292): Discard, or Keep editing.
let confirmAnswer = true;
answerQuestions(() => String(confirmAnswer));
const saved = [];
window.addEventListener('mm-settings-saved', (e) => saved.push(e.detail.changed));

await startTab('modelManager');
document.dispatchEvent(new window.Event('DOMContentLoaded'));
const refreshed = forgeRefreshButtons(document, window);

// -------------------------------------------------------------- the gear
// The tab as drawn, not the template: the template's placeholder once
// changed its quotes, and the Generations tab's gear said "TAB" (0.44.21).
for (const [file, tab] of [['tab_model_manager.py', 'model_manager'], ['tab_civitai_browser.py', 'civitai_browser'],
                           ['tab_generations.py', 'generations']]) {
    const markup = tabMarkup(`model_manager/ui/${file}`);
    check(`${file} has the gear, opening the one window, saying which tab it is in`,
          new RegExp(`class="mm-settings-btn"[^>]*data-action="settings\\.open" data-tab="${tab}"`)
              .test(markup), true);
}
check('the gear is in the header', Boolean(document.querySelector('.model-manager-header .mm-settings-btn')), true);

// --------------------------------------------------------------- opening
const $ = (sel) => document.querySelector(sel);
const field = (key) => $(`.mm-settings-field[data-key="${key}"]`);
const shown = (key) => Boolean(field(key)) && !field(key).hidden;
const status = () => $('#mm_settings_status').textContent;
function type(el, value) {
    el.value = value;
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
}
function pick(el) {
    el.checked = true;
    el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

await call('settings.open');
check('it opens', $('#mm_settings')?.open, true);
check('on the page body, outside anything Gradio redraws', $('#mm_settings')?.parentElement, document.body);
check('asking the server, each time it opens', settingsAsked, 1);

const titles = Array.from(document.querySelectorAll('#mm_settings_nav [data-act="group"] > span:first-child'))
    .map((s) => s.textContent);
check('the text encoder and VAE table is asked for too', tableAsked.length, 1);
check('grouped as the registry groups them, in its order - What\'s new first, then Tabs (#320)',
      titles, ["What's new", 'Tabs', 'Civitai account', 'Downloads', 'Pages and cards', 'What is hidden', 'Send',
               'Generations', 'Files and folders', 'Sync and queue', 'Updates', 'Access']);
check('no group title above the list: the left pane says which group shows (#344)',
      document.querySelectorAll('.mm-settings-group-title, #mm_settings_body h4').length, 0);
// The window as the proof of concept drew it (#320): the groups on the left,
// each with its count, What's new first; one group on the right (#344).
const navEntries = () => Array.from(document.querySelectorAll('#mm_settings_nav [data-act="group"]'))
    .map((b) => [b.querySelector('span')?.textContent, b.querySelector('.mm-settings-count')?.textContent ?? null,
                 b.getAttribute('aria-current')]);
const shownSections = () => Array.from(document.querySelectorAll('.mm-settings-section[data-section]'))
    .filter((s) => !s.hidden).map((s) => s.dataset.section);
const countOf = (id) => Array.from(document.querySelectorAll(`.mm-settings-section[data-section="${id}"] .mm-settings-field`))
    .filter((f) => !f.hidden).length;
const labelOf = (id) => ANSWER.groups.find((g) => g.id === id)?.label;
check('two panes: the groups on the left, What\'s new first, each group with the count it shows; the first picked',
      [Boolean($('.mm-settings-panes #mm_settings_nav')), navEntries()],
      [true, [["What's new", null, 'false'], ...Array.from(document.querySelectorAll('.mm-settings-section[data-section]'))
          .map((s) => [labelOf(s.dataset.section), String(countOf(s.dataset.section)),
                       String(s.dataset.section === 'tabs')])]]);
check('opened with nothing named: the first group alone on the right, not every group (#344)',
      [shownSections(), $('[data-whats-new]')?.hidden], [['tabs'], true]);
const pressGroup = (id) => $(`#mm_settings_nav [data-group="${id}"]`)?.click();
pressGroup('pages_and_cards');
check('a group pressed: it alone, marked current', [shownSections(), navEntries().find(([, , c]) => c === 'true')?.[0]],
      [['pages_and_cards'], 'Pages and cards']);
pressGroup('pages_and_cards');
check('pressed again: it stays, not every group (#344)', shownSections(), ['pages_and_cards']);
// A row: name, badges and tags, the description under it, the control on
// the right - or, too wide for that, across the row.
const inCtl = (key, sel) => Boolean(field(key)?.querySelector(`.mm-settings-ctl ${sel}`));
const inWide = (key, sel) => Boolean(field(key)?.querySelector(`.mm-settings-wide-ctl ${sel}`));
check('a switch, a number and a choice on the right; card size, the download folder and the key across',
      [inCtl('model_manager_preview_least_nsfw', 'input[type="checkbox"]'), inCtl('model_manager_page_size', 'input[type="range"]'),
       inCtl('model_manager_page_size', 'input[type="number"]'), inCtl('model_manager_generations_grid', '.mm-settings-seg input[type="radio"]'),
       inWide('model_manager_card_size', '.mm-settings-cardsize'), inWide('model_manager_civitai_folder_template', 'input'),
       inWide('model_manager_civitai_api_key', 'input[type="password"]')],
      [true, true, true, true, true, true, true]);
// A folder's full path across the row; empty, its hint the folder the
// server would use (#345).
const FOLDER_KEYS = ['model_manager_thumbnails_folder', 'model_manager_queue_inputs_dir',
                     'model_manager_generations_inputs_dir'];
check('the thumbnail, queued tasks\' and start images\' folders across the row, not on the right (#345)',
      FOLDER_KEYS.map((key) => [inWide(key, 'input[type="text"]'), inCtl(key, 'input')]),
      FOLDER_KEYS.map(() => [true, false]));
check('empty, each box\'s hint is the folder the server says it would use (#345)',
      FOLDER_KEYS.map((key) => field(key)?.querySelector('input[type="text"]')?.placeholder),
      FOLDER_KEYS.map((key) => DEFAULT_FOLDERS[key]));
check('the description under the name, on the left',
      field('model_manager_page_size')?.querySelector(':scope > .mm-settings-name + .mm-settings-ctl + .mm-settings-help') !== null,
      true);
// Each setting in one group, and none left over: a setting the registry has
// no group for cannot be declared (settings_registry_test).
check('every setting drawn once, in a group', ORDER.filter((k) => !k.startsWith('model_manager_modules_'))
    .every((k) => document.querySelectorAll(`.mm-settings-section .mm-settings-field[data-key="${k}"]`).length === 1), true);

// ------------------------------------------------------------- the tabs
// Each tab's switch, in one group, first, in the WebUI's tab order (#185),
// named "X Tab" (#320).
const TAB_KEYS = ['model_manager_queue_enabled', 'model_manager_record_generations', 'model_manager_gallery_tab',
                  'model_manager_model_manager_enabled', 'model_manager_civitai_browser_enabled'];
const nameOf = (key) => field(key)?.querySelector('.mm-settings-label')?.textContent;
check('Tabs holds the five switches, in the order of the tabs, each named "X Tab"',
      [Array.from(document.querySelectorAll('.mm-settings-section[data-section="tabs"] .mm-settings-field'))
          .map((f) => f.dataset.key), TAB_KEYS.map(nameOf)],
      [TAB_KEYS, ['Queue Tab', 'Generations Tab', 'Civitai Images Tab', 'Model Manager Tab', 'Civitai Browser Tab']]);
// A setting shows while a tab it needs is on, and a group while one of its
// settings does: switched off in the window, they go at once; the rest stay.
// A group with a setting shown, as the left pane counts it: one alone is on the right.
const sectionShown = (id) => Number($(`#mm_settings_nav [data-group="${id}"] .mm-settings-count`)?.textContent) > 0;
const SECTION_IDS = ANSWER.groups.map((g) => g.id);
const tickTab = (key, on) => {
    const box = field(key).querySelector('input[type="checkbox"]');
    box.checked = on;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
};
tickTab('model_manager_model_manager_enabled', false);
tickTab('model_manager_civitai_browser_enabled', false);
check('the Model Manager and the Civitai Browser off: every group stays, for Generations, the Queue and Send',
      SECTION_IDS.filter(sectionShown), SECTION_IDS);
check('but their own settings go', shown('model_manager_page_size'), false);
// Only a sync started in the Model Manager hashes several files at once;
// every download's sync keeps a version's images, Send's too (#320, R6).
check('Files hashed at once goes with the Model Manager; Number of images stored per version stays, for every download',
      [shown('model_manager_hash_threads'), shown('model_manager_sync_images_per_version')], [false, true]);
tickTab('model_manager_record_generations', false);
check('Generations off too: the groups with nothing left go',
      SECTION_IDS.filter(sectionShown), ['tabs', 'civitai_account', 'downloads', 'send', 'files', 'sync_and_queue', 'updates',
                                     'access']);
check('the picked group, Pages and cards, emptied: the first with a setting shown instead (#344)',
      [shownSections(), navEntries().find(([, , c]) => c === 'true')?.[0]], [['tabs'], 'Tabs']);
tickTab('model_manager_gallery_tab', true);
check('the Civitai Images tab on: its pages, cards and hidden images come back, and how many of its images load at once',
      [SECTION_IDS.filter(sectionShown).includes('pages_and_cards'), SECTION_IDS.filter(sectionShown).includes('hidden'),
       shown('model_manager_civitai_images_at_once')], [true, true, true]);
TAB_KEYS.forEach((key) => tickTab(key, true));
check('all on again: every group', SECTION_IDS.filter(sectionShown), SECTION_IDS);
// The Gallery's switch back to off, as it was: the counts below are of other changes.
tickTab('model_manager_gallery_tab', false);

// "What's new": every note that applies, dismissed ones too, by version -
// where a note dismissed in a tab can be read again. Collapsed.
const whatsNew = () => $('[data-whats-new]');
await waitFor('the notes', () => $('#mm_settings_notes')?.querySelector('[data-settings-note]'));
check('What\'s new lists the notes by version, newest first, dismissed ones too - shown only when pressed',
      [!whatsNew().hidden,
       Array.from($('#mm_settings_notes').querySelectorAll('.mm-settings-notes-version')).map((v) => v.textContent),
       Array.from($('#mm_settings_notes').querySelectorAll('[data-settings-note] strong')).map((t) => t.textContent)],
      [false, ['0.40.13', '0.40.11'], ['Pin the models you come back to', 'Run Scan Disk once']]);
check('with its window name, not Forge\'s', nameOf('model_manager_page_size'), 'Models per page');

// Tab headings inside a group (#320): settings for several tabs first, then
// each tab's; a row's tag that repeats its heading is left out.
const headingOf = (key) => {
    let at = field(key)?.previousElementSibling;
    while (at && !at.classList.contains('mm-settings-subheading')) at = at.previousElementSibling;
    return at?.textContent ?? null;
};
const tagsOf = (key) => Array.from(field(key)?.querySelectorAll('.mm-settings-tag') || []).map((t) => t.textContent);
const subheadings = (id) => Array.from(document.querySelectorAll(
    `.mm-settings-section[data-section="${id}"] .mm-settings-subheading`)).map((h) => h.textContent);
check('Pages and cards: shared across tabs first, then each tab in the WebUI\'s order',
      subheadings('pages_and_cards'),
      ['Shared across tabs', 'Generations Tab', 'Civitai Images Tab', 'Model Manager Tab', 'Civitai Browser Tab']);
check('the two "Models per page" under their tabs\' headings, no tag repeating it',
      [headingOf('model_manager_page_size'), headingOf('model_manager_civitai_page_size'),
       tagsOf('model_manager_page_size'), tagsOf('model_manager_civitai_page_size')],
      ['Model Manager Tab', 'Civitai Browser Tab', [], []]);
check('a shared setting says the tabs it acts in', tagsOf('model_manager_card_videos_play'),
      ['Model Manager Tab', 'Civitai Browser Tab']);
check('no headings where every setting falls under one, nor in Tabs', [subheadings('downloads'), subheadings('tabs')], [[], []]);
check('a state is a badge, not part of the name',
      [nameOf('model_manager_civitai_sfw_fill_page'),
       field('model_manager_civitai_sfw_fill_page')?.querySelector('.mm-settings-badge')?.textContent],
      ['Fill each page with models when hiding NSFW models', 'Not recommended']);

// How many of Civitai's images load at once (#213): in the account group,
// shown with or without a key, a box with no slider.
const AT_ONCE = 'model_manager_civitai_images_at_once';
const greyed = (key) => Boolean(field(key)?.classList.contains('mm-settings-off'));
const why = (key) => field(key)?.querySelector('.mm-settings-under')?.textContent ?? '';
check('Civitai images at once: in Civitai account, with its name, shown without a key',
      [field(AT_ONCE)?.closest('.mm-settings-section')?.dataset.section, nameOf(AT_ONCE), shown(AT_ONCE), greyed(AT_ONCE)],
      ['civitai_account', 'How many gallery images load in parallel', true, false]);
check('a number box, no slider', [!!field(AT_ONCE)?.querySelector('input[type="number"]'),
                                  !!field(AT_ONCE)?.querySelector('input[type="range"]')], [true, false]);

// How many downloads run at once (#279): first in Downloads, shown without a
// key - a download needs none - a slider.
const DOWNLOADS = 'model_manager_downloads_at_once';
const groupKeys = (id) => Array.from(document.querySelectorAll(
    `.mm-settings-section[data-section="${id}"] .mm-settings-field`)).map((f) => f.dataset.key);
check('How many downloads in parallel: first in Downloads, with its name, shown without a key',
      [groupKeys('downloads')[0], nameOf(DOWNLOADS), shown(DOWNLOADS)], [DOWNLOADS, 'How many downloads in parallel', true]);
check('a slider from 1 to 10', ['min', 'max'].map((a) => field(DOWNLOADS)?.querySelector('input[type="range"]')?.getAttribute(a)),
      ['1', '10']);

// A file in parts (#282): the switch after How many downloads in parallel, then how many
// connections - a slider from 2, the switch being the only off. Since #470 a folder of
// Model folders can download in parts with the switch off, over this number: it is no
// child of the switch, and stays live with the switch off (the plan's check 30).
const IN_PARTS = 'model_manager_download_in_parts';
const CONNECTIONS = 'model_manager_connections_per_file';
check('in parts: after How many downloads in parallel, the switch, then the connections under it, with their names',
      [groupKeys('downloads').slice(1, 3), [IN_PARTS, CONNECTIONS].map(nameOf),
       field(CONNECTIONS)?.classList.contains('mm-settings-child')],
      [[IN_PARTS, CONNECTIONS], ['Download large files in parts', 'Connections per file'], false]);
const connectionsSlider = () => field(CONNECTIONS)?.querySelector('input[type="range"]');
check('the connections: a slider from 2 to 16, at 4, live while the switch is on',
      [connectionsSlider()?.getAttribute('min'), connectionsSlider()?.getAttribute('max'), connectionsSlider()?.value,
       shown(CONNECTIONS), greyed(CONNECTIONS), why(CONNECTIONS)], ['2', '16', '4', true, false, '']);
tickTab(IN_PARTS, false);
check('30. the switch off: the connections still live - a folder ticked In parts uses them - their value kept',
      [shown(CONNECTIONS), greyed(CONNECTIONS), why(CONNECTIONS), connectionsSlider()?.value],
      [true, false, '', '4']);
tickTab(IN_PARTS, true);
check('on again: live', [greyed(CONNECTIONS), why(CONNECTIONS)], [false, '']);

// Send's highest clip skip (#339): under its switch, greyed while Send takes
// no clip skip, its value kept.
const CLIP_SKIP = 'model_manager_send_clip_skip';
const CLIP_SKIP_MAX = 'model_manager_send_clip_skip_max';
const highestSlider = () => field(CLIP_SKIP_MAX)?.querySelector('input[type="range"]');
check('the highest clip skip: a slider from 1 to 12, at 6, live while Send takes the image\'s',
      [highestSlider()?.getAttribute('min'), highestSlider()?.getAttribute('max'), highestSlider()?.value,
       shown(CLIP_SKIP_MAX), greyed(CLIP_SKIP_MAX)], ['1', '12', '6', true, false]);
tickTab(CLIP_SKIP, false);
check('the switch off: greyed, its value kept', [shown(CLIP_SKIP_MAX), greyed(CLIP_SKIP_MAX), highestSlider()?.value],
      [true, true, '6']);
tickTab(CLIP_SKIP, true);
check('on again: live', greyed(CLIP_SKIP_MAX), false);

// The tile reading, a choice of two saved as words, drawn as a switch.
const READING = 'model_manager_generations_reading';
check('reading tiles: a switch, on for Single pass, with its Alpha badge',
      [field(READING)?.querySelector('input[type="checkbox"]')?.checked, nameOf(READING),
       field(READING)?.querySelector('.mm-settings-badge')?.textContent], [true, 'Read tiles in one pass', 'Alpha']);

// -------------------------------------------------------- what is shown
check('requests per second is greyed without an API key, saying why',
      [shown('model_manager_civitai_requests_per_second'), greyed('model_manager_civitai_requests_per_second'),
       why('model_manager_civitai_requests_per_second')], [true, true, 'Applies once an API key is set.']);
type(field('model_manager_civitai_api_key').querySelector('input'), 'a-new-key');
check('and live once one is typed', greyed('model_manager_civitai_requests_per_second'), false);

check('with the word list, the trained model\'s share is greyed, saying for what',
      [greyed('model_manager_nsfw_prompt_model_percent'), why('model_manager_nsfw_prompt_model_percent')],
      [true, 'Applies while “How to catch explicit images rated PG” is Trained model.']);
check('the words are live', [shown('model_manager_nsfw_prompt_words'), greyed('model_manager_nsfw_prompt_words')],
      [true, false]);
pick(field('model_manager_nsfw_detection').querySelector('input[data-index="0"]'));
check('with the trained model, its share is live', greyed('model_manager_nsfw_prompt_model_percent'), false);
check('and the words still, since they apply with it too', greyed('model_manager_nsfw_prompt_words'), false);

// The Generations tab's own explicit-images setting, in What is hidden under
// its tab's heading - shown only while generations are recorded, there being
// no tab otherwise.
const GEN_NSFW = 'model_manager_generations_hide_nsfw';
const recording = () => field('model_manager_record_generations').querySelector('input[type="checkbox"]');
check('the Generations tab\'s setting is in What is hidden, under its tab, with its name',
      [field(GEN_NSFW)?.closest('.mm-settings-section')?.dataset.section, headingOf(GEN_NSFW), nameOf(GEN_NSFW)],
      ['hidden', 'Generations Tab', 'Hide explicit images by default']);
check('shown while generations are recorded', shown(GEN_NSFW), true);
// Whether a delete takes the files too, to begin with (#107): in
// Generations, shared by the Generations tab and a model's Your generations.
const GEN_DELETE = 'model_manager_generations_delete_files';
check('the delete setting is in Generations, shared across tabs, with its name and tabs',
      [field(GEN_DELETE)?.closest('.mm-settings-section')?.dataset.section, headingOf(GEN_DELETE), nameOf(GEN_DELETE),
       tagsOf(GEN_DELETE)],
      ['your_generations', 'Shared across tabs', 'Delete files by default when deleting generations', ['Generations Tab', 'Model Manager Tab']]);
check('shown while generations are recorded, too', shown(GEN_DELETE), true);

// Images as uploaded, not resized (#192): both in Pages and cards, shared.
check('the two image-size settings are in Pages and cards, shared, with their names',
      ['model_manager_gallery_originals', 'model_manager_card_originals'].map((key) =>
          [field(key)?.closest('.mm-settings-section')?.dataset.section, headingOf(key), nameOf(key)]),
      [['pages_and_cards', 'Shared across tabs', 'Full-size images in galleries'],
       ['pages_and_cards', 'Shared across tabs', 'Full-size images on model cards']]);
recording().checked = false;
recording().dispatchEvent(new window.Event('change', { bubbles: true }));
check('hidden when they are not', shown(GEN_NSFW), false);
check('and the delete setting with it', shown(GEN_DELETE), false);
recording().checked = true;
recording().dispatchEvent(new window.Event('change', { bubbles: true }));

// -------------------------------------------------------------- changes
check('two changes so far, counted', status(), '2 unsaved changes');
check('each marked', ['model_manager_civitai_api_key', 'model_manager_nsfw_detection']
    .every((k) => field(k).classList.contains('mm-settings-changed')), true);
type(field('model_manager_nsfw_prompt_model_percent').querySelector('input[type="number"]'), '3');
pick(field('model_manager_nsfw_detection').querySelector('input[data-index="1"]'));
check('a greyed setting\'s change still counts', status(), '2 unsaved changes');
check('as it would: it is greyed, and changed',
      [greyed('model_manager_nsfw_prompt_model_percent'),
       field('model_manager_nsfw_prompt_model_percent').classList.contains('mm-settings-changed')], [true, true]);

const size = field('model_manager_page_size');
type(size.querySelector('input[type="range"]'), '30');
check('the slider and its box say the same', size.querySelector('input[type="number"]').value, '30');
check('three changes', status(), '3 unsaved changes');

size.querySelector('.mm-settings-reset').click();
check('reset puts back the default', field('model_manager_page_size').querySelector('input[type="number"]').value, '20');
check('which is no change', status(), '2 unsaved changes');
type(field('model_manager_page_size').querySelector('input[type="number"]'), '30');

field('model_manager_card_size').querySelector('[data-w="160"]').click();
check('a card size preset sets both sides',
      Array.from(field('model_manager_card_size').querySelectorAll('input')).map((i) => i.value), ['160', '224']);
// ------------------------------------------------------------ card preview
// One row of the tab's own cards at the size being set: as many as fit, and
// only as many models asked for as that.
const row = () => field('model_manager_card_size').querySelector('.mm-settings-card-row');
const cardCount = () => row().querySelectorAll('.model-card').length;
const settle = () => new Promise((r) => setTimeout(r, 80));     // the preview's wait, and a margin
check('there is no preview until asked for', [row().hidden, cardCount()], [true, 0]);
const rowWidth = 700;       // what the dialog gives the row; linkedom lays nothing out
Object.defineProperty(Object.getPrototypeOf(row()), 'clientWidth', {
    configurable: true,
    get() { return this.classList?.contains('mm-settings-card-row') ? rowWidth : 0; },
});
modelsAsked.length = 0;
field('model_manager_card_size').querySelector('[data-card-show]').click();
await waitFor('the preview', () => cardCount() > 0);
check('Show preview draws the tab\'s own cards', row().hidden, false);
check('as many as fit in one row: 700px holds four 160px cards and their gaps', cardCount(), 4);
check('at the size being set', [row().style.getPropertyValue('--mm-card-width'),
                                row().style.getPropertyValue('--mm-card-height')], ['160px', '224px']);
check('asking the library for exactly that many, the tab having none loaded', modelsAsked, ['4']);

const [width] = field('model_manager_card_size').querySelectorAll('input');
type(width, '300');
await settle();
check('a wider card fits fewer', cardCount(), 2);
check('and needs no more models', modelsAsked, ['4']);
type(width, '100');
await settle();
check('a narrower one fits more: 700px holds six 100px cards', cardCount(), 6);
check('asking only for the difference\'s worth - six, once', modelsAsked, ['4', '6']);
type(width, '4');
await settle();
check('a size passed through while typing is not drawn',
      [cardCount(), field('model_manager_card_size').querySelector('.mm-settings-card-note').textContent
          .startsWith('Too small to preview')], [0, true]);
field('model_manager_card_size').querySelector('[data-card-show]').click();
check('Hide preview hides it', row().hidden, true);
field('model_manager_card_size').querySelector('[data-w="160"]').click();

// --------------------------------------------------------------- search
type($('#mm_settings_search'), 'least explicit');
check('What\'s new is not a setting: a search leaves it out', whatsNew().hidden, true);
check('searching shows only what matches', ORDER.filter(shown), ['model_manager_preview_least_nsfw']);
// A tab's name finds the settings that act in it, by their tags (#320).
type($('#mm_settings_search'), 'queue tab');
// Word by word, three more hold both words apart: How many gallery images load in parallel
// ("queues the rest", "the Civitai Images tab"), How many downloads in parallel ("in the
// queue", and "Tab" in its tags), and Queue a generation with several checkpoints ("in the
// Queue", and "Tab" in its tags). Keep past notices has the Queue Tab among its tags, as it
// has every tab's (#357). The views' tabs are searched too (#427): the presets are listed
// for the Queue, and Send with a picked checkpoint's usual settings holds "to queue them"
// and, listed for the tabs that send, "Tab".
check('a tab\'s name finds what acts in it', ORDER.filter(shown),
      ['model_manager_queue_enabled', 'model_manager_civitai_images_at_once', 'model_manager_downloads_at_once',
       'model_manager_queue_several', 'model_manager_send_usual_settings', 'model_manager_keep_past_notices',
       'model_manager_modules_flux', 'model_manager_modules_lumina', 'model_manager_modules_zit',
       'model_manager_modules_wan', 'model_manager_modules_qwen', 'model_manager_database_path', 'model_manager_queue_inputs_dir', 'model_manager_queue_ask_above',
       'model_manager_check_updates', 'model_manager_refuse_unknown_names', 'model_manager_other_host_names']);
// And what is listed for a tab whose images Send sends, though tagged Send (#427).
type($('#mm_settings_search'), 'generations tab');
check('48. a tab\'s name finds what its view lists: Use the image\'s Clip skip for the Generations tab',
      shown('model_manager_send_clip_skip'), true);
// Every word typed, in any order (#320): as one piece, "queue folder" found nothing.
type($('#mm_settings_search'), 'queue folder');
// How many downloads in parallel holds both since #470: "the queue", and a folder of Model folders.
check('every word typed, in any order, finds a setting holding them apart', ORDER.filter(shown),
      ['model_manager_downloads_at_once', 'model_manager_database_path', 'model_manager_queue_inputs_dir']);
type($('#mm_settings_search'), 'folder queue');
check('in either order', ORDER.filter(shown),
      ['model_manager_downloads_at_once', 'model_manager_database_path', 'model_manager_queue_inputs_dir']);
type($('#mm_settings_search'), '');
// Send's presets under a heading of their own, its explanation under it
// (#320); both go with the presets, the Clip skip settings left.
const sendHeading = () => $('[data-section="send"] .mm-settings-subheading');
const sendIntro = () => $('[data-section="send"] .mm-settings-intro');
const sendRows = () => Array.from($('[data-section="send"] .mm-settings-fields')?.children || []);
check('Send\'s presets under their heading, the explanation under it, after Clip skip',
      [sendHeading()?.querySelector('.mm-settings-presets-title')?.textContent, sendHeading()?.nextElementSibling === sendIntro(),
       sendHeading()?.hidden,
       sendIntro()?.hidden, sendRows().indexOf(field('model_manager_send_clip_skip_max')) < sendRows().indexOf(sendHeading())],
      ['Text encoders and VAE', true, false, false, true]);
type($('#mm_settings_search'), 'highest clip skip');
check('a search leaving Clip skip alone hides the presets\' heading and explanation too',
      [shown('model_manager_send_clip_skip_max'), sendHeading()?.hidden, sendIntro()?.hidden], [true, true, true]);
type($('#mm_settings_search'), '');

// ------------------------------------------------------ closing, saving
confirmAnswer = false;
$('[data-act="cancel"]').click();
check('closing with changes asks, and stays open when told to', $('#mm_settings').open, true);

heard.length = 0;
$('#mm_settings_save').click();
await waitFor('the save', () => saved.length === 1);
check('a save sends what changed, and only that', posted[0], {
    model_manager_civitai_api_key: 'a-new-key',
    model_manager_page_size: 30,
    model_manager_card_size: '160x224',
    model_manager_nsfw_prompt_model_percent: 3,
});
check('the window closes', $('#mm_settings').open, false);
check('and the tabs are told what changed', saved[0].sort(), Object.keys(posted[0]).sort());
check('the Settings page\'s own fields are set to what was saved',
      Array.from(document.querySelectorAll('#setting_model_manager_page_size input')).map((i) => i.value), ['30', '30']);
check('as if typed there, so Gradio takes them',
      heard.includes('input:setting_model_manager_page_size'), true);

// ------------------------------------------- the window's Save, refused
// Its post moved into a helper it shares with settings.save (#357): what a
// refused save, or a server not reached, does in the window stays as it was.
// A guard, passing on the code before as after. Its posts are taken back
// after, as the checks below read the posts by place.
const postedBeforeRefused = posted.length;
const forgePageSize = () => Array.from(document.querySelectorAll('#setting_model_manager_page_size input')).map((i) => i.value);
const sizeError = () => field('model_manager_page_size')?.querySelector('.mm-settings-error')?.textContent;
saveRefused = { model_manager_page_size: 'is above 100' };
await call('settings.open');
type(field('model_manager_page_size').querySelector('input[type="number"]'), '35');
$('#mm_settings_save').click();
await waitFor('the refusal drawn', () => sizeError() === 'is above 100');
check('the window\'s Save refused: the reason under its setting, the window open, the page told nothing, Forge\'s page as it was',
      [sizeError(), $('#mm_settings').open, saved.length, forgePageSize()], ['is above 100', true, 1, ['30', '30']]);
saveRefused = null;
saveUnreached = true;
$('#mm_settings_save').click();
await waitFor('the failed post', () => posted.length === postedBeforeRefused + 2);
await new Promise((r) => setTimeout(r, 50));
// Its "Not saved:" line was written over at once by the count of unsaved
// changes, from the window's first version until #357.
check('and a server not reached: the window open, "Not saved:" and why, the page told nothing',
      [$('#mm_settings').open, status(), saved.length], [true, 'Not saved: Failed to fetch', 1]);
saveUnreached = false;
saveFailed = 'the disk is full';
$('#mm_settings_save').click();
await waitFor('the failed post', () => posted.length === postedBeforeRefused + 3);
await new Promise((r) => setTimeout(r, 50));
check('and an error the server names no setting for: "Not saved:" and its words, kept in the footer',
      [$('#mm_settings').open, status(), saved.length], [true, 'Not saved: the disk is full', 1]);
saveFailed = null;
confirmAnswer = true;
$('[data-act="cancel"]').click();
await waitFor('the window closed', () => !$('#mm_settings').open);
posted.length = postedBeforeRefused;

// ------------------------------------------------ one window, both tabs
// The tabs share the module's one copy (#53), so one window.
const before = (await sharedModule('settings.mjs')).settingsWindow();
check('the other tab, importing the module too, gets the same window',
      (await sharedModule('settings.mjs')).settingsWindow(), before);
await call('settings.open');
check('which is drawn once', document.querySelectorAll('#mm_settings').length, 1);
check('and opens with what the server has now', field('model_manager_page_size')
    .querySelector('input[type="number"]').value, '30');
check('with nothing changed', status(), '');

// ---------------------------------------------------------- testing the key
const keyField = () => field('model_manager_civitai_api_key');
const keyResult = () => [keyField().querySelector('#mm_settings_key_test').textContent,
                         keyField().querySelector('#mm_settings_key_test').dataset.tone];
async function testKey() {
    const before = keyTested.length;
    keyField().querySelector('[data-act="test-key"]').click();
    await waitFor('the key test', () => keyTested.length > before
        && !keyResult()[0].startsWith('Testing'));
}
await testKey();
check('with nothing typed, Test asks about the saved key', keyTested[keyTested.length - 1], {});
check('and says it works, and whose it is', keyResult(),
      ['The saved key works: signed in as someone.', 'good']);

type(keyField().querySelector('input'), 'wrong-key');
check('typing a new key clears what was said of the old one', keyResult()[0], '');
await testKey();
check('a typed key is tested before it is saved', keyTested[keyTested.length - 1], { key: 'wrong-key' });
check('and a refusal says so', keyResult(), ['Civitai refused the key typed here.', 'bad']);

type(keyField().querySelector('input'), 'down-key');
await testKey();
check('Civitai not answering is not a refused key', keyResult(), ['Could not reach Civitai: Connection error.', 'warn']);

// An answer for a key that has since been changed is not shown for the new one.
let release;
keyAnswerReady = new Promise((r) => { release = r; });
keyField().querySelector('[data-act="test-key"]').click();
check('while Civitai is asked, the window says so', keyResult()[0], 'Testing...');
type(keyField().querySelector('input'), 'good-key');
release();
await new Promise((r) => setTimeout(r, 50));
check('and an answer for a key since changed is dropped', keyResult()[0], '');
keyAnswerReady = Promise.resolve();

// Typed in and emptied again, the box is no change: the saved key stays (#397).
type(keyField().querySelector('input'), '');
check('the key box emptied again is no change', status(), '');
check('and what needs a key stays usable, the saved key held',
      greyed('model_manager_civitai_requests_per_second'), false);
await testKey();
check('and Test asks about the saved key again', keyTested[keyTested.length - 1], {});
type(keyField().querySelector('input'), '   ');
check('nor is a box of spaces alone', status(), '');
check('which leaves what needs a key usable too', greyed('model_manager_civitai_requests_per_second'), false);
await testKey();
check('and Test then asks about the saved key, not the spaces', keyTested[keyTested.length - 1], {});

keyField().querySelector('[data-act="forget"]')?.click();
await testKey();
check('with the key removed, there is none to test', keyResult()[0], 'No key to test: type one, or save one first.');
type(keyField().querySelector('input'), 'x');
type(keyField().querySelector('input'), '');
check('after Remove, a box typed in and emptied still removes the key', status(), '1 unsaved change');

// Leave the key as it was: close without saving, and open again.
confirmAnswer = true;
$('[data-act="cancel"]').click();
await call('settings.open');

// -------------------------------------------- text encoders and VAE table
const block = (name) => field(`model_manager_modules_${name}`);
const choice = (name, file) => block(name)?.querySelector(`select[data-file="${file}"]`);
function choose(name, file, value) {
    const select = choice(name, file);
    select.value = value;
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
}
const said = (name) => block(name).querySelector('.mm-settings-extra').textContent.trim();
// What the window holds for a preset, read as a person would: Edit as text.
async function asText(name) {
    block(name).querySelector('[data-modules-text]').click();
    const value = block(name).querySelector(`input[data-key="model_manager_modules_${name}"]`).value;
    block(name).querySelector('[data-modules-text]').click();
    await waitFor('the table again', () => Boolean(block(name).querySelector('select')));
    return value;
}
const drafted = () => Object.fromEntries(['flux', 'lumina', 'zit', 'wan', 'qwen'].map((n) => [n,
    block(n).classList.contains('mm-settings-changed')]));

check('one block per preset this WebUI has, and none for one it lacks',
      ['flux', 'klein', 'lumina', 'zit', 'wan', 'qwen'].map((n) => Boolean(block(n))),
      [true, false, true, true, true, true]);
check('a row per file, choosing among the installed files of its kind, or Automatic',
      Array.from(choice('flux', 'ae').options).map((o) => o.textContent.trim()),
      ['Automatic: ae.safetensors', 'ae.safetensors (full)', 'ae_fp8.safetensors (fp8)']);
check('a preset of several models says which use each file',
      block('flux').querySelector('[data-file="t5xxl"] .mm-settings-module-for').textContent, 'Flux.1, Chroma');
check('a file nothing installed is gives its download links instead',
      block('lumina').querySelector('[data-file="gemma2_2b"] a')?.getAttribute('href'), 'https://example.invalid/gemma2_2b');
check('and a link that is not http or https as its words, no link',
      [block('lumina').querySelectorAll('[data-file="gemma2_2b"] a').length,
       block('lumina').querySelector('[data-file="gemma2_2b"] .mm-settings-module-choice')?.textContent.includes('a mirror')],
      [1, true]);
check('what the setting names is chosen', choice('lumina', 'ae').value, 'ae_fp8.safetensors');
check('and a name nothing installed matches is kept, and says why',
      block('flux').querySelector('.mm-settings-kept').textContent.replace(/\s+/g, ' ').trim(),
      'old_t5.safetensors not installed ×');

choose('flux', 'ae', 'ae.safetensors');
check('a row on Automatic that picks that file already stays on Automatic', choice('zit', 'ae').value, '');
check('a row set by hand keeps its own choice', choice('lumina', 'ae').value, 'ae_fp8.safetensors');
check('and the window says so', said('flux'), 'Lumina Image 2.0 (ae_fp8.safetensors) kept its own choice.');
check('the preset holds the chosen file, then the names it kept',
      await asText('flux'), 'ae.safetensors, old_t5.safetensors');

choose('flux', 'ae', 'ae_fp8.safetensors');
check('a row with nothing chosen that would pick another file is given this one',
      choice('zit', 'ae').value, 'ae_fp8.safetensors');
check('and the window says where', said('flux'), 'Also set for Z-Image.');
check('which is a change to that preset too', drafted(), { flux: true, lumina: false, zit: true, wan: false, qwen: false });

choose('wan', 'wan21_vae', 'qwen_image_vae_fp8.safetensors');
check('a file of the same shape but another file is not filled in: Qwen-Image\'s VAE is not Wan\'s',
      [choice('qwen', 'qwen_image_vae').value, said('wan')], ['', '']);
choose('wan', 'wan21_vae', '');
check('back to Automatic is no change', drafted().wan, false);

block('flux').querySelector('[data-kept-remove]').click();
check('a kept name can be removed', await asText('flux'), 'ae_fp8.safetensors');

block('zit').querySelector('.mm-settings-reset').click();
check('reset puts a preset back on Automatic', [choice('zit', 'ae').value, drafted().zit], ['', false]);

block('flux').querySelector('[data-modules-text]').click();
const text = block('flux').querySelector('input[data-key="model_manager_modules_flux"]');
check('a preset can be edited as text, the table\'s choices written out', text?.value, 'ae_fp8.safetensors');
type(text, 'ae_fp8.safetensors, t5xxl_fp8');
block('flux').querySelector('[data-modules-text]').click();
await waitFor('the table again', () => Boolean(choice('flux', 't5xxl')));
check('and back in the table, the server reads the text into it',
      [tableAsked[tableAsked.length - 1], choice('flux', 't5xxl').value],
      [JSON.stringify({ flux: 'ae_fp8.safetensors, t5xxl_fp8' }), 't5xxl_fp8.safetensors']);

$('#mm_settings_save').click();
await waitFor('the second save', () => saved.length === 2);
check('a save sends each preset\'s setting as text, as the Settings page holds it',
      posted[1], { model_manager_modules_flux: 'ae_fp8.safetensors, t5xxl_fp8' });

// ----------------------------------------- judging stored images again
// A save that changes how images are judged has the server judge every
// stored image again. A notice in the corner - the window has closed - shows
// how far it has got, then what changed.
const notice = () => document.querySelector('.mm-restamp');
const noticeText = () => notice()?.querySelector('.mm-notice-text').textContent;
const n = (x) => Number(x).toLocaleString();
check('nothing is shown while nothing is running', notice(), null);

restampStates = [
    { state: 'running', judged: null, total: null },
    { state: 'running', judged: 50000, total: 100000 },
    { state: 'done', changed: 633, total: 100000 },
];
await call('settings.open');
pick(field('model_manager_nsfw_detection').querySelector('input[data-index="0"]'));
$('#mm_settings_save').click();
await waitFor('the notice', () => Boolean(notice()));
check('first, the images are being read: no share yet',
      [noticeText(), notice()?.classList.contains('mm-notice-unknown')], ['Reading stored images...', true]);
await waitFor('the bar', () => noticeText()?.startsWith('Judging'));
check('then how many so far, as a bar', [noticeText(), notice()?.querySelector('.mm-notice-fill').style.width],
      [`Judging stored images again... ${n(50000)} of ${n(100000)}`, '50%']);
await waitFor('the end', () => noticeText()?.startsWith('Done'));
check('then what changed', noticeText(), `Done: ${n(633)} of ${n(100000)} images changed level.`);

restampStates = [{ state: 'done', changed: 633, total: 100000 }];
// A notice goes at its end (#357): taken off the page here, as its time would.
const noticeShown = Boolean(notice());
notice()?.remove();
await call('settings.open');
type(field('model_manager_page_size').querySelector('input[type="number"]'), '40');
$('#mm_settings_save').click();
await waitFor('the save', () => saved.length === 4);
await new Promise((r) => setTimeout(r, 250));          // two restamp polls: none would come
check('a save that changes nothing about judging shows no notice',
      [noticeShown, notice()], [true, null]);

// The delete setting, ticked and saved like any other (#107).
await call('settings.open');
const deleteFiles = field(GEN_DELETE)?.querySelector('input[type="checkbox"]');
if (deleteFiles) {
    deleteFiles.checked = true;
    deleteFiles.dispatchEvent(new window.Event('change', { bubbles: true }));
}
$('#mm_settings_save').click();
await waitFor('the save', () => saved.length === 5);
check('ticked and saved, the delete setting is sent by its key', posted.at(-1),
      { model_manager_generations_delete_files: true });

// How many downloads in parallel, slid to 4 and saved (#279) - after a
// character typed in the key box and deleted, which sent the key emptied (#397).
await call('settings.open');
type(field('model_manager_civitai_api_key').querySelector('input'), 'a');
type(field('model_manager_civitai_api_key').querySelector('input'), '');
const downloadsSlider = field(DOWNLOADS)?.querySelector('input[type="range"]');
if (downloadsSlider) type(downloadsSlider, '4');
$('#mm_settings_save').click();
await waitFor('the save', () => saved.length === 6);
check('How many downloads in parallel, saved as a number by its key', posted.at(-1), { model_manager_downloads_at_once: 4 });
check('and the saved key kept', SETTINGS.model_manager_civitai_api_key.has_value, true);

// ------------------------------------------- from the WebUI's Settings page
// Apply there saves through the same opts.set(), so the same pass runs. Its
// result line says what changed; the notice follows that. While Apply runs,
// Gradio puts its timer in the same element, beside the line the LAST Apply
// left - recorded on a real Settings page:
//   3.48s "0.0s   2 settings changed: model_manager_image_browsing, model_manager_nsfw_detection."
//   3.58s "1 settings changed: model_manager_nsfw_detection."
const { changedOnSettingsPage, restampNotice } = await sharedModule('settings.mjs');
check('the Settings page\'s result line is read for what it changed', [
    changedOnSettingsPage('2 settings changed: model_manager_nsfw_detection, sd_vae.'),
    changedOnSettingsPage('1 settings changed without save: model_manager_nsfw_prompt_words.'),
    changedOnSettingsPage('0 settings changed.'),
    changedOnSettingsPage('Unloaded all models'),
    changedOnSettingsPage('0.1s   1 settings changed: model_manager_nsfw_detection.'),
], [['model_manager_nsfw_detection', 'sd_vae'], ['model_manager_nsfw_prompt_words'], [], [], []]);

const apply = document.getElementById('settings_submit');
const result = document.getElementById('settings_result');
// Apply as Gradio does it: its timer beside the last line, then the new line.
function applied(line) {
    const before = result.textContent;
    apply.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    setTimeout(() => { result.innerHTML = `<span class="timer">0.0s</span>   ${before}`; }, 20);
    setTimeout(() => { result.querySelector('.timer').textContent = '0.1s'; }, 40);
    setTimeout(() => { result.textContent = line; }, 120);
}

notice()?.remove();
result.textContent = '1 settings changed: sd_vae.';
restampStates = [{ state: 'running', judged: 1000, total: 100000 }, { state: 'done', changed: 12, total: 100000 }];
applied('2 settings changed: model_manager_nsfw_detection, sd_vae.');
await waitFor('the notice after Apply, within a second', () => noticeText()?.startsWith('Done: 12'), 20);
check('Apply that changes how images are judged shows the notice, though the last line did not name it',
      noticeText(), `Done: ${n(12)} of ${n(100000)} images changed level.`);

notice()?.remove();
restampStates = [{ state: 'done', changed: 7, total: 100000 }];
applied('1 settings changed: sd_vae.');
await new Promise((r) => setTimeout(r, 300));          // over two restamp polls: none would come
check('and Apply that changes something else does not, though the last line named it',
      notice(), null);

// The same change again: the same line, arrived at through the timer.
result.textContent = '1 settings changed: model_manager_nsfw_prompt_words.';
applied('1 settings changed: model_manager_nsfw_prompt_words.');
await waitFor('the notice, the same line again', () => Boolean(notice()), 20);
check('applying the same change again shows it too', noticeText(), `Done: ${n(7)} of ${n(100000)} images changed level.`);

// The tabs' boxes "Choose the checkpoint at every Send" (#377) keep nothing
// in the browser (#383): a change of their setting, applied on Forge's
// Settings page or saved in the window, writes nothing there - a tick an
// earlier version kept is left as it is, and never read.
const CHOOSE = 'model_manager_send_choose_checkpoint';
const keepBoxes = () => {
    localStorage.setItem('mm_gallery_choose_checkpoint', 'true');
    localStorage.setItem('mm_generations_choose_checkpoint', 'false');
};
const keptBoxes = () => [localStorage.getItem('mm_gallery_choose_checkpoint'),
                         localStorage.getItem('mm_generations_choose_checkpoint')];
const appliedEvents = [];
window.addEventListener('mm-settings-page-applied', (e) => appliedEvents.push(e.detail.changed));
keepBoxes();
applied(`1 settings changed: ${CHOOSE}.`);
await waitFor('the box\'s setting applied', () => appliedEvents.some((c) => c.includes(CHOOSE)), 20);
check('29. its setting applied on the Settings page: the browser\'s storage as it was',
      keptBoxes(), ['true', 'false']);
await call('settings.open');
const chooseBox = field(CHOOSE)?.querySelector('input[type="checkbox"]');
if (chooseBox) {
    chooseBox.checked = !chooseBox.checked;
    chooseBox.dispatchEvent(new window.Event('change', { bubbles: true }));
}
const savesBeforeChoose = saved.length;
$('#mm_settings_save').click();
await waitFor('the box\'s setting saved', () => saved.length > savesBeforeChoose, 20);
check('    saved in the window: as it was too', [Boolean(chooseBox), saved.at(-1), keptBoxes()],
      [true, [CHOOSE], ['true', 'false']]);
// Back to its default, for the counts below.
await call('settings.open');
const chooseAgain = field(CHOOSE)?.querySelector('input[type="checkbox"]');
if (chooseAgain) {
    chooseAgain.checked = !chooseAgain.checked;
    chooseAgain.dispatchEvent(new window.Event('change', { bubbles: true }));
}
const savesBeforeBack = saved.length;
$('#mm_settings_save').click();
await waitFor('the box\'s setting put back', () => saved.length > savesBeforeBack, 20);
localStorage.removeItem('mm_gallery_choose_checkpoint');
localStorage.removeItem('mm_generations_choose_checkpoint');

// Every image judged, the changes being written.
notice()?.remove();
restampStates = [{ state: 'running', judged: 100000, total: 100000 }, { state: 'running', judged: 100000, total: 100000 },
                 { state: 'done', changed: 3, total: 100000 }];
restampNotice().watch();
await waitFor('saving', () => noticeText() === 'Saving the new levels...', 20);
check('once every image is judged, it says the levels are being saved', noticeText(), 'Saving the new levels...');
await waitFor('done after saving', () => noticeText()?.startsWith('Done: 3'), 40);

// ------------------------------------------------- which sections are open
// Every section starts collapsed. Opened from a tab's gear, the ones that tab
// uses are open; from a note's button, only the one it is about, scrolled to.
const present = () => Array.from(document.querySelectorAll('.mm-settings-section[data-section]'))
    .map((s) => s.dataset.section);
const reopen = async (options) => {
    confirmAnswer = true;
    $('[data-act="cancel"]').click();
    // Closed first: Discard is answered a moment later, and would close the window opened again.
    await waitFor('the window closed', () => !$('#mm_settings').open);
    await call('settings.open', options);
};
await reopen();
const band = () => $('#mm_settings_band');
const bandButtons = () => Array.from(band()?.querySelectorAll('[data-act="band"]') || [])
    .map((b) => [b.textContent.trim(), b.getAttribute('aria-pressed')]);
check('opened with nothing named, the first group, and no band', [shownSections(), band()?.hidden], [['tabs'], true]);
// A tab's gear (#320): the band, on that tab's settings - those the server
// lists for it (#427) - their groups open; All settings beside it, with each count.
const drawn = () => ORDER.filter((k) => field(k));
const taggedWith = (tab) => drawn().filter((k) => (ANSWER.settings[k].listed_in || []).includes(tab));
const groupsOf = (keys) => present().filter((id) => keys.some((k) => ANSWER.settings[k].group === id));
// The Civitai Images tab is off here (above): its own setting shows with no band.
const byTabs = () => drawn().filter((k) => k !== 'model_manager_gallery_grid');
// Send is no tab (#427): what Send reads is listed for each tab whose images it
// sends, the presets and Queue several for the Queue too - and none of them
// for the Civitai Browser, which sends nothing.
const SEND_OWN = ['model_manager_send_clip_skip', 'model_manager_send_clip_skip_max', 'model_manager_send_rename_loras',
                  'model_manager_send_choose_checkpoint', 'model_manager_queue_several',
                  'model_manager_send_usual_settings'];
const presetKeys = () => drawn().filter((k) => k.startsWith('model_manager_modules_'));
const shownFrom = async (tab, keys) => { await reopen({ tab }); return keys.filter(shown); };
check('44. from the Generations tab\'s gear: Use the image\'s Clip skip and the Flux.1 preset',
      await shownFrom('generations', ['model_manager_send_clip_skip', 'model_manager_modules_flux']),
      ['model_manager_send_clip_skip', 'model_manager_modules_flux']);
check('45. from the Model Manager\'s: Choose the checkpoint at every Send too',
      await shownFrom('model_manager', ['model_manager_send_clip_skip', 'model_manager_modules_flux',
                                        'model_manager_send_choose_checkpoint']),
      ['model_manager_send_clip_skip', 'model_manager_modules_flux', 'model_manager_send_choose_checkpoint']);
check('46. from the Queue\'s: Queue several and the Flux.1 preset, and none of Send\'s own others',
      await shownFrom('queue', [...SEND_OWN, 'model_manager_modules_flux']),
      ['model_manager_queue_several', 'model_manager_modules_flux']);
// Its images are sent since #458: every setting tagged Send is in its view.
check('47. from the Civitai Browser\'s: Send\'s own settings and the presets, as its images are sent too (#458)',
      await shownFrom('civitai_browser', [...SEND_OWN, ...presetKeys()]), [...SEND_OWN, ...presetKeys()]);
check('47b. and the presets were drawn for 47 to look at: the stand-in\'s five', presetKeys(),
      ['model_manager_modules_flux', 'model_manager_modules_lumina', 'model_manager_modules_zit',
       'model_manager_modules_wan', 'model_manager_modules_qwen']);
for (const [tab, label] of [['model_manager', 'Model Manager Tab'], ['civitai_browser', 'Civitai Browser Tab'],
                            ['generations', 'Generations Tab'], ['queue', 'Queue Tab']]) {
    await reopen({ tab });
    check(`from the ${tab} tab's gear: its settings alone, the first of their groups shown, the band on it`,
          [drawn().filter(shown), shownSections(), band()?.hidden, bandButtons()],
          [taggedWith(tab), groupsOf(taggedWith(tab)).slice(0, 1), false,
           [[`${label} settings ${taggedWith(tab).length}`, 'true'], [`All settings ${byTabs().length}`, 'false']]]);
    // Notices show on every tab, so each tab's settings hold Keep past notices (#357).
    check(`and among them Keep past notices, from the ${tab} tab's gear`,
          drawn().filter(shown).includes('model_manager_keep_past_notices'), true);
}
check('the Queue Tab\'s: its switch, Queue several, Keep past notices, the presets (#427), its two settings, the database file, the update check and the two of Access',
      taggedWith('queue'), ['model_manager_queue_enabled', 'model_manager_queue_several', 'model_manager_keep_past_notices',
                            'model_manager_modules_flux', 'model_manager_modules_lumina', 'model_manager_modules_zit',
                            'model_manager_modules_wan', 'model_manager_modules_qwen', 'model_manager_database_path',
                            'model_manager_queue_inputs_dir', 'model_manager_queue_ask_above',
                            'model_manager_check_updates', 'model_manager_refuse_unknown_names',
                            'model_manager_other_host_names']);
check('What\'s new and Send, with the text encoder table, never open from a gear',
      [$('[data-whats-new]').hidden, shownSections().includes('send')], [true, false]);
band()?.querySelector('[data-band="all"]')?.click();
check('All settings: every setting, the same group still shown, All pressed',
      [drawn().filter(shown), shownSections(), bandButtons().map(([, on]) => on)], [byTabs(), ['tabs'], ['false', 'true']]);
type($('#mm_settings_search'), 'folder');
check('a search keeps the band', [band()?.hidden, drawn().filter(shown).length > 1], [false, true]);
check('and, none matching in Tabs, shows the first group that has (#344)',
      [shownSections(), groupsOf(drawn().filter(shown)).length > 1], [groupsOf(drawn().filter(shown)).slice(0, 1), true]);
band()?.querySelector('[data-band="tab"]')?.click();
check('and narrows the tab\'s settings: its folder, and the database file\'s', drawn().filter(shown),
      ['model_manager_database_path', 'model_manager_queue_inputs_dir']);
type($('#mm_settings_search'), '');
check('back on the tab: its settings again', drawn().filter(shown), taggedWith('queue'));

// Changed (#320): only the settings off their default, beside the search -
// saved so earlier in this suite, or changed now and not saved.
await reopen();
const changedButton = () => $('#mm_settings_changed');
const SAVED_OFF = ['model_manager_civitai_api_key', 'model_manager_downloads_at_once', 'model_manager_page_size',
                   'model_manager_card_size', 'model_manager_nsfw_prompt_model_percent', 'model_manager_modules_flux',
                   'model_manager_modules_lumina', 'model_manager_generations_delete_files'];
check('Changed counts the settings off their default', [changedButton()?.textContent,
      changedButton()?.getAttribute('aria-pressed')], [`Changed (${SAVED_OFF.length})`, 'false']);
type(field('model_manager_hash_threads').querySelector('input[type="number"]'), '5');
changedButton()?.click();
const offNow = ORDER.filter((k) => [...SAVED_OFF, 'model_manager_hash_threads'].includes(k));
check('pressed: only those, the unsaved one too, the first of their groups shown, What\'s new hidden',
      [drawn().filter(shown), shownSections(), whatsNew().hidden, changedButton()?.textContent,
       changedButton()?.getAttribute('aria-pressed')],
      [offNow, groupsOf(offNow).slice(0, 1), true, `Changed (${offNow.length})`, 'true']);
field('model_manager_hash_threads')?.querySelector('[data-reset]')?.click();
check('reset to its default, it goes', [shown('model_manager_hash_threads'), changedButton()?.textContent],
      [false, `Changed (${SAVED_OFF.length})`]);
$('#mm_settings_all')?.click();
check('All: everything back', [drawn().filter(shown), changedButton()?.getAttribute('aria-pressed')], [byTabs(), 'false']);
// The Changed badge, and Reset, on a setting off its default alone.
const badgeShown = (key) => field(key)?.querySelector('.mm-settings-badge-changed')?.hidden === false;
const resetShown = (key) => field(key)?.querySelector('[data-reset]')?.hidden === false;
check('a setting off its default: the Changed badge and Reset; one at it, neither',
      [badgeShown('model_manager_page_size'), resetShown('model_manager_page_size'),
       badgeShown('model_manager_hash_threads'), resetShown('model_manager_hash_threads')], [true, true, false, false]);
// Nothing matches: said so.
type($('#mm_settings_search'), 'zzzz nothing');
check('nothing matches: said, every group hidden', [$('#mm_settings_empty')?.hidden, shownSections()], [false, []]);
type($('#mm_settings_search'), '');
check('cleared: the line goes', $('#mm_settings_empty')?.hidden, true);
// What's new, pressed on the left: it alone.
pressGroup('whats-new');
check('What\'s new pressed: it alone', [whatsNew()?.hidden, shownSections()], [false, []]);
pressGroup('whats-new');
check('pressed again: it stays (#344)', [whatsNew()?.hidden, shownSections()], [false, []]);
type($('#mm_settings_search'), 'folder');
check('a search there: the first group that has a match, as What\'s new holds no setting (#344)',
      [whatsNew()?.hidden, shownSections()], [true, groupsOf(drawn().filter(shown)).slice(0, 1)]);
type($('#mm_settings_search'), '');

// A link to a setting (#320): no band, its group open, scrolled to, marked.
const scrolled = [];
window.HTMLElement.prototype.scrollIntoView = function() { scrolled.push(this.dataset.section || this.dataset.key); };
await reopen({ focus: 'model_manager_send_clip_skip_max' });
check('a link: no band, its group alone, scrolled to it, marked',
      [band()?.hidden, shownSections(), scrolled, field('model_manager_send_clip_skip_max')?.classList.contains('mm-settings-marked')],
      [true, ['send'], ['model_manager_send_clip_skip_max'], true]);
scrolled.length = 0;
await reopen({ section: 'hidden' });
check('from a note\'s button, only the group it is about, scrolled to', [shownSections(), scrolled],
      [['hidden'], ['hidden']]);

// Thumbnails (#5): where and how many, under the switch that makes them; the
// folder under keeping them in one - greyed while that is not so, saying why
// (#320), and none of them while nothing is recorded.
const THUMBS = ['model_manager_thumbnails', 'model_manager_thumbnails_place', 'model_manager_thumbnails_folder',
                'model_manager_thumbnail_threads'];
await reopen({ tab: 'generations' });
const tickThumbs = (on) => {
    const box = field('model_manager_thumbnails').querySelector('input[type="checkbox"]');
    box.checked = on;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
};
check('making thumbnails, in a folder: all four shown, none greyed', [THUMBS.map(shown), THUMBS.map(greyed)],
      [[true, true, true, true], [false, false, false, false]]);
pick(field('model_manager_thumbnails_place').querySelector('input[data-index="1"]'));
check('beside each image: the folder greyed, saying why', [THUMBS.map(greyed), why('model_manager_thumbnails_folder')],
      [[false, false, true, false], 'Applies while \u201cWhere thumbnails are kept\u201d is In a folder.']);
pick(field('model_manager_thumbnails_place').querySelector('input[data-index="0"]'));
tickThumbs(false);
check('not making them: the three under it greyed, the folder saying the switch is why',
      [THUMBS.map(greyed), why('model_manager_thumbnails_folder')],
      [[false, true, true, true], 'Applies while \u201cMake thumbnails by default\u201d is on.']);
tickThumbs(true);
check('ticked again: all four live', THUMBS.map(greyed), [false, false, false, false]);
tickTab('model_manager_record_generations', false);
check('nothing recorded: none of the four', THUMBS.map(shown), [false, false, false, false]);
tickTab('model_manager_record_generations', true);

// "Your generations" is a model's section in the Model Manager. The settings
// for the Generations tab and the recorder say "Generations", in the window
// and on the WebUI's own Settings page.
const sectionTitle = $('#mm_settings_nav [data-group="your_generations"] > span')?.textContent.trim();
const recordLabel = $('[data-key="model_manager_record_generations"]')?.textContent.replace(/\s+/g, ' ').trim();
// Forge's names are the registry's page names now (#320).
const forgeLabels = Object.values(ANSWER.settings).map((s) => s.label);
check('the window names the section and its first setting "Generations"',
      [sectionTitle?.startsWith('Generations'), recordLabel?.startsWith('Generations')], [true, true]);
check('no label on the Settings page says "Your generations"',
      forgeLabels.filter((label) => label.startsWith('Your generations')), []);

// ------------------------------------------------ the table on its way (#368)
// The table reads every module file's header the first time after a start: the
// window is drawn from the settings alone, and the presets once it comes.
const waiting = () => $('.mm-settings-presets-wait');
const refreshButton = () => $('[data-act="modules-refresh"]');
const hashThreads = () => field('model_manager_hash_threads')?.querySelector('input[type="number"]');
const typeIn = (el, value) => el && type(el, value);
const letTableThrough = () => {
    tableHeld = Promise.resolve();
    releaseTable();
};
// Opened with the table held back; the opening is awaited only once it is let
// through - kept here, as an async function returning it would wait for it.
let opening = null;
async function openHeld(options) {
    tableHeld = new Promise((resolve) => { releaseTable = resolve; });
    confirmAnswer = true;
    $('[data-act="cancel"]').click();
    opening = call('settings.open', options);
    await waitFor('the window drawn while its table is on its way', () => Boolean(waiting()), 20);
}

await openHeld();
check('drawn before the table: every group, the presets a line saying what comes, Refresh not yet',
      [Boolean($('#mm_settings_body .mm-settings-loading')), Boolean($('#mm_settings_nav [data-group="send"]')),
       waiting()?.textContent.trim(), Boolean(choice('flux', 'ae')), refreshButton()?.disabled],
      [false, true, 'Reading your text encoder and VAE files...', false, true]);
typeIn(hashThreads(), '5');
letTableThrough();
await opening;
await waitFor('the presets', () => Boolean(choice('flux', 'ae')), 20);
check('the table in: the presets in the line\'s place, Refresh ready, a change made meanwhile kept',
      [Boolean(waiting()), Boolean(choice('flux', 'ae')), refreshButton()?.disabled, hashThreads()?.value,
       field('model_manager_hash_threads')?.classList.contains('mm-settings-changed')],
      [false, true, false, '5', true]);

await openHeld();
typeIn(hashThreads(), '6');
const savesBefore = saved.length;
$('#mm_settings_save').click();
await waitFor('a save while the table is on its way', () => saved.length === savesBefore + 1, 20);
check('saved while it waits: the change made elsewhere, and no preset',
      [Object.keys(posted.at(-1) || {}), $('#mm_settings').open], [['model_manager_hash_threads'], false]);
letTableThrough();
await opening;
check('the table that comes after the window closed draws nothing', Boolean(choice('flux', 'ae')), false);

await openHeld();
$('[data-act="cancel"]').click();
letTableThrough();
await opening;
check('closed while it waits, by Cancel: the late table draws nothing',
      [$('#mm_settings').open, Boolean(choice('flux', 'ae'))], [false, false]);

await openHeld();
type($('#mm_settings_search'), 'vae');
const byVae = waiting()?.hidden;
type($('#mm_settings_search'), 'flux');
const byPreset = waiting()?.hidden;
type($('#mm_settings_search'), 'zzzz nothing');
const byNothing = waiting()?.hidden;
type($('#mm_settings_search'), '');
check('a search finds the presets while they are on their way, by their names',
      [byVae, byPreset, byNothing], [false, false, true]);
letTableThrough();
await opening;

scrolled.length = 0;
await openHeld({ focus: 'model_manager_modules_lumina' });
const scrolledAtOnce = [...scrolled];
letTableThrough();
await opening;
await waitFor('the preset marked', () => Boolean(field('model_manager_modules_lumina')?.classList
    .contains('mm-settings-marked')), 20);
check('opened at a preset while it waits: at the line at once, at the preset, marked, once drawn',
      [scrolledAtOnce, scrolled.at(-1), field('model_manager_modules_lumina')?.classList.contains('mm-settings-marked')],
      [['model_manager_modules_flux'], 'model_manager_modules_lumina', true]);

tableFails = true;
await openHeld();
letTableThrough();
await opening;
check('the table failing: each preset a text box, in the line\'s place',
      [Boolean(waiting()), Boolean(field('model_manager_modules_flux')?.querySelector('input[type="text"]'))],
      [false, true]);
tableFails = false;

// Refresh: Forge's own refresh first, then the table again.
confirmAnswer = true;
$('[data-act="cancel"]').click();
await call('settings.open');
const askedAtPress = [];
$('#forge_refresh_checkpoint')?.addEventListener('click', () => askedAtPress.push(tableAsked.length));
newT5 = true;
const asked = tableAsked.length;
refreshButton()?.click();
check('Refresh pressed: it says so, and cannot be pressed again', [refreshButton()?.textContent.trim(),
      refreshButton()?.disabled], ['Refreshing...', true]);
await waitFor('the table again', () => tableAsked.length > asked && refreshButton()?.textContent.trim() === 'Refresh', 20);
check('Forge\'s refresh pressed first, then the table asked again, and the file put there by hand offered',
      [refreshed, askedAtPress, tableAsked.length, Array.from(choice('flux', 't5xxl')?.options || [])
          .some((o) => o.value === 't5xxl_new.safetensors')],
      [['checkpoints'], [asked], asked + 1, true]);

choose('flux', 'ae', 'ae.safetensors');
refreshButton()?.click();
await waitFor('the table again', () => tableAsked.length > asked + 1 && refreshButton()?.textContent.trim() === 'Refresh', 20);
check('a preset changed and not saved keeps its choice: the table is asked with its text',
      [Object.keys(JSON.parse(tableAsked.at(-1) || '{}')), choice('flux', 'ae')?.value,
       block('flux')?.classList.contains('mm-settings-changed')], [['flux'], 'ae.safetensors', true]);

$('#forge_refresh_checkpoint')?.remove();
$('#txt2img_lora_extra_refresh_internal')?.remove();
forgeRefreshButtons(document, window, { answer: false });
const askedBefore = tableAsked.length;
refreshButton()?.click();
await waitFor('the refresh given up', () => Boolean($('.mm-settings-presets-error')), 20);
check('Forge not answering: the tables as they were, said so, Refresh ready again',
      [$('.mm-settings-presets-error')?.textContent.trim(), tableAsked.length, choice('flux', 'ae')?.value,
       refreshButton()?.disabled],
      ['Forge did not answer the refresh. Try again, or reload the page.', askedBefore, 'ae.safetensors', false]);
newT5 = false;
confirmAnswer = true;
$('[data-act="cancel"]').click();

// ------------------------------------------- a save from elsewhere (#357)
// The Past notices window's box saves its setting through the settings
// module: the same route, Forge's Settings page set to it, the page told.
const savesBeforeAway = saved.length;
// Not offered - code before #357 - fails the checks below rather than the suite.
const saveAway = async (values) => {
    try {
        return await call('settings.save', values);
    } catch (e) {
        return { thrown: e.message };
    }
};
const savedAway = await saveAway({ model_manager_page_size: 45 });
check('settings.save posts the values, answers the route\'s answer, and the page is told',
      [posted.at(-1), savedAway?.success, savedAway?.settings?.model_manager_page_size?.value,
       saved.length - savesBeforeAway, saved.at(-1)],
      [{ model_manager_page_size: 45 }, true, 45, 1, ['model_manager_page_size']]);
check('and Forge\'s Settings page shows it, as after the window\'s Save',
      Array.from(document.querySelectorAll('#setting_model_manager_page_size input')).map((i) => i.value), ['45', '45']);
saveRefused = { model_manager_page_size: 'is above 100' };
const refusedAway = await saveAway({ model_manager_page_size: 500 });
check('a refused save answers its reasons, and tells the page nothing',
      [refusedAway?.success, refusedAway?.errors, saved.length - savesBeforeAway], [false, saveRefused, 1]);
saveRefused = null;
saveUnreached = true;
const unreachedAway = await saveAway({ model_manager_page_size: 50 });
check('a server not reached answers why, without throwing, and tells the page nothing',
      [unreachedAway?.success, unreachedAway?.error, saved.length - savesBeforeAway], [false, 'Failed to fetch', 1]);
saveUnreached = false;
SETTINGS.model_manager_page_size.value = 20;

// ------------------------------------------------------- Model folders (#470)
// A table at the end of the Downloads group: a type with two or more roots a
// block of radios, None picked first; a type with one a row with no radio.
const MF = 'model_manager_model_folders';
const mf = () => field(MF);
const radiosOf = (kind) => Array.from(mf()?.querySelectorAll(`input[type="radio"][data-folders-kind="${kind}"]`) || []);
const pickedOf = (kind) => radiosOf(kind).find((r) => r.checked)?.value;
// Pressed only where drawn: on code with no table, the checks below fail rather than the suite.
const pickRoot = (kind, i) => { const r = radiosOf(kind)[i]; if (r) pick(r); };
const saveFolders = async () => {
    const before = saved.length, refusedBefore = Object.keys(folderRefusals).length;
    $('#mm_settings_save').click();
    await waitFor('the folders\' save', () => saved.length > before || Object.keys(folderRefusals).length > refusedBefore
                  || $(`.mm-settings-error[data-error="${MF}"]`)?.textContent);
};
await reopen({ section: 'downloads' });
const downloadsKeys = Array.from(document.querySelectorAll('.mm-settings-section[data-section="downloads"] .mm-settings-field'))
    .map((f) => f.dataset.key);
check('12. Model folders: across the row, at the end of the Downloads group',
      [Boolean(mf()?.querySelector('.mm-settings-wide-ctl .mm-settings-folders')), downloadsKeys.at(-1)], [true, MF]);
check('12. a block per type with two or more roots: None picked, then a radio per root, each with where it came from',
      [radiosOf('Checkpoint').map((r) => r.value), radiosOf('LORA').map((r) => r.value),
       Array.from(mf()?.querySelectorAll('[data-folders-type="LORA"] .mm-settings-folder-from') || [])
           .map((s) => s.textContent).slice(1)],
      [['', 'D:\\models\\Stable-diffusion', 'C:\\webui\\models\\Stable-diffusion'],
       ['', 'C:\\webui\\models\\Lora', 'D:\\モデル\\Lora', 'E:\\loras_b'],
       ['--lora-dir (its default)', '--lora-dirs', '--lora-dirs']]);
check('12. a type with one root: its row, with no radio; a type with none: not drawn',
      [radiosOf('VAE').length, mf()?.querySelector('[data-folders-type="VAE"] .mm-settings-folder-path')?.firstChild?.textContent,
       Boolean(mf()?.querySelector('[data-folders-type="TextualInversion"]'))],
      [0, 'C:\\webui\\models\\VAE', false]);
check('12. listed in the Model Manager\'s, the Civitai Browser\'s and Send\'s views, as Downloads\' settings are',
      [await shownFrom('model_manager', [MF]), await shownFrom('civitai_browser', [MF]), await shownFrom('generations', [MF])],
      [[MF], [MF], [MF]]);

// Opened on a value Python wrote, or a person typed: kept as it is until a pick.
SETTINGS[MF].value = '{ "targets": { "LORA": "D:\\\\モデル\\\\Lora" },  "folders": { "C:\\\\old\\\\gone": { "at_once": 1 } } }';
await reopen({ section: 'downloads' });
check('13. opened on a saved pick, in no fixed order, with a stale root\'s numbers: that root picked, no unsaved change, '
      + 'Changed shown', [pickedOf('LORA'), pickedOf('Checkpoint'), status(),
                          mf()?.querySelector('.mm-settings-badge-changed')?.hidden],
      ['D:\\モデル\\Lora', '', '', false]);
pickRoot('Checkpoint', 1);
const afterPick = status();
check('13. a root picked: one unsaved change, that row marked', [afterPick, pickedOf('Checkpoint'),
      Boolean(radiosOf('Checkpoint')[1]?.closest('.mm-settings-folder-target'))],
      ['1 unsaved change', radiosOf('Checkpoint')[1]?.value, true]);
await saveFolders();
check('13. Save sends the text in one order with no spaces, the stale root\'s numbers left out, and is taken',
      [posted.at(-1), Object.keys(folderRefusals).length],
      [{ [MF]: '{"targets":{"Checkpoint":"D:\\\\models\\\\Stable-diffusion","LORA":"D:\\\\モデル\\\\Lora"}}' }, 0]);

SETTINGS[MF].value = '{"targets":{"LORA":"D:\\\\モデル\\\\Lora"}}';
await reopen({ section: 'downloads' });
pickRoot('Checkpoint', 1);
const pickedOnce = status();
pickRoot('Checkpoint', 0);
check('13. then None picked again: no change left - the text written again is the text saved',
      [pickedOnce, status()], ['1 unsaved change', '']);
SETTINGS[MF].value = '';
await reopen({ section: 'downloads' });
pickRoot('Upscaler', 1);
const fromEmpty = status();
pickRoot('Upscaler', 0);
check('13. from nothing saved, a pick and None again: no change - nothing picked is no text', [fromEmpty, status()],
      ['1 unsaved change', '']);

// A folder's numbers, keyed by its path: sorted by code point, as the server
// sorts them - a plain sort puts a character past U+FFFF before U+FF21.
SETTINGS[MF].value = '{"folders":{"F:\\\\😀":{"at_once":2},"F:\\\\Ａ":{"at_once":1}}}';
await reopen({ section: 'downloads' });
pickRoot('Checkpoint', 1);
await saveFolders();
check('13. keys sorted by code point, as the server writes them', posted.at(-1),
      { [MF]: '{"folders":{"F:\\\\Ａ":{"at_once":1},"F:\\\\😀":{"at_once":2}},"targets":{"Checkpoint":"D:\\\\models\\\\Stable-diffusion"}}' });

await reopen({ section: 'downloads' });
mf()?.querySelector('.mm-settings-reset')?.click();
check('14. Reset: every type back to None picked', [pickedOf('Checkpoint'), pickedOf('Upscaler'), status()],
      ['', '', '1 unsaved change']);
type($('#mm_settings_search'), 'loras_b');
check('14. a search for a folder\'s path shows the table', shown(MF), true);
type($('#mm_settings_search'), 'モデル');
check('14. and one for a path past ASCII', shown(MF), true);
type($('#mm_settings_search'), 'locon');
check('14. and one for a type', shown(MF), true);
type($('#mm_settings_search'), '');

// Each root's own numbers (#470): empty, the global setting's as the hint.
const boxOf = (path, name) => Array.from(mf()?.querySelectorAll(`input[data-folders-number="${name}"]`) || [])
    .find((i) => i.dataset.foldersRoot === path);
SETTINGS[MF].value = '';
await reopen({ section: 'downloads' });
const hdd = 'E:\\loras_b';
check('22. a root\'s At once and Connections: empty, the global numbers as hints',
      [boxOf(hdd, 'at_once')?.value, boxOf(hdd, 'at_once')?.placeholder, boxOf(hdd, 'connections')?.placeholder,
       Boolean(boxOf('C:\\webui\\models\\VAE', 'at_once'))],
      ['', `${SETTINGS.model_manager_downloads_at_once.value} (all)`,
       `${SETTINGS.model_manager_connections_per_file.value} (all)`, true]);
const atOnce = boxOf(hdd, 'at_once');
if (atOnce) { atOnce.focus(); type(atOnce, '1'); }
check('22. a number typed: one unsaved change, the box keeps its focus', [status(), document.activeElement === boxOf(hdd, 'at_once')],
      ['1 unsaved change', true]);
await saveFolders();
check('22. saved as that root\'s own number', posted.at(-1), { [MF]: '{"folders":{"E:\\\\loras_b":{"at_once":1}}}' });
SETTINGS[MF].value = posted.at(-1)?.[MF] ?? SETTINGS[MF].value;
await reopen({ section: 'downloads' });
const emptied = boxOf(hdd, 'at_once');
check('22. reopened: the saved number in its box', emptied?.value, '1');
// Half written ("1e", "-") a number box reads empty, with badInput set: its number stays (linkedom has no validity).
const unchanged = status();
if (emptied) {
    emptied.focus();
    Object.defineProperty(emptied, 'validity', { value: { badInput: true }, configurable: true });
    type(emptied, '');
}
check('22. a box half written: its number kept - nothing unsaved', status(), unchanged);
if (emptied) { delete emptied.validity; emptied.focus(); type(emptied, ''); }
check('22. a box emptied: one unsaved change, the number gone from the setting, the global one\'s hint back',
      [status(), (SETTINGS[MF].value || '').includes('at_once'), /at_once/.test(JSON.stringify(posted.at(-1) || {})),
       boxOf(hdd, 'at_once')?.placeholder], ['1 unsaved change', true, true, `${SETTINGS.model_manager_downloads_at_once.value} (all)`]);
await saveFolders();
check('22. saved: the root\'s own number gone', JSON.stringify(posted.at(-1)?.[MF] ?? null).includes('at_once'), false);
const globalBox = $('.mm-settings-field[data-key="model_manager_downloads_at_once"] input');
if (globalBox) type(globalBox, '7');
check('22. the global number typed: the table\'s hints follow it, unsaved', boxOf(hdd, 'at_once')?.placeholder, '7 (all)');
SETTINGS.model_manager_download_in_parts.value = false;
await reopen({ section: 'downloads' });
const rowParts = (path) => Array.from(mf()?.querySelectorAll('input[data-folders-parts]') || [])
    .find((i) => i.dataset.foldersRoot === path);
check('22. the switch off, the row untouched: its In parts unticked, its Connections greyed saying why, At once not',
      [rowParts(hdd)?.checked, boxOf(hdd, 'connections')?.disabled, boxOf(hdd, 'connections')?.title,
       boxOf(hdd, 'at_once')?.disabled], [false, true, 'Applies while In parts is ticked for this folder.', false]);
// Drawn as saved, before any press (decision 14): a folder's own choice over the switch, both ways round.
SETTINGS[MF].value = JSON.stringify({ folders: { [hdd]: { parts: true } } });
await reopen({ section: 'downloads' });
check('27. saved ticked, the switch off: drawn ticked, its Connections live',
      [rowParts(hdd)?.checked, boxOf(hdd, 'connections')?.disabled], [true, false]);
SETTINGS.model_manager_download_in_parts.value = true;
SETTINGS[MF].value = JSON.stringify({ folders: { [hdd]: { parts: false } } });
await reopen({ section: 'downloads' });
check('27. saved unticked, the switch on: drawn unticked, its Connections greyed saying why',
      [rowParts(hdd)?.checked, boxOf(hdd, 'connections')?.disabled, boxOf(hdd, 'connections')?.title],
      [false, true, 'Applies while In parts is ticked for this folder.']);
SETTINGS.model_manager_download_in_parts.value = false;
SETTINGS[MF].value = posted.at(-1)?.[MF] ?? '';
await reopen({ section: 'downloads' });
// A type with one root: a row with no radio, so no <label> to send a click on its path to its first box.
const vaeRow = boxOf('C:\\webui\\models\\VAE', 'at_once')?.closest('.mm-settings-folder-row');
check('22. a one-root row is no label', vaeRow?.tagName?.toLowerCase(), 'div');
// A value saved by hand, not a number, is drawn as text in its box.
SETTINGS[MF].value = JSON.stringify({ folders: { [hdd]: { at_once: '"><i id="mm_injected">' } } });
await reopen({ section: 'downloads' });
check('22. a value saved by hand is escaped: drawn as the box\'s text, no markup made',
      [boxOf(hdd, 'at_once')?.getAttribute('value'), Boolean($('#mm_injected'))], ['"><i id="mm_injected">', false]);

// The most memory downloads can hold (#492), under both sliders: it follows them, the switch and the folders' own
// numbers as they change, before any save.
const memory = () => [...new Set([DOWNLOADS, CONNECTIONS].map((key) => $(`[data-extra="${key}"]`)?.textContent))];
const slide = (key, value) => type(field(key).querySelector('input[type="range"]'), String(value));
const memoryWith = async (folders, { inParts = true, downloads = 2, connections = 4 } = {}) => {
    SETTINGS.model_manager_download_in_parts.value = inParts;
    SETTINGS[DOWNLOADS].value = downloads;
    SETTINGS[CONNECTIONS].value = connections;
    SETTINGS[MF].value = folders ? JSON.stringify({ folders }) : '';
    await reopen({ section: 'downloads' });
    return memory();
};
const wasSaved = [IN_PARTS, DOWNLOADS, CONNECTIONS, MF].map((key) => [key, SETTINGS[key].value]);
check('memory at worst, at the defaults: the same line under both sliders', await memoryWith(null),
      ['Memory at worst: 192 MB, for 2 downloads at once, 4 connections each.']);
slide(DOWNLOADS, 10);
check('it follows How many downloads in parallel', memory(),
      ['Memory at worst: 960 MB, for 10 downloads at once, 4 connections each.']);
slide(CONNECTIONS, 16);
check('and Connections per file', memory(),
      ['Memory at worst: 2,880 MB, for 10 downloads at once, 16 connections each.']);
slide(DOWNLOADS, 1);
check('one download is one', memory(), ['Memory at worst: 288 MB, for 1 download at once, 16 connections each.']);
tickTab(IN_PARTS, false);
check('and the switch: off, no file holds more than a few MB', memory(),
      ['Memory at worst: a few MB a download, as no file downloads in parts.']);
check('a folder with its own At once: its downloads on top', await memoryWith({ [hdd]: { at_once: 3, connections: 16 } },
                                                                              { downloads: 4 }),
      ["Memory at worst: 1,248 MB, for 7 downloads at once, with the folders' own numbers."]);
if (boxOf(hdd, 'connections')) type(boxOf(hdd, 'connections'), '4');
check('its number typed: followed too, and the same number is each one\'s', memory(),
      ['Memory at worst: 672 MB, for 7 downloads at once, 4 connections each.']);
check('a folder with Connections of its own alone: the setting\'s downloads, all counted there',
      await memoryWith({ [hdd]: { connections: 8 } }),
      ['Memory at worst: 320 MB, for 2 downloads at once, 8 connections each.']);
check('a folder with fewer: the others\' number', await memoryWith({ [hdd]: { connections: 2 } }),
      ['Memory at worst: 192 MB, for 2 downloads at once, 4 connections each.']);
check('the switch off, a folder ticked In parts: counted at the setting\'s connections',
      await memoryWith({ [hdd]: { parts: true } }, { inParts: false }),
      ['Memory at worst: 192 MB, for 2 downloads at once, 4 connections each.']);
check('the switch on, a folder with its own At once unticked: not counted',
      await memoryWith({ [hdd]: { at_once: 3, parts: false } }),
      ['Memory at worst: 192 MB, for 2 downloads at once, 4 connections each.']);
check('a folder no longer loaded, and numbers out of range: not counted',
      await memoryWith({ 'C:\\old\\gone': { at_once: 5 }, [hdd]: { at_once: 40, connections: 99 } }),
      ['Memory at worst: 192 MB, for 2 downloads at once, 4 connections each.']);
check('every folder with its own At once: the setting\'s downloads go nowhere, and are not counted',
      await memoryWith(Object.fromEntries(listedRoots.map((path) => [path.toUpperCase(), { at_once: 1 }]))),
      [`Memory at worst: ${listedRoots.length * 96} MB, for ${listedRoots.length} downloads at once, 4 connections each.`]);
check('a number saved out of range: the nearest the setting takes', await memoryWith(null, { downloads: 40, connections: 0 }),
      ['Memory at worst: 960 MB, for 10 downloads at once, 4 connections each.']);
// A folder inside another takes its At once and Connections where it has none, as a download does - never its In parts.
const [outer, inner] = ['D:\\models', 'D:\\models\\Stable-diffusion'];
MODEL_FOLDERS.push({ kind: 'Other', label: 'Other', roots: [{ path: outer, source: '' }, { path: hdd.toLowerCase(), source: '' }] });
check('a folder inside one with its own At once: they share it, counted at the most connections of the two',
      await memoryWith({ [outer]: { at_once: 3 }, [inner]: { connections: 16 } }),
      ["Memory at worst: 1,056 MB, for 5 downloads at once, with the folders' own numbers."]);
check('the outer one\'s Connections, its files in one piece, the inner one\'s in parts: counted with them',
      await memoryWith({ [outer]: { connections: 16, parts: false }, [inner]: { parts: true } }),
      ['Memory at worst: 576 MB, for 2 downloads at once, 16 connections each.']);
check('the inner one\'s own numbers before the outer one\'s',
      await memoryWith({ [outer]: { at_once: 3, connections: 16, parts: false }, [inner]: { at_once: 1, connections: 8 } }),
      ["Memory at worst: 352 MB, for 3 downloads at once, with the folders' own numbers."]);
check('a folder two types name in different letter case: counted once', await memoryWith({ [hdd]: { at_once: 3 } }),
      ['Memory at worst: 480 MB, for 5 downloads at once, 4 connections each.']);
MODEL_FOLDERS.pop();
const asHanded = PLACING.download_memory;
PLACING.download_memory = { stretch: 32 * 1024 * 1024, ahead: 4 };
check('counted by what the server says a download holds', await memoryWith(null),
      ['Memory at worst: 512 MB, for 2 downloads at once, 4 connections each.']);
PLACING.download_memory = undefined;
check('and no line where it does not say', await memoryWith(null), ['']);
PLACING.download_memory = asHanded;
const roots = MODEL_FOLDERS.splice(0);
check('the folders not listed: counted by the setting alone', await memoryWith(null),
      ['Memory at worst: 192 MB, for 2 downloads at once, 4 connections each.']);
MODEL_FOLDERS.push(...roots);
wasSaved.forEach(([key, value]) => { SETTINGS[key].value = value; });

// Reset: the folders' numbers back to none, unsaved.
SETTINGS[MF].value = JSON.stringify({ folders: { [hdd]: { at_once: 1 } } });
await reopen({ section: 'downloads' });
mf()?.querySelector('.mm-settings-reset')?.click();
check('22. Reset: the numbers back to none, unsaved', [boxOf(hdd, 'at_once')?.value, status()], ['', '1 unsaved change']);
// A folder two types load from: a box in each block, and a number typed in one shows in the other.
MODEL_FOLDERS[3].roots = [{ path: hdd, source: '--embeddings-dir' }];
SETTINGS[MF].value = '';
await reopen({ section: 'downloads' });
const twins = () => Array.from(mf()?.querySelectorAll('input[data-folders-number="at_once"]') || [])
    .filter((i) => i.dataset.foldersRoot === hdd);
if (twins()[0]) { twins()[0].focus(); type(twins()[0], '3'); }
check('22. a folder two types load from: the number typed in one box shows in the other', twins().map((i) => i.value),
      ['3', '3']);
MODEL_FOLDERS[3].roots = [];

// 27. In parts by folder (#470, Part 2b): a checkbox beside each folder's Connections box.
const partsOf = (path) => Array.from(mf()?.querySelectorAll('input[data-folders-parts]') || [])
    .filter((i) => i.dataset.foldersRoot === path);
const untick = (box, on) => { if (box) { box.checked = on; box.dispatchEvent(new window.Event('change', { bubbles: true })); } };
SETTINGS.model_manager_download_in_parts.value = true;
SETTINGS[MF].value = '';
await reopen({ section: 'downloads' });
check('27. untouched, the switch on: In parts ticked, its Connections box live',
      [partsOf(hdd)[0]?.checked, boxOf(hdd, 'connections')?.disabled], [true, false]);
untick(partsOf(hdd)[0], false);
check('27. unticked: its Connections box greyed, saying why; one unsaved change',
      [boxOf(hdd, 'connections')?.disabled, boxOf(hdd, 'connections')?.title, status()],
      [true, 'Applies while In parts is ticked for this folder.', '1 unsaved change']);
await saveFolders();
check('27. saved as the folder\'s own choice', posted.at(-1)?.[MF], JSON.stringify({ folders: { [hdd]: { parts: false } } }));
SETTINGS[MF].value = '';
await reopen({ section: 'downloads' });
tickTab('model_manager_download_in_parts', false);
check('27. untouched, the switch turned off in the window: the row follows, unticked and greyed',
      [partsOf(hdd)[0]?.checked, boxOf(hdd, 'connections')?.disabled], [false, true]);
untick(partsOf(hdd)[0], true);
check('27. ticked with the switch off: its Connections box live', boxOf(hdd, 'connections')?.disabled, false);
tickTab('model_manager_download_in_parts', true);
SETTINGS[MF].value = JSON.stringify({ folders: { [hdd]: { parts: false } } });
await reopen({ section: 'downloads' });
mf()?.querySelector('.mm-settings-reset')?.click();
check('27. Reset: the folder follows the switch again, unsaved', [partsOf(hdd)[0]?.checked, status()], [true, '1 unsaved change']);
MODEL_FOLDERS[3].roots = [{ path: hdd, source: '--embeddings-dir' }];
SETTINGS[MF].value = '';
await reopen({ section: 'downloads' });
untick(partsOf(hdd)[0], false);
check('27. a folder two types load from: unticked in one block, unticked and greyed in the other',
      [partsOf(hdd).map((i) => i.checked), Array.from(mf()?.querySelectorAll('input[data-folders-number="connections"]') || [])
          .filter((i) => i.dataset.foldersRoot === hdd).map((i) => i.disabled)], [[false, false], [true, true]]);
MODEL_FOLDERS[3].roots = [];

// 28. A number out of range, under its own row as typed; Save sends nothing and the footer names it.
const problemOf = (path) => Array.from(mf()?.querySelectorAll('[data-folders-problem]') || [])
    .find((d) => d.dataset.foldersProblem === path)?.textContent || '';
const sentence = `Connections for ${hdd} must be a whole number from 2 to 16.`;
SETTINGS[MF].value = '';
await reopen({ section: 'downloads' });
const outOfRange = boxOf(hdd, 'connections');
if (outOfRange) { outOfRange.focus(); type(outOfRange, '1'); }
check('28. a 1 typed: the sentence under that folder\'s row', problemOf(hdd), sentence);
untick(partsOf(hdd)[0], false);
check('28. its row unticked: the box stays live to be fixed, its sentence kept',
      [boxOf(hdd, 'connections')?.disabled, problemOf(hdd)], [false, sentence]);
untick(partsOf(hdd)[0], true);
const globalAtOnce = $('.mm-settings-field[data-key="model_manager_downloads_at_once"] input');
if (globalAtOnce) type(globalAtOnce, '3');
check('28. kept through a redraw of the table', problemOf(hdd), sentence);
type($('#mm_settings_search'), 'cards');
const sentBefore = posted.length;
$('#mm_settings_save').click();
check('28. Save with the row out of sight: nothing sent, the footer names the folder',
      [posted.length - sentBefore, status()], [0, `Not saved: ${sentence}`]);
type($('#mm_settings_search'), '');
const backInRange = boxOf(hdd, 'connections');
if (backInRange) { backInRange.focus(); type(backInRange, ''); }
check('28. emptied: the sentence gone, the footer no longer refusing', [problemOf(hdd), status().startsWith('Not saved')], ['', false]);
// A number saved out of range by hand (decision 15, as narrowed): shown under its row; another setting saves,
// a save of Model folders itself sends nothing until it is fixed or emptied.
SETTINGS[MF].value = JSON.stringify({ folders: { [hdd]: { at_once: 0 } } });
await reopen({ section: 'downloads' });
const handSaved = `At once for ${hdd} must be a whole number from 1 to 10.`;
const savedBefore = saved.length;
const otherBox = $('.mm-settings-field[data-key="model_manager_downloads_at_once"] input');
if (otherBox) type(otherBox, String(Number(SETTINGS.model_manager_downloads_at_once.value) === 4 ? 5 : 4));
$('#mm_settings_save').click();
await waitFor('another setting\'s save', () => saved.length > savedBefore);
check('28. a number saved out of range by hand: shown under its row, and another setting saves',
      [problemOf(hdd), posted.at(-1)?.model_manager_downloads_at_once !== undefined, MF in (posted.at(-1) || {})],
      [handSaved, true, false]);
SETTINGS[MF].value = JSON.stringify({ folders: { [hdd]: { at_once: 0 } } });
await reopen({ section: 'downloads' });
const postedBefore = posted.length;
pickRoot('Checkpoint', 1);
$('#mm_settings_save').click();
check('28. a save of Model folders with it: nothing sent, the footer names it',
      [posted.length - postedBefore, status()], [0, `Not saved: ${handSaved}`]);

// 42. Move's dialog (#470, the plan's 32).
SETTINGS[MF].value = '';
await reopen({ section: 'downloads' });
const moveButtons = () => Array.from(mf()?.querySelectorAll('[data-folders-move]') || []);
check('42. Move is offered on each folder of a type with two or more, and on no one-folder type',
      [moveButtons().map((b) => b.dataset.foldersRoot).sort(), Boolean(boxOf('C:\\webui\\models\\VAE', 'at_once')
          ?.closest('.mm-settings-folder-row')?.querySelector('[data-folders-move]'))],
      [['C:\\webui\\models\\Lora', 'D:\\モデル\\Lora', 'E:\\loras_b', 'C:\\webui\\models\\Stable-diffusion',
        'D:\\models\\Stable-diffusion', 'F:\\Ａ', 'F:\\😀'].sort(), false]);
const moveDialog = () => document.querySelector('.mm-move-dialog');
const moveFrom = moveButtons().find((b) => b.dataset.foldersRoot === hdd);
moveFrom?.click();
await waitFor('the Move dialog', () => moveDialog());
check('42. the dialog opens over the window asking the server nothing, naming the folder and the others to move to',
      [moveAsked.length, moveDialog()?.querySelector('.mm-move-from')?.textContent.includes(hdd),
       Array.from(moveDialog()?.querySelectorAll('[data-move-to] option') || []).map((o) => o.value)],
      [0, true, ['C:\\webui\\models\\Lora', 'D:\\モデル\\Lora']]);
// A refused start: the server's words, and Move to press again.
moveStart = { success: false, error: 'Forge is generating: a move waits for it to end.' };
const movePress = (text) => Array.from(moveDialog()?.querySelectorAll('[data-move-actions] button') || [])
    .find((b) => b.textContent === text)?.click();
movePress('Move');
await waitFor('the refusal', () => moveDialog()?.querySelector('[data-move-status]')?.textContent.includes('Forge is generating'));
check('42. a refused move: the server\'s words, nothing started, Move still offered',
      [moveDialog()?.querySelector('[data-move-status]')?.textContent, Boolean(Array.from(
          moveDialog()?.querySelectorAll('[data-move-actions] button') || []).find((b) => b.textContent === 'Move'))],
      ['Forge is generating: a move waits for it to end.', true]);
const GB = 1024 ** 3;
moveStart = { success: true };
moveAnswers = [
    { phase: 'finding', found: 2, total_files: 0 },
    { phase: 'moving', found: 3, total_files: 3, total_bytes: 6 * GB, done_files: 1, done_bytes: 3 * GB,
      file_name: 'big.safetensors', file_bytes: 2 * GB, file_done: GB, moved: [], left: [], failed: [] },
    { phase: 'done', found: 3, total_files: 3, total_bytes: 6 * GB, done_files: 3, done_bytes: 6 * GB, file_name: '',
      file_bytes: 0, file_done: 0, moved: ['E:\\loras_b\\a.safetensors', 'E:\\loras_b\\big.safetensors'],
      left: [['E:\\loras_b\\c.safetensors', 'D:\\x\\c.safetensors is already there']], failed: [],
      tasks_pointed: 1, forge_pointed: ['forge_additional_modules'] },
];
// Forge's refresh buttons answering again: an earlier check left ones that never answer.
$('#forge_refresh_checkpoint')?.remove();
$('#txt2img_lora_extra_refresh_internal')?.remove();
const moveRefreshed = forgeRefreshButtons(document, window);
movePress('Move');
await waitFor('the file being moved', () => moveDialog()?.querySelector('[data-move-file-label]')?.textContent.includes('big.safetensors'));
check('42. the two bars by bytes: the file being moved, and the whole move',
      [moveDialog()?.querySelector('[data-move-file-label]')?.textContent, moveDialog()?.querySelector('[data-move-file-bar]')?.style.width,
       moveDialog()?.querySelector('[data-move-all-label]')?.textContent, moveDialog()?.querySelector('[data-move-all-bar]')?.style.width],
      ['big.safetensors - 1.00 GB of 2.00 GB', '50%', '1 of 3 files - 3.00 GB of 6.00 GB', '50%']);
await waitFor('the end', () => moveDialog()?.querySelector('[data-move-status]')?.textContent.includes('Moved 2 files'));
check('42. at the end: what moved, each file left where it was and why, what was pointed at the new place',
      Array.from(moveDialog()?.querySelectorAll('[data-move-status] div') || []).map((d) => d.textContent),
      ['Moved 2 files.', 'Left where it was: E:\\loras_b\\c.safetensors - D:\\x\\c.safetensors is already there.',
       "Pointed at the new place: 1 queued task and Forge's saved VAE / text encoder choice."]);
await waitFor('Forge\'s refresh', () => moveRefreshed.length > 0);
check('42. Forge\'s lists refreshed once the move ends', moveRefreshed.slice(0, 1), ['checkpoints']);
movePress('Close');
await waitFor('the dialog closed', () => !moveDialog());

// A start on its way, Esc while the move runs, and a move the WebUI no longer has (restarted, say).
let releaseStart;
moveStartHeld = new Promise((r) => { releaseStart = r; });
moveAnswers = [{ phase: 'moving', found: 1, total_files: 1, total_bytes: GB, done_files: 0, done_bytes: 0,
                 file_name: 'x.safetensors', file_bytes: GB, file_done: 0, moved: [], left: [], failed: [] }];
const startsBefore = moveAsked.filter((a) => a.startsWith('POST / ')).length;
moveButtons().find((b) => b.dataset.foldersRoot === hdd)?.click();
await waitFor('the Move dialog again', () => moveDialog());
movePress('Move');
await waitFor('the start asked', () => moveAsked.filter((a) => a.startsWith('POST / ')).length > startsBefore);
check('42. while the start is on its way, neither Cancel nor Move can be pressed',
      Array.from(moveDialog()?.querySelectorAll('[data-move-actions] button') || []).map((b) => [b.textContent, b.disabled]),
      [['Cancel', true], ['Move', true]]);
movePress('Move');
releaseStart();
moveStartHeld = null;
await waitFor('the move followed', () => moveDialog()?.querySelector('[data-move-file-label]')?.textContent.includes('x.safetensors'));
check('42. nothing moved yet reads 0 B, not Unknown',
      [moveDialog()?.querySelector('[data-move-file-label]')?.textContent,
       moveDialog()?.querySelector('[data-move-all-label]')?.textContent],
      ['x.safetensors - 0 B of 1.00 GB', '0 of 1 files - 0 B of 1.00 GB']);
check('42. a Move pressed while the start was on its way asked nothing more',
      moveAsked.filter((a) => a.startsWith('POST / ')).length, startsBefore + 1);
escape();
const afterEsc = [Boolean(moveDialog()), moveDialog()?.querySelector('[data-move-status]')?.textContent];
// Pressed again only on the move's dialog: under it is the settings window, whose Esc asks to discard.
if (moveDialog()) escape();
check('42. Esc, twice, while the move runs: the dialog stays, and says how to stop it',
      [...afterEsc, Boolean(moveDialog())],
      [true, 'A move is running: press Cancel the move to stop it first.', true]);
moveAnswers = [null];
await waitFor('the move gone', () => moveDialog()?.querySelector('[data-move-status]')?.textContent.includes('no longer running'));
check('42. a move the WebUI no longer has: said, and Close offered',
      [moveDialog()?.querySelector('[data-move-status]')?.textContent,
       Array.from(moveDialog()?.querySelectorAll('[data-move-actions] button') || []).map((b) => b.textContent)],
      ['The move is no longer running here.', ['Close']]);
movePress('Close');
await waitFor('the dialog closed again', () => !moveDialog());

// A folder two types load from: the move takes every model file in it, so only a folder both load is offered.
const embeddingRoots = MODEL_FOLDERS[3].roots;
MODEL_FOLDERS[3].roots = [{ path: hdd, source: '--embeddings-dir' }, { path: 'C:\\webui\\models\\Lora', source: '--embeddings-dir' }];
await reopen({ section: 'downloads' });
const loraMove = () => moveButtons().find((b) => b.dataset.foldersMoveKind === 'LORA' && b.dataset.foldersRoot === hdd);
loraMove()?.click();
await waitFor('the Move dialog of a shared folder', () => moveDialog());
check('42. a folder two types load from: both named, and only a folder both load from offered',
      [moveDialog()?.querySelector('h3')?.textContent, /LoRA, LoCon, DoRA and Embedding/.test(
          moveDialog()?.querySelector('[data-move-what]')?.textContent.replace(/\s+/g, ' ') || ''),
       Array.from(moveDialog()?.querySelectorAll('[data-move-to] option') || []).map((o) => o.value)],
      ['Move the model files in this folder', true, ['C:\\webui\\models\\Lora']]);
movePress('Cancel');
await waitFor('the dialog closed a third time', () => !moveDialog());
MODEL_FOLDERS[3].roots = [{ path: hdd, source: '--embeddings-dir' }];
await reopen({ section: 'downloads' });
check('42. no other folder both types load from: Move… offered, disabled', [Boolean(loraMove()), loraMove()?.disabled], [true, true]);
MODEL_FOLDERS[3].roots = embeddingRoots;

SETTINGS.model_manager_download_in_parts.value = true;
SETTINGS[MF].value = '';
await reopen();

// ------------------------- what Send uses for missing samplers (#507)
const table = () => field(STAND_INS);
const sentAs = (button) => (button?.textContent === 'Not mapped' ? '' : button?.textContent);
const nameRows = (group) => Array.from(table()?.querySelectorAll(`[data-stand-in-list="${group}"] .mm-settings-map-row`) || []);
const rowsOf = (group) => nameRows(group).map((r) => [r.querySelector('[data-stand-in-name]').textContent,
    r.querySelector('.mm-settings-map-images').textContent, sentAs(r.querySelector('[data-stand-in]'))]);
const headings = () => Array.from(table()?.querySelectorAll('.mm-settings-folder-type') || []).map((h) => h.textContent);
const findButton = () => table()?.querySelector('[data-act="find-names"]');
const findNote = () => table()?.querySelector('.mm-settings-map-find [role="status"]')?.textContent;
const boxFor = (key) => table()?.querySelector(`button[data-stand-in="${key}"]`);
// The list a Send as opens, its search, and the choices the search leaves.
const menu = () => document.querySelector('.mm-search-menu');
const menuSearch = () => menu()?.querySelector('input');
const typeInMenu = (text) => { if (menuSearch()) type(menuSearch(), text); };
const choices = () => Array.from(menu()?.querySelectorAll('[role="option"]') || []).filter((o) => !o.hidden);
const choiceTexts = () => choices().map((o) => o.textContent);
const pointedAt = () => Array.from(menu()?.querySelectorAll('.mm-search-menu-active') || []).map((o) => o.textContent);
const menuKey = (key) => {
    const event = new window.Event('keydown', { bubbles: true, cancelable: true });
    event.key = key;
    menuSearch()?.dispatchEvent(event);
    return event.defaultPrevented;
};
const sortButtons = () => Array.from(table()?.querySelectorAll('[data-act="sort-names"]') || []);
const sortBy = () => sortButtons().map((b) => [b.textContent, b.getAttribute('aria-pressed'), b.disabled]);
const namesIn = (group) => nameRows(group).map((r) => r.querySelector('[data-stand-in]').dataset.standIn);
// A sampler's second box: its schedule type, greyed where there is nothing to pick, and why.
const typeBox = (key) => table()?.querySelector(`button[data-stand-in="${key}"][data-stand-in-part="sampler_types"]`);
const typeSays = (key) => [typeBox(key)?.textContent, typeBox(key)?.disabled, typeBox(key)?.title];
const pickType = (key, value) => {
    typeBox(key)?.click();
    choices().find((o) => o.textContent === value)?.click();
};
const sendAs = (key, value) => {
    boxFor(key)?.click();
    choices().find((o) => o.textContent === (value || 'Not mapped'))?.click();
};
const mapped = (key) => Boolean(boxFor(key)?.closest('.mm-settings-folder-target'));
// The names found stay from one opening to the next (#509): a notice's link starts the table afresh.
const openAfresh = async () => {
    await reopen({ focus: STAND_INS, names: '[]' });
    await reopen({ section: 'send' });
};
const find = async () => {
    findButton()?.click();
    await waitFor('the names', () => findButton() && !findButton().disabled);
};
SETTINGS[STAND_INS].value = '';
await reopen({ section: 'send' });
check('21. the table, across the row: the exact matches alone, marked, with no count, and nothing read',
      [Boolean(table()?.querySelector('.mm-settings-wide-ctl .mm-settings-map-find')), rowsOf('samplers'), rowsOf('schedule_types'),
       headings(), findNote(), namesAsked],
      [true, [['Flux RealisticExact match', '', 'DPM++ 2s a RF']], [['ddim_uniformExact match', '', 'DDIM']],
       ['Samplers', 'Schedule types'], 'Lists the names your images use that this WebUI does not have.', 0]);
check('28. a sampler has two boxes, a schedule type one, under their names',
      [Array.from(table()?.querySelectorAll('.mm-settings-map-cols') || []).map((c) => Array.from(c.children).map((s) => s.textContent)),
       ['samplers', 'schedule_types'].map((g) => nameRows(g)[0]?.querySelectorAll('button').length)],
      [[['Name in the image', 'Images', 'Sampler', 'Schedule type'], ['Name in the image', 'Images', 'Send as']], [2, 1]]);
check('21. Send as: Not mapped, then what the box offers, in its order',
      ['fluxrealistic', 'ddimuniform'].map((key) => {
          boxFor(key)?.click();
          const listed = choiceTexts();
          boxFor(key)?.click();
          return listed;
      }),
      [['Not mapped', ...CHOICES.samplers.offered], ['Not mapped', ...CHOICES.schedule_types.offered]]);
let releaseNames;
namesHeld = new Promise((resolve) => { releaseNames = resolve; });
findButton()?.click();
check('21. pressed: greyed while it reads, and says so', [findButton()?.disabled, findNote()], [true, 'Reading your images...']);
// A browser takes the focus off a greyed button, and the window takes it itself.
$('#mm_settings').focus();
releaseNames();
await waitFor('the names', () => findButton() && !findButton().disabled);
namesHeld = null;
check('21. read: the button has the focus again, which greying it took', document.activeElement === findButton());
check('21. then a row a name, the most used first, each list with how many',
      [rowsOf('samplers'), rowsOf('schedule_types'), headings(), findNote(), namesAsked],
      [[['heunpp2_gpu', '1,031', ''], ['DPM2 a', '412', ''], ['deis_2m', '18', ''], ['"><i id="mm_injected_name">', '3', ''],
        ['Flux RealisticExact match', '0', 'DPM++ 2s a RF']],
       [['beta57', '77', ''], ['ddim_uniformExact match', '52', 'DDIM']],
       ['Samplers (5)', 'Schedule types (2)'],
       'Names in your images that this WebUI does not have.', 1]);
check('21. a name is text, never markup', Boolean($('#mm_injected_name')), false);

namesHeld = new Promise((resolve) => { releaseNames = resolve; });
findButton()?.click();
$('#mm_settings_search').focus();
releaseNames();
await waitFor('the names again', () => findButton() && !findButton().disabled);
namesHeld = null;
check('21. a person who went on to another box meanwhile stays there (guard)', document.activeElement === $('#mm_settings_search'));

const keptBox = boxFor('dpm2a');
sendAs('dpm2a', 'Euler a');
check('22. a pick: one unsaved change, its row marked, the box itself left in place',
      [status(), mapped('dpm2a'), mapped('deis2m'), Boolean(keptBox) && boxFor('dpm2a') === keptBox],
      ['1 unsaved change', true, false, true]);
sendAs('dpm2a', '');
check('22. Not mapped again: no change', [status(), mapped('dpm2a')], ['', false]);
sendAs('ddimuniform', '');
const turnedOff = [status(), rowsOf('schedule_types').at(-1), mapped('ddimuniform')];
sendAs('ddimuniform', 'DDIM');
check('22. an exact match turned off: no longer marked; set to its own again, marked, and no change',
      [turnedOff, status(), rowsOf('schedule_types').at(-1), mapped('ddimuniform')],
      [['1 unsaved change', ['ddim_uniform', '52', ''], false], '', ['ddim_uniformExact match', '52', 'DDIM'], true]);
const saveStandIns = async () => {
    const before = saved.length;
    $('#mm_settings_save').click();
    await waitFor('the save of the stand-ins', () => saved.length > before);
};
sendAs('ddimuniform', '');
sendAs('heunpp2', 'Heun');
sendAs('dpm2a', 'Euler a');
await saveStandIns();
check('22. Save sends the text the server writes: sorted, no spaces, the one turned off as nothing', posted.at(-1),
      { [STAND_INS]: '{"samplers":{"DPM2 a":"Euler a","heunpp2_gpu":"Heun"},"schedule_types":{"ddim_uniform":""}}' });

SETTINGS[STAND_INS].value = '{"samplers":{"deis_2m":"RES4LYF deis_2m","heunpp2":"Heun"},"schedule_types":{"ddim_uniform":""}}';
await openAfresh();
check('21. opened again: what was chosen, with no names read until the button is pressed',
      [rowsOf('samplers'), rowsOf('schedule_types'), status()],
      [[['Flux RealisticExact match', '', 'DPM++ 2s a RF'],
        ['deis_2m RES4LYF deis_2m is not in this WebUI now: not used', '', 'RES4LYF deis_2m'], ['heunpp2', '', 'Heun']],
       [['ddim_uniform', '', '']], '']);
await find();
check('21. one row for a name however it is spelt, with its count; the pick that is gone still chosen',
      rowsOf('samplers').slice(0, 3),
      [['heunpp2', '1,031', 'Heun'], ['DPM2 a', '412', ''],
       ['deis_2m RES4LYF deis_2m is not in this WebUI now: not used', '18', 'RES4LYF deis_2m']]);
sendAs('heunpp2', 'Euler');
await saveStandIns();
check('22. another picked for it: kept under the spelling it was saved under, and the gone one kept too', posted.at(-1),
      { [STAND_INS]: '{"samplers":{"deis_2m":"RES4LYF deis_2m","heunpp2":"Euler"},"schedule_types":{"ddim_uniform":""}}' });
await openAfresh();
await find();
table()?.querySelector('.mm-settings-reset')?.click();
check('22. Reset: every pick gone, the exact matches as they are, the names found still there',
      [rowsOf('samplers').map((r) => r[2]), rowsOf('schedule_types'), status(), findNote()],
      [['', '', '', '', 'DPM++ 2s a RF'], [['beta57', '77', ''], ['ddim_uniformExact match', '52', 'DDIM']], '1 unsaved change',
       'Names in your images that this WebUI does not have.']);
await saveStandIns();
check('22. saved as nothing', posted.at(-1), { [STAND_INS]: '' });
SETTINGS[STAND_INS].value = '{"schedule_types":{"DDIM Uniform":""}}';
await openAfresh();
check('22. an exact match turned off under another spelling of its name: off in its row', rowsOf('schedule_types'), [['ddim_uniform', '', '']]);
sendAs('ddimuniform', 'DDIM');
await saveStandIns();
check('22. and on again, with nothing left of it', posted.at(-1), { [STAND_INS]: '' });

await openAfresh();
namesAnswer = { success: false, error: "this WebUI's samplers could not be read" };
await find();
check('21. it could not: why, in the same place, the rows as they were',
      [findNote(), rowsOf('samplers').length], ["Your images could not be read: this WebUI's samplers could not be read", 1]);
namesAnswer = 'unreached';
await find();
check('21. nor reach the server: said too', findNote(), 'Your images could not be read: Failed to fetch');
namesAnswer = { success: true, samplers: [], schedule_types: [] };
await find();
check('21. pressed again, it could, and no name is missing: said', [findNote(), rowsOf('samplers')],
      ['This WebUI has every sampler and schedule type your images name.', [['Flux RealisticExact match', '0', 'DPM++ 2s a RF']]]);
namesAnswer = null;
await openAfresh();
namesHeld = new Promise((resolve) => { releaseNames = resolve; });
findButton()?.click();
await reopen({ section: 'send' });
releaseNames();
namesHeld = null;
await new Promise((resolve) => setTimeout(resolve, 60));
check('21. an answer for a window opened again since is dropped', [findNote(), rowsOf('samplers').length, findButton()?.disabled],
      ['Lists the names your images use that this WebUI does not have.', 1, false]);
// Sort by, on names whose two orders differ in both lists.
const counted = (rows) => rows.map(([name, count]) => ({ ...tableRow(name), count }));
namesAnswer = { success: true, samplers: counted([['res_16s', 9], ['DPM2 a', 7], ['res_2m', 5], ['deis_2m', 3]]),
                schedule_types: counted([['linear_quadratic', 8], ['beta57', 2]]) };
const BY_COUNT = [['res16s', 'dpm2a', 'res2m', 'deis2m', 'fluxrealistic'], ['linearquadratic', 'beta57', 'ddimuniform']];
const BY_NAME = [['deis2m', 'dpm2a', 'fluxrealistic', 'res2m', 'res16s'], ['beta57', 'ddimuniform', 'linearquadratic']];
const bothLists = () => [namesIn('samplers'), namesIn('schedule_types')];
await openAfresh();
check('25. Sort by, with no counts to sort by yet: greyed', sortBy(), [['Most images', 'true', true], ['Name', 'false', true]]);
await find();
check('25. the names found: the most used first, and Sort by can be pressed', [bothLists(), sortBy()],
      [BY_COUNT, [['Most images', 'true', false], ['Name', 'false', false]]]);
sendAs('dpm2a', 'Euler a');
sortButtons()[1]?.focus();
sortButtons()[1]?.click();
check('25. Name: both lists A to Z, case aside, a number read as one', [bothLists(), sortBy().map(([, pressed]) => pressed)],
      [BY_NAME, ['false', 'true']]);
check('25. an unsaved pick stays in its row, and the focus on the button',
      [sortButtons().length, sentAs(boxFor('dpm2a')), mapped('dpm2a'), status(), document.activeElement === sortButtons()[1]],
      [2, 'Euler a', true, '1 unsaved change', true]);
sendAs('dpm2a', '');
await find();
check('25. the names found again: still by name', bothLists(), BY_NAME);
sendAs('dpm2a', 'Euler a');
table()?.querySelector('.mm-settings-reset')?.click();
check('25. nor does Reset change the order', [bothLists(), sortBy(), sentAs(boxFor('dpm2a'))],
      [BY_NAME, [['Most images', 'false', false], ['Name', 'true', false]], '']);
sortButtons()[0]?.click();
check('25. Most images again: the most used first', [bothLists(), sortBy().map(([, pressed]) => pressed)], [BY_COUNT, ['true', 'false']]);
sortButtons()[1]?.click();
sendAs('dpm2a', 'Euler a');
await reopen({ section: 'send' });
check('30. opened again: the names found and their order stay, the unsaved pick does not',
      [bothLists(), headings(), sortBy().map(([, pressed]) => pressed), findNote(), sentAs(boxFor('dpm2a')), status()],
      [BY_NAME, ['Samplers (5)', 'Schedule types (3)'], ['false', 'true'], 'Names in your images that this WebUI does not have.', '', '']);
await openAfresh();
// The search over the two lists.
const EULERS = CHOICES.samplers.offered.filter((name) => /euler/i.test(name));
const nameSearch = () => table()?.querySelector('[data-stand-in-search]');
const searchFor = (text) => { if (nameSearch()) type(nameSearch(), text); };
const noMatch = () => Array.from(table()?.querySelectorAll('[data-stand-in-list]') || []).map((l) => l.querySelector('.mm-settings-help')?.textContent ?? '');
searchFor('flux');
check('26. a search before the names are found: the rows there are, with no count in the headings',
      [bothLists(), headings()], [[['fluxrealistic'], []], ['Samplers', 'Schedule types']]);
searchFor('');
await find();
sendAs('dpm2a', 'Euler a');
nameSearch()?.focus();
searchFor('2M');
check('26. a search: both lists narrowed to the names that hold it, case aside, the headings saying how many of how many',
      [bothLists(), headings(), noMatch()],
      [[['res2m', 'deis2m'], []], ['Samplers (2 of 5)', 'Schedule types (0 of 3)'], ['', 'No name matches your search.']]);
check('26. the box typed in keeps the focus, and no setting is changed by it',
      [document.activeElement === nameSearch(), nameSearch()?.value, status()], [true, '2M', '1 unsaved change']);
sortButtons()[1]?.click();
check('26. sorted while searching: the same names, by name', [bothLists(), nameSearch()?.value], [[['deis2m', 'res2m'], []], '2M']);
await find();
check('26. the names found again: still narrowed', bothLists(), [['deis2m', 'res2m'], []]);
searchFor('m res');
check('26. every word typed, in any order', bothLists(), [['res2m'], []]);
searchFor('DPM2_A');
check('26. however it spells its spaces', bothLists(), [['dpm2a'], []]);
searchFor('euler');
check('26. by the name in the image, not by what it is sent as', bothLists(), [[], []]);
searchFor('dpm2');
check('26. an unsaved pick is still in its row', [bothLists()[0], sentAs(boxFor('dpm2a'))], [['dpm2a'], 'Euler a']);
table()?.querySelector('.mm-settings-reset')?.click();
check('26. Reset keeps the search', [bothLists()[0], nameSearch()?.value, sentAs(boxFor('dpm2a'))], [['dpm2a'], 'dpm2', '']);
searchFor('');
check('26. emptied: every name again', [bothLists(), headings(), noMatch()], [BY_NAME, ['Samplers (5)', 'Schedule types (3)'], ['', '']]);
searchFor('2m');
await reopen({ section: 'send' });
check('30. opened again: the search over them stays too', [nameSearch()?.value, bothLists(), headings()],
      ['2m', [['deis2m', 'res2m'], []], ['Samplers (2 of 5)', 'Schedule types (0 of 3)']]);
await openAfresh();

// The search in Send as.
await find();
sendAs('dpm2a', 'Heun');
boxFor('dpm2a')?.click();
check('27. Send as pressed: the list in the window, its search focused, what is chosen marked and pointed at',
      [$('#mm_settings').contains(menu()), document.activeElement === menuSearch(), choiceTexts(), pointedAt(),
       choices().filter((o) => o.getAttribute('aria-selected') === 'true').map((o) => o.textContent), boxFor('dpm2a')?.getAttribute('aria-expanded')],
      [true, true, ['Not mapped', ...CHOICES.samplers.offered], ['Heun'], ['Heun'], 'true']);
typeInMenu('EULER');
check('27. typed: the choices that hold it, in the box\'s order, the one it names in full pointed at',
      [choiceTexts(), pointedAt(), menu()?.querySelector('[role="status"]')?.textContent], [EULERS, ['Euler'], '']);
typeInMenu('dpmpp_2m');
check('27. a sampler under ComfyUI\'s spelling', choiceTexts(), ['DPM++ 2M']);
typeInMenu('eul');
check('27. naming none in full: the first', pointedAt(), [EULERS[0]]);
typeInMenu('m');
check('27. Not mapped holds it too: a sampler is pointed at all the same, or Enter would undo the pick',
      [choiceTexts(), pointedAt()], [['Not mapped', 'DPM++ 2M', 'DPM++ 2s a RF'], ['DPM++ 2M']]);
typeInMenu('not');
check('27. it alone: pointed at', [choiceTexts(), pointedAt()], [['Not mapped'], ['Not mapped']]);
typeInMenu('eul');
menuKey('ArrowDown');
const down = pointedAt();
menuKey('ArrowUp');
const up = pointedAt();
menuKey('ArrowUp');
check('27. the arrows: the next, the one before, and round from the first to the last, of what is left',
      [down, up, pointedAt(), menuSearch()?.getAttribute('aria-activedescendant') === menu()?.querySelector('.mm-search-menu-active')?.id],
      [[EULERS[1]], [EULERS[0]], [EULERS.at(-1)], true]);
typeInMenu('zzz');
const kept = menuKey('Enter');
check('27. nothing holds it: said, and Enter picks nothing', [choiceTexts(), menu()?.querySelector('[role="status"]')?.textContent, kept, Boolean(menu())],
      [[], 'No match', true, true]);
typeInMenu('euler a');
menuKey('Enter');
check('27. Enter: picked, the list closed, the focus back on the button, which says it to a screen reader too',
      [sentAs(boxFor('dpm2a')), Boolean(menu()), document.activeElement === boxFor('dpm2a'), boxFor('dpm2a')?.getAttribute('aria-label'),
       boxFor('dpm2a')?.getAttribute('aria-expanded'), status()],
      ['Euler a', false, true, 'Send DPM2 a as: Euler a', 'false', '1 unsaved change']);
boxFor('dpm2a')?.click();
typeInMenu('heun');
escape();
check('27. Esc: the list alone closed, nothing picked, the window still open',
      [Boolean(menu()), $('#mm_settings').open, sentAs(boxFor('dpm2a')), document.activeElement === boxFor('dpm2a')], [false, true, 'Euler a', true]);
boxFor('dpm2a')?.click();
check('27. Tab: closed, and left to the browser to go on from the button',
      [menuKey('Tab'), Boolean(menu()), document.activeElement === boxFor('dpm2a')], [false, false, true]);
boxFor('dpm2a')?.click();
boxFor('res2m')?.click();
check('27. another row\'s pressed: its list in place of the first, one open at a time',
      [document.querySelectorAll('.mm-search-menu').length, menu()?.querySelector('[role="listbox"]')?.getAttribute('aria-label'),
       boxFor('dpm2a')?.getAttribute('aria-expanded'), boxFor('res2m')?.getAttribute('aria-expanded')], [1, 'Send res_2m as', 'false', 'true']);
boxFor('res2m')?.click();
check('27. pressed again: closed', Boolean(menu()), false);
boxFor('res2m')?.click();
const pressed = new window.Event('mousedown', { bubbles: true, cancelable: true });
choices()[0]?.dispatchEvent(pressed);
const inSearch = new window.Event('mousedown', { bubbles: true, cancelable: true });
menuSearch()?.dispatchEvent(inSearch);
check('27. a press on the list does not take the focus off the search; one in the search is the browser\'s',
      [pressed.defaultPrevented, inSearch.defaultPrevented], [true, false]);
menu()?.querySelector('[role="listbox"]')?.dispatchEvent(new window.Event('scroll', { bubbles: true }));
const scrolledItself = Boolean(menu());
$('#mm_settings_body').dispatchEvent(new window.Event('scroll', { bubbles: true }));
check('27. scrolled itself it stays; what lies behind it scrolled, it closes', [scrolledItself, Boolean(menu())], [true, false]);
boxFor('res2m')?.click();
nameSearch()?.click();
check('27. a click elsewhere closes it', Boolean(menu()), false);
sendAs('dpm2a', '');
boxFor('res2m')?.click();
// Closed with no click, which would close the list by itself: a phone's back gesture.
$('#mm_settings').dispatchEvent(new window.Event('cancel', { cancelable: true }));
await waitFor('the window closed over an open list', () => !$('#mm_settings').open);
check('27. the window closed: the list gone with it', Boolean(menu()), false);
// A sampler's two boxes (28): its name is whole, a schedule type at its end included.
$('[data-act="cancel"]')?.click();
namesAnswer = { success: true, samplers: counted([['DPM2 a', 9], ['DPM2 a Karras', 8], ['euler_capitanZiT', 7]]), schedule_types: [] };
await openAfresh();
await find();
const FROM_IMAGE = ['From the image', true, 'Pick a sampler first.'];
check('28. what each box says at first: greyed with no sampler to go with, and where the name gives one; the sampler a name holds filled in, unmarked',
      [rowsOf('samplers').map(([name, , use]) => [name, use]), ['dpm2a', 'dpm2akarras', 'eulercapitanzit', 'fluxrealistic'].map(typeSays)],
      [[['DPM2 a', ''], ['DPM2 a Karras', ''], ['euler_capitanZiT', 'Euler'], ['Flux RealisticExact match', 'DPM++ 2s a RF']],
       [FROM_IMAGE, ['Karras', true, 'The name gives Karras, which this WebUI has.'], ['Not mapped', false, ''], ['From the image', false, '']]]);
boxFor('eulercapitanzit')?.click();
const heldSampler = choiceTexts();
boxFor('eulercapitanzit')?.click();
check('28. a name that holds a sampler of yours is never missing: no Not mapped to pick', heldSampler, CHOICES.samplers.offered);
sendAs('dpm2a', 'Euler a');
check('28. a sampler picked: its schedule type can be, and says so to a screen reader',
      [typeSays('dpm2a'), typeBox('dpm2a')?.getAttribute('aria-label')], [['From the image', false, ''], 'Schedule type for DPM2 a: From the image']);
typeBox('dpm2a')?.click();
check('28. pressed: From the image, then what the box offers, under a name of its own',
      [choiceTexts(), menu()?.querySelector('[role="listbox"]')?.getAttribute('aria-label')], [['From the image', ...CHOICES.schedule_types.offered], 'Schedule type for DPM2 a']);
typeBox('dpm2a')?.click();
typeBox('eulercapitanzit')?.click();
check('28. for a name whose own is missing: Not mapped first', choiceTexts()[0], 'Not mapped');
typeBox('eulercapitanzit')?.click();
pickType('dpm2a', 'Beta');
pickType('eulercapitanzit', 'Karras');
sendAs('dpm2akarras', 'Heun');
check('28. picked: each in its own box, the focus on it, the sampler\'s left alone',
      [sentAs(boxFor('dpm2a')), typeSays('dpm2a')[0], typeBox('dpm2a')?.getAttribute('aria-label'), sentAs(boxFor('eulercapitanzit')), typeSays('eulercapitanzit')[0], typeSays('dpm2akarras')],
      ['Euler a', 'Beta', 'Schedule type for DPM2 a: Beta', 'Euler', 'Karras', ['Karras', true, 'The name gives Karras, which this WebUI has.']]);
await saveStandIns();
check('28. saved: the schedule types in a part of their own, the sampler filled in not kept', posted.at(-1),
      { [STAND_INS]: '{"sampler_types":{"DPM2 a":"Beta","euler_capitanZiT":"Karras"},"samplers":{"DPM2 a":"Euler a","DPM2 a Karras":"Heun"}}' });
SETTINGS[STAND_INS].value = posted.at(-1)?.[STAND_INS] ?? '';
await openAfresh();
check('28. opened again: all as saved, a row for a name with a schedule type alone too',
      [rowsOf('samplers').map(([name, , use]) => [name, use]), ['dpm2a', 'eulercapitanzit'].map((k) => typeSays(k)[0]), status()],
      [[['Flux RealisticExact match', 'DPM++ 2s a RF'], ['DPM2 a', 'Euler a'], ['DPM2 a Karras', 'Heun'], ['euler_capitanZiT', 'Euler']], ['Beta', 'Karras'], '']);
sendAs('eulercapitanzit', 'Euler a');
sendAs('eulercapitanzit', 'Euler');
check('28. another sampler for a name that holds one, and its own again: no change, its schedule type kept', [status(), typeSays('eulercapitanzit')[0]], ['', 'Karras']);
sendAs('dpm2a', '');
check('28. the sampler taken back: its schedule type with it, the box greyed again', typeSays('dpm2a'), FROM_IMAGE);
pickType('eulercapitanzit', 'Not mapped');
await saveStandIns();
check('28. and neither saved', posted.at(-1), { [STAND_INS]: '{"samplers":{"DPM2 a Karras":"Heun"}}' });
SETTINGS[STAND_INS].value = '{"sampler_types":{"DPM2 a":"Gone type","euler_capitanZiT":"Gone type"},"samplers":{"DPM2 a":"Gone sampler"}}';
await openAfresh();
check('28. gone from this WebUI: each said on its row, and still chosen; with no sampler left to go with, greyed',
      [rowsOf('samplers').map(([name]) => name), typeSays('dpm2a'), typeSays('eulercapitanzit')],
      [['Flux RealisticExact match', 'DPM2 a Gone sampler is not in this WebUI now: not used Gone type is not in this WebUI now: not used',
        'euler_capitanZiT Gone type is not in this WebUI now: not used'], ['Gone type', true, 'Pick a sampler first.'], ['Gone type', false, '']]);
typeBox('eulercapitanzit')?.click();
check('28. and a choice of its list still', choiceTexts().slice(0, 2), ['Not mapped', 'Gone type']);
menuKey('Escape');
SETTINGS[STAND_INS].value = '{"sampler_types":{"heunpp2_gpu":"Beta"},"samplers":{"heunpp2":"Heun"}}';
await openAfresh();
pickType('heunpp2', 'Karras');
await saveStandIns();
check('28. another spelling\'s schedule type changed: kept under that spelling, one row for both', [rowsOf('samplers').length, posted.at(-1)],
      [2, { [STAND_INS]: '{"sampler_types":{"heunpp2_gpu":"Karras"},"samplers":{"heunpp2":"Heun"}}' }]);
SETTINGS[STAND_INS].value = '{"samplers":{"deis_2m":"RES4LYF deis_2m"}}';
await openAfresh();
boxFor('deis2m')?.click();
check('27. a pick that is gone from this WebUI: still a choice, after Not mapped', choiceTexts().slice(0, 2), ['Not mapped', 'RES4LYF deis_2m']);
menuKey('Escape');
SETTINGS[STAND_INS].value = '';
await openAfresh();
namesAnswer = null;
// Opened by the notice's link: a row for each name it says is missing. The
// window closed first: a question about unsaved picks still up holds the focus.
$('[data-act="cancel"]').click();
await waitFor('the window closed', () => !$('#mm_settings').open);
const LINK = JSON.stringify([{ name: 'DPM2 a&b', kind: 'sampler' }, { name: 'heunpp2', kind: 'sampler' }, { name: 'beta57', kind: 'schedule type' }]);
SETTINGS[STAND_INS].value = '{"samplers":{"heunpp2_gpu":"Gone sampler"}}';
await reopen({ section: 'send' });
await find();
sortButtons()[1]?.click();
searchFor('deis');
await reopen({ focus: STAND_INS, names: LINK });
check('30. by a notice\'s link: no search left to hide the names it asks for', [nameSearch()?.value, headings()], ['', ['Samplers', 'Schedule types']]);
check('24. opened by a notice\'s link: the server asked with its names, each in a row of its list, first',
      [namesOpenedWith, rowsOf('samplers').map(([name]) => name), rowsOf('schedule_types').map(([name]) => name)],
      [LINK, ['DPM2 a&b', 'heunpp2 Gone sampler is not in this WebUI now: not used', 'Flux RealisticExact match'],
       ['beta57', 'ddim_uniformExact match']]);
check('24. in the Send group, the setting marked and the first of them focused',
      [shownSections(), table()?.classList.contains('mm-settings-marked'), document.activeElement?.dataset?.standIn],
      [['send'], true, 'dpm2a&b']);
// The table is taller than the list it is in: scrolled to from its top, where centred it would show its middle.
const wasScroll = window.HTMLElement.prototype.scrollIntoView;
const placedAt = [];
window.HTMLElement.prototype.scrollIntoView = function(how) { placedAt.push([this.dataset.key, how?.block]); };
const heights = { offsetHeight: 900, clientHeight: 500 };
Object.keys(heights).forEach((side) => Object.defineProperty(window.HTMLElement.prototype, side, {
    configurable: true, get() { return this.dataset.key === STAND_INS || this.id === 'mm_settings_body' ? heights[side] : 40; } }));
await reopen({ focus: STAND_INS, names: LINK });
await reopen({ focus: 'model_manager_send_clip_skip_max' });
check('24. scrolled to from its top, taller than the list; a lower one still in the middle', placedAt,
      [[STAND_INS, 'start'], ['model_manager_send_clip_skip_max', 'center']]);
Object.keys(heights).forEach((side) => delete window.HTMLElement.prototype[side]);
window.HTMLElement.prototype.scrollIntoView = wasScroll;
await reopen({ focus: STAND_INS, names: LINK });
sendAs('dpm2a&b', 'Euler a');
sendAs('beta57', 'Beta');
await saveStandIns();
check('24. picked and saved', posted.at(-1),
      { [STAND_INS]: '{"samplers":{"DPM2 a&b":"Euler a","heunpp2_gpu":"Gone sampler"},"schedule_types":{"beta57":"Beta"}}' });
await reopen({ focus: STAND_INS });
check('24. opened by "your settings": no names asked with, the ones chosen for in their rows',
      [namesOpenedWith, rowsOf('schedule_types')], ['', [['ddim_uniformExact match', '', 'DDIM'], ['beta57', '', 'Beta']]]);
SETTINGS[STAND_INS].value = '';
choicesUnread = true;
await reopen({ section: 'send' });
check('21. this WebUI\'s samplers unread: said, with no table that would call every pick gone',
      [table()?.querySelector('.mm-settings-wide-ctl')?.textContent.trim(), Boolean(findButton())],
      ["This WebUI's samplers could not be read; the console says why.", false]);
choicesUnread = false;

// The count is the way to a row's images (#509), in the Civitai Images tab.
const showImages = (key) => boxFor(key)?.closest('.mm-settings-map-row').querySelector('.mm-settings-map-images button');
await openAfresh();
await find();
check('29. the Civitai Images tab off: each count greyed, saying why; a row no image gives has none to press',
      [showImages('dpm2a')?.textContent, showImages('dpm2a')?.disabled, showImages('dpm2a')?.title, Boolean(showImages('fluxrealistic'))],
      ['412', true, 'The Civitai Images tab has not started yet', false]);
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_gallery.py'));
document.body.insertAdjacentHTML('afterbegin', '<div id="tabs"><button id="tab_gallery_tab-button" class="selected">Civitai Images</button></div>');
await startTab('gallery');
const searched = [];
(await tabEntries('gallery.mjs')).showSearch = (text) => { searched.push([text, $('#mm_settings').open]); };
check('29. on: it can be pressed, and says what it does', [showImages('dpm2a')?.disabled, showImages('dpm2a')?.title],
      [false, 'Show the images that give DPM2 a, in Civitai Images']);
showImages('dpm2a')?.click();
await waitFor('the sampler\'s images', () => searched.length);
check('29. a sampler\'s count: its search, the window closed first', searched, [['sampler:"DPM2 a"', false]]);
await reopen({ section: 'send' });
showImages('beta57')?.click();
await waitFor('the schedule type\'s images', () => searched.length > 1);
check('29. a schedule type\'s', searched.at(-1), ['scheduler:"beta57"', false]);
await reopen({ section: 'send' });
sendAs('dpm2a', 'Euler a');
confirmAnswer = false;
showImages('dpm2a')?.click();
await new Promise((resolve) => setTimeout(resolve, 60));
check('29. a pick not saved, and Keep editing: the window stays, with the pick, and no tab is opened',
      [searched.length, $('#mm_settings').open, sentAs(boxFor('dpm2a'))], [2, true, 'Euler a']);
confirmAnswer = true;
showImages('dpm2a')?.click();
await waitFor('the images after Discard', () => searched.length > 2);
check('29. Discard: they are shown', searched.at(-1), ['sampler:"DPM2 a"', false]);
await reopen();

// Remove, then the box typed in and emptied: Save still removes the key
// (#397). Last, so the removal saved here reaches no later check; the key is
// set on the stand-in first, as the code before #397 has lost it by now.
SETTINGS.model_manager_civitai_api_key.has_value = true;
await call('settings.open');
check('a key saved, its Remove drawn', [$('#mm_settings')?.open, Boolean(keyField()?.querySelector('[data-act="forget"]'))],
      [true, true]);
keyField()?.querySelector('[data-act="forget"]')?.click();
type(keyField().querySelector('input'), 'x');
type(keyField().querySelector('input'), '');
const removalSaves = saved.length;
$('#mm_settings_save').click();
await waitFor('the save of the removal', () => saved.length > removalSaves);
check('Remove, then a box typed in and emptied: Save sends the key empty', posted.at(-1),
      { model_manager_civitai_api_key: '' });

done();
