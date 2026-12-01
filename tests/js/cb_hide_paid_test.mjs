// The Civitai Browser's paid switch - Show, Hide, Only - last of its
// post-processing options (#385's box, a switch since #437), from the
// browser's side; the server's is browser_api_test.py's, the loop's
// prompt_filter_test.py's.
//
// Hide leaves out every model whose card shows a paid or Early Access
// version; Only keeps the models with one, the shown version or an older one,
// and passes over the free. Both are free checks that may need several
// searches, so a search under either streams. The status line and the running
// line count what was passed over, in the words of the part the search started
// with. A draw sets the switch aside (cb_lucky_test.mjs); a search saved
// before the switch opens on Hide or Show (here, and cb_saved_search_test.mjs).
import { checker, mountTab, startTab } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_civitai_browser.py');
const { check, waitFor, done } = checker();

// The tab showing, so the saved search runs as the tab starts.
document.body.insertAdjacentHTML('afterbegin',
    '<div id="tabs"><button id="tab_civitai_browser_tab-button" class="selected" aria-selected="true">Civitai Browser</button></div>');

const MODEL = (id) => ({ id, name: `M${id}`, type: 'Checkpoint', stats: {}, creator: {},
    modelVersions: [{ id: id * 10, name: 'v1', images: [], files: [] }] });

// Saved before the switch, with the Hide box ticked.
const SAVED = { query: '', types: '', checkpoint_type: '', base_models: '', sort: 'Most Downloaded',
    period: 'AllTime', nsfw: false, tag: '', require_prompt: false, sfw_only: false, min_size: '',
    max_size: '', hide_owned: false, hide_paid: true };
let streamLines = [];
// A stream's lines wait for this, where a check presses something while it runs.
let held = null;
const asked = [];
const saves = [];
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, json: async () => body });
    if (href.includes('/model-manager/saved-search')) {
        if (init.method === 'POST') {
            saves.push(JSON.parse(init.body));
            return reply({ success: true });
        }
        return reply({ success: true, filters: SAVED });
    }
    if (!href.includes('/model-manager/civitai/models')) return reply({ success: true });
    asked.push(new URL(href, 'http://webui'));
    if (!href.includes('/stream')) {
        return reply({ success: true, models: [], nextCursor: null, pageSize: 20,
                       cardWidth: 200, cardHeight: 280, filterStats: null });
    }
    const queue = streamLines.map((l) => new TextEncoder().encode(JSON.stringify(l) + '\n'));
    const gate = held;
    let read = 0;
    return { ok: true, body: { getReader: () => ({
        // A held stream gives its first line, then waits.
        read: async () => {
            if (gate && read === 1) await gate;
            read += 1;
            return queue.length ? { done: false, value: queue.shift() } : { done: true };
        },
        cancel: async () => {},
    }) } };
};

const $ = (id) => document.getElementById(id);
const status = () => $('cb_status').textContent;
const summary = (stats) => ({ type: 'done', nextCursor: null, filterStats: stats });
const NONE = { checked: 0, dropped: 0, unsafe: 0, failed: 0, rejected: 0, promptFilter: false };
const press = (part) => { $(`cb_paid_${part}`).checked = true; };
const pressed = () => ['show', 'hide', 'only'].filter((part) => $(`cb_paid_${part}`)?.checked);

// ------------------------------------------------------- the saved search
streamLines = [summary({ ...NONE, paid: 2, paidFilter: true })];
await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));
await waitFor('the saved search to run', () => asked.length > 0);
check('a search saved with the Hide box opens on Hide, and searches with it',
      [pressed(), asked[0]?.pathname, asked[0]?.searchParams.get('paid'), asked[0]?.searchParams.has('hide_paid')],
      [['hide'], '/model-manager/civitai/models/stream', 'hide', false]);
await waitFor('the saved search to finish', () => status().startsWith('Showing'));

// ---------------------------------------------------------------- the markup
const group = $('cb_require_prompt').closest('.filter-group');
const switchEl = $('cb_paid_switch');
check('the switch sits last under Post-processing Options, after the Hide box',
      [group?.querySelector('label')?.textContent, switchEl?.closest('.filter-group') === group,
       switchEl?.previousElementSibling?.id],
      ['Post-processing Options', true, 'cb_hide_owned_label']);
