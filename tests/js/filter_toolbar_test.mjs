// The filter toolbar of the Model Manager and the Civitai Browser (#497).
//
// Esc and clicks: Esc closes the open list - Type, NSFW Levels, Commercial
// Use - and only while one is open and showing, with no window over it. It is
// heard on the document's way down and stopped there, so the WebUI's own Esc
// handler does not hear it, nor the Civitai Browser's, which closes the open
// model and the tag suggestions. With no list open the key goes on to both,
// as before. Opening one list closes another, and a click outside closes the
// open one, heard on the way down: Sync and Load Models stop their click.
//
// The pick menus: a dropdown drawn as a menu button over it, the dropdown
// hidden. A pick sets its value and fires its change; a value set by code -
// a saved search, a jump from another tab - shows on its button; each list
// is placed inside its tab as it opens.
import { act, checker, escape as escapeDialog, mountTab, startTab, tabEntries, tabMarkup } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_civitai_browser.py'));
const { check, waitFor, done } = checker();

// The Model Manager's saved search: two of Advanced filters' dropdowns,
// held until the first draw is read.
const SAVED = { civitai: 'Yes', newer_version: 'available' };
let releaseSaved;
const savedHeld = new Promise((resolve) => { releaseSaved = resolve; });
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const params = new URL(href, 'http://webui').searchParams;
    if (href.includes('/model-manager/saved-search') && (init.method || 'GET') === 'GET') {
        await savedHeld;
        return { ok: true, json: async () => ({ success: true, filters: SAVED }) };
    }
    if (href.includes('/model-manager/civitai/tags')) {
        const q = params.get('query');
        return { ok: true, json: async () => ({ success: true,
            tags: ['anime', 'animal'].filter((t) => t.includes(q)) }) };
    }
    return { ok: true, json: async () => ({ success: true, models: [], total: 0, page: 1, page_size: 20,
                                            nextCursor: null, filters: null }) };
};

// Each keydown listener the tick lists add, and whether on the way down: a
// browser runs those before the tab's own Esc and the WebUI's; linkedom runs
// a node's listeners in the order added, whatever the phase, so the suite
// reads the phase where it is asked for.
const listKeys = [];
const listClicks = [];
const pickKeys = [];
const pickClicks = [];
const addListener = document.addEventListener.bind(document);
document.addEventListener = (type, listener, options) => {
    if (/shared\/tick_list\.mjs/.test(new Error().stack || '')) {
        const capture = typeof options === 'object' ? Boolean(options?.capture) : Boolean(options);
        if (type === 'keydown') listKeys.push(capture);
        if (type === 'click') listClicks.push(capture);
    }
    if (/shared\/pick_menu\.mjs/.test(new Error().stack || '')) {
        const capture = typeof options === 'object' ? Boolean(options?.capture) : Boolean(options);
        if (type === 'keydown') pickKeys.push(capture);
        if (type === 'click') pickClicks.push(capture);
    }
    return addListener(type, listener, options);
};

// The WebUI's after-update callbacks, kept to be run by hand.
const afterUpdates = [];
globalThis.onAfterUiUpdate = (hook) => afterUpdates.push(hook);

await startTab('modelManager');
await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));
// A tab starts once it has found its markup (#128) - here at once, a step later.
await new Promise((resolve) => setTimeout(resolve, 0));

const $ = (id) => document.getElementById(id);
const isOpen = (panel) => $(panel).classList.contains('open');

// A stand-in for the WebUI's own Esc (script.js), which presses Interrupt
// while a generation runs. A browser runs the page's listeners on the way
// down before it; linkedom runs a node's listeners in the order they were
// added, so it is added after the tabs have started.
let interrupted = 0;
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') interrupted += 1; });

// A key from the page, bubbling, as with focus on nothing in particular.
const press = (name) => {
    const key = new window.Event('keydown', { bubbles: true, cancelable: true });
    key.key = name;
    document.body.dispatchEvent(key);
    return key;
};
const escape = () => press('Escape');

check('497. each of the four lists listens for keys on the document\'s way down', listKeys,
      [true, true, true, true]);
// Sync and Load Models stop their click: heard on the way down, it closes an
// open list all the same. linkedom runs no way down, so the phase is read here
// and the close is seen in a browser (the commit's probe).
check('497. and for clicks on the way down, so one Sync or Load Models stops still closes it', listClicks,
      [true, true, true, true]);
