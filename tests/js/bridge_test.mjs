// Jumping from one tab to the other, through the real modules.
//
// The Civitai Browser could only ever be asked to *search*, so "show me this
// exact model" had nowhere to go. It now reads model:<id>, the same shape the
// Model Manager's search takes, and answers it from the model endpoint rather
// than from a text search - Civitai has no way to search for a known id.
//
// The risk here is the routing: a targeted query that quietly falls through to
// the ordinary search looks like it works and returns the wrong models. So
// this checks which endpoint was asked, not just what came back.
import { readFileSync } from 'fs';
import { parseHTML } from 'linkedom';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { act, browserGalleryAnswer, checker, forgeRefreshButtons, startTab, tabMarkup, tick, openTab, sharedModule } from './harness.mjs';

const ROOT = process.env.MM_ROOT
    ? process.env.MM_ROOT.replace(/\\/g, '/')
    : resolve(dirname(fileURLToPath(import.meta.url)), '..', '..').replace(/\\/g, '/');

// The shipped markup, not a replica of it.
const { window } = parseHTML(`<!doctype html><html><body>${tabMarkup('model_manager/ui/tab_civitai_browser.py')}</body></html>`);

globalThis.window = window;
globalThis.document = window.document;
// The page first: the registry listens to it when it loads.
const { call, ready } = await import(`file:///${ROOT}/javascript/shared/calls.mjs`);
globalThis.location = { origin: 'http://localhost:7860' };
window.location = globalThis.location;
globalThis.URL = URL;
globalThis.Event = window.Event;
globalThis.MouseEvent = window.MouseEvent ?? window.Event;
globalThis.CustomEvent = window.CustomEvent;
globalThis.DOMParser = window.DOMParser;   // descriptions are sanitized with it
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
globalThis.gradioApp = () => window.document;
globalThis.onUiLoaded = (cb) => cb();
globalThis.onAfterUiUpdate = () => {};
globalThis.onUiUpdate = () => {};
globalThis.opts = {};
globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
window.scrollTo = () => {};
// At the top, as a browser's page starts - the harness's mountTab does the
// same (#271), and this suite builds its own window (#272). With no position,
// each gallery switch worked out NaN for its scroll to the top, and waited
// out TIMING.scrollSettle for one that never came.
window.scrollY = 0;
window.pageYOffset = 0;
window.requestAnimationFrame = (cb) => setTimeout(cb, 0);
globalThis.requestAnimationFrame = window.requestAnimationFrame;
window.localStorage = {
    _d: {}, getItem(k) { return this._d[k] ?? null; },
    setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; },
};
globalThis.localStorage = window.localStorage;

// linkedom leaves these as plain properties, so the module's reads of
// select.value and input.checked never see what it set.
const selectProto = Object.getPrototypeOf(window.document.createElement('select'));
Object.defineProperty(selectProto, 'value', {
    configurable: true,
    get() {
        const chosen = Array.from(this.options).find((o) => o.hasAttribute('selected'));
        return chosen ? chosen.value : (this.options[0] ? this.options[0].value : '');
    },
    set(v) {
        Array.from(this.options).forEach((o) => {
            if (o.value === String(v)) o.setAttribute('selected', '');
            else o.removeAttribute('selected');
        });
    },
});
const inputProto = Object.getPrototypeOf(window.document.createElement('input'));
Object.defineProperty(inputProto, 'checked', {
    configurable: true,
    get() { return this.hasAttribute('checked'); },
    set(on) { if (on) this.setAttribute('checked', ''); else this.removeAttribute('checked'); },
});

// --- Civitai, as far as the browser is concerned ----------------------------
const asked = [];

