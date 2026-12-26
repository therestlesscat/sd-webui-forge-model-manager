// Select in the Civitai Browser (#223): tick models on any page of a search,
// then Download selected.
//
// Ticks are kept by model, so paging away and back draws them again, and a
// new search clears them. A click on a card ticks it rather than opening it.
// Download selected presses the Download a card's details use for each tick,
// in page order, one after another, and the server says what became of each
// - queued, or already in the library (#276) - or fails, which leaves the tick
// to press again. Each joins the queue at once, its file's name and size the
// row's: Civitai is asked at its turn, where paid and no file are Error rows
// with Retry. The page decides nothing about what may be downloaded.
import { act, checker, mountTab, openTab, startTab, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_civitai_browser.py');
const { check, waitFor, done } = checker();

// Three pages of three models; each version's primary file is its second.
const model = (id, extra = {}) => ({
    id, name: `Model ${id}`, type: 'LORA', stats: {}, creator: {}, owned_locally: false, ...extra,
    modelVersions: [{ id: id * 10, name: 'v2', images: [], paid_access: null,
                      files: [{ id: id * 10 + 1, name: `m${id}_fp32.safetensors` },
                              { id: id * 10 + 2, name: `m${id}.safetensors`, primary: true, sizeKB: id * 1024 }] }],
});
// Model 1: Owned - the library holds an older version - its newest not held.
const PAGES = [[model(1, { owned_locally: true }), model(2), model(3)], [model(4), model(5), model(6)],
               [model(7), model(8), model(9)]];

// Model 55: its newest version 550, and an older one, 551, on another base
// model, and Paid: a lookup or a draw that stood its card on its paid version,
// as only a search under Only does (#437), would draw and download 551.
const TWO = model(55);
TWO.modelVersions[0].baseModel = 'SDXL 1.0';
TWO.modelVersions.push({ id: 551, name: 'v1', images: [], paid_access: { permanent: true }, baseModel: 'Pony',
                         files: [{ id: 5511, name: 'm55_old_fp32.safetensors' },
                                 { id: 5512, name: 'm55_old.safetensors', primary: true, sizeKB: 512 }] });
const PAID = { permanent: true };
const OLDER_PAID = model(66);
OLDER_PAID.modelVersions.push({ id: 661, name: 'v1', images: [], paid_access: PAID,
                                files: [{ id: 6611, name: 'm66_old_fp32.safetensors' },
                                        { id: 6612, name: 'm66_old.safetensors', primary: true, sizeKB: 512 }] });
const paidModel = (id) => { const m = model(id); m.modelVersions[0].paid_access = PAID; return m; };
const ONLY_PAGES = [[OLDER_PAID, paidModel(67), paidModel(68)], [paidModel(61), paidModel(62), paidModel(63)]];
let holdById = null;        // a promise the lookup by a list's answer waits for
let holdPage = null;        // a promise a page's answer waits for (#437)
const posted = [];          // each download asked for: model, version, file
const labels = [];          // and the name and size the row shows until its turn
let answers = {};           // version id -> the server's answer, when not "queued"
let hold = 0;               // ms each download answer is held
let inFlight = 0, mostInFlight = 0;
let draws = [];             // what each I'm feeling lucky draw answers, in turn
// Found by its file (#374): model 6's primary, 62.
let progress = [{ version_id: 60, file_id: 62, file_name: 'm6.safetensors', status: 'downloading', percent: 5, synced: false }];
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (href.includes('/civitai/download/progress')) return reply({ success: true, downloads: structuredClone(progress) });
    if (href.includes('/civitai/download')) {
        const asked = { model: Number(init.body.get('model_id')), version: Number(init.body.get('version_id')),
                        file: Number(init.body.get('file_id')) };
        posted.push(asked);
        labels.push({ name: init.body.get('file_name'), sizeKb: init.body.get('size_kb') });
        inFlight++;
        mostInFlight = Math.max(mostInFlight, inFlight);
        if (hold) await new Promise((r) => setTimeout(r, hold));
        inFlight--;
        const answer = answers[asked.version];
        if (answer) return reply(answer.body, answer.status);
        const queued = { version_id: asked.version, file_id: asked.file, file_name: `m${asked.model}.safetensors`,
                         status: 'pending', synced: false };
        progress.push(queued);
        return reply({ success: true, progress: queued });
    }
    if (href.includes('/civitai/owned')) return reply({ success: true, models: {}, versions: {} });
    if (href.includes('/civitai/models/random')) {
        const lines = [{ type: 'meta', pageSize: 3 }, { type: 'done', models: structuredClone(draws.shift() || []), draw: {} }]
            .map((line) => new TextEncoder().encode(JSON.stringify(line) + '\n'));
        return { ok: true, status: 200, body: { getReader: () => ({
            read: async () => (lines.length ? { done: false, value: lines.shift() } : { done: true }),
            cancel: async () => {},
        }) } };
    }
    // A lookup by a list (#456): model 55's older version 551, and model 41's only one.
    if (href.includes('/civitai/models/by-id')) {
        if (holdById) await holdById;
        const versions = (new URLSearchParams(init.body || '').get('versions') || '').split(',').map(Number);
        return reply({ success: true, models: versions.map((v) => structuredClone(v === 551 ? TWO : model(v / 10))),
                       opens: Object.fromEntries(versions.map((v) => [String(v === 551 ? 55 : v / 10), v])),
                       missing: { models: [], versions: [] }, unasked: { models: [], versions: [] } });
    }
    // A search under Only (#437) streams: two pages of three, model 66's
    // first version free and its older one, 661, Paid.
    if (href.includes('/civitai/models/stream')) {
        const cursor = new URL(href, 'http://webui').searchParams.get('cursor') || 'o0';
        const n = Number(cursor.slice(1));
        const lines = [{ type: 'meta', pageSize: 3 },
                       ...structuredClone(ONLY_PAGES[n]).map((m) => ({ type: 'model', model: m })),
                       { type: 'done', nextCursor: n < 1 ? `o${n + 1}` : null, filterStats: null }]
            .map((line) => new TextEncoder().encode(JSON.stringify(line) + '\n'));
        return { ok: true, status: 200, body: { getReader: () => ({
            read: async () => (lines.length ? { done: false, value: lines.shift() } : { done: true }),
            cancel: async () => {},
        }) } };
    }
    const single = href.match(/\/civitai\/models\/(\d+)/);
    if (single) return reply({ success: true, model: structuredClone([...PAGES.flat(), TWO].find((m) => m.id === Number(single[1]))) });
    if (href.includes('/model-manager/civitai/models')) {
        if (holdPage) await holdPage;
        const cursor = new URL(href, 'http://webui').searchParams.get('cursor') || 'c0';
        const n = Number(cursor.slice(1));
        return reply({ success: true, pageSize: 3, nextCursor: n < 2 ? `c${n + 1}` : null,
                       models: structuredClone(PAGES[n]) });
    }
    return reply({ success: true });
};

