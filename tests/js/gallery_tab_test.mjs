// The Civitai Images tab (#209): the library's stored Civitai images, laid out as the
// Generations tab lays out your own, in an order a sorting seed picks.
//
// The seed is the server's, shown in the toolbar: typed, it is kept and the
// grid starts again from its top; New seed asks for another. Group by gathers
// a model's images into a tile, which opens onto them, with Back to where the
// groups were. The grid scrolls for more. The NSFW switch starts as the
// galleries' setting says. An image that names no checkpoint is sent too: the
// server's plan stops it for a pick (#455); Show model opens its version in
// the Model Manager. Group by
// goes two deep, "then by" another grouping, and the search asks the server
// for the images whose prompts hold its words (#283). An image's ⋯ lists its
// checkpoints and LoRAs, asked of the server when pressed (#298). Rate draws
// a row of levels under each image's tile, never a group's; a press rates it,
// naming the level shown, and the tile the server answers with takes its
// place - or the tile goes (#361). Its eye hides the image: its tile goes,
// and the banner says "hidden by you" (#440).
import { readFileSync } from 'node:fs';
import { ROOT, act, call, checker, mountTab, press, saves, sendLoaders, sharedModule, startTab, tabEntries, tabMarkup,
         tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_gallery.py');
const { check, waitFor, done } = checker();

const image = (id, extra = {}) => ({
    id, url: `https://image.civitai.com/x/original=true/${id}.jpeg`, width: 1024, height: 1536, mm_level: 1,
    mm_level_from_prompt: false, meta: { prompt: `a cat ${id}`, Model: 'someCheckpoint' }, ...extra,
});
const imageTile = (id, extra = {}) => ({
    kind: 'image', image: image(id, extra),
    model: { id: 40, name: 'A LoRA', civitai_type: 'LORA', model_type: 'LORA', base_model: 'SDXL 1.0' },
    version: { id: 400, name: 'v1', file_path: 'C:/models/Lora/a.safetensors', file_type: 'LORA', base_model: 'SDXL 1.0' },
});
// An embedding's image: its type said as the Type menus say it.
const embedding = (id) => ({ ...imageTile(id), model: { id: 41, name: 'An Embedding', civitai_type: 'TextualInversion',
                                                      model_type: 'TextualInversion', base_model: 'SD 1.5' } });
const STATE = { total: 30, filtered: 24, hidden_nsfw: 6, nsfw_count: 6 };
let withVideo = false;    // a video among the first part's tiles (#299)
let withVideoGroup = false;    // two videos among the first model group's preview (#438)
let withResources = false;    // two images whose data names resources (#362)
// A checkpoint's gallery, its file in the library (#479's follow-up): `version` overrides its version.
const riverTile = (id, meta, version = {}) => ({
    kind: 'image', image: image(id, { meta: { prompt: `a river ${id}`, ...meta } }),
    model: { id: 90, name: 'River Base', civitai_type: 'Checkpoint', model_type: 'Checkpoint', base_model: 'SDXL 1.0' },
    version: { id: 900, name: 'v3', file_path: 'C:/models/Stable-diffusion/river.safetensors', file_type: 'Checkpoint',
               base_model: 'SDXL 1.0', ...version },
});
const ANOTHER = { type: 'lora', modelVersionId: 702, name: 'Another', modelVersionName: 'v2' };
const GALLERY_CASES = [
    riverTile(21, { civitaiResources: [ANOTHER, { type: 'lora', modelVersionId: 703, name: 'Detail', modelVersionName: 'v1' }] }),
    riverTile(22, { civitaiResources: [{ type: 'checkpoint', modelVersionId: 701, name: 'Base', modelVersionName: 'v7' }, ANOTHER] }),
    riverTile(23, { Model: 'otherCheckpoint', civitaiResources: [ANOTHER] }),
    riverTile(24, { civitaiResources: [ANOTHER], resources: [{ type: 'model', name: 'mystery_merge', hash: 'abcd000024' }] }),
    riverTile(25, {}),
    riverTile(26, { civitaiResources: [ANOTHER] }, { file_path: null }),
    { kind: 'image', drawn: true, image: image(27, { meta: { prompt: 'a river 27', civitaiResources: [ANOTHER] } }) },
    imageTile(28, { meta: { prompt: 'a cat 28', civitaiResources: [{ type: 'lora', modelVersionId: '400', name: 'A LoRA' }, ANOTHER] } }),
    // A VAE Civitai files as a Checkpoint: its row is the VAE Send treats it as.
    { ...riverTile(29, { civitaiResources: [ANOTHER] }, { id: 950, name: 'fp16', file_type: 'VAE' }),
      model: { id: 95, name: 'Clear VAE', civitai_type: 'Checkpoint', model_type: 'VAE', base_model: 'SDXL 1.0' } },
    // A LoRA's gallery, the image's checkpoint not in the library: its Send stops for it (CHECKPOINT_MISSING).
    imageTile(30, { meta: { prompt: 'a cat 30', civitaiResources: [{ type: 'checkpoint', modelVersionId: 701, name: 'Base' }, ANOTHER] } }),
];

// An image's ⋯ menu, as api/gallery.image_menu answers it (#298): a held
// checkpoint, a LoRA the library lacks, and one whose record names no model.
const menuAsks = [];
let menuHeld = null;         // a promise each answer waits for, while a check holds them
const menuOwnHolds = [];     // or, each answer its own: a check lets them go one by one
let holdEach = false;
let menuFails = false;
const menuItems = (id) => [
    { role: 'checkpoint', type: 'Checkpoint', model_id: 70, version_id: 701, name: `Base ${id}`, version_name: 'v7',
      file_path: 'C:/models/Stable-diffusion/base.safetensors' },
    { role: 'lora', type: 'LORA', model_id: 80, version_id: 801, name: 'Style', version_name: 'v8', file_path: null },
    { role: 'lora', type: 'LORA', model_id: null, version_id: 901, name: 'Nameless', version_name: '', file_path: null },
];

// The rate route, as api/gallery.rated_tile answers it: the tile as the
// level now draws it - none for XXX here, as if the mode hid it - and counts
// of its own, so the banner shows they were taken.
const rates = [];
let rateOld = false;         // a server not restarted since 0.87.0: no tile in its answer
let thirdPart = false;       // the top level in three parts, the second held until let go
let secondHeld = null;
let rateHolds = null;        // while a list, each answer waits to be let go, in turn
const RATED_STATE = { total: 30, filtered: 23, hidden_nsfw: 7, nsfw_count: 7 };
// The images hidden, as the server keeps them (#440): a rating leaves them hidden.
const hiddenIds = new Set();
// One of the 30 hidden by you (#440), in All mode: stored counts it, the rest leave it out.
const HIDDEN_STATE = { total: 30, filtered: 29, hidden_nsfw: 0, nsfw_count: 6, safe_count: 23, hidden_mine: 1 };
// Each pick's number, as the server counts the images of its level not hidden.
const LEVEL_COUNTS = { 1: 15, 2: 7, 4: 3, 8: 2, 16: 2 };
const browses = [];
const seeds = [];
let seed = 123;
const planHrefs = [];                    // every plan asked, for #458's guard
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    if (href.includes('/model-manager/gallery/browse')) {
        const params = new URL(href, 'http://webui').searchParams;
        browses.push(params);
        const page = Number(params.get('page'));
        // The level filter's picks (#440): the server's counts for them, each pick's its own.
        if (params.has('levels') || params.has('mine_hidden')) {
            const mineHidden = params.get('mine_hidden') === '1';
            return reply({ success: true, seed, more: false, scope: { count: 3 }, tiles: [1, 2, 3].map((id) => imageTile(id)),
                           state: { total: 30, filtered: 3, hidden_nsfw: 0, hidden_safe: 0,
                                    hidden_levels: mineHidden ? 27 : 26, nsfw_count: 7, safe_count: 22, hidden_mine: 1,
                                    level_counts: { ...LEVEL_COUNTS } } });
        }
        if (params.get('search') === 'mine') {
            return reply({ success: true, seed, more: false, scope: { count: 0 }, tiles: [],
                           state: { total: 2, filtered: 0, hidden_nsfw: 0, nsfw_count: 0, safe_count: 0, hidden_mine: 2 } });
        }
        if (params.get('search') === 'shown hidden') {
            return reply({ success: true, seed, more: false, state: STATE, scope: { count: 1 },
                           tiles: [imageTile(9, { mm_hidden: true })] });
        }
        // The gallery's own model where the image's data does not name it (#479's follow-up).
        if (params.get('search') === 'gallery cases') {
            return reply({ success: true, seed, more: false, state: STATE, scope: { count: GALLERY_CASES.length },
                           tiles: GALLERY_CASES });
        }
        if (params.get('search') === 'nothing') {
            return reply({ success: true, seed, more: false, state: { total: 0, filtered: 0, hidden_nsfw: 0, nsfw_count: 0 },
                           scope: { count: 0 }, tiles: [] });
        }
        if (params.get('in_subgroup')) {
            return reply({ success: true, seed, more: false, state: { ...STATE, total: 3, filtered: 3 },
                           scope: { count: 3 }, tiles: [1, 2].map((id) => imageTile(id)) });
        }
        if (params.get('group') === 'model>day' && params.get('in_group')) {
            return reply({ success: true, seed, more: false, state: { ...STATE, total: 7, filtered: 7 },
                           scope: { count: 7, groups: 2 }, tiles: [
                { kind: 'group', group: { key: '2026-01-02', value: '2026-01-02', by: 'day', count: 3 }, matching_count: 3,
                  images: [image(1), image(2)] },
                { kind: 'group', group: { key: '2026-01-03', value: '2026-01-03', by: 'day', count: 4 }, matching_count: 4,
                  images: [image(3)] }] });
        }
        if (String(params.get('group') || '').startsWith('model') && !params.get('in_group')) {
            return reply({ success: true, seed, more: false, state: STATE, scope: { count: 30, groups: 2 }, tiles: [
                { kind: 'group', group: { key: 40, value: 'A LoRA', by: 'model', count: 7 }, matching_count: 7,
                  images: withVideoGroup ? [image(1), image(16, { url: 'https://image.civitai.com/x/original=true/16.mp4', type: 'video' }),
                                            image(3), image(17, { url: 'https://image.civitai.com/x/original=true/17.webm' })]
                      : [image(1), image(2), image(3), image(4)] },
                { kind: 'group', group: { key: 41, value: 'B LoRA', by: 'model', count: 2 }, matching_count: 2,
                  images: [image(5), image(6)] }] });
        }
        if (params.get('in_group')) {
            return reply({ success: true, seed, more: false, state: { ...STATE, total: 7, filtered: 7 },
                           scope: { count: 7 }, tiles: [1, 2, 3].map((id) => imageTile(id)) });
        }
        const tiles = page === 1
            ? [{ ...imageTile(1), menu: true }, { ...imageTile(2), menu: true },
               imageTile(3, { meta: { prompt: 'no checkpoint named' } }),
               ...(withVideo ? [imageTile(6, { url: 'https://image.civitai.com/x/original=true/6.mp4', type: 'video' })] : []),
               ...(withResources ? [
                   imageTile(7, { meta: { prompt: 'a cat 7', Model: 'someCheckpoint', civitaiResources: [
                       { type: 'checkpoint', modelVersionId: 701, name: 'Base', modelVersionName: 'v7' },
                       { type: 'lora', modelVersionId: 702, name: 'Another', modelVersionName: 'v2' },
                       { type: 'lora', modelVersionId: 400, name: 'A LoRA', modelVersionName: 'v1' }] } }),
                   imageTile(8, { meta: { prompt: 'a cat 8', Model: 'someCheckpoint', civitaiResources: [
                       { type: 'lora', modelVersionId: 400, name: 'A LoRA', modelVersionName: 'v1' }] } })] : [])]
            : page === 2 ? [imageTile(4, { width: 1600, height: 900 }), embedding(5)] : [];
        if (page === 2 && secondHeld) await secondHeld;
        return reply({ success: true, seed, more: page === 1 || (thirdPart && page === 2), state: STATE,
                       scope: { count: 30 }, tiles });
    }
    if (href.includes('/model-manager/gallery/menu')) {
        const params = new URL(href, 'http://webui').searchParams;
        menuAsks.push(params);
        if (menuHeld) await menuHeld;
        if (holdEach) await new Promise((resolve) => menuOwnHolds.push(resolve));
        return reply(menuFails ? { success: false, error: 'Gallery menu error: no database' }
            : { success: true, items: menuItems(params.get('image_id')) });
    }
    if (href.includes('/model-manager/gallery/rate')) {
        const body = new URLSearchParams(String(init.body || ''));
        rates.push(body);
        const id = Number(body.get('image'));
        const level = body.get('level') ? Number(body.get('level')) : null;
        if (rateHolds) await new Promise((resolve) => rateHolds.push(resolve));
        if (rateOld) return reply({ success: true, level: level ?? 1 });
        if (body.has('hidden')) {
            const hiding = body.get('hidden') === '1';
            if (hiding) hiddenIds.add(id);
            else hiddenIds.delete(id);
            return reply({ success: true, hidden: hiding, tile: hiding ? null : imageTile(id),
                           image: image(id, hiding ? { mm_hidden: true } : {}),
                           state: hiding ? HIDDEN_STATE : STATE, scope: { count: hiding ? 29 : 24 } });
        }
        const rated = { ...(level === null ? {} : { mm_level: level, user_level: level }),
                        ...(hiddenIds.has(id) ? { mm_hidden: true } : {}) };
        const tile = level === 16 || hiddenIds.has(id) ? null : imageTile(id, rated);
        return reply({ success: true, level: level ?? 1, tile, image: image(id, rated), state: RATED_STATE,
                       scope: { count: 23 } });
    }
    if (href.includes('/model-manager/gallery/seed')) {
        const body = init.body instanceof URLSearchParams ? init.body : new URLSearchParams(String(init.body || ''));
        seeds.push(body.get('seed'));
        seed = body.get('seed') ? Number(body.get('seed')) : 999;
        return reply({ success: true, seed });
    }
    if (href.includes('/model-manager/ui-options')) {
        return reply({ success: true, samplers: [], schedulers: [], gallery_hide_nsfw: true });
    }
    if (href.includes('/model-manager/send/plan')) planHrefs.push(href);
    // The image naming a checkpoint the library lacks: the plan stops it (#479's follow-up).
    if (href.includes('/model-manager/send/plan') && new URL(href, 'http://webui').searchParams.get('image') === '30') {
        return reply({ success: true, checkpoint: null, checkpoint_problem: { reason: 'missing', name: 'Base' } });
    }
    // The image naming no checkpoint: the server's plan stops it for a pick (#455).
    if (href.includes('/model-manager/send/plan') && new URL(href, 'http://webui').searchParams.get('image') === '3') {
        return reply({ success: true, checkpoint: null, checkpoint_problem: { reason: 'not_named' } });
    }
    return reply({ success: true });
};