function remoteModel(id) {
    return {
        id, name: `Remote ${id}`, type: 'LORA', description: '<p>d</p>',
        tags: ['t'], nsfw: false, nsfwLevel: 1, stats: { downloadCount: 5 },
        creator: { username: 'someone' },
        owned_locally: false, owned_versions: [],
        modelVersions: [{
            id: id * 2, name: 'v1', baseModel: 'SDXL 1.0', images: [],
            paid_access: null, owned_locally: false,
            files: [{ id: 1, name: 'm.safetensors', primary: true, sizeKB: 1024 }],
        }],
    };
}

// The images a version's gallery answers with. Empty until the last check,
// which needs something for the prompt filter to act on.
let galleryImages = [];

// A lookup by a list of ids (#456): what each asked for, and an answer as the
// server's, streamed - a status line, then the answer. Version 9002 is model
// 555's older one; any other even version is model v / 2's only one. Model
// 404404 and version 40404 are ones Civitai has no record of; version 90909
// one it could not be asked about. A promise in holdLookup holds the next
// answer after its status line, until it settles.
const lookups = [];
let holdLookup = null;
function byIdAnswer(form) {
    const ids = (key) => (form.get(key) || '').split(',').filter(Boolean).map(Number);
    lookups.push({ models: ids('models'), versions: ids('versions') });
    const missing = { models: [], versions: [] };
    const unasked = { models: [], versions: [] };
    const order = [];
    const opens = {};
    for (const id of ids('models')) {
        if (id === 404404) missing.models.push(id);
        else if (!order.includes(id)) order.push(id);
    }
    if (ids('versions').includes(13)) {
        return { ok: true, status: 200, headers: { get: () => 'application/json' },
                 json: async () => ({ success: false, error: 'Civitai is down' }) };
    }
    for (const id of ids('versions')) {
        if (id === 40404 || id >= 50000000) { missing.versions.push(id); continue; }
        if (id === 90909) { unasked.versions.push(id); continue; }
        // 31337: a version Civitai says is 555's, which 555's own list no longer holds.
        const holder = id === 9002 || id === 31337 ? 555 : id / 2;
        if (!order.includes(holder)) order.push(holder);
        if (!(String(holder) in opens)) opens[String(holder)] = id;
    }
    const models = order.map((id) => {
        const model = remoteModel(id);
        if (id === 555) model.modelVersions.push({ ...model.modelVersions[0], id: 9002, name: 'older' });
        return model;
    });
    const lines = [{ type: 'status', text: `Asking Civitai which models hold ${ids('versions').length} versions`, wait: null },
                   { type: 'result', result: { success: true, models, opens, missing, unasked } }]
        .map((line) => new TextEncoder().encode(JSON.stringify(line) + '\n'));
    const held = holdLookup;
    holdLookup = null;
    let sent = 0;
    return { ok: true, status: 200, headers: { get: () => 'application/x-ndjson' }, body: { getReader: () => ({
        read: async () => {
            if (sent === 1 && held) await held;
            return sent < lines.length ? { done: false, value: lines[sent++] } : { done: true };
        },
        cancel: async () => {},
    }) } };
}

globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    asked.push(href);
    // Before the search's branch, which would answer it as a search.
    if (href.includes('/model-manager/civitai/models/by-id')) return byIdAnswer(new URLSearchParams(init.body || ''));
    if (href.includes('/model-manager/civitai/models/404404')) {
        return { ok: true, json: async () => ({ success: false, error: 'Model not found' }) };
    }
    const single = href.match(/\/model-manager\/civitai\/models\/(\d+)/);
    if (single) {
        const model = remoteModel(Number(single[1]));
        // Model 555 has an older version as well, for the version: checks.
        if (model.id === 555) {
            model.modelVersions.push({ ...model.modelVersions[0], id: 9002, name: 'older' });
        }
        return { ok: true, json: async () => ({ success: true, model }) };
    }
    if (href.includes('/model-manager/civitai/models')) {
        // A search for "five hundred" lists model 555, both its versions.
        const five = remoteModel(555);
        five.modelVersions.push({ ...five.modelVersions[0], id: 9002, name: 'older' });
        return { ok: true, json: async () => ({
            success: true, models: href.includes('five') ? [five] : [remoteModel(1), remoteModel(2)],
            nextCursor: null, pageSize: 10, cardWidth: 200, cardHeight: 280,
        }) };
    }
    if (href.includes('/versions/') || href.includes('/images')) {
        // Stamped as the server stamps every image it sends (nsfw.stamp_levels());
        // none of these prompts uses a filter word, so the stamp is the rating.
        const images = galleryImages.map((i) => ({ ...i, mm_level: i.browsingLevel, mm_level_from_prompt: false }));
        return { ok: true, json: async () => browserGalleryAnswer(href, images) };
    }
    return { ok: true, json: async () => ({ success: true }) };
};