window.mmTiming = { poll: 60 };
await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));

const $ = (id) => document.getElementById(id);
const cards = () => Array.from(document.querySelectorAll('#cb_grid .model-card'));
const boxes = () => Array.from(document.querySelectorAll('#cb_grid [data-card-pick]'));
const ticked = () => boxes().map((b) => b.checked);
const count = () => $('cb_select_bar')?.querySelector('.mm-select-count')?.textContent.trim();
const status = () => $('cb_status').textContent.trim();
const click = (i, shift = false) => cards()[i].dispatchEvent(
    Object.assign(new window.Event('click', { bubbles: true, cancelable: true }), { shiftKey: shift }));
const onPage = (n) => waitFor(`page ${n}`, () => status().includes(`(page ${n})`) && cards().length === 3);
const pressed = () => posted.map((p) => p.model);
// View, on a card's image while selecting (#280), and a press on it.
const views = () => Array.from(document.querySelectorAll('#cb_grid .model-card .model-card-image .cb-view-btn'));
const pressView = (i, shift = false) => views()[i]?.dispatchEvent(
    Object.assign(new window.Event('click', { bubbles: true, cancelable: true }), { shiftKey: shift }));

$('cb_search').value = 'loras';
act('civitaiBrowser.search');
await onPage(1);

