// View in the Resources dialog shows the model in the Civitai Browser tab (#260).
//
// It opened the version on civitai.com, in a new browser tab: out of the
// WebUI, where a download lands outside the library. It now closes the
// dialog, and the viewer under it, notes the tab's Previous Position, and
// opens the Civitai Browser at the model and the image's version - the model
// id asked of the server where the image's list leaves it out. A model
// Civitai answers 404 for loses View and Download to a red "Model deleted
// from Civitai". The website stays the way out where the Civitai Browser
// cannot help: off, or no model id to be had.
//
// The same answer from the server holds each version's base model and family,
// and a checkpoint's row says them, beside its kind (#439).
import { act, checker, mountTab, press, sharedModule, startTab, tabEntries, tabMarkup, withGalleryPages }
    from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
// Every Download cell a dialog draws holds a short state, a button or nothing (#451): any other
// words a cell takes, at any moment, are kept here, and checked at the end (shortCells).
function shortCells() {
    const SHORT = /^(|Installed|Setting up\.\.\.|Queued|Starting\.\.\.|Downloading\.\.\.|\d+%|Paused, \d+%|Adding to library\.\.\.|Not on Civitai|Download|Download newest|Retry)$/;
    const long = new Set();
    new window.MutationObserver(() => document.querySelectorAll('.mm-resources-modal .mm-res-actions').forEach((c) => {
        const words = c.textContent.replace(/\s+/g, ' ').trim();
        if (!SHORT.test(words)) long.add(words);
    })).observe(document.body, { childList: true, subtree: true, characterData: true });
    return long;
}
const longCells = shortCells();
const { check, waitFor, done } = checker();
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_civitai_browser.py'));
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_gallery.py'));
globalThis.onAfterUiUpdate = globalThis.onAfterUiUpdate || (() => {});

const VERSION_ID = 5001;                  // the version whose gallery this is
const MODEL = {
    id: VERSION_ID, model_id: 4001, name: 'A Model', display_name: 'A Model',
    version_name: 'v1', base_model: 'SDXL 1.0', model_type: 'LORA',
    file_path: 'C:/models/a.safetensors', file_name: 'a.safetensors',
    file_size: 1e9, nsfw_level: 1, has_civitai_data: true,
    local_version_count: 1, trained_words: [], tags: [],
};
const RESOURCES = [
    { type: 'LORA', name: 'Has Model Id', modelVersionId: 6001, modelId: 600 },
    // Civitai's list on an image sometimes names a version alone.
    { type: 'LORA', name: 'No Model Id', modelVersionId: 6002 },
    { type: 'LORA', name: 'Deleted Model', modelVersionId: 6003, modelId: 603 },
    { type: 'Checkpoint', name: 'Deleted But Held', modelVersionId: 6004, modelId: 604 },
    { type: 'LORA', name: 'Version Gone', modelVersionId: 6005, modelId: 605 },
    // Civitai could not be asked about it: no answer.
    { type: 'LORA', name: 'Not Answered', modelVersionId: 6006 },
];
const IMAGE = {
    id: 4242, url: 'https://example.invalid/4242.jpeg', browsingLevel: 1, mm_level: 1,
    meta: { prompt: 'a prompt long enough to read', civitaiResources: RESOURCES },
};
// The server's answer per version (resources.missing_files): a 404 for the
// model alone is gone; a model whose version is gone still has its model id.
const ANSWERS = {
    6001: { file_stem: 'has', file_type: 'LORA', model_id: 600, name: 'Has Model Id', version_name: 'v1' },
    6002: { file_stem: 'no_id', file_type: 'LORA', model_id: 602, name: 'No Model Id', version_name: 'v1' },
    6003: { gone: true },
    6004: { gone: true },
    6005: { version_gone: true, model_id: 605, name: 'Version Gone', file_type: 'LORA' },
    // The gallery's own version, which the image does not name: its added row is asked too (#479's follow-up).
    [VERSION_ID]: { file_stem: 'a', file_type: 'LORA', model_id: 4001, name: 'A Model', version_name: 'v1' },
};
// What a hash is of (resources.resolve_hashes).
const HASHES = { abcdef1234: { version_id: 7201, model_id: 720, name: 'Found by hash', version_name: 'v1',
                               model_type: 'Checkpoint' },
                 ffff000001: { version_id: null } };
