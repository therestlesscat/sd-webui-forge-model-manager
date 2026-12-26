// The Civitai Browser's page numbers: only pages this search has been to.
//
// Reaching page 2 or later used to save that filter set's cursors, for a
// Resume button to go back there, and Search loaded them too: after an
// earlier visit had reached page 6, a new search offered pages 1 to 6 while
// having been to page 2. Resume is gone, and nothing is saved: every search
// starts fresh. And a search that fails offers none: with the last results
// still there, a redraw put a page 1 under them whose Next did nothing (#275).
import { ROOT, act, checker, mountTab, startTab, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_civitai_browser.py');
const { check, waitFor, done } = checker();

// Civitai: every page has one model and a cursor to the next, while it answers.
let down = false;
globalThis.fetch = async (url) => {
    const href = String(url);
    if (!href.includes('/model-manager/civitai/models')) {
        return { ok: true, json: async () => ({ success: true }) };
    }
    if (down && href.includes('/stream')) {
        const lines = [{ type: 'meta', pageSize: 20 }, { type: 'model', model: { id: 90, name: 'M90', type: 'Checkpoint',
            stats: {}, creator: {}, modelVersions: [{ id: 900, images: [], files: [] }] } }, { type: 'error', error: 'Civitai is down' }]
            .map((line) => new TextEncoder().encode(JSON.stringify(line) + '\n'));
        return { ok: true, body: { getReader: () => ({
            read: async () => (lines.length ? { done: false, value: lines.shift() } : { done: true }), cancel: async () => {} }) } };
    }
    if (down) return { ok: true, json: async () => ({ success: false, error: 'Civitai is down' }) };
    const cursor = new URL(href, 'http://webui').searchParams.get('cursor') || 'c0';
    const n = Number(cursor.slice(1)) + 1;
    return { ok: true, json: async () => ({ success: true, nextCursor: `c${n}`, pageSize: 20,
        models: [{ id: n, name: `M${n}`, type: 'Checkpoint', stats: {}, creator: {},
                   modelVersions: [{ id: n * 10, images: [], files: [] }] }] }) };
};

await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));

const $ = (id) => document.getElementById(id);
const pageNumbers = () => Array.from(document.querySelectorAll('#cb_grid .mm-page-num'))
    .map((b) => b.textContent.trim());
const onPage = async (n) => waitFor(`page ${n}`, () => $('cb_status').textContent.includes(`(page ${n})`));

// An earlier visit, to page 5.
$('cb_search').value = 'cats';
act('civitaiBrowser.search');
await onPage(1);
for (let page = 2; page <= 5; page++) {
    act('civitaiBrowser.nextPage');
    await onPage(page);
}
check('the earlier visit offers the pages it went to', pageNumbers(), ['1', '2', '3', '4', '5', '6']);

// The same search again, later.
act('civitaiBrowser.search');
await onPage(1);
check('a new search offers only the pages it has been to', pageNumbers(), ['1', '2']);
act('civitaiBrowser.nextPage');
await onPage(2);
check('and grows as it goes, not to where the last visit got', pageNumbers(), ['1', '2', '3']);

// There is no going back to where an earlier visit got, and nothing kept for it.
check('there is no Resume button', $('cb_resume_btn'), null);
check('and no saved position in the browser\'s storage',
      Object.keys(localStorage._d).filter((k) => k.startsWith('civitai_cursors_')), []);
check('Search is only a search: no right-click to clear a saved position',
      $('cb_search_btn').hasAttribute('oncontextmenu'), false);

// ------------------------------------------------------ a search that fails
const cards = () => document.querySelectorAll('#cb_grid .model-card').length;
const failed = async () => waitFor('the search to fail', () => $('cb_status').textContent === 'Error: Civitai is down');
down = true;
act('civitaiBrowser.search');
await failed();
tick('civitaiBrowser.selecting', true);          // draws the grid again
check('275. a search that fails, the grid drawn again: the last results stay, with no page strip', [cards(), pageNumbers()], [1, []]);
tick('civitaiBrowser.selecting', false);
$('cb_status').textContent = '';
$('cb_min_size').value = '1';                    // comes model by model
act('civitaiBrowser.search');
await failed();
await waitFor('what came to be drawn', () => cards() === 1);
check('275. one that fails after its first model: the model, with no page strip', [cards(), pageNumbers()], [1, []]);
$('cb_min_size').value = '';
down = false;
act('civitaiBrowser.search');
await onPage(1);
check('275. and one that lands offers its pages again', pageNumbers(), ['1', '2']);

done();
