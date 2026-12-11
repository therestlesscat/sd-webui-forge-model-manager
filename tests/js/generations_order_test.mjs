// The Generations tab's Order menu (#478).
//
// Order: Newest first - the tab as it always was - Oldest first, Shuffled by
// the tab's own seed, or Checkpoint, A to Z, kept in this browser as Group by
// is; a value kept that the menu does not offer reads as Newest first. A pick
// starts the tab again from its top level, as Group by does, and every
// request names the order but under Newest first - each part as the grid
// scrolls, a rating, a level drawn again on Back. The seed's box and the die
// show under Shuffled alone: a seed typed, or the die, is kept on the server
// (POST /model-manager/generations/seed) and the tab starts again in its
// order. Esc with the list open closes it and goes no further. The Civitai
// Images tab's seed and die, on the same page, keep answering their own
// presses. Preserve order is named Same-size tiles, and keeps its tick. The
// die's and the seed's style rules name both tabs, one rule each (css.1).
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT, act, checker, choose, escape, mountTab, startTab, tabMarkup, tick } from './harness.mjs';

// A second page load, its own process: a kept value the menu does not offer.
const CASE = process.argv[2];

const { window, document } = mountTab('model_manager/ui/tab_generations.py');
const { check, waitFor, done } = checker(CASE || '');

// ------------------------------------------------------------- the server
// Five batches, two tiles a part; a batch opened, its images. The order is
// the server's (generations_order_test.py): this stand-in only records what
// it is asked, and answers the seed under Shuffled, as browse does.
const PART = 2;
const img = (id, generation, position) => ({
    id, generation_id: generation, position, seed: 1000 + id, width: 832, height: 1216,
    meta: { prompt: `prompt ${id}`, steps: '20', seed: String(1000 + id) },
    infotext: `prompt ${id}\nSteps: 20, Seed: ${1000 + id}`,
    url: `/model-manager/generations/images/${id}/file`, exists: true,
    mm_level: 1, mm_level_from_prompt: false, user_level: null, prompt_level: 1,
});
const generations = [5, 4, 3, 2, 1].map((id) => ({
    generation: { id, mode: 'txt2img', created_at: `2026-09-2${id}T20:00:00`, image_count: 3 },
    images: [img(id * 10 + 1, id, 0), img(id * 10 + 2, id, 1), img(id * 10 + 3, id, 2)],
}));
const tileOf = (kind, g, images) => ({
    kind, generation: g.generation, matching_count: images.length, images, loras: [],
    checkpoint_path: null, checkpoint: null, level: 1, user_level: null,
});
// A task of two checkpoints, its two runs one tile (#401), last at the top level.
const taskTile = () => ({ ...tileOf('task', generations[3], [generations[3].images[0], generations[4].images[0]]),
                          task: { id: 7, generations: [2, 1], checkpoints: 2 } });