// The versions the library holds (image-resources).
const heldVersions = { 6004: { version_id: 6004 }, 7102: { version_id: 7102 } };
const awayVersions = {};          // in the library, its file away (#418)
const asked = [];                          // each missing-resources request's versions
let hold = null;                           // a promise the answer waits on: a slow Civitai
let holdHashes = null;                     // a promise the hash lookup waits on
const opened = [];                         // what window.open was asked to open
window.open = (...args) => { opened.push(args[0]); return null; };

globalThis.fetch = withGalleryPages(async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    if (href.includes('/model-manager/ui-options')) {
        return reply({ success: true, samplers: ['Euler'], schedulers: ['Simple'], has_api_key: true,
                       image_browsing: 'continuous', gallery_grid: 'Classic',
                       family_names: { sd: 'SD 1.x', xl: 'SDXL', anima: 'Anima' } });
    }
    if (href.includes('/model-manager/missing-resources')) {
        const versions = JSON.parse(new URLSearchParams(String(init.body || '')).get('versions') || '[]');
        asked.push(versions);
        if (hold) await hold;
        const answered = {};
        for (const { version_id: id } of versions) if (ANSWERS[id]) answered[id] = ANSWERS[id];
        return reply({ success: true, versions: answered, hashes: {} });
    }
    if (href.includes('/model-manager/image-resources')) {
        const ids = (new URL(href, 'http://webui').searchParams.get('version_ids') || '').split(',');
        return reply({ success: true, versions: Object.fromEntries(ids.filter(id => heldVersions[id]).map(id => [id, heldVersions[id]])),
                       away: Object.fromEntries(ids.filter(id => awayVersions[id]).map(id => [id, awayVersions[id]])) });
    }
    if (href.includes('/model-manager/resolve-hashes')) {
        if (holdHashes) await holdHashes;
        const hashes = (new URLSearchParams(String(init.body || '')).get('hashes') || '').split(',');
        return reply({ success: true, resolved: Object.fromEntries(hashes.filter(h => HASHES[h]).map(h => [h, HASHES[h]])), deferred: [] });
    }
    if (href.includes('/model-manager/gallery/browse')) {
        return reply({ success: true, seed: 1, more: false, state: { total: 1, filtered: 1 }, scope: { count: 1 },
            tiles: [{ kind: 'image', image: { ...IMAGE, width: 1024, height: 1536, mm_level_from_prompt: false },
                      model: { id: 40, name: 'A LoRA', civitai_type: 'LORA', model_type: 'LORA', base_model: 'SDXL 1.0' },
                      version: { id: 400, name: 'v1', file_path: 'C:/models/Lora/a.safetensors', file_type: 'LORA',
                                 base_model: 'SDXL 1.0' } }] });
    }
    if (href.includes('/model-manager/models/details')) {
        return reply({ success: true, model: {
            ...MODEL, images: [IMAGE],
            images_state: { version_id: VERSION_ID, next_cursor: null, sync_date: '2026-01-01T00:00:00Z',
                            total_count: 1, hidden_count: 0, hidden_nsfw: 0, hidden_promptless: 0,
                            nsfw_images: 'all', hide_promptless_images: true },
        } });
    }
    if (href.includes('/model-manager/models/versions')) return reply({ success: true, versions: [MODEL] });
    if (href.includes('/model-manager/models')) {
        return reply({ success: true, total: 1, page: 1, page_size: 10, models: [MODEL] });
    }
    return reply({ success: true });
});

await startTab('modelManager');
await startTab('civitaiBrowser');
// The Civitai Browser's entry, stood in for: what it was opened at.
const shown = [];
(await tabEntries('civitai_browser.mjs')).showModel = async (query) => { shown.push(query); };
document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));

const panel = () => document.querySelector('.mm-resources-modal');
const row = (versionId) => panel()?.querySelector(`[data-res-name="${versionId}"]`)?.closest('.mm-res-row') || null;
const view = (versionId) => row(versionId)?.querySelector('[data-action="resources.view"]') || null;
// View's own button, CB (#268), in the cell after the Download cell (#377, R4); the name above does the same.
const viewButton = (versionId) => row(versionId)?.querySelector('.mm-res-open [data-action="resources.view"]') || null;
const actions = (versionId) => row(versionId)?.querySelector('.mm-res-actions')?.textContent.replace(/\s+/g, ' ').trim();
// A row's status line, fact by fact (#451): its kind, and its words without the mark.
const facts = (versionId) => Array.from(row(versionId)?.querySelectorAll('.mm-res-status .mm-res-fact') || [])
    .map((f) => [f.className.replace(/.*mm-res-fact-/, ''), f.textContent.replace(f.querySelector('.mm-res-mark')?.textContent || '', '').trim()]);