// --- run --------------------------------------------------------------------
// Each step waits for what it is waiting on, not a fixed time (#272).
const { check, waitFor, done } = checker();
const $ = (id) => window.document.getElementById(id);
const singleLookups = () => asked.filter((u) => /\/civitai\/models\/\d+/.test(u));
const searches = () => asked.filter((u) => /\/civitai\/models\?/.test(u));
// A press of Search answers before the search does. Asked is not answered:
// a search still loading makes the next press do nothing. The status line
// says Searching... before the request and Showing once the cards are drawn,
// and `asked` is emptied before each press, so the two together are this one.
const searchAnswered = () => searches().length > 0 && /^Showing \d+ models/.test($('cb_status').textContent);
// An opened model's gallery comes after openTab has answered: its switches
// wait on the settings, and a switch pressed before then is undone when they
// come. Its first image, by url: the gallery before had cards too, cleared
// only because the page empties it as a model opens.
const galleryDrawn = (url) => Boolean(document.querySelector(`#cb_images [data-original="${url}"]`));

// The page's waits and polls, shortened: the fake server answers at once,
// and the same order of events happens ten times faster. See TIMING.
window.mmTiming = { poll: 100, presetSettle: 60, presetQuiet: 40, presetMax: 3000, estimate: 10,
                    scrollSettle: 20 };
// Forge's refresh buttons (#193): the checkpoint and VAE / text encoder
// lists', and the extra networks' hidden one - LoRAs, embeddings.
// Pressed one at a time, each waited for (#321): the stand-in answers as Forge does.
const refreshed = forgeRefreshButtons(document, window);
await startTab('civitaiBrowser');
window.document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));

check('the tab is there for the others, through the loading module (#184)',
      (await sharedModule('loading.mjs')).available('civitaiBrowser'), true);

// ------------------------------------------------------- a targeted lookup
// openTab answers once the entry has, and showModel awaits the lookup: its
// request, the grid and the status line are done by then. What the model
// opened asks for after - its gallery, what the library holds - nothing here
// reads, and a newer model or search drops it.
asked.length = 0;
await openTab('civitaiBrowser', 'showModel', 'model:12345');

check('the query lands in the search box', $('cb_search').value, 'model:12345');
check('it goes to the model endpoint', singleLookups().length, 1);
check('naming the model asked for',
      (singleLookups()[0] || '').includes('/civitai/models/12345'), true);
check('and never to the search endpoint', searches().length, 0);
check('one card is shown',
      $('cb_grid').querySelectorAll('.model-card').length, 1);

// ----------------------------------------------------- an ordinary search
asked.length = 0;
$('cb_search').value = 'anime';
await act('civitaiBrowser.search');
await waitFor('the search for "anime" answered', searchAnswered);

check('a plain query searches', searches().length >= 1, true);
check('and asks for no model by id', singleLookups().length, 0);
check('returning what Civitai listed',
      $('cb_grid').querySelectorAll('.model-card').length, 2);

// ------------------------------------------------ what is not a lookup
for (const query of ['model:', 'model:abc', 'a model:12', '12345', 'version:1, ,2']) {
    asked.length = 0;
    $('cb_search').value = query;
    await act('civitaiBrowser.search');
    await waitFor(`the search for "${query}" answered`, searchAnswered);
    check(`"${query}" is a search, not a lookup`, singleLookups().length, 0);
}

