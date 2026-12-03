// The Civitai Images tab's Order and Filters menus (#444, #360).
//
// Order: Shuffled - the seed's, as the tab always was - or an order of the
// images' own, kept in this browser as Group by is; the seed and New seed
// show only under Shuffled, and Shuffled sends no order. Filters: one panel,
// a section per filter, its lists asked of the server the first time it
// opens; each list's boxes all ticked at each page load, nothing kept; a list
// some, not all, of whose boxes are ticked is sent as a JSON list, to browse
// and to rate alike; every box ticked - or none, as the Model Manager's
// Commercial Use - sends nothing. The button says how many filters are on.
// Any change starts the grid again from its top, and forgets Previous
// Position, as a new Group by does.
import { act, checker, mountTab, press, startTab, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_gallery.py');
const { check, waitFor, done } = checker();

const tile = (id) => ({
    kind: 'image',
    image: { id, url: `https://image.civitai.com/x/original=true/${id}.jpeg`, width: 1024, height: 1536, mm_level: 1,
             mm_level_from_prompt: false, meta: { prompt: `a cat ${id}` } },
    model: { id: 40, name: 'A LoRA', civitai_type: 'LORA', model_type: 'LORA', base_model: 'SDXL 1.0' },
    version: { id: 400, name: 'v1', file_path: 'C:/models/Lora/a.safetensors', file_type: 'LORA', base_model: 'SDXL 1.0' },
});
const LISTS = { base_models: ['', 'Illustrious', 'Pony', 'SDXL 1.0'], types: ['', 'Checkpoint', 'LORA', 'TextualInversion'],
                commercial: ['None', 'Image', 'RentCivit', 'Rent', 'Sell', 'SellMerge', 'Unknown'], media: ['image', 'video'] };
// Each licence permission's name, as the page is to draw it everywhere (#444).
const PERMISSIONS = { None: 'No commercial use permitted', Image: 'Sell generated images', RentCivit: 'Use in paid generation services on Civitai', Rent: 'Use in paid generation services outside Civitai', Sell: 'Sell the original model', SellMerge: 'Sell merged models' };
const browses = [];
const rates = [];
let listAsks = 0;
const modelSearches = [];
let letGo = null;
globalThis.onAfterUiUpdate = () => {};
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    if (href.includes('/model-manager/gallery/browse')) {
        const params = new URL(href, 'http://webui').searchParams;
        browses.push(params);
        // Grouped by model, its top level is one group's tile.
        if (params.get('group') === 'model' && !params.get('in_group')) {
            return reply({ success: true, seed: 123, more: false, state: { total: 3, filtered: 3, hidden_nsfw: 0, nsfw_count: 0 },
                           scope: { count: 3, groups: 1 }, tiles: [{ kind: 'group', matching_count: 3, images: [tile(1).image],
                               group: { key: 'v40', value: 'A LoRA', by: 'model', count: 3 } }] });
        }
        return reply({ success: true, seed: 123, more: false, state: { total: 3, filtered: 3, hidden_nsfw: 0, nsfw_count: 0 },
                       scope: { count: 3 }, tiles: [tile(1), tile(2), tile(3)] });
    }
    if (href.includes('/model-manager/gallery/models')) {
        const text = new URL(href, 'http://webui').searchParams.get('search');
        modelSearches.push(text);
        // "pa" is held until let go, answering with a list of its own.
        if (text === 'pa') {
            await new Promise((resolve) => { letGo = resolve; });
            return reply({ success: true, models: [{ id: 99, name: 'Pa, held' }] });
        }
        return reply({ success: true, models: [{ id: 71, name: 'Paper Lantern' }, { id: 72, name: 'Paper Moon' }] });
    }
    if (href.includes('/model-manager/gallery/filters')) {
        listAsks += 1;
        return reply({ success: true, ...LISTS });
    }
    if (href.includes('/model-manager/gallery/rate')) {
        rates.push(new URLSearchParams(String(init.body || '')));
        return reply({ success: true, level: 2, tile: tile(1), image: tile(1).image,
                       state: { total: 3, filtered: 3, hidden_nsfw: 0, nsfw_count: 0 }, scope: { count: 3 } });
    }
    if (href.includes('/model-manager/ui-options')) return reply({ success: true, gallery_hide_nsfw: false });
    return reply({ success: true });
};