const outside = () => document.body.dispatchEvent(new window.Event('click', { bubbles: true }));

// ----------------------------------------------------- the Model Manager
for (const [name, action, panel] of [
    ['Type', 'modelManager.toggleTypeDropdown', 'mm_type_panel'],
    ['NSFW Levels', 'modelManager.toggleNsfwDropdown', 'mm_nsfw_panel'],
    ['Commercial Use', 'modelManager.toggleCommercialDropdown', 'mm_commercial_panel'],
]) {
    act(action);
    check(`497. Model Manager, ${name}: its box opens the list`, isOpen(panel), true);
    const before = interrupted;
    const key = escape();
    check(`497.     ${name}: Esc closes it, and the WebUI's Esc does not hear the key`,
          [isOpen(panel), interrupted - before, key.defaultPrevented], [false, 0, true]);
}
let before = interrupted;
let key = escape();
check('497. Model Manager, no list open: Esc goes on to the WebUI\'s', [interrupted - before, key.defaultPrevented],
      [1, false]);

// Another key with a list open is the page's: typed in the search box, Tab.
act('modelManager.toggleTypeDropdown');
key = press('a');
check('497. Model Manager, Type\'s list open: another key leaves the list open and the key alone',
      [isOpen('mm_type_panel'), key.defaultPrevented], [true, false]);
act('modelManager.toggleTypeDropdown');

// A list open under a window - opened behind it, as nothing on the page
// does now that a click outside closes it on the way down. Esc there is the
// window's: the list leaves it alone.
$('mm_sync_btn').dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
await waitFor('the Sync window', () => $('mm_sync_dialog')?.open);
act('modelManager.toggleTypeDropdown');
check('497. Model Manager: Type\'s list open under the Sync window', isOpen('mm_type_panel'), true);
key = escape();
check('497.     Esc leaves the list alone, the key not held back from the window',
      [isOpen('mm_type_panel'), key.defaultPrevented], [true, false]);
escapeDialog();
await waitFor('the Sync window to close', () => !$('mm_sync_dialog')?.open);
outside();

act('modelManager.toggleTypeDropdown');
act('modelManager.toggleNsfwDropdown');
check('497. Model Manager: opening NSFW Levels\' list closes Type\'s',
      [isOpen('mm_type_panel'), isOpen('mm_nsfw_panel')], [false, true]);
outside();
check('497.     and a click outside closes the open one', isOpen('mm_nsfw_panel'), false);

// A list left open in a tab not showing - the person went to another tab -
// keeps its hands off the key: Esc there may be for a generation.
act('modelManager.toggleTypeDropdown');
Object.defineProperty($('mm_type_panel'), 'offsetParent', { configurable: true, get: () => null });
before = interrupted;
escape();
check('497. Model Manager, Type\'s list open in a tab not showing: Esc goes on, the list left as it is',
      [interrupted - before, isOpen('mm_type_panel')], [1, true]);
delete $('mm_type_panel').offsetParent;
outside();

// ------------------------------------------------- the Model Manager's pick menus
const choice = (id) => $(`${id}_btn`)?.querySelector('.filter-menu-choice')?.textContent;
const listOpen = (id) => $(`${id}_list`)?.hidden === false;
// Each a no-op where the part is not there, so the code before #497 fails these checks one by one.
const choose = (id, value) => $(`${id}_list`)?.querySelector(`button[data-value="${value}"]`)
    ?.dispatchEvent(new window.Event('click', { bubbles: true }));
const pressMenu = (id) => $(`${id}_btn`)?.dispatchEvent(new window.Event('click', { bubbles: true }));

// Drawn as it is made, before any saved search: Newer Version's tooltip on its button.
await waitFor('the pick menus', () => $('mm_newer_version_btn')?.getAttribute('title'));
check('497.     Commercial Use\'s button says its whole text on hover as the page loads',
      $('mm_commercial_display')?.closest('button')?.getAttribute('title'), 'Commercial Use All');
check('497. Model Manager, before any saved search: each menu button drawn as it is made',
      [$('mm_newer_version_btn')?.getAttribute('title')?.split('\n')[0], choice('mm_is_bookmarked')], ['Newer Version Any', 'All']);
