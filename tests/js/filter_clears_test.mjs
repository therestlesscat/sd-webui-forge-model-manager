// Any change of a filter clears the results, in the Model Manager and the
// Civitai Browser (#512): no cards, no page buttons, and a line that says
// what to press. Each page is asked for by the filters as they are, so Next
// after a change asked for page 8 of a list with 3, or Civitai for the new
// filters from the old search's place in its list; with nothing left on the
// page, neither can be pressed. What is no filter - the preview box, Select
// several, Select, I'm feeling lucky - clears nothing.
import { act, answerQuestions, checker, mountTab, openTab, startTab, tabMarkup } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_civitai_browser.py'));
const { check, waitFor, done } = checker();
const $ = (id) => document.getElementById(id);

const listed = [];
const searched = [];
let held = null;         // a promise the next answers wait for
let aborted = 0;
let deleted = false;     // the last page's one model gone
let savedCame = null;    // lets the Model Manager's saved search arrive
let enumsCame = null;    // lets Civitai's own list of types arrive
const mmModel = (id) => ({ id, model_id: id, version_id: id * 10, name: `Model ${id}`, display_name: `Model ${id}`,
                           file_path: `C:/m/${id}.safetensors`, model_type: 'Checkpoint', has_civitai_data: true });
const cbModel = (id) => ({ id, name: `Model ${id}`, type: 'LORA', stats: {}, creator: {}, owned_locally: false,
    modelVersions: [{ id: id * 10, name: 'v1', images: [], paid_access: null,
                      files: [{ id: id * 100, name: `m${id}.safetensors`, primary: true, hashes: {} }] }] });
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const params = new URL(href, 'http://webui').searchParams;
    const reply = (body) => ({ ok: true, status: 200, json: async () => ({ success: true, ...body }) });
    const wait = held;
    init.signal?.addEventListener('abort', () => { aborted += 1; });
    if (href.includes('/saved-search') && params.get('tab') === 'model_manager') {
        await new Promise((resolve) => { savedCame = resolve; });
        return reply({ filters: { min_versions: '2', nsfw_use_max: true, preview_least_nsfw: true } });
    }
    if (href.includes('/saved-search')) return reply({ filters: null });
    if (href.includes('/civitai/enums')) {
        await new Promise((resolve) => { enumsCame = resolve; });
        return reply({ model_types: ['TextualInversion', 'LORA', 'Checkpoint'], base_models: ['Pony'] });
    }
    if (href.includes('/model-manager/filter-defaults')) return reply({ preview_least_nsfw: true });
    if (href.includes('/model-manager/filters')) return reply({ base_models: ['SDXL 1.0', 'Pony'] });
    if (href.includes('/sync/estimate')) return reply({ estimate: { image_options: { page: 100, kept: {}, first: {} } } });
    if (href.includes('/models/force-sync')) return reply({ synced_count: 1, total_versions: 1, errors: [] });
    if (href.includes('/models/delete')) {
        deleted = true;
        return reply({ removed: [] });
    }
    if (href.includes('/model-manager/civitai/models')) {
        const kind = href.includes('/random') ? 'draw' : href.includes('/stream') ? 'stream'
            : /\/models\/(\d+|by-id)/.test(href) ? 'lookup' : 'search';
        searched.push(kind);
        if (kind === 'lookup') {
            if (wait) await wait;
            return reply({ model: cbModel(5), models: [cbModel(5), cbModel(6)] });
        }
        if (kind === 'search') {
            if (wait) await wait;
            return reply({ pageSize: 2, nextCursor: 'c1', models: [cbModel(1), cbModel(2)] });
        }
        const lines = (kind === 'draw' ? [{ type: 'done', models: [cbModel(3)], draw: { asked: 1, requests: 1, matches: 9, shown_total: 1 } }]
            : [{ type: 'model', model: cbModel(4) }, { type: 'done', nextCursor: null, filterStats: {} }])
            .map((line) => new TextEncoder().encode(JSON.stringify(line) + '\n'));
        return { ok: true, status: 200, body: { getReader: () => ({ cancel: async () => {}, read: async () => {
            // The last line waits; a stream called off fails, as a browser's does.
            if (lines.length === 1 && wait) {
                await Promise.race([wait, new Promise((resolve) => init.signal?.addEventListener('abort', resolve))]);
            }
            if (init.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
            return lines.length ? { done: false, value: lines.shift() } : { done: true };
        } }) } };
    }
    if (/\/model-manager\/models(\?|$)/.test(href)) {
        listed.push(params);
        if (wait) await wait;
        const page = Number(params.get('page'));
        const total = deleted ? 4 : 5;
        const models = [1, 2].map((n) => (page - 1) * 2 + n).filter((id) => id <= total).map(mmModel);
        return reply({ models, total, page, page_size: 2, tab_counts: { pinned: 5, others: 5 }, preview_least_nsfw_setting: true });
    }
    return reply({});
};
const afterUpdates = [];
globalThis.onAfterUiUpdate = (hook) => afterUpdates.push(hook);