let serverSeed = 4321;
// A seed answer held until let go: one that comes after the order has changed.
let holdSeed = null;
const browses = [];
const rates = [];
const seedPosts = [];
const galleryBrowses = [];
const gallerySeedPosts = [];
let gallerySeed = 555;
const STATE = { total: 15, filtered: 15, hidden_nsfw: 0, nsfw_count: 0, nsfw_images: 'safe', stored_generations: 5 };
function browse(params) {
    const page = Number(params.get('page') || 1);
    const opened = Number(params.get('generation') || 0);
    const tiles = opened
        ? generations.find((g) => g.generation.id === opened).images.map((i) => tileOf('image',
            generations.find((g) => g.generation.id === opened), [i]))
        : [...generations.map((g) => tileOf('generation', g, g.images)), taskTile()];
    return {
        success: true,
        ...(params.get('order') === 'shuffled' ? { seed: serverSeed } : {}),
        tiles: tiles.slice((page - 1) * PART, page * PART),
        more: tiles.length > page * PART,
        state: STATE,
        scope: { count: opened ? 3 : 15, ...(opened ? { generation: generations[0].generation } : {}) },
    };
}
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    const params = new URL(href, 'http://webui').searchParams;
    if (href.includes('/model-manager/generations/browse')) {
        browses.push(params);
        return reply(browse(params));
    }
    if (href.includes('/model-manager/generations/rate')) {
        const body = new URLSearchParams(String(init.body || ''));
        rates.push(body);
        if (body.get('image_id')) {
            const image = generations.flatMap((g) => g.images).find((i) => i.id === Number(body.get('image_id')));
            // Image 52 rated so that the NSFW switch hides it: it leaves the grid, and the banner's counts are asked again.
            return reply({ success: true, visible: body.get('image_id') !== '52',
                           image: { ...image, user_level: 2, mm_level: 2 }, state: STATE });
        }
        if (body.get('generations')) return reply({ success: true, tiles: [taskTile()], state: STATE, scope: { count: 15 } });
        const g = generations.find((x) => x.generation.id === Number(body.get('generation')));
        return reply({ success: true, tile: tileOf('generation', g, g.images), state: STATE, scope: { count: 15 } });
    }
    if (href.includes('/model-manager/generations/seed')) {
        const body = new URLSearchParams(String(init.body || ''));
        seedPosts.push(body);
        // A seed of 13 is refused, as a server that cannot write would refuse it.
        if (body.get('seed') === '13') return reply({ success: false, error: 'could not write' });
        if (holdSeed) await holdSeed;
        serverSeed = body.has('seed') ? Number(body.get('seed')) : 98765;
        return reply({ success: true, seed: serverSeed });
    }
    if (href.includes('/model-manager/gallery/browse')) {
        galleryBrowses.push(params);
        return reply({ success: true, seed: gallerySeed, more: false, tiles: [],
                       state: { total: 0, filtered: 0, hidden_nsfw: 0, nsfw_count: 0 }, scope: { count: 0 } });
    }
    if (href.includes('/model-manager/gallery/seed')) {
        const body = new URLSearchParams(String(init.body || ''));
        gallerySeedPosts.push(body);
        gallerySeed = body.has('seed') ? Number(body.get('seed')) : 666;
        return reply({ success: true, seed: gallerySeed });
    }
    if (href.includes('/model-manager/ui-options')) {
        return reply({ success: true, gallery_hide_nsfw: true, hide_promptless_images: true, generations_hide_nsfw: true });
    }
    return reply({ success: true });
};

const byId = (id) => document.getElementById(id);
const click = (el) => el.dispatchEvent(new window.Event('click', { bubbles: true }));
const seedShown = () => !byId('gen_seed_part').hidden;
const listOpen = () => !byId('gen_order_list').hidden;
const buttonText = () => byId('gen_order').querySelector('.gen-group-text')?.textContent ?? null;
async function afterChange(label, change) {
    const before = browses.length;
    change();
    await waitFor(label, () => browses.length > before);
    // The first asked after the change: later parts follow as the grid fills.
    // None asked, an empty one: the checks reading it fail, rather than the suite.
    return browses[before] ?? new URLSearchParams();
}

// ------------------------------------------------------------- a kept value the menu does not offer
if (CASE === 'unknown') {
    // Recently added was weighed and left out (#478's decision 1): kept by hand, it reads as Newest first.
    localStorage.setItem('mm_generations_order', 'recent');
    await startTab('generations');
    await waitFor('the first part', () => browses.length >= 1);
    check('a kept order the menu does not offer reads as Newest first: no order asked, its words on the button',
          [browses[0].has('order'), buttonText(), seedShown()], [false, 'Order (Newest first)', false]);
    done();
}

// ------------------------------------------------------------- the markup
check('the toolbar: the search box, then Order, then the seed and the die, then Group by',
      [...document.querySelectorAll('#generations_app .gen-toolbar input, #generations_app .gen-toolbar button')]
          .slice(0, 5).map((el) => el.id),
      ['gen_search', 'gen_order', 'gen_seed', 'gen_new_seed', 'gen_group_by']);
