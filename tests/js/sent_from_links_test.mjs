// Where one of your images says which image it was sent from (#108): the
// viewer's "Sent from" row, after Made, in the Generations tab and in a
// model's "Your generations", and the same links in the Generations tab's ⋯
// menu. What is sent and kept is sent_from_test's; the server's answer,
// tests/py/sent_from_test.py's.
//
// The page is booted with the Civitai Images tab off, then switched on, and
// each link opens the real tab: what it is asked for is read from its requests.
import { act, bootPage, checker, mountTab, press, sharedModule, tabMarkup, tabsAnswer, withGalleryPages } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
for (const tab of ['generations', 'gallery']) document.body.insertAdjacentHTML('beforeend', tabMarkup(`model_manager/ui/tab_${tab}.py`));
const { check, waitFor, done } = checker();
const byId = (id) => document.getElementById(id);

const CIVITAI = { kind: 'civitai_image', image: 4101, shown: true };
const ELSEWHERE = { kind: 'civitai_image', image: 4102, shown: false };
const OWN = { kind: 'generation_image', image: 77, name: '00012-123.png' };
const DELETED = { kind: 'generation_image', image: 78, name: null };
const image = (id, generation, from) => ({ id, generation_id: generation, position: 0, seed: id, width: 832, height: 1216,
    meta: { prompt: 'p' }, infotext: 'p\nSteps: 20', url: `/model-manager/generations/images/${id}/file`, exists: true,
    mm_level: 1, user_level: null, loras: [], checkpoint: null, ...(from ? { sent_from: from } : {}) });
const tile = (kind, id, images, extra = {}) => ({ kind, generation: { id, mode: 'txt2img', created_at: '2026-09-28T20:00:00',
    checkpoint_path: 'C:/m/a.safetensors', image_count: images.length }, matching_count: images.length, images, loras: [],
    checkpoint: { path: 'C:/m/a.safetensors', name: 'a', in_library: true, version_id: 7, model_id: 3, model_name: 'A' },
    level: 1, user_level: null, ...extra });
const task = (id, ...from) => tile('task', id, from.map((f, n) => image(id * 10 + n, id * 100 + n, f)),
                                   { task: { id: 9, checkpoints: 2, generations: [id * 100, id * 100 + 1], images: 2 } });
const TILES = [
    tile('generation', 1, [image(10, 1, CIVITAI), image(11, 1, CIVITAI)]),
    tile('generation', 2, [image(20, 2, OWN)]),
    tile('generation', 3, [image(30, 3, ELSEWHERE)]),
    tile('generation', 4, [image(40, 4, DELETED)]),
    tile('generation', 5, [image(50, 5)]),
    tile('group', 6, [image(60, 6, CIVITAI)], { group: { id: 'g', key: 'g', value: 'A group', latest: '2026-09-28T20:00:00', generations: 1 } }),
    task(7, CIVITAI, CIVITAI), task(8, CIVITAI, ELSEWHERE), task(9, CIVITAI, null),
];

const MODEL = { id: 5001, model_id: 4001, name: 'A', display_name: 'A', version_name: 'v1', base_model: 'SDXL 1.0', model_type: 'Checkpoint',
    file_path: 'C:/models/a.safetensors', file_name: 'a.safetensors', file_size: 1, nsfw_level: 1, has_civitai_data: true,
    local_version_count: 1, trained_words: [], tags: [] };
const CARD = { id: 1, created_at: '2026-09-28T15:30:13', mode: 'txt2img', image_count: 2, matching_count: 2, level: 1, user_level: null,
               images: [image(10, 1, CIVITAI), image(11, 1, CIVITAI)] };

let galleryOn = false;
const asked = { gallery: [], generations: [] };
globalThis.fetch = withGalleryPages(async (url, init = {}) => {
    const href = String(url), params = new URL(href, 'http://webui').searchParams;
    const reply = (body) => ({ ok: true, status: 200, json: async () => structuredClone(body), headers: { get: () => 'application/json' } });
    if (href.includes('/model-manager/ui-options')) {
        return reply({ success: true, samplers: [], schedulers: [], generations_enabled: true,
                       tabs: { ...tabsAnswer({ model_manager: true, generations: true }), gallery: { on: galleryOn, built: true } } });
    }
    if (href.includes('/gallery/browse')) {
        asked.gallery.push(params.get('search'));
        return reply({ success: true, seed: 1, more: false, scope: { count: 0 }, tiles: [],
                       state: { total: 1, filtered: 0, hidden_nsfw: 1, nsfw_count: 1, safe_count: 0 } });
    }
    if (href.includes('/generations/rate')) {
        const id = Number(new URLSearchParams(String(init.body)).get('image_id'));
        // As the server answers one: without what it was sent from.
        return reply({ success: true, rated: 1, visible: true, image: { ...image(id, Math.floor(id / 10)), user_level: 2, mm_level: 2 },
                       card: { ...CARD, images: CARD.images.map((i) => (i.id === id ? { ...i, user_level: 2, mm_level: 2 } : i)) },
                       state: { generation_count: 1, stored_generations: 1, total: 2, filtered: 2 } });
    }
    if (href.includes('/generations/browse')) {
        asked.generations.push(params.get('search'));
        return reply({ success: true, tiles: TILES, more: false, scope: { count: 9 },
                       state: { total: 9, filtered: 9, hidden_nsfw: 0, nsfw_count: 0 } });
    }
    if (href.includes('/generations/page')) {
        return reply({ success: true, generations: [CARD], page: { number: 1, size: 2, generations: 1, count: 2, shown: 2, more: false },
                       state: { generation_count: 1, stored_generations: 1, total: 2, filtered: 2 } });
    }
    if (href.includes('/models/details')) {
        return reply({ success: true, model: { ...MODEL, images: [], generations_count: 1,
                                               images_state: { version_id: 5001, total_count: 0, filtered_count: 0, offset: 0 } } });
    }
    if (href.includes('/models/versions')) return reply({ success: true, versions: [MODEL] });
    if (href.includes('/model-manager/models')) return reply({ success: true, total: 1, page: 1, page_size: 20, models: [MODEL] });
    return reply({ success: true });
});

