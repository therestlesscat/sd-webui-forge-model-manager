// The Generations tab: every image you have generated, newest first.
//
// A tile per generation - a batch its first four images, how many it has, a
// border of its own colour - or, grouped, a tile per group of images. A click
// on a batch or a group opens it in a grid of its own, in place of this one,
// with a header and Back, which lands where the grid was left; a click on an
// image opens the viewer. Every tile sends its image's own infotext to the tab
// it was made in and is deleted - a batch whole, an image alone - with its
// files only when asked. Each tile says when it was made, in its corner. The
// grid loads on as it is scrolled; only the NSFW switch applies.
import { readFileSync } from 'node:fs';
import { ROOT, act, call, checker, mountTab, saves, startTab, tabEntries, tabMarkup, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_generations.py');
// The page first: the registry listens to it when it loads.
const { provide } = await import(`file:///${ROOT}/javascript/shared/calls.mjs`);
const { check, waitFor, done } = checker();

// What a press opens, through the page's one click listener (#144).
function opens(element) {
    const opened = [];
    const before = window.open;
    window.open = (...args) => { opened.push(args); return null; };
    element?.dispatchEvent(new window.Event('click', { bubbles: true }));
    window.open = before;
    return opened;
}

// ------------------------------------------------------------- the server
// As api/generations.browse_page() answers, which generations_test.py holds
// it to: filtered first, then cut into parts - two tiles a part here.
const PART = 2;
// Its stored data as the server sends an infotext's (#409): its seed as `seed`,
// Size from its own size and the halves Forge's reading keeps, every value text.
const img = (id, generation, position, level = 1, [width, height] = [832, 1216]) => ({
    id, generation_id: generation, position, seed: 1000 + id, width, height,
    meta: { prompt: `prompt ${id}`, negativePrompt: 'blurry', steps: '20', sampler: 'Euler', cfgScale: '7',
            seed: String(1000 + id), Size: `${width}x${height}`, 'Size-1': String(width), 'Size-2': String(height),
            // Its LoRAs, as api/generations.image_resources lists them: the first image's alone here.
            ...(id === 31 ? { resources: [{ type: 'lora', name: 'sea_spray', weight: 0.8, hash: 'aaaaaaaaaa' }] } : {}) },
    infotext: `prompt ${id}\nSteps: 20, Seed: ${1000 + id}`,
    url: `/model-manager/generations/images/${id}/file`, exists: true,
    mm_level: level, mm_level_from_prompt: level > 1, user_level: null, prompt_level: level,
});
// The files a menu names, as the server's file_ref() gives them (#42): by
// version and model; a path only for a file Civitai does not know.
const ANIMA_PATH = 'C:/models/Stable-diffusion/anima.safetensors';
const ANIMA = { path: ANIMA_PATH, name: 'anima', in_library: true, version_id: 701, model_id: 70, model_name: 'Anima' };
const ANIMA_UNKNOWN = { ...ANIMA, version_id: null, model_id: null, model_name: null };
const DETAIL = { path: 'C:/models/Lora/detail.safetensors', name: 'detail', in_library: true, version_id: 801,
                 model_id: 80, model_name: 'Detail' };
const GONE = { path: 'C:/models/Lora/gone.safetensors', name: 'gone', in_library: false, version_id: null,
               model_id: null, model_name: null };
// Newest first: G3 of five (one X), G2 of one, G1 of three. Image 31's own
// checkpoint is one Civitai does not know.
let generations = [
    { generation: { id: 3, mode: 'txt2img', created_at: '2026-09-28T20:00:00', image_count: 5,
                    checkpoint_path: ANIMA_PATH },
      checkpoint: ANIMA, loras: [DETAIL, GONE],
      images: [{ ...img(31, 3, 0), checkpoint: ANIMA_UNKNOWN }, img(32, 3, 1, 8), img(33, 3, 2), img(34, 3, 3),
               img(35, 3, 4)] },
    { generation: { id: 2, mode: 'img2img', created_at: '2026-09-28T19:00:00', image_count: 1 },
      images: [img(21, 2, 0, 1, [1216, 832])] },
    { generation: { id: 1, mode: 'txt2img', created_at: '2026-09-28T18:00:00', image_count: 3 },
      images: [img(11, 1, 0), img(12, 1, 1), img(13, 1, 2)] },
];
const shownOf = (g, hide) => g.images.filter((i) => !hide || i.mm_level <= 3);
const asked = [];
const posted = [];
const rated = [];

// Grouped by size only, here - the server's groupings are generations_test.py's.
const sizeOf = (i) => `${i.width}×${i.height}`;
function browse(params) {
    // The NSFW switch's Safe mode hides explicit images; this stand-in shows every one in any other.
    const hide = (params.get('nsfw_images') || 'safe') === 'safe';
    const page = Number(params.get('page') || 1);
    const grouped = params.get('group') === 'size';
    const inGroup = params.get('in_group');
    const opened = params.get('generation');
    let rows = generations.flatMap((g) => g.images.map((i) => ({ g, i })));
    if (grouped && inGroup) rows = rows.filter((r) => sizeOf(r.i) === inGroup);
    if (opened) rows = rows.filter((r) => r.g.generation.id === Number(opened));
    const shown = rows.filter((r) => !hide || r.i.mm_level <= 3);
    const kind = opened ? 'image' : grouped && !inGroup ? 'group' : 'generation';
    const units = new Map();
    for (const r of shown) {
        const unit = kind === 'image' ? r.i.id : kind === 'group' ? sizeOf(r.i) : r.g.generation.id;
        if (!units.has(unit)) units.set(unit, []);
        units.get(unit).push(r);
    }
    const tiles = [...units.entries()].map(([unit, rs]) => ({
        kind, generation: rs[0].g.generation, matching_count: rs.length,
        images: rs.slice(0, 4).map((r) => ({ ...r.i, checkpoint_path: r.g.generation.checkpoint_path,
                                             checkpoint: r.i.checkpoint || r.g.checkpoint || null,
                                             loras: r.g.loras || [] })),
        checkpoint_path: new Set(rs.map((r) => r.g.generation.checkpoint_path)).size === 1
            ? rs[0].g.generation.checkpoint_path : null,
        checkpoint: new Set(rs.map((r) => r.g.generation.checkpoint_path)).size === 1 ? rs[0].g.checkpoint || null : null,
        loras: rs[0].g.loras || [],
        level: new Set(rs.map((r) => r.i.mm_level)).size === 1 ? rs[0].i.mm_level : null,
        user_level: new Set(rs.map((r) => r.i.user_level)).size === 1 ? rs[0].i.user_level : null,
        ...(kind === 'group' ? { group: { id: unit, value: unit, latest: rs[0].g.generation.created_at,
                                          generations: new Set(rs.map((r) => r.g.generation.id)).size } } : {}),
    }));
    const total = rows.length;
    return {
        success: true,
        tiles: tiles.slice((page - 1) * PART, page * PART),
        more: tiles.length > page * PART,
        state: { total, filtered: shown.length, hidden_nsfw: total - shown.length,
                 nsfw_count: rows.filter((r) => r.i.mm_level > 3).length,
                 nsfw_images: hide ? 'safe' : 'all', stored_generations: generations.length },
        scope: { count: shown.length, first: shown.at(-1)?.g.generation.created_at,
                 last: shown[0]?.g.generation.created_at,
                 ...(grouped ? { grouping: 'Size', value: inGroup || undefined } : {}),
                 ...(opened ? { generation: rows[0]?.g.generation } : {}) },
    };
}

// Whether a delete takes the files too, to begin with (#107); and the server not answering.
let deleteFilesSetting = false;
let uiOptionsDown = false;
// A server not yet restarted answers a batch's rating without its tile (#239).
let rateAnswersTile = true;
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, json: async () => body });
    const params = new URL(href, 'http://webui').searchParams;
    // Send's one route (#302): a plan with nothing to set up, and - this tab
    // has no loader - the image's own infotext for Forge's paste button.
    if (href.includes('/model-manager/send/plan')) {
        if (params.get('text') !== '1') return reply({ success: true, preset: null, checkpoint: null, target: [] });
        const id = Number(params.get('image'));
        return reply({ success: true, text: `prompt ${id}\nSteps: 20, Seed: ${1000 + id}`, scheduler: 'Automatic',
                       hires: false });
    }
    if (href.includes('/model-manager/ui-options')) {
        if (uiOptionsDown) throw new Error('no answer');
        return reply({ success: true, gallery_hide_nsfw: true, hide_promptless_images: true,
                       generations_delete_files: deleteFilesSetting });
    }
    if (href.includes('/generations/browse')) {
        asked.push(params);
        return reply(browse(params));
    }
    const images = href.match(/\/generations\/(\d+)\/images/);
    if (images) {
        const g = generations.find((x) => x.generation.id === Number(images[1]));
        return reply({ success: true, images: g ? shownOf(g, (params.get('nsfw_images') || 'safe') === 'safe') : [] });
    }
    if (href.includes('/generations/rate')) {
        const form = new URLSearchParams(String(init.body));
        rated.push(Object.fromEntries(form));
        const hide = (form.get('nsfw_images') || 'safe') === 'safe';
        const level = form.get('level') ? Number(form.get('level')) : null;
        const apply = (i) => { i.user_level = level; i.mm_level = level ?? i.prompt_level; };
        if (form.get('image_id')) {
            const image = generations.flatMap((g) => g.images).find((i) => i.id === Number(form.get('image_id')));
            apply(image);
            return reply({ success: true, rated: 1, image: { ...image }, visible: !hide || image.mm_level <= 3 });
        }
        const g = generations.find((x) => x.generation.id === Number(form.get('generation')));
        const shown = shownOf(g, hide);
        shown.forEach(apply);
        const answer = { success: true, rated: shown.length };
        // As the server answers since #239: the batch's tile as its level now
        // draws it - none if the switch hides it all - and the level's totals.
        if (rateAnswersTile) {
            const level = browse(new URLSearchParams({ page: '1', nsfw_images: hide ? 'safe' : 'all' }));
            answer.tile = level.tiles.find((t) => t.generation?.id === g.generation.id) || null;
            answer.state = level.state;
            answer.scope = level.scope;
        }
        return reply(answer);
    }
    const deleteImage = href.match(/\/generations\/images\/(\d+)\/delete/);
    const deleteGeneration = href.match(/\/generations\/(\d+)\/delete/);
    if (deleteImage || deleteGeneration) {
        posted.push([href.replace(/^.*\/model-manager/, ''), String(init.body)]);
        if (deleteImage) {
            for (const g of generations) g.images = g.images.filter((i) => i.id !== Number(deleteImage[1]));
        } else {
            generations = generations.filter((g) => g.generation.id !== Number(deleteGeneration[1]));
        }
        generations = generations.filter((g) => g.images.length);
        return reply({ success: true, deleted_files: 0, failed: [] });
    }
    return reply({ success: true });
};

