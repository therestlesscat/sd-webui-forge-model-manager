// The filter toolbar of the Model Manager and the Civitai Browser (#497).
//
// Esc and clicks: Esc closes the open list - Type, NSFW Levels, Commercial
// Use - and only while one is open and showing, with no window over it. It is
// heard on the document's way down and stopped there, so the WebUI's own Esc
// handler does not hear it, nor the Civitai Browser's, which closes the open
// model and the tag suggestions. With no list open the key goes on to both,
// as before. Opening one list closes another, and a click outside closes the
// open one, heard on the way down: Sync and Load Models stop their click.
import { act, checker, escape as escapeDialog, mountTab, startTab, tabMarkup } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_civitai_browser.py'));
const { check, waitFor, done } = checker();

globalThis.fetch = async (url) => {
    const href = String(url);
    const params = new URL(href, 'http://webui').searchParams;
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
const addListener = document.addEventListener.bind(document);
document.addEventListener = (type, listener, options) => {
    if (/shared\/tick_list\.mjs/.test(new Error().stack || '')) {
        const capture = typeof options === 'object' ? Boolean(options?.capture) : Boolean(options);
        if (type === 'keydown') listKeys.push(capture);
        if (type === 'click') listClicks.push(capture);
    }
    return addListener(type, listener, options);
};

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
