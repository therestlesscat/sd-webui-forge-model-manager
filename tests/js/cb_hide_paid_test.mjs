// The Civitai Browser's paid switch - Show, Hide, Only - last of its
// post-processing options (#385's box, a switch since #437), from the
// browser's side; the server's is browser_api_test.py's, the loop's
// prompt_filter_test.py's.
//
// Hide leaves out every model whose card shows a paid or Early Access
// version; Only keeps the models with one, the shown version or an older one,
// and passes over the free. Under Only a card stands for its model's newest
// paid version, whole: image, base model, badge, the version it opens on and
// the one its On-site only mark is asked of. Both are free checks that may need several
// searches, so a search under either streams. The status line and the running
// line count what was passed over, in the words of the part the search started
// with. A draw sets the switch aside (cb_lucky_test.mjs); a search saved
// before the switch opens on Hide or Show (here, and cb_saved_search_test.mjs).
import { checker, mountTab, sharedModule, startTab } from './harness.mjs';

const { formatDay } = await sharedModule('core.mjs');

const { window, document } = mountTab('model_manager/ui/tab_civitai_browser.py');
const TAB_MARKUP = (await import('node:fs')).readFileSync(new URL('../../model_manager/ui/tab_civitai_browser.py', import.meta.url), 'utf8');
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
// A stream's lines wait for this, where a check presses something while it runs:
// before the line `heldAt` counts from 0 - the first after its meta, unless a check says.
let held = null;
let heldAt = 1;
const asked = [];
const saves = [];
const onSiteAsks = [];      // each version an On-site only mark was asked of
const priceAsks = [];       // each ask for prices: none since #474
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, json: async () => body });
    if (href.includes('/ui-options')) return reply({ success: true, civitai_on_site_marks: true });
    if (href.includes('/civitai/prices')) {
        priceAsks.push(href);
        return reply({ success: true, no_key: false, prices: {} });
    }
    if (href.includes('/civitai/usage')) {
        onSiteAsks.push(...new URL(href, 'http://webui').searchParams.get('versions').split(',').map((p) => p.split(':')[0]));
        return reply({ success: true, versions: {} });
    }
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
            if (gate && read === heldAt) await gate;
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
// In the toolbar's Options list since #497, its last section.
const switchEl = $('cb_paid_switch');
check('the switch sits last in the Options list, after Hide on-site-only models (#228)',
      [Boolean(switchEl?.closest('#cb_options_panel')), switchEl?.parentElement?.lastElementChild === switchEl,
       switchEl?.previousElementSibling?.id],
      [true, true, 'cb_hide_on_site_label']);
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
       + 'to 5 searches of 100 models to fill a page.',
       'Keeps only models with a version that costs Buzz, for good (Paid) or until a date (Early Access), and fills '
       + 'the page with them. A card shows its model\'s first such version in the order Civitai lists them. A version '
       + 'you bought counts too. Normally it takes up to 5 searches to fill a page. Paid models are rare in some '
       + 'searches - about 2 in 100 LoRAs sorted by Highest Rated - so a page can come back short: press Next to keep '
       + 'looking, or turn on Fill each page with models when keeping only paid ones in the settings, under What is hidden.']);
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

// ----------------------------------- a card under Only: its paid version
const sha = (n) => n.toString(16).toUpperCase().padStart(64, '0');
const IMAGE = (key, level) => ({ url: `https://image.civitai.com/x/${key}/original=true/${key}.jpeg`, type: 'image',
                                 width: 512, mm_level: level });
const VERSION = (id, baseModel, images, paid) => ({
    id, name: `v${id}`, baseModel, images, paid_access: paid ? { permanent: true } : null,
    files: [{ id: id * 10, name: `f${id}.safetensors`, primary: true, sizeKB: 1024, hashes: { SHA256: sha(id) } }] });
// Model 7: its first version free; 72, Paid, its newest paid one; 73 an older paid one.
const OLDER_PAID = (paidLevel = 1) => ({ id: 7, name: 'M7', type: 'LORA', stats: {}, creator: {},
    modelVersions: [VERSION(71, 'SDXL 1.0', [IMAGE('free71', 1)], false),
                    VERSION(72, 'Pony', [IMAGE('paid72', paidLevel)], true),
                    VERSION(73, 'Illustrious', [IMAGE('paid73', 1)], true)] });