// Forge's generation tabs, which Send pastes into (shared/send.mjs): what
// each paste carried, and where.
document.body.insertAdjacentHTML('afterbegin', `
    <div id="txt2img_prompt"><textarea></textarea></div>
    <div id="txt2img_tools"><button id="paste"></button></div>
    <div id="img2img_prompt"><textarea></textarea></div>
    <div id="img2img_tools"><button id="paste"></button></div>`);
const sent = [];
for (const mode of ['txt2img', 'img2img']) {
    document.querySelector(`#${mode}_tools #paste`).addEventListener('click', () => {
        sent.push({ infotext: document.querySelector(`#${mode}_prompt textarea`).value, mode });
    });
}
// The Model Manager, started beside this tab: what this tab opens it at, through
// the loading module (#184), watched at its entries.
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_model_manager.py'));
await startTab('modelManager');
const managerAt = await tabEntries('model_manager.mjs');
const shownFiles = [];
managerAt.showFile = (path) => { shownFiles.push(path); };
const shownVersions = [];
managerAt.showVersion = (id) => { shownVersions.push(id); };
const civitaiAsked = [];

// This DOM has no layout: the end of the grid is put where the test says,
// far below the window until it is scrolled to.
let endTop = 100000;
const sentinel = document.getElementById('gen_sentinel');
sentinel.getBoundingClientRect = () => ({ top: endTop });
window.innerHeight = 900;

// All three tabs are one page, and the Model Manager keeps its sync dialog
// in its markup, hidden: the keys took it for an open question, and did
// nothing. One is here too.
document.body.insertAdjacentHTML('beforeend', '<dialog class="mm-window"></dialog>');

// Gradio draws the tab's markup after the page is ready, and the script runs
// before it: the first load found no grid to draw into, and the tab stayed
// empty until Refresh. So the markup comes late here too.
const app = document.getElementById('generations_app');
const holder = app.parentNode;
app.remove();

// Not awaited: the tab waits for its markup, drawn below, as the page's does.
startTab('generations');
document.dispatchEvent(new window.Event('DOMContentLoaded'));
await new Promise((resolve) => setTimeout(resolve, 400));
holder.appendChild(app);

const grid = () => document.getElementById('gen_grid');
const tileEls = () => Array.from(grid().querySelectorAll('.gen-tile'));
// A tile by its generation, "g" for a folded one, "G" for a group.
const tileIds = () => tileEls().map((t) => `${t.getAttribute('data-generation')}`
    + `${t.classList.contains('gen-grouping') ? 'G' : t.classList.contains('gen-group') ? 'g' : ''}`);
const pathText = () => (document.getElementById('gen_path')?.textContent || '').replace(/\s+/g, ' ').trim();
// Nothing to click is nothing clicked: a menu that did not open fails its check, not the suite.
const click = (el) => el?.dispatchEvent(new window.Event('click', { bubbles: true }));
// The question open (#292) - not the hidden dialog put in the page above.
const dialog = () => document.querySelector('dialog.mm-question[open]');
const lastAsked = () => asked.at(-1);

await waitFor('the first part', () => tileEls().length === 2);
check('the tab fills itself once its markup is there, with no Refresh', tileEls().length, 2);
check('the newest generations first, a part at a time: a batch folded, a single image plain',
      tileIds(), ['3g', '2']);
const group = tileEls()[0];
check('a folded batch shows its first four images the filter leaves, and how many there are',
      [group.querySelectorAll('.mm-generation-tile').length, group.querySelector('.gen-count')?.textContent], [4, '×4']);
check('the NSFW images hidden as the gallery setting says', lastAsked().get('nsfw_images'), 'safe');
const clickAt = (tile) => ['action', 'tile'].map((key) => tile.querySelector('.gen-viewable, .gen-openable')?.dataset[key]);
check('a click on an image opens the viewer on it; on a batch, the batch, in a grid of its own',
      [clickAt(tileEls()[1]), clickAt(group)], [['generations.view', '1'], ['generations.open', '0']]);
check('every tile offers Send - named for the tab it was made in - and Delete, in one row',
      [Array.from(tileEls()[1].querySelectorAll('.gen-actions button')).map((b) => b.textContent.trim()),
       tileEls()[1].querySelector('.gen-actions button')?.getAttribute('title')],
      [['img2img', 'Delete'], 'Send to img2img']);
check('a wide image gets a horizontal tile, a tall one or a batch of them a vertical one',
      tileEls().map((t) => t.classList.contains('gen-wide')), [false, true]);
// A wide tile takes the columns nearest its image's width at the tiles'
// height - cropped least - from two up to four, and no more than there are.
// Columns of 200 and a gap of 12, tiles 300 high, six columns in the window:
const span = (ratio, columns = 6) => call('generations.spanFor', ratio, 200, 12, 300, columns);
check('a wide tile takes the columns nearest its image\'s width: 1216x832 two, 16:9 three, 3:1 four',
      [span(1216 / 832), span(16 / 9), span(21 / 9), span(3), span(6)], [2, 3, 3, 4, 4]);
check('never more than the window has, and a tall or square image one',
      [span(3, 3), span(3, 1), span(1), span(2 / 3)], [3, 1, 1, 1]);
check('each tile carries its image\'s shape for that', tileEls()[1].getAttribute('data-aspect'), '1.462');

// "Preserve order": every tile one column, the same size, strictly in order.
// This DOM has no layout: a grid 1300 wide, columns of 200 and a gap of 12.
const sizes = { '--gen-column-width': '200px', '--gen-gap': '12px', '--gen-image-height': '300px' };
window.getComputedStyle = () => ({ getPropertyValue: (name) => sizes[name] || '' });
grid().getBoundingClientRect = () => ({ width: 1300, top: 0 });
// Classic gives a wide tile its columns; Fast places it that wide (#240).
const wideSpan = () => {
    const tile = tileEls()[1];
    const width = parseFloat(tile.style.width);
    return tile.style.gridColumn || (width ? `span ${Math.round((width + 12) / (200 + 12))}` : '');
};
tick('generations.preserveOrder', false);
check('without it, the wide tile takes the columns nearest its image', wideSpan(), 'span 2');
tick('generations.preserveOrder', true);
check('with it, every tile is one column, wide ones too', wideSpan(), 'span 1');
check('which is remembered in this browser, and turns the grid\'s filling in off',
      [window.localStorage.getItem('mm_generations_preserve_order'), grid().classList.contains('gen-ordered')],
      ['true', true]);
tick('generations.preserveOrder', false);
check('and back', [grid().classList.contains('gen-ordered'), wideSpan()], [false, 'span 2']);
const made = new Date('2026-09-28T20:00:00').toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
check('each tile says when it was made, and its size, in its image\'s corner',
      group.querySelector('.gen-media > .gen-date')?.textContent, `${made} · 832×1216`);
check('there is no "Show every image": a tile is a generation', document.getElementById('gen_every_image'), null);
check('the banner counts what is stored, and what the NSFW switch hides',
      document.querySelector('#gen_banner .mm-nsfw-warning span')?.textContent.includes('9 images stored'), true);