// No button, no press: a check fails rather than the suite.
const pressView = (versionId) => (view(versionId) ? press(view(versionId)) : null);
const restoreShowing = (id) => {
    const button = document.getElementById(id);
    return Boolean(button) && button.style.display !== 'none';
};

document.getElementById('mm_load_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the grid', () => document.querySelectorAll('#mm_grid .model-card').length > 0);
await act('modelManager.selectModel', { index: 0 });
await waitFor('the gallery', () => document.querySelectorAll('#mm_images .mm-image-card').length > 0);

// ------------------------------------------------------------ the dialog asks
let release;
hold = new Promise((resolve) => { release = resolve; });
const opening = act('modelManager.showResources', { index: 0 });
await waitFor('the dialog', () => view(6001));
check('the dialog asks the server about every row, once, each with the model id it has - the gallery\'s added one too',
      asked, [[{ version_id: 6001, model_id: 600 }, { version_id: 6002, model_id: null },
               { version_id: 6003, model_id: 603 }, { version_id: 6004, model_id: 604 },
               { version_id: 6005, model_id: 605 }, { version_id: 6006, model_id: null },
               { version_id: VERSION_ID, model_id: 4001 }]]);
check('View says where it goes: the Civitai Browser', view(6001)?.title, 'Show this model in the Civitai Browser tab');
check('View is a button again, CB since #268, in a cell of its own at the row\'s right, after the Download cell (#377, R4)',
      [viewButton(6001)?.textContent.trim(), viewButton(6001)?.title,
       Array.from(row(6001)?.children || []).map((cell) => cell.className)],
      ['CB', 'Show this model in the Civitai Browser tab', ['mm-res-name', 'mm-res-actions', 'mm-res-open']]);

// ------------------------------------------------------------ pressed before the answer
const viewing = pressView(6002);
const looking = (versionId) => row(versionId)?.querySelector('.mm-res-looking')?.textContent.trim();
await waitFor('looking up', () => looking(6002) === 'Looking up...');
check('a row with no model id, pressed before the answer: "Looking up..." under its name, the name disabled',
      [looking(6002), view(6002)?.disabled], ['Looking up...', true]);
// "Looking up..." in it would widen View's column under the reader.
check('    and its View button disabled too, keeping its word',
      [viewButton(6002)?.textContent.trim(), viewButton(6002)?.disabled], ['CB', true]);
release();
hold = null;
await opening;
await viewing;
await waitFor('the Civitai Browser asked', () => shown.length === 1);
check('then the Civitai Browser, at the model id the answer gave and the image\'s version',
      shown, ['model:602 version:6002']);
check('nothing opened on the website, and the dialog closed', [opened, panel()], [[], null]);
check('the Model Manager noted its Previous Position, the image\'s card its target',
      [restoreShowing('mm_scroll_restore_btn'), localStorage.getItem('mm_scroll_target')],
      [true, '#mm_images .mm-image-card[data-index="0"]']);

// ------------------------------------------------------------ the rows, answered
await act('modelManager.showResources', { index: 0 });
await waitFor('the dialog again', () => view(6001));
await waitFor('the held version', () => actions(6004)?.includes('Installed'));
check('answers are kept: opened again, only the one Civitai could not answer is asked again',
      asked.slice(1), [[{ version_id: 6006, model_id: null }]]);
check('a model Civitai deleted: its name opens nothing, no Download - the red message on its status line (#377, R4; #451)',
      [view(6003), row(6003)?.querySelector('[data-action="resources.download"]') ?? null,
       actions(6003), facts(6003)],
      [null, null, '', [['err', 'Model deleted from Civitai']]]);
check('one the library holds keeps "Installed", the message on its status line',
      [view(6004), actions(6004), facts(6004)], [null, 'Installed', [['err', 'Model deleted from Civitai']]]);