await bootPage();
document.dispatchEvent(new window.Event('DOMContentLoaded'));
const loading = await sharedModule('loading.mjs');
await waitFor('the tabs', () => ['modelManager', 'generations'].every((tab) => loading.available(tab)));
await waitFor('the generations', () => document.querySelectorAll('#gen_grid .gen-tile').length === TILES.length);
for (const id of ['gen_sentinel', 'gal_sentinel']) byId(id).getBoundingClientRect = () => ({ top: 1e9 });
const click = (el) => el?.dispatchEvent(new window.Event('click', { bubbles: true }));
const key = (name) => document.dispatchEvent(Object.assign(new window.Event('keydown'), { key: name }));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ------------------------------------------------------------- the row
const viewer = () => document.querySelector('.mm-viewer');
const fields = () => [...(viewer()?.querySelectorAll('.mm-info-fields .mm-info-field') || [])];
const heading = (field) => field.querySelector('.mm-info-heading')?.textContent.trim();
const row = () => fields().find((f) => heading(f) === 'Sent from');
const drawn = () => (row() ? [row().querySelector('.mm-info-value')?.textContent.trim(), ...[...row().querySelectorAll('button')].map((b) => b.textContent.trim())] : null);
const button = (label) => [...(row()?.querySelectorAll('button') || [])].find((b) => b.textContent.trim() === label);
const tileEls = () => [...document.querySelectorAll('#gen_grid .gen-tile')];
/** The viewer on the first image of a tile; a batch's or a task's is opened from its place among the grid's images. */
async function view(index) {
    if (viewer()) key('Escape');
    click(tileEls()[1].querySelector('img'));
    await waitFor('the viewer', () => viewer());
    const at = TILES.slice(0, index).reduce((n, t) => n + t.images.length, 0) - TILES[0].images.length;
    for (let n = 0; n < Math.abs(at); n++) key(at > 0 ? 'ArrowRight' : 'ArrowLeft');
    await sleep(5);
}
await view(0);
check('a Civitai image the Civitai Images tab can show', drawn(), ['Civitai image 4101', 'Show in Civitai Images', 'View on Civitai']);
check('    after Made, before the checkpoint', fields().slice(0, 3).map(heading), ['Made', 'Sent from', 'Checkpoint']);
await view(1);
check('one of your images: its file\'s name', drawn(), ['Your image 00012-123.png', 'Show in Generations']);
await view(2);
check('a Civitai image the tab cannot show: on Civitai alone', drawn(), ['Civitai image 4102', 'View on Civitai']);
await view(3);
check('one of yours, deleted since: said, with no button', drawn(), ['One of your images, deleted since']);
await view(4);
check('one that names no image: no row', drawn(), null);
await view(5);
check('an image of a group: its own row', drawn()?.[0], 'Civitai image 4101');

// ------------------------------------------------------------- the menu
const menu = (index) => { act('generations.menu', { tile: index }); return [...document.querySelectorAll('.gen-menu [data-item]')]; };
const items = (index) => { const found = menu(index).map((b) => b.textContent.trim()).filter((l) => /sent from|Show model/.test(l)); key('Escape'); return found; };
key('Escape');
const IN_GALLERY = 'Show the image it was sent from in Civitai Images', ON_CIVITAI = 'View the image it was sent from on Civitai';
const MODELS = ['Show model in Model Manager', 'Show model in Civitai Browser', 'Show model in Civitai Images'];
check('a batch\'s menu: its links before its model\'s', items(0), [IN_GALLERY, ON_CIVITAI, ...MODELS]);
check('one of yours: in Generations', items(1), ['Show the image it was sent from in Generations', ...MODELS]);
check('one the tab cannot show: on Civitai', items(2), [ON_CIVITAI, ...MODELS]);
check('one deleted, one that names none, and a group: none', [items(3), items(4), items(5)], [MODELS, MODELS, MODELS]);
check('a task\'s: where its images were sent from one', items(6), [IN_GALLERY, ON_CIVITAI, ...MODELS]);
check('    none where they were sent from two, or one names none', [items(7), items(8)], [MODELS, MODELS]);

