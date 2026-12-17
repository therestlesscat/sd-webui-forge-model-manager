// Rate, in a model's "Your generations" (#257): the answer carries the card as
// the server now draws it, and the gallery's totals. The page swaps that card
// alone - where it asked for page 1 again, which took the place of every page
// Load More had added: the card just rated was gone from the page.
import { act as pressed, checker, choose, mountTab, startTab, tick, withGalleryPages } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
const { check, waitFor, done } = checker();
/** A press; of a button that is not there, a failure of its own, and the checks after it still run. */
async function act(action, data) {
    try {
        await pressed(action, data);
    } catch (error) {
        check(`${action} ${JSON.stringify(data ?? {})} is on the page`, error.message, '');
    }
}

const MODEL = {
    id: 5001, model_id: 4001, name: 'A Model', display_name: 'A Model', version_name: 'v1',
    base_model: 'SDXL 1.0', model_type: 'Checkpoint', file_path: 'C:/models/a.safetensors',
    file_name: 'a.safetensors', file_size: 1, nsfw_level: 1, has_civitai_data: true,
    local_version_count: 1, trained_words: [], tags: [],
};
const OTHER = { ...MODEL, id: 5002, model_id: 4002, display_name: 'B Model',
                file_path: 'C:/models/b.safetensors', file_name: 'b.safetensors' };

// Four generations of six images, two to a page; an image's id is its
// generation's and its place: 31 is the first of generation 3.
const rated = {};                        // image id -> the level a person gave it
const SIZE = 6;
const PAGES = { 1: [1, 2], 2: [3, 4] };
const idsOf = (g) => Array.from({ length: SIZE }, (_, n) => g * 10 + n + 1).filter((id) => !gone.has(id));
const levelOf = (id) => rated[id] ?? 1;
const lets = (mode, id) => mode === 'all' || (levelOf(id) <= 2) === (mode === 'safe');
const image = (id) => ({
    id, generation_id: Math.floor(id / 10), position: 0,
    // Image 15, the fifth of its generation, used a LoRA: no page's preview holds it.
    meta: { prompt: `a lighthouse ${id}`, ...(id === 15 ? { resources: [{ type: 'lora', name: 'lamp', weight: 1, hash: 'cccc3333' }] } : {}) },
    infotext: `a lighthouse ${id}`, url: `/model-manager/generations/images/${id}/file`, exists: true,
    mm_level: levelOf(id), user_level: rated[id] ?? null, mm_level_from_prompt: false,
});
const shared = (values) => (new Set(values).size === 1 ? values[0] : null);
function card(g, mode, whole = false) {
    const shown = idsOf(g).filter((id) => lets(mode, id));
    if (!shown.length) return null;
    return { id: g, created_at: '2026-09-28T15:30:13', mode: 'txt2img', image_count: idsOf(g).length, matching_count: shown.length,
             level: shared(shown.map(levelOf)), user_level: shared(shown.map((id) => rated[id] ?? null)),
             images: shown.slice(0, 4).map(image), ...(whole ? { all: shown.map(image) } : {}) };
}
function state(mode) {
    const all = [1, 2, 3, 4].flatMap(idsOf);
    const shown = all.filter((id) => lets(mode, id)).length;
    // One image more than the cards hold, hidden, so the banner and its switch are drawn from the start.
    return { generation_count: 4, stored_generations: 4, total: all.length + 1, filtered: shown,
             hidden_nsfw: mode === 'safe' ? all.length + 1 - shown : 0, hidden_safe: mode === 'nsfw' ? all.length - shown : 0,
             hidden_promptless: 0, nsfw_count: 1 + all.filter((id) => levelOf(id) > 2).length };
}