// ---------------------------------------------------------------- the ⋯ menu
// More that can be done with a tile, behind ⋯ at its image's top-right -
// drawn only when there is something in it. First: its model, in the Model
// Manager, when its images share one checkpoint.
const menuEl = () => document.querySelector('.gen-menu');
const key = (name) => document.dispatchEvent(Object.assign(new window.Event('keydown'), { key: name }));
check('a tile whose images share a checkpoint has ⋯; so has one image with none recorded - its sends into img2img (#299)',
      tileEls().map((t) => !!t.querySelector('.gen-menu-btn')), [true, true]);
check('its NSFW badge moved to the left, out of ⋯\'s way: the tab\'s stylesheet says so',
      /\.gen-media \.mm-nsfw-badge \{[^}]*left: 6px/.test(readFileSync(`${ROOT}/style.css`, 'utf8')), true);
act('generations.menu', { tile: 0 });
const items = () => Array.from(menuEl()?.querySelectorAll('button') || []).map((b) => [b.textContent.trim(), b.disabled]);
// First, Save of the batch's every image (#130); its Show items after.
check('⋯ opens a menu: Save of its images, then the model in the Model Manager, the Civitai Browser and the Civitai Images, then each LoRA - '
      + 'one the library no longer has greyed, and a tab that has not started',
      items(), [['Save 5 images', false], ['Show model in Model Manager', false], ['Show model in Civitai Browser', true],
                ['Show model in Civitai Images', true], ['Show LoRA detail in Model Manager', false],
                ['Show LoRA detail in Civitai Images', true], ['Show LoRA gone in Model Manager', true]]);
check('the greyed one says why', menuEl()?.querySelectorAll('button')[6]?.getAttribute('title'),
      'gone is not in the library: deleted, moved, or never scanned');
click(menuEl()?.querySelectorAll('button')[6]);
check('and does nothing', [menuEl() !== null, shownVersions, shownFiles], [true, [], []]);
key('Escape');
check('Esc closes it', menuEl(), null);
act('generations.menu', { tile: 0 });
click(menuEl()?.querySelectorAll('button')[1]);
await waitFor('the Model Manager to be asked', () => shownVersions.length);
check('the model is asked for by its version, not its file', [shownVersions, shownFiles, menuEl()], [[701], [], null]);
// A menu an item closed at once leaves nothing behind: its click-away
// listener, added a moment later, closed the next menu (#184).
act('generations.menu', { tile: 0 });
check('a menu closed by its item leaves nothing behind: the next one opens', Boolean(menuEl()), true);
// Another tab not there: its item greyed, saying why (#184), rather than a
// click that says so after.
check('without the Civitai Browser, its item says why',
      menuEl()?.querySelectorAll('button')[2]?.getAttribute('title'), 'The Civitai Browser tab has not started yet');
key('Escape');
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_civitai_browser.py'));
await startTab('civitaiBrowser');
(await tabEntries('civitai_browser.mjs')).showModel = (query) => { civitaiAsked.push(query); };
act('generations.menu', { tile: 0 });
click(menuEl()?.querySelectorAll('button')[2]);
await waitFor('the Civitai Browser to be asked', () => civitaiAsked.length);
check('and in the Civitai Browser by its model and version', civitaiAsked, ['model:70 version:701']);
act('generations.menu', { tile: 0 });
click(menuEl()?.querySelectorAll('button')[4]);
await waitFor('the LoRA to be asked for', () => shownVersions.length > 1);
check('a LoRA by its own version', shownVersions, [701, 801]);

// ---------------------------------------------------------------- the viewer
// An image over the page, ← and → through every image in the grid's order -
// a folded batch's too - and past the last loaded, the next part, into the
// grid as well. Send and Delete below it; its details beside it.
const viewer = () => document.querySelector('.mm-viewer');
const shownId = () => viewer()?.querySelector('.mm-viewer-image')?.getAttribute('src')?.match(/images\/(\d+)\//)?.[1];

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

await call('generations.view', { tile: 0 });     // a batch: a click opens it
check('the viewer steps through the images a batch\'s tile shows, saying where it is in the batch',
      [shownId(), viewer()?.querySelector('.mm-viewer-where')?.textContent], ['31', '1 of 4 in this generation']);
check('with its details beside it: its prompts and what was recorded, and a way to the file',
      [viewer()?.querySelector('.mm-info-prompt')?.textContent, viewer()?.textContent.includes('anima.safetensors'),
       viewer()?.textContent.includes('Seed'),
       !!viewer()?.querySelector('[data-open-url$="/images/31/file"]')],
      ['prompt 31', true, true, true]);
const fullSize = Array.from(viewer()?.querySelectorAll('.mm-info-buttons > *') || [])
    .find((e) => e.textContent.trim() === 'Open full size');
check('Open full size is a button, and opens the file (#144)',
      [fullSize?.tagName, opens(fullSize).map(([url, ...rest]) => [url.endsWith('/images/31/file'), ...rest])],
      ['BUTTON', [[true, '_blank', 'noopener']]]);
// Resources and Show model, as the other viewers have them, in place of a ⋯
// menu (#267); Resources only for an image whose data names any.
const viewerButtons = () => Array.from(viewer()?.querySelectorAll('.mm-viewer-actions > button') || [])
    .map((b) => b.textContent.trim().replace(/ \(.*\)$/, ''));
check('Send, Save image (#130), Delete, then Resources and Show model below the image - no ⋯',
      [viewerButtons().filter((b) => b !== 'Resources'), viewer().querySelector('[data-gen-menu]')],
      [['Send to txt2img', 'Save image', 'Delete', 'Show model'], null]);
const resourcesButton = viewer().querySelector('[data-gen-resources]');
check('Resources, for an image whose data names its LoRAs', /^Resources/.test(resourcesButton?.textContent.trim() || ''), true);
resourcesButton?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the Resources dialog, its LoRA looked up', () => document.querySelector('.mm-resources-modal')?.textContent.includes('sea_spray'));
check('which opens the Resources dialog on them, over the viewer',
      [document.querySelector('.mm-resources-modal')?.textContent.includes('sea_spray'), !!viewer()], [true, true]);
document.querySelector('#mm_meta_modal .mm-modal-close')?.dispatchEvent(new window.Event('click', { bubbles: true }));
const showModelButton = viewer().querySelector('[data-gen-model]');
showModelButton?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the file to be asked for', () => shownFiles.length);
check('Show model shows the image\'s own checkpoint - one Civitai does not know, by its file - closing the viewer',
      [showModelButton?.disabled, shownFiles.at(-1), viewer()], [false, ANIMA_PATH, null]);
await call('generations.view', { tile: 0 });     // a batch: a click opens it
check('nothing before the first', viewer().querySelector('.mm-viewer-prev').disabled, true);
key('ArrowRight'); await settle();
check('→ steps through them', shownId(), '33');
for (let i = 0; i < 3; i++) { key('ArrowRight'); await settle(); }
check('then on to the next generation', [shownId(), viewer()?.querySelector('.mm-viewer-where')?.textContent],
      ['21', '']);
check('for an image with no checkpoint recorded, Show model is disabled, saying why',
      [viewer().querySelector('[data-gen-model]')?.disabled, viewer().querySelector('[data-gen-model]')?.title],
      [true, 'This image does not say which checkpoint it was made with']);
key('ArrowLeft'); await settle();
check('← back to the batch\'s last image', shownId(), '35');
key('ArrowRight'); await settle();
key('ArrowRight'); await settle();
await waitFor('the next part', () => shownId() === '11');
check('past the last loaded, the next part is loaded - into the grid too', [shownId(), tileIds()],
      ['11', ['3g', '2', '1g']]);
key('ArrowRight'); await settle();
key('ArrowRight'); await settle();
check('and at the very end, nothing after', [shownId(), viewer().querySelector('.mm-viewer-next').disabled],
      ['13', true]);
const wheel = (deltaY, on = viewer().querySelector('.mm-viewer-image'), more = {}) => {
    const event = Object.assign(new window.Event('wheel', { bubbles: true, cancelable: true }), { deltaY, ...more });
    on.dispatchEvent(event);
    return event.defaultPrevented;
};
check('the page under the viewer does not scroll', document.body.classList.contains('mm-modal-open'), true);
await new Promise((resolve) => setTimeout(resolve, 200));
check('the wheel is the viewer\'s, not the page\'s', wheel(-120), true);
await settle();
check('turned up, it goes back an image', shownId(), '12');
check('a small turn is not yet a step', [wheel(-20), shownId()], [true, '12']);
await new Promise((resolve) => setTimeout(resolve, 200));
wheel(120); await settle();
check('turned down, on an image', shownId(), '13');
// Over details that scroll, the wheel only scrolls them, even at their end:
// it stepped there, and a turn past the end went on to the next image (#495).
// The browser's sizes, which linkedom does not lay out, are set by hand.
const info = () => viewer().querySelector('.mm-viewer-info');
const sized = (scrollHeight, clientHeight, scrollTop) => {
    for (const [name, value] of Object.entries({ scrollHeight, clientHeight, scrollTop })) {
        Object.defineProperty(info(), name, { configurable: true, value });
    }
};
// Each turn is read against the image shown just before it, and says
// whether the viewer took it from the browser, which then scrolls nothing.
const turnOver = async (deltaY, ...size) => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    sized(...size);
    const before = shownId();
    const taken = wheel(deltaY, info()); await settle();
    return [before, shownId(), taken];
};
const [top, afterTop] = await turnOver(-120, 2000, 600, 0);
check('details that scroll, at their top: a turn up over them stays on the image', [top, afterTop], ['13', '13']);
key('ArrowLeft'); await settle();
const [bottom, afterBottom] = await turnOver(120, 2000, 600, 1400);
check('at their bottom: a turn down over them stays on the image', afterBottom, bottom);
const [middle, afterMiddle, middleTaken] = await turnOver(120, 2000, 600, 700);
check('in their middle: the turn is left to the browser, to scroll them, and stays on the image',
      [afterMiddle, middleTaken], [middle, false]);