check('before the script runs: Order\'s hover text, its words then what it does; the seed and the die hidden',
      [byId('gen_order')?.title ?? null, byId('gen_seed_part')?.hidden ?? null],
      ['Order (Newest first)\nThe order the images come in', true]);
check('the die: no words, its name for a screen reader, a drawing; ids the Civitai Images tab\'s are not',
      [byId('gen_new_seed')?.textContent.trim(), byId('gen_new_seed')?.getAttribute('aria-label'),
       !!byId('gen_new_seed')?.querySelector('svg'), byId('gen_new_seed')?.classList.contains('gal-icon-btn'),
       !!document.querySelector('#generations_app [id^="gal_"]')], ['', 'New seed', true, true, false]);
const sameSize = byId('gen_preserve_order')?.closest('label');
check('Preserve order is named Same-size tiles: its words, and its hover says the order chosen',
      [sameSize?.textContent.trim(), /strictly in the order chosen/.test(sameSize?.title || ''),
       /newest first/.test(sameSize?.title || '')], ['Same-size tiles', true, false]);

// ------------------------------------------------------------- both tabs on one page
// The Civitai Images tab's markup on the page too, as the WebUI has it: each
// tab's seed and die by ids of its own.
const galleryHolder = document.createElement('div');
galleryHolder.innerHTML = tabMarkup('model_manager/ui/tab_gallery.py');
document.body.appendChild(galleryHolder);

// A tick kept as Preserve order's, an order kept, before the page loads.
localStorage.setItem('mm_generations_preserve_order', 'true');
localStorage.setItem('mm_generations_order', 'checkpoint');
await startTab('generations');
await startTab('gallery');
await waitFor('the first part', () => browses.length >= 1 && document.querySelectorAll('#gen_grid .gen-tile').length >= 2);
await waitFor('the Civitai Images tab\'s first part', () => galleryBrowses.length >= 1);

check('Same-size tiles reads the tick kept as Preserve order\'s: ticked, every tile one column',
      [byId('gen_preserve_order').checked, byId('gen_grid').classList.contains('gen-ordered')], [true, true]);
// Without the menu nothing below can be pressed: said, and the suite ends.
if (!byId('gen_order') || !byId('gen_seed_part')) {
    check('the toolbar has Order, and the seed and the die', [Boolean(byId('gen_order')), Boolean(byId('gen_seed_part'))],
          [true, true]);
    check('the order kept from before the reload is asked for', browses[0]?.get('order') ?? null, 'checkpoint');
    done();
}
check('the order kept: asked for, and on its button; the seed and the die hidden under it',
      [browses[0].get('order'), buttonText(), byId('gen_order').title, seedShown()],
      ['checkpoint', 'Order (Checkpoint, A to Z)', 'Order (Checkpoint, A to Z)\nThe order the images come in', false]);
await waitFor('the second part', () => browses.some((p) => p.get('page') === '2'));
check('the next part as the grid scrolls names the order', browses.find((p) => p.get('page') === '2')?.get('order') ?? null,
      'checkpoint');

// ------------------------------------------------------------- the list
click(byId('gen_order'));
check('Order opens its list: the four orders, the one chosen marked, the button saying it is open',
      [listOpen(), [...byId('gen_order_list').querySelectorAll('button')].map((b) => b.textContent.trim()),
       byId('gen_order_list').querySelector('.gen-group-chosen')?.dataset.order, byId('gen_order').getAttribute('aria-expanded')],
      [true, ['Newest first', 'Oldest first', 'Shuffled', 'Checkpoint, A to Z'], 'checkpoint', 'true']);