const gone = new Set();                  // images deleted
const asked = [];
let newServer = true;                    // false: a WebUI not restarted since the update, whose answer has no card
let held = null;                         // holds a rating's answer until it is let go
globalThis.fetch = withGalleryPages(async (url, init = {}) => {
    const href = String(url);
    const query = new URL(href, 'http://webui').searchParams;
    const reply = (body) => ({ ok: true, json: async () => JSON.parse(JSON.stringify(body)) });
    if (href.includes('/model-manager/ui-options')) return reply({ success: true });
    if (href.includes('/generations/rate')) {
        const form = Object.fromEntries(new URLSearchParams(String(init.body)));
        asked.push({ rate: form });
        const mode = form.nsfw_images;
        const g = Number(form.generation);
        const ids = form.image_id ? [Number(form.image_id)] : idsOf(g).filter((id) => lets(mode, id));
        for (const id of ids) {
            if (form.level) rated[id] = Number(form.level);
            else delete rated[id];
        }
        const answer = { success: true, rated: ids.length,
                         ...(newServer ? { card: card(g, mode, form.whole === 'true'), state: state(mode) } : {}),
                         ...(form.image_id ? { image: image(ids[0]), visible: lets(mode, ids[0]) } : {}) };
        if (held) await held.promise;
        return reply(answer);
    }
    const deleted = href.match(/\/generations\/images\/(\d+)\/delete/);
    if (deleted) {
        gone.add(Number(deleted[1]));
        return reply({ success: true, deleted_files: 0, failed: [], generation_deleted: null });
    }
    if (href.includes('/generations/page')) {
        const [number, mode] = [Number(query.get('page')), query.get('nsfw_images')];
        asked.push({ page: number, path: query.get('path') });
        const here = PAGES[number].flatMap(idsOf);
        const shown = here.filter((id) => lets(mode, id)).length;
        return reply({ success: true, generations: PAGES[number].map((g) => card(g, mode)).filter(Boolean),
                       page: { number, size: 2, generations: 2, count: here.length, shown,
                               hidden_nsfw: mode === 'safe' ? here.length - shown : 0,
                               hidden_safe: mode === 'nsfw' ? here.length - shown : 0, more: number === 1 },
                       state: state(mode) });
    }
    const all = href.match(/\/generations\/(\d+)\/images\?/);
    if (all) {
        return reply({ success: true, images: idsOf(Number(all[1])).filter((id) => lets(query.get('nsfw_images'), id)).map(image) });
    }
    if (href.includes('/models/details')) {
        const path = query.get('path');
        return reply({ success: true, model: { ...(path === OTHER.file_path ? OTHER : MODEL), images: [],
            generations_count: path === OTHER.file_path ? 9 : 4,
            images_state: { version_id: 5001, total_count: 0, filtered_count: 0, offset: 0 } } });
    }
    if (href.includes('/resolve-hashes')) {
        return reply({ success: true, deferred: [], resolved: {
            cccc3333: { version_id: 11, model_id: 10, name: 'Lamp', model_type: 'LORA', version_name: 'v1' } } });
    }
    if (href.includes('/models/versions')) return reply({ success: true, versions: [MODEL] });
    if (href.includes('/model-manager/models')) {
        return reply({ success: true, total: 2, page: 1, page_size: 20, models: [MODEL, OTHER] });
    }
    return reply({ success: true });
});

await startTab('modelManager');
document.dispatchEvent(new window.Event('DOMContentLoaded'));
document.getElementById('mm_load_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the grid', () => document.querySelector('#mm_grid .model-card'));

const cardEls = () => Array.from(document.querySelectorAll('#mm_images .mm-generation-card'));
const ids = () => cardEls().map((c) => c.dataset.generation).join(',');
const cardEl = (g) => cardEls().find((c) => c.dataset.generation === String(g));
const marks = (root) => Array.from(root?.querySelectorAll('.mm-rate-chip') || [])
    .filter((c) => c.classList.contains('mm-rate-mine')).map((c) => c.textContent.trim());
const notes = () => Array.from(document.querySelectorAll('#mm_images .model-images-list .mm-page-note')).map((n) => n.textContent.trim());
const label = () => document.querySelectorAll('#mm_images .mm-gallery-tab')[1]?.textContent.trim();
const banner = () => document.querySelector('#mm_images .mm-nsfw-warning')?.textContent.replace(/\s+/g, ' ').trim();
const asks = () => asked.map((a) => (a.rate ? 'rate' : `page ${a.page}`));