// The listeners the tab adds to the document for keys, and on which phase:
// linkedom runs a capture listener with the rest, in the order they were
// added (tests/README.md, "No capture phase"), so the phase is read where it
// is asked for.
const keyListeners = [];
const addListener = document.addEventListener.bind(document);
document.addEventListener = (type, listener, options) => {
    if (type === 'keydown') keyListeners.push(options === true || Boolean(options?.capture));
    return addListener(type, listener, options);
};
// An order kept from before the page was reloaded, and a place Previous Position noted.
localStorage.setItem('mm_gallery_order', 'checkpoint');
localStorage.setItem('gal_scroll_target', JSON.stringify(['image:2']));
await startTab('gallery');
// What the browser keeps at the start, to compare with the end.
const keptAtStart = { ...localStorage._d };
await waitFor('the first part', () => browses.length >= 1 && document.querySelectorAll('#gal_grid .gen-tile').length === 3);

const byId = (id) => document.getElementById(id);
const last = () => browses[browses.length - 1];
const fields = (params) => ['order', 'base_models', 'commercial', 'types', 'media', 'model_ids']
    .filter((key) => params.has(key)).map((key) => `${key}=${params.get(key)}`);
const click = (el) => el.dispatchEvent(new window.Event('click', { bubbles: true }));
const seedShown = () => !byId('gal_seed_part').hidden;
const open = (id) => !byId(id).hidden;
async function afterChange(label, change) {
    const before = browses.length;
    change();
    await waitFor(label, () => browses.length > before);
    return last();
}

// Without the two menus nothing below can be pressed: said, and the suite ends.
check('444. the toolbar has Order and Filters', [Boolean(byId('gal_order')), Boolean(byId('gal_filters'))], [true, true]);
if (!byId('gal_order') || !byId('gal_filters')) {
    check('444. the order kept from before the reload is asked for', browses[0]?.get('order') ?? null, 'checkpoint');
    done();
}

// ------------------------------------------------------------ the order, kept
check('444. the order kept from before the reload: asked for, and on its button',
      [browses[0].get('order'), byId('gal_order').textContent.trim()], ['checkpoint', 'Checkpoint, A to Z']);
check('444.     the seed and New seed hidden under it', seedShown(), false);
check('444.     and no filter at load', fields(browses[0]).length, 1);

click(byId('gal_order'));
check('444. Order opens its menu: the five orders, the one chosen marked',
      [open('gal_order_list'), [...byId('gal_order_list').querySelectorAll('button')].map((b) => b.textContent.trim()),
       byId('gal_order_list').querySelector('.gen-group-chosen')?.dataset.order],
      [true, ['Shuffled', 'Newest first', 'Oldest first', 'Checkpoint, A to Z', 'Image id, highest first'], 'checkpoint']);
let asked = await afterChange('Newest first asked', () => act('gallery.order', { order: 'newest' }));
check('444. Newest first picked: asked from the first part, kept, the menu closed',
      [asked.get('order'), asked.get('page'), localStorage.getItem('mm_gallery_order'), open('gal_order_list'),
       byId('gal_order').textContent.trim()], ['newest', '1', 'newest', false, 'Newest first']);
check('444.     the grid started again, Previous Position forgotten', localStorage.getItem('gal_scroll_target'), null);
click(byId('gal_order'));
asked = await afterChange('Shuffled asked', () => act('gallery.order', { order: 'shuffled' }));
check('444. Shuffled: no order sent, as before the orders; the seed and New seed shown again',
      [asked.has('order'), seedShown(), localStorage.getItem('mm_gallery_order')], [false, true, 'shuffled']);

