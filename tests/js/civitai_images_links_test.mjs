// The links to the Civitai Images tab (#501): the Generations tab's ⋯ menu, on
// the version of a tile's checkpoint and of each LoRA; the Model Manager's
// details and the Civitai Browser's, on the whole model. Each notes Previous
// Position, and is greyed, saying why, while that tab is off.
//
// The page is booted with every tab, the Civitai Images tab off, then switched
// on, and each link pressed opens the real tab: what it is asked for is read
// from its requests. A jump shows what it searched for and nothing else: in
// Library mode, at the top level, ungrouped, with no filter - in one load -
// and what the browser keeps is left as it was. The NSFW switch, the level
// picks and the order stay the person's.
import { act, bootPage, browserGalleryAnswer, call, checker, mountTab, openTab, press, sharedModule, tabMarkup,
         tabsAnswer } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
for (const tab of ['civitai_browser', 'generations', 'gallery']) {
    document.body.insertAdjacentHTML('beforeend', tabMarkup(`model_manager/ui/tab_${tab}.py`));
}
const { check, waitFor, done } = checker();
const byId = (id) => document.getElementById(id);

// What the browser kept from before this page: a grouping and a filter.
const FILTER_KEY = 'mm_gallery_filters_library';
const KEPT_FILTER = JSON.stringify({ v: 1, base_models: ['Pony'], models: [[40, 'A LoRA']] });
localStorage.setItem('mm_gallery_group_by', 'model');
localStorage.setItem(FILTER_KEY, KEPT_FILTER);
// Civitai mode's own filter, which no jump touches.
localStorage.setItem('mm_gallery_filters_civitai', JSON.stringify({ v: 1, base_models: ['Illustrious'] }));
localStorage.setItem('mm_gallery_order', 'oldest');

// ------------------------------------------------------------- the library
// The model's id, its version's and the row's are three numbers, so a link that takes the wrong one is seen.
const LOCAL = {
    id: 501, model_id: 4001, name: 'Model v1', display_name: 'Model v1', version_name: 'v1', base_model: 'SDXL 1.0',
    model_type: 'LORA', civitai_type: 'LORA', file_path: 'C:/models/v1.safetensors', file_name: 'v1.safetensors',
    file_size: 1, nsfw_level: 1, has_civitai_data: true, local_version_count: 1, trained_words: [], tags: [],
};
const LISTED = [
    { id: 502, name: 'v2', baseModel: 'SDXL 1.0', publishedAt: '2026-04-01', files: [{ id: 9, name: 'v2.safetensors', sizeKB: 1 }],
      local: false, paid_access: null },
    { id: 501, name: 'v1', baseModel: 'SDXL 1.0', publishedAt: '2026-01-01', files: [], local: true, paid_access: null },
];
const browserModel = (id, listed) => ({
    id, name: `Model ${id}`, type: 'LORA', stats: {}, creator: {}, owned_locally: false, listed_locally: listed, owned_versions: [],
    modelVersions: [{ id: id + 5000, name: 'v1', images: [], paid_access: null, owned_locally: false, owned_files: [],
                      files: [{ id: 1, name: 'x.safetensors', sizeKB: 1, primary: true }] }],
});
const BROWSER = { 61: browserModel(61, true), 62: browserModel(62, false) };

// The files a menu names, as the server's file_ref() gives them.
const ref = (name, version, model, inLibrary = true) => ({ path: `C:/m/${name}.safetensors`, name, in_library: inLibrary,
                                                           version_id: version, model_id: model, model_name: name });
const CK = ref('anima', 701, 70);
const DETAIL = ref('detail', 801, 80);
const UNKNOWN = ref('unknown', null, null);       // in the library, not on Civitai
const GONE = ref('gone', null, null, false);      // no longer in the library
const genImage = (id, generation) => ({ id, generation_id: generation, position: 0, seed: id, width: 832, height: 1216,
    meta: { prompt: 'p' }, infotext: 'p\nSteps: 20', url: `/model-manager/generations/images/${id}/file`, exists: true,
    mm_level: 1, checkpoint: CK, loras: [DETAIL] });
