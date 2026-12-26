// The pages I'm feeling lucky has drawn, in the Civitai Browser (#275): the
// page strip a search has, a page a draw.
//
// Each Draw replaced the grid and left out what was shown before, so a model
// passed over two draws ago came back only after Start over. The pages drawn
// are kept in the page until Start over, or until a draw under other filters
// brings a page. Going back draws the cards from what is kept: Civitai is not
// searched again. Next on the last page draws another, while the box is ticked.
import { act, checker, mountTab, openTab, startTab, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_civitai_browser.py');
const { check, waitFor, done } = checker();

const sha = (n) => n.toString(16).toUpperCase().padStart(64, '0');
const model = (id) => ({ id, name: `Model ${id}`, type: 'LORA', stats: {}, creator: {}, owned_locally: false,
    modelVersions: [{ id: id * 10, name: 'v1', images: [], paid_access: null,
                      files: [{ id: id * 100, name: `m${id}.safetensors`, primary: true, hashes: { SHA256: sha(id * 10) } }] }] });
const COST = { asked: 250, requests: 2, listed: false, matches: 600000, shown_before: 0, in_library: 0,
               rate_limited: false, stopped: false };

let held = null;            // a promise the next draws' last lines wait for, and a streamed search's
let next = 0;               // draw n holds models n1, n2, n3
let answers = [];           // what the next draws answer, when not a page: {models, draw} or {error}
let owned = [];             // the models the library holds, when asked
let searchFails = false;
let heldSearch = null;      // a promise a plain search's answer waits for
let forgetFails = false;
let usageHeld = null;       // a promise the on-site answer waits for
const searches = [];        // every search, draw or lookup Civitai is asked
const ownedAsks = [], usageAsks = [];
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    if (href.includes('/ui-options')) return reply({ success: true, civitai_on_site_marks: true });
    if (href.includes('/random/forget')) return reply(forgetFails ? { success: false, error: 'busy' } : { success: true });
    if (href.includes('/civitai/usage')) {
        const versions = new URL(href, 'http://webui').searchParams.get('versions').split(',').map((p) => Number(p.split(':')[0]));
        usageAsks.push(versions);
        if (usageHeld) await usageHeld;
        return reply({ success: true, versions: Object.fromEntries(versions.map((v) => [v, v === 110])) });
    }
    if (href.includes('/civitai/owned')) {
        const ids = new URLSearchParams(init.body || '').get('model_ids').split(',').map(Number);
        ownedAsks.push(ids);
        return reply({ success: true, versions: {}, models: Object.fromEntries(
            ids.map((id) => [id, { owned: owned.includes(id), listed: owned.includes(id) }])) });
    }
    if (!href.includes('/model-manager/civitai/models')) return reply({ success: true });
    searches.push(new URL(href, 'http://webui').pathname.split('/civitai/')[1]);
    // Lines as they come: the last waits while held, and a stream called off fails, as a browser's does.
    const stream = (events) => {
        const lines = events.map((line) => new TextEncoder().encode(JSON.stringify(line) + '\n'));
        return { ok: true, status: 200, body: { getReader: () => ({
            read: async () => {
                if (lines.length === 1 && held) {
                    await Promise.race([held, new Promise((r) => init.signal?.addEventListener('abort', r))]);
                }
                if (init.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
                return lines.length ? { done: false, value: lines.shift() } : { done: true };
            },
            cancel: async () => {},
        }) } };
    };
    if (href.includes('/random')) {
        const answer = answers.shift() || {};
        const n = answer.models || answer.error ? 0 : ++next;
        const models = answer.models || [1, 2, 3].map((i) => model(n * 10 + i));
        return stream([{ type: 'meta', pageSize: 3 },
                       answer.error ? { type: 'error', error: answer.error }
                           : { type: 'done', models, draw: { ...COST, shown_total: n * 3, ...answer.draw } }]);
    }
    // A search with a file size set comes model by model.
    if (href.includes('/stream')) {
        return stream([{ type: 'meta', pageSize: 3 }, { type: 'model', model: model(701) },
                       { type: 'done', nextCursor: null, filterStats: {} }]);
    }
    if (/\/models\/\d+/.test(href)) return reply({ success: true, model: model(901) });
    if (heldSearch) await heldSearch;
    if (searchFails) return reply({ success: false, error: 'Civitai is down' });
    return reply({ success: true, pageSize: 3, nextCursor: 'c1', models: [model(801), model(802), model(803)] });
};

await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));