// The Model Manager, for Show model: its entry stood in for, its markup there.
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_model_manager.py'));
await startTab('modelManager');
const shownVersions = [];
(await tabEntries('model_manager.mjs')).showVersion = async (...args) => { shownVersions.push(args); };

// Rate ticked as a browser may keep a box from before: the tab unticks it.
document.getElementById('gal_rate').checked = true;
await startTab('gallery');
const $ = (id) => document.getElementById(id);
const tileEls = () => [...document.querySelectorAll('#gal_grid .gen-set')];
const lastBrowse = () => browses.at(-1);
// The end of the grid in view - it always is here - the next part follows the first.
await waitFor('the first two parts', () => tileEls().length === 5);

check('the first part asked for, ungrouped, the NSFW switch as the galleries\' setting says',
      [browses[0]?.get('page'), browses[0]?.get('group'), browses[0]?.get('nsfw_images')], ['1', null, 'safe']);
check('the end in view: the next part asked for, and added after the first',
      [browses[1]?.get('page'), tileEls().length], ['2', 5]);
check('the seed the server used, in the toolbar', $('gal_seed')?.value, '123');
check('a tile per image, each a Civitai copy, lazily', tileEls().map((el) => el.querySelector('img')?.getAttribute('data-src')?.includes('image.civitai.com')),
      [true, true, true, true, true]);
check('the banner counts what is stored', /30/.test($('gal_banner')?.textContent || ''), true);
check('each image\'s tile says what kind of model it is from, which, and its size',
      tileEls()[0]?.querySelector('.gen-date')?.textContent, 'LORA · A LoRA · 1024×1536');
check('a type said as the Type menus say it: an embedding, not TextualInversion',
      tileEls()[4]?.querySelector('.gen-date')?.textContent, 'Embedding · An Embedding · 1024×1536');
// A copy the width the tile draws: a column for a tall image, 320 wide; a
// wide one's tile spans columns, 300 x 16/9 = 533px, so 800.
const copyWidth = (index) => (tileEls()[index]?.querySelector('img')?.getAttribute('data-src') || '').match(/width=(\d+)/)?.[1];
check('each image\'s copy as wide as its tile draws it: a tall one 320, a wide one 800',
      [copyWidth(0), copyWidth(3)], ['320', '800']);

// ------------------------------------------------------------- what it shows
// A message on top says the tab shows only what is stored, and asks Civitai
// for more only at a press (#502); closed, it stays closed in this browser.
const about = () => $('gal_about');
check('the message shows, saying where the images come from and how to get more',
      [about()?.hidden, /stored/.test(about()?.textContent || ''), /asks Civitai for more only when you press Load more from Civitai/
          .test((about()?.textContent || '').replace(/\s+/g, ' ')), /model:12345/.test(about()?.textContent || '')], [false, true, true, true]);
// Pressed only where it is drawn: without it, the checks fail rather than the suite.
if (document.querySelector('[data-action="gallery.closeAbout"]')) act('gallery.closeAbout');
check('Close hides it, and the browser remembers', [about()?.hidden, localStorage.getItem('mm_gallery_about_closed')],
      [true, 'true']);