check('named, with its three parts in a radio group',
      [switchEl?.querySelector('.filter-seg-name')?.textContent, switchEl?.querySelector('[role="radiogroup"]')
          ?.getAttribute('aria-label'), Array.from(switchEl?.querySelectorAll('input[type="radio"]') || [])
          .map((radio) => [radio.id, radio.name, radio.closest('label')?.textContent.trim()])],
      ['Paid and Early Access', 'Paid and Early Access models',
       [['cb_paid_show', 'cb_paid', 'Show'], ['cb_paid_hide', 'cb_paid', 'Hide'], ['cb_paid_only', 'cb_paid', 'Only']]]);
check('each part saying what it does, and what Hide and Only cost',
      [$('cb_paid_show_label')?.title, $('cb_paid_hide_label')?.title, $('cb_paid_only_label')?.title],
      ['Shows every model, paid or not, as Civitai lists them.',
       'Leaves out models whose card shows a version that costs Buzz, for good (Paid) or until a date (Early Access), '
       + 'and fills the page from the rest. A version you bought is left out too: press Show to see it. It takes up '
       + 'to 5 searches of 100 models to fill a page, and with a Civitai API key it asks Civitai once more for each '
       + 'model it keeps that has a paid older version, to mark the versions you bought.',
       'Keeps only models with a version that costs Buzz, for good (Paid) or until a date (Early Access) - the one the '
       + 'card shows or an older one - and fills the page with them. A version you bought counts too. It takes up to '
       + '5 searches of 100 models to fill a page, and with a Civitai API key it asks Civitai once more for each model '
       + 'it keeps, to mark the versions you bought. Paid models are rare in some searches - about 2 in 100 LoRAs '
       + 'sorted by Highest Rated - so a page can come back short: press Next to keep looking.']);
// A page without the switch has failed the checks above; the rest would only crash on it.
if (!switchEl) done();