check('a model whose version alone is gone keeps its View', !!view(6005), true);
check('    View\'s button too; a model Civitai deleted has an empty cell where it would be',
      [!!viewButton(6005), viewButton(6003), row(6003)?.querySelector('.mm-res-open')?.innerHTML.trim()], [true, null, '']);

const viewPressed = viewButton(6001);
if (viewPressed) await press(viewPressed);
await waitFor('the Civitai Browser asked again', () => shown.length === 2);
check('View\'s button on a row with its model id: the Civitai Browser at that model and version',
      shown[1], 'model:600 version:6001');

// ------------------------------------------------------------ no model id to be had
await act('modelManager.showResources', { index: 0 });
await waitFor('the dialog once more', () => view(6006));
await pressView(6006);
check('no model id, and Civitai could not answer for one: the website, the dialog left open',
      [opened, !!panel(), shown.length], [['https://civitai.com/model-versions/6006'], true, 2]);
opened.length = 0;

// ------------------------------------------------------------ the Civitai Images tab
// Its Resources is in the viewer: View closes both, and notes the tab's place.
document.querySelector('.mm-modal-close')?.dispatchEvent(new window.Event('click', { bubbles: true }));
await startTab('gallery');
await waitFor('the tile', () => document.querySelectorAll('#gal_grid .gen-tile').length === 1);
await press(document.querySelector('#gal_grid [data-action="gallery.view"][data-tile="0"]'));
await waitFor('the viewer', () => document.querySelector('[data-gal-resources]'));
document.querySelector('[data-gal-resources]').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('its dialog', () => view(6001));
// Scrolled down: a place at the top shows no Previous Position.
Object.defineProperty(window, 'scrollY', { value: 5000, configurable: true });
await pressView(6001);
await waitFor('the Civitai Browser asked from it', () => shown.length === 3);
check('from the viewer: the viewer closed with the dialog',
      [!!document.querySelector('[data-gal-resources]'), panel()], [false, null]);
check('and the Civitai Images tab noted its Previous Position', restoreShowing('gal_scroll_restore_btn'), true);

// ------------------------------------------------------------ the Civitai Browser off
const { stopTab } = await sharedModule('loading.mjs');
stopTab('civitaiBrowser');
await act('modelManager.showResources', { index: 0 });
await waitFor('the dialog, the Civitai Browser off', () => view(6001));
check('with the Civitai Browser off, View says it opens the website',
      view(6001)?.title, 'Open this version on Civitai');
await pressView(6001);
check('and does: the image\'s version on civitai.com', [opened, shown.length],
      [['https://civitai.com/model-versions/6001'], 3]);

// ------------------------------------------------------------ the gallery's own model first (#479)
// The image names the Model Manager's open version and the tile's last, each first in its own gallery.
document.querySelector('#mm_meta_modal')?.close();
RESOURCES.push({ type: 'LORA', name: 'A Model', modelVersionId: VERSION_ID, modelId: 4001 },
               { type: 'LORA', name: 'A LoRA', modelVersionId: 400, modelId: 40 });
const drawnVersions = () => Array.from(panel()?.querySelectorAll('[data-res-name]') || []).map((cell) => cell.dataset.resName);
await act('modelManager.showResources', { index: 0 });
check('479. in the Model Manager\'s gallery: its version first under the checkpoint, the rest in the image\'s order',
      drawnVersions(), ['6004', '5001', '6001', '6002', '6003', '6005', '6006', '400']);
document.querySelector('#mm_meta_modal')?.close();
await press(document.querySelector('#gal_grid [data-action="gallery.view"][data-tile="0"]'));
await waitFor('the viewer again', () => document.querySelector('[data-gal-resources]'));
document.querySelector('[data-gal-resources]')?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('its dialog again', () => panel());
check('    from the Civitai Images viewer: the tile\'s version first',
      drawnVersions(), ['6004', '400', '6001', '6002', '6003', '6005', '6006', '5001']);