/** The gallery opened afresh on model `index`, both pages loaded, Rate ticked. */
async function bothPages(index = 0) {
    await act('modelManager.selectModel', { index });
    await waitFor('the gallery', () => document.querySelector('#mm_images .mm-gallery-tab'));
    await act('modelManager.showGalleryTab', { tab: 'generations' });
    await waitFor('page 1', () => cardEls().length > 0);
    await act('modelManager.showMoreGenerations');
    if (!document.getElementById('mm_rate_generations').checked) tick('modelManager.rateGenerations', true);
    asked.length = 0;
}

/** Load More, where a page is not loaded: before #257 a rating left page 1 alone, and the later checks had no card to rate. */
async function loadRest() {
    if (document.getElementById('mm_show_more_generations_btn')) await act('modelManager.showMoreGenerations');
    asked.length = 0;
}

// ------------------------------------------------------ a card, after Load More
await bothPages();
check('both pages are loaded', ids(), '1,2,3,4');
const others = [1, 2, 4].map(cardEl);
await act('modelManager.rateGeneration', { generation: 3, level: 2 });
check('a card of page 2 rated: the rating is all that is asked', asks(), ['rate']);
check('it names the model\'s file, the generation and the switches, and that the card is not opened',
      ['path', 'generation', 'level', 'nsfw_images', 'hide_promptless_images', 'whole', 'image_id'].map((k) => asked[0]?.rate?.[k] ?? null),
      [MODEL.file_path, '3', '2', 'safe', 'true', 'false', null]);
check('every card is still there, the rating marked on the one rated', [ids(), marks(cardEl(3))], ['1,2,3,4', ['PG-13']]);
check('the others are not drawn again', [1, 2, 4].map((g, i) => cardEl(g) === others[i]), [true, true, true]);

// --------------------------------------------------------------- an opened card
await loadRest();
await act('modelManager.showAllGeneration', { generation: 3 });
asked.length = 0;
await act('modelManager.rateGeneration', { generation: 3, level: 1 });
check('an opened card rated: it stays open, each of its images marked',
      [asks(), asked[0]?.rate?.whole, Array.from(cardEl(3)?.querySelectorAll('.mm-generation-rated') || []).map((i) => marks(i)[0])],
      [['rate'], 'true', Array(SIZE).fill('PG')]);

await choose('modelManager.nsfwMode', 'all');
await waitFor('the gallery with NSFW shown', () => asks().includes('page 1'));
await act('modelManager.showMoreGenerations');
await act('modelManager.showAllGeneration', { generation: 3 });
asked.length = 0;
const badge = () => cardEl(3)?.querySelector('.mm-generation-preview .mm-nsfw-badge')?.textContent.trim() ?? null;
check('with NSFW shown, all its images PG: no badge, PG marked on the card', [badge(), marks(cardEl(3)?.querySelector('.mm-image-left'))],
      [null, ['PG']]);
await act('modelManager.rateGeneration', { generation: 3, level: 4, image: 31 });
check('one image of it rated R: its copy in the preview has the badge, and the card marks no level, as they now differ',
      [asks(), badge(), marks(cardEl(3)?.querySelector('.mm-image-left')), marks(cardEl(3)?.querySelector('.mm-generation-rated'))],
      [['rate'], 'R', [], ['R']]);
asked.length = 0;
await act('modelManager.rateGeneration', { generation: 3, level: 4, image: 31 });
check('its rating again clears it', [badge(), asked[0]?.rate?.level], [null, '']);

// ------------------------------------------------------------ rated out of sight
await choose('modelManager.nsfwMode', 'safe');
await waitFor('the gallery with NSFW hidden', () => asks().includes('page 1'));
await act('modelManager.showMoreGenerations');
asked.length = 0;
check('each page\'s note counts its images', notes(), ['Displaying 12 images for page 1', 'Displaying 12 images for page 2']);
await act('modelManager.rateGeneration', { generation: 4, level: 8 });
check('a card rated X with NSFW hidden leaves, and no page is asked', [ids(), asks()], ['1,2,3', ['rate']]);
check('its page\'s note counts it hidden, the other page\'s is as it was',
      notes(), ['Displaying 12 images for page 1', 'Displaying 6 images for page 2 · 6 hidden due to NSFW filter']);