// Whitespace and case are the shapes a person types.
for (const query of ['model: 77', ' MODEL:77 ']) {
    asked.length = 0;
    await openTab('civitaiBrowser', 'showModel', query);
    check(`"${query}" is still a lookup`, singleLookups().length, 1);
}

// ------------------------------------------------ a version, named as well
// The Model Manager's "Show in Civitai Browser" sends the version it was
// showing; it used to send the model alone, and the newest version opened.
const shownPill = () => $('cb_details').querySelector('.mm-version-pill.active')?.textContent.trim();
await openTab('civitaiBrowser', 'showModel', 'model:555 version:9002');
check('"model:555 version:9002" opens that model on that version',
      [$('cb_search').value, shownPill()], ['model:555 version:9002', 'older']);
await openTab('civitaiBrowser', 'showModel', 'model:555 version:31337');
check('a version Civitai no longer has: the newest, and a word saying so',
      [shownPill(), $('cb_status').textContent.includes('Version 31337 is no longer on Civitai')], ['v1', true]);
asked.length = 0;
$('cb_search').value = 'model:555 version:';
await act('civitaiBrowser.search');
await waitFor('the search for "model:555 version:" answered', searchAnswered);
check('"model:555 version:" is a search, not a lookup', singleLookups().length, 0);
check('and nothing above went to the lookup by a list', lookups.length, 0);

// ------------------------------------------------ a lookup by a list (#456)
// model: and version: with a list, or version: alone: the models fetched by
// id on the server, one page, a card reached through a version opening on it.
const lookupAnswered = (n) => () => lookups.length === n && /^Showing \d+ models?\./.test($('cb_status').textContent);
const cardsShown = () => $('cb_grid').querySelectorAll('.model-card').length;
// The page hides the details (display: none), and leaves their markup.
const detailsOpen = () => $('cb_details').style.display !== 'none' && Boolean($('cb_details').querySelector('.mm-version-pill, .cb-detail-header, h2, h3'));
const press = (element) => element.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));

await openTab('civitaiBrowser', 'showModel', 'model:12345');     // details open, for the next to close
asked.length = 0;
$('cb_search').value = 'model:1,2';
await act('civitaiBrowser.search');
await waitFor('the lookup of model:1,2', lookupAnswered(1));
check('456. model:1,2 asks the lookup by a list once, with both, and never the search or a single lookup',
      [lookups[0], searches().length, singleLookups().length], [{ models: [1, 2], versions: [] }, 0, 0]);
check('456. two cards, no details open, and the count', [cardsShown(), detailsOpen(), $('cb_status').textContent],
      [2, false, 'Showing 2 models.']);

await openTab('civitaiBrowser', 'showModel', 'version:9002');
await waitFor('the lookup of version:9002', lookupAnswered(2));
check('456. version:9002 alone: one card, its details open on that version, and the count',
      [cardsShown(), shownPill(), $('cb_status').textContent], [1, 'older', 'Showing 1 model.']);

for (const [query, want] of [['version:9002 model:555', { models: [555], versions: [9002] }],
                             ['model: 1, 2', { models: [1, 2], versions: [] }]]) {
    const before = lookups.length;
    $('cb_search').value = query;
    await act('civitaiBrowser.search');
    await waitFor(`the lookup of "${query}"`, lookupAnswered(before + 1));
    check(`456. "${query}" goes to the lookup by a list`, lookups[before], want);
}