// ------------------------------------------------------- the tab off, and on
const OFF = 'The Civitai Images tab is turned off in the settings';
await view(0);
check('the Civitai Images tab off: greyed, saying why', [button('Show in Civitai Images')?.disabled, button('Show in Civitai Images')?.title], [true, OFF]);
key('Escape');
const greyed = menu(0).find((b) => b.textContent.trim() === IN_GALLERY);
check('    the menu\'s too', [greyed?.disabled, greyed?.title], [true, OFF]);
key('Escape');
galleryOn = true;
window.dispatchEvent(new window.CustomEvent('mm-settings-saved', { detail: {
    changed: ['model_manager_gallery_tab'], settings: { model_manager_gallery_tab: { value: true } } } }));
await waitFor('the Civitai Images tab', () => loading.available('gallery') && asked.gallery.length > 0);

/** A press; of a button that is not there, nothing, and its check fails. */
const tap = (element) => (element ? press(element) : null);
let closed = null;                       // whether the viewer was closed as the press was made, before the tab it opens
/** What a tab was asked for since a press. */
async function jump(tab, pressed) {
    const before = asked[tab].length;
    const pressing = pressed();
    closed = !viewer();
    await pressing;
    await waitFor(`the ${tab} tab to load`, () => asked[tab].length > before, 20);
    await sleep(20);
    return asked[tab].slice(before);
}
const kept = () => JSON.parse(localStorage.getItem('gen_scroll_target') || 'null') || [];
await view(0);
check('Show in Civitai Images: that image alone', await jump('gallery', () => tap(button('Show in Civitai Images'))), ['image:4101']);
check('    the viewer closed at once, and Previous Position noted at the image', [closed, kept().includes('image:10')], [true, true]);
await view(0);
key('ArrowRight');
await jump('gallery', () => tap(button('Show in Civitai Images')));
check('    from a batch\'s second image: noted at that one', [kept().includes('image:11'), kept().includes('image:10')], [true, false]);
check('    from the menu', await jump('gallery', () => click(menu(6).find((b) => b.textContent.trim() === IN_GALLERY))), ['image:4101']);
check('        noted at the task', kept().includes('image:70'), true);
await view(1);
check('Show in Generations: in the tab it is pressed in', await jump('generations', () => tap(button('Show in Generations'))), ['image:77']);
await waitFor('the generations again', () => tileEls().length === TILES.length);
const opened = [];
window.open = (...args) => { opened.push(args); return null; };
await view(2);
click(button('View on Civitai'));
key('Escape');
click(menu(0).find((b) => b.textContent.trim() === ON_CIVITAI));
check('View on Civitai: the image\'s page, in a new browser tab, from the row and from the menu',
      opened, [['https://civitai.com/images/4102', '_blank', 'noopener'], ['https://civitai.com/images/4101', '_blank', 'noopener']]);
await view(0);
await act('generations.rateInViewer', { level: 2 });
await sleep(20);
check('rated in the viewer: the row is still there', drawn()?.[0], 'Civitai image 4101');
key('Escape');

// ------------------------------------------------- a model's Your generations
click(byId('mm_load_btn'));
await waitFor('the models', () => document.querySelector('#mm_grid .model-card'));
await act('modelManager.selectModel', { index: 0 });
await waitFor('the gallery', () => document.querySelector('#mm_images .mm-gallery-tab'));
await act('modelManager.showGalleryTab', { tab: 'generations' });
await waitFor('its card', () => document.querySelector('#mm_images [data-view-generation-image="11"]'));
if (viewer()) key('Escape');
click(document.querySelector('#mm_images [data-view-generation-image="11"]'));
await waitFor('its viewer', () => viewer());
check('the Model Manager\'s viewer: the same row, after Made', [drawn(), fields().slice(0, 2).map(heading)],
      [['Civitai image 4101', 'Show in Civitai Images', 'View on Civitai'], ['Made', 'Sent from']]);
await act('modelManager.rateInViewer', { level: 2 });
await sleep(20);
check('    rated: still there', drawn()?.[0], 'Civitai image 4101');
localStorage.removeItem('mm_scroll_target');
check('    pressed: that image, in the Civitai Images tab', await jump('gallery', () => tap(button('Show in Civitai Images'))), ['image:4101']);
check('    the viewer closed at once, and Previous Position noted at the image', [closed, localStorage.getItem('mm_scroll_target')], [true, '#mm_images [data-view-generation-image="11"]']);
done();