await startTab('modelManager');
await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
await settle();
const fire = (el, type) => el.dispatchEvent(new window.Event(type, { bubbles: true }));
const click = (el) => el?.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
const type = (id, text) => { $(id).value = text; fire($(id), 'input'); };
const pick = (id, value) => { $(id).value = value; fire($(id), 'change'); };
const tickBox = (el, on) => { el.checked = on; fire(el, 'change'); };
const row = (panel, value) => document.querySelector(`#${panel} input[value="${value}"]`);
const go = async (name, data) => { try { act(name, data); } catch (e) { /* not drawn: a check fails, not the suite */ } await settle(); };
const hold = () => { let let_go; held = new Promise((resolve) => { let_go = resolve; }); return () => { held = null; let_go(); }; };
/** What a grid shows: its cards, its page, and with neither what it says; and the status line. */
const shows = (grid, status) => {
    const cards = [...document.querySelectorAll(`#${grid} .model-card`)].map((card) => Number(/Model (\d+)/.exec(card.textContent)?.[1]));
    return [cards.length ? cards : document.querySelector(`#${grid} .model-grid-empty`)?.textContent.trim(),
            document.querySelector(`#${grid} .mm-page-num.active`)?.textContent.trim() ?? null, $(status).textContent.trim()];
};
const mm = () => shows('mm_grid', 'mm_status');
const cb = () => shows('cb_grid', 'cb_status');
const ticked = () => [...document.querySelectorAll('#cb_type_panel input:checked')].map((box) => box.value).join();
const load = async () => {
    click($('mm_load_btn'));
    await waitFor('the grid', () => $('mm_status').textContent.startsWith('Showing'));
    await settle();
};
const search = async () => {
    $('cb_status').textContent = '';
    act('civitaiBrowser.search');
    await waitFor('the search', () => /^(Showing|Drew)/.test($('cb_status').textContent));
    await settle();
};
const MM_CLEARED = ["Click 'Load Models' to browse your models.", null, 'The filters changed. Press Load Models to see the new results.'];
const CB_CLEARED = ["Click 'Search' to browse Civitai models.", null, 'The filters changed. Press Search to see the new results.'];

