// The Civitai Images tab's Civitai mode (#481): images drawn at random from all
// of Civitai by a seed of its own, beside Library mode's stored images.
//
// The page opens on Library mode. Switched to Civitai, the controls it has no
// use for go - the search, Order, Group by, Rate, and Filters' library
// sections - and the grid fills with parts the server draws: the first as many
// images as fill the view, from the seed's start, the next from where the last
// stopped. A new or typed seed, the NSFW switch, a level pick, a tick and
// Refresh each draw again from the start, aborting a part still running. A
// drawn tile has Send, sent live with no model, and ⋯; no Model button and no
// Rate row. The banner says what the draw found and how a part ended early.
// Uploaded (#485), in Order's place, picks the period a draw keeps to: kept in
// the browser, a value no list holds read as the last ~30 days.
import { readFileSync } from 'node:fs';
import { ROOT, act, call, checker, escape, mountTab, press, sharedModule, startTab, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_gallery.py');
const { check, waitFor, done } = checker();

// Library mode's stored images, as browse answers them.
const stored = (id) => ({
    kind: 'image',
    image: { id, url: `https://image.civitai.com/x/original=true/${id}.jpeg`, width: 1024, height: 1536, mm_level: 1,
             meta: { prompt: `a cat ${id}` } },
    model: { id: 40, name: 'A LoRA', model_type: 'LORA' }, version: { id: 400, name: 'v1', base_model: 'SDXL 1.0' },
});
// A drawn image, as the draw answers it: live, its own base model.
const drawn = (id) => ({ id, url: `https://image.civitai.com/x/original=true/${id}.jpeg`, width: 832, height: 1216,
                         baseModel: 'SDXL 1.0', type: 'image', mm_level: 1, meta: { prompt: `a harbour ${id}` } });

// What a stream sends: its lines, each 'GATE' waiting on its gate.
const streamed = (lines, gate, between = null) => new Response(new ReadableStream({
    async start(controller) {
        const encoder = new TextEncoder();
        for (const line of lines) {
            if (line === 'GATE') await gate;
            else if (line === 'BETWEEN') await between;
            else if (line === 'CUT') {
                // The connection lost mid-part: the stream errors, no answer - once
                // the lines before have been read, as an error drops what is queued.
                await new Promise((resolve) => setTimeout(resolve, 30));
                controller.error(new Error('network cut'));
                return;
            }
            else controller.enqueue(encoder.encode(JSON.stringify(line) + '\n'));
        }
        controller.close();
    },
}), { headers: { 'content-type': 'application/x-ndjson' } });

const browses = [];
const draws = [];            // each draw's {params, signal}
const seedPosts = [];
const enumsAsked = [];
const menuAsks = [];
const planHrefs = [];
let drawGate = null;          // while a promise, each draw's images and answer wait on it
let drawBetween = null;       // while a promise, a draw's second images line waits on it
let oldServer = false;        // the answer holding its images, no images lines: a server before 0.98.4
let cutAfterFirst = false;    // the stream cut after its first images line
let failAfterLines = false;   // the answer a failure with no counts, after its images lines
let drawEmpty = false;        // a part that finds no image
let drawEnded = '';           // how the next part ends: '', 'limit' or 'rate'
let drawWait = 1;             // at 'rate': the wait the server says, and whether Civitai gave it
let drawWaitGiven = true;
let nextId = 1000;
let librarySeed = 123;
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body, headers: { get: () => 'application/json' } });
    if (href.includes('/model-manager/gallery/draw')) {
        const params = new URL(href, 'http://webui').searchParams;
        draws.push({ params, signal: init.signal });
        // Past 40 draws, a page that never stops asking is refused: a check fails rather than the suite running on.
        if (draws.length > 40) return streamed([{ type: 'result', result: { success: false, error: 'too many draws', draw: {} } }]);
        const count = Number(params.get('count'));
        const seed = Number(params.get('seed')) || 4242;
        const images = drawEmpty ? [] : Array.from({ length: count }, () => drawn(nextId++));
        const ended = drawEnded;
        // Its images in two lines as the batches find them (0.98.4), the answer holding none.
        const half = Math.ceil(images.length / 2);
        const sofar = (requests, shown) => ({ seed, place: Number(params.get('place')) + 50 * requests, count, requests,
                                              drawn: shown + requests + (requests === 2 ? 1 : 0), shown,
                                              hidden_level: requests + (requests === 2 ? 1 : 0), hidden_promptless: 0 });
        const lines = oldServer ? [] : [{ type: 'images', images: images.slice(0, half), draw: sofar(1, half) },
                                        ...(drawBetween ? ['BETWEEN'] : []), ...(cutAfterFirst ? ['CUT'] : []),
                                        { type: 'images', images: images.slice(half), draw: sofar(2, images.length) }];
        // The answer's counts past the last line's: a third batch, all hidden, sends no line.
        const answer = failAfterLines ? { success: false, error: 'boom' } : { success: true, images: oldServer ? images : [],
            draw: { seed, place: Number(params.get('place')) + 100, count, requests: 3, drawn: count + 6, shown: count,
                    hidden_level: 6, hidden_promptless: 0, ended,
                    ...(ended === 'rate' ? { wait: drawWait, wait_given: drawWaitGiven } : {}) },
            ended: ended === 'limit' ? 'Stopped at the 15 s limit with 3 images in 11 requests: few images match '
                + 'these filters. Scroll down for more.'
                : ended === 'rate' ? 'Civitai is limiting requests: the draw goes on when it allows.' : '' };
        return streamed([{ type: 'status', text: `Drawing: 3 of ${count} images in 1 request`, wait: null },
                         ...(drawGate ? ['GATE'] : []), ...lines, { type: 'result', result: answer }],
                        drawGate, drawBetween);
    }
    if (href.includes('/model-manager/gallery/browse')) {
        browses.push(new URL(href, 'http://webui').searchParams);
        return reply({ success: true, seed: librarySeed, more: false, scope: { count: 2 }, tiles: [stored(1), stored(2)],
                       state: { total: 2, filtered: 2, hidden_nsfw: 0, nsfw_count: 0, safe_count: 2 } });
    }
    if (href.includes('/model-manager/gallery/seed')) {
        const body = init.body instanceof URLSearchParams ? init.body : new URLSearchParams(String(init.body || ''));
        seedPosts.push(body);
        return reply({ success: true, seed: body.get('seed') ? Number(body.get('seed')) : 5151 });
    }
    if (href.includes('/model-manager/civitai/enums')) {
        enumsAsked.push(href);
        return reply({ success: true, model_types: [], base_models: ['SDXL 1.0', 'Illustrious', 'Flux.1 D'] });
    }
    if (href.includes('/model-manager/gallery/filters')) {
        return reply({ success: true, base_models: ['SDXL 1.0'], commercial: [], types: ['LORA'], media: ['image'] });
    }
    if (href.includes('/model-manager/gallery/menu')) menuAsks.push(href);
    if (href.includes('/model-manager/send/plan')) planHrefs.push(href);
    if (href.includes('/model-manager/ui-options')) {
        return reply({ success: true, samplers: [], schedulers: [], gallery_hide_nsfw: true });
    }
    return reply({ success: true });
};