$('cb_search').value = 'version:9002, 2';
await act('civitaiBrowser.search');
await waitFor('the lookup of two versions', lookupAnswered(lookups.length));
await waitFor('two cards', () => cardsShown() === 2);
press(document.querySelectorAll('#cb_grid .model-card')[0]);
await waitFor('model 555 opened', detailsOpen);
check('456. a card reached through version:9002 opens on it', shownPill(), 'older');
press(document.querySelectorAll('#cb_grid .model-card')[1]);
await waitFor('model 1 opened', () => $('cb_details').textContent.includes('Remote 1'));
check('456. and the other card opens its own model', $('cb_details').textContent.includes('Remote 1'), true);
tick('civitaiBrowser.selecting', true);
press(document.querySelector('#cb_grid .model-card .cb-view-btn'));
await waitFor('model 555 viewed', () => shownPill() === 'older');
check('456. View while selecting opens it on the version named too', shownPill(), 'older');
tick('civitaiBrowser.selecting', false);
asked.length = 0;
$('cb_search').value = 'five hundred';
await act('civitaiBrowser.search');
await waitFor('the search for "five hundred" answered', () => searches().length > 0 && /^Showing 1 model/.test($('cb_status').textContent));
press(document.querySelectorAll('#cb_grid .model-card')[0]);
await waitFor('model 555 opened from a search', () => shownPill() === 'v1');
check('456. after a plain search, the same model\'s card opens on its first', shownPill(), 'v1');

$('cb_search').value = 'model:404404 version:40404,90909,2';
await act('civitaiBrowser.search');
await waitFor('the lookup with ids not found', lookupAnswered(lookups.length));
const twelve = Array.from({ length: 12 }, (_, i) => 50000001 + i);
$('cb_search').value = 'version:2,' + twelve.join(',');
await act('civitaiBrowser.search');
await waitFor('the lookup with twelve not found', () => $('cb_status').textContent.includes('and 2 more'));
check('456. twelve not found: the first ten named, then how many more',
      $('cb_status').textContent,
      `Showing 1 model. Civitai has no versions ${twelve.slice(0, 10).join(', ')} and 2 more.`);
$('cb_search').value = 'model:404404 version:40404,90909,2';
await act('civitaiBrowser.search');
await waitFor('the lookup with ids not found again', lookupAnswered(lookups.length));
check('456. ids not found, and ids not asked: the status line names each',
      $('cb_status').textContent,
      'Showing 1 model. Civitai has no model 404404 or version 40404. '
      + 'Could not ask Civitai about version 90909; search again to try again.');

let release;
holdLookup = new Promise((settle) => { release = settle; });
$('cb_search').value = 'version:2,4';
act('civitaiBrowser.search');
await waitFor('the lookup\'s status line', () => $('cb_status').textContent === 'Asking Civitai which models hold 2 versions');
check('456. while the lookup waits, the status line says what it waits on', $('cb_status').textContent,
      'Asking Civitai which models hold 2 versions');
const lookupsWhileHeld = lookups.length;
await act('civitaiBrowser.search');
check('456. and Search pressed meanwhile asks nothing more', lookups.length, lookupsWhileHeld);
release();
await waitFor('the held lookup answered', () => $('cb_status').textContent === 'Showing 2 models.');
check('456. then the count', $('cb_status').textContent, 'Showing 2 models.');

await openTab('civitaiBrowser', 'showModel', 'version:31337');
await waitFor('the lookup of a version 555 no longer lists', () => /^Showing 1 model\./.test($('cb_status').textContent));
check('456. a version the model no longer lists: the newest opens, and the status line says so',
      [shownPill(), $('cb_status').textContent],
      ['v1', "Showing 1 model. Version 31337 is no longer among model 555's versions on Civitai; showing the newest."]);

$('cb_search').value = 'version:13';
await act('civitaiBrowser.search');
await waitFor('the failed lookup', () => $('cb_status').textContent.startsWith('Could not look these up'));
check('456. a lookup that fails: no cards from before, no details, and the server\'s words',
      [cardsShown(), detailsOpen(), $('cb_status').textContent],
      [0, false, 'Could not look these up on Civitai: Civitai is down']);

// ------------------------------------------------------- a model that is gone
asked.length = 0;
await openTab('civitaiBrowser', 'showModel', 'model:404404');
check('a model Civitai no longer has shows nothing',
      $('cb_grid').querySelectorAll('.model-card').length, 0);