const genTile = (kind, id, extra = {}) => ({ kind, generation: { id, mode: 'txt2img', created_at: '2026-09-28T20:00:00',
    image_count: 2 }, matching_count: 2, images: [genImage(id * 10, id)], checkpoint: CK, loras: [DETAIL, UNKNOWN, GONE],
    level: 1, user_level: null, ...extra });
const GENERATIONS = [
    genTile('generation', 1),
    genTile('group', 2, { group: { id: 'g', key: 'g', value: 'A group', latest: '2026-09-28T20:00:00', generations: 1 } }),
    genTile('task', 3, { task: { id: 9, checkpoints: 2, generations: [3], images: 2 } }),
    genTile('image', 4, { checkpoint: UNKNOWN, loras: [], matching_count: 1 }),
];

// ------------------------------------------------------------- the server
const scrollY = (y) => Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
let galleryOn = false;
const browses = [];
const draws = [];
const stored = (id) => ({ kind: 'image', image: { id, url: `https://image.civitai.com/x/original=true/${id}.jpeg`, width: 1024,
    height: 1536, mm_level: 1, meta: { prompt: 'a cat' } }, model: { id: 40, name: 'A LoRA', model_type: 'LORA' },
    version: { id: 400, name: 'v1', base_model: 'Pony' } });
globalThis.fetch = async (url) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => structuredClone(body),
                               headers: { get: () => 'application/json' } });
    const params = new URL(href, 'http://webui').searchParams;
    if (href.includes('/model-manager/ui-options')) {
        return reply({ success: true, samplers: [], schedulers: [], gallery_hide_nsfw: true, generations_enabled: true,
                       tabs: { ...tabsAnswer({ model_manager: true, civitai_browser: true, generations: true }),
                               gallery: { on: galleryOn, built: true } } });
    }
    if (href.includes('/gallery/draw')) {
        draws.push(params);
        return reply({ success: true, images: [], draw: { seed: 4242, place: 1, requests: 1, drawn: 0, shown: 0,
                                                          hidden_level: 0, hidden_promptless: 0, ended: 'limit' }, ended: '' });
    }
    if (href.includes('/gallery/browse')) {
        browses.push(params);
        // The page's one scroll, moved by the jump: a place noted after it would be this.
        scrollY(7);
        const group = params.get('group') && !params.get('in_group');
        return reply({ success: true, seed: 123, more: false, scope: { count: 1 },
                       state: { total: 1, filtered: 1, hidden_nsfw: 0, nsfw_count: 0, safe_count: 1 },
                       tiles: group ? [{ kind: 'group', matching_count: 1, images: [stored(1).image],
                                         group: { key: 'v40', value: 'A LoRA', by: 'model', count: 1 } }] : [stored(1)] });
    }
    if (href.includes('/gallery/filters')) {
        return reply({ success: true, base_models: ['Pony', 'SDXL 1.0'], commercial: ['Image', 'Sell'],
                       types: ['LORA', 'Checkpoint'], media: ['image', 'video'] });
    }
    if (href.includes('/generations/browse')) {
        return reply({ success: true, tiles: GENERATIONS, more: false, scope: { count: 4 },
                       state: { total: 4, filtered: 4, hidden_nsfw: 0, nsfw_count: 0 } });
    }
    if (href.includes('/civitai/owned')) return reply({ success: true, models: {}, versions: {} });
    const single = href.match(/\/civitai\/models\/(\d+)/);
    if (single) return reply({ success: true, model: BROWSER[single[1]] });
    if (href.includes('/models/versions')) {
        return reply({ success: true, versions: [LOCAL], civitai_versions: LISTED, versions_synced_at: '2026-09-01T10:00:00' });
    }
    if (href.includes('/models/details')) return reply({ success: true, model: { images: [], civitai_model: {} } });
    if (/\/images/.test(href)) return reply(browserGalleryAnswer(href, []));
    if (href.includes('/model-manager/models')) return reply({ success: true, total: 1, page: 1, page_size: 20, models: [LOCAL] });
    return reply({ success: true });
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const click = (el) => el?.dispatchEvent(new window.Event('click', { bubbles: true }));
await bootPage();
document.dispatchEvent(new window.Event('DOMContentLoaded'));
const loading = await sharedModule('loading.mjs');
await waitFor('the three tabs', () => ['modelManager', 'civitaiBrowser', 'generations'].every((tab) => loading.available(tab)));
await waitFor('the generations', () => document.querySelectorAll('#gen_grid .gen-tile').length === 4);
// The end of neither grid in sight: a part loads when asked.
for (const id of ['gen_sentinel', 'gal_sentinel']) byId(id).getBoundingClientRect = () => ({ top: 1e9 });

