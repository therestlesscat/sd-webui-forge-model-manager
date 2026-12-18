// "Hide on-site-only models", the Civitai Browser's fourth box checked after
// the search (#228), from the browser's side; the server's is
// on_site_filter_test.py.
//
// Ticked, a search leaves out every model whose card shows a version Civitai
// allows only for generating on its site, and fills the page from the rest:
// the server asks Civitai's lookup by hash, so a search with the box ticked
// streams. The status line counts what it passed over, and says how many
// Civitai did not answer about, which are shown. A draw picks its page from
// every match, so the box is set aside while I'm feeling lucky is ticked;
// Save Search keeps it with the other boxes. A card's version the search
// answered is not asked about again by the marks.
import { checker, mountTab, startTab, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_civitai_browser.py');
const { check, waitFor, done } = checker();

// The tab showing, so the saved search runs as the tab starts.
document.body.insertAdjacentHTML('afterbegin',
    '<div id="tabs"><button id="tab_civitai_browser_tab-button" class="selected" aria-selected="true">Civitai Browser</button></div>');

const sha = (n) => n.toString(16).toUpperCase().padStart(64, '0');
const MODEL = (id, answered) => ({ id, name: `M${id}`, type: 'LORA', stats: {}, creator: {},
    modelVersions: [{ id: id * 10, name: 'v1', images: [],
                      files: [{ id: id * 100, primary: true, sizeKB: 1024, hashes: { SHA256: sha(id * 10) } }],
                      ...(answered === undefined ? {} : { on_site_only: answered }) }] });

// A search saved with the box ticked. One saved before the box is
// cb_saved_search_test's.
const SAVED = { query: '', types: '', checkpoint_type: '', base_models: '', sort: 'Most Downloaded',
    period: 'AllTime', nsfw: false, tag: '', require_prompt: false, sfw_only: false, min_size: '',
    max_size: '', hide_owned: false, hide_on_site: true };
let streamLines = [];
const asked = [];
const saves = [];
const usageAsks = [];
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, json: async () => body });
    if (href.includes('/ui-options')) return reply({ success: true, civitai_on_site_marks: true });
    if (href.includes('/civitai/usage')) {
        usageAsks.push(new URL(href, 'http://webui').searchParams.get('versions').split(',').map((p) => p.split(':')[0]));
        return reply({ success: true, versions: {} });
    }
    if (href.includes('/civitai/owned')) return reply({ success: true, models: {}, versions: {} });
    if (href.includes('/model-manager/saved-search')) {
        if (init.method === 'POST') {
            saves.push(JSON.parse(init.body));
            return reply({ success: true });
        }
        return reply({ success: true, filters: SAVED });
    }
    if (!href.includes('/model-manager/civitai/models')) return reply({ success: true });
    asked.push(new URL(href, 'http://webui'));
    if (!href.includes('/stream') && !href.includes('/random')) {
        return reply({ success: true, models: [], nextCursor: null, pageSize: 20,
                       cardWidth: 200, cardHeight: 280, filterStats: null });
    }
    const queue = streamLines.map((l) => new TextEncoder().encode(JSON.stringify(l) + '\n'));
    return { ok: true, body: { getReader: () => ({
        read: async () => (queue.length ? { done: false, value: queue.shift() } : { done: true }),
        cancel: async () => {},
    }) } };
};

const $ = (id) => document.getElementById(id);
const status = () => $('cb_status').textContent;
const summary = (stats) => ({ type: 'done', nextCursor: null, filterStats: stats });
const NONE = { checked: 0, dropped: 0, unsafe: 0, failed: 0, rejected: 0, promptFilter: false };
const ON_SITE = { onSiteFilter: true, onSite: 0, onSiteUnknown: 0 };

// ------------------------------------------------------- the saved search
streamLines = [summary(NONE)];
await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));
await waitFor('the saved search to run', () => asked.length > 0);
check('a saved search brings the box back ticked, and searches with it',
      [$('cb_hide_on_site')?.checked, asked[0]?.pathname, asked[0]?.searchParams.get('hide_on_site')],
      [true, '/model-manager/civitai/models/stream', 'true']);