// ------------------------------------------------------- the Model Manager
// Load Models pressed before the saved search is in: it waits, and loads by it.
click($('mm_load_btn'));
await settle();
savedCame?.();
await waitFor('the grid', () => $('mm_status').textContent.startsWith('Showing'), 20);
await settle();
check('0. loaded before the saved search came: loaded by it, and the results stay', [mm()[0], listed.at(-1)?.get('min_versions')], [[1, 2], '2']);
type('mm_min_versions', '');
await settle();
await load();
await go('modelManager.nextPage');
check('1. no filter changed: Next is the next page', mm(), [[3, 4], '2', 'Showing 3-4 of 5 models (Page 2/3)']);
const MM_FILTERS = [
    ['the search box', () => type('mm_search', 'x'), () => type('mm_search', '')],
    ['Type', () => tickBox(row('mm_type_panel', 'LORA'), true), () => tickBox(row('mm_type_panel', 'Checkpoint'), true)],
    ['Base model', () => pick('mm_base_model', 'Pony'), () => pick('mm_base_model', '')],
    ['NSFW', () => tickBox(row('mm_nsfw_panel', 'R'), true), () => tickBox(row('mm_nsfw_panel', 'Unknown'), true)],
    ['Use max level', () => tickBox($('mm_nsfw_use_max'), false), () => tickBox($('mm_nsfw_use_max'), true)],
    ['Only Show Models with SFW images', () => tickBox($('mm_sfw_only'), true), () => tickBox($('mm_sfw_only'), false)],
    ['Sort', () => pick('mm_sort_by', 'name'), () => pick('mm_sort_by', 'downloaded_at')],
    ['Sort\'s order', () => pick('mm_sort_order', 'asc'), () => pick('mm_sort_order', 'desc')],
    ['Has Civitai Data', () => pick('mm_civitai', 'No'), () => pick('mm_civitai', '')],
    ['Checkpoint Type', () => pick('mm_checkpoint_type', 'Merge'), () => pick('mm_checkpoint_type', '')],
    ['Bookmarked', () => pick('mm_is_bookmarked', 'true'), () => pick('mm_is_bookmarked', '')],
    ['Newer Version', () => pick('mm_newer_version', 'available'), () => pick('mm_newer_version', '')],
    ['Min versions', () => type('mm_min_versions', '3'), () => type('mm_min_versions', '')],
    ['File size, Min', () => type('mm_min_size', '1'), () => type('mm_min_size', '')],
    ['File size, Max', () => type('mm_max_size', '1'), () => type('mm_max_size', '')],
    ['Commercial Use', () => tickBox(row('mm_commercial_panel', 'Sell'), false), () => tickBox(row('mm_commercial_panel', 'Sell'), true)],
    ['Share merges', () => pick('mm_allow_derivatives', 'true'), () => pick('mm_allow_derivatives', '')],
    ['Different license', () => pick('mm_allow_different_license', 'false'), () => pick('mm_allow_different_license', '')],
];
for (const [name, change, undo] of MM_FILTERS) {
    const before = listed.length;
    change();
    await settle();
    check(`2. Model Manager, ${name} changed: the results go, and nothing is loaded`, [mm(), listed.length - before], [MM_CLEARED, 0]);
    undo();
    await settle();
    check(`2.     changed back: they are not brought back`, mm(), MM_CLEARED);
    await load();
}
await go('modelManager.nextPage');
tickBox($('mm_preview_show_nsfw'), true);
await settle();
tickBox($('mm_type_several'), true);
await settle();
tickBox(row('mm_nsfw_panel', 'Unknown'), false);        // the highest level pressed: unticked, then ticked again by the tab
await settle();
check('3. the preview box, Select several, and the NSFW level already chosen: no filter changed, the results stay', mm()[0], [3, 4]);
await go('modelManager.nextPage');
check('3.     and Next takes the preview box as it is now', [mm()[1], listed.at(-1).get('preview_least_nsfw')], ['3', 'false']);
tickBox($('mm_type_several'), false);

const pinned = document.querySelector('#mm_grid_tabs [data-grid-tab="pinned"]');
const counts = () => [...document.querySelectorAll('#mm_grid_tabs [data-grid-count]')].map((el) => el.textContent);
await go('modelManager.selectModel', { index: 0 });
await waitFor('its details', () => $('mm_details').style.display !== 'none');
const counted = counts();
type('mm_search', 'x');
await settle();
let before = listed.length;
click(pinned);
await settle();
check('4. cleared: Pinned and Unpinned have no counts, and a press on Pinned loads nothing, as on a fresh tab',
      [counted, counts(), listed.length - before], [['(5)', '(5)'], ['', ''], 0]);
window.dispatchEvent(new window.CustomEvent('mm-settings-saved', { detail: { changed: ['model_manager_page_size'], settings: {} } }));
await settle();
check('4.     nor does a settings save', listed.length - before, 0);
check('4.     the open model stays', $('mm_details').style.display !== 'none', true);
click(document.querySelector('#mm_grid_tabs [data-grid-tab="others"]'));
click($('mm_sync_btn'));
await waitFor('the Sync window', () => $('mm_sync_dialog')?.open);
check('4.     and the Sync window has no "These search results"', document.querySelector('input[name="mm_sync_scope"][value="results"]').disabled, true);
$('mm_sync_dialog').close();
// A model's Sync draws the list again: its first page, not the one that was open.
answerQuestions(() => 'true');
before = listed.length;
await go('modelManager.syncModel');
await settle();
check('4.     a Sync of the open model loads the first page of the new filters',
      listed.slice(before).map((p) => [p.get('search'), p.get('page')]), [['x', '1']]);