const card = () => $('cb_grid').querySelector('.model-card');
const drawn = () => {
    const src = card()?.querySelector('img')?.getAttribute('src') || '';
    return [['free71', 'paid72', 'paid73'].find((key) => src.includes(key)) || src,
            card()?.querySelector('.base-model')?.textContent, card()?.querySelector('.cb-paid-badge')?.textContent || ''];
};
const oneCard = (model) => [{ type: 'meta', pageSize: 20 }, { type: 'model', model }, summary({ ...NONE, paid: 0, paidFilter: true })];

press('only');
streamLines = oneCard(OLDER_PAID());
onSiteAsks.length = 0;
await search();
check('under Only, a card whose first version is free shows its newest paid version: image, base model, badge',
      drawn(), ['paid72', 'Pony', 'Paid']);
check('its On-site only mark asked of that version, not the first', onSiteAsks, ['72']);
card()?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the details to open', () => document.querySelector('.mm-version-pill.active'));
check('pressed, it opens on that version', document.querySelector('.mm-version-pill.active')?.textContent.trim(), 'v72 ⬥');
// The prices came only from Civitai's website, which the extension no longer
// asks (#474): under Only, with an API key - this page has one - neither the
// page in nor a model opened asks for them, and the badge and the Access row
// say the label alone.
check('474. under Only with an API key, the page in and a model opened: no request for prices', priceAsks, []);
const accessCell = () => [...document.querySelectorAll('#cb_details tr')]
    .find((tr) => tr.firstElementChild?.textContent.trim() === 'Access')?.lastElementChild;
check('the card\'s badge says Paid, its tooltip the label; the Access row the label alone',
      [card()?.querySelector('.cb-paid-badge')?.textContent, card()?.querySelector('.cb-paid-badge')?.getAttribute('title'),
       accessCell()?.textContent.trim(), accessCell()?.getAttribute('title')], ['Paid', 'Paid.', 'Paid', 'Paid.']);
// Early Access: the badge its kind, the tooltip and the Access row its end.
const EA_END = '2099-12-16T02:42:06.804Z';
const EARLY_ONLY = { ...OLDER_PAID(), id: 9, name: 'M9',
    modelVersions: [{ ...VERSION(91, 'SDXL 1.0', [IMAGE('early91', 1)], false), paid_access: { permanent: false, ends_at: EA_END } }] };
streamLines = oneCard(EARLY_ONLY);
await search();
card()?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the Early Access model to open', () => accessCell()?.textContent.includes('Early Access'));
check('Early Access: the badge says so, its tooltip and the Access row say until when',
      [card()?.querySelector('.cb-paid-badge')?.textContent, card()?.querySelector('.cb-paid-badge')?.getAttribute('title'),
       accessCell()?.textContent.trim(), accessCell()?.getAttribute('title')],
      ['Early Access', `Early Access until ${formatDay(EA_END)}.`, `Early Access until ${formatDay(EA_END)}`,
       `Early Access until ${formatDay(EA_END)}.`]);

// The search sets a card's version as it streams in, and the grid drawn again,
// here by Select, keeps it.
let releaseCards;
held = new Promise((resolve) => { releaseCards = resolve; });
streamLines = oneCard(OLDER_PAID());
asked.length = 0;
$('cb_status').textContent = '';
$('cb_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the Only stream to open', () => asked.length === 1);
await new Promise((resolve) => setTimeout(resolve, 30));
releaseCards();
held = null;
await waitFor('the held Only search to finish', () => status().startsWith('Showing'));
$('cb_select').checked = true;
$('cb_select').dispatchEvent(new window.Event('change', { bubbles: true }));
await new Promise((resolve) => setTimeout(resolve, 30));
check('a card of an Only page stands for its paid version, drawn again too',
      drawn(), ['paid72', 'Pony', 'Paid']);
$('cb_select').checked = false;
$('cb_select').dispatchEvent(new window.Event('change', { bubbles: true }));

press('only');
streamLines = oneCard(OLDER_PAID(16));
await search();
check('its paid version with no image the NSFW box allows: the first version\'s image, the rest the paid version\'s',
      drawn(), ['free71', 'Pony', 'Paid']);