await waitFor('the saved search to finish', () => status().startsWith('Showing'));

// ---------------------------------------------------------------- the markup
check('the box says what it does', $('cb_hide_on_site_label')?.textContent.replace(/\s+/g, ' ').trim(),
      'Hide on-site-only models');
check('its tooltip says what it leaves out, what it costs, and what stays',
      [$('cb_hide_on_site_label')?.title.startsWith('Leaves out models whose card shows a version its creator allows '
           + 'only for generating on Civitai\'s site - Civitai refuses to download it - and fills the page from the rest.'),
       $('cb_hide_on_site_label')?.title.includes('one more request a page, about three with Only Show Models with '
           + 'SFW images or Only with usable prompts ticked'),
       $('cb_hide_on_site_label')?.title.endsWith('A version Civitai does not answer about stays, and the status line counts it.')],
      [true, true, true]);
// A page without the box has failed the checks above; the rest would only crash on it.
if (!$('cb_hide_on_site')) done();

// One search, run to the end.
async function search() {
    asked.length = 0;
    $('cb_status').textContent = '';
    $('cb_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
    await waitFor('the search to finish', () => status().startsWith('Showing') || status().startsWith('Drew'));
}

// ------------------------------------------------------ unticked: as before
$('cb_hide_on_site').checked = false;
$('cb_hide_on_site').dispatchEvent(new window.Event('change', { bubbles: true }));
await search();
check('unticked, the plain search is used, and the box is not asked for',
      [asked[0]?.pathname, asked[0]?.searchParams.get('hide_on_site') === 'true'], ['/model-manager/civitai/models', false]);

// ------------------------------------------------ ticked alone, it streams
$('cb_hide_on_site').checked = true;
$('cb_hide_on_site').dispatchEvent(new window.Event('change', { bubbles: true }));
check('ticked, the Options button counts it, by name',
      [$('cb_options_btn')?.querySelector('.filter-menu-choice')?.textContent,
       $('cb_options_btn')?.getAttribute('title')], ['(1)', 'Options (1)\nTicked: Hide on-site-only models']);
streamLines = [
    { type: 'meta', pageSize: 20 },
    { type: 'progress', checked: 0, dropped: 0, rejected: 0, in_library: 0, paid: 0, on_site: 0, found: 0 },
    { type: 'model', model: MODEL(1, false) },
    { type: 'model', model: MODEL(2) },
    { type: 'progress', checked: 0, dropped: 0, rejected: 0, in_library: 0, paid: 0, on_site: 1, found: 20 },
    summary({ ...NONE, onSiteFilter: true, onSite: 1, onSiteUnknown: 0 }),
];
asked.length = 0;
usageAsks.length = 0;
$('cb_status').textContent = '';
const lines = [];
const watch = new window.MutationObserver(() => lines.push(status()));
watch.observe($('cb_status'), { childList: true, characterData: true, subtree: true });
$('cb_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the stream to open', () => asked.length === 1);
check('ticked alone, a search streams, sending it, and no prompt check',
      [asked[0]?.pathname, asked[0]?.searchParams.get('hide_on_site'), asked[0]?.searchParams.get('require_prompt')],
      ['/model-manager/civitai/models/stream', 'true', 'false']);
await waitFor('the stream to end', () => status().startsWith('Showing'));
watch.disconnect();
check('its progress counts the models passed over as on-site only among what it looked through',
      lines.includes('Looked through 21 models, found 20 of 20 (1 on-site only)'), true);
await waitFor('the marks to ask', () => usageAsks.length > 0);
check('the marks ask only about a card\'s version the search did not answer', usageAsks, [['20']]);

// ------------------------------------------------- what it says at the end
const ends = [
    ['nothing passed over', { ...NONE, ...ON_SITE },
     'Showing 0 models (page 1) - skipped 0 on-site only'],
    ['one passed over, beside Hide models in my library', { ...NONE, ...ON_SITE, onSite: 1, inLibrary: 4, libraryFilter: true },
     'Showing 0 models (page 1) - skipped 4 in your library, 1 on-site only'],
    ['beside the paid switch, after its count', { ...NONE, ...ON_SITE, onSite: 1, paid: 3, paidFilter: true },
     'Showing 0 models (page 1) - skipped 3 paid or Early Access, 1 on-site only'],
    ['Civitai did not answer for two', { ...NONE, ...ON_SITE, onSiteUnknown: 2 },
     'Showing 0 models (page 1) - skipped 0 on-site only. Civitai did not say whether 2 of the models shown can be downloaded'],
    ['Civitai turned the lookup away', { ...NONE, ...ON_SITE, rateLimited: true, budgetReached: true },
     'Showing 0 models (page 1) - skipped 0 on-site only. Civitai is limiting requests, so this page stopped early; '
     + 'wait a moment, then press Next.'],
    ['both', { ...NONE, ...ON_SITE, onSiteUnknown: 2, rateLimited: true, budgetReached: true },
     'Showing 0 models (page 1) - skipped 0 on-site only. Civitai did not say whether 2 of the models shown can be '
     + 'downloaded. Civitai is limiting requests, so this page stopped early; wait a moment, then press Next.'],
];
for (const [label, stats, said] of ends) {
    streamLines = [summary(stats)];
    await search();
    check(`at the end, ${label}`, status(), said);
}
streamLines = [summary({ ...NONE, onSiteFilter: false, onSite: 0, onSiteUnknown: 3, inLibrary: 2, libraryFilter: true })];
await search();
check('the status line follows the server\'s onSiteFilter, not the box', status(),
      'Showing 0 models (page 1) - skipped 2 in your library');

// ------------------------------------------------- what it says while it looks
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
check('while it fills, before the first card', first, 'Leaving out on-site-only models...');

// Beside Hide models in my library, that box's first line stays.
$('cb_hide_owned').checked = true;
streamLines = [{ type: 'meta', pageSize: 20 }];
asked.length = 0;
$('cb_status').textContent = '';
first = '';
const seenBeside = new window.MutationObserver(() => { if (!first) first = status(); });
seenBeside.observe($('cb_status'), { childList: true, characterData: true, subtree: true });
$('cb_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the stream to open', () => asked.length === 1);
await new Promise((resolve) => setTimeout(resolve, 30));
seenBeside.disconnect();
check('beside Hide models in my library, its first line stays', first, 'Leaving out models in your library...');
$('cb_hide_owned').checked = false;

// ------------------------------------------------------ I'm feeling lucky
tick('civitaiBrowser.feelingLucky', true);
check('a draw sets the box aside, saying why, and does not count it',
      [$('cb_hide_on_site').disabled, $('cb_hide_on_site_label').classList.contains('filter-disabled'),
       $('cb_hide_on_site_label').title.startsWith('Not used while I\'m feeling lucky is ticked. Leaves out'),
       $('cb_options_btn')?.querySelector('.filter-menu-choice')?.textContent],
      [true, true, true, '(none)']);
streamLines = [{ type: 'done', models: [], draw: {} }];
asked.length = 0;
$('cb_status').textContent = '';
$('cb_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the draw to be asked', () => asked.length > 0);
check('nor does a draw send it', asked.map((u) => u.searchParams.get('hide_on_site') === 'true'), [false]);
tick('civitaiBrowser.feelingLucky', false);
check('unticked again, the box is back as it was, still ticked',
      [$('cb_hide_on_site').disabled, $('cb_hide_on_site').checked,
       $('cb_hide_on_site_label').title.startsWith('Not used')], [false, true, false]);

// ------------------------------------------------------------- Save Search
$('cb_save_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the save', () => saves.length > 0);
check('Save Search keeps the box with the others', saves[0]?.filters?.hide_on_site, true);

done();