const [flat, afterFlat, flatTaken] = await turnOver(120, 600, 600, 0);
check('details with no scrollbar: a turn over them stays on the image too, left to the browser',
      [afterFlat, flatTaken], [flat, false]);
await new Promise((resolve) => setTimeout(resolve, 200));
const beforeStrip = shownId();
const stripTaken = wheel(120, viewer().querySelector('[data-panel]')); await settle();
check('the panel\'s fold strip: a turn over it stays on the image, left to the browser',
      [shownId(), stripTaken], [beforeStrip, false]);
// What cannot scroll the details is kept from the browser: its Back, its zoom.
await new Promise((resolve) => setTimeout(resolve, 200));
const sideTaken = wheel(10, info(), { deltaX: 120 }); await settle();
check('a sideways turn over the details is kept from the browser, and stays on the image',
      [shownId(), sideTaken], [beforeStrip, true]);
await new Promise((resolve) => setTimeout(resolve, 200));
const ctrlTaken = wheel(120, info(), { ctrlKey: true }); await settle();
check('a turn with Ctrl over the details is kept from the browser, and stays on the image',
      [shownId(), ctrlTaken], [beforeStrip, true]);
key('ArrowRight'); await settle();
// Its id, to name one image when reporting what it did.
const field = (name) => Array.from(viewer().querySelectorAll('.mm-viewer-info .mm-info-field'))
    .find((f) => f.querySelector('.mm-info-heading')?.textContent === name)?.querySelector('.mm-info-value')?.textContent;
check('its details say the image\'s id', field('Image ID'), '13');
click(viewer().querySelector('[data-panel]'));
check('the details fold away, and that is remembered',
      [viewer().classList.contains('mm-viewer-collapsed'),
       window.localStorage.getItem('mm_viewer_panel_closed')], [true, 'true']);
click(viewer().querySelector('.mm-viewer-image'));
click(viewer().querySelector('.mm-viewer-info'));
check('a click on the image or its details leaves it open', !!viewer(), true);
click(viewer().querySelector('.mm-viewer-frame'));
check('a click around the image closes it', viewer(), null);
await call('generations.view', { tile: 2, image: 2 });
key('Escape');
check('Esc closes it, and gives the page its scrolling back',
      [viewer(), document.body.classList.contains('mm-modal-open')], [null, false]);
await act('generations.view', { tile: 1 });
check('and it opens again with its details folded, as left', viewer()?.classList.contains('mm-viewer-collapsed'), true);
click(viewer().querySelector('[data-panel]'));
const sentBefore = sent.length;
click(viewer().querySelector('[data-gen-send]'));
await waitFor('the paste', () => sent.length > sentBefore);
check('Send from the viewer sends that image, and closes it',
      [sent.at(-1)?.infotext.startsWith('prompt 21'), sent.at(-1)?.mode, viewer()], [true, 'img2img', null]);

// ---------------------------------------------------- a batch's own grid
// A click on a batch opens it in a grid of its own, in place of this one: its
// images, a tile each, under a header with Back. Back lands where the grid was
// left - the same tiles, the page scrolled back - loaded again only if
// something was deleted inside.
const scrolled = [];
window.scrollTo = (x, y) => scrolled.push(y);
const scrollTo = (y) => Object.defineProperty(window, 'scrollY', { value: y, configurable: true, writable: true });
scrollTo(640);
await act('generations.open', { tile: 0 });
await call('generations.loadMore');              // two tiles a part, here, at every level
check('a click on a batch opens it in a grid of its own: a tile for each of its images',
      [lastAsked().get('generation'), tileIds()], ['3', ['3', '3', '3', '3']]);
check('under a header with Back, the way here, and what it is',
      [!!document.querySelector('#gen_path button'), pathText().includes('Generations ›'),
       pathText().includes('4 images'), pathText().includes('anima.safetensors')], [true, true, true, true]);
let sentBefore2 = sent.length;
await act('generations.send', { tile: 2 });
await waitFor('the paste', () => sent.length > sentBefore2);
check('Send on one of its images sends that image\'s own infotext, to its generation\'s tab',
      [sent.at(-1).infotext, sent.at(-1).mode], ['prompt 34\nSteps: 20, Seed: 1034', 'txt2img']);

const deleting = act('generations.delete', { tile: 1 });
await waitFor('the question', () => dialog());
check('Delete asks first, offering to delete the file too',
      dialog().querySelector('h3')?.textContent, 'Delete this image?');
dialog().querySelector('[data-tick]').checked = true;
click(dialog().querySelector('[data-value="true"]'));
await deleting;
check('an image is deleted alone, with its file when asked',
      [posted.at(-1), tileIds()], [['/generations/images/33/delete', 'delete_files=true'], ['3', '3', '3']]);
scrollTo(0);
await act('generations.back');
check('Back lands where the grid was left, the page scrolled back to it', scrolled.at(-1), 640);
check('with what was deleted inside counted there', [tileIds(), tileEls()[0].querySelector('.gen-count')?.textContent],
      [['3g', '2', '1g'], '×3']);
check('and no header on the top grid', pathText(), '');

await act('generations.open', { tile: 2 });
await call('generations.loadMore');
check('another batch opens the same way', tileIds(), ['1', '1', '1']);
const loadsBefore = asked.length;
key('Escape');
await waitFor('the way back', () => pathText() === '');
check('Esc goes back too, drawing the grid again as it was, without loading it',
      [tileIds(), asked.length], [['3g', '2', '1g'], loadsBefore]);

sentBefore2 = sent.length;
await act('generations.send', { tile: 0 });
await waitFor('the paste', () => sent.length > sentBefore2);
check('Send on a batch sends its first image\'s', sent.at(-1).infotext.startsWith('prompt 31'), true);
sentBefore2 = sent.length;
await act('generations.send', { tile: 1 });
await waitFor('the paste', () => sent.length > sentBefore2);
check('and a generation made in img2img goes back to img2img', sent.at(-1).mode, 'img2img');

// ---------------------------------------------------------------- deleting
check('an image\'s Delete is red, as every delete is (#105)',
      tileEls()[1].querySelector('[data-action="generations.delete"]')?.classList.contains('danger'), true);
const cancelled = act('generations.delete', { tile: 1 });
await waitFor('the question', () => dialog());
check('with the setting off, the files box starts unticked', dialog()?.querySelector('[data-tick]')?.checked, false);
click(dialog().querySelector('[data-value="false"]'));
await cancelled;
check('cancelled, nothing is deleted', [posted.length, tileIds()], [1, ['3g', '2', '1g']]);

uiOptionsDown = true;
const unanswered = act('generations.delete', { tile: 1 });
await waitFor('the question', () => dialog());
check('the server not answering, the box starts unticked', dialog()?.querySelector('[data-tick]')?.checked, false);
click(dialog().querySelector('[data-value="false"]'));
await unanswered;
uiOptionsDown = false;

// The setting turned on since the last question: the next starts ticked (#107).
deleteFilesSetting = true;
const whole = act('generations.delete', { tile: 2 });
await waitFor('the question', () => dialog());
check('a batch is deleted whole, and says how many images',
      dialog().querySelector('h3')?.textContent, 'Delete this generation of 3 images?');
check('with the setting on, the files box starts ticked', dialog()?.querySelector('[data-tick]')?.checked, true);
const box = dialog()?.querySelector('[data-tick]');
if (box) box.checked = false;
click(dialog().querySelector('[data-value="true"]'));
await whole;
check('unticked for this one, its records only', posted.at(-1), ['/generations/1/delete', 'delete_files=false']);
check('and its tile goes', tileIds(), ['3g', '2']);

