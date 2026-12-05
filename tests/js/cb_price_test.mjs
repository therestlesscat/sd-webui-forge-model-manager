// The Civitai Browser's prices under Only (#437), from the browser's side;
// the route and its memory are browser_api_test.py's, the client's batching
// client_test.py's.
//
// A page under Only, with an API key, asks once for the prices of the
// versions its cards stand for, after its last card, and draws the grid
// again: each badge with its price, a sale's list price struck through, the
// rest in its tooltip; a version no longer paid loses its badge. An answer
// for a page no longer shown draws nothing. A model opened from such a card
// asks for its other paid versions' prices, and its Access row reads the
// version picked. Show, Hide, a lookup, a draw and a page without a key ask
// nothing.
import { act, checker, mountTab, sharedModule, startTab } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_civitai_browser.py');
// The paid switch is hidden since 0.92.10, and a hidden switch is Show: shown here, its code is checked as before.
document.getElementById('cb_paid_switch').hidden = false;
const { check, waitFor, done } = checker();

const PAID = { permanent: true, ends_at: null };
const EARLY = { permanent: false, ends_at: '2099-12-16T02:42:06.804Z' };
const version = (id, access, baseModel = 'SDXL 1.0') => ({
    id, name: `v${id}`, baseModel, images: [], files: [{ id: id * 10, name: `f${id}.safetensors`, primary: true }],
    paid_access: access ? { ...access } : null });
const model = (id, versions) => ({ id, name: `M${id}`, type: 'LORA', stats: {}, creator: {}, modelVersions: versions });
// Five cards: Paid, Early Access, on sale, one Civitai answers no longer
// paid, and one whose answer holds no download price.
const ONLY_PAGE = () => [model(1, [version(10, PAID), version(11, PAID), version(12, EARLY)]),
                         model(2, [version(20, EARLY)]),
                         model(3, [version(30, PAID)]),
                         model(4, [version(40, EARLY)]),
                         model(5, [version(50, PAID)])];
const PRICE = (price, extra = {}) => ({ paid: true, price, ends_at: null, generation: null, blue_buzz: false,
                                         list_price: null, sale_percent: null, sale_ends_at: null, ...extra });
let prices = {
    10: PRICE(7000, { generation: { free: true, price: null, tries: null } }),
    11: PRICE(300, { generation: { free: false, price: 100, tries: 3 } }),
    12: PRICE(150),
    20: PRICE(200, { ends_at: EARLY.ends_at, generation: { free: false, price: null, tries: 1 }, blue_buzz: true }),
    30: PRICE(600, { list_price: 800, sale_percent: 25, sale_ends_at: '2099-12-20T00:00:00.000Z' }),
    40: { paid: false },
    50: PRICE(null, { generation: { free: false, price: 50, tries: 1 } }),
};
let keyOn = true;
let page = ONLY_PAGE;
let streamHold = null;       // a promise the stream's next line waits for, after its first card
let priceHold = null;        // a promise the next price answer waits for
let priceFails = false;
const priceAsks = [];
const streams = [];
globalThis.fetch = async (url) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, json: async () => body });
    if (href.includes('/ui-options')) return reply({ success: true, has_api_key: keyOn });
    if (href.includes('/saved-search')) return reply({ success: true, filters: null });
    if (href.includes('/civitai/prices')) {
        const asked = new URL(href, 'http://webui').searchParams.get('versions').split(',').map(Number);
        priceAsks.push(asked);
        const hold = priceHold;
        if (hold) await hold;
        if (priceFails) return reply({ success: false, error: 'Civitai is down' });
        if (!keyOn) return reply({ success: true, no_key: true, prices: {} });
        return reply({ success: true, no_key: false,
                       prices: Object.fromEntries(asked.filter((v) => prices[v]).map((v) => [v, prices[v]])) });
    }
    if (href.includes('/civitai/owned')) return reply({ success: true, models: {}, versions: {} });
    if (href.includes('/civitai/download/progress')) return reply({ success: true, downloads: [] });
    if (href.includes('/civitai/models/stream')) {
        streams.push(href);
        const lines = [{ type: 'meta', pageSize: 20 }, ...page().map((m) => ({ type: 'model', model: m })),
                       { type: 'done', nextCursor: null, filterStats: null }]
            .map((line) => new TextEncoder().encode(JSON.stringify(line) + '\n'));
        const hold = streamHold;
        let read = 0;
        return { ok: true, body: { getReader: () => ({
            read: async () => {
                if (hold && read === 2) await hold;
                read += 1;
                return lines.length ? { done: false, value: lines.shift() } : { done: true };
            },
            cancel: async () => {},
        }) } };
    }
    if (href.includes('/civitai/models/random')) {
        const lines = [{ type: 'meta', pageSize: 20 }, { type: 'done', models: ONLY_PAGE(), draw: { total: 9, asked: 9, requests: 1 } }]
            .map((line) => new TextEncoder().encode(JSON.stringify(line) + '\n'));
        return { ok: true, body: { getReader: () => ({
            read: async () => (lines.length ? { done: false, value: lines.shift() } : { done: true }),
            cancel: async () => {},
        }) } };
    }
    const single = href.match(/\/civitai\/models\/(\d+)/);
    if (single) return reply({ success: true, model: ONLY_PAGE().find((m) => m.id === Number(single[1])) });
    if (href.includes('/model-manager/civitai/models')) {
        return reply({ success: true, nextCursor: null, pageSize: 20, models: ONLY_PAGE() });
    }
    if (href.includes('/versions/') || href.includes('/images')) {
        return reply({ success: true, images: [], page: { number: 1, size: 20, count: 0, shown: 0, more: false } });
    }
    return reply({ success: true });
};