click(document.body);
check('a click elsewhere closes it', [listOpen(), byId('gen_order').getAttribute('aria-expanded')], [false, 'false']);
click(byId('gen_order'));
const openedOnce = listOpen();
click(byId('gen_order'));
check('a second press on Order closes the list it opened', [openedOnce, listOpen()], [true, false]);
click(byId('gen_order'));
click(byId('gen_group_by'));
check('Group by opened closes Order\'s list', [listOpen(), !document.querySelector('#generations_app .gen-group-list').hidden],
      [false, true]);
click(document.body);

// ------------------------------------------------------------- a pick, inside a batch
const opened = await afterChange('a batch opened', () => act('generations.open', { tile: '0' }));
check('a batch opened names the order too', [opened.get('generation'), opened.get('order')], ['5', 'checkpoint']);
await waitFor('the batch\'s images', () => document.querySelector('[data-action="generations.back"]'));
localStorage.setItem('gen_scroll', JSON.stringify(['image:51']));
click(byId('gen_order'));
let asked = await afterChange('Oldest first asked', () => act('generations.order', { order: 'oldest' }));
check('Oldest first picked inside a batch: the tab from its top level, its first part, with the order',
      [asked.get('order'), asked.get('page'), asked.has('generation'), !!document.querySelector('[data-action="generations.back"]')],
      ['oldest', '1', false, false]);
check('    kept in this browser, the list closed, the button saying it - in its text part - and its hover',
      [localStorage.getItem('mm_generations_order'), listOpen(), buttonText(), byId('gen_order').title],
      ['oldest', false, 'Order (Oldest first)', 'Order (Oldest first)\nThe order the images come in']);
check('    the seed and the die still hidden', seedShown(), false);
// Left inside the batch, nothing below presses what it means to: said, and the suite ends.
if (document.querySelector('[data-action="generations.back"]')) done();
click(byId('gen_order'));
check('    opened again, the list marks the order now chosen',
      [...byId('gen_order_list').querySelectorAll('.gen-group-chosen')].map((b) => b.dataset.order), ['oldest']);
click(document.body);

// ------------------------------------------------------------- a rating, and Back
await waitFor('the top level again', () => document.querySelectorAll('#gen_grid .gen-tile').length >= 2);
tick('generations.rating', true);
await waitFor('the rating rows', () => document.querySelector('[data-action="generations.rate"]'));
act('generations.rate', { tile: '0', level: '2' });
await waitFor('the batch rated', () => rates.length === 1);
check('a batch\'s rating names the order, so its tile is drawn again as the level draws it',
      [rates[0]?.get('generation'), rates[0]?.get('order')], ['5', 'oldest']);
await waitFor('the task\'s tile', () => document.querySelector('[data-action="generations.rate"][data-tile="5"]'));
act('generations.rate', { tile: '5', level: '2' });
await waitFor('the task rated', () => rates.length === 2);
check('a task\'s rating names the order, so its tile is drawn again with the images its level shows',
      [rates[1]?.get('generations'), rates[1]?.get('order')], ['2,1', 'oldest']);
await afterChange('a batch opened again', () => act('generations.open', { tile: '0' }));
await waitFor('the batch\'s images', () => document.querySelector('[data-action="generations.back"]')
    && document.querySelectorAll('#gen_grid .gen-tile').length >= 2);
await waitFor('the rating rows inside', () => document.querySelector('[data-action="generations.rate"]'));
act('generations.rate', { tile: '0', level: '2' });
await waitFor('an image rated', () => rates.length === 3);
check('an image\'s rating names the order', [rates[2]?.get('image_id'), rates[2]?.get('order')], ['51', 'oldest']);
asked = await afterChange('the counts asked again', () => act('generations.rate', { tile: '1', level: '2' }));
check('an image the switch now hides: it leaves, and the counts are asked again with the order',
      [rates[3]?.get('image_id'), asked.get('generation'), asked.get('order')], ['52', '5', 'oldest']);
asked = await afterChange('Back, the level above asked again', () => act('generations.back'));
check('Back to a level changed meanwhile: asked again with the order', [asked.has('generation'), asked.get('order')],
      [false, 'oldest']);