// Delete from the viewer: that image, and the viewer moves on to the next.
await call('generations.view', { tile: 0, image: 1 });
check('the viewer\'s Delete is red too', viewer()?.querySelector('[data-gen-delete]')?.classList.contains('danger'), true);
const viewDelete = (async () => { click(viewer().querySelector('[data-gen-delete]')); })();
await waitFor('the question', () => dialog());
click(dialog().querySelector('[data-value="true"]'));
await viewDelete;
await waitFor('the next image', () => shownId() === '35');
check('Delete in the viewer deletes the image shown, and shows the one after it',
      [posted.at(-1)[0], shownId(), viewer()?.querySelector('.mm-viewer-where')?.textContent],
      ['/generations/images/34/delete', '35', '2 of 2 in this generation']);
check('the box left as the setting ticked it, the file goes too', posted.at(-1)[1], 'delete_files=true');
deleteFilesSetting = false;
key('Escape');

// ---------------------------------------------------------------- grouping
// Grouped, a tile per group of images, whatever generation they are of; a
// group opens onto its generations, a generation onto its images.
await call('generations.groupBy', 'size');
check('"Group by" is remembered in this browser, and asked for',
      [window.localStorage.getItem('mm_generations_group_by'), lastAsked().get('group')], ['size', 'size']);
check('a tile per group, saying what it is', [tileIds(), tileEls().map((t) => t.querySelector('.gen-group-name')?.textContent)],
      [['3G', '2G'], ['832×1216', '1216×832']]);
check('a group has neither Send nor Delete - misleading, and too much at once - but says what it holds',
      [tileEls()[0].querySelectorAll('.gen-actions button').length,
       tileEls()[0].querySelector('.gen-group-facts')?.textContent.trim()], [0, '2 images · 1 generation']);
await act('generations.open', { tile: 0 });
check('a group opens onto its generations', [lastAsked().get('in_group'), tileIds()], ['832×1216', ['3g']]);
check('its header naming the group', pathText().includes('Size: 832×1216'), true);
await act('generations.open', { tile: 0 });
check('and a generation in it onto its images in the group, as deep as it goes',
      [lastAsked().get('in_group'), lastAsked().get('generation'), tileIds()], ['832×1216', '3', ['3', '3']]);
check('the way here all in its header', pathText().includes('Generations › Size: 832×1216 ›'), true);
await act('generations.back');
await act('generations.back');
check('Back, and Back, to the groups', tileIds(), ['3G', '2G']);
await call('generations.groupBy', '');
check('and grouped by nothing, a tile per generation again', tileIds(), ['3g', '2']);

// ---------------------------------------------------------------- the switches

await tick('generations.nsfwMode', true, { mode: 'all' });
check('the NSFW switch starts again from the first part, showing NSFW',
      [lastAsked().get('page'), lastAsked().get('nsfw_images'), tileEls()[0].querySelector('.gen-count')?.textContent],
      ['1', 'all', '×3']);   // 33 and 34 deleted above, 32 hidden until now
// NSFW only (#363): the press through the page's listener, the next request naming it.
await tick('generations.nsfwMode', true, { mode: 'nsfw' });
check('NSFW asks again from the first part, for the explicit images alone',
      [lastAsked().get('page'), lastAsked().get('nsfw_images')], ['1', 'nsfw']);
await tick('generations.nsfwMode', true, { mode: 'all' });
const before = asked.length;
await act('generations.refresh');
check('Refresh loads it again from the first part', [asked.length > before, lastAsked().get('page')], [true, '1']);

generations.push({ generation: { id: 0, mode: 'txt2img', created_at: '2026-09-28T17:00:00', image_count: 1 },
                   images: [img(1, 0, 0)] });
await act('generations.refresh');
endTop = 1000;
window.dispatchEvent(new window.Event('scroll'));
await waitFor('the next part', () => tileEls().length === 3);
check('scrolling near the end brings the next part, added after', tileIds(), ['3g', '2', '0']);
check('the last', lastAsked().get('page'), '2');
endTop = 100000;

// ---------------------------------------------------------------- rating
// "Rate": a row of NSFW levels under every image - the level it has outlined,
// your rating filled; your rating again clears it. A rated image the switch
// now hides leaves at once; a batch rated, every image of it shown.
await tick('generations.nsfwMode', true, { mode: 'safe' });
await call('generations.loadMore');
const rows = () => tileEls().map((t) => !!t.querySelector('.mm-rate'));
const chips = (tile) => Array.from(tile.querySelectorAll('.mm-rate-chip'));
const marked = (tile, cls) => chips(tile).filter((c) => c.classList.contains(cls)).map((c) => c.textContent.trim());
check('no row of levels until "Rate" is ticked', rows().every((r) => !r), true);
tick('generations.rating', true);
check('then one under every image', [rows().every(Boolean), chips(tileEls()[1]).map((c) => c.textContent.trim())],
      [true, ['PG', 'PG-13', 'R', 'X', 'XXX']]);
check('the level an image has outlined, none of them yours yet',
      [marked(tileEls()[1], 'mm-rate-current'), marked(tileEls()[1], 'mm-rate-mine')], [['PG'], []]);
await act('generations.rate', { tile: 1, level: 2 });
check('a click rates the image, and marks it as yours',
      [rated.at(-1).image_id, rated.at(-1).level, marked(tileEls()[1], 'mm-rate-mine')], ['21', '2', ['PG-13']]);
await act('generations.rate', { tile: 1, level: 2 });
check('your rating clicked again clears it', [rated.at(-1).level, marked(tileEls()[1], 'mm-rate-mine')], ['', []]);
await act('generations.rate', { tile: 1, level: 8 });
check('an image rated X, with NSFW hidden, leaves the grid at once', tileIds(), ['3g', '0']);
const loadsBeforeBatch = asked.length;
await act('generations.rate', { tile: 0, level: 2 });
check('a batch rated: every image of it the tab shows; its tile from the answer, no part asked again (#239)',
      [rated.at(-1).generation, rated.at(-1).level, asked.length - loadsBeforeBatch,
       marked(tileEls()[0], 'mm-rate-mine')], ['3', '2', 0, ['PG-13']]);
await call('generations.groupBy', 'size');
check('a group has no row: rated whole, its images are easily misrated', rows(), [false]);
await call('generations.groupBy', '');
tick('generations.rating', false);
check('unticked, the rows go', rows().every((r) => !r), true);

await act('generations.view', { tile: 1 });
check('the viewer always shows the row of levels', chips(viewer()).map((c) => c.textContent.trim()),
      ['PG', 'PG-13', 'R', 'X', 'XXX']);
await act('generations.rateInViewer', { level: 4 });
await waitFor('the viewer to move on', () => !viewer() || shownId() !== '1');
check('an image rated R there, with NSFW hidden, leaves, and the viewer goes on or closes',
      [rated.at(-1).image_id, tileIds()], ['1', ['3g']]);
key('Escape');

// A server not yet restarted answers a batch's rating without its tile: the
// grid is loaded again, as before #239.
tick('generations.rating', true);
rateAnswersTile = false;
let beforeRating = asked.length;
await act('generations.rate', { tile: 0, level: 1 });
check('an answer with no tile in it, from a server not yet restarted: the grid loaded again',
      [rated.at(-1).generation, asked.length > beforeRating, marked(tileEls()[0], 'mm-rate-mine')], ['3', true, ['PG']]);
rateAnswersTile = true;
// Rated X with NSFW hidden, every image of the batch is hidden: the answer has
// no tile, and the batch leaves the grid; the banner takes the answer's totals.
beforeRating = asked.length;
await act('generations.rate', { tile: 0, level: 8 });
const bannerAfterRating = document.getElementById('gen_banner')?.textContent;
check('a batch the switch now hides all of: it leaves the grid, and nothing is asked',
      [tileIds(), asked.length - beforeRating], [[], 0]);
await act('generations.refresh');
check('the banner as the server counts it, the same as after a reload',
      bannerAfterRating, document.getElementById('gen_banner')?.textContent);
tick('generations.rating', false);

// The head - Group by and the switches, Back, the banner - is held at the top
// while the grid scrolls, as the other tabs' banners are: one block, under
// the rule they share. The banner alone could not stick: its own box is no
// taller than it.
const head = document.querySelector('.gen-sticky-head');
const css = readFileSync(`${ROOT}/style.css`, 'utf8');
check('the switches, Back and the banner are one block, the grid outside it',
      [!!head?.querySelector('#gen_group_by'), !!head?.querySelector('#gen_path'), !!head?.querySelector('#gen_banner'),
       head?.contains(document.getElementById('gen_grid'))], [true, true, true, false]);
check('held at the top by the rule the other tabs\' banners use',
      /\.filter-banner-sticky,\s*\.gen-sticky-head\s*\{[^}]*position:\s*sticky/.test(css), true);

