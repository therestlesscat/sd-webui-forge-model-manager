// The Model Manager's File Size filter (#40), in Advanced filters: a range in
// GB, either end open, sent with Load Models as min_size_gb / max_size_gb -
// what is not a size left out - kept with the saved search and restored with
// it, and loosened, with every other filter, when a model is jumped to. The
// server's side: grid_query_test.py, api_test.py.
import { ROOT, checker, mountTab, startTab, openTab } from './harness.mjs';
const { call } = await import(`file:///${ROOT}/javascript/shared/calls.mjs`);

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
const { check, waitFor, done } = checker();

const listed = [];
const saves = [];
let savedOnServer = { min_size: '1.5', max_size: '8', checkpoint_type: 'Merge', commercial_use: ['Image', 'Rent'] };
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    if (href.includes('/model-manager/saved-search')) {
        if (init.method === 'POST') {
            saves.push(JSON.parse(init.body));
            savedOnServer = saves.at(-1).filters;
        }
        return { ok: true, json: async () => ({ success: true, filters: savedOnServer }) };
    }
    if (href.includes('/model-manager/models?') || href.endsWith('/model-manager/models')) {
        listed.push(new URL(href, 'http://webui').searchParams);
    }
    // The settings' defaults do not come: the first load says the preview box's (#113).
    if (href.includes('/model-manager/filter-defaults')) return { ok: true, json: async () => ({ success: false }) };
    return { ok: true, json: async () => ({ success: true, models: [], total: 0, page: 1, page_size: 20,
                                            preview_least_nsfw_setting: false }) };
};

await startTab('modelManager');
document.dispatchEvent(new window.Event('DOMContentLoaded'));

const $ = (id) => document.getElementById(id);
const load = async () => {
    const before = listed.length;
    $('mm_load_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
    await waitFor('the grid request', () => listed.length > before);
    return listed.at(-1);
};

// Search starts the toolbar since #497, taking the room the rest leave
// (.filter-search, css_test.py), with no width of its own.
const searchBox = $('mm_search')?.closest('.filter-search');
check('Search starts the toolbar, taking the room the rest leave, with no width of its own',
      [!!searchBox && document.querySelector('#model_manager_app .filter-toolbar')?.firstElementChild === searchBox,
       searchBox?.getAttribute('style') ?? null, $('mm_search')?.getAttribute('style') ?? null], [true, null, null]);
// One box that starts with its name since #497, holding both ends.
const sizeBox = $('mm_min_size')?.closest('.filter-captioned');
check('in Advanced filters, a range: min and max, in one box named File size (GB)', [!!$('mm_min_size')?.closest('#mm_advanced'),
      !!sizeBox && sizeBox === $('mm_max_size')?.closest('.filter-captioned'),
      sizeBox?.querySelector('.filter-caption')?.textContent], [true, true, 'File size (GB)']);
await waitFor('the saved search', () => $('mm_min_size').value === '1.5');
check('a saved search restores the range', [$('mm_min_size').value, $('mm_max_size').value], ['1.5', '8']);
check('113. and Checkpoint Type and Commercial Use, kept since #113, on their buttons too',
      [$('mm_checkpoint_type').value, $('mm_checkpoint_type_btn')?.querySelector('.filter-menu-choice')?.textContent,
       $('mm_commercial_display').textContent], ['Merge', 'Merge', '2 of 6']);
// Saved before Newer Version (#218), it has no value for it: Any.
check('a search saved before Newer Version leaves it at Any', $('mm_newer_version')?.value, '');

let asked = await load();
check('Load Models asks for it, in GB', [asked.get('min_size_gb'), asked.get('max_size_gb')], ['1.5', '8']);
await waitFor('the first load\'s word on the preview box', () => $('mm_preview_show_nsfw').checked);

$('mm_min_size').value = '';
$('mm_max_size').value = 'abc';
asked = await load();
check('an end left empty, or not a size, is left out', [asked.has('min_size_gb'), asked.has('max_size_gb')],
      [false, false]);

$('mm_min_size').value = '2';
$('mm_max_size').value = '6.5';
$('mm_save_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the save', () => saves.length > 0);
check('Save Search keeps it', [saves.at(-1).filters.min_size, saves.at(-1).filters.max_size], ['2', '6.5']);
check('113. and Checkpoint Type and Commercial Use', [saves.at(-1).filters.checkpoint_type, saves.at(-1).filters.commercial_use],
      ['Merge', ['Image', 'Rent']]);

// "Only Show Models with SFW images" too: it was left on, and Show model in
// Model Manager, from a generation, found "nothing" for a model with an
// explicit image, though its file was in the library.
$('mm_sfw_only').checked = true;
const before = listed.length;
await openTab('modelManager', 'showModel', 'path:C:\\models\\some model.safetensors');
check('jumping to a model loosens it, with every other filter', [$('mm_min_size').value, $('mm_max_size').value],
      ['', '']);
check('SFW only included', $('mm_sfw_only').checked, false);
await waitFor('the lookup', () => listed.length > before);
check('and the lookup asks for no SFW filter', listed.at(-1).has('sfw_only'), false);
await waitFor('the answer', () => /Nothing found/.test($('mm_status')?.textContent || ''));
check('found nowhere, it names the file, not the query it was looked up by',
      $('mm_status').textContent.includes('"some model.safetensors"'), true);

// Reset filters knows the preview box's setting from the first load too, where
// the settings' defaults did not come (#113).
$('mm_preview_show_nsfw').checked = false;
$('mm_reset_btn')?.dispatchEvent(new window.Event('click', { bubbles: true }));
check('113. a reset puts the preview box back to its setting, as the first load said it', $('mm_preview_show_nsfw').checked);

done();