// Changed while it loads: what lands is of other filters.
let release = hold();
click($('mm_load_btn'));
await settle();
type('mm_search', 'xy');
await settle();
release();
await settle();
check('5. a filter changed while the list loads: what lands is cleared', mm(), MM_CLEARED);
release = hold();
click($('mm_load_btn'));
await settle();
type('mm_search', 'xyz');
type('mm_search', 'xy');
await settle();
release();
await settle();
check('5.     changed and changed back meanwhile: it stays', mm()[0], [1, 2]);

await openTab('modelManager', 'showModel', 'model:1');
await settle();
check('6. a jump from another tab sets the filters and shows its results', [mm()[0], listed.at(-1).get('search')], [[1, 2], 'model:1']);

release = hold();
const jump = openTab('modelManager', 'showModel', 'model:1');
await settle();
pick('mm_base_model', 'Pony');
await settle();
release();
await jump;
await settle();
check('6.     a filter changed while it loads: cleared, and its model is not said to be missing', mm(), MM_CLEARED);
pick('mm_base_model', '');
await load();

// The last page's last model deleted: the page before it, not an empty one with no way back.
await go('modelManager.goToPage', { page: 3 });
await go('modelManager.selectModel', { index: 0 });
await waitFor('its details', () => $('mm_details').style.display !== 'none');
await go('modelManager.deleteModel');
await waitFor('the delete', () => deleted, 20);
await settle();
check('7. the last page\'s last model deleted: the page before it', mm().slice(0, 2), [[3, 4], '2']);

// ----------------------------------------------------- the Civitai Browser
await search();
await go('civitaiBrowser.nextPage');
check('21. no filter changed: Next is the next page', [cb()[0], cb()[1]], [[1, 2], '2']);
const CB_FILTERS = [
    ['the search box', () => type('cb_search', 'x'), () => type('cb_search', '')],
    ['an id typed in it', () => type('cb_search', 'model:5'), () => type('cb_search', '')],
    ['Type', () => tickBox(row('cb_type_panel', 'LORA'), true), () => tickBox(row('cb_type_panel', 'Checkpoint'), true)],
    ['Base model', () => pick('cb_base_model', 'Pony'), () => pick('cb_base_model', '')],
    ['Include NSFW models', () => tickBox($('cb_nsfw'), true), () => tickBox($('cb_nsfw'), false)],
    ['Only Show Models with SFW images', () => tickBox($('cb_sfw_only'), true), () => tickBox($('cb_sfw_only'), false)],
    ['Only with usable prompts', () => tickBox($('cb_require_prompt'), true), () => tickBox($('cb_require_prompt'), false)],
    ['Hide models in my library', () => tickBox($('cb_hide_owned'), true), () => tickBox($('cb_hide_owned'), false)],
    ['Hide on-site-only models', () => tickBox($('cb_hide_on_site'), true), () => tickBox($('cb_hide_on_site'), false)],
    ['Paid and Early Access', () => tickBox($('cb_paid_only'), true), () => tickBox($('cb_paid_show'), true)],
    ['Sort', () => pick('cb_sort', 'Newest'), () => pick('cb_sort', 'Most Downloaded')],
    ['Period', () => pick('cb_period', 'Day'), () => pick('cb_period', 'AllTime')],
    ['Checkpoint Type', () => pick('cb_checkpoint_type', 'Merge'), () => pick('cb_checkpoint_type', '')],
    ['File size, Min', () => type('cb_min_size', '1'), () => type('cb_min_size', '')],
    ['File size, Max', () => type('cb_max_size', '1'), () => type('cb_max_size', '')],
    ['a tag typed', () => type('cb_tag_input', 'anime'), () => type('cb_tag_input', '')],
];
for (const [name, change, undo] of CB_FILTERS) {
    const asked = searched.length;
    change();
    await settle();
    check(`22. Civitai Browser, ${name} changed: the results go, and Civitai is asked nothing`, [cb(), searched.length - asked], [CB_CLEARED, 0]);
    undo();
    await settle();
    check(`22.     changed back: they are not brought back`, cb(), CB_CLEARED);
    await search();
}
type('cb_tag_input', 'anime');
await search();
click($('cb_tag_chip_remove'));
check('23. the tag\'s x pressed: the results go', cb(), CB_CLEARED);
await search();
tickBox($('cb_select'), true);
click(document.querySelector('#cb_grid .model-card'));
await go('civitaiBrowser.viewModel', { index: 1 });
await waitFor('its details', () => $('cb_details').style.display !== 'none');
tickBox($('cb_lucky'), true);
tickBox($('cb_lucky'), false);
tickBox($('cb_type_several'), true);
tickBox($('cb_type_several'), false);
check('24. Select, I\'m feeling lucky and Select several are no filters: the results stay', cb()[0], [1, 2]);
type('cb_search', 'x');
check('25. cleared, the open model and the ticks stay', [cb()[0], $('cb_details').style.display !== 'none', /^1 model/.test($('cb_select_bar').textContent.trim())],
      [CB_CLEARED[0], true, true]);