// One search, run to the end.
async function search() {
    asked.length = 0;
    $('cb_status').textContent = '';
    $('cb_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
    await waitFor('the search to finish', () => status().startsWith('Showing') || status().startsWith('Looked'));
}

// ------------------------------------------------------- Show: as before
press('show');
await search();
check('Show uses the plain search, and sends no part',
      [asked[0]?.pathname, asked[0]?.searchParams.get('paid') || '', asked[0]?.searchParams.has('hide_paid')],
      ['/model-manager/civitai/models', '', false]);

// ------------------------------------------------------- Hide: the box's words
press('hide');
streamLines = [
    { type: 'meta', pageSize: 20 },
    { type: 'model', model: MODEL(1) },
    { type: 'progress', checked: 0, dropped: 0, rejected: 0, in_library: 0, paid: 6, found: 1 },
];
await search();
check('Hide streams, sending its part, and no prompt check',
      [asked[0]?.pathname, asked[0]?.searchParams.get('paid'), asked[0]?.searchParams.get('require_prompt')],
      ['/model-manager/civitai/models/stream', 'hide', 'false']);
check('its running line counts the paid models among what it looked through',
      status(), 'Looked through 7 models, found 1 of 20 (6 paid or Early Access)');

$('cb_hide_owned').checked = true;
streamLines = [
    { type: 'meta', pageSize: 20 },
    { type: 'model', model: MODEL(1) },
    { type: 'progress', checked: 0, dropped: 0, rejected: 0, in_library: 88, paid: 6, found: 1 },
];
await search();
check('with the Hide box, the library\'s count first, then the paid',
      status(), 'Looked through 95 models, found 1 of 20 (88 in your library, 6 paid or Early Access)');

streamLines = [summary({ ...NONE, inLibrary: 12, libraryFilter: true, paid: 4, paidFilter: true })];
await search();
check('at the end, it says how many paid models it hid, after the library\'s',
      status(), 'Showing 0 models (page 1) - skipped 12 in your library, 4 paid or Early Access');

$('cb_hide_owned').checked = false;
$('cb_max_size').value = '7';
streamLines = [summary({ ...NONE, rejected: 30, paid: 4, paidFilter: true, sizeFilter: true })];
await search();
check('with the size filter too, the paid count comes before it',
      status(), 'Showing 0 models (page 1) - skipped 4 paid or Early Access, 30 outside the size range');
$('cb_max_size').value = '';

// ------------------------------------------------------- Only: the free passed over
press('only');
streamLines = [
    { type: 'meta', pageSize: 20 },
    { type: 'model', model: MODEL(1) },
    { type: 'progress', checked: 0, dropped: 0, rejected: 0, in_library: 0, paid: 40, found: 1 },
];
await search();
check('Only streams, sending its part and no Hide box',
      [asked[0]?.pathname, asked[0]?.searchParams.get('paid'), asked[0]?.searchParams.has('hide_paid')],
      ['/model-manager/civitai/models/stream', 'only', false]);
check('its running line counts the free models it passed over',
      status(), 'Looked through 41 models, found 1 of 20 (40 free models)');

streamLines = [summary({ ...NONE, paid: 1, paidFilter: true })];
await search();
check('and the end line, one model as one', status(), 'Showing 0 models (page 1) - skipped 1 free model');

// ------------------------------------------------- what it says while it looks
async function firstWords() {
    streamLines = [{ type: 'meta', pageSize: 20 }];
    asked.length = 0;
    $('cb_status').textContent = '';
    let first = '';
    const seen = new window.MutationObserver(() => { if (!first) first = status(); });
    seen.observe($('cb_status'), { childList: true, characterData: true, subtree: true });
    $('cb_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
    await waitFor('the stream to open', () => asked.length === 1);
    await new Promise((resolve) => setTimeout(resolve, 30));
    seen.disconnect();
    return first;
}
press('hide');
check('Hide, while it fills, before the first card', await firstWords(), 'Leaving out paid and Early Access models...');
$('cb_hide_owned').checked = true;
check('with the Hide box too', await firstWords(), 'Leaving out models in your library and paid ones...');
press('only');
check('Only with the Hide box', await firstWords(),
      'Leaving out models in your library, keeping only paid and Early Access ones...');
$('cb_hide_owned').checked = false;
check('Only alone', await firstWords(), 'Keeping only paid and Early Access models...');

// ------------------------------------ a part pressed while the page fills
// The words follow the part the search started with: Show pressed meanwhile
// changes neither the grid's own text, drawn again by Select ticked, nor the
// lines.
let release;
held = new Promise((resolve) => { release = resolve; });
streamLines = [
    { type: 'meta', pageSize: 20 },
    { type: 'progress', checked: 0, dropped: 0, rejected: 0, in_library: 0, paid: 9, found: 0 },
    summary({ ...NONE, paid: 9, paidFilter: true }),
];
asked.length = 0;
$('cb_status').textContent = '';
$('cb_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the stream to open', () => asked.length === 1);
await new Promise((resolve) => setTimeout(resolve, 30));
press('show');
$('cb_select').checked = true;
$('cb_select').dispatchEvent(new window.Event('change', { bubbles: true }));
await new Promise((resolve) => setTimeout(resolve, 30));
const gridWords = $('cb_grid').textContent.replace(/\s+/g, ' ').trim();
release();
held = null;
await waitFor('the held search to finish', () => status().startsWith('Showing'));
check('Show pressed while Only fills: the end line still counts the free models',
      status(), 'Showing 0 models (page 1) - skipped 9 free models');
check('nor did the grid\'s own text, drawn again meanwhile, turn to another part\'s',
      gridWords, 'Keeping only paid and Early Access models...');
$('cb_select').checked = false;
$('cb_select').dispatchEvent(new window.Event('change', { bubbles: true }));

// ------------------------------------------------------------- Save Search
press('only');
$('cb_save_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the save', () => saves.length > 0);
check('Save Search keeps the part pressed, and no Hide box',
      [saves[0]?.filters?.paid, 'hide_paid' in (saves[0]?.filters || {})], ['only', false]);

done();