// ------------------------------------------------------- what is drawn
click(byId('mm_load_btn'));
await waitFor('the grid', () => document.querySelectorAll('#mm_grid .model-card').length > 0);
await act('modelManager.selectModel', { index: 0 });
const mmLink = () => document.querySelector('#mm_details [data-action="modelManager.showInCivitaiImages"]');
const cbLink = () => document.querySelector('#cb_details [data-action="civitaiBrowser.showInCivitaiImages"]');
const texts = (box) => [...(box?.querySelectorAll('button') || [])].map((b) => b.textContent.trim());
const showInBrowser = async (id) => {
    await openTab('civitaiBrowser', 'showModel', `model:${id}`);
    await waitFor(`model ${id}`, () => byId('cb_details')?.textContent.includes(`Model ${id}`));
};
await waitFor('the details', () => document.querySelector('#mm_details .mm-version-pill'));
check('the Model Manager: in the table\'s first row, after Show in Civitai Browser',
      texts(document.querySelector('#mm_details .detail-table tr')), ['Show in Civitai Browser', 'Show in Civitai Images']);
await showInBrowser(62);
check('the Civitai Browser: none for a model the library does not list', [Boolean(cbLink()), texts(document.querySelector(
      '#cb_details .detail-header')).includes('Show in Model Manager')], [false, false]);
await showInBrowser(61);
check('    beside Show in Model Manager for one it lists',
      texts(document.querySelector('#cb_details .detail-header')).slice(0, 2), ['Show in Model Manager', 'Show in Civitai Images']);

const menuItems = () => [...document.querySelectorAll('.gen-menu [data-item]')];
const openMenu = (tile) => {
    act('generations.menu', { tile });
    return menuItems();
};
const closeMenu = () => document.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'Escape' }));
const shows = (tile) => {
    const labels = openMenu(tile).map((b) => b.textContent.trim()).filter((label) => label.startsWith('Show '));
    closeMenu();
    return labels;
};
check('a batch\'s menu: after each model\'s other items, its Civitai images - none for a LoRA Civitai does not know, or one gone',
      shows(0), ['Show model in Model Manager', 'Show model in Civitai Browser', 'Show model in Civitai Images',
                 'Show LoRA detail in Model Manager', 'Show LoRA detail in Civitai Images',
                 'Show LoRA unknown in Model Manager', 'Show LoRA gone in Model Manager']);
const imagesOnly = (tile) => shows(tile).filter((label) => label.endsWith('Civitai Images'));
check('a group\'s: its checkpoint\'s alone, as a group can list hundreds of LoRAs (#258)',
      [imagesOnly(1), shows(1).includes('Show LoRA detail in Model Manager')], [['Show model in Civitai Images'], true]);
check('a task\'s: as a batch\'s', imagesOnly(2), ['Show model in Civitai Images', 'Show LoRA detail in Civitai Images']);
check('a checkpoint Civitai does not know: none', [imagesOnly(3), shows(3)], [[], ['Show model in Model Manager']]);