releaseSaved();
await waitFor('the saved search on the buttons', () => choice('mm_civitai') === 'Yes');
check('497. Model Manager, a saved search put back: each menu button says its dropdown\'s value',
      [choice('mm_civitai'), choice('mm_newer_version'), $('mm_civitai').value], ['Yes', 'Available', 'Yes']);
check('497. each of the six pick menus listens for clicks and keys on the document\'s way down',
      [pickClicks, pickKeys], [Array(6).fill(true), Array(6).fill(true)]);
check('497.     and the dropdowns are in the page, hidden', ['mm_civitai', 'mm_checkpoint_type', 'mm_is_bookmarked',
      'mm_newer_version', 'mm_allow_derivatives', 'mm_allow_different_license'].map((id) => $(id)?.hidden), Array(6).fill(true));

let changes = 0;
$('mm_checkpoint_type').addEventListener('change', () => { changes += 1; });
pressMenu('mm_checkpoint_type');
choose('mm_checkpoint_type', '');
check('497. Checkpoint Type: picking the choice already chosen fires no change, and closes the list',
      [changes, listOpen('mm_checkpoint_type')], [0, false]);
pressMenu('mm_checkpoint_type');
check('497. Checkpoint Type: its button opens its list, every choice in it, the chosen one marked',
      [listOpen('mm_checkpoint_type'), [...($('mm_checkpoint_type_list')?.querySelectorAll('button') || [])].map((b) => b.textContent),
       $('mm_checkpoint_type_list')?.querySelector('[aria-checked="true"]')?.textContent, $('mm_checkpoint_type_btn')?.getAttribute('aria-expanded')],
      [true, ['Any', 'Trained', 'Merge', 'Unknown'], 'Any', 'true']);
choose('mm_checkpoint_type', 'Trained');
check('497.     picking Trained sets the dropdown, fires its change once, closes the list, and the button says it',
      [$('mm_checkpoint_type').value, changes, listOpen('mm_checkpoint_type'), choice('mm_checkpoint_type'),
       $('mm_checkpoint_type_btn')?.getAttribute('aria-expanded')], ['Trained', 1, false, 'Trained', 'false']);
check('497.     its whole text and what it does on hover', $('mm_checkpoint_type_btn')?.getAttribute('title'),
      'Checkpoint Type Trained\nShow only trained checkpoints, or only merges');

pressMenu('mm_checkpoint_type');
let wasOpen = listOpen('mm_checkpoint_type');
act('modelManager.toggleTypeDropdown');
check('497. opening Type\'s list closes the open pick list', [wasOpen, listOpen('mm_checkpoint_type'), isOpen('mm_type_panel')],
      [true, false, true]);
pressMenu('mm_is_bookmarked');
check('497.     and opening a pick list closes Type\'s', [isOpen('mm_type_panel'), listOpen('mm_is_bookmarked')], [false, true]);
pressMenu('mm_newer_version');
check('497.     and another pick list', [listOpen('mm_is_bookmarked'), listOpen('mm_newer_version')], [false, true]);
before = interrupted;
wasOpen = listOpen('mm_newer_version');
key = escape();
check('497.     Esc closes a pick list and goes no further', [wasOpen, listOpen('mm_newer_version'), interrupted - before,
      key.defaultPrevented], [true, false, 0, true]);
pressMenu('mm_newer_version');
wasOpen = listOpen('mm_newer_version');
outside();
check('497.     and a click outside closes it', [wasOpen, listOpen('mm_newer_version')], [true, false]);
pressMenu('mm_newer_version');
$('mm_newer_version_list')?.dispatchEvent(new window.Event('click', { bubbles: true }));
check('497.     a click inside the list, not on a choice, leaves it open', listOpen('mm_newer_version'), true);
// A list open with the viewer over the tab: Esc is the viewer's.
const viewer = document.createElement('div');
viewer.className = 'mm-viewer';
document.body.appendChild(viewer);
key = escape();
check('497.     with the viewer open, Esc leaves a pick list alone', [listOpen('mm_newer_version'), key.defaultPrevented],
      [true, false]);
outside();
act('modelManager.toggleTypeDropdown');
key = escape();
check('497.     and a tick list', [isOpen('mm_type_panel'), key.defaultPrevented], [true, false]);
viewer.remove();
outside();
// A pick list left open in a tab not showing keeps its hands off the key.
pressMenu('mm_newer_version');
if ($('mm_newer_version_list')) Object.defineProperty($('mm_newer_version_list'), 'offsetParent', { configurable: true, get: () => null });
before = interrupted;
key = escape();
check('497.     a pick list open in a tab not showing: Esc goes on, the list left as it is',
      [interrupted - before, listOpen('mm_newer_version')], [1, true]);