press('hide');
streamLines = oneCard(OLDER_PAID());
await search();
check('under Hide, the same model\'s card is its first version, as before', drawn(), ['free71', 'SDXL 1.0', '']);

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
// The words are the part's the search started with, the grid's own text drawn
// again by Select ticked too. Another part pressed meanwhile is a filter
// changed (#512): the page is called off, and what it found goes with it.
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
$('cb_select').checked = true;
$('cb_select').dispatchEvent(new window.Event('change', { bubbles: true }));
await new Promise((resolve) => setTimeout(resolve, 30));
const gridWords = $('cb_grid').textContent.replace(/\s+/g, ' ').trim();
release();
held = null;
await waitFor('the held search to finish', () => status().startsWith('Showing'));
check('an Only page\'s end line counts the free models',
      status(), 'Showing 0 models (page 1) - skipped 9 free models');
check('and the grid\'s own text, drawn again meanwhile, is Only\'s',
      gridWords, 'Keeping only paid and Early Access models...');
held = new Promise((resolve) => { release = resolve; });
streamLines = oneCard(OLDER_PAID());
asked.length = 0;
$('cb_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the stream to open', () => asked.length === 1);
await new Promise((resolve) => setTimeout(resolve, 30));
press('show');
release();
held = null;
await waitFor('the Only page to be called off', () => status().startsWith('The filters changed'));
check('Show pressed while Only fills: the page is called off, no card of it left',
      document.querySelectorAll('#cb_grid .model-card').length, 0);
$('cb_select').checked = false;
$('cb_select').dispatchEvent(new window.Event('change', { bubbles: true }));

// ------------------------------------ the open card, through a whole redraw
// A card opened while the page fills is still marked once the last card is in
// and the grid is drawn again whole (0.89.2; cb_price_test's until #474).
press('only');
let releaseOpen;
held = new Promise((resolve) => { releaseOpen = resolve; });
heldAt = 2;
streamLines = [{ type: 'meta', pageSize: 20 }, { type: 'model', model: OLDER_PAID() },
               { type: 'model', model: { ...OLDER_PAID(), id: 8, name: 'M8' } }, summary({ ...NONE, paid: 0, paidFilter: true })];
asked.length = 0;
$('cb_status').textContent = '';
$('cb_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
const gridCards = () => [...$('cb_grid').querySelectorAll('.model-card')];
await waitFor('the first card, the rest held', () => gridCards().length === 1);
gridCards()[0]?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('it opened', () => gridCards()[0]?.classList.contains('selected'));
releaseOpen();
held = null;
heldAt = 1;
await waitFor('the page in', () => status().startsWith('Showing') && gridCards().length === 2);
check('a card opened while the page fills is still marked after the whole redraw',
      gridCards().map((c) => c.classList.contains('selected')), [true, false]);

// ------------------------------------------------------------- Save Search
press('only');
$('cb_save_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the save', () => saves.length > 0);
check('Save Search keeps the part pressed, and no Hide box',
      [saves[0]?.filters?.paid, 'hide_paid' in (saves[0]?.filters || {})], ['only', false]);

// ------------------------------------------- shown again (#474)
// Hidden in 0.92.10, while what it read of Civitai failed; shown again once
// its parts ask Civitai's public routes alone. The tab's markup does not hide
// it, and Only pressed searches with its part - this suite unhides nothing.
check('474. the tab\'s markup does not hide the switch, nor does the page',
      [/id="cb_paid_switch"[^>]*\bhidden\b/.test(TAB_MARKUP), $('cb_paid_switch').hidden], [false, false]);
press('only');
await search();
check('474. with Only pressed, the search asks with its part',
      [asked[0]?.pathname, asked[0]?.searchParams.get('paid') || ''], ['/model-manager/civitai/models/stream', 'only']);

// ------------------------------------------------------- the shared card
// The Model Manager's cards pass text, which is still escaped; markup goes
// only where a caller hands `html`. (cb_price_test's, until #474.)
const { renderModelCard } = await sharedModule('grid.mjs');
const drawnCard = renderModelCard({ index: 0, action: 'x.y', name: 'n', media: {},
                                    overlays: [{ cls: 'mm-owned-badge', text: '<b>Owned</b>' }] });
check('a text overlay is escaped as before', drawnCard.includes('&lt;b&gt;Owned&lt;/b&gt;') && !drawnCard.includes('<b>'), true);

done();