// ------------------------------------------------------- the tab off
const OFF = 'The Civitai Images tab is turned off in the settings';
const menuItem = (tile, label) => openMenu(tile).find((b) => b.textContent.trim() === label);
const greyed = (button) => [button?.disabled, button?.title];
check('the Civitai Images tab off: the Model Manager\'s greyed, saying why', greyed(mmLink()), [true, OFF]);
check('    the Civitai Browser\'s too', greyed(cbLink()), [true, OFF]);
check('    and the menu\'s', greyed(menuItem(0, 'Show model in Civitai Images')), [true, OFF]);
closeMenu();

// ------------------------------------------------------- switched on
galleryOn = true;
window.dispatchEvent(new window.CustomEvent('mm-settings-saved', { detail: {
    changed: ['model_manager_gallery_tab'], settings: { model_manager_gallery_tab: { value: true } } } }));
await waitFor('the Civitai Images tab to start', () => loading.available('gallery') && browses.length > 0);
await waitFor('the links to work', () => mmLink() && !mmLink().disabled && !cbLink()?.disabled);
await waitFor('its first tile', () => document.querySelectorAll('#gal_grid .gen-tile').length > 0);
const has = (params, ...keys) => keys.map((key) => params?.get(key) || '');
const ASKED = ['search', 'group', 'in_group', 'base_models', 'model_ids', 'types'];
check('it starts as the browser kept it: grouped, and filtered', has(browses.at(-1), ...ASKED),
      ['', 'model', '', '["Pony"]', '[40]', '']);

// Pressed: what the tab asked since, once it has settled. A link not there, or
// a tab with no such entry, asks nothing: its check fails, not the suite.
async function jump(pressed) {
    const before = browses.length;
    try {
        await pressed();
    } catch (error) {
        return String(error?.message || error).slice(0, 80);
    }
    await waitFor('the tab to load', () => browses.length > before, 20);
    await sleep(40);
    return browses.slice(before).map((params) => has(params, ...ASKED));
}
const alone = (search) => [[search, '', '', '', '', '']];
const groupText = () => byId('gal_group_by')?.textContent.trim();

scrollY(2222);
check('the Model Manager\'s: the whole model, in one load, with no grouping and none of the saved filter',
      await jump(() => press(mmLink())), alone('model:4001'));
check('    its search in the box, the toolbar saying nothing is grouped or filtered',
      [byId('gal_search')?.value, groupText(), byId('gal_filters')?.textContent.trim()], ['model:4001', 'Group by', 'Filters']);
check('    the grouping and the filter the browser keeps left as they were',
      [localStorage.getItem('mm_gallery_group_by'), localStorage.getItem(FILTER_KEY)], ['model', KEPT_FILTER]);
check('    and the order kept', [localStorage.getItem('mm_gallery_order'), browses.at(-1).get('order')], ['oldest', 'oldest']);
check('    and Previous Position noted', localStorage.getItem('mm_scroll_position'), '2222');
await press([...document.querySelectorAll('#mm_details .mm-version-pill')].find((p) => p.textContent.includes('v2')));
check('    with a version not downloaded shown: the same model, loaded again though it is the search shown',
      [Boolean(document.querySelector('#mm_details #mm_download_btn')), await jump(() => press(mmLink()))],
      [true, alone('model:4001')]);

scrollY(3333);
check('the Civitai Browser\'s: the whole model', await jump(() => press(cbLink())), alone('model:61'));
check('    and Previous Position noted', localStorage.getItem('cb_scroll_position'), '3333');

const genKept = () => JSON.parse(localStorage.getItem('gen_scroll_target') || 'null');
check('the menu\'s, for a checkpoint: its version',
      await jump(() => click(menuItem(0, 'Show model in Civitai Images'))), alone('version:701'));
check('    and Previous Position noted, at its tile', (genKept() || []).includes('generation:1'), true);
check('    for a LoRA: its own version',
      await jump(() => click(menuItem(2, 'Show LoRA detail in Civitai Images'))), alone('version:801'));