// The view: a 1000 px grid, a window 712 px tall - 4 columns of 200 px, 2 rows of
// 356 px, and a row more: 12 images.
window.innerHeight = 712;
Object.defineProperty(document.getElementById('gal_grid'), 'clientWidth', { value: 1000 });

// A period kept that no list holds: read as the last ~30 days.
localStorage.setItem('mm_gallery_civitai_period', '5');
await startTab('gallery');
const $ = (id) => document.getElementById(id);
const tileEls = () => [...document.querySelectorAll('#gal_grid .gen-set')];
const app = () => $('gallery_app');
const modeBox = (value) => document.querySelector(`#gal_mode input[value="${value}"]`);
await waitFor('Library mode\'s images', () => tileEls().length === 2);

check('a page load opens on Library mode: its switch, no draw asked',
      [modeBox('library')?.checked, modeBox('civitai')?.checked, app()?.classList.contains('gal-civitai'), draws.length],
      [true, false, false, 0]);

// Rate on in Library mode: kept for it, though a drawn tile draws no Rate row.
tick('gallery.rating', true);
// Filters opened in Library mode first: its lists are Library mode's, and Civitai mode asks its own.
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const openFilters = () => $('gal_filters').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
openFilters();
await waitFor('Library mode\'s Filters', () => !!$('gal_filters_panel')?.querySelector('.gen-filter-row'));
// Library mode applies a tick at once, as before #481's follow-up 2; Apply is Civitai mode's alone.
{
    const browsed = browses.length;
    const libraryBox = $('gal_filters_panel').querySelector('input[data-filter="base_models"]');
    libraryBox.checked = false;
    libraryBox.dispatchEvent(new window.Event('change', { bubbles: true }));
    await waitFor('Library mode\'s tick browses at once', () => browses.length === browsed + 1);
    check('Library mode: Apply there but hidden with Civitai mode\'s own controls',
          [!!$('gal_filters_apply'), $('gal_filters_apply')?.classList.contains('gal-civitai-only'),
           app()?.classList.contains('gal-civitai')], [true, true, false]);
    $('gal_filters_panel').querySelector('input[data-filter="base_models"]').checked = true;
    $('gal_filters_panel').querySelector('input[data-filter="base_models"]').dispatchEvent(new window.Event('change', { bubbles: true }));
    await waitFor('ticked again', () => browses.length === browsed + 2 && tileEls().length === 2);
}
document.body.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));

// ------------------------------------------------------------- Civitai mode
drawEnded = '';
let letFirstGo = null;
drawGate = new Promise((resolve) => { letFirstGo = resolve; });   // the first part held, to see it draw
press(modeBox('civitai'));
await waitFor('the first part asked', () => draws.length === 1);
check('Civitai mode: the tab marked, so the controls it has no use for go',
      [app()?.classList.contains('gal-civitai'), modeBox('civitai')?.checked], [true, true]);
check('the search, Order, Group by and Rate are the ones marked to go',
      [...document.querySelectorAll('#gallery_app .gal-library-only')].map((el) => el.id
          || el.querySelector('[id]')?.id), ['gal_search', 'gal_order', 'gal_group_by', 'gal_rate']);