if ($('mm_newer_version_list')) delete $('mm_newer_version_list').offsetParent;
outside();
$('mm_sync_btn').dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
await waitFor('the Sync window', () => $('mm_sync_dialog')?.open);
pressMenu('mm_newer_version');
wasOpen = listOpen('mm_newer_version');
key = escape();
check('497.     a pick list open under the Sync window: Esc leaves it alone, the key not held back',
      [wasOpen, listOpen('mm_newer_version'), key.defaultPrevented], [true, true, false]);
escapeDialog();
await waitFor('the Sync window to close', () => !$('mm_sync_dialog')?.open);
outside();

// A jump from another tab relaxes every filter: the buttons say so. A list
// open as Checkpoint Type is disabled closes.
pressMenu('mm_checkpoint_type');
wasOpen = listOpen('mm_checkpoint_type');
await (await tabEntries('model_manager.mjs')).showModel('model:1');
check('497. Checkpoint Type\'s list open as a jump disables it: closed', [wasOpen, listOpen('mm_checkpoint_type')], [true, false]);
check('497. a jump from another tab (showModel): each button says its dropdown\'s value, every filter relaxed',
      ['mm_civitai', 'mm_checkpoint_type', 'mm_newer_version'].map(choice), ['All', 'Any', 'Any']);

// Checkpoint Type applies only while Type includes Checkpoint: its dropdown
// is disabled otherwise (syncCheckpointType), and so is its button.
check('497. Type relaxed to every type, Checkpoint Type\'s button is disabled, saying why',
      [$('mm_checkpoint_type_btn')?.disabled, $('mm_checkpoint_type_btn')?.getAttribute('title')],
      [true, 'Checkpoint Type Any\nOnly applies when Type includes Checkpoint']);
pressMenu('mm_checkpoint_type');
check('497.     a press opens nothing', listOpen('mm_checkpoint_type'), false);
const checkpointRow = document.querySelector('#mm_type_panel input[value="Checkpoint"]');
checkpointRow.checked = true;
checkpointRow.dispatchEvent(new window.Event('change', { bubbles: true }));
check('497.     Checkpoint ticked in Type, the button can be pressed again', $('mm_checkpoint_type_btn')?.disabled, false);
const loraRow = document.querySelector('#mm_type_panel input[value="LORA"]');
if (loraRow) {
    loraRow.checked = true;
    loraRow.dispatchEvent(new window.Event('change', { bubbles: true }));
}
check('497. Type on LORA alone: Checkpoint Type\'s box greyed, its button disabled, saying why',
      [$('mm_checkpoint_type_group')?.classList.contains('filter-disabled'), $('mm_checkpoint_type_btn')?.disabled,
       $('mm_checkpoint_type_btn')?.getAttribute('title')?.split('\n')[1]],
      [true, true, 'Only applies when Type includes Checkpoint']);
checkpointRow.checked = true;
checkpointRow.dispatchEvent(new window.Event('change', { bubbles: true }));
check('497.     Checkpoint again: not greyed', [$('mm_checkpoint_type_group')?.classList.contains('filter-disabled'),
      $('mm_checkpoint_type_btn')?.disabled], [false, false]);
// The Civitai Browser's Checkpoint Type, still a captioned dropdown: greyed the same way.
const cbLora = document.querySelector('#cb_type_panel input[value="LORA"]');
cbLora.checked = true;
cbLora.dispatchEvent(new window.Event('change', { bubbles: true }));
check('497. Civitai Browser, Type on LORA alone: Checkpoint Type\'s group greyed, its dropdown disabled',
      [$('cb_checkpoint_type')?.closest('.filter-group')?.classList.contains('filter-disabled'), $('cb_checkpoint_type')?.disabled],
      [true, true]);
const cbCheckpoint = document.querySelector('#cb_type_panel input[value="Checkpoint"]');
cbCheckpoint.checked = true;
cbCheckpoint.dispatchEvent(new window.Event('change', { bubbles: true }));