await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));
// Dates as the page writes them, in this machine's zone.
const { formatDay } = await sharedModule('core.mjs');

const $ = (id) => document.getElementById(id);
const status = () => $('cb_status').textContent;
const cards = () => Array.from(document.querySelectorAll('#cb_grid .model-card'));
const badge = (i) => cards()[i]?.querySelector('.cb-paid-badge');
const badgeWords = () => cards().map((c) => c.querySelector('.cb-paid-badge')?.textContent.replace(/\s+/g, ' ').trim() || '');
const settle = () => new Promise((resolve) => setTimeout(resolve, 60));
const accessCell = () => document.querySelector('#cb_details .cb-paid-cell');
const pressPart = (part) => { $(`cb_paid_${part}`).checked = true; };

let searches = 0;
async function search() {
    searches += 1;
    $('cb_status').textContent = '';
    act('civitaiBrowser.search');
    await waitFor(`search ${searches} to finish`, () => status().startsWith('Showing'));
}

// ------------------------------------------------------- the cards' prices
pressPart('only');
let releaseStream;
streamHold = new Promise((resolve) => { releaseStream = resolve; });
$('cb_status').textContent = '';
act('civitaiBrowser.search');
await waitFor('the first card', () => cards().length === 1);
act('civitaiBrowser.openModel', { index: 0 });
await waitFor('the first card opened', () => accessCell());
const detailAsks = priceAsks.length;
check('a card opened while the page fills: its paid versions asked, the card\'s own among them',
      priceAsks.slice(-1), [[10, 11, 12]]);
streamHold = null;
releaseStream();
await waitFor('the last card, and the prices asked', () => status().startsWith('Showing') && priceAsks.length > detailAsks);
check('once the last card is in: one ask, for the versions the cards stand for not yet priced',
      priceAsks.slice(detailAsks), [[20, 30, 40, 50]]);
await waitFor('the prices drawn', () => badgeWords()[1].includes('Buzz'));
check('each badge says its price; no longer paid, no badge; no download price, the word alone',
      badgeWords(), ['Paid · 7,000 Buzz', 'Early Access · 200 Buzz', 'Paid · 600 Buzz 800', '', 'Paid']);
check('a sale: the price now, the list price struck through after it',
      [badge(2)?.querySelector('s.cb-list-price')?.textContent, badge(2)?.firstChild?.textContent.trim()],
      ['800', 'Paid · 600 Buzz']);
check('its tooltip: the percent off and the sale\'s end', badge(2)?.title,
      `Paid. On sale, 25% off from 800 Buzz, until ${formatDay('2099-12-20T00:00:00.000Z')}.`);
