// MM in the Resources dialog: a model the library holds, in the Model Manager (#268).
//
// A row's View opened the Civitai Browser whether or not the library held the
// model, and nothing in the dialog led to the library's own copy. A row whose
// version the library has a file of now has a button to that version in the
// Model Manager; one whose model it has in another version, to the model. By
// the ids the row has alone. View reads CB beside it - and View still where
// the Civitai Browser is off, as it opens the website then.
import { checker, forgeRefreshButtons, mountTab, press, sharedModule, startTab, tabEntries, tabMarkup, withGalleryPages }
    from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
window.mmTiming = { poll: 20, downloadQuick: 20, refreshMax: 1500, frame: 5 };
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_civitai_browser.py'));
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_gallery.py'));
// The WebUI's tab bar: which tab shows is read from its selected button.
document.body.insertAdjacentHTML('beforeend', `<div id="tabs"><div class="tab-nav">
    <button id="tab_gallery_tab-button" class="selected"></button><button id="tab_model_manager_tab-button"></button>
    <button id="tab_civitai_browser_tab-button"></button></div></div>`);
const showTabBar = (tab) => document.querySelectorAll('#tabs button')
    .forEach((button) => button.classList.toggle('selected', button.id === `tab_${tab}_tab-button`));
globalThis.onAfterUiUpdate = globalThis.onAfterUiUpdate || (() => {});
const { check, waitFor, done } = checker();
const TRIES = 15;            // each step comes within a few hundred ms: a failure is said within the minute

// ------------------------------------------------------------- the server
// 11: held. 12: another version of its model held. 13: neither. 14: held, its model deleted from
// Civitai. 15: held, the image giving no model id. 16: listed, not loaded by this WebUI. 17: to download.
// 18: deleted from Civitai, its newest, 19, to download. 20: come since the dialog asked the library.
// 22: held, another version of 11's model. 23, 24: two versions of one model, 23 to download. 25: fails.
const MODELS = { 11: 901, 12: 902, 13: 903, 14: 904, 16: 906, 17: 907, 18: 908, 20: 910, 22: 901, 23: 923, 24: 923, 25: 925 };
const libraryHas = { versions: new Set([11, 14, 15, 16, 22]), models: new Set([901, 902, 904, 906]) };
const NOT_INSTALLED = new Set([16]);
const asked = [];
let holdLibrary = null;        // a promise the library's answer waits on
let progress = [];
const IMAGE = { id: 77, url: 'https://example.invalid/77.jpeg', width: 1024, height: 1536, browsingLevel: 1, mm_level: 1,
    meta: { prompt: 'a prompt long enough to read',
            civitaiResources: [{ type: 'LORA', name: 'Held', modelVersionId: 11, modelId: 901 }] } };
globalThis.fetch = withGalleryPages(async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => structuredClone(body) });
    if (href.includes('/model-manager/image-resources')) {
        const params = new URL(href, 'http://webui').searchParams;
        const ids = (name) => (params.get(name) || '').split(',').filter(Boolean).map(Number);
        asked.push(params.get('model_ids'));
        const versions = ids('version_ids').filter((id) => libraryHas.versions.has(id));
        const held = holdLibrary;
        if (held) await held;
        return reply({ success: true, hashes: {}, names: {}, embeddings: [], other_files: {}, away: {}, away_hashes: {},
            versions: Object.fromEntries(versions.filter((id) => !NOT_INSTALLED.has(id)).map((id) => [id, { version_id: id }])),
            ...(params.has('model_ids')
                ? { listed: { versions, models: ids('model_ids').filter((id) => libraryHas.models.has(id)) } } : {}) });
    }
    if (href.includes('/model-manager/missing-resources')) {
        const wanted = JSON.parse(new URLSearchParams(String(init.body || '')).get('versions') || '[]');
        return reply({ success: true, hashes: {}, versions: Object.fromEntries(wanted.map(({ version_id: id }) => [id,
            id === 14 ? { gone: true }
                : id === 18 ? { model_id: 908, version_gone: true, newest: { version_id: 19, version_name: 'v9', file_stem: 'n' } }
                    : { model_id: MODELS[id] || 900 + id - 10, name: `Model ${id}`, version_name: 'v1', file_type: 'LORA' }])) });
    }
    if (href.includes('/model-manager/resolve-hashes')) return reply({ success: true, resolved: { ffff000001: { version_id: null } }, deferred: [] });
    if (href.includes('/civitai/download/progress')) return reply({ success: true, downloads: progress });
    if (href.includes('/civitai/download')) {
        const id = Number(init.body.get('version_id'));
        if (id === 20) return reply({ success: true, already_installed: true, version_id: 20, version_name: 'v1', substituted: false });
        const came = id === 18 ? 19 : id;
        const item = { version_id: came, file_id: came * 10, file_name: `v${came}.safetensors`, status: 'pending', percent: 0 };
        progress = [...progress, item];
        return reply({ success: true, version_id: came, version_name: 'v9', file_id: came * 10, progress: item, substituted: came !== id });
    }
    if (href.includes('/model-manager/gallery/browse')) {
        return reply({ success: true, seed: 1, more: false, state: { total: 1, filtered: 1 }, scope: { count: 1 },
            tiles: [{ kind: 'image', image: IMAGE,
                      model: { id: 901, name: 'Held', civitai_type: 'LORA', model_type: 'LORA', base_model: 'SDXL 1.0' },
                      version: { id: 11, name: 'v1', file_path: 'C:/models/Lora/held.safetensors', file_type: 'LORA', base_model: 'SDXL 1.0' } }] });
    }
    if (href.includes('/model-manager/ui-options')) {
        return reply({ success: true, samplers: ['Euler'], schedulers: ['Simple'], has_api_key: true,
                       image_browsing: 'continuous', gallery_grid: 'Classic', family_names: {} });
    }
    if (href.includes('/model-manager/models')) return reply({ success: true, total: 0, page: 1, page_size: 10, models: [] });
    if (href.includes('/run/predict') || href.includes('/queue/join')) return reply({});
    return reply({ success: true });
});