check('the banner counts it too, and the tab every generation, hidden or not',
      [banner()?.includes('18 match the filters (12 shown) · 7 hidden due to NSFW filter'), label()], [true, 'Your generations (4)']);

// ------------------------------------------------------------------- the viewer
await loadRest();
const viewer = () => document.querySelector('.mm-viewer');
const viewed = () => viewer()?.querySelector('.mm-viewer-image')?.getAttribute('src')?.match(/images\/(\d+)\//)?.[1];
cardEl(1)?.querySelector('img[data-view-generation-image="12"]')?.dispatchEvent(new window.Event('click', { bubbles: true }));
asked.length = 0;
await act('modelManager.rateInViewer', { level: 16 });
await waitFor('the next image', () => viewed() !== '12');
check('an image rated out of sight in the viewer: the next shows in its place, and no page is asked',
      [viewed(), asks()], ['13', ['rate']]);
check('its card shows the image after its first four, which takes the place left',
      Array.from(cardEl(1)?.querySelectorAll('[data-view-generation-image]') || []).map((i) => i.getAttribute('data-view-generation-image')),
      ['11', '13', '14', '15']);
const resources = () => cardEl(1)?.querySelector('[data-resources-generation]')?.textContent.trim();
await waitFor('its LoRA looked up', () => resources() === 'Resources (1)');
check('and counts that image\'s LoRA, looked up as a page\'s are', resources(), 'Resources (1)');
document.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'Escape' }));
await waitFor('the viewer closed', () => !viewer());

// ----------------------------------------------- the answer comes to another list
await loadRest();
/** A rating - `rating` makes it - whose answer waits while `meanwhile` happens. */
async function answeredLate(generation, level, meanwhile, rating = () => act('modelManager.rateGeneration', { generation, level })) {
    held = {};
    held.promise = new Promise((resolve) => { held.go = resolve; });
    const { go } = held;
    asked.length = 0;
    const rated = rating();
    await waitFor('the rating asked', () => asks().includes('rate'));
    held = null;
    await meanwhile();
    asked.length = 0;
    go();
    await rated;
    await new Promise((resolve) => setTimeout(resolve, 20));
}
await act('modelManager.showAllGeneration', { generation: 2 });
await answeredLate(2, 2, () => act('modelManager.showAllGeneration', { generation: 2 }));
check('its images hidden before the answer: they stay hidden, the rating marked',
      [!!cardEl(2)?.querySelector('.mm-generation-all'), marks(cardEl(2))], [false, ['PG-13']]);
await answeredLate(2, 1, () => act('modelManager.showAllGeneration', { generation: 2 }));
check('its images shown before the answer: they stay shown',
      cardEl(2)?.querySelectorAll('.mm-generation-all img').length, SIZE);
await act('modelManager.showAllGeneration', { generation: 2 });

// The Civitai images opened meanwhile: nothing of your generations is drawn over them.
const list = () => document.querySelector('#mm_images .model-images-list');
for (const [what, level] of [['still shown', 2], ['rated out of sight', 8]]) {
    await answeredLate(2, level, async () => {
        await act('modelManager.showGalleryTab', { tab: 'civitai' });
        list().insertAdjacentHTML('beforeend', '<div class="mm-page-note">a Civitai page</div>');
    });
    check(`the Civitai images opened before the answer, the card ${what}: they stay as they were`,
          [cardEls().length, list()?.querySelector('.mm-page-note')?.textContent], [0, 'a Civitai page']);
    await act('modelManager.showGalleryTab', { tab: 'generations' });
    await loadRest();
}
check('and back on your generations, the card rated out of sight is gone', !!cardEl(2), false);
idsOf(2).forEach((id) => { delete rated[id]; });
await act('modelManager.refreshGenerations');
await loadRest();