check('a free try alone: said so in the tooltip, and blue Buzz', badge(1)?.title,
      `Early Access until ${formatDay(EARLY.ends_at)}. Generating on Civitai: 1 free try. Blue Buzz accepted.`);
check('the card opened during the stream is still marked after the whole redraw',
      cards().map((c) => c.classList.contains('selected')), [true, false, false, false, false]);
check('nothing said of prices: every one was answered', status().includes('Prices'), false);

// ------------------------------------------------------- the details' Access row
check('the open model\'s Access row: its version\'s price and generating free',
      accessCell()?.textContent.replace(/\s+/g, ' ').trim(), 'Paid · 7,000 Buzz · generating free');
act('civitaiBrowser.selectVersion', { index: 1 });
await settle();
check('another pill pressed: that version\'s price', accessCell()?.textContent.replace(/\s+/g, ' ').trim(),
      'Paid · 300 Buzz · generating 100 Buzz');
check('its tooltip: generating\'s price after its free tries', accessCell()?.title,
      'Paid. Generating on Civitai costs 100 Buzz, after 3 free tries.');
let before = priceAsks.length;
act('civitaiBrowser.openModel', { index: 3 });
await settle();
check('a card answered no longer paid opens with no Access row, and nothing asked', [accessCell(), priceAsks.length - before],
      [null, 0]);

// Handed owned: true, as the server sent it before #474: nothing says
// whether the account bought a version, and the row says no "bought".
page = () => { const p = ONLY_PAGE(); p[2].modelVersions[0].paid_access.owned = true; return p; };
before = priceAsks.length;
await search();
await waitFor('the prices', () => priceAsks.length > before);
act('civitaiBrowser.openModel', { index: 2 });
await waitFor('the bought one\'s row', () => accessCell()?.textContent.includes('Buzz'));
check('474. handed owned: true, the row says no "bought"', accessCell()?.textContent.replace(/\s+/g, ' ').trim(),
      'Paid · 600 Buzz 800');
page = ONLY_PAGE;

// Another model opened before the first's answer: the late answer draws nothing in its panel.
let releasePrices;
priceHold = new Promise((resolve) => { releasePrices = resolve; });
before = priceAsks.length;
prices = { ...prices, 11: PRICE(999) };
await search();
priceHold = null;
releasePrices();
await settle();
let releaseDetail;
priceHold = new Promise((resolve) => { releaseDetail = resolve; });
before = priceAsks.length;
act('civitaiBrowser.openModel', { index: 0 });
await waitFor('the first model\'s ask', () => priceAsks.length > before);
act('civitaiBrowser.openModel', { index: 1 });
await settle();
priceHold = null;
releaseDetail();
await settle();
check('the first model\'s late answer: the second model\'s panel stays its own',
      accessCell()?.textContent.replace(/\s+/g, ' ').trim(), 'Early Access until '
      + `${formatDay(EARLY.ends_at)} · 200 Buzz · 1 free try generating`);
prices = { ...prices, 11: PRICE(300, { generation: { free: false, price: 100, tries: 3 } }) };

// ------------------------------------------------------- answers late or failing
priceHold = new Promise((resolve) => { releasePrices = resolve; });
before = priceAsks.length;
await search();
await waitFor('the held ask', () => priceAsks.length > before);
pressPart('hide');
await search();
priceHold = null;
releasePrices();
await settle();
check('a newer search before the prices answered: the late answer, every price in it, draws nothing, says nothing',
      [badgeWords().some((w) => w.includes('Buzz')), status().includes('Prices')], [false, false]);
pressPart('only');
priceHold = new Promise((resolve) => { releasePrices = resolve; });
before = priceAsks.length;
await search();
await waitFor('the second held ask', () => priceAsks.length > before);
pressPart('hide');
priceFails = true;
await search();
priceHold = null;
releasePrices();
await settle();
check('and a late answer that failed says nothing of it on the newer search\'s line',
      status().includes('Prices'), false);
priceFails = false;