// ------------------------------------------------------------ the Filters panel
click(byId('gal_filters'));
await waitFor('the lists', () => byId('gal_filters_panel').querySelectorAll('[data-action="gallery.filter"]').length);
const boxes = (key) => [...byId('gal_filters_panel').querySelectorAll(`[data-filter="${key}"]`)];
check('444. Filters opens one panel, a section per filter, every box ticked, its lists asked once',
      [open('gal_filters_panel'), [...byId('gal_filters_panel').querySelectorAll('.gen-group-sub-title')]
          .map((t) => t.textContent.trim()), boxes('base_models').every((b) => b.checked), listAsks],
      [true, ['Model', 'Base model', 'Commercial use', 'Type', 'Images and videos'], true, 1]);
check('444.     each value as the page names it: no base model, an embedding, Civitai\'s permissions, the kinds',
      [boxes('base_models')[0].parentElement.textContent.trim(), boxes('types')[3].parentElement.textContent.trim(),
       boxes('commercial')[0].parentElement.textContent.trim(), boxes('media').map((b) => b.parentElement.textContent.trim())],
      ['No base model', 'Embedding', 'No commercial use permitted', ['Images', 'Videos']]);

const byValue = (pairs) => Object.fromEntries([...pairs].sort(([a], [b]) => a.localeCompare(b)));
check('444. each commercial use in the Filters panel named in full',
      byValue(boxes('commercial').filter((b) => b.dataset.value !== 'Unknown')
          .map((b) => [b.dataset.value, b.parentElement.textContent.trim()])), byValue(Object.entries(PERMISSIONS)));
asked = await afterChange('Pony unticked', () => tick('gallery.filter', false, { filter: 'base_models', value: 'Pony' }));
check('444. a base model unticked: the others sent, from the first part; the button says one filter is on',
      [fields(asked), asked.get('page'), byId('gal_filters').textContent.trim()],
      [['base_models=["","Illustrious","SDXL 1.0"]'], '1', 'Filters (1)']);
check('444.     the panel stays open, the box unticked', [open('gal_filters_panel'),
      boxes('base_models').find((b) => b.dataset.value === 'Pony').checked], [true, false]);
asked = await afterChange('videos unticked', () => tick('gallery.filter', false, { filter: 'media', value: 'video' }));
check('444. Videos unticked too: "Filters (2)", both sent',
      [byId('gal_filters').textContent.trim(), fields(asked)],
      ['Filters (2)', ['base_models=["","Illustrious","SDXL 1.0"]', 'media=["image"]']]);
check('444.     the button marked while a filter is on', byId('gal_filters').classList.contains('gen-filters-on'), true);
// The harness's storage keeps its values in `_d`: every key the page keeps, by name.
check('444.     and nothing of the filters kept in the browser, the order alone',
      Object.keys(localStorage._d).filter((key) => key.startsWith('mm_gallery_') && !/about|group_by/.test(key)),
      ['mm_gallery_order']);

// A rating under the filters names them, never the order.
click(document.body);
check('444. a click elsewhere closes the panel', open('gal_filters_panel'), false);
click(byId('gal_order'));
await afterChange('Image id asked', () => act('gallery.order', { order: 'id' }));
tick('gallery.rating', true);
await waitFor('the rating rows', () => document.querySelector('[data-action="gallery.rate"]'));
act('gallery.rate', { tile: '0', level: '2' });
await waitFor('the rating sent', () => rates.length === 1);
check('444. a rating sends the filters, as browse does, and not the order',
      fields(rates[0]), ['base_models=["","Illustrious","SDXL 1.0"]', 'media=["image"]']);

// ------------------------------------------------------------ every box ticked, or none
click(byId('gal_filters'));
await afterChange('Pony ticked again', () => tick('gallery.filter', true, { filter: 'base_models', value: 'Pony' }));
check('444. every base model ticked again: no base model sent, one filter left',
      [fields(last()), byId('gal_filters').textContent.trim()], [['order=id', 'media=["image"]'], 'Filters (1)']);