check('a closed banner is not drawn: its display gives way to hidden',
      /\.mm-banner\[hidden\]\s*\{\s*display:\s*none;/.test(readFileSync(`${ROOT}/style.css`, 'utf8')), true);

// ------------------------------------------------------------- Send
const sendOf = (index) => tileEls()[index]?.querySelector('[data-action="gallery.send"]');
check('an image that names its checkpoint can be sent', sendOf(0)?.disabled, false);
check('455. one that names none can too: the server\'s plan stops it for a pick, where it was disabled',
      [sendOf(2)?.disabled, sendOf(2)?.getAttribute('title')], [false, 'Send to txt2img']);

// ------------------------------------------------------------- Show model
act('gallery.showModel', { tile: 0 });
await waitFor('the Model Manager asked', () => shownVersions.length > 0);
check('Show model opens its version in the Model Manager, at its file',
      shownVersions[0], [400, 'C:/models/Lora/a.safetensors']);

// ------------------------------------------------------------- the seed
const box = $('gal_seed');
box.value = '456';
const fromTop = browses.length;
act('gallery.seed');
await waitFor('the seed kept', () => seeds.length === 1);
await waitFor('the grid again', () => browses.length > fromTop && tileEls().length === 5);
check('a seed typed is kept, and the grid starts again from its top',
      [seeds[0], box.value, browses[fromTop]?.get('page')], ['456', '456', '1']);
box.value = 'abc';
act('gallery.seed');
check('anything but a whole number puts the kept seed back, asking nothing', [box.value, seeds.length], ['456', 1]);
act('gallery.newSeed');
await waitFor('a new seed', () => seeds.length === 2);
await waitFor('its seed in the box', () => box.value === '999');
check('New seed asks for one, and shows it', [seeds[1], box.value], [null, '999']);

// ------------------------------------------------------------- the NSFW switch
await waitFor('the banner', () => !!document.querySelector('[data-action="gallery.nsfwMode"]'));
tick('gallery.nsfwMode', true, { mode: 'all' });
await waitFor('the grid with NSFW shown', () => lastBrowse()?.get('nsfw_images') === 'all');
check('All: asked again for every image', lastBrowse()?.get('nsfw_images'), 'all');
// NSFW only (#363): the press goes through the page's listener, and the next request names it.
await waitFor('the banner again', () => !!document.querySelector('[data-action="gallery.nsfwMode"][data-mode="nsfw"]'));
tick('gallery.nsfwMode', true, { mode: 'nsfw' });
await waitFor('the grid with NSFW only', () => lastBrowse()?.get('nsfw_images') === 'nsfw');
check('NSFW: asked again for the explicit images alone, from the first part',
      [lastBrowse()?.get('nsfw_images'), lastBrowse()?.get('page')], ['nsfw', '1']);
await waitFor('the banner again', () => !!document.querySelector('[data-action="gallery.nsfwMode"][data-mode="all"]'));
tick('gallery.nsfwMode', true, { mode: 'all' });
await waitFor('the grid with every image again', () => lastBrowse()?.get('nsfw_images') === 'all');

// ------------------------------------------------------------- the level filter (#440)
// A sliders icon at the banner's end puts the picks in the NSFW switch's
// place, starting as the mode had them, and back to the mode the picks are,
// else the one it was in. Unknown and Blocked are drawn only where an image
// has them; the last pick stays; Hidden picked, the banner says no "hidden by you".
try {
const picksEl = () => document.querySelector('#gal_levels');
const pickNames = () => [...(picksEl()?.querySelectorAll('.mm-settings-seg-option') || [])]
    .map((el) => `${el.textContent.replace(/\s+/g, ' ').trim()}${el.querySelector('input')?.checked ? ' *' : ''}`);
const lfSentence = () => ($('gal_banner')?.querySelector('span')?.textContent || '').trim();
const asks = () => browses.length;
check('440. the level filter\'s switch at the banner\'s end, off',
      [$('gal_by_level')?.getAttribute('aria-pressed'), !!document.querySelector('#gal_show_nsfw'), picksEl()], ['false', true, null]);
let lfBefore = asks();
act('gallery.byLevel');
await waitFor('the picks', () => asks() > lfBefore && !!picksEl());
check('440. on from All: every level asked for, Hidden not, the NSFW switch out of sight',
      [lastBrowse()?.get('levels'), lastBrowse()?.has('mine_hidden'), lastBrowse()?.get('page'),
       !!document.querySelector('#gal_show_nsfw'), $('gal_by_level')?.getAttribute('aria-pressed')],
      ['1,2,4,8,16,32,64', false, '1', false, 'true']);
check('440. each pick with the server\'s own number; no Blocked or Unknown pick where no image has them; Hidden apart',
      pickNames(), ['PG (15) *', 'PG-13 (7) *', 'R (3) *', 'X (2) *', 'XXX (2) *', 'Hidden (1)']);
check('440. the banner says what the picks leave out, and what you hid',
      lfSentence(), '30 images stored · 3 match the filters (3 shown) · 26 hidden by the level filter, 1 hidden by you');
lfBefore = asks();
tick('gallery.pick', false, { level: '16' });
await waitFor('XXX taken off', () => asks() > lfBefore);
check('440. a pick taken off: asked again from the first part without it',
      [lastBrowse()?.get('levels'), lastBrowse()?.get('page')], ['1,2,4,8,32,64', '1']);
lfBefore = asks();
act('gallery.byLevel');
await waitFor('the NSFW switch back', () => asks() > lfBefore && !picksEl());
check('440. off, the picks no mode\'s: back to the mode it was in, the picks not sent',
      [lastBrowse()?.get('nsfw_images'), lastBrowse()?.has('levels'), lastBrowse()?.has('mine_hidden'),
       document.querySelector('#gal_show_nsfw input:checked')?.value], ['all', false, false, 'all']);
lfBefore = asks();
act('gallery.byLevel');
await waitFor('the picks again', () => asks() > lfBefore && !!picksEl());
for (const level of ['4', '8', '16']) {
    lfBefore = asks();
    tick('gallery.pick', false, { level });
    await waitFor(`level ${level} off`, () => asks() > lfBefore);
}
lfBefore = asks();
act('gallery.byLevel');
await waitFor('the NSFW switch back again', () => asks() > lfBefore && !picksEl());
check('440. off with PG and PG-13 picked: Safe, as the picks are', lastBrowse()?.get('nsfw_images'), 'safe');
lfBefore = asks();
act('gallery.byLevel');
await waitFor('the picks from Safe', () => asks() > lfBefore && !!picksEl());
check('440. on from Safe: PG and PG-13', lastBrowse()?.get('levels'), '1,2');
lfBefore = asks();
let drawn = picksEl();
tick('gallery.pick', false, { level: '2' });
await waitFor('PG-13 off, drawn again', () => asks() > lfBefore && picksEl() && picksEl() !== drawn);
lfBefore = asks();
const lfLast = picksEl()?.querySelector('[data-action="gallery.pick"][data-level="1"]');
check('440. the last pick says it stays', lfLast?.closest('label')?.classList.contains('mm-level-locked'), true);
tick('gallery.pick', false, { level: '1' });
await new Promise((resolve) => setTimeout(resolve, 30));
check('440. taking the last pick off: it stays picked, nothing asked',
      [picksEl()?.querySelector('[data-level="1"]')?.checked, asks() - lfBefore], [true, 0]);
lfBefore = asks();
drawn = picksEl();
tick('gallery.pickHidden', true);
await waitFor('Hidden picked, drawn again', () => asks() > lfBefore && picksEl() && picksEl() !== drawn);
check('440. Hidden picked: asked for, and the banner leaves "hidden by you" out - they are among what matches',
      [lastBrowse()?.get('mine_hidden'), lastBrowse()?.get('levels'), lfSentence()],
      ['1', '1', '30 images stored · 3 match the filters (3 shown) · 27 hidden by the level filter']);
lfBefore = asks();
drawn = picksEl();
tick('gallery.pick', false, { level: '1' });
await waitFor('PG off, Hidden alone, drawn again', () => asks() > lfBefore && picksEl() && picksEl() !== drawn);
check('440. Hidden alone: no level asked for', [lastBrowse()?.has('levels'), lastBrowse()?.get('mine_hidden')], [false, '1']);
check('440. and Hidden, the last pick, stays', picksEl()?.querySelector('[data-action="gallery.pickHidden"]')
    ?.closest('label')?.classList.contains('mm-level-locked'), true);
LEVEL_COUNTS[64] = 1;
lfBefore = asks();
tick('gallery.pick', true, { level: '1' });
await waitFor('PG again, with an image of no level', () => asks() > lfBefore && pickNames().length === 7);
check('440. an image of no level: the Unknown pick drawn, after XXX; Blocked still not',
      pickNames(), ['PG (15) *', 'PG-13 (7)', 'R (3)', 'X (2)', 'XXX (2)', 'Unknown (1)', 'Hidden (1) *']);
delete LEVEL_COUNTS[64];
lfBefore = asks();
act('gallery.byLevel');
await waitFor('back to the modes', () => asks() > lfBefore && !picksEl());
check('440. off, PG and Hidden picked: no mode is PG alone, so the mode it was turned on from', lastBrowse()?.get('nsfw_images'), 'safe');
tick('gallery.nsfwMode', true, { mode: 'all' });
await waitFor('All again', () => lastBrowse()?.get('nsfw_images') === 'all' && !lastBrowse()?.has('levels'));
// On again after Hidden was picked: it starts unpicked, as the mode had it.
lfBefore = asks();
act('gallery.byLevel');
await waitFor('the picks from All again', () => asks() > lfBefore && !!picksEl());
check('440. on again: Hidden not picked, whatever was picked before', lastBrowse()?.has('mine_hidden'), false);
// Down to PG among the levels drawn: the last pick, though Blocked and
// Unknown, drawn nowhere, are still among the picks the mode gave.
for (const level of ['2', '4', '8', '16']) {
    lfBefore = asks();
    drawn = picksEl();
    tick('gallery.pick', false, { level });
    await waitFor(`level ${level} off, drawn again`, () => asks() > lfBefore && picksEl() && picksEl() !== drawn);
}
check('440. PG the last pick drawn: it stays, though picks not drawn are held',
      picksEl()?.querySelector('[data-level="1"]')?.closest('label')?.classList.contains('mm-level-locked'), true);
LEVEL_COUNTS[32] = 1;
lfBefore = asks();
drawn = picksEl();
tick('gallery.pick', true, { level: '2' });
await waitFor('PG-13 again, with a blocked image', () => asks() > lfBefore && picksEl() && picksEl() !== drawn);
check('440. a blocked image: the Blocked pick drawn, after XXX - picked, as All gave it',
      pickNames().slice(4, 6), ['XXX (2)', 'Blocked (1) *']);
delete LEVEL_COUNTS[32];
// A rating with the filter on names the picks, as browse does.
tick('gallery.rating', true);
const rateChip = () => [...(tileEls()[0]?.querySelectorAll('.mm-rate-chip') || [])].find((el) => el.textContent.trim() === 'PG-13');
const rated = rates.length;
press(rateChip());
await waitFor('the rating sent', () => rates.length > rated);
check('440. a rating with the filter on sends the picks, as browse does',
      [rates.at(-1)?.get('levels'), rates.at(-1)?.get('mine_hidden')], ['1,2,32,64', '']);
tick('gallery.rating', false);
rates.length = rated;
lfBefore = asks();
act('gallery.byLevel');
await waitFor('off, as Safe', () => asks() > lfBefore && !picksEl());
check('440. off with Blocked picked and drawn beside PG and PG-13: no mode\'s picks, so the one it was turned on from',
      lastBrowse()?.get('nsfw_images'), 'all');
// On from NSFW: R to XXX, and Blocked and Unknown; off again: NSFW.
tick('gallery.nsfwMode', true, { mode: 'nsfw' });
await waitFor('NSFW', () => lastBrowse()?.get('nsfw_images') === 'nsfw' && !lastBrowse()?.has('levels'));
lfBefore = asks();
act('gallery.byLevel');
await waitFor('the picks from NSFW', () => asks() > lfBefore && !!picksEl());
check('440. on from NSFW: R, X and XXX, and Blocked and Unknown', lastBrowse()?.get('levels'), '4,8,16,32,64');
lfBefore = asks();
act('gallery.byLevel');
await waitFor('off, as NSFW', () => asks() > lfBefore && !picksEl());
check('440. off untouched: NSFW again', lastBrowse()?.get('nsfw_images'), 'nsfw');
tick('gallery.nsfwMode', true, { mode: 'all' });
await waitFor('All once more', () => lastBrowse()?.get('nsfw_images') === 'all' && !lastBrowse()?.has('levels'));
} catch (error) {
    check('440. the level filter: its switch, its picks, what they ask and what the banner says', String(error), null);
}

// ------------------------------------------------------------- Group by
call('gallery.groupBy', 'model');
await waitFor('the groups', () => tileEls().length === 2);
check('grouped by model: asked so, a tile per group, its count and its name',
      [lastBrowse()?.get('group'), tileEls().map((el) => el.querySelector('.gen-count')?.textContent),
       tileEls().map((el) => el.querySelector('.gen-group-name')?.textContent)],
      ['model', ['×7', '×2'], ['A LoRA', 'B LoRA']]);
check('the button says the grouping', $('gal_group_by')?.textContent, 'Group by (Model)');
check('a group\'s tile has no ⋯: its images are of many models (#298)',
      tileEls().map((el) => !!el.querySelector('.gen-menu-btn')), [false, false]);
const before = browses.length;
act('gallery.open', { tile: 0 });
await waitFor('the group', () => tileEls().length === 3 && browses.length > before);
check('a group opens onto its images', lastBrowse()?.get('in_group'), '40');
check('with Back, and which group', [!!document.querySelector('[data-action="gallery.back"]'),
      /Model: A LoRA/.test($('gal_path')?.textContent || '')], [true, true]);
// Named for what it shows - Civitai's images of the library's models - in the
// tab bar, its heading and the path inside a group. The tab's id stays gallery.
const registered = readFileSync(`${ROOT}/scripts/model_manager_ui.py`, 'utf8').match(/create_gallery_ui\(\), "([^"]*)", "(\w+)"/);
check('the tab is called Civitai Images, its id still gallery_tab',
      [registered?.[1], registered?.[2]], ['Civitai Images', 'gallery_tab']);
check('so are its heading and the path inside a group',
      [document.querySelector('#gallery_app h2')?.textContent.trim(),
       $('gal_path')?.querySelector('.gen-path-trail span')?.textContent], ['Civitai Images', 'Civitai Images']);
const asked = browses.length;
act('gallery.back');
check('Back: the groups again, as they were, asking nothing', [tileEls().length, browses.length], [2, asked]);
check('and the path gone', $('gal_path')?.innerHTML.trim(), '');
call('gallery.groupBy', '');
await waitFor('ungrouped again', () => lastBrowse()?.get('group') === null && tileEls().length === 5);
check('Group by Nothing: the images again', $('gal_group_by')?.textContent, 'Group by');

// ------------------------------------------------------------- Rate (#361)
try {
const rowOf = (index) => tileEls()[index]?.querySelector('.mm-rate');
const chip = (index, name) => [...(rowOf(index)?.querySelectorAll('.mm-rate-chip') || [])]
    .find((el) => el.textContent.trim() === name);
check('Rate starts unticked: no tile has a row', [$('gal_rate')?.checked, tileEls().some((el) => el.querySelector('.mm-rate'))],
      [false, false]);
tick('gallery.rating', true);
check('Rate ticked: every image tile has the row of the levels one gives, the level it has outlined',
      [tileEls().every((el) => el.querySelectorAll('.mm-rate .mm-rate-chip:not(.mm-rate-hide)').length === 5),
       [...rowOf(0).querySelectorAll('.mm-rate-current')].map((el) => el.textContent.trim())],
      [true, ['PG']]);
const asked = rates.length;
press(chip(0, 'PG-13'));
await waitFor('the rating answered', () => rates.length > asked && chip(0, 'PG-13')?.classList.contains('mm-rate-mine'));
check('a click rates that image, naming the level shown: mode, grouping, groups opened, search',
      ['image', 'level', 'nsfw_images', 'group', 'in_group', 'in_subgroup', 'search'].map((k) => rates.at(-1)?.get(k)),
      ['1', '2', 'all', '', '', '', '']);
check('its tile drawn again as the server answers it, your rating filled, the banner\'s counts the answer\'s',
      [chip(0, 'PG-13')?.classList.contains('mm-rate-mine'), /23/.test($('gal_banner')?.textContent || ''),
       tileEls().length], [true, true, 5]);
press(chip(0, 'PG-13'));
await waitFor('cleared', () => rates.length > asked + 1 && !chip(0, 'PG-13')?.classList.contains('mm-rate-mine'));
check('your rating again clears it', rates.at(-1)?.get('level'), '');
const hidden = tileEls()[1]?.innerHTML.includes('/2.jpeg');
press(chip(1, 'XXX'));
await waitFor('the tile gone', () => tileEls().length === 4);
check('a tile the server answers with none - the mode now hides it - leaves the grid, the others kept',
      [hidden, tileEls().some((el) => el.innerHTML.includes('/2.jpeg')), tileEls().length], [true, false, 4]);
// A server not restarted since the route came answers no tile: the level is asked again, as far as loaded.
rateOld = true;
const reloads = browses.length;
press(chip(0, 'R'));
await waitFor('asked again', () => browses.length > reloads && tileEls().length === 5);
check('a server answering no tile: the level asked again from its first part, nothing taken off it yet',
      [browses[reloads]?.get('page'), browses[reloads]?.get('removed')], ['1', '0']);
rateOld = false;
// A tile taken off moves every one after it up a place on the server: the
// next part says how many, so it starts as many places earlier.
thirdPart = true;
let letGo;
secondHeld = new Promise((resolve) => { letGo = resolve; });
const fresh = browses.length;
act('gallery.refresh');
await waitFor('the first part, the second asked', () => tileEls().length === 3
    && browses.slice(fresh).some((b) => b.get('page') === '2'));
// Pressed while the second part is on its way: the rating waits for it, and
// the third is asked only once the rating is answered.
const ratedBefore = rates.length;
press(chip(1, 'XXX'));
await new Promise((resolve) => setTimeout(resolve, 120));
check('a rating pressed while a part is on its way waits for it', rates.length, ratedBefore);
letGo();
secondHeld = null;
await waitFor('taken off', () => tileEls().length === 4);
await waitFor('the third part asked', () => browses.slice(fresh).some((b) => b.get('page') === '3'));
check('the parts asked after a tile is taken off say so; those before, and the refresh, none',
      browses.slice(fresh).map((b) => [b.get('page'), b.get('removed')]), [['1', '0'], ['2', '0'], ['3', '1']]);
thirdPart = false;
const refreshed = browses.length;
act('gallery.refresh');
await waitFor('the five tiles again', () => tileEls().length === 5);
check('Refresh after a tile was taken off: its parts start again from nothing taken off',
      browses.slice(refreshed).map((b) => b.get('removed')), ['0', '0']);
// Two ratings out at once, answered in turn: the first takes a tile off and
// moves the rest; the second still finds its own image's tile.
rateHolds = [];
press(chip(1, 'XXX'));
press(chip(3, 'XXX'));
await waitFor('both asked', () => rateHolds.length === 2);
const shownIds = () => tileEls().map((el) => el.innerHTML.match(/\/(\d+)\.jpeg/)?.[1]);
const twoBefore = shownIds();
rateHolds.shift()();
await waitFor('the first answered', () => tileEls().length === 4);
rateHolds.shift()();
await waitFor('the second answered', () => tileEls().length === 3);
check('two ratings out at once: each answer takes its own image\'s tile off',
      shownIds(), twoBefore.filter((id, i) => i !== 1 && i !== 3));
// An answer that comes after Refresh is not drawn into the new level, and no
// part is asked while it is out.
act('gallery.refresh');
await waitFor('the five tiles again', () => tileEls().length === 5);
const askedBefore = browses.length;
press(chip(0, 'PG-13'));
await waitFor('asked', () => rateHolds.length === 1);
act('gallery.refresh');
await new Promise((resolve) => setTimeout(resolve, 120));
check('no part asked while a rating is out', browses.length, askedBefore);
rateHolds.shift()();
rateHolds = null;
await waitFor('the level again', () => browses.length > askedBefore && tileEls().length === 5);
await new Promise((resolve) => setTimeout(resolve, 60));
check('a rating answered after Refresh: the new level as the server sent it, the answer not drawn into it',
      [tileEls().some((el) => el.querySelector('.mm-rate-mine')), browses[askedBefore]?.get('page')], [false, '1']);
// Grouped: a group's tile has no row; one rated inside makes Back ask again.
call('gallery.groupBy', 'model');
await waitFor('the groups', () => tileEls().length === 2 && lastBrowse()?.get('group') === 'model');
check('a group\'s tile has no row: a group is not rated whole', tileEls().map((el) => !!el.querySelector('.mm-rate')),
      [false, false]);
act('gallery.open', { tile: 0 });
await waitFor('the group', () => tileEls().length === 3 && lastBrowse()?.get('in_group') === '40');
const inside = rates.length;
press(chip(0, 'X'));
await waitFor('rated inside', () => rates.length > inside);
check('rated inside a group: the group named', [rates.at(-1)?.get('group'), rates.at(-1)?.get('in_group')], ['model', '40']);
await waitFor('drawn', () => chip(0, 'X')?.classList.contains('mm-rate-mine'));
const above = browses.length;
await act('gallery.back');
await waitFor('the groups again', () => tileEls().length === 2);
check('Back after a rating inside: the groups asked again, not drawn as they were',
      [browses.length > above, browses[above]?.get('group'), browses[above]?.get('in_group')], [true, 'model', null]);
// Back pressed while a rating inside is still out: the groups asked again all the same,
// and the page put back where it was - 700 px down, as the browser keeps it.
const keptScrollTo = window.scrollTo;
const scrolledTo = [];
window.scrollTo = (x, y) => { scrolledTo.push(Number(y) || 0); window.scrollY = Number(y) || 0; };
window.scrollY = 700;
act('gallery.open', { tile: 0 });
await waitFor('the group again', () => tileEls().length === 3 && lastBrowse()?.get('in_group') === '40');
rateHolds = [];
press(chip(0, 'R'));
await waitFor('asked inside', () => rateHolds.length === 1);
const heldBack = browses.length;
const backing = act('gallery.back');
await new Promise((resolve) => setTimeout(resolve, 120));
check('while the rating is out, Back waits for it: Loading..., no part asked',
      [$('gal_status')?.textContent, browses.length], ['Loading...', heldBack]);
const scrolledBefore = scrolledTo.length;
rateHolds.shift()();
rateHolds = null;
await backing;
await waitFor('the groups after the answer', () => tileEls().length === 2 && browses.length > heldBack);
check('Back while a rating inside is out: the groups asked again once it is answered',
      [browses[heldBack]?.get('group'), browses[heldBack]?.get('in_group')], ['model', null]);
check('and, once loaded, the page put back where it was', scrolledTo.slice(scrolledBefore).at(-1), 700);
window.scrollTo = keptScrollTo;
window.scrollY = 0;
call('gallery.groupBy', '');
await waitFor('ungrouped again', () => lastBrowse()?.get('group') === null && tileEls().length === 5);
tick('gallery.rating', false);
check('Rate unticked: the rows gone', tileEls().some((el) => el.querySelector('.mm-rate')), false);
} catch (error) {
    check('Rate: the box, the row, a press, the tile it answers with', String(error), null);
}