// ------------------------------------------------- a task of several checkpoints (#401)
// A queued task of three checkpoints made three runs: one tile for them, which
// opens onto the runs, each named by its checkpoint, and which the viewer walks
// image by image, each sent with its own run. The server's answers as
// api/generations.browse_page is to give them to a page that asks for task
// tiles, from #401's commit 2, whose tile_reading_test holds it to this shape.
const CK = (name) => ({ path: `C:/models/Stable-diffusion/${name}.safetensors`, name, in_library: true,
                         version_id: null, model_id: null, model_name: null });
const run = (id, created_at, checkpoint, ids) => ({
    generation: { id, mode: 'txt2img', created_at, image_count: ids.length, checkpoint_path: checkpoint?.path || null },
    images: ids.map((imageId, position) => ({ ...img(imageId, id, position), created_at, mode: 'txt2img',
                                              checkpoint_path: checkpoint?.path || null, checkpoint, loras: [] })),
    checkpoint,
});
// Newest first, the last checkpoint run at the top; the first run's checkpoint is one the library lacks.
const runs = [run(52, '2026-09-30T12:00:30', CK('ck_c'), [521]),
              run(51, '2026-09-30T12:00:20', CK('ck_b'), [511, 512]),
              run(50, '2026-09-30T12:00:10', null, [501])];
const taskTile = {
    kind: 'task', task: { id: 9, checkpoints: 3, generations: [52, 51, 50], images: 4 },
    generation: runs[0].generation, matching_count: 4,
    images: runs.flatMap((r) => r.images), checkpoint_path: null, checkpoint: null, loras: [], level: 1, user_level: null,
};
const batchTile = { kind: 'generation', generation: generations[0].generation, matching_count: 1,
                    images: [{ ...generations[0].images[0], checkpoint_path: ANIMA_PATH, checkpoint: ANIMA, loras: [] }],
                    checkpoint_path: ANIMA_PATH, checkpoint: ANIMA, loras: [], level: 1, user_level: null };
const runTile = (r) => ({ kind: 'generation', generation: r.generation, matching_count: r.images.length,
                          images: r.images, checkpoint_path: r.checkpoint?.path || null, checkpoint: r.checkpoint,
                          ...(r.checkpoint ? {} : { checkpoint_name: 'lacking_ck' }),
                          loras: [], level: 1, user_level: null });
const taskState = { total: 5, filtered: 5, hidden_nsfw: 0, nsfw_count: 0, nsfw_images: 'safe', stored_generations: 4 };
// The top level as the server answers it: the task's runs one tile while they
// are of two checkpoints or more, else each run a batch of its own.
const topTiles = () => {
    const left = runs.filter((r) => r.images.length);
    const named = new Set(left.map((r) => r.checkpoint?.name || 'lacking_ck'));
    if (named.size < 2) return [...left.map(runTile), batchTile];
    const images = left.flatMap((r) => r.images);
    return [{ ...taskTile, task: { ...taskTile.task, generations: left.map((r) => r.generation.id), images: images.length },
              generation: left[0].generation, matching_count: images.length, images: images.slice(0, 4) }, batchTile];
};
// As JSON comes off the wire: a copy, never the stand-in's own objects.
const answer = (body) => ({ ok: true, json: async () => structuredClone(body) });
const planAsked = [];
const answerBefore = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const params = new URL(href, 'http://webui').searchParams;
    if (href.includes('/model-manager/send/plan')) planAsked.push(params);
    if (href.includes('/generations/rate')) {
        const form = Object.fromEntries(new URLSearchParams(String(init.body)));
        rated.push(form);
        if (form.image_id) {
            // Rated X with NSFW hidden: the server's level no longer shows it.
            const id = Number(form.image_id);
            const image = runs.flatMap((r) => r.images).find((i) => i.id === id);
            runs.forEach((r) => { r.images = r.images.filter((i) => i.id !== id); });
            return answer({ success: true, rated: 1, image: { ...image, mm_level: 8, user_level: 8 }, visible: false });
        }
        // A run inside the task, as rated_batch answers: its tile, the level's totals, the task's header.
        const ran = runs.find((r) => r.generation.id === Number(form.generation));
        const inTask = form.task === '9';
        return answer({ success: true, rated: ran.images.length, tile: { ...runTile(ran), user_level: 4 }, state: taskState,
                        scope: inTask ? { count: 4, task: { id: 9, checkpoints: 3 } } : { count: 5 } });
    }
    const deleted = href.match(/\/generations\/images\/(\d+)\/delete/);
    if (deleted) runs.forEach((r) => { r.images = r.images.filter((i) => i.id !== Number(deleted[1])); });
    if (!href.includes('/generations/browse')) return answerBefore(url, init);
    asked.push(params);
    const inTask = params.get('task') === '9';
    // Answered whatever the page asks, so that a page that does not ask fails the checks, not the suite.
    const run51 = runs.find((r) => r.generation.id === Number(params.get('generation')));
    const tiles = run51 ? run51.images.map((i) => ({ kind: 'image', generation: run51.generation, matching_count: 1,
                                                     images: [i], checkpoint: run51.checkpoint, loras: [], level: 1,
                                                     user_level: null }))
        : inTask ? runs.map(runTile) : topTiles();
    return answer({ success: true, tiles, more: false, state: taskState,
                    scope: { count: inTask ? 4 : 5, first: '2026-09-28T20:00:00', last: '2026-09-30T12:00:30',
                             ...(inTask ? { task: { id: 9, checkpoints: 3 } } : {}) } });
};
await act('generations.refresh');
await waitFor('the task tile', () => tileEls().length === 2);
check('the page asks for task tiles', lastAsked().get('tasks'), '1');
const taskEl = tileEls()[0] || document.createElement('div');
check('a task of several checkpoints is one tile: folded, named by its task and checkpoints, counting its images',
      [taskEl.classList.contains('gen-task'), taskEl.dataset.task, taskEl.querySelector('.gen-group-name')?.textContent,
       taskEl.querySelector('.gen-count')?.textContent, taskEl.querySelectorAll('.mm-generation-tile').length],
      [true, '9', 'Task #9 · 3 checkpoints', '×4', 4]);
check('its row says what it holds, with no Send - which checkpoint would it send? - and its Delete',
      [taskEl.querySelector('.gen-task-count')?.textContent.trim(), !!taskEl.querySelector('[data-action="generations.send"]'),
       !!taskEl.querySelector('[data-action="generations.delete"]')], ['4 images · 3 generations', false, true]);
check('a click on it opens it, as a batch\'s does',
      taskEl.querySelector('.gen-openable')?.dataset.action, 'generations.open');
tick('generations.rating', true);
check('a rating row on a task tile, as on the batch beside it',
      [!!tileEls()[0].querySelector('.mm-rate-chip'), !!tileEls()[1].querySelector('.mm-rate-chip')], [true, true]);
tick('generations.rating', false);
// Save of its every image (#130), first in its ⋯: its generations as the tile showed them, its id naming the zip.
const saveAsked = [];
const fetchBeforeSave = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
    if (!String(url).includes('/generations/save')) return fetchBeforeSave(url, init);
    saveAsked.push(Object.fromEntries(new URLSearchParams(String(init.body))));
    return answer({ success: true, token: 'tok-9', files: 4, gone: 0, name: 'task-9.zip' });
};
// Opened only where drawn: a task tile had no ⋯ before, and a missing one fails these checks, not the suite.
const menuIf = (tile) => { if (tileEls()[tile]?.querySelector('.gen-menu-btn')) act('generations.menu', { tile }); };
menuIf(0);
check('a task tile\'s ⋯ opens with Save of its every image', items()[0], ['Save 4 images', false]);
const savesBeforeTask = saves.length;
click(menuEl()?.querySelectorAll('button')[0]);
await waitFor('the task\'s zip', () => saves.length > savesBeforeTask);
check('pressed: its generations and its id asked of the server, the token\'s zip downloaded',
      [saveAsked.at(-1)?.generation_ids, saveAsked.at(-1)?.image_ids, saveAsked.at(-1)?.task_id, saves.at(-1)?.href],
      ['52,51,50', '', '9', 'http://localhost:7860/model-manager/generations/save/tok-9']);
globalThis.fetch = fetchBeforeSave;

// The viewer walks into the task tile's images, each its own run's.
await call('generations.view', { tile: 1 });
click(viewer().querySelector('.mm-viewer-prev'));
await settle();
const madeAt = (at) => [new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }), 'txt2img'].join(' · ');
check('back from the batch, the viewer is on the task\'s last image, saying where it is in the task',
      [shownId(), viewer()?.querySelector('.mm-viewer-where')?.textContent], ['501', '4 of 4 in this task']);
check('its details are its own run\'s: when it was made, and its checkpoint - here none the library holds',
      [field('Made'), field('Checkpoint')], [madeAt('2026-09-30T12:00:10'), undefined]);
click(viewer().querySelector('.mm-viewer-prev'));
await settle();
check('the image before it is another run\'s, with that run\'s date and checkpoint',
      [shownId(), field('Made'), field('Checkpoint')], ['512', madeAt('2026-09-30T12:00:20'), 'ck_b.safetensors']);