for (const box of boxes('commercial')) {
    await afterChange(`${box.dataset.value} unticked`, () => tick('gallery.filter', false,
                                                                 { filter: 'commercial', value: box.dataset.value }));
}
check('444. every commercial use unticked: none sent, as the Model Manager\'s Commercial Use sends none then',
      [last().has('commercial'), byId('gal_filters').textContent.trim()], [false, 'Filters (1)']);
asked = await afterChange('every box ticked', () => act('gallery.filtersOff'));
check('444. Tick every box: no filter sent at all, the button plain again',
      [fields(asked), byId('gal_filters').textContent.trim(), byId('gal_filters').classList.contains('gen-filters-on'),
       boxes('commercial').every((b) => b.checked)], [['order=id'], 'Filters', false, true]);
check('444.     and itself disabled, nothing left to tick',
      byId('gal_filters_panel').querySelector('[data-action="gallery.filtersOff"]').disabled, true);
check('444.     the panel open still: Tick every box redrew it, its click landing on what it took away',
      open('gal_filters_panel'), true);

// ------------------------------------------------------------ from the top level
// A group opened, then the order or a filter changed: the tab goes back to its top level.
async function openGroup() {
    await waitFor('the group\'s tile', () => document.querySelector('#gal_grid [data-action="gallery.open"]'));
    await afterChange('the groups', () => act('gallery.open', { tile: '0' }));
    return last().get('in_group');
}
click(byId('gal_group_by'));
await afterChange('grouped by model', () => click(document.querySelector('#gallery_app .gen-group-list [data-group-pick="model"]')));
check('444. (a group opened first)', await openGroup(), 'v40');
click(byId('gal_order'));
asked = await afterChange('Oldest first asked', () => act('gallery.order', { order: 'oldest' }));
check('444. the order changed inside a group: the tab from its top level, still grouped',
      [asked.get('in_group') ?? '', asked.get('group'), asked.get('page')], ['', 'model', '1']);
check('444. (a group opened again)', await openGroup(), 'v40');
click(byId('gal_filters'));
asked = await afterChange('Images unticked', () => tick('gallery.filter', false, { filter: 'media', value: 'image' }));
check('444. a filter changed inside a group: the tab from its top level',
      [asked.get('in_group') ?? '', asked.get('page'), asked.get('media')], ['', '1', '["video"]']);
await afterChange('every box', () => act('gallery.filtersOff'));
click(byId('gal_group_by'));
await afterChange('grouped by nothing', () => click(document.querySelector('#gallery_app .gen-group-list [data-group-pick=""]')));

// ------------------------------------------------------------ a model, by name
const typeModel = (text) => {
    const box = byId('gal_filter_model');
    box.value = text;
    box.dispatchEvent(new window.Event('input', { bubbles: true }));
};
click(byId('gal_filters'));
check('444. the Filters panel has a box to type a model\'s name in', Boolean(byId('gal_filter_model')), true);
if (!byId('gal_filter_model')) done();
const typedIn = byId('gal_filter_model');
typeModel('p');
typeModel('pap');
await waitFor('the models asked', () => modelSearches.length === 1
    && byId('gal_filters_panel').querySelectorAll('[data-action="gallery.pickModel"]').length === 2);
check('444. a name typed: the library\'s models asked once typing pauses, with the text as typed',
      [modelSearches, [...byId('gal_filters_panel').querySelectorAll('[data-action="gallery.pickModel"]')]
          .map((b) => b.textContent.trim())], [['pap'], ['Paper Lantern', 'Paper Moon']]);
check('444.     the box itself kept as the answer is drawn: its text, caret and focus as they were',
      [byId('gal_filter_model') === typedIn, byId('gal_filter_model').value], [true, 'pap']);
asked = await afterChange('Paper Moon picked', () => act('gallery.pickModel', { model: '72' }));
check('444. a model picked: its id sent, from the top; the button counts it; the panel open, the model shown picked',
      [fields(asked), asked.get('page'), byId('gal_filters').textContent.trim(), open('gal_filters_panel'),
       byId('gal_filters_panel').querySelector('[data-action="gallery.unpickModel"]')?.textContent.trim()],
      [['order=oldest', 'model_ids=[72]'], '1', 'Filters (1)', true, 'Paper Moon ×']);