await startTab('modelManager');
await startTab('civitaiBrowser');
await startTab('gallery');
forgeRefreshButtons(document, window);
// The Model Manager's entries, stood in for: what each was opened at.
const shown = [];
const entries = await tabEntries('model_manager.mjs');
entries.showVersion = async (...args) => { shown.push(['showVersion', ...args]); };
entries.showModel = async (...args) => { shown.push(['showModel', ...args]); };
document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));

const { showImageResources } = await sharedModule('resources.mjs');
const panel = () => document.querySelector('.mm-resources-modal');
const cell = (id) => panel()?.querySelector(`[data-res-open="${id}"]`);
const words = (id) => Array.from(cell(id)?.querySelectorAll('button') || []).map((b) => b.textContent.trim());
const mm = (id) => cell(id)?.querySelector('[data-action="resources.library"]') || null;
const pressMM = (id) => (mm(id) ? press(mm(id)) : null);       // no button: a check fails, not the suite
const close = () => document.querySelectorAll('#mm_meta_modal').forEach((n) => n.close());
const download = (id) => panel()?.querySelector(`[data-res-download="${id}"]`);
const lora = (id, more = {}) => ({ type: 'LORA', name: `L ${id}`, modelVersionId: id, ...(MODELS[id] ? { modelId: MODELS[id] } : {}), ...more });
const image = (...ids) => ({ meta: { civitaiResources: ids.map((id) => lora(id)),
                                     resources: [{ type: 'lora', name: 'my_own', hash: 'ffff000001' }] } });
let left = 0;
const leaving = () => { left += 1; };
const settled = async () => { await new Promise((resolve) => setTimeout(resolve, 60)); };
const VERSION_TIP = 'Show this version in the Model Manager tab';
const MODEL_TIP = 'You have another version of this model: show the model in the Model Manager tab';

// ------------------------------------------------------------- the rows
const opening = showImageResources(image(11, 12, 13, 14, 15, 16), null, { leaving });
check('1. before the library answers: CB alone on every row', [words(11), words(12)], [['CB'], ['CB']]);
await opening;
await waitFor('the library', () => mm(11), TRIES);
await waitFor('Civitai', () => words(14).length === 1, TRIES);
check('2. its version held: MM beside CB, each saying which tab',
      [words(11), mm(11)?.title, cell(11)?.querySelector('[data-action="resources.view"]')?.title],
      [['MM', 'CB'], VERSION_TIP, 'Show this model in the Civitai Browser tab']);
check('3. another version of its model held: MM, saying so', [words(12), mm(12)?.title], [['MM', 'CB'], MODEL_TIP]);
check('4. neither held: CB alone', words(13), ['CB']);
check('5. held, its model deleted from Civitai: MM alone', words(14), ['MM']);
check('6. held, the image giving no model id: MM at the version', [words(15), mm(15)?.title], [['MM', 'CB'], VERSION_TIP]);
check('7. on record, not Installed here: MM all the same',
      [words(16), mm(16)?.title, download(16)?.textContent.trim()], [['MM', 'CB'], VERSION_TIP, 'Download']);