// ------------------------------------------------- from wherever the tab was
const show = (search) => () => openTab('gallery', 'showSearch', search);
const until = async (what, doing, ready) => {
    await doing();
    await waitFor(what, ready);
    await sleep(40);
};
// Its Filters as a person sets them: the lists read, a box unticked, a model picked.
click(byId('gal_filters'));
await waitFor('the filters', () => document.querySelector('#gal_filters_panel input[data-filter="types"]'));
check('the saved filter does not come back with the lists', document.querySelectorAll(
      '#gal_filters_panel input[type="checkbox"]:not([checked])').length, 0);
await until('a filter', () => call('gallery.filter', { filter: 'types', value: 'LORA' }, { checked: false }),
            () => browses.at(-1).get('types') === '["Checkpoint"]');
await until('a pick', () => call('gallery.pickModel', { model: '71', name: 'Other' }),
            () => browses.at(-1).get('model_ids') === '[71]');
check('from filters ticked and picked: the search alone', await jump(show('version:5')), alone('version:5'));
await until('a grouping', () => call('gallery.groupBy', 'model'), () => browses.at(-1).get('group') === 'model');
await waitFor('a group', () => document.querySelector('#gal_grid .gen-grouping'));
await until('a group opened', () => call('gallery.open', { tile: '0' }), () => browses.at(-1).get('in_group'));
check('from inside a group: the search alone, at the top level', [await jump(show('version:6')), byId('gal_path')?.textContent.trim()],
      [alone('version:6'), '']);
// The jump left the browser's grouping as it was: Nothing, picked with nothing grouped on the page, forgets it.
const loadsBefore = browses.length;
await call('gallery.groupBy', '');
check('Group by > Nothing after a jump reaches what the browser keeps, and loads nothing',
      [localStorage.getItem('mm_gallery_group_by'), browses.length - loadsBefore], ['', 0]);
const modeBox = (value) => document.querySelector(`#gal_mode input[value="${value}"]`);
modeBox('civitai').checked = true;
modeBox('civitai').dispatchEvent(new window.Event('change', { bubbles: true }));
await waitFor('Civitai mode', () => draws.length > 0 && byId('gallery_app').classList.contains('gal-civitai'));
await sleep(40);
const drawsBefore = draws.length;
check('from Civitai mode: Library mode, the search alone, in one load',
      [await jump(show('version:7')), byId('gallery_app').classList.contains('gal-civitai'), modeBox('library')?.checked,
       byId('gal_search')?.value, draws.length - drawsBefore], [alone('version:7'), false, true, 'version:7', 0]);
const toCivitai = async () => {
    const before = draws.length;
    modeBox('civitai').checked = true;
    modeBox('civitai').dispatchEvent(new window.Event('change', { bubbles: true }));
    await waitFor('a draw', () => draws.length > before);
    await sleep(40);
    return draws.at(-1)?.get('base_models');
};
check('    back in Civitai mode, its own filter is as it was', [draws[0]?.get('base_models'), await toCivitai()],
      ['["Illustrious"]', '["Illustrious"]']);
await jump(show('version:7'));

// ------------------------------------------------- what stays the person's
const KEPT = ['nsfw_images', 'levels', 'mine_hidden', 'order'];
await until('NSFW shown', () => call('gallery.nsfwMode', {}, { value: 'all' }), () => browses.at(-1).get('nsfw_images') === 'all');
await until('an order', () => call('gallery.order', { order: 'newest', value: 'newest' }), () => browses.at(-1).get('order') === 'newest');
await jump(show('version:8'));
check('the NSFW switch and the order stay', has(browses.at(-1), ...KEPT), ['all', '', '', 'newest']);
await until('the level filter', () => call('gallery.byLevel'), () => browses.at(-1).get('levels'));
await until('Hidden', () => call('gallery.pickHidden', {}, { checked: true }), () => browses.at(-1).get('mine_hidden'));
const picked = has(browses.at(-1), ...KEPT);
await jump(show('version:9'));
check('    and the level picks', [Boolean(picked[1]), Boolean(picked[2]), has(browses.at(-1), ...KEPT)], [true, true, picked]);

done();