await waitFor('the grid', () => document.querySelector('#gal_grid [data-action="gallery.view"]'));
tick('gallery.rating', true);
await waitFor('the rating rows', () => document.querySelector('[data-action="gallery.rate"]'));
act('gallery.rate', { tile: '0', level: '2' });
await waitFor('the rating sent', () => rates.length === 2);
check('444. a rating sends the model picked too', rates[1].get('model_ids'), '[72]');
tick('gallery.rating', false);
asked = await afterChange('Paper Moon taken off', () => act('gallery.unpickModel', { model: '72' }));
check('444. taken off: no model sent, the button plain', [asked.has('model_ids'), byId('gal_filters').textContent.trim()],
      [false, 'Filters']);
const matches = () => [...byId('gal_filters_panel').querySelectorAll('[data-action="gallery.pickModel"]')].map((b) => b.dataset.model);
typeModel('pap');
await waitFor('the matches again', () => matches().length === 2);
// Without its button nothing after can be pressed: said, and the suite ends.
check('444. (Paper Lantern offered to pick again)', matches().includes('71'), true);
if (!matches().includes('71')) done();
await afterChange('Paper Lantern picked', () => act('gallery.pickModel', { model: '71' }));
typeModel('pap');
await waitFor('the matches with one picked', () => modelSearches.length >= 3 && matches().length === 1);
check('444. a model picked is not offered again among the matches', matches(), ['72']);
// An older question answered after a newer one: the newer list stays.
const asks = modelSearches.length;
typeModel('pa');
await waitFor('"pa" asked', () => modelSearches.length === asks + 1 && letGo);
typeModel('pap');
await waitFor('"pap" answered', () => modelSearches.length === asks + 2 && matches().join() === '72');
letGo();
await new Promise((resolve) => setTimeout(resolve, 50));
check('444. an older question answered late leaves the newer answer\'s matches', matches(), ['72']);
await afterChange('Paper Lantern taken off', () => act('gallery.unpickModel', { model: '71' }));
typeModel('');

// ------------------------------------------------------------ one menu at a time, and Esc
// The WebUI's own Esc, which interrupts a running generation, as script.js
// listens: on the document, after the page's (tests/README.md, "No capture phase").
const interrupts = [];
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') interrupts.push(event.key); });
const escape = () => document.body.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }), { key: 'Escape' }));
click(byId('gal_order'));
check('444. Order opened closes Filters', [open('gal_order_list'), open('gal_filters_panel')], [true, false]);
escape();
check('444. Esc closes it', open('gal_order_list'), false);
click(byId('gal_filters'));
escape();
click(byId('gal_group_by'));
escape();
check('444.     and Filters, and Group by\'s list, and goes no further', [open('gal_filters_panel'),
      document.querySelector('#gallery_app .gen-group-list').hidden, interrupts.length], [false, true, 0]);
// The WebUI's own Esc listener is added before any of the page's: only one
// on the way down hears it first, as the ⋯ menu's is (#444: Group by's and
// these menus' reached it, and it threw an error in the console).
check('444.     heard on the way down: the tab listens for keys in the capture phase', keyListeners.includes(true), true);
escape();
check('444.     with none open, Esc goes on to the WebUI as before', interrupts.length, 1);
click(byId('gal_filters'));
check('444. the lists asked once, however often the panel opens', listAsks, 1);
// Every key the browser keeps, before the presses and after: the order and Group by alone changed.
const changed = [...new Set([...Object.keys(keptAtStart), ...Object.keys(localStorage._d)])]
    .filter((key) => keptAtStart[key] !== localStorage._d[key]).sort();
check('444. of everything kept in the browser, only the order and Group by changed; nothing of the filters',
      changed.filter((key) => key !== 'gal_scroll_target' && key !== 'gal_scroll_position'),
      ['mm_gallery_group_by', 'mm_gallery_order']);

done();