// ------------------------------------------------------------- Hide (#440)
let letSecond = null;
try {
const rowOf = (index) => tileEls()[index]?.querySelector('.mm-rate');
const hideOf = (index) => rowOf(index)?.querySelector('.mm-rate-hide');
const idsShown = () => tileEls().map((el) => el.innerHTML.match(/\/(\d+)\.(?:jpeg|mp4)/)?.[1]);
tick('gallery.rating', true);
check('440. Rate ticked: every image tile\'s row ends with Hide, after its five levels, not filled',
      tileEls().map((el) => [el.querySelectorAll('.mm-rate-chip:not(.mm-rate-hide)').length,
                             el.querySelector('.mm-rate > :last-child')?.classList.contains('mm-rate-hide'),
                             el.querySelector('.mm-rate-hide')?.getAttribute('aria-pressed')]),
      tileEls().map(() => [5, true, 'false']));
// Pressed while a part is on its way: it waits for it, as a rating does, and
// the next part counts the tile it took off.
thirdPart = true;
secondHeld = new Promise((resolve) => { letSecond = resolve; });
const fresh = browses.length;
act('gallery.refresh');
await waitFor('the first part, the second asked', () => tileEls().length === 3
    && browses.slice(fresh).some((b) => b.get('page') === '2'));
const before = rates.length;
const second = idsShown()[1];
press(hideOf(1));
await new Promise((resolve) => setTimeout(resolve, 120));
check('440. Hide pressed while a part is on its way waits for it', rates.length, before);
letSecond();
secondHeld = null;
await waitFor('hidden', () => rates.length > before && !idsShown().includes(second));
check('440. Hide asks to hide that image, naming the level shown, no level',
      [...['image', 'hidden', 'nsfw_images', 'group', 'in_group', 'in_subgroup', 'search'].map((k) => rates.at(-1)?.get(k)),
       rates.at(-1)?.has('level')], [second, '1', 'all', '', '', '', '', false]);
await waitFor('the third part asked', () => browses.slice(fresh).some((b) => b.get('page') === '3'));
check('440. its tile goes, and the part asked after counts it taken off',
      [idsShown().includes(second), browses.slice(fresh).find((b) => b.get('page') === '3')?.get('removed')],
      [false, '1']);
thirdPart = false;
// With no part after it, the banner as the answer counts.
act('gallery.refresh');
await waitFor('the five tiles again', () => tileEls().length === 5);
const counted = rates.length;
press(hideOf(0));
await waitFor('hidden, counted', () => rates.length > counted && tileEls().length === 4);
check('440. the banner says it once, as hidden by you: stored = what matches + each clause',
      $('gal_banner')?.textContent.replace(/\s+/g, ' ').match(/30 images stored[^A-Z]*/)?.[0].trim(),
      '30 images stored · 29 match the filters (4 shown) · 1 hidden by you');
// A hidden image, where it is shown: faded, said, its Hide filled - a press shows it again.
const searchFor = (text) => { $('gal_search').value = text; press($('gal_search')); };
searchFor('shown hidden');
await waitFor('the hidden image', () => tileEls().length === 1 && lastBrowse()?.get('search') === 'shown hidden');
check('440. a hidden image\'s tile: faded and marked Hidden, its Hide filled, offering to show it again',
      [tileEls()[0]?.querySelector('.gen-tile')?.classList.contains('gen-hidden'),
       tileEls()[0]?.querySelector('.gen-hidden-mark')?.textContent, hideOf(0)?.classList.contains('mm-rate-mine'),
       hideOf(0)?.getAttribute('data-hidden'), hideOf(0)?.getAttribute('aria-pressed')],
      [true, 'Hidden', true, '0', 'true']);
const shownAgain = rates.length;
press(hideOf(0));
await waitFor('shown again', () => rates.length > shownAgain && !tileEls()[0]?.querySelector('.gen-hidden-mark'));
check('440. pressed: asked to show it again, its tile as answered, no longer marked',
      [rates.at(-1)?.get('hidden'), tileEls()[0]?.querySelector('.gen-tile')?.classList.contains('gen-hidden')], ['0', false]);
// Every image of a level hidden by you: said so, not blamed on the NSFW filter.
searchFor('mine');
await waitFor('nothing shown', () => lastBrowse()?.get('search') === 'mine' && tileEls().length === 0
    && $('gal_status')?.textContent !== 'Loading...');
check('440. every image of the level hidden by you: said so', $('gal_status')?.textContent, 'Every image here is hidden by you.');
searchFor('');
await waitFor('the five tiles again', () => tileEls().length === 5 && lastBrowse()?.get('search') === null);
// In the viewer: hidden there, then shown again while the viewer has moved
// on: its tile goes back to its place, counted back.
await press(document.querySelector('#gal_grid [data-action="gallery.view"][data-tile="1"]'));
const viewer = () => document.querySelector('.mm-viewer');
await waitFor('the viewer', () => viewer());
const viewed = idsShown()[1];
const viewerHide = () => viewer()?.querySelector('.mm-viewer-actions .mm-rate-hide');
press(viewerHide());
await waitFor('hidden in the viewer', () => !idsShown().includes(viewed) && viewerHide()?.classList.contains('mm-rate-mine'));
rateHolds = [];
press(viewerHide());
await waitFor('asked to show it again', () => rateHolds.length === 1);
viewer()?.querySelector('.mm-viewer-next')?.dispatchEvent(new window.Event('click', { bubbles: true }));
await new Promise((resolve) => setTimeout(resolve, 60));
rateHolds.shift()();
rateHolds = null;
await waitFor('back in the grid', () => idsShown().includes(viewed));
check('440. shown again from the viewer after it moved on: its tile back at its place in the grid',
      idsShown().indexOf(viewed), 1);
} catch (error) {
    check('Hide: the row, a press, the banner, a hidden tile, the viewer', String(error), null);
} finally {
    // Put back whatever a failure above left held, so the blocks after run.
    thirdPart = false;
    letSecond?.();
    secondHeld = null;
    (rateHolds || []).splice(0).forEach((release) => release());
    rateHolds = null;
    document.querySelector('.mm-viewer-close')?.dispatchEvent(new window.Event('click', { bubbles: true }));
    if ($('gal_search')?.value) {
        $('gal_search').value = '';
        press($('gal_search'));
    }
    tick('gallery.rating', false);
    await waitFor('the five tiles after Hide', () => tileEls().length === 5 && lastBrowse()?.get('search') === null);
}