// The base model belongs to the image's version, even if its model has other versions (#439).
document.querySelector('#mm_meta_modal').close();
const { showImageResources } = await sharedModule('resources.mjs');
const checkpoints = { meta: { civitaiResources: [
    { type: 'Checkpoint', name: 'Example', modelId: 710, modelVersionId: 7101 },
    { type: 'model', name: 'Example', modelId: 710, modelVersionId: 7102 },
    { type: 'Checkpoint', name: 'Example', modelId: 710, modelVersionId: 7103 },
    { type: 'LORA', name: 'Example style', modelId: 711, modelVersionId: 7111 },
    { type: 'Checkpoint', name: 'Deleted model', modelId: 712, modelVersionId: 7121 },
    { type: 'Checkpoint', name: 'Unanswered', modelVersionId: 7131 },
] } };
Object.assign(ANSWERS, {
    7101: { model_id: 710, base_model: 'Illustrious', family: 'xl' },
    7102: { model_id: 710, base_model: 'SDXL <i>1.0</i>', family: 'xl' },
    7103: { model_id: 710, version_gone: true, newest: { version_id: 7101, version_name: 'v3', file_stem: 'example' } },
    7111: { model_id: 711, base_model: 'Pony', family: 'xl' },
    7121: { gone: true },
});
const notes = id => row(id)?.querySelector('.mm-res-sub')?.textContent.trim();
const labels = ['Checkpoint · SDXL · Illustrious', 'Checkpoint · SDXL · SDXL <i>1.0</i>'];
const requestsBefore = asked.length;
hold = new Promise(resolve => { release = resolve; });
await showImageResources(checkpoints, 7102);
check('before the version lookup answers, both checkpoints show their kind',
      [notes(7101), notes(7102)], ['Checkpoint', 'Checkpoint']);
release();
hold = null;
await waitFor('the version lookup to redraw the open rows', () => row(7121)?.querySelector('.mm-res-fact-err'));
check('each checkpoint shows its family and its own base model, the installed one in its own gallery too',
      [notes(7101), notes(7102), actions(7101), actions(7102)], [...labels, 'Download', 'Installed']);
check('markup in the base model appears as literal text',
      [notes(7102), !!row(7102)?.querySelector('.mm-res-sub i')], [labels[1], false]);
check('a deleted version keeps its explanation beside a replacement row with its own base model',
      [notes(7103), facts(7103), actions(7103), notes(7101)],
      ['Checkpoint', [['info', 'deleted from Civitai · the newest is v3']], 'Download newest', labels[0]]);
check('a LoRA, a deleted model and an unanswered checkpoint keep their notes without an extra separator',
      [notes(7111), notes(7121), facts(7121), notes(7131)],
      ['LoRA', 'Checkpoint', [['err', 'Model deleted from Civitai']], 'Checkpoint']);

document.querySelector('#mm_meta_modal').close();
const reopened = showImageResources(checkpoints, 7102);
check('the first draw on reopening shows both cached labels', [notes(7101), notes(7102)], labels);
await reopened;
// A deleted version with a newest is asked again: whether the newest is held is read at each answer (#402).
check('one batch when opened, then only the unanswered version and the deleted one with a newest when reopened',
      asked.slice(requestsBefore).map(batch => batch.map(item => item.version_id)),
      [[7101, 7102, 7103, 7111, 7121, 7131], [7103, 7131]]);
document.querySelector('#mm_meta_modal').close();
await showImageResources({ meta: { civitaiResources: [
    { type: 'Checkpoint', name: 'Example', modelId: 710, modelVersionId: '7101' },
] } }, null);
check('a version ID recorded as text reads the same cached label', notes(7101), labels[0]);

// An image with infotext and no Civitai list: its checkpoint's version is found by the hash it gives.
ANSWERS[7201] = { model_id: 720, base_model: 'SDXL 1.0', family: 'sd' };
document.querySelector('#mm_meta_modal').close();
await showImageResources({ meta: { resources: [{ type: 'model', name: 'Named by hash', hash: 'ABCDEF1234' }] } }, null);
await waitFor('the version lookup to answer', () => asked.at(-1)[0].version_id === 7201 && /·/.test(notes(7201) || ''));
check('a checkpoint found by its hash shows its family and base model', notes(7201), 'Checkpoint · SD 1.x · SDXL 1.0');

// What the server says of the family is said as it is: the library's file can be of another than
// Civitai's base model is (above), and one Civitai deleted still has it.
Object.assign(ANSWERS, {
    7301: { model_id: 730, version_gone: true, family: 'xl' },
    7302: { gone: true, family: 'sd' },
    7303: { model_id: 730, base_model: 'Anima', family: 'anima' },
    7304: { model_id: 730, base_model: 'HiDream' },
    7305: { model_id: 730, base_model: 'Something New', family: 'new' },
    7306: { model_id: 730, family: 'xl' },
});
const others = { meta: { civitaiResources: [7301, 7302, 7303, 7304, 7305, 7306].map(id => (
    { type: 'Checkpoint', name: 'Example', modelId: 730, modelVersionId: id })) } };