const $ = (id) => document.getElementById(id);
const gridSays = () => document.querySelector('#cb_grid .model-grid-empty')?.textContent.trim();
const status = () => $('cb_status').textContent.trim();
const cards = () => Array.from(document.querySelectorAll('#cb_grid .model-card'));
const ids = () => cards().map((card) => Number(/Model (\d+)/.exec(card.textContent)?.[1]));
/** The page strip: its numbers, the page it is on, and whether Prev and Next can be pressed - or null with none. */
function strip() {
    const el = document.querySelector('#cb_grid .mm-pagination');
    if (!el) return null;
    const [prev, forward] = el.querySelectorAll('.mm-page-btn');
    return { pages: Array.from(el.querySelectorAll('.mm-page-num')).map((b) => b.textContent.trim()).join(' '),
             on: el.querySelector('.mm-page-num.active')?.textContent.trim(),
             prev: !prev.disabled, next: !forward.disabled };
}
const on = (pages, page, prev, forward) => ({ pages, on: page, prev, next: forward });
const pageOf = (n) => [n * 10 + 1, n * 10 + 2, n * 10 + 3];
/** Hold the next draws and streamed searches at their last line; the function returned lets them go. */
function hold() {
    let go;
    held = new Promise((resolve) => { go = resolve; });
    return () => { held = null; go(); };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
/** Press what the page draws, or nothing where it draws none: a check then fails, not the suite. */
const press = async (name, data) => {
    try { act(`civitaiBrowser.${name}`, data); } catch (e) { /* not drawn */ }
    await settle();
};
/** Press a page's number, where the strip has it: false where it does not. */
async function pressPage(n) {
    const button = document.querySelector(`#cb_grid .mm-page-num[data-page="${n}"]`);
    button?.dispatchEvent(new window.Event('click', { bubbles: true }));
    await settle();
    return Boolean(button);
}
async function draw() {
    const asked = searches.length;
    act('civitaiBrowser.search');
    await waitFor('the draw', () => searches.length > asked && cards().length === 3 && status().startsWith('Drew'), 40);
}

// ------------------------------------------------------- one draw, then two
const fresh = $('cb_grid').textContent.trim();
tick('civitaiBrowser.feelingLucky', true);
check('0. ticking the box on a fresh tab leaves what the grid says', [fresh.length > 0, $('cb_grid').textContent.trim()], [true, fresh]);
await draw();
check('1. the first draw: a strip of one page, Next pressable - it draws another', strip(), on('1', '1', false, true));
await draw();
check('2. the second draw: two pages, on the second', [ids(), strip()], [pageOf(2), on('1 2', '2', true, true)]);
let asked = searches.length;
owned = [12];
let ownedBefore = ownedAsks.length;
await press('prevPage');
check('3. Prev: the first draw\'s cards again, in the order they were drawn', [ids(), strip()],
      [pageOf(1), on('1 2', '1', false, true)]);
check('3. the status line says which draw it is', status(), 'Showing 3 models (draw 1 of 2)');
check('3. Civitai was not searched for it', searches.length - asked, 0);
check('4. what the library holds is asked again, for that page\'s models', ownedAsks.slice(ownedBefore), [pageOf(1)]);
check('4. and model 12, downloaded meanwhile, shows Owned, the strip still there',
      [cards().map((card) => card.classList.contains('owned')), strip()?.pages], [[false, true, false], '1 2']);

// ------------------------------------------------------------ Next, numbers
await press('nextPage');
check('5. Next, not on the last page: the second draw again, nothing drawn',
      [ids(), strip()?.on, searches.length - asked], [pageOf(2), '2', 0]);
await press('nextPage');
check('6. Next on the last page draws another, a page of its own',
      [ids(), strip(), searches.slice(asked)], [pageOf(3), on('1 2 3', '3', true, true), ['models/random']]);
check('7. a page\'s number goes to it', [await pressPage(1), ids(), strip()?.on], [true, pageOf(1), '1']);
await draw();
check('8. Draw pressed on the first page: the new page is the last, those between stay',
      [ids(), strip()], [pageOf(4), on('1 2 3 4', '4', true, true)]);
await pressPage(3);
check('8. the third draw is still the third', [ids(), status()], [pageOf(3), 'Showing 3 models (draw 3 of 4)']);

// ------------------------------------------------- the open model, the ticks
await press('openModel', { index: 0 });
const detailsOpen = () => $('cb_details').style.display !== 'none';
check('9. a model of a drawn page opens', [detailsOpen(), $('cb_details').textContent.includes('Model 31')], [true, true]);
await press('prevPage');
check('9. and closes as the page changes, as a search\'s pages do', [ids(), detailsOpen()], [pageOf(2), false]);
tick('civitaiBrowser.selecting', true);
cards()[1]?.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
await press('nextPage');
await press('prevPage');
check('10. a tick made on a drawn page is there on coming back',
      Array.from(document.querySelectorAll('#cb_grid [data-card-pick]')).map((b) => b.checked), [false, true, false]);
const shiftClick = (i) => cards()[i]?.dispatchEvent(
    Object.assign(new window.Event('click', { bubbles: true, cancelable: true }), { shiftKey: true }));
cards()[0]?.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
await pressPage(4);
shiftClick(2);
check('10. a shift-click after a change of page ticks its own card, not a run from the other page\'s',
      [ids(), Array.from(document.querySelectorAll('#cb_grid [data-card-pick]')).map((b) => b.checked)],
      [pageOf(4), [false, false, true]]);
const ticked = () => Array.from(document.querySelectorAll('#cb_grid [data-card-pick]')).map((b) => b.checked);
await press('prevPage');
shiftClick(0);
check('10. nor after Prev', [ids(), ticked()], [pageOf(3), [true, false, false]]);
await press('nextPage');
shiftClick(1);
check('10. nor after Next', [ids(), ticked()], [pageOf(4), [false, true, true]]);
await press('selectClear');
tick('civitaiBrowser.selecting', false);

// ----------------------------------------------------- a draw with no page
await pressPage(2);
owned = [12, 21];
answers = [{ models: [], draw: { listed: true, matches: 0, left_out_matches: 12 } }];
await press('search');
check('11. a draw that finds nothing left: the page it was pressed on stays, with its strip',
      [ids(), strip()], [pageOf(2), on('1 2 3 4', '2', true, true)]);
check('11. model 21, downloaded while it ran, shows Owned on it',
      cards().map((card) => card.classList.contains('owned')), [true, false, false]);
check('11. the status line says why', status().startsWith('All 12 models these filters match are left out'), true);
answers = [{ error: 'Civitai is down' }];
owned = [12, 22];
await press('search');
check('12. a draw that fails: the same, and the error is said',
      [ids(), strip()?.pages, status()], [pageOf(2), '1 2 3 4', 'Error: Civitai is down']);
check('12. model 22, downloaded while it ran, shows Owned on the page put back',
      cards().map((card) => card.classList.contains('owned')), [false, true, false]);
$('cb_period').value = 'Day';
answers = [{ models: [], draw: { listed: true, matches: 0 } }];
await press('search');
check('12. a draw under other filters that finds nothing: the pages stay, on the one it was pressed on',
      [ids(), strip(), status()], [pageOf(2), on('1 2 3 4', '2', true, true), 'No models match these filters.']);
answers = [{ models: [], draw: { rate_limited: true, matches: null, asked: 3500, requests: 1 } }];
await press('search');
check('12. a draw Civitai cut short with nothing found: the status counts its models, not the page\'s put back',
      [ids(), status().startsWith('Drew 0 models at random')], [pageOf(2), true]);
$('cb_period').value = 'AllTime';

// ----------------------------------------------------------- the box unticked
await pressPage(4);
tick('civitaiBrowser.feelingLucky', false);
check('13. the box unticked on the last draw: Next has nothing to draw, Prev still goes back',
      strip(), on('1 2 3 4', '4', true, false));
await press('prevPage');
check('13. and does', ids(), pageOf(3));

// -------------------------------------------- a search and a lookup between
searchFails = true;
await press('search');
check('14. a search that fails leaves the drawn page, its strip still the draws\'',
      [status(), ids(), strip()?.pages], ['Error: Civitai is down', pageOf(3), '1 2 3 4']);
await press('prevPage');
check('14. and it still goes back', [ids(), status()], [pageOf(2), 'Showing 3 models (draw 2 of 4)']);
searchFails = false;
await press('search');
check('15. a search shows its own pages, not the draws\'', [ids(), strip()], [[801, 802, 803], on('1 2', '1', false, true)]);
tick('civitaiBrowser.feelingLucky', true);
await draw();
check('15. the next draw under the same filters comes after those before the search: the server still leaves them out',
      strip(), on('1 2 3 4 5', '5', true, true));
await openTab('civitaiBrowser', 'showModel', 'model:901');
await settle();
check('16. a model shown from another tab is no draw: no strip', [ids(), strip()], [[901], null]);
check('16. it ticks Include NSFW models, as before', $('cb_nsfw').checked, true);
$('cb_nsfw').checked = false;
$('cb_search').value = '';
tick('civitaiBrowser.feelingLucky', true);
await draw();
check('16. with that box put back, the draw after it still has those before', strip()?.pages, '1 2 3 4 5 6');
await openTab('civitaiBrowser', 'showModel', 'model:901');
await settle();
$('cb_search').value = '';
tick('civitaiBrowser.feelingLucky', true);
await draw();
check('16. left ticked, the draw is under other filters: page 1', strip(), on('1', '1', false, true));
$('cb_nsfw').checked = false;

// ------------------------------------------------- filters changed, Start over
$('cb_period').value = 'Month';
await draw();
check('17. a draw under other filters starts at page 1: the server has forgotten the others too',
      strip(), on('1', '1', false, true));
tick('civitaiBrowser.feelingLucky', false);
check('17. one draw and the box unticked: no strip, as there is no page to go to', [cards().length, strip()], [3, null]);
tick('civitaiBrowser.feelingLucky', true);
check('17. ticked again: Next draws', strip(), on('1', '1', false, true));
await draw();
check('18. two draws under them', strip()?.pages, '1 2');
const shown = ids();
await press('startOver');
check('18. Start over forgets the pages with the models: the cards stay, the strip goes',
      [status().startsWith('Forgot'), ids(), strip()], [true, shown, null]);
await draw();
check('18. and the next draw is page 1', strip(), on('1', '1', false, true));

// ------------------------------------------ on-site marks that came late
let release;
usageHeld = new Promise((resolve) => { release = resolve; });
await press('startOver');
next = 0;
await draw();
const askedFor = usageAsks.length;
await draw();
release();
usageHeld = null;
await settle();
await press('prevPage');
check('19. an on-site mark that came after the next draw shows on going back, and is not asked for again',
      [cards().map((card) => Boolean(card.querySelector('.cb-onsite-badge'))),
       usageAsks.slice(askedFor).flat().filter((v) => v < 200)], [[true, false, false], []]);

// ------------------------------------------- pressed while one is running
let letGo = hold();
await press('search');
check('20. a draw under way: the grid says so', gridSays(), 'Drawing models at random...');
await press('search');
check('20. Draw pressed again: it still says so, not that no models were found', gridSays(), 'Drawing models at random...');
letGo();
await waitFor('the second draw', () => cards().length === 3, 40);
check('20. and the draw called off is no page of the strip', strip()?.pages, '1 2 3');
const third = ids();

await pressPage(1);
letGo = hold();
answers = [{}, { error: 'Civitai is down' }];
await press('search');
await press('search');
letGo();
await waitFor('the second draw to fail', () => status().startsWith('Error'), 40);
await settle();
check('21. Draw pressed twice, the second fails: the last drawn page, not an empty grid',
      [third.length, ids(), strip()], [3, third, on('1 2 3', '3', true, true)]);

// Called off by a plain search: a drawn page shows until that lands, or fails.
await pressPage(2);
const second = ids();
letGo = hold();
await press('search');
tick('civitaiBrowser.feelingLucky', false);
searchFails = true;
await press('search');
check('22. a plain search over a draw under way: the page Draw was pressed on comes back, not "No models found."',
      [gridSays() ?? null, second.length, ids(), strip()?.pages, status()],
      [null, 3, second, '1 2 3', 'Error: Civitai is down']);
searchFails = false;

// A search with a file size set comes model by model, and calls a draw off,
// or is called off by one: the grid is the newer one's.
tick('civitaiBrowser.feelingLucky', true);
await press('search');
tick('civitaiBrowser.feelingLucky', false);
$('cb_min_size').value = '1';
await press('search');
check('22. a streamed search over a draw under way: its model shows, and no strip while it runs', [ids(), strip()], [[701], null]);
tick('civitaiBrowser.feelingLucky', true);
await press('search');
check('22. a draw over a streamed search under way: the grid says it is drawing', gridSays(), 'Drawing models at random...');
letGo();
await waitFor('that draw', () => cards().length === 3, 40);
check('22. and it is the next page', strip(), on('1 2 3 4', '4', true, true));
$('cb_min_size').value = '';
tick('civitaiBrowser.feelingLucky', false);

// ------------------------------------------------ Start over, twice more
// A search refused leaves "there are more pages" on: Start over's cards take
// no strip from it.
$('cb_min_size').value = '9';
$('cb_max_size').value = '2';
await press('search');
check('23. a search refused leaves the drawn page', [status(), cards().length], ['File size: Min is larger than Max.', 3]);
$('cb_min_size').value = '';
$('cb_max_size').value = '';
tick('civitaiBrowser.feelingLucky', true);
await press('startOver');
check('23. Start over after it: the models stay with no strip, not one whose Next does nothing', [cards().length, strip()], [3, null]);
await draw();
letGo = hold();
await press('search');
await press('startOver');
letGo();
await waitFor('the draw Start over was pressed in', () => cards().length === 3, 40);
check('24. Start over while a draw runs: that draw is page 1', strip(), on('1', '1', false, true));
await draw();
check('24. and the next one page 2', strip()?.pages, '1 2');

// ------------------------------------------- ticks on a page put back
// A draw under other filters that brought nothing left the ticks made on the
// page it put back to its own filters: the next draw under the page's lost them.
const click = (i) => cards()[i]?.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
const count = () => $('cb_select_bar')?.querySelector('.mm-select-count')?.textContent.trim();
const period = $('cb_period').value;
const nothing = { models: [], draw: { listed: true, matches: 0, shown_total: 0 } };
tick('civitaiBrowser.selecting', true);
for (const [what, answer] of [['finds nothing', nothing], ['fails', { error: 'Civitai is down' }]]) {
    await press('selectClear');
    $('cb_period').value = 'Day';
    answers = [answer];
    await press('search');
    click(0);
    click(1);
    $('cb_period').value = period;
    await draw();
    check(`25. a draw under other filters that ${what}, two ticks on the page put back, a draw under the page's own: they stay`,
          [count(), strip()?.pages.length > 3], ['2 models selected', true]);
    $('cb_period').value = 'Day';
    answers = [answer];
    await press('search');
    answers = [answer];
    click(2);
    await press('search');
    check(`25. and a second one under the other filters clears them`, count(), '0 models selected');
}

// ------------------------------------ Start over with nothing left out
$('cb_period').value = period;
await draw();
check('26. models left out: Start over can be pressed', [$('cb_start_over_btn').disabled, $('cb_start_over_btn').title.startsWith('Forget the ')],
      [false, true]);
$('cb_period').value = 'Day';
answers = [nothing];
await press('search');
check('26. pages kept, the server leaving nothing out: it cannot, and says why, not that nothing was drawn', [strip() !== null, $('cb_start_over_btn').disabled, $('cb_start_over_btn').title],
      [true, true, 'No drawn model is left out now: there is nothing to start over from.']);
$('cb_period').value = period;
tick('civitaiBrowser.selecting', false);

// ------------------------------------ a slow search landing around a draw
/** Hold a plain search's answer; the function returned lets it go. */
function holdSearch() {
    let go;
    heldSearch = new Promise((resolve) => { go = resolve; });
    return () => { heldSearch = null; go(); };
}
/** Search, its answer slow, then the box and Draw over it. */
async function drawOverSearch() {
    tick('civitaiBrowser.feelingLucky', false);
    const land = holdSearch();
    await press('search');
    tick('civitaiBrowser.feelingLucky', true);
    const letDrawGo = hold();
    await press('search');
    land();
    await settle();
    return letDrawGo;
}
answers = [{ error: 'Civitai is down' }];
letGo = await drawOverSearch();
check('27. a search landing while a draw runs shows', ids(), [801, 802, 803]);
letGo();
await waitFor('the draw to fail', () => status().startsWith('Error'), 40);
await settle();
check('27. and stays when the draw then fails, with its own strip', [ids(), strip()], [[801, 802, 803], on('1 2', '1', false, true)]);
await press('startOver');
check('28. Start over on a search\'s page leaves its strip', [ids(), strip()], [[801, 802, 803], on('1 2', '1', false, true)]);
letGo = await drawOverSearch();
letGo();
await waitFor('the draw to land', () => status().startsWith('Drew'), 40);
await press('startOver');
check('28. Start over on a drawn page a search landed under: no strip of that search\'s', [cards().length, strip()], [3, null]);

// A jump from another tab dropped while a search loads (#462) unticks the box.
await draw();
tick('civitaiBrowser.feelingLucky', false);
const land = holdSearch();
await press('search');
tick('civitaiBrowser.feelingLucky', true);
await openTab('civitaiBrowser', 'showModel', 'model:901');
check('29. a dropped jump unticks the box: Next, with nothing to draw, cannot be pressed', [$('cb_lucky').checked, strip()?.next ?? false], [false, false]);
land();
await settle();
$('cb_nsfw').checked = false;
$('cb_search').value = '';
tick('civitaiBrowser.feelingLucky', true);

// ---------------------------------- many pages, other filters, a refusal
for (let n = 0; n < 9; n++) await draw();
const many = Number(strip()?.pages.split(' ').at(-1));
await pressPage(1);
check('30. no limit on the pages kept: ten, and back to the first', [many, cards().length, status()], [10, 3, 'Showing 3 models (draw 1 of 10)']);
forgetFails = true;
await press('startOver');
check('31. Start over the server refuses: the pages stay', [status(), strip()?.on], ['Error: busy', '1']);
forgetFails = false;
await pressPage(10);
tick('civitaiBrowser.selecting', true);
click(0);
$('cb_base_model').value = 'Pony';
await press('nextPage');
await waitFor('the draw Next made', () => status().startsWith('Drew'), 40);
check('32. Next on the last page after a filter was changed draws under the new one, as Draw does: page 1, no ticks',
      [strip(), count()], [on('1', '1', false, true), '0 models selected']);
tick('civitaiBrowser.selecting', false);
done();