priceFails = true;
pressPart('only');
before = priceAsks.length;
await search();
await waitFor('the failed ask', () => priceAsks.length > before);
await waitFor('the line to say so', () => status().includes('Prices'));
check('the request fails: the cards as drawn, the status line says so',
      [badgeWords(), status().endsWith('Prices could not be read from Civitai.')],
      [['Paid', 'Early Access', 'Paid', 'Early Access', 'Paid'], true]);
priceFails = false;
// A card's price that came with its model's details, the page's own ask
// having failed: the card is drawn again too.
before = priceAsks.length;
act('civitaiBrowser.openModel', { index: 1 });
await waitFor('the details\' ask', () => priceAsks.length > before);
await waitFor('the card drawn again', () => badgeWords()[1].includes('Buzz'));
check('a model opened after the page\'s ask failed: its card gets the price its details asked',
      badgeWords()[1], 'Early Access · 200 Buzz');

// The page's ask prices the version of a card whose details' ask failed: the open details are drawn again.
priceFails = true;
streamHold = new Promise((resolve) => { releaseStream = resolve; });
$('cb_status').textContent = '';
act('civitaiBrowser.search');
await waitFor('the first card again', () => cards().length === 1);
before = priceAsks.length;
act('civitaiBrowser.openModel', { index: 0 });
await waitFor('the failed details\' ask', () => priceAsks.length > before);
await settle();
priceFails = false;
streamHold = null;
releaseStream();
await waitFor('the page\'s ask', () => priceAsks.length > before + 1);
await waitFor('the row priced', () => accessCell()?.textContent.includes('Buzz'));
check('the details\' ask failed, the page\'s priced the card: the open row shows it',
      accessCell()?.textContent.replace(/\s+/g, ' ').trim(), 'Paid · 7,000 Buzz · generating free');

// ------------------------------------------------------- what asks nothing
pressPart('show');
before = priceAsks.length;
await search();
act('civitaiBrowser.openModel', { index: 0 });
await settle();
check('Show: no price asked, for the cards or the opened model; its row as before',
      [priceAsks.length - before, accessCell()?.textContent.trim()], [0, 'Paid']);
pressPart('hide');
before = priceAsks.length;
await search();
await settle();
check('Hide: none asked', priceAsks.length - before, 0);

page = () => [];
pressPart('only');
before = priceAsks.length;
await search();
await settle();
check('a page under Only with no cards: none asked', priceAsks.length - before, 0);
page = ONLY_PAGE;

before = priceAsks.length;
$('cb_search').value = 'model:1';
act('civitaiBrowser.search');
await waitFor('the lookup, its model open', () => cards().length === 1 && accessCell());
await settle();
$('cb_search').value = '';
check('a lookup, its model opened: none asked', priceAsks.length - before, 0);

$('cb_lucky').checked = true;
$('cb_lucky').dispatchEvent(new window.Event('change', { bubbles: true }));
before = priceAsks.length;
act('civitaiBrowser.search');
await waitFor('the draw', () => status().startsWith('Drew') && cards().length === 5);
act('civitaiBrowser.openModel', { index: 0 });
await settle();
check('a draw, its model opened: none asked', priceAsks.length - before, 0);
$('cb_lucky').checked = false;
$('cb_lucky').dispatchEvent(new window.Event('change', { bubbles: true }));

keyOn = false;
window.dispatchEvent(new window.CustomEvent('mm-settings-saved', { detail: { changed: [] } }));
await settle();
before = priceAsks.length;
await search();
await settle();
act('civitaiBrowser.openModel', { index: 0 });
await settle();
check('under Only without a key: none asked, for the cards or an opened model; nothing said',
      [priceAsks.length - before, status().includes('Prices')], [0, false]);

// ------------------------------------------------------- the shared card
// The Model Manager's cards pass text, which is still escaped; markup goes
// only where a caller hands `html`.
const { renderModelCard } = await sharedModule('grid.mjs');
const drawn = renderModelCard({ index: 0, action: 'x.y', name: 'n', media: {},
                                overlays: [{ cls: 'mm-owned-badge', text: '<b>Owned</b>' }] });
check('a text overlay is escaped as before', drawn.includes('&lt;b&gt;Owned&lt;/b&gt;') && !drawn.includes('<b>'), true);

done();