document.querySelector('#mm_meta_modal').close();
await showImageResources(others, null);
await waitFor('the lookup of the others', () => row(7302)?.querySelector('.mm-res-fact-err'));
check('a deleted version and a deleted model: the family on the second line, their note on the status line',
      [notes(7301), facts(7301), notes(7302), facts(7302)],
      ['Checkpoint · SDXL', [['err', 'this version is deleted from Civitai']], 'Checkpoint · SD 1.x', [['err', 'Model deleted from Civitai']]]);
check('a family named as the base model is said once; no family, the base model alone; no base model, the family',
      [notes(7303), notes(7304), notes(7306)], ['Checkpoint · Anima', 'Checkpoint · HiDream', 'Checkpoint · SDXL']);
check('a family with no name shows its preset\'s, as its tab does', notes(7305), 'Checkpoint · new · Something New');

// The newest a deleted version names, on the row's second line, in every state of the row (#451):
// the library holding the deleted version itself, Civitai naming no newest, a name holding markup.
Object.assign(ANSWERS, {
    7314: { model_id: 731, version_gone: true, newest: { version_id: 7319, version_name: 'v4', file_stem: 'example' } },
    7311: { model_id: 731, version_gone: true, newest: { version_id: 7319, version_name: 'v4', file_stem: 'example' } },
    7312: { model_id: 731, version_gone: true, newest: { version_id: 7319, version_name: '', file_stem: 'example' } },
    7313: { model_id: 731, version_gone: true, newest: { version_id: 7319, version_name: '<i>v5</i> "beta"', file_stem: 'example' } },
});
heldVersions[7311] = { version_id: 7311 };
awayVersions[7314] = 'gone';
const newestCases = { meta: { civitaiResources: [7311, 7312, 7313, 7314].map(id => (
    { type: 'Checkpoint', name: 'Example', modelId: 731, modelVersionId: id })) } };
const tooltip = id => row(id)?.querySelector('.mm-res-actions button')?.title;
document.querySelector('#mm_meta_modal').close();
// Civitai's answer held until the library's has drawn Installed: the note is drawn with Civitai's
// answer, so a row already Installed then is the case a note kept from held rows would miss.
hold = new Promise(resolve => { release = resolve; });
await showImageResources(newestCases, null);
await waitFor('the library\'s answer first', () => actions(7311) === 'Installed');
release();
hold = null;
await waitFor('the lookup of the newest cases', () => row(7312)?.querySelector('.mm-res-actions button')
                                                     && facts(7311).length);
check('the library holding the deleted version itself: Installed, and the newest still named under it',
      [notes(7311), facts(7311), actions(7311)], ['Checkpoint', [['info', 'deleted from Civitai · the newest is v4']], 'Installed']);
check('Civitai naming no newest: the deletion alone said, Download newest, a tooltip with no name',
      [notes(7312), facts(7312), actions(7312), tooltip(7312)],
      ['Checkpoint', [['info', 'this version is deleted from Civitai']], 'Download newest',
       "Civitai deleted the image's version: this downloads the model's newest"]);
check('a row away whose version Civitai deleted: why it is away, then the newest, on one status line, its cell empty',
      [facts(7314), actions(7314)],
      [[['warn', 'In your library - no longer on disk'], ['info', 'deleted from Civitai · the newest is v4']], '']);
check('a newest\'s name holding markup: shown as text in the note and in the tooltip, no element made',
      [facts(7313), !!row(7313)?.querySelector('.mm-res-status i'), tooltip(7313)],
      [[['info', 'deleted from Civitai · the newest is <i>v5</i> "beta"']], false,
       "Civitai deleted the image's version: this downloads <i>v5</i> \"beta\", the model's newest"]);