check('and says so rather than failing silently',
      $('cb_status').textContent.includes('404404'), true);

// ------------------------------------------ the prompt filter, in a gallery
// The prompt check a gallery filtered with once moved into the shared module
// and this tab's import of it was never added, so with "Only with usable
// prompts" ticked every gallery render threw ReferenceError. (The server
// filters now.) The module checker looks at calls, and this is
// a function passed by name to filter(), which is why it got through.
galleryImages = [
    { id: 11, url: 'https://example.invalid/11.jpeg', browsingLevel: 1,
      meta: { prompt: 'a prompt long enough', steps: 20, sampler: 'Euler', cfgScale: 7 } },
    { id: 12, url: 'https://example.invalid/12.jpeg', browsingLevel: 1, meta: null },
];
await openTab('civitaiBrowser', 'showModel', 'model:12345');
await waitFor('the gallery with the prompt filter', () => galleryDrawn(galleryImages[0].url));
$('cb_require_prompt').checked = true;
let renderError = null;
try {
    // The gallery again, as a switch reloads it: the NSFW one, not drawn - every image is PG.
    await call('civitaiBrowser.nsfwMode', {}, { value: 'all' });
} catch (e) {
    renderError = e.message;
}
check('the prompt filter can render a gallery', renderError, null);
check('keeping only the image with a prompt to reuse',
      $('cb_images').querySelectorAll('.mm-image-card').length, 1);

// One banner, one sentence, a switch per filter on its right. The prompt
// switch is a per-model override that leaves the search's own filter alone.
const banners = () => document.querySelectorAll('#cb_images .cb-nsfw-warning');
const sentence = () => (banners()[0]?.querySelector('span')?.textContent || '').trim();
const switchLabel = (id) => (document.querySelector(`#cb_images .cb-nsfw-warning #${id}`)
    ?.closest('label')?.textContent || '').replace(/\s+/g, ' ').trim() || null;
const PROMPT = 'cb_show_promptless_images';
const NSFW = 'cb_show_all_images';
// The NSFW switch's three buttons (#363), each one's words; null where it is not drawn.
const buttons = () => {
    const bar = document.querySelector(`#cb_images .cb-nsfw-warning #${NSFW}`);
    return bar ? [...bar.querySelectorAll('.mm-settings-seg-option')].map((b) => b.textContent.replace(/\s+/g, ' ').trim())
        : null;
};

check('the banner carries the prompt switch', switchLabel(PROMPT), 'Show unusable prompts (1)');
check('and its sentence says what the prompt filter hides', sentence(),
      '2 images loaded · 1 match the filters (1 shown) · 1 hidden due to unusable prompt');

await tick('civitaiBrowser.showPromptless', true);
check('ticking it shows the images without a prompt',
      $('cb_images').querySelectorAll('.mm-image-card').length, 2);
check('and the switch is still there to turn back, saying how many it shows',
      switchLabel(PROMPT), 'Show unusable prompts (1)');
check('with nothing hidden the sentence says so', sentence(), '2 images loaded · 2 match the filters (2 shown)');
check("without touching the search's own filter", $('cb_require_prompt').checked, true);

await tick('civitaiBrowser.showPromptless', false);
check('unticking hides them again',
      $('cb_images').querySelectorAll('.mm-image-card').length, 1);

// --------------------------------------------- the NSFW switch, in the banner
// It sits on the right of the banner, as in the Model Manager, rather than in
// the list's header. The banner is up whenever something is hidden and stays
// up while everything is shown, so the switch can always be turned back.
galleryImages = [
    { id: 21, url: 'https://example.invalid/21.jpeg', browsingLevel: 1,
      meta: { prompt: 'a prompt long enough', steps: 20, sampler: 'Euler', cfgScale: 7 } },
    { id: 22, url: 'https://example.invalid/22.jpeg', browsingLevel: 8,
      meta: { prompt: 'a prompt long enough', steps: 20, sampler: 'Euler', cfgScale: 7 } },
];
await openTab('civitaiBrowser', 'showModel', 'model:12345');
await waitFor('the gallery with an NSFW image', () => galleryDrawn(galleryImages[0].url));
const switchIn = (where) => document.querySelectorAll(`${where} #cb_show_all_images`).length;