check('8. named by a hash Civitai does not know: no button',
      panel()?.querySelector('.mm-res-unresolved .mm-res-open')?.innerHTML.trim(), '');
check('9. the library asked with each row\'s model, 0 for none', asked[0], '901,902,903,904,0,906');
close();
// An image can give its ids as text.
await showImageResources({ meta: { civitaiResources: [{ type: 'LORA', name: 'A', modelVersionId: '11', modelId: '901' },
                                                      { type: 'LORA', name: 'B', modelVersionId: '12', modelId: '902' }] } }, null, { leaving });
await waitFor('the library', () => mm(12), TRIES);
check('    ids given as text: the same buttons', [mm(11)?.title, mm(12)?.title], [VERSION_TIP, MODEL_TIP]);
close();
// No model id in the image, its version not held: none, though another image named the model before (902).
await showImageResources({ meta: { civitaiResources: [{ type: 'LORA', name: 'L 12', modelVersionId: 12 }] } }, null, { leaving });
await settled();
check('    no model id in the image, its version not held: no MM, whatever was asked before', words(12), ['CB']);
close();
// The answer that changes nothing in a row leaves its buttons: replaced between a press and its release, a click is lost.
let answerLibrary;
holdLibrary = new Promise((resolve) => { answerLibrary = resolve; });
await showImageResources(image(11, 13), null, { leaving });
await waitFor('Civitai', () => cell(13)?.querySelector('button'), TRIES);
await settled();
const buttonsBefore = [cell(11)?.querySelector('[data-action="resources.view"]'), cell(13)?.querySelector('button')];
answerLibrary();
await settled();
check('    an answer that changes nothing leaves the row\'s buttons as they are',
      [cell(11)?.querySelector('[data-action="resources.view"]') === buttonsBefore[0], cell(13)?.querySelector('button') === buttonsBefore[1],
       Boolean(buttonsBefore[0])], [true, true, true]);
close();
// Dialog A names 12 with no model id, its answer late; dialog B, over it, names it whole.
holdLibrary = new Promise((resolve) => { answerLibrary = resolve; });
await showImageResources({ meta: { civitaiResources: [{ type: 'LORA', name: 'L 12', modelVersionId: 12 }] } }, null, { leaving });
close();
holdLibrary = null;
await showImageResources(image(12), null, { leaving });
await waitFor('the library', () => mm(12), TRIES);
answerLibrary();
await settled();
check('    a closed dialog\'s late answer draws the row as the one showing has it', [words(12), mm(12)?.title], [['MM', 'CB'], MODEL_TIP]);
close();
await showImageResources(image(11, 12), null, { leaving });
await waitFor('the library', () => mm(11), TRIES);

// ------------------------------------------------------------- pressed
await pressMM(11);
await waitFor('the Model Manager', () => shown.length === 1, TRIES);
check('10. pressed: the Model Manager at the version, the dialog closed, the place noted',
      [shown, panel(), left], [[['showVersion', 11]], null, 1]);
await showImageResources(image(12), null, { leaving });
await waitFor('the library', () => mm(12), TRIES);
await pressMM(12);
await waitFor('the Model Manager again', () => shown.length === 2, TRIES);
check('11. the model held in another version: at the model', [shown.at(-1), panel(), left], [['showModel', 'model:902'], null, 2]);

// From the Civitai Images viewer: it closes too, and the tab notes its place.
showTabBar('gallery');
await waitFor('the tile', () => document.querySelectorAll('#gal_grid .gen-tile').length === 1, TRIES);
await press(document.querySelector('#gal_grid [data-action="gallery.view"][data-tile="0"]'));
await waitFor('the viewer', () => document.querySelector('[data-gal-resources]'), TRIES);
document.querySelector('[data-gal-resources]')?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('its dialog', () => mm(11), TRIES);
check('12. another tab\'s gallery of the version: MM on its row', words(11), ['MM', 'CB']);
await pressMM(11);
await waitFor('the Model Manager from it', () => shown.length === 3, TRIES);
const back = document.getElementById('gal_scroll_restore_btn');
check('    pressed: the viewer closed with the dialog, and Previous Position there',
      [!!document.querySelector('[data-gal-resources]'), panel(), Boolean(back) && back.style.display !== 'none'], [false, null, true]);

// ------------------------------------------------------------- from the Model Manager itself
showTabBar('model_manager');
left = 0;
await showImageResources(image(11, 12, 16), 11, { leaving });
await waitFor('the library', () => mm(16), TRIES);
check('13. opened from the Model Manager: no MM on the version it shows, MM on the others',
      [words(11), words(12), words(16)], [['CB'], ['MM', 'CB'], ['MM', 'CB']]);