// ------------------------------------------- the Model Manager's Advanced filters
// One row, in today's order: the menus, Min versions, File size, Commercial
// Use, the two licence filters.
const advanced = document.querySelectorAll('#mm_advanced .filter-advanced');
const order = ['mm_civitai_btn', 'mm_checkpoint_type_btn', 'mm_is_bookmarked_btn', 'mm_newer_version_btn',
    'mm_min_versions', 'mm_min_size', 'mm_max_size', 'mm_commercial_dropdown', 'mm_allow_derivatives_btn',
    'mm_allow_different_license_btn'];
const html = advanced[0]?.innerHTML || '';
const places = order.map((id) => html.indexOf(`id="${id}"`));
check('497. Advanced filters: one row, every control on it in today\'s order',
      [advanced.length, places.every((at) => at >= 0), places.join() === [...places].sort((x, y) => x - y).join()],
      [1, true, true]);
// Each name inside its box: no caption on a line of its own.
const captioned = (id) => $(id)?.closest('.filter-captioned');
check('497.     Min versions: its name inside its box, Any while empty',
      [captioned('mm_min_versions')?.querySelector('.filter-caption')?.textContent, $('mm_min_versions')?.placeholder],
      ['Min versions', 'Any']);
check('497.     File size: its name inside the one box holding both ends, its tooltip on the box',
      [captioned('mm_min_size')?.querySelector('.filter-caption')?.textContent,
       !!captioned('mm_min_size') && captioned('mm_min_size') === captioned('mm_max_size'),
       captioned('mm_min_size')?.getAttribute('title')],
      ['File size (GB)', true, 'The model file\'s size. A model shows if any of its local files is in range, with the newest that is. Either end can be left empty.']);
check('497.     no caption on a line of its own left in Advanced filters', document.querySelectorAll('#mm_advanced label:not(.filter-captioned):not(.mm-multiselect-item)').length, 0);
// Commercial Use: a menu button over the same list, saying its count.
const commercialButton = $('mm_commercial_display')?.closest('button');
check('497.     Commercial Use: a menu button, its name and its count inside it',
      [commercialButton?.querySelector('.filter-menu-name')?.textContent, $('mm_commercial_display')?.textContent,
       commercialButton?.getAttribute('title')], ['Commercial Use', 'All', 'Commercial Use All']);
const sellMerge = document.querySelector('#mm_commercial_panel input[value="SellMerge"]');
sellMerge.checked = false;
sellMerge.dispatchEvent(new window.Event('change', { bubbles: true }));
check('497.     one use unticked: "5 of 6", on hover too', [$('mm_commercial_display')?.textContent,
      commercialButton?.getAttribute('title')], ['5 of 6', 'Commercial Use 5 of 6']);
sellMerge.checked = true;
sellMerge.dispatchEvent(new window.Event('change', { bubbles: true }));
act('modelManager.toggleCommercialDropdown');
const expandedOpen = commercialButton?.getAttribute('aria-expanded');
outside();
check('497.     its button says whether its list is open', [expandedOpen, commercialButton?.getAttribute('aria-expanded')],
      ['true', 'false']);