// ------------------------------------------------------------ ticking
check('a Select switch in the row under the filters', Boolean($('cb_select')), true);
if (!$('cb_select')) done();
check('no boxes until Select is on', boxes().length, 0);
check('nor View: a click on a card opens it', views().length, 0);
tick('civitaiBrowser.selecting', true);
check('Select on: a box on every card, and the bar', [boxes().length, $('cb_select_bar').hidden, count()],
      [3, false, '0 models selected']);
check('Download selected waits for a tick', $('cb_select_bar').querySelector(
    '[data-action="civitaiBrowser.downloadSelected"]')?.disabled, true);

click(0);
check('a click on a card ticks it, and opens nothing', [ticked(), $('cb_details').style.display, count()],
      [[true, false, false], 'none', '1 model selected']);
click(2, true);
check('shift-click ticks every card from the last one ticked', ticked(), [true, true, true]);
click(1);
check('a click on a ticked card unticks it', ticked(), [true, false, true]);
const box = boxes()[1];
box.checked = true;
box.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
check('a click on the box itself ticks it', [ticked(), $('cb_details').style.display], [[true, true, true], 'none']);

// ------------------------------------------------------------- View (#280)
// Selecting, a click on the card ticks it: View, in the corner of its image
// the tick leaves free, opens it.
check('Select on: View on every card, in its image', views().length, 3);
click(1);
pressView(1);
await waitFor('the model opened by View', () => $('cb_details').style.display === 'block');
check('View opens the model - its details shown, its card marked - and Select stays on',
      [$('cb_details').style.display, cards()[1]?.classList.contains('selected'), $('cb_select').checked, boxes().length],
      ['block', true, true, 3]);
check('and leaves the ticks as they were', [ticked(), count()], [[true, false, true], '2 models selected']);
pressView(0, true);
check('Shift with View: it opens that model, and makes no run of ticks',
      [cards()[0]?.classList.contains('selected'), ticked(), count()], [true, [true, false, true], '2 models selected']);
click(1);

// ------------------------------------------------------------- paging
act('civitaiBrowser.nextPage');
await onPage(2);
check('another page: its cards unticked, the count all of them', [ticked(), count()],
      [[false, false, false], '3 models selected']);
click(0);
act('civitaiBrowser.prevPage');
await onPage(1);
check('back on page 1: its ticks drawn again, the count both pages\'', [ticked(), count()],
      [[true, true, true], '4 models selected']);

tick('civitaiBrowser.selecting', false);
check('Select off: no boxes, no bar', [boxes().length, $('cb_select_bar').hidden], [0, true]);
check('and no View', views().length, 0);
tick('civitaiBrowser.selecting', true);
check('Select on again: the same ticks', [ticked(), count()], [[true, true, true], '4 models selected']);

// ---------------------------------------------------- Download selected
// Ticked page 2's first, then page 1's last to first: pressed in page order.
act('civitaiBrowser.selectClear');
check('Clear clears every page\'s ticks', [ticked(), count()], [[false, false, false], '0 models selected']);
act('civitaiBrowser.nextPage');
await onPage(2);
click(0);
click(1);
click(2);
act('civitaiBrowser.prevPage');
await onPage(1);
click(2);
click(1);
click(0);
answers = {
    20: { body: { success: true, already_installed: true, version_id: 20, file_path: 'models\\Lora\\m2.safetensors' } },
    50: { status: 500, body: { success: false, error: 'Civitai is limiting requests' } },
};
act('civitaiBrowser.downloadSelected');
await waitFor('the batch to end', () => status().length > 0);
check('pressed in page order, page 1 top to bottom, then page 2 - model 6, already on its way, not asked for',
      pressed(), [1, 2, 3, 4, 5]);
check('the Owned card\'s newest version, by its primary file - not the first',
      posted[0], { model: 1, version: 10, file: 12 });
check('each with its file\'s name and size: the row\'s until its turn asks Civitai',
      labels.slice(0, 2), [{ name: 'm1.safetensors', sizeKb: '1024' }, { name: 'm2.safetensors', sizeKb: '2048' }]);