// Another dialog opened while an answer is out: the late answer draws the rows showing, as they are there.
ANSWERS[7401] = { model_id: 740, base_model: 'Pony', family: 'xl' };
const one = id => ({ meta: { civitaiResources: [{ type: 'Checkpoint', name: 'Example', modelId: 740, modelVersionId: id }] } });
hold = new Promise(resolve => { release = resolve; });
document.querySelector('#mm_meta_modal').close();
await showImageResources(one(7401), null);
document.querySelector('#mm_meta_modal').close();
const second = one(7401);
second.meta.civitaiResources[0].modelVersionName = 'v9';
second.meta.civitaiResources.push(one(7303).meta.civitaiResources[0]);
await showImageResources(second, null);
const requestsOut = asked.length;
release();
hold = null;
await new Promise(resolve => setTimeout(resolve, 20));
check('a dialog replaced while its answer is out: the one showing draws its own rows',
      [notes(7303), notes(7401), row(7401)?.querySelector('.mm-res-version')?.textContent],
      ['Checkpoint · Anima', 'Checkpoint · SDXL · Pony', 'v9']);
document.querySelector('#mm_meta_modal').close();
const again = showImageResources(one(7401), null);
check('    and the first, opened again, its own, the late answer kept', [notes(7401), asked.length],
      ['Checkpoint · SDXL · Pony', requestsOut]);
await again;

for (const [resource, reason] of [[{ type: 'lora', name: 'Style' }, 'Named only by its name'],
                                  [{ type: 'model', name: 'Example' }, 'No hash recorded'],
                                  [{ type: 'model', name: 'Example', hash: 'ffff000001' }, 'Not on Civitai']]) {
    document.querySelector('#mm_meta_modal').close();
    await showImageResources({ meta: { Model: 'Example', resources: [resource] } }, null);
    const unresolved = panel()?.querySelector('.mm-res-unresolved');
    check('an unresolved checkpoint keeps its explanation: ' + reason,
          [unresolved?.querySelector('.mm-res-sub')?.textContent.trim(),
           Array.from(unresolved?.querySelectorAll('.mm-res-status .mm-res-fact') || [])
               .map((f) => [f.className.replace(/.*mm-res-fact-/, ''), f.textContent.replace(f.querySelector('.mm-res-mark')?.textContent || '', '').trim()]),
           unresolved?.querySelector('.mm-res-actions')?.textContent.trim()],
          ['Checkpoint', [['muted', reason]], '']);
}

// A deleted version whose newest the library holds here (#402): the server's answer names the newest's
// file (newest.file), by the press's own rule - in_prompt, the chips' rule, is not the dialog's.
const heldNewest = (versionId, stem, inPrompt = true) => ({ version_id: versionId, version_name: 'v2', file_stem: stem,
    file: { version_id: versionId, file_stem: stem, file_type: 'LORA', architecture: 'xl', in_prompt: inPrompt } });
Object.assign(ANSWERS, {
    7501: { model_id: 750, version_gone: true, newest: heldNewest(7509, 'style_v2') },
    7502: { model_id: 751, version_gone: true, newest: heldNewest(7519, 'loose_v2', false) },
    7503: { model_id: 752, version_gone: true, newest: { ...heldNewest(7529, 'vae_v2'), file: { ...heldNewest(7529, 'vae_v2').file, file_type: 'VAE' } } },
    7504: { model_id: 753, version_gone: true, newest: heldNewest(7539, 'both_v2') },
    7505: { model_id: 754, version_gone: true, newest: { version_id: 7549, version_name: 'v2', file_stem: 'later_v2' } },
});
heldVersions[7504] = { version_id: 7504 };
const STAND_IN = [['ok', 'deleted from Civitai · the newest, v2, is in your library in its place']];
const standIns = { meta: { civitaiResources: [
    { type: 'LORA', name: 'Style', modelId: 750, modelVersionId: 7501 },
    { type: 'LORA', name: 'Loose', modelId: 751, modelVersionId: 7502 },
    { type: 'VAE', name: 'A VAE', modelId: 752, modelVersionId: 7503 },
    { type: 'LORA', name: 'Both held', modelId: 753, modelVersionId: 7504 },
    { type: 'LORA', name: 'Held later', modelId: 754, modelVersionId: 7505 },
] } };
document.querySelector('#mm_meta_modal').close();
await showImageResources(standIns, null);
await waitFor('the stand-in rows', () => facts(7501).length && facts(7505).length);
const button = (id) => row(id)?.querySelector('[data-action="resources.download"]') ?? null;
check('402. a LoRA\'s version deleted, its newest held here: Installed, the newest said to stand in, no button',
      [actions(7501), facts(7501), button(7501)], ['Installed', STAND_IN, null]);