const plansBefore = planAsked.length;
click(viewer().querySelector('[data-gen-send]'));
await waitFor('the send', () => planAsked.length > plansBefore);
check('Send from the viewer sends that image with its own run, not the task tile\'s newest',
      [planAsked.at(-1)?.get('generation'), viewer()], ['51', null]);
await settle();

// Opened: its runs, each named by its checkpoint, the task named in the path.
await call('generations.open', { tile: 0 });
await waitFor('the runs', () => tileEls().length === 3);
check('the task opens onto its runs, asking for its level by the task',
      [lastAsked().get('task'), lastAsked().get('tasks'), pathText().includes('Task #9 · 3 checkpoints')], ['9', '1', true]);
check('each run named by its checkpoint - a run of one image too - the one the library lacks by the name read for it',
      tileEls().map((t) => t.querySelector('.gen-group-name')?.textContent), ['ck_c', 'ck_b', 'lacking_ck']);
check('a run of one image opens the viewer; of two, its batch',
      tileEls().map((t) => t.querySelector('.gen-viewable, .gen-openable')?.dataset.action),
      ['generations.view', 'generations.open', 'generations.view']);
// A run opened from the task: its images, all of one checkpoint, carry no name.
await call('generations.open', { tile: 1 });
await waitFor('the run of two', () => lastAsked().get('generation') === '51' && tileEls().length === 2);
check('a run opened from the task: its images, unnamed, asked for inside the task',
      [tileEls().map((t) => !!t.querySelector('.gen-group-name')), lastAsked().get('task')], [[false, false], '9']);
await call('generations.back');
await call('generations.back');
check('Back: the task tile again', [tileEls()[0]?.dataset.task, lastAsked().get('task')], ['9', '9']);

// A run rated inside the task's level names the task, and is drawn from the
// server's answer: its tile, still named, and the task's header.
await call('generations.open', { tile: 0 });
await waitFor('the runs again', () => tileEls().length === 3 && lastAsked().get('task') === '9');
tick('generations.rating', true);
await act('generations.rate', { tile: 1, level: 4 });
check('a run\'s rating inside the task names the run and the task; its tile drawn again, named; the header the task\'s',
      [rated.at(-1)?.generation, rated.at(-1)?.task, tileEls()[1]?.querySelector('.gen-group-name')?.textContent,
       pathText().includes('4 images')], ['51', '9', 'ck_b', true]);
tick('generations.rating', false);
await call('generations.back');

// The viewer on a task tile: an image taken off it - rated X with NSFW
// hidden, or deleted - and the level is asked again (tasks=1, which the
// totals' request never sends), where it was; the viewer then shows the image
// now in the taken one's place.
const reloadsSince = (from) => asked.slice(from).filter((p) => p.get('tasks') === '1').length;
// The reload brings the totals: no request for them alone, which kept the
// viewer on the image taken off until it came.
const totalsSince = (from) => asked.slice(from).filter((p) => p.get('tasks') !== '1').length;
await waitFor('the task tile at the top', () => tileEls()[0]?.dataset.task === '9');
await call('generations.view', { tile: 0, image: 0 });
let askedBefore = asked.length;
await call('generations.rateInViewer', { level: 8 });
await waitFor('the image after it', () => shownId() === '511');
check('a rating that hides a task tile\'s image: the level asked again, the viewer on the image now in its place',
      [rated.at(-1)?.image_id, reloadsSince(askedBefore) > 0, totalsSince(askedBefore), shownId(),
       viewer()?.querySelector('.mm-viewer-where')?.textContent], ['521', true, 0, '511', '1 of 3 in this task']);
key('Escape');
// Deleting the one run of the checkpoint the library lacks leaves one
// checkpoint's runs: the task tile is that run's batch now, and the viewer
// goes on to the image in the deleted one's place - the next tile's.
await call('generations.view', { tile: 0, image: 2 });
askedBefore = asked.length;
const taskDelete = (async () => { click(viewer().querySelector('[data-gen-delete]')); })();
await waitFor('the question', () => dialog());
click(dialog().querySelector('[data-value="true"]'));
await taskDelete;
await waitFor('the image after it', () => shownId() === String(batchTile.images[0].id));
check('a viewer Delete leaving one checkpoint\'s runs: the level asked again, the task tile now its batch, the viewer on',
      [posted.at(-1)?.[0], reloadsSince(askedBefore) > 0, totalsSince(askedBefore),
       tileEls()[0]?.classList.contains('gen-task'), tileEls()[0]?.dataset.generation, shownId()],
      ['/generations/images/501/delete', true, 0, false, '51', String(batchTile.images[0].id)]);
key('Escape');
globalThis.fetch = answerBefore;

// ------------------------------------------------- what the viewer lists (#409)
// Its own rows - Size from the file, Seed from the image - and the stored
// data's fields as the server sends them: none listed twice, the stored size
// beside the file's when they differ, Forge's names for the renamed three.
const headings = () => Array.from(viewer()?.querySelectorAll('.mm-viewer-info .mm-info-field .mm-info-heading') || [])
    .map((h) => h.textContent);
const countOf = (...names) => headings().filter((h) => names.includes(h)).length;
const stored = (id, meta, own = {}) => ({ ...img(id, 900 + id, 0), ...own, meta: { prompt: `prompt ${id}`, ...meta } });
const FIELDS = [
    img(61, 961, 0),                                                            // with infotext: seed, Size and its halves
    stored(62, { seed: '1062', Size: '832x1216', 'Size-1': '832', 'Size-2': '1216' },
           { width: 1664, height: 2432 }),                                      // hires: the file is the upscale
    stored(63, { seed: '1063', Size: '900x1200', 'Size-1': '900', 'Size-2': '1200' },
           { width: 896, height: 1200 }),                                       // Forge rounded it to a multiple of 8
    stored(64, { Seed: '1003', Size: '832x1216', Model: 'model_x' }, { seed: 1003, infotext: null }),  // a file name's Seed
    stored(65, { seed: '0', Size: '832x1216', 'Size-1': '832', 'Size-2': '1216' }, { seed: null }),  // Sync images lost its 0
    stored(66, { Model: 'model_x', 'Variation seed': '5', 'Unprompted Seed': '7', Refiner: 'model_y',
                 '<b>Field</b>': '<img src=x>',
                 'Hires checkpoint': 'Use same checkpoint' }),
    stored(67, { Size: '832x1216' }, { width: null, height: null }),          // no file size known
    // Forge's paste parser adds its Hires defaults to every infotext (#495):
    // with no Hires fix run, and a run's VAE and text encoders as a list.
    stored(68, { 'Hires resize-1': 0, 'Hires resize-2': 0, 'Hires sampler': 'Use same sampler',
                 'Hires schedule type': 'Use same scheduler', 'Hires checkpoint': 'Use same checkpoint',
                 'Hires prompt': '', 'Hires negative prompt': '', 'Hires VAE/TE': ['Use same choices'],
                 'VAE/TE': ['ae.safetensors', 'clip_l.safetensors'] }),
    // Hires fix ran, the defaults beside it; and a LoRA in its resources.
    stored(69, { 'Denoising strength': 0.4, 'Hires upscaler': '4x-UltraSharp', 'Hires upscale': 2, 'Hires steps': 15,
                 'Hires sampler': 'Use same sampler', 'Hires checkpoint': 'Use same checkpoint',
                 resources: [{ type: 'LORA', name: 'Ink sketch', weight: 0.7 }] }),
];
globalThis.fetch = async (url, init = {}) => {
    if (!String(url).includes('/generations/browse')) return answerBefore(url, init);
    asked.push(new URL(String(url), 'http://webui').searchParams);
    return answer({ success: true, more: false, state: { ...taskState, total: FIELDS.length, filtered: FIELDS.length },
                    scope: { count: FIELDS.length },
                    tiles: FIELDS.map((i) => ({ kind: 'generation', matching_count: 1, images: [i], loras: [],
                                                generation: { id: i.generation_id, mode: 'txt2img',
                                                              created_at: '2026-10-01T10:00:00' },
                                                checkpoint_path: null, checkpoint: null, level: 1, user_level: null })) });
};
await act('generations.refresh');
await waitFor('the field tiles', () => tileEls().length === FIELDS.length);
const panelOf = async (tile, read) => {
    await call('generations.view', { tile });
    await settle();
    const seen = read();
    key('Escape');
    return seen;
};
check('an image with infotext: one Seed row and one Size row - its stored seed, Size and halves not listed again',
      await panelOf(0, () => [countOf('Seed'), field('Seed'), countOf('Size'), field('Size'),
                              countOf('seed', 'Size-1', 'Size-2')]),
      [1, '1061', 1, '832×1216', 0]);
check('and the stored steps, sampler and CFG scale under Forge\'s names',
      await panelOf(0, () => [field('Steps'), field('Sampler'), field('CFG scale'), countOf('steps', 'sampler', 'cfgScale')]),
      ['20', 'Euler', '7', 0]);