check('one line, only for what did not join the queue',
      status(), 'Not queued: 1 already in your library, 1 already downloading. 1 failed: Civitai is limiting '
                + 'requests - still ticked, press Download selected again.');
check('the failed one stays ticked; every other is cleared', [ticked(), count()], [[false, false, false], '1 model selected']);

// Every tick queued: nothing to say.
answers = {};
posted.length = 0;
act('civitaiBrowser.nextPage');
await onPage(2);
check('the failed one, still ticked on its page', ticked(), [false, true, false]);
act('civitaiBrowser.nextPage');
await onPage(3);
click(0);
await act('civitaiBrowser.downloadSelected');
check('every tick queued: the status line cleared, no ticks left', [pressed(), status(), count()],
      [[5, 7], '', '0 models selected']);

// ------------------------------------------------------- Stop, one at a time
// The server forgets what it queued: none of page 3 is on its way now.
progress = [];
await waitFor('the downloads list to empty', () => !document.getElementById('cb_download_list')?.children.length);
posted.length = 0;
act('civitaiBrowser.selectAll');
hold = 120;
act('civitaiBrowser.downloadSelected');
await waitFor('the second press', () => posted.length >= 2);
const stop = $('cb_select_bar').querySelector('[data-action="civitaiBrowser.stopSelected"]');
check('while it runs, Download selected is Stop', stop?.textContent.trim(), 'Stop');
act('civitaiBrowser.stopSelected');
await waitFor('the batch to stop', () => status().startsWith('Stopped'));
check('Stop: no third press; the rest stay ticked', [pressed(), count(), status()],
      [[7, 8], '1 model selected', 'Stopped: 1 model not asked for, still ticked.']);
check('never two presses at once', mostInFlight, 1);
hold = 0;

// ---------------------------------------------------- I'm feeling lucky
// A draw is lucky mode's next page: ticks stay from draw to draw under the
// same filters, and go when the filters change - or the mode, from a Search's
// pages to a draw. Each Draw ran through Search's start, which cleared them:
// only the last draw's ticks were ever downloaded.
const drawn = (n) => waitFor(`draw ${n}`, () => cards().length === 3 && cards()[0].textContent.includes(`Model ${n}1`));
draws = [[model(11), model(12), model(13)], [model(21), model(22), model(23)], [model(31), model(32), model(33)]];
tick('civitaiBrowser.feelingLucky', true);
act('civitaiBrowser.search');
await drawn(1);
check('the first draw after a Search starts with no ticks: none carries over', count(), '0 models selected');
click(2);
click(0);
act('civitaiBrowser.search');
await drawn(2);
check('the next draw, same filters: the ticks stay', count(), '2 models selected');
click(2, true);
check('a shift-click starts on this draw: only its card, not a run from the last draw\'s tick', ticked(), [false, false, true]);
click(0);
posted.length = 0;
await act('civitaiBrowser.downloadSelected');
check('pressed draw by draw, each in its order', pressed(), [11, 13, 21, 23]);

// Select all on the second drawn page, then a tick on the first, gone back to
// (#275). 21 and 23 are on their way already, and are not asked for again.
posted.length = 0;
act('civitaiBrowser.selectAll');
const turn = (name) => document.querySelector(`#cb_grid [data-action="civitaiBrowser.${name}"]`)?.dispatchEvent(
    new window.Event('click', { bubbles: true }));
turn('prevPage');
await drawn(1);
click(1);
await act('civitaiBrowser.downloadSelected');
check('275. Select all on a drawn page, then a tick on the one before: in the order drawn', pressed(), [12, 22]);
turn('nextPage');
await drawn(2);

click(1);
$('cb_period').value = 'Month';
act('civitaiBrowser.search');
await drawn(3);
check('a draw under other filters starts with no ticks', count(), '0 models selected');
click(0);
tick('civitaiBrowser.feelingLucky', false);