tick('generations.rating', false);
await waitFor('the level above drawn again', () => !document.querySelector('[data-action="generations.back"]')
    && document.querySelector('[data-action="generations.open"][data-tile="1"]'));

// ------------------------------------------------------------- Esc with the list open, inside a group
await afterChange('a batch opened for Esc', () => act('generations.open', { tile: '1' }));
await waitFor('the batch\'s three images', () => document.querySelector('[data-action="generations.back"]')
    && document.querySelectorAll('#gen_grid .gen-tile').length === 3);
// The WebUI's own Esc handler, which presses Interrupt: a listener of the page's, after the tab's.
let webuiHeard = 0;
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') webuiHeard += 1; });
const browsedBeforeEsc = browses.length;
click(byId('gen_order'));
escape();
await new Promise((resolve) => setTimeout(resolve, 50));
check('Esc with the list open inside a batch: the list closes, the batch stays, the WebUI hears nothing',
      [listOpen(), !!document.querySelector('[data-action="generations.back"]'), browses.length - browsedBeforeEsc, webuiHeard],
      [false, true, 0, 0]);
// Esc that went on went back a level itself.
if (document.querySelector('[data-action="generations.back"]')) act('generations.back');
await waitFor('back from the batch', () => !document.querySelector('[data-action="generations.back"]'));
// At the top level, where Esc would reach the WebUI's Interrupt.
const browsedBeforeTopEsc = browses.length;
click(byId('gen_order'));
const openForEsc = listOpen();
escape();
await new Promise((resolve) => setTimeout(resolve, 50));
check('Esc with the list open at the top level: the list closes, nothing asked, the WebUI hears nothing',
      [openForEsc, listOpen(), browses.length - browsedBeforeTopEsc, webuiHeard], [true, false, 0, 0]);

// ------------------------------------------------------------- Shuffled, the seed and the die
click(byId('gen_order'));
asked = await afterChange('Shuffled asked', () => act('generations.order', { order: 'shuffled' }));
await waitFor('the seed shown', () => byId('gen_seed')?.value === '4321');
check('Shuffled: asked so, the seed and the die shown, the box holding the seed the server answered',
      [asked.get('order'), seedShown(), byId('gen_seed')?.value], ['shuffled', true, '4321']);
const browsedBeforeBad = browses.length;
choose('generations.seed', '0');
choose('generations.seed', '2.5');
await new Promise((resolve) => setTimeout(resolve, 50));
check('a seed of 0 or not whole: nothing kept, nothing asked, the box back at the seed',
      [seedPosts.length, browses.length - browsedBeforeBad, byId('gen_seed')?.value], [0, 0, '4321']);
const browsedBeforeRefused = browses.length;
choose('generations.seed', '13');
await waitFor('the seed refused', () => /Could not keep the seed/.test(byId('gen_status')?.textContent || ''));
check('a seed the server refuses: said, the box back at the seed the tab is in, nothing asked again',
      [seedPosts.length, byId('gen_status')?.textContent, byId('gen_seed')?.value, browses.length - browsedBeforeRefused],
      [1, 'Could not keep the seed: could not write', '4321', 0]);
asked = await afterChange('a typed seed', () => choose('generations.seed', '77'));
check('a seed typed: kept on the server, the tab from its first part again in its order',
      [seedPosts.map((body) => body.get('seed')), asked.get('page'), asked.get('order'), byId('gen_seed')?.value],
      [['13', '77'], '1', 'shuffled', '77']);
asked = await afterChange('the die', () => act('generations.newSeed'));
check('the die: a new seed asked of the server, none sent; the box shows the one it kept; the tab again',
      [seedPosts.length, seedPosts[2]?.has('seed'), byId('gen_seed')?.value, asked.get('order')], [3, false, '98765', 'shuffled']);