tickBox($('cb_select'), false);

// Changed while a search runs.
release = hold();
act('civitaiBrowser.search');
await settle();
type('cb_search', 'xy');
release();
await settle();
check('26. a filter changed while a search loads: what lands is cleared', cb(), CB_CLEARED);
for (const [what, ids] of [['an id', 'model:5'], ['a list of ids', 'model:5,6']]) {
    type('cb_search', ids);
    release = hold();
    act('civitaiBrowser.search');
    await settle();
    type('cb_search', 'xy');
    release();
    await settle();
    check(`26.     the search box changed while ${what} is looked up: cleared too`, cb(), CB_CLEARED);
}
// A draw that ends before the search it was pressed over: the page is the draw's.
for (const [what, ids] of [['a search', 'xy'], ['a lookup', 'model:5']]) {
    type('cb_search', ids);
    release = hold();
    act('civitaiBrowser.search');
    await settle();
    held = null;
    pick('cb_period', what === 'a search' ? 'Week' : 'Month');
    tickBox($('cb_lucky'), true);
    act('civitaiBrowser.search');
    await settle();
    release();
    await settle();
    check(`26.     a draw under other filters ends before ${what}: what lands after it is dropped`, [cb()[0], /^Drew/.test(cb()[2])], [[3], true]);
    tickBox($('cb_lucky'), false);
}
type('cb_search', 'xy');
pick('cb_period', 'AllTime');
tickBox($('cb_require_prompt'), true);
release = hold();
act('civitaiBrowser.search');
await settle();
const [found, stopped] = [cb()[0], aborted];
type('cb_search', 'x');
await settle();
check('27. changed while a page is checked: the page is called off at once, its models gone', [found, aborted - stopped, cb()], [[4], 1, CB_CLEARED]);
release();
await search();
check('27.     and Search works at once', cb()[0], [4]);
tickBox($('cb_require_prompt'), false);
tickBox($('cb_lucky'), true);
await search();
release = hold();
act('civitaiBrowser.search');
await settle();
pick('cb_period', 'Week');
await settle();
check('28. changed while a second draw runs: it is called off, the first one\'s page not put back, and the line says Draw', cb(),
      [CB_CLEARED[0], null, 'The filters changed. Press Draw to see the new results.']);
release();
await settle();
check('28.     and brings nothing after', cb()[0], CB_CLEARED[0]);
await search();
check('28.     Draw draws', cb()[0], [3]);
tickBox($('cb_lucky'), false);
await openTab('civitaiBrowser', 'showModel', 'model:5');
await settle();
check('29. a jump from another tab sets the search box and shows its model', cb()[0], [5]);
// Set by code that says nothing of it: seen at the page's next update.
$('cb_hide_owned').checked = true;
$('mm_sfw_only').checked = true;
afterUpdates.forEach((hook) => hook());
check('30. a box set by code with no change event, in both tabs: the results go at the page\'s next update', [cb()[0], mm()[0]], [CB_CLEARED[0], MM_CLEARED[0]]);
// Civitai's own list of types arrives late, in another order: the same types are ticked.
tickBox($('cb_hide_owned'), false);
type('cb_search', '');
tickBox($('cb_type_several'), true);
tickBox(row('cb_type_panel', 'LORA'), true);
await search();
const asked = ticked();
enumsCame?.();
await waitFor('the list of types', () => ticked() !== asked, 20);
afterUpdates.forEach((hook) => hook());
await settle();
check('31. Civitai\'s list of types arrives in another order: no filter changed, the results stay', cb()[0], [1, 2]);
done();