// ------------------------------------------------------------- the viewer's kept images (#440)
// An image the grid loses while the viewer shows it stays there; each is
// known by its id, so answers in any order, tiles coming and going before
// it, and the viewer moving on leave the grid and the viewer right.
const sentinel = $('gal_sentinel');
const sentinelRect = sentinel?.getBoundingClientRect;
hiddenIds.clear();
try {
const viewer = () => document.querySelector('.mm-viewer');
// The image shown, by the panel's Image ID field (#495).
const shownId = () => Array.from(viewer()?.querySelectorAll('.mm-viewer-info .mm-info-field') || [])
    .find((f) => f.querySelector('.mm-info-heading')?.textContent === 'Image ID')?.querySelector('.mm-info-value')?.textContent;
const idsShown = () => tileEls().map((el) => el.innerHTML.match(/\/(\d+)\.(?:jpeg|mp4)/)?.[1]);
const step = (by) => viewer()?.querySelector(by > 0 ? '.mm-viewer-next' : '.mm-viewer-prev')
    ?.dispatchEvent(new window.Event('click', { bubbles: true }));
const hideButton = () => viewer()?.querySelector('.mm-viewer-actions .mm-rate-hide');
const level = (name) => [...(viewer()?.querySelectorAll('.mm-viewer-actions .mm-rate-chip') || [])]
    .find((el) => el.textContent.trim() === name);
const closeViewerNow = () => viewer()?.querySelector('.mm-viewer-close')?.dispatchEvent(new window.Event('click', { bubbles: true }));
const openOn = async (id) => {
    await press(document.querySelector(`#gal_grid [data-action="gallery.view"][data-tile="${idsShown().indexOf(id)}"]`));
    await waitFor(`the viewer on ${id}`, () => shownId() === id);
};
const fresh = async (count) => {
    closeViewerNow();
    act('gallery.refresh');
    await waitFor(`${count} tiles`, () => tileEls().length === count && !viewer());
};
const hold = () => { rateHolds = []; };
const letGoAnswer = (at) => { rateHolds.splice(at, 1)[0]?.(); if (!rateHolds.length) rateHolds = null; };
const walk = async (count) => {
    const seen = [];
    for (let i = 0; i < count; i += 1) {
        const from = shownId();
        step(1);
        await waitFor('the next image', () => shownId() !== from);
        seen.push(shownId());
    }
    return seen;
};
await fresh(5);
// Shown again while the viewer has moved on: the tile goes back before the
// viewer's image, and the viewer stays on what it shows.
await openOn('2');
press(hideButton());
await waitFor('2 kept', () => !idsShown().includes('2') && hideButton()?.classList.contains('mm-rate-mine'));
hold();
press(hideButton());
await waitFor('Show again asked', () => rateHolds?.length === 1);
step(1);
await waitFor('on to 3', () => shownId() === '3');
letGoAnswer(0);
await waitFor('2 back', () => idsShown().includes('2'));
check('440. shown again after the viewer moved on: its tile back at its place, the viewer still on the image it moved to',
      [idsShown(), shownId()], [['1', '2', '3', '4', '5'], '3']);
check('440. and on from there: the images after it, none twice', await walk(2), ['4', '5']);
// Rated away after the viewer moved on: not kept - it is not shown - and the
// viewer stays on its image, the next one after it next.
await fresh(5);
await openOn('2');
hold();
press(level('XXX'));
await waitFor('XXX asked', () => rateHolds?.length === 1);
step(1);
await waitFor('on to 3', () => shownId() === '3');
letGoAnswer(0);
await waitFor('2 gone', () => !idsShown().includes('2'));
check('440. rated away after the viewer moved on: the viewer stays on its image', [idsShown(), shownId()],
      [['1', '3', '4', '5'], '3']);
check('440. and the next is the one after it, none skipped', await walk(1), ['4']);
// Two kept at once, answered in the other order: each finds its own.
await fresh(5);
await openOn('3');
press(hideButton());
await waitFor('3 kept', () => !idsShown().includes('3'));
hold();
press(hideButton());
await waitFor('Show again of 3 asked', () => rateHolds?.length === 1);
step(1);
await waitFor('on to 4', () => shownId() === '4');
press(hideButton());
await waitFor('Hide of 4 asked', () => rateHolds?.length === 2);
letGoAnswer(1);
await waitFor('4 gone', () => !idsShown().includes('4'));
letGoAnswer(0);
await waitFor('3 back', () => idsShown().includes('3'));
check('440. two kept, answered in the other order: 3 back at its place, 4 off the grid and still shown',
      [idsShown(), shownId()], [['1', '2', '3', '5'], '4']);
check('440. and on from 4: the one after it', await walk(1), ['5']);
// The count of tiles taken off: down again once one is shown again. The
// end out of reach, a part is asked only when called for.
sentinel.getBoundingClientRect = () => ({ top: 1e9 });
await fresh(3);
await openOn('2');
press(hideButton());
await waitFor('2 kept', () => !idsShown().includes('2'));
// A later answer for the kept image is taken: its row as it now is.
press(level('XXX'));
await waitFor('rated while kept', () => level('XXX')?.classList.contains('mm-rate-mine'));
press(level('XXX'));
await waitFor('cleared asked', () => rates.at(-1)?.get('level') === '');
check('440. a rating of a kept image drawn on it: your rating again clears it', rates.at(-1)?.get('image'), '2');
press(hideButton());
await waitFor('2 back', () => idsShown().includes('2'));
closeViewerNow();
const partsBefore = browses.length;
call('gallery.loadMore');
await waitFor('the second part', () => browses.length > partsBefore);
check('440. hidden and shown again: the next part counts nothing taken off', browses.at(-1)?.get('removed'), '0');
// Refresh while a Show again of a kept image is out: the answer is not put
// into the new level, which comes as the server sends it - the end in reach
// again, as an empty grid's is.
sentinel.getBoundingClientRect = sentinelRect;
await fresh(5);
await openOn('2');
press(hideButton());
await waitFor('2 kept', () => !idsShown().includes('2'));
hold();
press(hideButton());
await waitFor('Show again asked', () => rateHolds?.length === 1);
act('gallery.refresh');
letGoAnswer(0);
await waitFor('the level again', () => tileEls().length === 5);
await new Promise((resolve) => setTimeout(resolve, 60));
check('440. Refresh while a Show again is out: the new level as the server sent it, nothing put in twice',
      idsShown(), ['1', '2', '3', '4', '5']);
// A row drawn without Hide - your generations' - has neither Hide nor its class.
const { ratingRowHtml } = await sharedModule('rating.mjs');
const plain = ratingRowHtml({ id: 1, mm_level: 1 }, 'generations.rate', { tile: 0 });
check('440. a row drawn without Hide, as your generations\' are: no Hide, no class of it',
      [plain.includes('mm-rate-hide'), plain.includes('mm-rate-with-hide')], [false, false]);
} catch (error) {
    check('the viewer\'s kept images: shown again, rated away, two at once, the count, Refresh', String(error), null);
} finally {
    if (sentinel) sentinel.getBoundingClientRect = sentinelRect;
    hiddenIds.clear();
    (rateHolds || []).splice(0).forEach((release) => release());
    rateHolds = null;
    document.querySelector('.mm-viewer-close')?.dispatchEvent(new window.Event('click', { bubbles: true }));
    act('gallery.refresh');
    await waitFor('the five tiles after the viewer\'s checks', () => tileEls().length === 5);
}

// ------------------------------------------------------------- two deep (#283)
// Each block reports what is missing as a failure, rather than stopping the suite.
const click = (el) => {
    if (!el) throw new Error('nothing to click');
    el.dispatchEvent(new window.Event('click', { bubbles: true }));
};
try {
click($('gal_group_by'));
const menu = document.querySelector('#gallery_app .gen-group-list');
const firsts = [...menu.querySelectorAll('.gen-group-item > [data-group-pick]')].map((b) => b.dataset.groupPick);
check('Group by offers the image\'s own groupings beside the gallery\'s: prompt, LoRAs, day',
      firsts, ['model', 'base_model', 'type', 'size', 'prompt', 'loras', 'day']);
check('and beside each, what to group its groups by then',
      [...menu.querySelectorAll('[data-group-first="model"] .gen-group-sub [data-group-pick]')].map((b) => b.dataset.groupPick),
      ['model>base_model', 'model>type', 'model>size', 'model>prompt', 'model>loras', 'model>day']);
click(menu.querySelector('[data-group-pick="model>day"]'));
await waitFor('grouped two deep', () => lastBrowse()?.get('group') === 'model>day' && tileEls().length === 2);
check('model, then day: asked so, and the button says both', $('gal_group_by')?.textContent, 'Group by (Model › Day)');
act('gallery.open', { tile: 0 });
await waitFor('the model\'s days', () => lastBrowse()?.get('in_group') === '40' && tileEls().length === 2
    && tileEls()[0].querySelector('.gen-group-name')?.textContent === '2026-01-02');
check('a model\'s group opens onto its days, not its images', lastBrowse()?.get('in_subgroup'), null);
act('gallery.open', { tile: 0 });
await waitFor('the day\'s images', () => lastBrowse()?.get('in_subgroup') === '2026-01-02' && tileEls().length === 2);
check('a day opens onto its images, inside its model',
      [lastBrowse()?.get('in_group'), lastBrowse()?.get('in_subgroup')], ['40', '2026-01-02']);
check('the path names both groups',
      [...document.querySelectorAll('#gal_path *')].some((el) => /Model: A LoRA/.test(el.textContent))
      && [...document.querySelectorAll('#gal_path *')].some((el) => /Day: 2026-01-02/.test(el.textContent)), true);
const deep = browses.length;
act('gallery.back');
check('Back: the model\'s days again, asking nothing',
      [tileEls().map((el) => el.querySelector('.gen-group-name')?.textContent), browses.length],
      [['2026-01-02', '2026-01-03'], deep]);
act('gallery.back');
check('Back again: the models', [tileEls().length, $('gal_path')?.innerHTML.trim()], [2, '']);
} catch (error) {
    check('two deep: Group by\'s "then by", a group, a subgroup and Back', String(error), null);
}

// ------------------------------------------------------------- search (#283)
try {
const search = $('gal_search');
if (!search) throw new Error('no search box');
check('a search box, starting empty', search?.value, '');
search.value = 'a cat';
press(search);
await waitFor('the search asked', () => lastBrowse()?.get('search') === 'a cat');
check('a search keeps the grouping, from its top level',
      [lastBrowse()?.get('group'), lastBrowse()?.get('in_group'), lastBrowse()?.get('page')], ['model>day', null, '1']);
call('gallery.groupBy', '');
await waitFor('ungrouped, searched', () => lastBrowse()?.get('group') === null && tileEls().length === 5);
check('the banner says what the search found, not all that is stored',
      /found by the search/.test($('gal_banner')?.textContent || ''), true);
search.value = 'nothing';
press(search);
await waitFor('nothing found', () => lastBrowse()?.get('search') === 'nothing'
    && $('gal_status')?.textContent !== 'Loading...');
check('a search that finds nothing says so', [tileEls().length, $('gal_status')?.textContent],
      [0, 'No image matches the search.']);
const searched = browses.length;
search.value = '';
search.dispatchEvent(new window.Event('search'));
await waitFor('everything again', () => browses.length > searched && tileEls().length === 5);
check('its × empties it, and shows everything again: no search asked', lastBrowse()?.get('search') || '', '');
} catch (error) {
    check('search: the box, what it asks, what it says', String(error), null);
}

// ------------------------------------------------------------- the ⋯ menu (#298)
// An image's checkpoints and LoRAs, asked of the server when ⋯ is pressed:
// each in the Model Manager when the library holds it, in the Civitai Browser
// when it does not. Each block reports what is missing as a failure.
const menuEl = () => document.querySelector('.gen-menu');
const menuButton = (index) => tileEls()[index]?.querySelector('.gen-menu-btn');
// Show All and Resources first (#362), Save image (#130), then the five sends into img2img (#299), then the
// gallery's own model in this tab (#501's follow-up), then the Show items of the models the server names.
const TOP = 3;
const SENDS = 5;
const OWN_ITEMS = 1;
const buttons = () => [...(menuEl()?.querySelectorAll('button') || [])];
const items = () => buttons().slice(TOP + SENDS + OWN_ITEMS).map((b) => [b.textContent.trim(), b.disabled]);
const titles = () => buttons().slice(TOP + SENDS + OWN_ITEMS).map((b) => b.getAttribute('title'));
const showItem = (index) => buttons()[TOP + SENDS + OWN_ITEMS + index];
const ownItem = () => buttons()[TOP + SENDS];
try {
check('every image tile has ⋯ - its sends into img2img (#299) - whether the server says it has Show items or not',
      [0, 1, 2].map((i) => !!menuButton(i)), [true, true, true]);
let release;
menuHeld = new Promise((resolve) => { release = resolve; });
const before = menuAsks.length;
act('gallery.menu', { tile: 0 });
check('pressed: the server asked for that image\'s, by the image and its version',
      [menuAsks.length - before, menuAsks.at(-1)?.get('image_id'), menuAsks.at(-1)?.get('version_id')], [1, '1', '400']);
check('while it asks, ⋯ is disabled, saying so, and no menu is open',
      [menuButton(0)?.disabled, menuButton(0)?.getAttribute('title'), menuEl()], [true, 'Looking…', null]);
act('gallery.menu', { tile: 0 });
check('pressed again while it asks: nothing more asked', menuAsks.length - before, 1);
release();
menuHeld = null;
await waitFor('the menu', () => menuEl());
check('then the menu: a held checkpoint in the Model Manager; a LoRA it lacks in the Civitai Browser, greyed '
      + 'while that tab has not started; one with no model, greyed; each followed by its version\'s images in this '
      + 'tab, enabled, the one with no model too (#501\'s follow-up)',
      items(), [['Show checkpoint Base 1 in Model Manager', false], ['Show checkpoint Base 1 in Civitai Images', false],
                ['Show LoRA Style in Civitai Browser', true], ['Show LoRA Style in Civitai Images', false],
                ['Show LoRA Nameless in Civitai Browser', true], ['Show LoRA Nameless in Civitai Images', false]]);
check('each saying why, and an item its version\'s name',
      titles(), ['v7', 'v7', 'The Civitai Browser tab has not started yet', 'v8', 'Civitai\'s record names no model for it',
                 null]);
check('before them, the gallery\'s own model in this tab, by its kind and name, its version\'s name its title (#501\'s follow-up)',
      [ownItem()?.textContent.trim(), ownItem()?.disabled, ownItem()?.getAttribute('title')],
      ['Show LoRA A LoRA in Civitai Images', false, 'v1']);
check('and ⋯ ready again', [menuButton(0)?.disabled, menuButton(0)?.getAttribute('title')], [false, 'More']);
check('first in it, Show All and Resources (#362): Resources greyed for an image whose data names none, saying so; then Save image (#130)',
      [buttons().slice(0, TOP).map((b) => [b.textContent.trim(), b.disabled]), buttons()[1]?.getAttribute('title')],
      [[['Show All', false], ['Resources', true], ['Save image', false]], 'This image\'s data names no resources']);
const shownBefore = shownVersions.length;
showItem(0).dispatchEvent(new window.Event('click', { bubbles: true }));
// Read at once: the stand-in Model Manager is no tab Gradio can show.
const noted = localStorage.getItem('gal_scroll_target') || '';
await waitFor('the Model Manager asked', () => shownVersions.length > shownBefore);
check('the checkpoint opens in the Model Manager at its version and file, the menu closed',
      [shownVersions.at(-1), menuEl()], [[701, 'C:/models/Stable-diffusion/base.safetensors'], null]);
check('the place left noted first: this image, for ↓ Back to image',
      /image:1\b/.test(noted), true);

// The Civitai Browser started: the LoRA there, by its model and version.
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_civitai_browser.py'));
await startTab('civitaiBrowser');
const civitaiAsked = [];
(await tabEntries('civitai_browser.mjs')).showModel = (query) => { civitaiAsked.push(query); };
act('gallery.menu', { tile: 0 });
await waitFor('the menu again', () => menuEl());
showItem(2).dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the Civitai Browser asked', () => civitaiAsked.length);
check('the LoRA the library lacks opens in the Civitai Browser at its model and version',
      civitaiAsked, ['model:80 version:801']);

// Its own ⋯ again closes it, asking nothing (R4); another tile's opens that one's.
act('gallery.menu', { tile: 0 });
await waitFor('the menu, to press its ⋯ again', () => menuEl());
await new Promise((resolve) => setTimeout(resolve, 20));
const asksBefore = menuAsks.length;
act('gallery.menu', { tile: 0 });
await new Promise((resolve) => setTimeout(resolve, 20));
check('its own ⋯ pressed again: the menu closed, nothing asked', [menuEl(), menuAsks.length - asksBefore], [null, 0]);
act('gallery.menu', { tile: 0 });
await waitFor('the menu, for another tile', () => menuEl());
await new Promise((resolve) => setTimeout(resolve, 20));
act('gallery.menu', { tile: 1 });
await waitFor('the other tile\'s menu', () => items()[0]?.[0] === 'Show checkpoint Base 2 in Model Manager');
check('another tile\'s ⋯ with a menu open: that tile\'s menu, alone',
      [document.querySelectorAll('.gen-menu').length, items()[0]?.[0]], [1, 'Show checkpoint Base 2 in Model Manager']);
document.body.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }), { key: 'Escape' }));