check('    held where no <lora:> loads it: Installed all the same, by the press\'s rule',
      [actions(7502), facts(7502)], ['Installed', STAND_IN]);
check('    a VAE, the same case: Installed, the newest standing in', [actions(7503), facts(7503)], ['Installed', STAND_IN]);
check('    the image\'s own version held too: Installed as itself, the newest only named',
      [actions(7504), facts(7504)], ['Installed', [['info', 'deleted from Civitai · the newest is v2']]]);
check('    the newest not held: Download newest, as before', [actions(7505), facts(7505)],
      ['Download newest', [['info', 'deleted from Civitai · the newest is v2']]]);
// The newest downloaded elsewhere in the page, the dialog opened again: asked again, and Installed.
ANSWERS[7505] = { ...ANSWERS[7505], newest: heldNewest(7549, 'later_v2') };
document.querySelector('#mm_meta_modal').close();
await showImageResources(standIns, null);
await waitFor('the newest held now', () => actions(7505) === 'Installed');
check('    the newest held since, the dialog opened again: Installed, the newest standing in',
      [actions(7505), facts(7505), asked.at(-1).map((v) => v.version_id)],
      ['Installed', STAND_IN, [7501, 7502, 7503, 7504, 7505]]);
// The newest removed since: while the answer is out the row waits - its cell empty, Civitai's kept part
// said - then offers Download newest. The first draw said Installed from the kept answer.
ANSWERS[7502] = { ...ANSWERS[7502], newest: { version_id: 7519, version_name: 'v2', file_stem: 'loose_v2' } };
document.querySelector('#mm_meta_modal').close();
hold = new Promise((resolve) => { release = resolve; });
await showImageResources(standIns, null);
check('    reopened, the answer out: the rows asked again wait, saying only what Civitai said',
      [actions(7502), facts(7502), actions(7505), actions(7504)],
      ['', [['info', 'deleted from Civitai · the newest is v2']], '', 'Installed']);
release();
hold = null;
await waitFor('the newest removed', () => actions(7502) === 'Download newest');
check('    the newest removed since: Download newest, the newest only named',
      [actions(7502), facts(7502)], ['Download newest', [['info', 'deleted from Civitai · the newest is v2']]]);
// An image with a hash asks twice (before and after the hash lookup): a deleted version is asked again once.
HASHES.abcdef9999 = { version_id: 7601, model_id: 760, name: 'Hashed', version_name: 'v1', model_type: 'LORA' };
ANSWERS[7601] = { model_id: 760 };
const withHash = { meta: { civitaiResources: [{ type: 'LORA', name: 'Style', modelId: 750, modelVersionId: 7501 }],
                           resources: [{ type: 'lora', name: 'Hashed', hash: 'abcdef9999' }] } };
const batchesBefore = asked.length;
let releaseHashes;
holdHashes = new Promise((resolve) => { releaseHashes = resolve; });
document.querySelector('#mm_meta_modal').close();
const hashedOpening = showImageResources(withHash, null);
await waitFor('the deleted version answered', () => asked.length > batchesBefore && actions(7501) === 'Installed');
releaseHashes();
holdHashes = null;
await hashedOpening;
await waitFor('the hashed row', () => row(7601));
await new Promise((resolve) => setTimeout(resolve, 30));
check('    an image with a hash: the deleted version asked again once, the hashed one once',
      asked.slice(batchesBefore).map((batch) => batch.map((v) => v.version_id)), [[7501], [7601]]);

// A press refused on a stand-in row's version: the row as before - its failure and Retry.
const { downloadResource } = await sharedModule('resources.mjs');
const fetchBefore = globalThis.fetch;
globalThis.fetch = async (url, init) => (String(url).includes('/civitai/download') && !String(url).includes('progress')
    ? { ok: true, status: 200, json: async () => ({ success: false, error: 'Civitai said no' }) }
    : fetchBefore(url, init));
await downloadResource(7501, 750, '', { newest: true });
globalThis.fetch = fetchBefore;
check('    a press refused on it: the failure and Retry, as before, the newest only named',
      [actions(7501), facts(7501)],
      ['Retry', [['err', 'Download failed: Civitai said no'], ['info', 'deleted from Civitai · the newest is v2']]]);

check('every Download cell the dialogs drew held a short state, a button or nothing (#451)', [...longCells], []);
done();