await pressMM(16);
await waitFor('the other model', () => shown.length === 4, TRIES);
check('14. another row pressed there: that version, no place noted', [shown.at(-1), panel(), left], [['showVersion', 16], null, 0]);
MODELS[21] = 901;                    // another version, not held, of the model shown
await showImageResources(image(11, 21, 12, 22), 11, { leaving });
await waitFor('the library', () => mm(12), TRIES);
check('15. a version not held of the model it shows: no MM, it is there already', [words(21), words(12)], [['CB'], ['MM', 'CB']]);
check('    another version held of that model: MM, at that version', [words(22), mm(22)?.title], [['MM', 'CB'], VERSION_TIP]);
close();
showTabBar('gallery');
await showImageResources(image(11, 21, 12), 11, { leaving });
await waitFor('the library', () => mm(12), TRIES);
check('    from another tab, both have it', [words(11), words(21)], [['MM', 'CB'], ['MM', 'CB']]);
close();

// ------------------------------------------------------------- a file gone, a file come
libraryHas.versions.delete(16);
libraryHas.models.delete(906);
await showImageResources(image(11, 16), null);
await waitFor('the library', () => mm(11) && !mm(16), TRIES);
check('16. a file deleted since the last dialog: its MM goes', [words(11), words(16)], [['MM', 'CB'], ['CB']]);
close();

const land = async (id, came = id) => {
    await waitFor('its Download', () => download(id)?.querySelector('button'), TRIES);
    await settled();                 // the library's answer in: a wrong MM drawn from now on stays to be seen
    const button = download(id)?.querySelector('button');
    if (button) await press(button);
    await waitFor('it on its way', () => progress.some((p) => p.version_id === came), TRIES);
    check(`    on its way, no MM yet (${id})`, words(id), ['CB']);
    progress = progress.map((p) => (p.version_id === came ? { ...p, status: 'complete', percent: 100, synced: true } : p));
    await waitFor('Installed', () => download(id)?.textContent.trim() === 'Installed', TRIES);
};
await showImageResources(image(17), null);
await land(17);
await settled();
check('17. a download landing with the dialog open: MM on its row, at its version', [words(17), mm(17)?.title], [['MM', 'CB'], VERSION_TIP]);
close();
await showImageResources(image(23, 24), null);
await land(23);
await settled();
check('    and on the row of another version of its model, at the model', [words(24), mm(24)?.title], [['MM', 'CB'], MODEL_TIP]);
close();
await showImageResources(image(25), null);
await waitFor('its Download', () => download(25)?.querySelector('button'), TRIES);
await settled();
await press(download(25)?.querySelector('button'));
await waitFor('it on its way', () => progress.some((p) => p.version_id === 25), TRIES);
progress = progress.map((p) => (p.version_id === 25 ? { ...p, status: 'error', error: 'refused' } : p));
await waitFor('it failed', () => download(25)?.textContent.trim() === 'Retry', TRIES);
await settled();
check('    a download that failed: no MM', words(25), ['CB']);
close();
await showImageResources(image(18), null);
await land(18, 19);
await settled();
check('18. a deleted version\'s newest downloaded in its place: MM at the model', [words(18), mm(18)?.title], [['MM', 'CB'], MODEL_TIP]);
close();

await showImageResources(image(20), null);
await waitFor('its Download', () => download(20)?.querySelector('button'), TRIES);
await press(download(20)?.querySelector('button'));
await waitFor('Installed', () => download(20)?.textContent.trim() === 'Installed', TRIES);
check('19. a press answered "already installed": MM at the version', [words(20), mm(20)?.title], [['MM', 'CB'], VERSION_TIP]);
close();

// ------------------------------------------------------------- a tab off
const { stopTab, unavailableReason } = await sharedModule('loading.mjs');
stopTab('civitaiBrowser');
await showImageResources(image(11, 13), null);
await waitFor('the library', () => mm(11), TRIES);
check('20. the Civitai Browser off: View, which opens the website, its word kept',
      [words(11), words(13), cell(13)?.querySelector('button')?.title], [['MM', 'View'], ['View'], 'Open this version on Civitai']);
check('    MM pressable (guard for the next)', mm(11)?.disabled, false);
close();
stopTab('modelManager');
await showImageResources(image(11, 12), null);
await waitFor('the library', () => mm(11), TRIES);
check('21. the Model Manager off: MM greyed, saying why',
      [mm(11)?.disabled, mm(12)?.disabled, mm(11)?.title],
      [true, true, unavailableReason('modelManager')]);
check('    which names the tab', /Model Manager/.test(mm(11)?.title || ''), true);
close();

done();