// ------------------------------------------------------------- both tabs' seeds apart
await waitFor('the Civitai Images tab\'s seed', () => byId('gal_seed')?.value === '555');
const galleryAsksBefore = galleryBrowses.length;
act('gallery.newSeed');
await waitFor('the Civitai Images tab asked again', () => galleryBrowses.length > galleryAsksBefore);
check('the Civitai Images tab\'s die keeps its own seed, in its own box; the Generations tab\'s as it was',
      [gallerySeedPosts.length, seedPosts.length, byId('gal_seed')?.value, byId('gen_seed')?.value],
      [1, 3, '666', '98765']);
const seedsBefore = seedPosts.length;
await afterChange('the die again', () => act('generations.newSeed'));
check('the Generations tab\'s die posts its own route alone', [seedPosts.length - seedsBefore, gallerySeedPosts.length], [1, 1]);

// ------------------------------------------------------------- Newest first
// The die pressed, then Newest first picked before the seed's answer comes: the late answer starts nothing again.
let letSeedGo = null;
holdSeed = new Promise((resolve) => { letSeedGo = resolve; });
const seedsBeforeHeld = seedPosts.length;
act('generations.newSeed');
await waitFor('the held seed asked', () => seedPosts.length > seedsBeforeHeld);
click(byId('gen_order'));
const newestAt = browses.length;
asked = await afterChange('Newest first asked', () => act('generations.order', { order: 'newest' }));
holdSeed = null;
letSeedGo();
await new Promise((resolve) => setTimeout(resolve, 150));
check('a seed answered once Newest first is picked: the tab not started again',
      browses.slice(newestAt).filter((p) => p.get('page') === '1').map((p) => p.get('order')), [null]);
check('Newest first: no order in the request, as before the orders; the seed and the die hidden; kept',
      [asked.has('order'), seedShown(), localStorage.getItem('mm_generations_order'), buttonText()],
      [false, false, 'newest', 'Order (Newest first)']);
await waitFor('the top level', () => document.querySelectorAll('#gen_grid .gen-tile').length >= 2);
tick('generations.rating', true);
await waitFor('the rating rows', () => document.querySelector('[data-action="generations.rate"]'));
const ratedBefore = rates.length;
act('generations.rate', { tile: '0', level: '2' });
await waitFor('rated under Newest first', () => rates.length > ratedBefore);
check('    and none in a rating', rates.at(-1)?.has('order'), false);
tick('generations.rating', false);
click(byId('gen_order'));
const asksBeforeSame = browses.length;
act('generations.order', { order: 'newest' });
await new Promise((resolve) => setTimeout(resolve, 50));
check('the order already chosen, picked again: the list closes, nothing asked', [listOpen(), browses.length - asksBeforeSame],
      [false, 0]);

// ------------------------------------------------------------- the stylesheet
// Every rule giving the Civitai Images tab's die or seed its look names the
// Generations tab's beside it: one rule, one look (css.1), no copy.
const rules = readFileSync(`${ROOT}/style.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').split('}')
    .map((rule) => rule.split('{')[0].split(',').map((selector) => selector.trim()).filter(Boolean));
const ownTwin = (selector) => selector.replace('#gallery_app', '#generations_app').replace('#gal_seed_part', '#gen_seed_part');
const galleryOnes = rules.flatMap((selectors) => selectors
    .filter((s) => /#gallery_app (\.gal-icon-btn|input\.gen-search\.gal-seed|#gal_seed_part)/.test(s))
    .map((s) => [s, selectors.includes(ownTwin(s))]));
check('the die\'s and the seed\'s rules: each found, and each naming the Generations tab\'s in the same rule',
      [galleryOnes.length, galleryOnes.filter(([, twin]) => !twin).map(([s]) => s)], [10, []]);

// ------------------------------------------------------------- the second page load
const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'unknown'], { encoding: 'utf8', env: process.env });
const out = `${run.stdout || ''}${run.stderr || ''}`.trim();
check('a page load with a kept order the menu does not offer (its own process)',
      run.status === 0 && /All checks passed/.test(out) ? 'passed' : out, 'passed');
done();