// Delete pressed in the viewer before its image's rating is answered.
cardEl(2)?.querySelector('img[data-view-generation-image="22"]')?.dispatchEvent(new window.Event('click', { bubbles: true }));
let deleting;
await answeredLate(2, null, async () => {
    viewer()?.querySelector('[data-gen-delete]')?.dispatchEvent(new window.Event('click', { bubbles: true }));
    await waitFor('the question', () => document.querySelector('.mm-delete-dialog'));
    deleting = document.querySelector('.mm-delete-dialog [data-value="true"]');
}, () => act('modelManager.rateInViewer', { level: 2 }));
deleting?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the image gone from the viewer', () => viewed() === '23');
check('an image rated, then deleted before the rating\'s answer: gone from its card, the next in the viewer',
      [viewed(), Array.from(cardEl(2)?.querySelectorAll('[data-view-generation-image]') || [])
          .map((i) => i.getAttribute('data-view-generation-image')).includes('22')], ['23', false]);
document.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'Escape' }));
await waitFor('the viewer closed', () => !viewer());

await answeredLate(2, 8, async () => {
    await choose('modelManager.nsfwMode', 'all');
    await waitFor('the gallery with NSFW shown', () => asks().includes('page 1') && cardEls().length === 2);
});
check('a switch flipped before the answer: the gallery is loaded again, and the card the old switch hid is there',
      [asks(), ids()], [['page 1'], '1,2']);
await answeredLate(2, 1, async () => {
    await act('modelManager.selectModel', { index: 1 });
    await waitFor('the other model', () => document.querySelector('#mm_images .mm-gallery-tab.active')?.textContent.includes('Civitai'));
});
check('another model opened before the answer: nothing is asked, and its gallery is as it opened',
      [asks(), cardEls().length, label()], [[], 0, 'Your generations (9)']);

// -------------------------------------------------------------- NSFW images alone
// Page 1 then holds generation 2's six, and one of generation 1's, whose other five are safe.
gone.clear();
idsOf(2).forEach((id) => { rated[id] = 8; });
await bothPages();
await choose('modelManager.nsfwMode', 'nsfw');
await waitFor('the gallery with NSFW alone', () => asks().includes('page 1'));
asked.length = 0;
await act('modelManager.rateGeneration', { generation: 2, level: 1 });
check('with NSFW images alone shown, a card rated PG leaves, and its page\'s note counts it hidden as safe',
      [cardEl(2) === undefined, asks(), notes()[0]],
      [true, ['rate'], 'Displaying 1 image for page 1 · 11 hidden as safe']);

// --------------------------------------------- the first card of each page, rated away
for (const key of Object.keys(rated)) delete rated[key];
gone.clear();
await choose('modelManager.nsfwMode', 'safe');
await bothPages();
await act('modelManager.rateGeneration', { generation: 1, level: 8 });
await act('modelManager.rateGeneration', { generation: 3, level: 8 });
check('the first card of page 1, then of page 2, rated out of sight: each page\'s own note counts its card',
      [ids(), notes()], ['2,4', ['Displaying 6 images for page 1 · 6 hidden due to NSFW filter',
                                 'Displaying 6 images for page 2 · 6 hidden due to NSFW filter']]);
await choose('modelManager.nsfwMode', 'all');
await bothPages();
gone.add(26);                            // deleted elsewhere: in the Generations tab
await act('modelManager.rateGeneration', { generation: 2, level: 1 });
check('an image deleted elsewhere, every level shown: the note counts one fewer, and calls none hidden',
      notes()[0], 'Displaying 11 images for page 1');

// --------------------------------------------------- a WebUI not restarted since
await choose('modelManager.nsfwMode', 'all');
await bothPages();
newServer = false;
const scrolls = [];
window.scrollTo = (x, y) => { scrolls.push(y); };
Object.defineProperty(window, 'scrollY', { value: 700, configurable: true });
await act('modelManager.rateGeneration', { generation: 2, level: 2 });
check('an answer with no card: the gallery is loaded again where it was, the rating marked',
      [asks(), marks(cardEl(2)), scrolls], [['rate', 'page 1'], ['PG-13'], [700]]);

done();