// Esc, a scroll of the page and a resize of the window each close it; a
// scroll inside it does not.
act('gallery.menu', { tile: 0 });
await waitFor('the menu, for Esc', () => menuEl());
document.body.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }), { key: 'Escape' }));
check('Esc closes it', menuEl(), null);
act('gallery.menu', { tile: 0 });
await waitFor('the menu, for a scroll', () => menuEl());
menuEl().dispatchEvent(new window.Event('scroll'));
check('a scroll inside it leaves it open', !!menuEl(), true);
window.dispatchEvent(new window.Event('scroll'));
check('a scroll of the page closes it', menuEl(), null);
act('gallery.menu', { tile: 0 });
await waitFor('the menu, for a resize', () => menuEl());
window.dispatchEvent(new window.Event('resize'));
check('a resize of the window closes it', menuEl(), null);

// A late answer opens nothing: another ⋯ pressed meanwhile has its own. The
// second answers first; the first's, coming after, must not replace it.
holdEach = true;
act('gallery.menu', { tile: 0 });
act('gallery.menu', { tile: 1 });
await waitFor('both asked', () => menuOwnHolds.length === 2);
holdEach = false;
menuOwnHolds[1]();
await waitFor('the second image\'s menu', () => menuEl());
menuOwnHolds[0]();
await new Promise((resolve) => setTimeout(resolve, 40));
check('two pressed, the first answering late: only the second\'s menu',
      [document.querySelectorAll('.gen-menu').length, items()[0]?.[0]], [1, 'Show checkpoint Base 2 in Model Manager']);
document.body.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }), { key: 'Escape' }));

// A failed request: the menu says so, rather than nothing happening.
menuFails = true;
act('gallery.menu', { tile: 0 });
await waitFor('the failed menu', () => menuEl());
check('the request failed: one greyed item, saying what failed',
      [items(), titles()], [[['Could not read its resources', true]], ['Gallery menu error: no database']]);
menuFails = false;
document.body.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }), { key: 'Escape' }));

// This tab at a version's images (#501's follow-up), as the Generations tab's
// ⋯ opens it: the gallery's own model, and each model the server names.
const ownAsks = menuAsks.length;
act('gallery.menu', { tile: 2 });
await waitFor('the menu of a tile naming no models', () => menuEl());
check('a tile whose data names no models: the gallery\'s own model alone, nothing asked',
      [ownItem()?.textContent.trim(), items(), menuAsks.length - ownAsks], ['Show LoRA A LoRA in Civitai Images', [], 0]);
document.body.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }), { key: 'Escape' }));
const jump = async (tile, press, what) => {
    await waitFor(`the tile, for ${what}`, () => menuButton(tile));
    act('gallery.menu', { tile });
    await waitFor(`the menu, for ${what}`, () => menuEl() && buttons().length >= TOP + SENDS + OWN_ITEMS);
    localStorage.removeItem('gal_scroll_target');
    const asked = browses.length;
    press().dispatchEvent(new window.Event('click', { bubbles: true }));
    const noted = localStorage.getItem('gal_scroll_target') || '';
    await waitFor(`the grid asked, for ${what}`, () => browses.length > asked);
    const last = lastBrowse();
    return [last?.get('search'), last?.get('group') || '', $('gallery_app')?.classList.contains('gal-civitai'),
            $('gal_search')?.value, menuEl(), noted];
};
const [styleSearch, styleGroup, styleCivitai, styleBox, styleMenu, styleNoted] =
    await jump(1, () => showItem(3), 'a LoRA the library lacks');
check('a LoRA the library lacks, in this tab: the grid asked for its version, ungrouped, in Library mode, '
      + 'the search in the box, the menu closed',
      [styleSearch, styleGroup, styleCivitai, styleBox, styleMenu], ['version:801', '', false, 'version:801', null]);
check('the place left noted first: the pressed image, for ↓ Back to image', /image:2\b/.test(styleNoted), true);
check('one Civitai names no model for: by its version all the same',
      (await jump(0, () => showItem(5), 'one with no model'))[0], 'version:901');
check('the gallery\'s own model: its own version',
      (await jump(0, ownItem, 'the gallery\'s own model'))[0], 'version:400');
// From inside a group: the place names the group opened to reach the image,
// noted before the search's start empties the groups opened.
call('gallery.groupBy', 'model');
await waitFor('the groups, for a press inside one', () => tileEls().length === 2 && lastBrowse()?.get('group') === 'model');
act('gallery.open', { tile: 0 });
await waitFor('the group, for a press inside it', () => tileEls().length === 3 && lastBrowse()?.get('in_group') === '40');
const [inSearch, inGroup, , , , inNoted] = await jump(1, ownItem, 'the own model, from inside a group');
check('pressed inside an opened group: the grid asked for the version ungrouped, the button saying so, and the place '
      + 'the image and the group opened to reach it',
      [inSearch, inGroup, $('gal_group_by')?.textContent, /image:2\b/.test(inNoted), /group:model:40\b/.test(inNoted)],
      ['version:400', '', 'Group by', true, true]);
call('gallery.groupBy', '');
const searchBox = $('gal_search');
searchBox.value = '';
searchBox.dispatchEvent(new window.Event('search'));
await waitFor('everything again, after the jumps', () => (lastBrowse()?.get('search') || '') === '' && tileEls().length >= 3);

// ------------------------------------------------- into img2img's modes (#299)
// An image tile's ⋯ sends its original into one of img2img's modes: the
// loader asked with the mode and the original's address, under the progress
// popup while it fetches - any image, one naming no checkpoint too.
document.body.insertAdjacentHTML('beforeend', `
    <div id="tabs"><button id="tab_txt2img-button"></button><button id="tab_img2img-button"></button>
        <button id="img2img_img2img_sketch_tab-button"></button><button id="img2img_inpaint_tab-button"></button></div>
    <div id="txt2img_prompt"><textarea></textarea></div><div id="img2img_prompt"><textarea></textarea></div>`);
const loads = [];
let loadAnswer = () => ({ pasted: true });
let canvasAnswer = () => ({ source: true });
let progressSeen = false;
sendLoaders(document, { onAsk: (tab, request) => {
    loads.push({ tab, ...request });
    progressSeen = progressSeen || !!document.querySelector('.mm-progress');
}, answer: (tab, request) => loadAnswer(tab, request), canvasAnswer: (mode, request) => canvasAnswer(mode, request),
    delay: 60 });
const { originalMediaUrl } = await sharedModule('media.mjs');
// The settings button's requests, and the canvas buttons' - img2img's canvases set apart.
const settingsLoads = (from) => loads.slice(from).filter((r) => r.canvas === undefined);
const canvasLoads = (from) => loads.slice(from).filter((r) => r.canvas !== undefined);
const sendItem = (label) => buttons().slice(TOP, TOP + SENDS).find((b) => b.textContent.trim() === label);
act('gallery.menu', { tile: 0 });
await waitFor('the menu, for its sends', () => menuEl());
check('an image\'s menu has, after Show All and Resources, the five sends into img2img, in Forge\'s order, then its Show items',
      [buttons().slice(TOP, TOP + SENDS).map((b) => [b.textContent.trim(), b.disabled]), items().length > 0],
      [[['Send to img2img', false], ['Send to Sketch', false], ['Send to Inpaint', false],
        ['Send to Inpaint sketch', false], ['Send to Inpaint upload', false]], true]);
let loaded = loads.length;
sendItem('Send to Sketch').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the send into Sketch', () => canvasLoads(loaded).length);
check('Send to Sketch: img2img\'s settings button asked with the image as its source, the mode and the image\'s size',
      settingsLoads(loaded).map(({ tab, source, into }) => [tab, source?.kind, source?.image, into?.mode, into?.width, into?.height]),
      [['img2img', 'civitai', image(1).id, 1, 1024, 1536]]);
check('then Sketch\'s canvas button, with the original\'s address',
      canvasLoads(loaded).map(({ canvas, picture }) => [canvas, picture]), [[1, { url: originalMediaUrl(image(1).url) }]]);
await waitFor('the send to end', () => !document.querySelector('.mm-progress'));
check('under the progress popup while it fetched, closed once the send ended', progressSeen, true);

// No Show items to ask for: the menu opens at once, asking nothing.
const asksBefore299 = menuAsks.length;
act('gallery.menu', { tile: 2 });
await waitFor('the menu of an image with no Show items', () => menuEl());
check('an image the server says has no Show items: Show All, Resources, Save image, its five sends and its '
      + 'gallery\'s own model in this tab at once, nothing asked',
      [buttons().length, menuAsks.length - asksBefore299], [TOP + SENDS + OWN_ITEMS, 0]);
loaded = loads.length;
sendItem('Send to Inpaint').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the send of an image naming no checkpoint', () => canvasLoads(loaded).length);
check('an image naming no checkpoint goes into Inpaint, as its Send sends it (#455)',
      [sendOf(2)?.disabled, settingsLoads(loaded).map(({ tab, into }) => [tab, into?.mode]),
       canvasLoads(loaded).map((r) => r.canvas)], [false, [['img2img', 2]], [2]]);
await waitFor('that send to end', () => !document.querySelector('.mm-progress'));

// A fetch that fails is said: the canvas button's answer.
canvasAnswer = () => ({ error: 'Could not fetch the image from Civitai: 404 Not Found' });
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
act('gallery.menu', { tile: 2 });
await waitFor('the menu, for a failing send', () => menuEl());
sendItem('Send to img2img').dispatchEvent(new window.Event('click', { bubbles: true }));
// Among the notices, beside the one saying this image names no checkpoint (#455,
// checked in forge_preset_test).
const fetchFailed = () => [...document.querySelectorAll('.mm-notice')].some((n) =>
    /picture could not be put in: Could not fetch the image from Civitai: 404 Not Found/.test(n.textContent));