check('hires: one Size row, the file\'s, the size asked for beside it',
      await panelOf(1, () => [countOf('Size'), field('Size'), countOf('Size-1', 'Size-2')]),
      [1, '1664×2432 · asked 832×1216', 0]);
check('rounded to a multiple of 8: the size asked for beside the file\'s',
      await panelOf(2, () => [countOf('Size'), field('Size')]), [1, '896×1200 · asked 900×1200']);
check('a seed read from the file name: one Seed row',
      await panelOf(3, () => [countOf('Seed'), field('Seed')]), [1, '1003']);
check('a seed of 0 only the stored data kept: a Seed row reading 0, no `seed` row',
      await panelOf(4, () => [countOf('Seed'), field('Seed'), countOf('seed')]), [1, '0', 0]);
check('fields that only look alike are listed, under their own names',
      await panelOf(5, () => [field('Model'), field('Variation seed'), field('Unprompted Seed'), field('Refiner')]),
      ['model_x', '5', '7', 'model_y']);
// The Hires fix table and the paste parser's defaults (#495): the defaults
// say nothing of whether Hires fix ran, and are left out.
const hiresTable = () => Array.from(viewer()?.querySelectorAll('.mm-viewer-info table.mm-info-table') || [])
    .find((t) => t.querySelector(':scope > caption')?.textContent === 'Hires fix');
// Read from the panel's text, whatever its markup: the old panel listed each
// default as a row of its own.
const panelText = () => viewer()?.querySelector('.mm-viewer-info')?.textContent || '';
const hiresRows = () => Array.from(hiresTable()?.querySelectorAll(':scope > tbody > tr') || [])
    .map((tr) => Array.from(tr.children).map((c) => c.textContent.trim()));
check('a field\'s name and value holding markup read as text, nothing built (#495)',
      await panelOf(5, () => [field('<b>Field</b>'), viewer()?.querySelectorAll('.mm-viewer-info b, .mm-viewer-info img').length]),
      ['<img src=x>', 0]);
check('a Hires checkpoint that is the parser\'s default: no row, no Hires fix table',
      await panelOf(5, () => [panelText().includes('Hires checkpoint'), panelText().includes('Use same checkpoint'),
                              !!hiresTable()]), [false, false, false]);
check('only the parser\'s Hires defaults: no Hires row, no Hires fix table',
      await panelOf(7, () => [/Hires|Use same/.test(panelText()), !!hiresTable()]), [false, false]);
check('a run\'s VAE and text encoders, joined; the parser\'s Hires VAE/TE left out',
      await panelOf(7, () => [field('VAE/TE'), countOf('Hires VAE/TE', 'VAE/TE')]), ['ae.safetensors, clip_l.safetensors', 1]);
check('Hires fix ran: one Hires fix table - Upscaler, Upscale, Steps - its defaults left out',
      await panelOf(8, () => hiresRows()), [['Upscaler', '4x-UltraSharp'], ['Upscale', '2'], ['Steps', '15']]);
check('a generation\'s LoRA as a chip in the Generations panel',
      await panelOf(8, () => [viewer()?.querySelector('.mm-info-resources .mm-resource-lora')?.textContent.replace(/\s+/g, ' ').trim(),
                               countOf('resources')]),
      ['LoRA Ink sketch (0.7)', 0]);
check('no file size known: the stored Size, once',
      await panelOf(6, () => [countOf('Size'), field('Size')]), [1, '832x1216']);
globalThis.fetch = answerBefore;

// ------------------------------------------------------- Save image (#130)
// One of your images saved as its own file, from the route that serves it:
// in the ⋯ menu of a tile that stands for one image - an image, or a batch
// whose shown images come to one, as its tick picks it - and in the viewer,
// the image itself whichever of its kept views shows; greyed where its file
// is gone. A batch showing several saves as one zip, in a later commit.
const savedTile = (kind, images, extra = {}) => ({
    kind, matching_count: images.length, images, loras: [], checkpoint_path: null, checkpoint: null, level: 1,
    user_level: null, generation: { id: images[0].generation_id, mode: 'txt2img', created_at: '2026-10-02T10:00:00',
                                    image_count: images.length }, ...extra });
const SAVE_TILES = [
    savedTile('image', [{ ...img(71, 71, 0), inputs: { source: '/model-manager/generations/71/input/source' } }]),
    // A batch of three, two of them hidden by the filters: its tile shows one.
    savedTile('generation', [img(72, 72, 0)], { generation: { id: 72, mode: 'txt2img', created_at: '2026-10-02T10:00:00',
                                                              image_count: 3 } }),
    savedTile('image', [{ ...img(73, 73, 0), exists: false }]),
    savedTile('generation', [img(74, 74, 0), img(75, 74, 1)]),
];
globalThis.fetch = async (url, init = {}) => {
    if (!String(url).includes('/generations/browse')) return answerBefore(url, init);
    return answer({ success: true, more: false, state: { ...taskState, total: 5, filtered: 5 }, scope: { count: 5 },
                    tiles: SAVE_TILES });
};
await act('generations.refresh');
await waitFor('the tiles to save', () => tileEls().length === SAVE_TILES.length);
const saveItem = () => Array.from(menuEl()?.querySelectorAll('button') || []).find((b) => b.textContent.trim() === 'Save image');
const savedSince = (from) => saves.slice(from).map(({ href }) => href);
const FILE = (id) => `http://localhost:7860/model-manager/generations/images/${id}/file?download=1`;

act('generations.menu', { tile: 0 });
check('an image tile\'s ⋯: Resources, then Save image, then its sends into img2img',
      items().slice(0, 3).map(([label]) => label), ['Resources', 'Save image', 'Send to img2img']);
let from = saves.length;
click(saveItem());
check('Save image in it: the browser asks for that image\'s own file, as an attachment, and the menu closes',
      [savedSince(from), menuEl()], [[FILE(71)], null]);
act('generations.menu', { tile: 1 });
from = saves.length;
click(saveItem());
check('a batch of three showing one: Save image saves that one, as its tick picks it', savedSince(from), [FILE(72)]);
act('generations.menu', { tile: 2 });
check('an image whose file is gone: Save image greyed, saying why, saving nothing',
      [saveItem()?.disabled, saveItem()?.getAttribute('title')], [true, 'The image file is gone: deleted or moved']);
key('Escape');
menuIf(3);
check('a batch showing several: no Save image of one; Save of its every image instead (#130)',
      items().map(([label]) => label), ['Save 2 images']);
const batchAsked = [];
const fetchBeforeBatch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
    if (!String(url).includes('/generations/save')) return fetchBeforeBatch(url, init);
    batchAsked.push(Object.fromEntries(new URLSearchParams(String(init.body))));
    return answer({ success: true, token: 'tok-74', files: 2, gone: 0, name: 'generation-74.zip' });
};
from = saves.length;
click(menuEl()?.querySelectorAll('button')[0]);
await waitFor('the batch\'s zip', () => saves.length > from);
check('pressed: its generation asked, no task, the token\'s zip downloaded',
      [batchAsked.at(-1)?.generation_ids, batchAsked.at(-1)?.image_ids, batchAsked.at(-1)?.task_id, savedSince(from)],
      ['74', '', '', ['http://localhost:7860/model-manager/generations/save/tok-74']]);
globalThis.fetch = fetchBeforeBatch;

await call('generations.view', { tile: 0 });
await settle();
const viewerSave = () => viewer()?.querySelector('.mm-viewer-actions [data-save-url]');
check('the viewer: Save image, for the image shown', viewerSave()?.getAttribute('data-save-url'),
      '/model-manager/generations/images/71/file?download=1');
click(viewer()?.querySelector('[data-view="1"]'));
await settle();
check('its kept Source shown: Save image still saves the image itself, not the source',
      [viewer()?.querySelector('.mm-viewer-image')?.getAttribute('src')?.includes('/input/source'),
       viewerSave()?.getAttribute('data-save-url')], [true, '/model-manager/generations/images/71/file?download=1']);
key('Escape');
// Pressed on an image not saved this moment - the menu just saved 71, and a
// second save of one address within 2 s is the first one's (core.mjs saveFile).
await call('generations.view', { tile: 3 });
await settle();
from = saves.length;
click(viewerSave());
check('pressed: the browser asks for the image\'s own file, the viewer staying open',
      [savedSince(from), !!viewer()], [[FILE(74)], true]);
key('Escape');
await call('generations.view', { tile: 2 });
await settle();
const goneSave = Array.from(viewer()?.querySelectorAll('.mm-viewer-actions > button') || [])
    .find((b) => b.textContent.trim() === 'Save image');
check('the viewer on an image whose file is gone: Save image greyed, saying why',
      [goneSave?.disabled, goneSave?.getAttribute('title'), goneSave?.hasAttribute('data-save-url')],
      [true, 'The image file is gone: deleted or moved', false]);
key('Escape');
globalThis.fetch = answerBefore;

done();