check('Rate kept for Library mode: its box still ticked, hidden with it', $('gal_rate')?.checked, true);
{
    // Filters' Apply (#481's follow-up 2): hidden in Library mode by the stylesheet, and no rule hides it while it is
    // off - its room kept, so nothing moves as ticks are made. The places themselves are measured in a browser.
    const css = readFileSync(`${ROOT}/style.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    check('the stylesheet hides Civitai mode\'s own controls in Library mode alone',
          /#gallery_app:not\(\.gal-civitai\) \.gal-civitai-only\s*\{\s*display:\s*none !important;/.test(css), true);
    const hiding = css.split('}').map((rule) => rule.split('{')).filter(([selector, body]) => body
        && /(:disabled|\[disabled\]|\.disabled)/.test(selector)
        && /(gal_filters_apply|gal-civitai-only|\.mm-btn\b)/.test(selector)
        && /(display:\s*none|visibility:\s*hidden)/.test(body));
    check('no rule hides Apply while it is off: its room kept', hiding.map(([selector]) => selector.trim()), []);
}
check('the stylesheet hides what is marked, in Civitai mode alone',
      /#gallery_app\.gal-civitai \.gal-library-only\s*\{\s*display:\s*none !important;/.test(readFileSync(`${ROOT}/style.css`, 'utf8')),
      true);
{
    // New seed: a die beside the seed, in both modes - no words, its name for a screen reader, and a small square.
    const die = $('gal_new_seed');
    check('New seed is a small die, in both modes',
          [die?.textContent.trim(), die?.getAttribute('aria-label'), !!die?.querySelector('svg'),
           die?.closest('#gal_seed_part')?.id, !!die?.closest('.gal-library-only'),
           // The rule may name the Generations tab's die beside it (#478): one rule for both (css.1).
           /#gallery_app \.gal-icon-btn\[type="button"\](?:,\s*#generations_app \.gal-icon-btn\[type="button"\])?\s*\{\s*width: 24px;\s*height: 24px;/
               .test(readFileSync(`${ROOT}/style.css`, 'utf8'))],
          ['', 'New seed', true, 'gal_seed_part', false, true]);
}
check('the first part: from the seed\'s start, the kept seed (0), as many as fill the view, the NSFW mode',
      ['seed', 'place', 'count', 'nsfw_images'].map((key) => draws[0]?.params.get(key)), ['0', '0', '12', 'safe']);
check('Uploaded: Civitai mode\'s alone, in Order\'s group, saying the period - a kept value no list holds read as '
      + 'Last ~30 days - and the first draw sends it',
      [!!$('gal_period')?.closest('.gal-civitai-only'), !!$('gal_order')?.closest('.gal-library-only'),
       $('gal_period')?.closest('.gen-tool-group') === $('gal_order')?.closest('.gen-tool-group'),
       $('gal_period')?.querySelector('.gen-group-text')?.textContent, draws[0]?.params.get('days')],
      [true, true, true, 'Uploaded (Last ~30 days)', '30']);
check('Civitai mode\'s message and the mode\'s hint say the period',
      [$('gal_about_civitai')?.querySelector('strong')?.textContent.trim(),
       ($('gal_about_civitai')?.textContent || '').replace(/\s+/g, ' ').includes('Civitai mode draws images at random '
           + 'from Civitai, your library\'s or not, by the seed: from those posted in the period picked under Uploaded, '
           + 'or from all of it. The same seed, filters and period bring the same images back, in their order, until '
           + 'the period\'s start is worked out again, every 12 hours, with newer ones among them;'),
       modeBox('civitai')?.closest('label')?.getAttribute('title')],
      ['Images from Civitai, at random', true,
       'Images drawn at random from Civitai by the seed, from the period picked under Uploaded. Nothing is stored.']);
check('Library mode\'s note gives way to Civitai mode\'s', [$('gal_about')?.hidden, $('gal_about_civitai')?.hidden],
      [true, false]);
await waitFor('the status says what the draw waits on', () => /Drawing: 3 of 12 images/.test($('gal_status')?.textContent || ''));
check('while the first part draws: the banner says so, the period first with no seed known yet, and the seed box '
      + 'holds no Library seed',
      [($('gal_banner')?.textContent || '').includes('Last ~30 days: drawing images from Civitai...'), $('gal_seed')?.value],
      [true, '']);
check('the switches show as the draw starts, the NSFW switch without numbers',
      [...document.querySelectorAll('#gal_show_nsfw .mm-settings-seg-option span')].map((el) => el.textContent.trim()),
      ['Safe', 'All', 'NSFW']);

// A new seed while the first part is held: the held part is aborted, the draw starts again from its start.
drawGate = null;
drawEnded = 'limit';
act('gallery.newSeed');
await waitFor('the new seed\'s draw', () => draws.length === 2 && tileEls().length >= 12);
// No tile drawn - the images' lines not read - every later wait would run out: the suite ends here.
check('a draw\'s images drawn from its lines', tileEls().length >= 12, true);
if (tileEls().length < 12) done();
check('New seed in Civitai mode keeps Civitai mode\'s seed', seedPosts.at(-1)?.get('mode'), 'civitai');
check('the part still running is aborted, so the server stops it', draws[0]?.signal?.aborted, true);
check('the new draw from its start, with the new seed', [draws[1]?.params.get('seed'), draws[1]?.params.get('place')],
      ['5151', '0']);
// The held part's answer let go now, after the new seed's: dropped, none of its images drawn.
const tileIds = () => tileEls().map((el) => (el.querySelector('img')?.getAttribute('data-src') || '').match(/\/(\d+)\.jpeg/)?.[1]);
const shownBefore = tileIds().join();
letFirstGo();
await new Promise((resolve) => setTimeout(resolve, 50));
check('an answer to a draw dropped is not drawn', [tileIds().join() === shownBefore, tileIds().includes('1000')], [true, false]);
check('the seed in its box', $('gal_seed')?.value, '5151');
check('a part that stopped at the limit: the next waits for a scroll, not the grid\'s end alone', draws.length, 2);
// Drawn on its own past the limit, every later count is off and each wait would run out: the suite ends here.
if (draws.length !== 2) done();
check('the banner: the seed, what was drawn, in how many requests, how many shown and hidden',
      /Seed 5151, last ~30 days: 18 images drawn from Civitai in 3 requests · 12 shown · 6 hidden by the NSFW filter/
          .test($('gal_banner')?.textContent || ''), true);
check('and how the part ended early, on a line of its own',
      $('gal_banner')?.querySelector('.filter-banner-note')?.textContent || '', 'Stopped at the 15 s limit with 3 '
          + 'images in 11 requests: few images match these filters. Scroll down for more.');

// A scroll lets the draw go on, from where the last part stopped.
drawEnded = 'limit';
window.dispatchEvent(new window.Event('scroll'));
await waitFor('the next part', () => draws.length === 3);
check('the next part goes on from where the last stopped', draws[2]?.params.get('place'), '100');
await waitFor('its tiles', () => tileEls().length >= 24);

// One part at a time: asked for while one runs, none more.
drawGate = new Promise(() => {});
act('gallery.refresh');
await waitFor('Refresh draws again', () => draws.length === 4);
check('Refresh: from the start, the same seed', [draws[3]?.params.get('place'), draws[3]?.params.get('seed')], ['0', '5151']);
call('gallery.loadMore');
await new Promise((resolve) => setTimeout(resolve, 50));
check('no part asked while one runs', draws.length, 4);

// The NSFW switch draws again.
drawGate = null;
tick('gallery.nsfwMode', true, { mode: 'nsfw' });
await waitFor('the NSFW draw', () => draws.length === 5 && tileEls().length >= 12);
check('a press of the NSFW switch draws again from the start, with its mode',
      [draws[4]?.params.get('nsfw_images'), draws[4]?.params.get('place')], ['nsfw', '0']);
check('the part running when it was pressed is aborted', draws[3]?.signal?.aborted, true);

// The level filter: PG to XXX, no numbers, no Hidden.
act('gallery.byLevel');
await waitFor('the picks\' draw', () => draws.length === 6);
const pickNames = () => [...document.querySelectorAll('#gal_levels .mm-settings-seg-option span')].map((el) => el.textContent.trim());
await waitFor('the picks drawn', () => pickNames().length > 0);
check('the level picks: PG to XXX, no numbers, no Hidden', pickNames(), ['PG', 'PG-13', 'R', 'X', 'XXX']);
check('from NSFW: R, X and XXX asked', draws[5]?.params.get('levels'), '4,8,16');
act('gallery.byLevel');
await waitFor('off again', () => draws.length === 7);
check('the level filter off: no levels sent', draws[6]?.params.has('levels'), false);

// Filters: Civitai's base models, and images or videos - nothing of the library's models.
act('gallery.refresh');
await waitFor('drawn again', () => draws.length === 8 && tileEls().length >= 12);
// Filters opens on a click anywhere it is heard, not through an action.
try {
$('gal_filters').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await waitFor('Civitai\'s base models', () => enumsAsked.length === 1
    && !!$('gal_filters_panel')?.querySelector('.gen-filter-row'));
const panel = () => $('gal_filters_panel');
check('Filters in Civitai mode: Base model and Images and videos, no Model, Commercial use or Type',
      [...panel().querySelectorAll('.gen-group-sub-title')].map((el) => el.textContent.trim()),
      ['Base model', 'Images and videos']);
check('the base models are Civitai\'s, in order', [...panel().querySelectorAll('input[data-filter="base_models"]')]
      .map((box) => box.dataset.value), ['Flux.1 D', 'Illustrious', 'SDXL 1.0']);
// #481's follow-up 2: a tick waits for Apply - each draw is requests against Civitai's limit.
const filterBox = (value) => panel().querySelector(`[data-filter="base_models"][data-value="${value}"]`);
const setBox = (value, on) => {
    const box = filterBox(value);
    box.checked = on;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
};
const applyButton = () => $('gal_filters_apply');
const pendingMark = () => $('gal_filters').classList.contains('gen-filters-pending');
check('Apply there in Civitai mode, off while nothing waits, and not hidden: its room kept',
      [!!applyButton(), applyButton()?.disabled, applyButton()?.hidden, pendingMark()], [true, true, false, false]);
// Compared as the draw sends them: every box unticked sends no filter, as every box ticked does.
act('gallery.filterAll', { filter: 'base_models', select: 'none' });
check('Select none, nothing applied: sends what is drawn, Apply still off', [applyButton()?.disabled, pendingMark()],
      [true, false]);
act('gallery.filterAll', { filter: 'base_models', select: 'all' });
setBox('Flux.1 D', false);
check('a tick: Apply on', [!!applyButton(), applyButton()?.disabled], [true, false]);
setBox('Flux.1 D', true);
check('the tick taken back: Apply off again, still not hidden, nothing waiting',
      [!!applyButton(), applyButton()?.disabled, applyButton()?.hidden, pendingMark()], [true, true, false, false]);
setBox('Flux.1 D', false);
setBox('Illustrious', false);
await sleep(100);
check('two ticks in Civitai mode draw nothing', draws.length, 8);
check('while they wait: Apply on, the Filters button marked, naming no filter yet',
      [applyButton()?.disabled, pendingMark(), $('gal_filters').textContent.trim()], [false, true, 'Filters']);
// The panel closed with ticks waiting keeps them.
document.body.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
check('the panel closed: Apply still on, the ticks still waiting', [panel().hidden, applyButton()?.disabled, pendingMark()],
      [true, false, true]);
$('gal_filters').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await waitFor('the panel open again', () => !panel().hidden && !!filterBox('Flux.1 D'));
check('opened again, the ticks waiting are shown', ['Flux.1 D', 'Illustrious', 'SDXL 1.0'].map((v) => filterBox(v)?.checked),
      [false, false, true]);
// Esc closes it too, and keeps them.
document.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'Escape' }));
check('Esc closes the panel and keeps the ticks waiting', [panel().hidden, applyButton()?.disabled, pendingMark()],
      [true, false, true]);
$('gal_filters').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await waitFor('the panel open after Esc', () => !panel().hidden && filterBox('Flux.1 D')?.checked === false);
// A draw meanwhile - the NSFW switch - draws with the filters applied; the ticks still wait.
tick('gallery.nsfwMode', true, { mode: 'safe' });
await waitFor('the NSFW switch\'s draw', () => draws.length === 9 && tileEls().length >= 12);
check('the NSFW switch with ticks waiting: drawn with the filters applied, none',
      [draws[8]?.params.get('nsfw_images'), draws[8]?.params.has('base_models')], ['safe', false]);
check('and Apply still on, the ticks still waiting', [applyButton()?.disabled, pendingMark()], [false, true]);
act('gallery.applyFilters');
await waitFor('Apply\'s draw', () => draws.length === 10);
check('Apply draws once, with both ticks', JSON.parse(draws[9]?.params.get('base_models') || '[]'), ['SDXL 1.0']);
check('Apply closes the panel, and is off again; the Filters button names the filter',
      [panel().hidden, applyButton()?.disabled, pendingMark(), $('gal_filters').textContent.trim()],
      [true, true, false, 'Filters (Base model)']);
await waitFor('its tiles', () => tileEls().length >= 12);
await sleep(100);
check('one draw for Apply, none more', draws.length, 10);
// Select none, Tick every box and Select all wait for Apply too.
$('gal_filters').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await waitFor('the panel open again', () => !panel().hidden && !!filterBox('Flux.1 D'));
act('gallery.filterAll', { filter: 'base_models', select: 'all' });
act('gallery.filterAll', { filter: 'base_models', select: 'none' });
act('gallery.filtersOff');
act('gallery.filterAll', { filter: 'media', select: 'none' });
act('gallery.filterAll', { filter: 'media', select: 'all' });
await sleep(100);
check('Select none, Tick every box and Select all draw nothing', draws.length, 10);
check('the ticks waiting: Apply on', applyButton()?.disabled, false);
check('Apply\'s room kept: on and off it is never hidden, in Civitai mode', applyButton()?.hidden, false);
act('gallery.applyFilters');
await waitFor('Apply\'s draw', () => draws.length === 11);
check('applied: no base model filter', draws[10]?.params.has('base_models'), false);
// The NSFW switch back where the checks below expect it.
tick('gallery.nsfwMode', true, { mode: 'nsfw' });
await waitFor('the NSFW switch back on NSFW', () => draws.length === 12);
await waitFor('its tiles', () => tileEls().length >= 12);
// Ticks waiting kept across a switch to Library mode and back.
$('gal_filters').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await waitFor('the panel open', () => !panel().hidden && !!filterBox('Flux.1 D'));
setBox('Flux.1 D', false);
press(modeBox('library'));
await waitFor('Library mode', () => !app()?.classList.contains('gal-civitai') && tileEls().length === 2);
press(modeBox('civitai'));
await waitFor('Civitai mode again', () => draws.length === 13 && tileEls().length >= 12);
check('back in Civitai mode: the tick still waiting, Apply on, the draw with the filters applied',
      [applyButton()?.disabled, pendingMark(), draws[12]?.params.has('base_models')], [false, true, false]);
$('gal_filters').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await waitFor('the panel open again', () => !panel().hidden && !!filterBox('Flux.1 D'));
setBox('Flux.1 D', true);
check('the tick taken back: nothing waiting', applyButton()?.disabled, true);
document.body.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await waitFor('its tiles', () => tileEls().length >= 12);
} catch (error) {
    check('Filters in Civitai mode: its lists and a tick', String(error), null);
}

// A drawn tile: what a break leaves undrawn fails a check, not the suite.
const first = () => tileEls()[0];
try {
check('a drawn tile: Send and ⋯, no Model button, no Rate row',
      [!!first()?.querySelector('[data-action="gallery.send"]'), !!first()?.querySelector('[data-action="gallery.menu"]'),
       !!first()?.querySelector('[data-action="gallery.showModel"]'), !!first()?.querySelector('.mm-rate')],
      [true, true, false, false]);
check('its caption: its own base model and size', first()?.querySelector('.gen-date')?.textContent, 'SDXL 1.0 · 832×1216');
press(first().querySelector('[data-action="gallery.menu"]'));
await waitFor('its menu', () => !!document.querySelector('.gen-menu'));
check('its ⋯: Show All, Resources, Save image and the img2img sends - nothing asked of the library',
      [[...document.querySelectorAll('.gen-menu [role="menuitem"]')].slice(0, 4).map((el) => el.textContent.trim()),
       menuAsks.length], [['Show All', 'Resources', 'Save image', 'Send to img2img'], 0]);
press(first().querySelector('[data-action="gallery.menu"]'));
act('gallery.send', { tile: 0 });
await waitFor('its plan asked', () => planHrefs.length > 0);
const plan = new URL(planHrefs.at(-1), 'http://webui').searchParams;
check('its Send goes live, with no model, its own base model',
      [plan.get('live'), plan.get('base_model'), plan.has('file_path')], ['true', 'SDXL 1.0', false]);
} catch (error) {
    check('a drawn tile: its menu and its Send', String(error), null);
}

// A typed seed past Civitai mode's largest is put back.
const seedBox = $('gal_seed');
const posted = seedPosts.length;
seedBox.value = '2147483647';
act('gallery.seed');
check('a seed past 2,147,483,646 is put back, nothing kept', [seedBox.value, seedPosts.length], ['5151', posted]);
seedBox.value = '777';
act('gallery.seed');
await waitFor('the typed seed\'s draw', () => draws.at(-1)?.params.get('seed') === '777');
check('a typed seed is kept as Civitai mode\'s, and draws from the start',
      [seedPosts.at(-1)?.get('mode'), seedPosts.at(-1)?.get('seed'), draws.at(-1)?.params.get('place')], ['civitai', '777', '0']);
await waitFor('drawn', () => tileEls().length >= 12);

// The viewer of a drawn image: no Show model, no rating row. With no tile
// drawn - a break - a check fails, not the suite.
try {
    act('gallery.view', { tile: 0 });
    await waitFor('the viewer', () => !!document.querySelector('.mm-viewer'));
    check('the viewer of a drawn image: Send, no Show model, no rating row',
          [!!document.querySelector('.mm-viewer [data-gal-send]'), !!document.querySelector('.mm-viewer [data-gal-model]'),
           !!document.querySelector('.mm-viewer .mm-rate')], [true, false, false]);
    escape();
    await waitFor('the viewer closed', () => !document.querySelector('.mm-viewer'));
} catch (error) {
    check('the viewer of a drawn image', String(error), null);
}

// ------------------------------------------------------------- images as they are found (#481's follow-up)
// A part's images come in a line for each batch that found any: drawn as the
// line comes, the banner's counts with them, before the part's answer.
try {
    drawEnded = 'limit';
    let letSecondGo = null;
    drawBetween = new Promise((resolve) => { letSecondGo = resolve; });
    const before = draws.length;
    act('gallery.refresh');
    await waitFor('the first line\'s tiles', () => draws.length === before + 1 && tileEls().length === 6);
    await new Promise((resolve) => setTimeout(resolve, 50));
    check('a batch\'s images drawn as its line comes, the part not yet answered: its tiles, and the counts so far',
          [tileEls().length, /in 1 request · 6 shown/.test($('gal_banner')?.textContent || '')], [6, true]);
    drawBetween = null;
    letSecondGo();
    await waitFor('the second line and the answer', () => tileEls().length === 12);
    check('    the next line adds its own, the answer\'s counts the part\'s last, none added twice',
          /18 images drawn from Civitai in 3 requests · 12 shown · 6 hidden/.test($('gal_banner')?.textContent || ''), true);
    // A server not restarted onto the lines: its answer holds the images.
    oldServer = true;
    const asked = draws.length;
    act('gallery.refresh');
    await waitFor('the old answer\'s tiles', () => draws.length === asked + 1 && tileEls().length === 12);
    check('an answer that holds its images - a server before the lines - still draws them',
          /12 shown/.test($('gal_banner')?.textContent || ''), true);
    oldServer = false;
    // A failure answered after its lines, with no counts: the lines' counts kept, not set back.
    failAfterLines = true;
    const failing = draws.length;
    act('gallery.refresh');
    await waitFor('the failing part\'s lines', () => draws.length === failing + 1 && tileEls().length === 12);
    await waitFor('its answer', () => /boom/.test($('gal_banner')?.textContent || ''));
    check('a failure after its lines keeps the lines\' counts',
          /15 images drawn from Civitai in 2 requests · 12 shown/.test($('gal_banner')?.textContent || ''), true);
    failAfterLines = false;
    // The stream cut after a line: its tiles stay, and the draw goes on from that line's place - no image twice.
    drawEnded = 'limit';
    const placed = draws.length;
    act('gallery.refresh');
    await waitFor('drawn again', () => draws.length === placed + 1 && tileEls().length === 12);
    cutAfterFirst = true;
    window.dispatchEvent(new window.Event('scroll'));
    await waitFor('the part cut after its first line', () => draws.length === placed + 2 && tileEls().length === 18);
    cutAfterFirst = false;
    await waitFor('the next part', () => draws.length === placed + 3
        || (window.dispatchEvent(new window.Event('scroll')), false));
    check('the next part after a cut goes on from the last line\'s place', draws.at(-1)?.params.get('place'), '150');
} catch (error) {
    check('images as they are found', String(error), null);
}
drawBetween = null;
oldServer = false;

// ------------------------------------------------------------- Civitai's 429 (#481's follow-up)
// A part ended by Civitai's limit: the draw goes on once its wait is over, and nothing is asked in it.
try {
drawEnded = 'rate';
drawWait = 1;
drawWaitGiven = true;
const asked = draws.length;
act('gallery.refresh');
await waitFor('the part Civitai limited', () => draws.length === asked + 1 && tileEls().length >= 12);
const limited = draws.length;
await waitFor('the status counts the wait down',
              () => /^Civitai asks to wait 1 s before more images: the draw goes on after it\.$/.test($('gal_status')?.textContent || ''));
check('the banner shows the part\'s own ending', $('gal_banner')?.querySelector('.filter-banner-note')?.textContent || '',
      'Civitai is limiting requests: the draw goes on when it allows.');
// The part after the wait stops at the limit: one part, the grid's end then waiting for a scroll.
drawEnded = 'limit';
window.dispatchEvent(new window.Event('scroll'));
window.dispatchEvent(new window.Event('wheel'));
call('gallery.loadMore');
act('gallery.view', { tile: tileEls().length - 1 });
await waitFor('the viewer at the last image', () => !!document.querySelector('.mm-viewer'));
check('the viewer at the last image says the wait', /Civitai asks to wait/.test(
      document.querySelector('.mm-viewer-where')?.textContent || ''), true);
document.querySelector('.mm-viewer-next')?.click();
await sleep(100);
check('during the wait: a scroll, a wheel, loadMore and the viewer\'s Next ask nothing', draws.length, limited);
// The wait over, with the grid's end in sight: the next part is asked with no scroll.
await waitFor('the next part after the wait, unasked', () => draws.length === limited + 1);
check('after the wait the draw goes on from where the limited part stopped', draws.at(-1)?.params.get('place'), '100');
await waitFor('its tiles', () => tileEls().length >= 24);
check('the viewer stops saying the wait once it is over', document.querySelector('.mm-viewer-where')?.textContent || '', '');
escape();
await waitFor('the viewer closed', () => !document.querySelector('.mm-viewer'));

// No wait given: the page says so, and its own 60 s.
drawEnded = 'rate';
drawWaitGiven = false;
drawWait = 60;
act('gallery.refresh');
await waitFor('no wait given, said', () => /^Civitai is limiting requests and gave no wait time: the draw tries again in 60 s\.$/
    .test($('gal_status')?.textContent || ''));
// A new seed during the wait: the old wait's count ends, the new draw is asked at once - the server holds it.
// Its first part held past the old count's next tick: the old count writes nothing over it.
const before = draws.length;
drawEnded = 'rate';
drawWait = 1;
drawWaitGiven = true;
let letSeedGo = null;
drawGate = new Promise((resolve) => { letSeedGo = resolve; });
act('gallery.newSeed');
await waitFor('the new seed\'s draw asked during the old wait', () => draws.length === before + 1);
const said = new Set();
for (let n = 0; n < 26; n += 1) {
    said.add($('gal_status')?.textContent || '');
    await sleep(50);
}
check('the old wait\'s count writes nothing over the new draw', [...said].some((text) => /Scroll down|60 s/.test(text)), false);
drawGate = null;
letSeedGo();
await waitFor('its own wait counted', () => /Civitai asks to wait 1 s/.test($('gal_status')?.textContent || ''));
drawEnded = 'limit';
await waitFor('the new seed\'s draw goes on after its wait, the old 60 s forgotten', () => draws.length === before + 2);
await waitFor('its tiles', () => tileEls().length >= 24);
} catch (error) {
    check('Civitai\'s 429: the wait, its count and the draw after it', String(error), null);
}

// A refused key, or no answer, still stops the draw until Refresh.
for (const ending of ['refused', 'error']) {
    drawEnded = ending;
    const asked = draws.length;
    act('gallery.refresh');
    await waitFor(`the ${ending} part`, () => draws.length === asked + 1 && tileEls().length >= 12);
    const stopped = draws.length;
    drawEnded = '';
    window.dispatchEvent(new window.Event('scroll'));
    call('gallery.loadMore');
    await sleep(100);
    check(`a part ended ${ending} stops the draw until Refresh`, draws.length, stopped);
}

// ------------------------------------------------------------- Uploaded (#485)
try {
    const openPeriod = () => $('gal_period').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    const periodList = () => $('gal_period_list');
    const periodText = () => $('gal_period')?.querySelector('.gen-group-text')?.textContent;
    // Each part stops at the limit: one draw a press, the next waiting for a scroll.
    drawEnded = 'limit';
    let asked = draws.length;
    act('gallery.refresh');
    await waitFor('a draw settled', () => draws.length === asked + 1 && tileEls().length >= 12);
    openPeriod();
    check('the Uploaded menu: the seven choices in order, the one in force marked',
          [[...periodList().querySelectorAll('button')].map((el) => el.textContent.trim()),
           [...periodList().querySelectorAll('.gen-group-chosen')].map((el) => el.textContent.trim()),
           periodList().hidden, $('gal_period').getAttribute('aria-expanded')],
          [['Last ~30 days', 'Last ~3 months', 'Last ~6 months', 'Last ~12 months', 'Last ~1.5 years', 'Last ~2 years',
            'All time'], ['Last ~30 days'], false, 'true']);
    check('    a menu of its own, not the Filters panel', !!periodList().querySelector('.gen-filter-row'), false);
    document.body.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    // A pick while a part runs: the part dropped, its answer not drawn.
    let letHeldGo = null;
    drawGate = new Promise((resolve) => { letHeldGo = resolve; });
    asked = draws.length;
    const heldFrom = nextId;
    act('gallery.refresh');
    await waitFor('the part held', () => draws.length === asked + 1);
    const held = draws.at(-1);
    let letPickGo = null;
    drawGate = new Promise((resolve) => { letPickGo = resolve; });
    openPeriod();
    press(periodList().querySelector('[data-days="91"]'));
    await waitFor('the pick\'s draw', () => draws.length === asked + 2);
    check('a pick of Last ~3 months: the menu closed, a draw from the first part with days=91, the button saying it',
          [periodList().hidden, draws.at(-1)?.params.get('days'), draws.at(-1)?.params.get('place'), periodText()],
          [true, '91', '0', 'Uploaded (Last ~3 months)']);
    check('    the part running dropped, so the server stops it', held.signal?.aborted, true);
    check('    the banner names it before the first answer',
          /Seed \d+, last ~3 months: drawing images from Civitai\.\.\./.test($('gal_banner')?.textContent || ''), true);
    letHeldGo();
    drawGate = null;
    letPickGo();
    await waitFor('its tiles', () => tileEls().length >= 12);
    await sleep(50);
    check('    the dropped part\'s answer not drawn',
          tileIds().some((id) => Number(id) >= heldFrom && Number(id) < heldFrom + 12), false);
    check('    and after it', /Seed \d+, last ~3 months: \d+ images drawn from Civitai/.test($('gal_banner')?.textContent || ''),
          true);
    check('    kept in this browser', localStorage.getItem('mm_gallery_civitai_period'), '91');
    check('    its hover text: the choice, then what the button does', $('gal_period')?.title,
          'Uploaded (Last ~3 months)\nOnly images posted to Civitai in this time');
    // The choice in force picked again: nothing drawn.
    asked = draws.length;
    openPeriod();
    const marked = [...periodList().querySelectorAll('.gen-group-chosen')].map((el) => el.textContent.trim());
    press(periodList().querySelector('[data-days="91"]'));
    await sleep(100);
    check('opened again, the choice in force marked; picked again, it draws nothing, the menu closed',
          [marked, draws.length, periodList().hidden], [['Last ~3 months'], asked, true]);
    // The empty grid's words while a period is picked, no filter applied.
    drawEmpty = true;
    act('gallery.refresh');
    await waitFor('the empty draw', () => draws.length === asked + 1 && /^No image/.test($('gal_status')?.textContent || ''));
    check('the empty grid with a period and no filter: a longer period offered', $('gal_status')?.textContent,
          'No image found in this part: scroll down to draw more, press the die beside the seed for other images, '
          + 'or pick a longer period under Uploaded.');
    drawEmpty = false;
    // All time: no days sent, the banner as before #485; the empty part's answer moved the place on.
    asked = draws.length;
    openPeriod();
    press(periodList().querySelector('[data-days="0"]'));
    await waitFor('All time\'s draw', () => draws.length === asked + 1 && tileEls().length >= 12);
    check('a pick of All time, after a part moved the place: from the first part, no days sent, the button saying it, '
          + 'the banner naming no period',
          [draws.at(-1)?.params.get('place'), draws.at(-1)?.params.has('days'), periodText(),
           /Seed \d+: \d+ images drawn from Civitai/.test($('gal_banner')?.textContent || '')],
          ['0', false, 'Uploaded (All time)', true]);
    drawEmpty = true;
    asked = draws.length;
    act('gallery.refresh');
    await waitFor('the empty draw', () => draws.length === asked + 1 && /^No image/.test($('gal_status')?.textContent || ''));
    check('    and the empty grid\'s words as before', $('gal_status')?.textContent,
          'No image found in this part: scroll down to draw more, or press the die beside the seed for other images.');
    drawEmpty = false;
    // Esc, a click outside and a switch to Library mode each close it.
    openPeriod();
    document.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'Escape' }));
    const byEsc = periodList().hidden;
    openPeriod();
    document.body.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    const byClick = periodList().hidden;
    openPeriod();
    const opened = !periodList().hidden;
    press(modeBox('library'));
    check('Esc, a click outside and a switch to Library mode each close the period menu',
          [opened, byEsc, byClick, periodList().hidden], [true, true, true, true]);
    await waitFor('Library mode', () => !app()?.classList.contains('gal-civitai') && tileEls().length === 2);
    asked = draws.length;
    press(modeBox('civitai'));
    await waitFor('Civitai mode again', () => draws.length === asked + 1 && tileEls().length >= 12);
    asked = draws.length;
    openPeriod();
    press(periodList().querySelector('[data-days="30"]'));
    await waitFor('Last ~30 days again', () => draws.length === asked + 1 && tileEls().length >= 12);
} catch (error) {
    check('Uploaded: its menu and a pick', String(error), null);
}
drawGate = null;
drawEmpty = false;

// The level filter on, from NSFW: kept as the tab goes back to Library mode.
act('gallery.byLevel');
await waitFor('the picks\' draw', () => draws.at(-1)?.params.get('levels') === '4,8,16');

// Back to Library mode.
const browsed = browses.length;
press(modeBox('library'));
await waitFor('Library mode\'s images again', () => browses.length > browsed && tileEls().length === 2);
check('Library mode again: the tab unmarked, its note, its own seed',
      [app()?.classList.contains('gal-civitai'), $('gal_about_civitai')?.hidden, $('gal_seed')?.value], [false, true, '123']);
check('its tiles keep their Model button, and Rate\'s row: Rate kept as it was',
      [!!tileEls()[0]?.querySelector('[data-action="gallery.showModel"]'), !!tileEls()[0]?.querySelector('.mm-rate')],
      [true, true]);
check('the level filter kept on: Library mode asked with its picks', browses.at(-1)?.has('levels'), true);

// The tab switched off during Civitai's wait: its count stops with it - nothing asked, nothing written.
// (A tab stopped comes back only in a new page - javascript/AGENTS.md, "The WebUI's rules, which are not
// obvious" - where the server holds the first part until the wait is over.)
drawEnded = 'rate';
drawWait = 1;
{
    const asked = draws.length;
    press(modeBox('civitai'));
    await waitFor('Civitai mode\'s part, limited', () => draws.length === asked + 1
        && /Civitai asks to wait/.test($('gal_status')?.textContent || ''));
    drawEnded = 'limit';
    const { stopTab } = await sharedModule('loading.mjs');
    stopTab('gallery');
    const status = $('gal_status')?.textContent;
    await new Promise((resolve) => setTimeout(resolve, 1400));
    check('the tab stopped during the wait: nothing asked, nothing written after it',
          [draws.length, $('gal_status')?.textContent], [asked + 1, status]);
}

done();