await waitFor('the notice', () => fetchFailed());
check('a fetch that fails: said, the settings in but the picture not, and the popup closed',
      [fetchFailed(),
       (await waitFor('the popup gone', () => !document.querySelector('.mm-progress')), !document.querySelector('.mm-progress'))],
      [true, true]);
canvasAnswer = () => ({ source: true });

// Send's own button asks nothing of the sort.
loaded = loads.length;
act('gallery.send', { tile: 0 });
await waitFor('Send', () => loads.length > loaded);
await new Promise((resolve) => setTimeout(resolve, 100));
check('Send\'s own button: into txt2img, no mode or picture, no canvas button',
      loads.slice(loaded).map(({ tab, into, canvas }) => [tab, into, canvas]), [['txt2img', undefined, undefined]]);

// "Choose the checkpoint at every Send" (#377): ticked, every Send in the
// tab opens the Resources dialog with the list, the image's own picked - a
// tile's, the viewer's, a ⋯ send into img2img, whose button names the mode.
const fetchBeforeChoose = globalThis.fetch;
const OWN = { name: 'someCheckpoint.safetensors [11]', file: 'someCheckpoint.safetensors', family: 'xl', read: true,
              supported: true, model: 'Some', version: 'v1', base_model: 'SDXL 1.0' };
globalThis.fetch = async (url, init) => (String(url).includes('/model-manager/send/checkpoints')
    ? { ok: true, status: 200, json: async () => ({ success: true, checkpoints: [OWN], picked: OWN.name, loaded: null,
        suggested: [{ name: OWN.name, why: ['the image\'s own'] }], same_base: { base_model: null, names: [] }, family: 'xl' }) }
    : fetchBeforeChoose(url, init));
const dialog = () => document.querySelector('.mm-resources-modal');
const closeDialog = () => document.querySelectorAll('#mm_meta_modal').forEach((m) => { m.close?.(); m.remove(); });
check('27. the toolbar\'s box, unticked as the setting is', $('gal_choose_checkpoint')?.checked, false);
await tick('gallery.chooseCheckpoint', true);
check('    ticked, kept nowhere in the browser: the setting starts it at the next page load (#383)',
      localStorage.getItem('mm_gallery_choose_checkpoint'), null);
// The progress popup from the press until the plan answers (#505): a stored
// image's Send showed nothing while the dialog waited on it. The plan held.
const popupShown = () => document.querySelector('.mm-progress');
const fetchBeforeHeld = globalThis.fetch;
let releasePlan;
const heldPlan = new Promise((resolve) => { releasePlan = resolve; });
let planHeldAsks = 0;
globalThis.fetch = async (url, init) => {
    if (String(url).includes('/model-manager/send/plan')) { planHeldAsks += 1; await heldPlan; }
    return fetchBeforeHeld(url, init);
};
loaded = loads.length;
act('gallery.send', { tile: 0 });
await waitFor('the plan asked, held', () => planHeldAsks > 0);
await waitFor('the popup', () => popupShown(), 5);
check('505. ticked, a tile\'s Send: the progress popup while the plan is asked, in its words; no dialog yet',
      [popupShown()?.textContent.includes('Getting the image ready to send'), !!dialog()], [true, false]);
releasePlan();
await waitFor('the dialog, the plan answered', () => dialog()?.querySelector('.mm-pick-row'));
check('    the plan answered: the dialog open, the popup gone, nothing sent',
      [!!dialog(), !!popupShown(), loads.length - loaded], [true, false, 0]);
globalThis.fetch = fetchBeforeHeld;
closeDialog();
loaded = loads.length;
act('gallery.send', { tile: 0 });
await waitFor('the dialog', () => dialog()?.querySelector('.mm-pick-row'));
check('    a tile\'s Send opens the Resources dialog, its box ticked, the image\'s own picked; nothing sent yet',
      [dialog().querySelector('[data-action="resources.chooseTick"]')?.checked,
       dialog().querySelector('.mm-pick-row input')?.checked,
       dialog().querySelector('[data-action="resources.sendAgain"]')?.textContent.trim(), loads.length - loaded],
      [true, true, 'Send to txt2img', 0]);
press(dialog().querySelector('[data-action="resources.sendAgain"]'));
await waitFor('the send', () => loads.length > loaded);
check('26. the dialog\'s own Send sends, and opens no dialog again: the box is the tab\'s Send\'s alone',
      [!!dialog(), loads.slice(loaded).map(({ tab }) => tab)], [false, ['txt2img']]);
act('gallery.menu', { tile: 0 });
await waitFor('the menu', () => menuEl());
loaded = loads.length;
sendItem('Send to Inpaint').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the dialog, from ⋯', () => dialog()?.querySelector('.mm-pick-row'));
check('27. a ⋯ send into img2img opens it too, its button naming the mode; nothing sent yet',
      [dialog().querySelector('[data-action="resources.sendAgain"]')?.textContent.trim(), loads.length - loaded],
      ['Send to Inpaint', 0]);
closeDialog();
act('gallery.view', { tile: 0 });
await waitFor('the viewer', () => document.querySelector('[data-gal-send]'));
loaded = loads.length;
document.querySelector('[data-gal-send]').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the dialog, from the viewer', () => dialog()?.querySelector('.mm-pick-row'));
check('27. the viewer\'s Send opens it too, the image\'s own picked; nothing sent yet',
      [dialog().querySelector('[data-action="resources.chooseTick"]')?.checked,
       dialog().querySelector('.mm-pick-row input')?.checked, loads.length - loaded], [true, true, 0]);
closeDialog();
(await sharedModule('viewer.mjs')).closeViewer();
// An image that names no checkpoint (#455): its Send, the tile's and the
// viewer's, opens the dialog too - where both were disabled, ticked or not -
// with the server's words at its top.
const NOT_NAMED = 'This image names no checkpoint: pick one of yours to send it with.';
const dialogNote = () => dialog()?.querySelector('.mm-banner')?.textContent.replace(/^\s*!\s*/, '').trim();
loaded = loads.length;
act('gallery.send', { tile: 2 });
await waitFor('the dialog, for an image naming no checkpoint', () => dialog()?.querySelector('.mm-pick-row'), 20);
check('455. ticked, the Send of an image naming no checkpoint opens it, saying so; nothing sent yet',
      [dialogNote(), dialog()?.querySelector('[data-action="resources.chooseTick"]')?.checked, loads.length - loaded],
      [NOT_NAMED, true, 0]);
closeDialog();
act('gallery.view', { tile: 2 });
await waitFor('the viewer, on that image', () => document.querySelector('[data-gal-send]'), 20);
check('455. the viewer\'s Send to txt2img for it: enabled', document.querySelector('[data-gal-send]')?.disabled, false);
(await sharedModule('viewer.mjs')).closeViewer();
// The grid drawn again with the box ticked: the tile's Send is still enabled.
const browsedTicked = browses.length;
act('gallery.refresh');
await waitFor('the grid drawn again, ticked', () => browses.length > browsedTicked && tileEls().length === 5 && sendOf(2), 20);
check('455. ticked, the grid drawn again: that image\'s Send enabled', sendOf(2)?.disabled, false);
await tick('gallery.chooseCheckpoint', false);
check('    unticked, kept nowhere either', localStorage.getItem('mm_gallery_choose_checkpoint'), null);
loaded = loads.length;
act('gallery.send', { tile: 0 });
await waitFor('the send, unticked', () => loads.length > loaded);
check('    and a tile\'s Send sends as before: no dialog', [!!dialog(), loads.slice(loaded).map(({ tab }) => tab)],
      [false, ['txt2img']]);
loaded = loads.length;
act('gallery.send', { tile: 2 });
await waitFor('the stop, for an image naming no checkpoint', () => dialog()?.querySelector('.mm-pick-row'), 20);
check('455. unticked, it stops for a pick: the dialog, the server\'s words, its box ticked, nothing sent',
      [dialogNote(), dialog()?.querySelector('[data-action="resources.chooseTick"]')?.checked, loads.length - loaded],
      [NOT_NAMED, true, 0]);
closeDialog();
act('gallery.view', { tile: 2 });
await waitFor('the viewer, unticked', () => document.querySelector('[data-gal-send]'), 20);
check('455. unticked, the viewer\'s Send to txt2img for it: enabled too',
      document.querySelector('[data-gal-send]')?.disabled, false);
(await sharedModule('viewer.mjs')).closeViewer();
globalThis.fetch = fetchBeforeChoose;

// A video gets ⋯ too (#362): Show All and Resources, and no sends into
// img2img, which take a picture.
withVideo = true;
act('gallery.refresh');
await waitFor('the grid with a video', () => tileEls().some((el) => el.querySelector('video')));
const videoTile = tileEls().findIndex((el) => el.querySelector('video'));
check('a video\'s tile has ⋯', [videoTile >= 0, !!menuButton(videoTile)], [true, true]);
act('gallery.menu', { tile: videoTile });
await waitFor('the video\'s menu', () => menuEl());
check('with Show All, Resources and Save image, and no sends into img2img: then its gallery\'s own model in this tab',
      buttons().map((b) => b.textContent.trim()), ['Show All', 'Resources', 'Save image', 'Show LoRA A LoRA in Civitai Images']);
// Save image (#130): the browser's own download of this server's route, by the image's id alone.
const savedBefore = saves.length;
buttons().find((b) => b.textContent.trim() === 'Save image')?.dispatchEvent(new window.Event('click', { bubbles: true }));
check('Save image in the menu: the browser asks this server for that image\'s original, by its id, and the menu closes',
      [saves.slice(savedBefore).map((s) => s.href), menuEl()],
      [[`http://localhost:7860/model-manager/images/save?image_id=6`], null]);

// A video's tile says so (#438): a mark on its still, as a model card's, and
// none on an image's tile, which holds its picture alone (no badge under R).
const marksIn = (el) => [...(el?.querySelectorAll('.gen-video-mark') || [])];
check('438. a video\'s tile: the mark once, right after its video; each image\'s tile: none',
      [marksIn(tileEls()[videoTile]).length, marksIn(tileEls()[videoTile])[0]?.previousElementSibling?.tagName,
       tileEls().filter((el, index) => index !== videoTile).map((el) => marksIn(el).length)],
      [1, 'VIDEO', tileEls().filter((el, index) => index !== videoTile).map(() => 0)]);
check('438. an image\'s tile holds its picture alone',
      [...(tileEls()[0]?.querySelector('.mm-generation-tile')?.children || [])].map((el) => el.tagName), ['IMG']);
// A click that starts on the mark is the tile's: it opens the viewer on the
// video. Dispatched on the mark itself - press() would click the tile.
marksIn(tileEls()[videoTile])[0]?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the viewer, from the mark', () => document.querySelector('.mm-viewer video'), 20);
check('438. a click on the mark opens the viewer on that video',
      String(document.querySelector('.mm-viewer video')?.getAttribute('src') || '').includes('/6.mp4'), true);
(await sharedModule('viewer.mjs')).closeViewer();
withVideo = false;

// In a group's preview, each video's cell carries the mark, each image's
// none; a click on one opens the group, as a click on the preview does.
withVideoGroup = true;
call('gallery.groupBy', 'model');
await waitFor('the groups, with videos', () => tileEls().length === 2 && marksIn(tileEls()[0]).length > 0, 20);
check('438. a group\'s preview: a mark on each video\'s cell, none on an image\'s',
      [...(tileEls()[0]?.querySelectorAll('.gen-group-preview > .mm-generation-tile') || [])]
          .map((cell) => marksIn(cell).length), [0, 1, 0, 1]);
const groupAsks = browses.length;
marksIn(tileEls()[0])[0]?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the group, from the mark', () => browses.length > groupAsks && lastBrowse()?.get('in_group') === '40', 20);
check('438. a click on a mark in the preview opens the group', lastBrowse()?.get('in_group'), '40');
withVideoGroup = false;
if (document.querySelector('[data-action="gallery.back"]')) act('gallery.back');
call('gallery.groupBy', '');
await waitFor('ungrouped, after the video groups', () => lastBrowse()?.get('group') === null && tileEls().length === 5);

// Show All opens the image's metadata window; Resources, labelled as the
// viewer's, its resources (#362), the gallery's own model among them, first
// under the checkpoint, and where that is all it names too (#479).
withResources = true;
act('gallery.refresh');
const tileOf = (id) => tileEls().findIndex((el) => el.innerHTML.includes(`/${id}.jpeg`));
await waitFor('the grid with resources', () => tileOf(7) >= 0 && tileOf(8) >= 0);
act('gallery.menu', { tile: tileOf(7) });
await waitFor('the menu of an image naming resources', () => menuEl());
check('an image naming another model: Resources ready, labelled as the viewer labels it',
      [buttons()[1]?.textContent.trim(), buttons()[1]?.disabled], ['Resources (3)', false]);