// --------------------------------------------------------- a new search
act('civitaiBrowser.search');
await onPage(1);
check('a new search clears the ticks', count(), '0 models selected');
click(0);
await openTab('civitaiBrowser', 'showModel', 'model:4');
await waitFor('model 4 shown', () => cards().length === 1);
check('so does a model shown from another tab', count(), '0 models selected');

// ------------------------------------- a version named, then Download selected (#456)
// Another tab's Show in Civitai Browser opens a model on a version: ticked,
// its card downloads that version, not the newest - as a lookup by a list's do.
tick('civitaiBrowser.selecting', true);
posted.length = 0;
await openTab('civitaiBrowser', 'showModel', 'model:55 version:551');
await waitFor('model 55 shown', () => cards().length === 1 && cards()[0].textContent.includes('Model 55'));
click(0);
await act('civitaiBrowser.downloadSelected');
check('456. after model:55 version:551, Download selected asks for 551, by its primary file', posted,
      [{ model: 55, version: 551, file: 5512 }]);

// The server forgets what it queued: 551's file is not on its way now.
progress = [];
await waitFor('the downloads list to empty', () => !document.getElementById('cb_download_list')?.children.length);
posted.length = 0;
$('cb_search').value = 'version:551, 410';
act('civitaiBrowser.search');
await waitFor('the lookup by a list', () => status() === 'Showing 2 models.');
check('437. a version: list\'s card draws its first version, as before Only stood a card on another',
      cards()[0].querySelector('.base-model')?.textContent, 'SDXL 1.0');
act('civitaiBrowser.selectAll');
await act('civitaiBrowser.downloadSelected');
check('456. on a version: list\'s page, Download selected asks for each version named, not each newest', posted,
      [{ model: 55, version: 551, file: 5512 }, { model: 41, version: 410, file: 412 }]);

// A draw after it: the lookup's versions are forgotten, and model 55 drawn
// is downloaded on its first, newest version.
progress = [];
await waitFor('the downloads list to empty again', () => !document.getElementById('cb_download_list')?.children.length);
posted.length = 0;
draws = [[structuredClone(TWO), model(42), model(43)]];
tick('civitaiBrowser.feelingLucky', true);
act('civitaiBrowser.search');
await waitFor('the draw holding model 55', () => cards().length === 3 && cards()[0].textContent.includes('Model 55'));
click(0);
await act('civitaiBrowser.downloadSelected');
check('456. a draw after a lookup: model 55\'s card downloads its newest version, not the one the lookup named',
      posted, [{ model: 55, version: 550, file: 552 }]);
tick('civitaiBrowser.feelingLucky', false);

// A Draw pressed while a lookup by a list still waits is the newer: the
// lookup's answer, landing after, is dropped - its cards, its count and the
// versions it named.
progress = [];
await waitFor('the downloads list to empty once more', () => !document.getElementById('cb_download_list')?.children.length);
posted.length = 0;
let releaseLookup;
holdById = new Promise((settle) => { releaseLookup = settle; });
$('cb_search').value = 'version:551, 410';
act('civitaiBrowser.search');
await waitFor('the lookup waiting', () => status().startsWith('Looking up'));
draws = [[structuredClone(TWO), model(44), model(45)]];
tick('civitaiBrowser.feelingLucky', true);
act('civitaiBrowser.search');
await waitFor('the draw over it', () => cards().length === 3 && cards()[1].textContent.includes('Model 44'));
holdById = null;
releaseLookup();
await new Promise((settle) => setTimeout(settle, 300));
check('456. the lookup answering after the Draw: its answer dropped, the draw\'s cards stay',
      [cards().length, cards()[1].textContent.includes('Model 44'), status().startsWith('Showing 2 models')], [3, true, false]);
click(0);
await act('civitaiBrowser.downloadSelected');
check('456. and the drawn model 55 downloads its newest version, not the one the dropped lookup named',
      posted, [{ model: 55, version: 550, file: 552 }]);
tick('civitaiBrowser.feelingLucky', false);