await tick('civitaiBrowser.nsfwMode', true, { mode: 'safe' });
check('the NSFW switch sits in the banner', switchIn('.cb-nsfw-warning'), 1);
check('not in the list header', switchIn('.mm-images-header'), 0);
check('and there is one of it, though the sentence repeats below the list',
      document.querySelectorAll('#cb_show_all_images').length, 1);
check('each button with its kind\'s number, All their sum', buttons(), ['Safe (1)', 'All (2)', 'NSFW (1)']);
check('which the sentence states too', sentence(),
      '2 images loaded · 1 match the filters (1 shown) · 1 hidden due to NSFW filter');

await tick('civitaiBrowser.nsfwMode', true, { mode: 'all' });
check('with everything shown the switch is still there to turn back',
      switchIn('.cb-nsfw-warning'), 1);
check('no number moved for the press', buttons(), ['Safe (1)', 'All (2)', 'NSFW (1)']);
check('and the sentence says nothing is hidden', sentence(), '2 images loaded · 2 match the filters (2 shown)');

// ------------------------------------------- what the numbers count
// One banner for both filters. The hidden figures and what is shown add up
// to the total, an image both would hide counted apart, "due to both" (#29).
// The NSFW switch states what it alone hides, which is what it shows once
// ticked; the prompt switch, every image with an unusable prompt. A switch
// that would show nothing is not offered: here the one NSFW image has no
// prompt either, so the NSFW switch appears only once prompts are shown.
galleryImages = [
    { id: 31, url: 'https://example.invalid/31.jpeg', browsingLevel: 1,
      meta: { prompt: 'a prompt long enough', steps: 20, sampler: 'Euler', cfgScale: 7 } },
    { id: 32, url: 'https://example.invalid/32.jpeg', browsingLevel: 1, meta: null },
    { id: 33, url: 'https://example.invalid/33.jpeg', browsingLevel: 8, meta: null },
];
await openTab('civitaiBrowser', 'showModel', 'model:12345');
await waitFor('the gallery both filters hide from', () => galleryDrawn(galleryImages[0].url));
$('cb_require_prompt').checked = true;
// NSFW hidden, as the switch says - which is not drawn: it would show nothing.
await call('civitaiBrowser.nsfwMode', {}, { value: 'safe' });

check('there is one banner at the top, not one per filter', banners().length, 1);
check('whose sentence adds up to the total, what both filters hide apart', sentence(),
      '3 images loaded · 1 match the filters (1 shown) · 1 hidden due to unusable prompt, 1 hidden due to both');
check('the prompt switch saying every unusable one; the NSFW one, which would show nothing, left out',
      [buttons(), switchLabel(PROMPT)], [null, 'Show unusable prompts (2)']);

await call('civitaiBrowser.nsfwMode', {}, { value: 'all' });
check('showing NSFW, its image without a prompt is the prompt filter\'s alone', sentence(),
      '3 images loaded · 1 match the filters (1 shown) · 2 hidden due to unusable prompt');
check('and the prompt switch has not moved',
      [buttons(), switchLabel(PROMPT)], [['Safe (1)', 'All (1)', 'NSFW (0)'], 'Show unusable prompts (2)']);

// Off Safe with nothing explicit, the bar stays: the way back (#363).
check('the NSFW switch is still drawn, to come back to Safe', buttons() !== null, true);
if (buttons()) await tick('civitaiBrowser.nsfwMode', true, { mode: 'safe' });
else await call('civitaiBrowser.nsfwMode', {}, { value: 'safe' });
await tick('civitaiBrowser.showPromptless', true);
check('showing prompts leaves only the NSFW clause', sentence(),
      '3 images loaded · 2 match the filters (2 shown) · 1 hidden due to NSFW filter');