buttons()[1]?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the Resources dialog', () => document.querySelector('.mm-resources-modal'));
const listed = () => [...document.querySelectorAll('.mm-resources-modal .mm-res-view')].map((el) => el.textContent.trim());
check('pressed: the Resources dialog on that image, the gallery\'s own model first under the checkpoint, the menu closed',
      [listed(), menuEl()], [['Base', 'A LoRA', 'Another'], null]);
document.querySelectorAll('#mm_meta_modal').forEach((m) => { m.close?.(); m.remove(); });
act('gallery.menu', { tile: tileOf(8) });
await waitFor('the menu of an image naming only this model', () => menuEl());
check('an image naming only the gallery\'s own model: Resources ready, counting it (#479)',
      [buttons()[1]?.textContent.trim(), buttons()[1]?.disabled], ['Resources (1)', false]);
buttons()[0]?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the metadata window', () => document.querySelector('#mm_meta_modal'));
check('Show All: that image\'s metadata window, the menu closed',
      [document.querySelector('#mm_meta_modal h3')?.textContent, document.querySelector('#mm_meta_modal')?.textContent.includes('a cat 8'), menuEl()],
      ['Image Metadata', true, null]);
document.querySelectorAll('#mm_meta_modal').forEach((m) => { m.close?.(); m.remove(); });
withResources = false;

// ------------- the gallery's own model, where the image's data does not name it (#479's follow-up)
// Send in a checkpoint's gallery sends with that checkpoint whatever the image lists; the dialog
// listed only what the image's data named: no Checkpoint row, and no word that it names none.
const GALLERY_FACT = 'The image\'s data does not name this model; the image is in its gallery.';
const resDialog = () => document.querySelector('.mm-resources-modal');
const resHeads = () => [...(resDialog()?.querySelectorAll('.mm-res-head') || [])].map((h) => h.textContent.replace(/\s+/g, ' ').trim());
const resNames = () => [...(resDialog()?.querySelectorAll('.mm-res-row') || [])]
    .map((row) => row.querySelector('.mm-res-view, .mm-res-title')?.textContent.trim());
const resMarked = () => [...(resDialog()?.querySelectorAll('.mm-res-row') || [])]
    .filter((row) => [...row.querySelectorAll('.mm-res-fact-muted')].some((f) => f.textContent.includes(GALLERY_FACT)))
    .map((row) => row.querySelector('.mm-res-view, .mm-res-title')?.textContent.trim());
const closeRes = () => document.querySelectorAll('#mm_meta_modal').forEach((m) => { m.close?.(); m.remove(); });
const caseTile = (id) => tileEls().findIndex((el) => el.innerHTML.includes(`/${id}.jpeg`));
const menuResources = async (id) => {
    act('gallery.menu', { tile: caseTile(id) });
    await waitFor(`the menu of image ${id}`, () => menuEl());
    const item = buttons()[1];
    const said = [item?.textContent.trim(), item?.disabled];
    if (!item?.disabled) {
        item?.dispatchEvent(new window.Event('click', { bubbles: true }));
        await waitFor(`the dialog of image ${id}`, () => resDialog() && !resDialog().textContent.includes('Looking up'));
    } else {
        document.body.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }), { key: 'Escape' }));
    }
    return said;
};
$('gal_search').value = 'gallery cases';
press($('gal_search'));
await waitFor('the gallery cases', () => caseTile(21) >= 0 && caseTile(28) >= 0, 20);
check('1. a checkpoint\'s gallery, an image naming LoRAs and no checkpoint: ⋯ Resources counts the checkpoint too',
      await menuResources(21), ['Resources (3)', false]);
check('    a Checkpoint row for the gallery\'s model, marked as the gallery\'s; the LoRAs under Other resources',
      [resHeads(), resNames(), resMarked()], [['Checkpoint', 'Other resources 2'], ['River Base', 'Another', 'Detail'], ['River Base']]);
closeRes();
act('gallery.view', { tile: caseTile(21) });
await waitFor('the viewer on image 21', () => document.querySelector('[data-gal-resources]'));
check('    the viewer\'s Resources counts it too', document.querySelector('[data-gal-resources]')?.textContent.trim(), 'Resources (3)');
document.querySelector('[data-gal-resources]').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the dialog from the viewer', () => resDialog() && resNames().length === 3);
check('    and its dialog lists it the same way', [resNames(), resMarked()], [['River Base', 'Another', 'Detail'], ['River Base']]);
closeRes();
(await sharedModule('viewer.mjs')).closeViewer();

check('4. a LoRA\'s gallery, its version named by the image as text: one row, first, unmarked, counted once',
      [await menuResources(28), resNames(), resMarked()], [['Resources (2)', false], ['A LoRA', 'Another'], []]);
closeRes();

check('7. a checkpoint\'s gallery, the image naming another checkpoint by its version: the image\'s first, the added one last',
      [await menuResources(22), resHeads(), resNames(), resMarked()],
      [['Resources (3)', false], ['Checkpoint', 'Other resources 1'], ['Base', 'River Base', 'Another'], ['River Base']]);
await waitFor('the Send line', () => !!resDialog()?.querySelector('.mm-res-send-status')?.textContent.trim());
check('    the Send line as before: the gallery\'s own checkpoint, by its file',
      resDialog()?.querySelector('.mm-res-send-status')?.textContent.trim(), 'Sends with the image\'s own checkpoint.');
closeRes();
await menuResources(23);
check('    named by `Model` alone: its row as text first, the added one after it',
      [resHeads(), resNames(), resMarked()], [['Checkpoint', 'Other resources 1'], ['otherCheckpoint', 'River Base', 'Another'], ['River Base']]);
closeRes();
await menuResources(24);
check('    named by a hash Civitai could not answer: that row first, the added one after it',
      [resNames(), resMarked()], [['mystery_merge', 'River Base', 'Another'], ['River Base']]);
closeRes();

check('6. a gallery of a VAE Civitai files as a Checkpoint: the added row under Other resources, typed VAE',
      [await menuResources(29), resHeads(), resNames(),
       [...(resDialog()?.querySelectorAll('.mm-res-row') || [])].map((row) => row.querySelector('.mm-res-type')?.textContent)],
      [['Resources (2)', false], [], ['Clear VAE', 'Another'], ['VAE', 'LoRA']]);
closeRes();
act('gallery.send', { tile: caseTile(30) });
await waitFor('the stop for image 30', () => resDialog() && resNames().length === 3);
check('    a Send stopped for the image\'s checkpoint, in a LoRA\'s gallery: its dialog lists the LoRA, marked',
      [resHeads(), resNames(), resMarked()], [['Checkpoint', 'Other resources 2'], ['Base', 'A LoRA', 'Another'], ['A LoRA']]);
closeRes();
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
check('9. an image naming no resource, in a checkpoint\'s gallery: still no Resources button',
      await menuResources(25), ['Resources', true]);
check('12. a gallery whose version has no file in the library: no added row',
      [await menuResources(26), resNames()], [['Resources (1)', false], ['Another']]);
closeRes();
act('gallery.view', { tile: caseTile(27) });
await waitFor('the viewer on a drawn image', () => document.querySelector('[data-gal-resources]'));
document.querySelector('[data-gal-resources]').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the drawn image\'s dialog', () => resDialog() && resNames().length >= 1);
check('11. an image drawn from Civitai (Civitai mode): no gallery, no added row', resNames(), ['Another']);
closeRes();
(await sharedModule('viewer.mjs')).closeViewer();

// Send as… - the toolbar's box ticked - opens the dialog with the list: the same row, and the
// list asked as before, by what the image names alone (Question 4's B).
const listAsks = [];
const fetchBeforeCases = globalThis.fetch;
globalThis.fetch = async (url, init) => {
    if (String(url).includes('/model-manager/send/checkpoints')) {
        listAsks.push(new URL(String(url), 'http://webui').searchParams);
        return { ok: true, status: 200, json: async () => ({ success: true, checkpoints: [OWN], picked: OWN.name, loaded: null,
                                                            suggested: [], same_base: { base_model: null, names: [] }, family: 'xl' }) };
    }
    return fetchBeforeCases(url, init);
};
await tick('gallery.chooseCheckpoint', true);
act('gallery.send', { tile: caseTile(21) });
await waitFor('Send as… on image 21', () => resDialog()?.querySelector('.mm-pick-row') && resNames().length === 3);
check('2. that image\'s Send as…: the same added row, marked', [resNames(), resMarked()],
      [['River Base', 'Another', 'Detail'], ['River Base']]);
closeRes();
act('gallery.send', { tile: caseTile(25) });
await waitFor('Send as… on image 25', () => resDialog()?.querySelector('.mm-pick-row') && listAsks.length);
check('9. Send as… on the image naming no resource: the dialog, the added row alone',
      [resNames(), resMarked()], [['River Base'], ['River Base']]);
check('8. its list asked as before: no version of the image\'s, no model of the image\'s',
      [listAsks.at(-1)?.get('version_ids') || '', listAsks.at(-1)?.get('model_id') || ''], ['', '']);
closeRes();
// The dialog's own Send, its pick stopped again for the image's checkpoint: the dialog it opens keeps the row.
act('gallery.send', { tile: caseTile(30) });
await waitFor('Send as… on image 30, its pick made', () => resDialog()?.querySelector('.mm-pick-row input:checked')
    && !resDialog().querySelector('[data-action="resources.sendAgain"]')?.disabled);
const firstDialog = resDialog();
press(resDialog().querySelector('[data-action="resources.sendAgain"]'));
await waitFor('the pick stopped again', () => resDialog() && resDialog() !== firstDialog && resNames().length === 3);
check('    the dialog\'s own Send stopped again: the dialog it opens still lists the LoRA, marked',
      [resNames(), resMarked()], [['Base', 'A LoRA', 'Another'], ['A LoRA']]);
closeRes();
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
await tick('gallery.chooseCheckpoint', false);
// The same from ⋯ Resources: its Send line hands the row on too.
await menuResources(30);
await waitFor('its pick made', () => resDialog()?.querySelector('.mm-pick-row input:checked')
    && !resDialog().querySelector('[data-action="resources.sendAgain"]')?.disabled);
const menuDialog = resDialog();
press(resDialog().querySelector('[data-action="resources.sendAgain"]'));
await waitFor('its pick stopped again', () => resDialog() && resDialog() !== menuDialog && resNames().length === 3);
check('    and from ⋯ Resources: the dialog its stopped Send opens still lists the LoRA, marked',
      [resNames(), resMarked()], [['Base', 'A LoRA', 'Another'], ['A LoRA']]);
closeRes();
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
globalThis.fetch = fetchBeforeCases;
$('gal_search').value = '';
press($('gal_search'));
await waitFor('the grid again', () => caseTile(21) < 0 && tileEls()[0]?.innerHTML.includes('/1.jpeg'), 20);

// The tab switched off while it asks: its answer opens nothing.
menuHeld = new Promise((resolve) => { release = resolve; });
act('gallery.menu', { tile: 0 });
const { stopTab } = await sharedModule('loading.mjs');
stopTab('gallery');
release();
menuHeld = null;
await new Promise((resolve) => setTimeout(resolve, 40));
check('the tab switched off while it asks: no menu', menuEl(), null);
// Only a Civitai Browser image's Send is `live` (#458): this tab's pastes as before.
check('458. the Civitai Images tab\'s pastes: no live in a source the loader was handed (guard)',
      [loads.some((r) => r.source), loads.some((r) => r.source && 'live' in r.source)], [true, false]);
} catch (error) {
    check('the ⋯ menu: its button, what it asks, what it opens, what closes it', String(error), null);
}

const source = readFileSync(`${ROOT}/javascript/tabs/gallery.mjs`, 'utf8');
check('the tab loads no module of your generations\' - what both tabs use is shared/grouping.mjs',
      [/['"]generations\.mjs['"]/.test(source), /tabs\/generations/.test(source), /['"]grouping\.mjs['"]/.test(source)],
      [false, false, true]);

// Only a Civitai Browser image's Send is `live` (#458): this tab's images are
// stored, its Sends as before.
check('458. the Civitai Images tab\'s Sends: no live in a plan asked (guard)',
      [planHrefs.length > 0, planHrefs.some((h) => new URL(h, 'http://webui').searchParams.has('live'))], [true, false]);

done();