// ------------------------------------- under Only, a card's paid version (#437)
// A card whose first version is free stands for its older paid one: ticked on
// page 1, Download selected pressed on page 2 asks for that version.
progress = [];
await waitFor('the downloads list to empty for Only', () => !document.getElementById('cb_download_list')?.children.length);
posted.length = 0;
$('cb_search').value = '';
$('cb_paid_only').checked = true;
act('civitaiBrowser.search');
await onPage(1);
click(0);
check('437. a card ticked, Download selected says it takes each ticked card\'s version', $('cb_select_bar')?.querySelector('[data-action="civitaiBrowser.downloadSelected"]')?.title,
      'Download each ticked card\'s version');
act('civitaiBrowser.nextPage');
await onPage(2);
await act('civitaiBrowser.downloadSelected');
check('437. under Only, model 66 ticked on page 1 downloads its older paid version from page 2',
      posted, [{ model: 66, version: 661, file: 6612 }]);
$('cb_paid_show').checked = true;

// ------------------------------------- Enter in the search box (#437)
// Enter does what the Search button does first: the ticks, the page strip,
// the draws. And a search pressed while a page is loading changes nothing.
const enter = () => $('cb_search').dispatchEvent(Object.assign(new window.Event('keypress', { bubbles: true }), { key: 'Enter' }));
const pagesOffered = () => Array.from(document.querySelectorAll('#cb_grid .mm-page-num[data-page]')).map((b) => b.dataset.page);
progress = [];
await waitFor('the downloads list to empty for Enter', () => !document.getElementById('cb_download_list')?.children.length);
posted.length = 0;
$('cb_search').value = 'loras';
act('civitaiBrowser.search');
await onPage(1);
act('civitaiBrowser.nextPage');
await onPage(2);
act('civitaiBrowser.nextPage');
await onPage(3);
click(0);
check('437. before Enter: page 3, one card ticked, the strip offering three pages', [count(), pagesOffered()],
      ['1 model selected', ['1', '2', '3']]);
$('cb_search').value = 'other loras';
enter();
await onPage(1);
check('437. new words and Enter: no ticks, and the strip starts over', [count(), pagesOffered()],
      ['0 models selected', ['1', '2']]);

click(0);
$('cb_search').value = 'model:4';
enter();
await waitFor('the lookup by Enter', () => cards().length === 1 && cards()[0].textContent.includes('Model 4'));
check('437. a card ticked, then Enter on model:4: no ticks', count(), '0 models selected');

// After a draw: Enter's search forgets the draws, so a tick made on its page
// is not carried into the next draw under the same filters.
draws = [[model(42), model(43), model(44)]];
tick('civitaiBrowser.feelingLucky', true);
act('civitaiBrowser.search');
await waitFor('a draw', () => cards().length === 3 && cards()[0].textContent.includes('Model 42'));
tick('civitaiBrowser.feelingLucky', false);
$('cb_search').value = '';
enter();
await onPage(1);
click(0);
draws = [[model(45), model(46), model(47)]];
tick('civitaiBrowser.feelingLucky', true);
act('civitaiBrowser.search');
await waitFor('the next draw', () => cards().length === 3 && cards()[0].textContent.includes('Model 45'));
check('437. a tick on Enter\'s page, then a draw under the same filters: no ticks', count(), '0 models selected');
tick('civitaiBrowser.feelingLucky', false);

// A search pressed while a page is loading searches nothing, and keeps the
// ticks and the strip.
$('cb_search').value = 'loras';
act('civitaiBrowser.search');
await onPage(1);
click(0);
let releasePage;
holdPage = new Promise((resolve) => { releasePage = resolve; });
act('civitaiBrowser.nextPage');
await new Promise((resolve) => setTimeout(resolve, 30));
$('cb_search').value = 'cats';
act('civitaiBrowser.search');
holdPage = null;
releasePage();
await onPage(2);
check('437. Search pressed while page 2 loads: page 2 lands, the tick kept', count(), '1 model selected');
act('civitaiBrowser.nextPage');
await onPage(3);
document.querySelector('#cb_grid .mm-page-num[data-page="2"]')?.dispatchEvent(new window.Event('click', { bubbles: true }));
await onPage(2);
check('437. and the strip keeps the cursors of the pages before: its "2", pressed from page 3, goes there', status().includes('(page 2)'), true);
$('cb_search').value = '';

done();