// Placed inside its tab as it opens: the tab 600 px wide, 200 px from the
// window's left; the button near its right edge; the list 250 px, wider than
// the button. linkedom has no layout: boxes stood in for.
{
    const box = (left, top, width, height) => ({ x: left, y: top, left, top, width, height, right: left + width,
                                                 bottom: top + height });
    const list = $('mm_allow_different_license_list') || document.createElement('div');
    const proto = Object.getPrototypeOf(Object.getPrototypeOf(document.createElement('div')));
    const real = proto.getBoundingClientRect;
    const px = (value) => (value ? parseFloat(value) : 0);
    proto.getBoundingClientRect = function getBoundingClientRect() {
        if (this.id === 'model_manager_app') return box(200, 0, 600, 2000);
        if (this.id === 'mm_allow_different_license_btn' || this === list.parentElement) return box(620, 100, 150, 36);
        if (this === list) return box(620 + px(list.style.left), 100 + (list.style.top ? px(list.style.top) : 40), 250, 160);
        return real.call(this);
    };
    Object.defineProperty(list, 'offsetParent', { configurable: true, get: () => list.parentElement });
    window.innerWidth = 1400;
    window.innerHeight = 900;
    pressMenu('mm_allow_different_license');
    const at = list.getBoundingClientRect();
    check('497. a pick list opened near its tab\'s right edge is placed inside the tab',
          [list.style.left !== '', at.left >= 208, at.right <= 792], [true, true, true]);
    outside();
    // The tick lists the same: each, its box near the tab's right edge.
    for (const [name, action, dropdown, panelId] of [
        ['Type', 'modelManager.toggleTypeDropdown', 'mm_type_dropdown', 'mm_type_panel'],
        ['NSFW Levels', 'modelManager.toggleNsfwDropdown', 'mm_nsfw_dropdown', 'mm_nsfw_panel'],
        ['Commercial Use', 'modelManager.toggleCommercialDropdown', 'mm_commercial_dropdown', 'mm_commercial_panel'],
    ]) {
        const panel = $(panelId);
        const shown = $(dropdown).querySelector('.mm-multiselect-display');
        proto.getBoundingClientRect = function getBoundingClientRect() {
            if (this.id === 'model_manager_app') return box(200, 0, 600, 2000);
            if (this === shown || this === panel.parentElement) return box(620, 100, 150, 36);
            if (this === panel) return box(620 + px(panel.style.left), 100 + (panel.style.top ? px(panel.style.top) : 40), 280, 200);
            return real.call(this);
        };
        Object.defineProperty(panel, 'offsetParent', { configurable: true, get: () => panel.parentElement });
        act(action);
        const tickAt = panel.getBoundingClientRect();
        check(`497. ${name}'s tick list opened near its tab's right edge is placed inside the tab`,
              [isOpen(panelId), panel.style.left !== '', tickAt.left >= 208, tickAt.right <= 792],
              [true, true, true, true]);
        delete panel.offsetParent;
        outside();
    }
    proto.getBoundingClientRect = real;
    delete list.offsetParent;
}

// The net: a button redrawn by Gradio comes back without its words and
// title; the next after-update draws them again from the dropdown.
if ($('mm_civitai_btn')) {
    $('mm_civitai_btn').removeAttribute('title');
    $('mm_civitai_btn').querySelector('.filter-menu-choice').textContent = '';
}
afterUpdates.forEach((hook) => hook());
check('497. after an update, a button whose words and title went is drawn again from its dropdown',
      [choice('mm_civitai'), $('mm_civitai_btn')?.getAttribute('title')], ['All', 'Has Civitai Data All']);

// ------------------------------------------------------ the Civitai Browser
const detailsShown = () => $('cb_details').style.display !== 'none';
act('civitaiBrowser.toggleTypeDropdown');
check('497. Civitai Browser, Type: its box opens the list', isOpen('cb_type_panel'), true);
before = interrupted;
escape();
check('497.     Type: Esc closes it, and the WebUI\'s Esc does not hear the key',
      [isOpen('cb_type_panel'), interrupted - before], [false, 0]);

// A model's details open: the tab's own Esc closes them, but not while a list
// is open - that Esc is the list's.
$('cb_details').style.display = 'block';
act('civitaiBrowser.toggleTypeDropdown');
escape();
check('497. Civitai Browser, a model open and Type\'s list open: Esc closes the list, the model stays open',
      [isOpen('cb_type_panel'), detailsShown()], [false, true]);
// The tab's own Esc stops the key as it closes the model: the WebUI's is not
// asked here.
escape();
check('497.     the next Esc goes on to the tab\'s own, which closes the model',
      detailsShown(), false);

// The tag suggestions showing: the same. The list is opened first - a click
// on its box, like any click outside them, closes the suggestions - then a
// tag typed.
const input = $('cb_tag_input');
const suggestionsShown = () => $('cb_tag_dropdown').classList.contains('show');
$('cb_details').style.display = 'block';
act('civitaiBrowser.toggleTypeDropdown');
input.value = 'anim';
input.dispatchEvent(new window.Event('input'));
await waitFor('the tag suggestions', () => suggestionsShown());
check('497. Civitai Browser: Type\'s list still open as the suggestions show', isOpen('cb_type_panel'), true);
escape();
check('497. Civitai Browser, the tag suggestions showing and Type\'s list open: Esc closes the list alone',
      [isOpen('cb_type_panel'), suggestionsShown(), detailsShown()], [false, true, true]);
escape();
check('497.     the next Esc closes the suggestions, the model still open', [suggestionsShown(), detailsShown()],
      [false, true]);

done();