check('and the NSFW switch appears, with what it would show',
      [buttons(), switchLabel(PROMPT)], [['Safe (2)', 'All (3)', 'NSFW (1)'], 'Show unusable prompts (2)']);
await tick('civitaiBrowser.showPromptless', false);

// ------------------------------------------ a download, finishing in place
// A finished download used to say Complete while the library sync that
// follows it was still hashing the file - 10 s for a 7 GB checkpoint - so
// "Show in Model Manager" arrived long after. The download now says
// finishing until the model is in the library, and Complete with it.
// A fresh copy each answer, as JSON from a server is: the tab compares each
// poll with the last, and a shared object would change under it.
const downloads = [];
// The list's polls, counted so a wait can see one come. A poll is a timer of
// the page's, and this stand-in answers it without one: by the next look a
// waitFor takes - a timer too - the answer has been drawn.
let progressAsked = 0;
const fetchBefore = globalThis.fetch;
globalThis.fetch = async (url, init) => {
    const href = String(url);
    if (href.includes('/civitai/download/progress')) {
        progressAsked += 1;
        return { ok: true, json: async () => ({ success: true, downloads: structuredClone(downloads) }) };
    }
    if (href.includes('/civitai/download')) {
        return { ok: true, json: async () => ({ success: true, progress: structuredClone(downloads[0]) }) };
    }
    // What the library holds, as the server says it (#190): the model once
    // its download is in the library - synced - and not before.
    if (href.includes('/civitai/owned')) {
        const held = downloads[0]?.status === 'complete' && downloads[0]?.synced === true;
        return { ok: true, json: async () => ({ success: true,
            models: { 31: { owned: held, listed: held } }, versions: { 62: { owned: held, files: held ? [1] : [] } } }) };
    }
    return fetchBefore(url, init);
};
const badge = () => document.querySelector('#cb_downloads .cb-download-status-badge')?.textContent.trim();
const showInManager = () => !!document.querySelector('#cb_details [data-action="civitaiBrowser.showInModelManager"]');

await openTab('civitaiBrowser', 'showModel', 'model:31');
await act('civitaiBrowser.openModel', { index: 0 });
downloads.push({ version_id: 62, file_id: 1, file_name: 'm.safetensors', status: 'downloading', percent: 40,
                 downloaded_bytes: 400, total_bytes: 1000, synced: false });
const polled = progressAsked;
await act('civitaiBrowser.download', { modelId: 31, versionId: 62 });
// The badge says Downloading as the press answers, from the server's word
// that it started. What a poll does with a download still running is what
// is checked: so a poll first.
await waitFor('a poll of the list while it downloads', () => progressAsked > polled);
check('while downloading, no button', [badge(), showInManager()], ['Downloading', false]);

Object.assign(downloads[0], { status: 'finishing', percent: 100, downloaded_bytes: 1000 });
await waitFor('a poll saying it is being added', () => badge() === 'Adding to library');
check('on disk and being added to the library, it says so - and still no button',
      [badge(), showInManager()], ['Adding to library', false]);

Object.assign(downloads[0], { status: 'complete', synced: true });
await waitFor('a poll saying Complete', () => badge() === 'Complete');
check('Complete, and the button by the server\'s answer, arrive together', [badge(), showInManager()],
      ['Complete', true]);
// The list stops polling with nothing left running. A page that went on
// would ask again within a poll of the one that said Complete, and a second
// refresh of Forge's lists would come with it: a poll and a half, the half
// for Windows' timer tick (#272).
await new Promise((r) => setTimeout(r, window.mmTiming.poll * 1.5));
await waitFor('Forge\'s two refreshes, one after the other', () => refreshed.length >= 2);
check('the batch landed: Forge\'s lists refreshed, extra networks too, once', refreshed, ['checkpoints', 'extra networks']);

done();
