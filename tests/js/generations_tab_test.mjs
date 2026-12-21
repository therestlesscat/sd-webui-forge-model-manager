// The gallery's second tab: your own generations with the open model.
//
// Each model opens on its Civitai images; the tab beside them says how many
// generations there are, and opened, shows a card per generation - one image
// filling the card's image column, as most are, two to four sharing it, and
// "Show images (N)" for the rest. An image opens full size by its record's address;
// one whose file is gone says so and opens nothing. Send pastes the infotext
// of the first image the card shows (#236), as Forge's PNG Info does, and Delete removes the
// record - and the files only with the box beside it ticked.
import { ROOT, act, checker, mountTab, saves, startTab, tick, withGalleryPages } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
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

const MODEL = {
    id: 5001, model_id: 4001, name: 'A Model', display_name: 'A Model',
    version_name: 'v1', base_model: 'SDXL 1.0', model_type: 'Checkpoint',
    file_path: 'C:/models/a.safetensors', file_name: 'a.safetensors',
    file_size: 1, nsfw_level: 1, has_civitai_data: true, local_version_count: 1,
    trained_words: [], tags: [],
};
const OTHER = { ...MODEL, id: 5002, model_id: 4002, display_name: 'B Model',
                file_path: 'C:/models/b.safetensors', file_name: 'b.safetensors' };

const image = (id, generation, extra = {}) => ({
    id, generation_id: generation, position: 0, seed: 1000 + id, width: 832, height: 1216,
    meta: { prompt: `a lighthouse ${id}`, negativePrompt: 'blurry', steps: '30',
            sampler: 'DPM++ 2M', 'Schedule type': 'Karras', seed: String(1000 + id) },
    infotext: `a lighthouse ${id}`, url: `/model-manager/generations/images/${id}/file`,
    exists: true, mm_level: 1, mm_level_from_prompt: false,
    // The card's sampler and schedule type, as the server stamps them beside the level (#302).
    mm_sampler: 'DPM++ 2M', mm_scheduler: 'Karras', ...extra,
});
const CARDS = [
    { id: 1, created_at: '2026-09-28T15:30:13', mode: 'txt2img', image_count: 1, matching_count: 1,
      infotext: 'a lighthouse 1\nSteps: 30, Sampler: DPM++ 2M, Schedule type: Karras',
      images: [image(11, 1, { infotext: 'a lighthouse 11\nSteps: 30, Sampler: DPM++ 2M, Schedule type: Karras' })] },
    { id: 2, created_at: '2026-09-28T15:40:00', mode: 'img2img', image_count: 6, matching_count: 6,
      infotext: 'a harbour\nSteps: 30',
      images: [image(21, 2, { infotext: 'a lighthouse 21\nSteps: 30' }), image(22, 2, { exists: false }),
               image(23, 2), image(24, 2)] },
];
// The first generation used two LoRAs: its images list them, as a Civitai image lists its resources.
// The second is the version whose gallery this is (#479).
CARDS[0].images[0].meta.resources = [{ type: 'lora', name: 'add_detail', weight: 0.6, hash: 'aaaa1111' },
                                     { type: 'lora', name: 'a_model', weight: 1, hash: 'bbbb1111' }];
// Its stored sampler and schedule type other than the server's reading beside
// them, so a panel shows which it read (#495).
Object.assign(CARDS[0].images[0].meta, { sampler: 'Euler a', 'Schedule type': 'Exponential',
                                         '<b>Field</b>': '<img src=x>' });
const STATE = { offset: 0, generation_count: 2, total: 7, filtered: 7, hidden_nsfw: 0,
                hidden_promptless: 0, hidden: 0, nsfw_count: 0, promptless_count: 0 };

const asked = [];
const ratings = [];
let deleteBody = null;
// Whether a delete takes the files too, to begin with (#107).
let deleteFilesSetting = false;
let chooseSetting = false;               // Choose the checkpoint at every Send (#377)
let planStops = false;                   // the plan answers the checkpoint is missing, whichever is sent with
const PICK = { name: 'pick_v1.safetensors [aa]', file: 'pick_v1.safetensors', family: 'xl', read: true, supported: true,
               model: 'Pick', version: 'v1', base_model: 'SDXL 1.0' };
globalThis.fetch = withGalleryPages(async (url, init = {}) => {
    const href = String(url);
    asked.push(href);
    const reply = (body) => ({ ok: true, json: async () => body });
    if (href.includes('/ui-options')) {
        return reply({ success: true, samplers: [], schedulers: [], has_api_key: true, choose_checkpoint: chooseSetting,
                       image_browsing: 'continuous', generations_delete_files: deleteFilesSetting });
    }
    // Send's text where the tab has no loader, as the server builds it (#302):
    // the image's own infotext, the first image where none is named.
    if (href.includes('/model-manager/send/plan') && href.includes('text=1')) {
        const params = new URL(href, 'http://webui').searchParams;
        const card = CARDS.find((c) => c.id === Number(params.get('generation')));
        const first = card?.images.find((i) => i.id === Number(params.get('image'))) || card?.images[0];
        // A prompts-only image's is built from its data (#408): its prompt, here.
        return reply({ success: true, text: first?.infotext || first?.meta?.prompt,
                       scheduler: 'Automatic', hires: false });
    }
    if (planStops && href.includes('/model-manager/send/plan')) {
        return reply({ success: true, kind: 'generation', target: [], modules_missing: [],
                       checkpoint_problem: { reason: 'missing', name: 'gone_v1' } });
    }
    if (href.includes('/model-manager/send/checkpoints')) {
        return reply({ success: true, checkpoints: [PICK], suggested: [], picked: null, loaded: null,
                       same_base: { base_model: null, names: [] }, family: 'xl' });
    }
    if (href.includes('/model-manager/generations/page')) {
        const cards = CARDS.filter((c) => !c.deleted);
        const shown = cards.reduce((n, c) => n + c.matching_count, 0);
        return reply({ success: true, generations: cards,
                       page: { number: 1, size: 100, generations: cards.length, count: shown, shown,
                               hidden_nsfw: 0, hidden_promptless: 0, more: false, error: null },
                       state: { ...STATE, generation_count: cards.length, stored_generations: cards.length } });
    }
    if (href.match(/\/model-manager\/generations\/2\/images/)) {
        // Image 22's file is gone, as on the card.
        return reply({ success: true, images: [21, 22, 23, 24, 25, 26].map((id) => image(id, 2, id === 22 ? { exists: false } : {})) });
    }
    if (href.includes('/model-manager/resolve-hashes')) {
        return reply({ success: true, deferred: [], resolved: {
            aaaa1111: { version_id: 11, model_id: 10, name: 'Add Detail', model_type: 'LORA', version_name: 'v1' },
            bbbb1111: { version_id: 5001, model_id: 4001, name: 'A Model', model_type: 'LORA', version_name: 'v1' } } });
    }
    if (href.includes('/model-manager/generations/rate')) {
        const form = Object.fromEntries(new URLSearchParams(String(init.body)));
        ratings.push(form);
        const level = form.level ? Number(form.level) : null;
        if (form.image_id) {
            // The card it is of, as the server now draws it, opened (#257): X, with NSFW hidden, is not in it.
            const all = [21, 22, 23, 24, 25, 26].filter((id) => !(level > 3) || id !== Number(form.image_id)).map((id) => image(id, 2));
            return reply({ success: true, rated: 1, visible: !(level > 3),
                           image: image(Number(form.image_id), 2, { mm_level: level ?? 1, user_level: level }),
                           card: { ...CARDS[1], matching_count: all.length, images: all.slice(0, 4), all },
                           state: { ...STATE, stored_generations: 1 } });
        }
        Object.assign(CARDS[1], { level, user_level: level });
        return reply({ success: true, rated: 6 });
    }
    if (href.includes('/model-manager/generations/1/delete')) {
        deleteBody = String(init.body || '');
        CARDS[0].deleted = true;
        return reply({ success: true, deleted_files: 1, failed: [] });
    }
    if (href.includes('/models/details')) {
        const path = new URL(href, 'http://webui').searchParams.get('path');
        return reply({ success: true, model: { ...MODEL, file_path: path,
            images: [{ id: 99, url: 'https://example.invalid/99.jpeg', browsingLevel: 1, mm_level: 1,
                       meta: { prompt: 'a civitai image' } }],
            images_state: { version_id: 5001, total_count: 1, filtered_count: 1, offset: 0,
                            nsfw_images: 'safe', hide_promptless_images: true },
            generations_count: path.endsWith('a.safetensors') ? 2 : 0 } });
    }
    if (href.includes('/models/versions')) return reply({ success: true, versions: [MODEL] });
    if (href.includes('/model-manager/models')) {
        return reply({ success: true, total: 2, page: 1, page_size: 20, models: [MODEL, OTHER] });
    }
    return reply({ success: true });
});
let confirms = 0;
window.confirm = globalThis.confirm = () => { confirms += 1; return true; };
// The delete question every gallery of your own images asks (shared/viewer.mjs).
const deleteDialog = () => document.querySelector('.mm-delete-dialog');
const press = (el) => el?.dispatchEvent(new window.Event('click', { bubbles: true }));

// Each generation tab's prompt and paste button, for Send.
document.body.insertAdjacentHTML('beforeend', `
    <div id="txt2img_prompt"><textarea></textarea></div>
    <div id="txt2img_tools"><button id="paste"></button></div>
    <div id="img2img_prompt"><textarea></textarea></div>
    <div id="img2img_tools"><button id="paste"></button></div>`);
const pasted = { txt2img: 0, img2img: 0 };
const pastedText = { txt2img: null, img2img: null };
for (const tab of ['txt2img', 'img2img']) {
    document.querySelector(`#${tab}_tools #paste`).addEventListener('click', () => {
        pasted[tab] += 1;
        // As Forge's paste does: the text read, its settings line taken out of the prompt box.
        const box = document.querySelector(`#${tab}_prompt textarea`);
        pastedText[tab] = box.value;
        const lines = box.value.split('\n');
        if (lines.length > 1) box.value = lines.slice(0, -1).join('\n');
    });
}

await startTab('modelManager');
document.dispatchEvent(new window.Event('DOMContentLoaded'));
document.getElementById('mm_load_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the grid', () => document.querySelectorAll('#mm_grid .model-card').length > 0);
await act('modelManager.selectModel', { index: 0 });
await waitFor('the gallery', () => document.querySelector('#mm_images .mm-gallery-tab'));

const tabs = () => Array.from(document.querySelectorAll('#mm_images .mm-gallery-tab'))
    .map((t) => [t.textContent.trim(), t.classList.contains('active')]);
const cards = () => document.querySelectorAll('#mm_images .mm-generation-card');

check('the model opens on its Civitai images, the tab beside them counting its generations',
      tabs(), [['Civitai images', true], ['Your generations (2)', false]]);

await act('modelManager.showGalleryTab', { tab: 'generations' });
await waitFor('the cards', () => cards().length === 2);
check('opened, it asks for the open model\'s generations',
      asked.some((u) => u.includes('/generations/page') && u.includes('a.safetensors')), true);
check('and draws a card per generation', cards().length, 2);
check('410. a card with infotext has its Send and Send as… enabled',
      ['.mm-send-btn', '.mm-send-as-btn'].map((s) => cards()[0].querySelector(s)?.disabled), [false, false]);
check('page 1 of them, ending with its note - which says nothing of Civitai, as none come from it',
      Array.from(document.querySelectorAll('#mm_images .mm-page-note')).map((n) => n.textContent.trim()),
      ['Displaying 7 images for page 1']);
check('and, the last page, no Load More', !!document.getElementById('mm_show_more_generations_btn'), false);
check('one image fills the card\'s image column, as most generations are one',
      cards()[0].querySelector('.mm-generation-preview').className.includes('preview-1'), true);
check('four share it', cards()[1].querySelector('.mm-generation-preview').className.includes('preview-4'), true);

const firstImage = cards()[0].querySelector('img');
check('an image opens in the viewer, by its record',
      firstImage.getAttribute('data-view-generation-image'), '11');
const missing = cards()[1].querySelectorAll('.mm-generation-tile img')[1];
check('one whose file is gone says so, and opens nothing',
      [missing.getAttribute('alt'), missing.hasAttribute('data-view-generation-image')], ['Image unavailable', false]);
check('the card says when, how, and how many',
      cards()[1].querySelector('.mm-generation-when').textContent.includes('img2img · 6 images'), true);
check('with the settings as a Civitai image\'s card shows them',
      cards()[0].querySelector('.mm-image-params').textContent.includes('Sampler: DPM++ 2M'), true);

const buttons = (card) => Array.from(card.querySelectorAll('.mm-image-actions button'))
    .map((b) => b.textContent.trim());
check('a generation shown whole has no "Show images"', buttons(cards()[0]).some((b) => b.startsWith('Show images')), false);
check('one with more than its preview has, with how many', buttons(cards()[1]).includes('Show images (6)'), true);
const firstGeneration = cards()[0];
await act('modelManager.showAllGeneration', { generation: 2 });
check('only that card is drawn again: the others stay as they were',
      [cards()[0] === firstGeneration, firstGeneration.isConnected], [true, true]);
check('which shows all of them, in the card',
      cards()[1].querySelectorAll('.mm-generation-all img').length, 6);
check('and then offers to hide them again', buttons(cards()[1]).includes('Hide images (6)'), true);

// Resources: what a generation used, as a Civitai image's card offers it.
await waitFor('the Resources button', () => buttons(cards()[0]).includes('Resources (2)'));
check('a card whose images used LoRAs offers Resources, counting them, the gallery\'s own too (#479); one that used none, nothing',
      [buttons(cards()[0]).includes('Resources (2)'), buttons(cards()[1]).some((b) => b.startsWith('Resources'))],
      [true, false]);
await act('modelManager.showGenerationResources', { generation: 1 });
const resourceLines = () => Array.from(document.querySelectorAll('.mm-resources-modal .mm-res-line'))
    .map((n) => n.textContent.replace(/\s+/g, ' ').trim());
check('which opens the Resources dialog on them, as a Civitai image\'s does, the gallery\'s own first',
      resourceLines(), ['A Model v1', 'Add Detail v1']);
document.querySelectorAll('#mm_meta_modal').forEach((overlay) => overlay.close());
// Your generations are sent as recorded, not with the gallery's model: one not naming it has no
// row added for it, as a Civitai image of the gallery has (#479's follow-up).
const usedBoth = CARDS[0].images[0].meta.resources;
CARDS[0].images[0].meta.resources = usedBoth.slice(0, 1);
await act('modelManager.showGenerationResources', { generation: 1 });
check('11. a generation not naming the gallery\'s model: no row added for it', resourceLines(), ['Add Detail v1']);
document.querySelectorAll('#mm_meta_modal').forEach((overlay) => overlay.close());
CARDS[0].images[0].meta.resources = usedBoth;

// The viewer: a click on an image opens it on the images the cards show, each
// with its own Send, Resources, Delete and rating.
const viewer = () => document.querySelector('.mm-viewer');
cards()[0].querySelector('img[data-view-generation-image]').dispatchEvent(new window.Event('click', { bubbles: true }));
check('a click on an image opens the viewer on it',
      [!!viewer(), viewer()?.querySelector('.mm-viewer-image')?.getAttribute('src')],
      [true, 'http://localhost:7860/model-manager/generations/images/11/file']);
check('with its own Send, Send as… (#377), Resources, Save image (#130) and Delete, and its rating row, below it',
      [Array.from(viewer().querySelectorAll('.mm-viewer-actions > button')).map((b) => b.textContent.trim()),
       viewer().querySelectorAll('.mm-viewer-actions .mm-rate-chip').length],
      [['Send to txt2img', 'Send as…', 'Resources (2)', 'Save image', 'Delete'], 5]);
// Save image (#130): the image shown, as its own file; the cards themselves draw no Save.
check('Save image saves the image shown, its own file, as an attachment',
      viewer().querySelector('.mm-viewer-actions [data-save-url]')?.getAttribute('data-save-url'),
      '/model-manager/generations/images/11/file?download=1');
const savedFrom = saves.length;
viewer().querySelector('.mm-viewer-actions [data-save-url]')?.dispatchEvent(new window.Event('click', { bubbles: true }));
check('pressed: the browser asks for that image\'s own file, the viewer staying open',
      [saves.slice(savedFrom).map(({ href }) => href), !!viewer()],
      [['http://localhost:7860/model-manager/generations/images/11/file?download=1'], true]);
check('the cards draw no Save', [!!document.querySelector('#mm_images .mm-generation-card [data-save-url]'),
                                 Array.from(document.querySelectorAll('#mm_images .mm-generation-card .mm-image-actions > button'))
                                     .some((b) => b.textContent.trim().startsWith('Save'))], [false, false]);
press(viewer().querySelector('[data-gen-resources]'));
await waitFor('the dialog from the viewer\'s Resources', () => resourceLines().length);
check('479. the viewer\'s Resources: the same list, the gallery\'s own first', resourceLines(), ['A Model v1', 'Add Detail v1']);
document.querySelectorAll('#mm_meta_modal').forEach((overlay) => overlay.close());
press(viewer().querySelector('[data-gen-send-as]'));
await waitFor('the dialog from the viewer', () => document.querySelector('.mm-resources-modal [data-action="resources.chooseTick"]'));
await new Promise((resolve) => setTimeout(resolve, 20));
check('30. the viewer\'s Send as…: closes the viewer, as Send does, and opens the dialog to pick',
      [!!viewer(), !!document.querySelector('.mm-resources-modal')], [false, true]);
check('    the gallery\'s own model first there too (#479)', resourceLines(), ['A Model v1', 'Add Detail v1']);
document.querySelectorAll('#mm_meta_modal').forEach((overlay) => overlay.close());
cards()[0].querySelector('img[data-view-generation-image]').dispatchEvent(new window.Event('click', { bubbles: true }));
check('its Delete is red, as every delete is (#105)',
      viewer().querySelector('[data-gen-delete]')?.classList.contains('danger'), true);
deleteFilesSetting = true;
press(viewer().querySelector('[data-gen-delete]'));
await waitFor('the question', () => deleteDialog());
check('with the setting on, its question starts with the files box ticked (#107)',
      deleteDialog()?.querySelector('[data-tick]')?.checked, true);
press(deleteDialog()?.querySelector('[data-value="false"]'));
deleteFilesSetting = false;
// The Generations tab's panel for the same image (#495): when it was made,
// its id, and its data's own sampler and schedule type - not the server's
// reading, which this answer carries and the Generations tab's does not.
const panelField = (name) => Array.from(viewer().querySelectorAll('.mm-viewer-info .mm-info-field'))
    .find((f) => f.querySelector('.mm-info-heading')?.textContent === name)?.querySelector('.mm-info-value')?.textContent;
check('its details, as the Generations tab draws them: when it was made, its id, its data\'s own sampler and schedule type',
      [panelField('Made'), panelField('Image ID'), panelField('Sampler'), panelField('Schedule type'),
       !!viewer().querySelector('.mm-viewer-info .mm-generation-when')],
      ['Sep 28, 2026, 3:30 PM · txt2img', '11', 'Euler a', 'Exponential', false]);
check('Copy infotext copies the image\'s infotext',
      Array.from(viewer().querySelectorAll('.mm-viewer-info .mm-dialog-buttons > *'))
          .find((e) => e.textContent.trim() === 'Copy infotext')?.getAttribute('data-copy'),
      'a lighthouse 11\nSteps: 30, Sampler: DPM++ 2M, Schedule type: Karras');
check('a field\'s name and value holding markup read as text, nothing built',
      [panelField('<b>Field</b>'), viewer().querySelectorAll('.mm-viewer-info b, .mm-viewer-info img').length], ['<img src=x>', 0]);
const fullSize = Array.from(viewer().querySelectorAll('.mm-viewer-info .mm-dialog-buttons > *'))
    .find((e) => e.textContent.trim() === 'Open full size');
check('Open full size is a button, and opens the file (#144)',
      [fullSize?.tagName, opens(fullSize)],
      ['BUTTON', [['http://localhost:7860/model-manager/generations/images/11/file', '_blank', 'noopener']]]);
document.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'ArrowRight' }));
check('→ the next card\'s images', viewer()?.querySelector('.mm-viewer-where')?.textContent, '1 of 6 in this generation');
// Its second image's file is gone: Save image greyed, saying why (#130).
document.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'ArrowRight' }));
const goneSave = Array.from(viewer()?.querySelectorAll('.mm-viewer-actions > button') || [])
    .find((b) => b.textContent.trim() === 'Save image');
check('130. an image whose file is gone: Save image greyed, saying why, saving nothing',
      [viewer()?.querySelector('.mm-viewer-where')?.textContent, goneSave?.disabled, goneSave?.getAttribute('title'),
       goneSave?.hasAttribute('data-save-url')],
      ['2 of 6 in this generation', true, 'The image file is gone: deleted or moved', false]);
document.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'Escape' }));
check('and Esc closes it', viewer(), null);
// Its Send saves where the gallery was when the viewer opened, for "Previous
// Position": while it is open the page is held still.
Object.defineProperty(window, 'scrollY', { value: 1234, configurable: true });
cards()[0].querySelector('img[data-view-generation-image]').dispatchEvent(new window.Event('click', { bubbles: true }));
Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
localStorage.removeItem('mm_scroll_position');
document.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'ArrowRight' }));
const sentId = viewer()?.querySelector('.mm-viewer-image')?.getAttribute('src').match(/images\/(\d+)\//)?.[1];
viewer().querySelector('[data-gen-send]').dispatchEvent(new window.Event('click', { bubbles: true }));
check('a Send from the viewer saves where the gallery was, and closes it',
      [localStorage.getItem('mm_scroll_position'), viewer()], ['1234', null]);
const intoView = [];
window.HTMLElement.prototype.scrollIntoView = function() { intoView.push(this); };
act('modelManager.restoreScrollPosition');
check('and Previous Position brings back the image sent, not the one the viewer opened on',
      [sentId !== '11', intoView.map((el) => el.getAttribute('data-view-generation-image'))], [true, [sentId]]);
Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
await new Promise((resolve) => setTimeout(resolve, 50));
pasted.txt2img = 0;
pasted.img2img = 0;

check('a card sends back to the tab its generation was made in',
      [buttons(cards()[0])[0], buttons(cards()[1])[0]], ['Send to txt2img', 'Send to img2img']);
check('30. with Send as… right after Send (#377)', buttons(cards()[0])[1], 'Send as…');
// The two tabs' boxes (#377) are theirs alone: with their setting on, the
// Model Manager's Send still goes at once.
chooseSetting = true;
await act('modelManager.sendGeneration', { generation: 1 });
// The text is the server's now (#302): the paste button waits for it.
await waitFor('the paste into txt2img', () => pasted.txt2img > 0);
// Each card's generation has a text of its own other than its first image's,
// as a batch whose first image the switches or the gallery's files leave out
// has (#236): the card shows its first image, and sends that.
const planOf = () => new URL(asked.filter((href) => href.includes('/send/plan') && href.includes('text=1')).at(-1)
                             || 'http://webui', 'http://webui').searchParams;
check('Send pastes the infotext of the first image the card shows, not its generation\'s own; presses paste',
      [pastedText.txt2img, pasted.txt2img], ['a lighthouse 11\nSteps: 30, Sampler: DPM++ 2M, Schedule type: Karras', 1]);
check('236.    the text asked for that image, with no `whole`', [planOf().get('image'), planOf().has('whole')], ['11', false]);
await act('modelManager.sendGeneration', { generation: 2 });
await waitFor('the paste into img2img', () => pasted.img2img > 0);
check('an img2img generation\'s goes to img2img, its first image\'s too',
      [pastedText.img2img, pasted.img2img], ['a lighthouse 21\nSteps: 30', 1]);
check('31. the tabs\' boxes\' setting on: the Model Manager\'s Send went at once, no dialog',
      !!document.querySelector('.mm-resources-modal'), false);
chooseSetting = false;
// Send as…: the Resources dialog, your checkpoints to pick from; nothing pasted yet.
const pastedBeforeAs = pasted.txt2img;
await act('modelManager.sendGenerationAs', { generation: 1 });
await waitFor('the dialog Send as… opens', () => document.querySelector('.mm-resources-modal [data-action="resources.chooseTick"]'));
check('30. a card\'s Send as…: the Resources dialog, its box ticked, its Send naming the tab; nothing pasted',
      [document.querySelector('.mm-resources-modal [data-action="resources.chooseTick"]')?.checked,
       document.querySelector('.mm-resources-modal [data-action="resources.sendAgain"]')?.textContent.trim(),
       pasted.txt2img - pastedBeforeAs], [true, 'Send to txt2img', 0]);
check('    the gallery\'s own model first there too (#479)', resourceLines(), ['A Model v1', 'Add Detail v1']);
document.querySelectorAll('#mm_meta_modal').forEach((overlay) => overlay.close());
// Stopped for its checkpoint, the dialog a Send opens lists them the same - from the card, and from
// the Send of each Resources dialog, whose pick is refused (#479).
planStops = true;
const noteShown = () => document.querySelector('.mm-resources-modal [data-res-note]')?.textContent || '';
await act('modelManager.sendGeneration', { generation: 1 });
await waitFor('the stop\'s dialog', () => noteShown());
check('479. a card\'s Send, stopped: the gallery\'s own model first', resourceLines(), ['A Model v1', 'Add Detail v1']);
const sendAgain = () => document.querySelector('.mm-resources-modal [data-action="resources.sendAgain"]');
/** Pick the one checkpoint in the dialog's list and press its Send, which the plan then refuses. */
async function sendWithPick() {
    const pickRow = () => document.querySelector('.mm-resources-modal [data-action="resources.pickRow"]');
    await waitFor('your checkpoints', () => pickRow());
    if (pickRow()) {
        pickRow().checked = true;
        pickRow().dispatchEvent(new window.Event('change', { bubbles: true }));
    }
    await waitFor('its Send', () => sendAgain() && !sendAgain().disabled);
    const plans = () => asked.filter((href) => href.includes('/send/plan')).length;
    const before = plans();
    press(sendAgain());
    // Opened again, nothing is picked yet: its Send waits.
    await waitFor('the stop\'s dialog again', () => plans() > before && noteShown() && sendAgain()?.disabled);
}
await sendWithPick();
check('    a pick sent from it and refused: the same', resourceLines(), ['A Model v1', 'Add Detail v1']);
document.querySelectorAll('#mm_meta_modal').forEach((overlay) => overlay.close());
for (const from of ['card', 'viewer']) {
    if (from === 'card') act('modelManager.showGenerationResources', { generation: 1 });
    else {
        cards()[0].querySelector('img[data-view-generation-image]').dispatchEvent(new window.Event('click', { bubbles: true }));
        press(viewer()?.querySelector('[data-gen-resources]'));
    }
    const choosing = () => document.querySelector('.mm-resources-modal [data-action="resources.chooseTick"]');
    await waitFor(`the ${from}'s dialog`, () => choosing() && !noteShown());
    if (choosing() && !choosing().checked) tick('resources.chooseTick', true);
    await sendWithPick();
    check(`    the Send of the ${from}'s Resources, its pick refused: the same`, resourceLines(), ['A Model v1', 'Add Detail v1']);
    const lastPlan = new URL(asked.filter((href) => href.includes('/send/plan')).at(-1) || 'http://webui', 'http://webui')
        .searchParams;
    check(`236.    its Send asked for the image the ${from} shows, with no \`whole\``,
          [lastPlan.get('image'), lastPlan.has('whole')], ['11', false]);
    const lastUsual = new URL(asked.filter((href) => href.includes('/send/usual')).at(-1) || 'http://webui', 'http://webui')
        .searchParams;
    check(`236.    and its pick's usual settings asked for that image, with no \`whole\``,
          [lastUsual.get('image'), lastUsual.has('whole')], ['11', false]);
    document.querySelectorAll('#mm_meta_modal').forEach((overlay) => overlay.close());
}
planStops = false;
// Said once the paste is in: whether the press was replayed is the server's answer (#302).
await waitFor('the source notice', () => document.querySelector('.mm-notice'));
check('saying its source image is not kept',
      document.querySelector('.mm-notice')?.textContent.includes('drop an image in'), true);
check('and coming back from txt2img or img2img, the gallery is still on your generations, as left',
      [tabs()[1][1], cards().length], [true, 2]);

// Generated meanwhile: Refresh shows it, and the label counts it.
CARDS.push({ id: 3, created_at: '2026-09-28T16:00:00', mode: 'txt2img', image_count: 1,
             matching_count: 1, infotext: 'a pier', images: [image(31, 3)] });
check('the header offers Refresh on your generations',
      !!document.querySelector('#mm_images .mm-refresh-generations'), true);
await act('modelManager.refreshGenerations');
check('which shows what was generated since, and counts it in the tab\'s label',
      [cards().length, tabs()[1][0]], [3, 'Your generations (3)']);
CARDS.pop();
const askedBefore = asked.length;
await act('modelManager.showGalleryTab', { tab: 'civitai' });
check('Civitai\'s tab has no Refresh', !!document.querySelector('#mm_images .mm-refresh-generations'), false);
await act('modelManager.showGalleryTab', { tab: 'generations' });
check('and opening your generations again fetches them again',
      asked.slice(askedBefore).some((u) => u.includes('/generations/page')), true);
await waitFor('the cards again', () => cards().length === 2);

check('a generation\'s card has a red Delete, and no box beside it (#105, #107)',
      [cards()[0].querySelector('[data-action="modelManager.deleteGeneration"]')?.classList.contains('danger'),
       cards()[0].querySelectorAll('input[type="checkbox"]').length], [true, 0]);
const confirmsBefore = confirms;
const cancelled = act('modelManager.deleteGeneration', { generation: 1 });
await waitFor('the question', () => deleteDialog());
check('its Delete asks the delete question, as every gallery of your own images does - not the browser\'s confirm',
      [deleteDialog()?.querySelector('h3')?.textContent, confirms - confirmsBefore],
      ['Delete this generation of 1 image?', 0]);
press(deleteDialog()?.querySelector('[data-value="false"]'));
await cancelled;
check('cancelled, nothing is asked of the server', deleteBody, null);
const remaining = cards()[1];
// (Before #107 the browser's confirm, answered yes, deleted it already.)
if (deleteBody === null) {
    const deleting = act('modelManager.deleteGeneration', { generation: 1 });
    await waitFor('the question', () => deleteDialog());
    const filesBox = deleteDialog()?.querySelector('[data-tick]');
    if (filesBox) filesBox.checked = true;
    press(deleteDialog()?.querySelector('[data-value="true"]'));
    await deleting;
}
check('Delete, with the box ticked, asks for the files to go too', deleteBody, 'delete_files=true');
await waitFor('the card gone', () => cards().length === 1);
check('and its card goes where it was: the rest are not drawn again, and the tab counts one fewer',
      [cards()[0] === remaining, tabs()[1][0]], [true, 'Your generations (1)']);
check('the card left still names its own generation, not its old place',
      ['action', 'generation'].map((key) => cards()[0].querySelector('.mm-send-btn').dataset[key]),
      ['modelManager.sendGeneration', '2']);

// "Rate": a row of NSFW levels on each card, and on each image "Show images"
// shows - a card's rates every image of it this gallery shows.
check('the tab offers "Rate", unticked', document.getElementById('mm_rate_generations')?.checked, false);
tick('modelManager.rateGenerations', true);
const cardRow = () => cards()[0].querySelector('.mm-image-left .mm-rate');
check('ticked, a card has a row of levels under its images',
      Array.from(cardRow()?.querySelectorAll('.mm-rate-chip') || []).map((c) => c.textContent.trim()),
      ['PG', 'PG-13', 'R', 'X', 'XXX']);
const pagesBefore = asked.filter((u) => u.includes('/generations/page')).length;
await act('modelManager.rateGeneration', { generation: 2, level: 4 });
check('a card rated: every image of it the gallery shows, by the model\'s file and the generation',
      [ratings.at(-1).path, ratings.at(-1).generation, ratings.at(-1).level, ratings.at(-1).hide_promptless_images],
      ['C:/models/a.safetensors', '2', '4', 'true']);
check('and the cards loaded again, the rating marked as yours',
      [asked.filter((u) => u.includes('/generations/page')).length > pagesBefore,
       cardRow()?.querySelector('.mm-rate-mine')?.textContent.trim()], [true, 'R']);
// (The stand-in hands back the same card objects, so it may still be open from above.)
if (!cards()[0].querySelector('.mm-generation-all')) await act('modelManager.showAllGeneration', { generation: 2 });
const imageRows = () => cards()[0].querySelectorAll('.mm-generation-rated .mm-rate');
check('each image "Show images" shows has its own row', imageRows().length, 6);
await act('modelManager.rateGeneration', { generation: 2, level: 8, image: 23 });
check('an image rated X there, with NSFW hidden, leaves the card at once',
      [ratings.at(-1).image_id, ratings.at(-1).level, imageRows().length], ['23', '8', 5]);
tick('modelManager.rateGenerations', false);
check('unticked, the rows go', [!!cardRow(), imageRows().length], [false, 0]);

await act('modelManager.selectModel', { index: 1 });
await waitFor('the next model', () => tabs().length === 2 && tabs()[0][1]);
check('the next model opens on its Civitai images again', tabs(),
      [['Civitai images', true], ['Your generations (0)', false]]);

// #410: an image Sync images added without infotext has nothing to send. Its
// card's and its viewer's Send and Send as… are disabled, saying why, as the
// Generations tab's Send is - they were enabled, and pressing one sent nothing.
// A card sends the first image it shows (#236): card 5 has no text of its
// own, its first image has, and it can be sent; card 7 has a text of its own,
// its first image none, and has nothing to send.
const NO_TEXT = 'This image has no infotext - Sync images found none in the file - so there is nothing to send.';
CARDS.push({ id: 4, created_at: '2026-09-28T17:00:00', mode: 'txt2img', image_count: 1, matching_count: 1,
             infotext: null, images: [image(41, 4, { infotext: null, meta: { Size: '832x1216' } })] },
           { id: 5, created_at: '2026-09-28T17:10:00', mode: 'txt2img', image_count: 1, matching_count: 1,
             infotext: null, images: [image(51, 5)] },
           // #408: another tool's prompts in its data, no infotext.
           { id: 6, created_at: '2026-09-28T17:20:00', mode: 'txt2img', image_count: 1, matching_count: 1,
             infotext: null, images: [image(61, 6, { infotext: null,
                                                      meta: { prompt: 'a red fox', 'Made with': 'SwarmUI', Size: '832x1216' } })] },
           { id: 7, created_at: '2026-09-28T17:30:00', mode: 'txt2img', image_count: 1, matching_count: 1,
             infotext: 'a pier\nSteps: 20', images: [image(71, 7, { infotext: null, meta: { Size: '832x1216',
                 resources: [{ type: 'lora', name: 'add_detail', weight: 0.6, hash: 'aaaa1111' }] } })] });
await act('modelManager.selectModel', { index: 0 });
await waitFor('the first model again, with its generations counted',
              () => tabs().length === 2 && tabs()[1][0] !== 'Your generations (0)');
await act('modelManager.showGalleryTab', { tab: 'generations' });
await waitFor('its cards, with the four new ones', () => cards().length === 5);
const cardOf = (id) => Array.from(cards()).find((c) => c.dataset.generation === String(id));
const sendState = (root, selectors) => selectors.map((s) => {
    const button = root?.querySelector(s);
    return [button?.disabled, button?.getAttribute('title')];
});
const CARD_SENDS = ['.mm-send-btn', '.mm-send-as-btn'];
check('410. a generation with no infotext: its card\'s Send and Send as… disabled, saying why',
      sendState(cardOf(4), CARD_SENDS), [[true, NO_TEXT], [true, NO_TEXT]]);
check('410. one with no text of its own but its first image\'s: both enabled',
      sendState(cardOf(5), CARD_SENDS).map(([disabled]) => disabled), [false, false]);
check('236. one with a text of its own and none in the first image it shows: both disabled, saying why',
      sendState(cardOf(7), CARD_SENDS), [[true, NO_TEXT], [true, NO_TEXT]]);
const plansBefore7 = asked.filter((href) => href.includes('/send/plan')).length;
Object.defineProperty(window, 'scrollY', { value: 777, configurable: true });
localStorage.removeItem('mm_scroll_position');
await act('modelManager.sendGeneration', { generation: 7 });
await new Promise((resolve) => setTimeout(resolve, 50));
check('236.    its Send pressed anyway: no place noted for Previous Position, nothing asked',
      [localStorage.getItem('mm_scroll_position'), asked.filter((href) => href.includes('/send/plan')).length - plansBefore7],
      [null, 0]);
Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
press(cardOf(7).querySelector('[data-resources-generation]'));
await waitFor('card 7\'s Resources dialog', () => document.querySelector('.mm-resources-modal'));
check('236.    its Resources dialog draws no Send line', [!!document.querySelector('.mm-resources-modal'),
      !!document.querySelector('.mm-resources-modal [data-action="resources.sendAgain"]')], [true, false]);
document.querySelectorAll('#mm_meta_modal').forEach((overlay) => overlay.close());
cardOf(4).querySelector('img[data-view-generation-image]').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the viewer on it', () => viewer()?.querySelector('[data-gen-send]'));
check('410. in the viewer, the image\'s Send and Send as… disabled, saying why',
      sendState(viewer(), ['[data-gen-send]', '[data-gen-send-as]']), [[true, NO_TEXT], [true, NO_TEXT]]);
const pastedBeforeBare = pasted.txt2img;
press(viewer().querySelector('[data-gen-send]'));
await new Promise((resolve) => setTimeout(resolve, 20));
check('410. its click, pressed anyway, leaves the viewer open and sends nothing',
      [!!viewer(), pasted.txt2img - pastedBeforeBare], [true, 0]);
document.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'Escape' }));
await waitFor('the viewer closed', () => !viewer());
cardOf(5).querySelector('img[data-view-generation-image]').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the viewer on an image with infotext', () => viewer()?.querySelector('[data-gen-send]'));
check('410. in the viewer, an image with infotext: Send and Send as… enabled',
      sendState(viewer(), ['[data-gen-send]', '[data-gen-send-as]']).map(([disabled]) => disabled), [false, false]);
document.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'Escape' }));
await waitFor('the viewer closed again', () => !viewer());

check('408. a prompts-only card: its Send and Send as… enabled',
      sendState(cardOf(6), CARD_SENDS).map(([disabled]) => disabled), [false, false]);
document.querySelector('#txt2img_prompt textarea').value = '';
const pastedBeforeOnly = pasted.txt2img;
await act('modelManager.sendGeneration', { generation: 6 });
await waitFor('its paste', () => pasted.txt2img > pastedBeforeOnly);
check('408. its card\'s Send sends it: the text the server built', document.querySelector('#txt2img_prompt textarea').value,
      'a red fox');
cardOf(6).querySelector('img[data-view-generation-image]').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the viewer on it', () => viewer()?.querySelector('[data-gen-send]'));
check('408. in the viewer, its Send and Send as… enabled',
      sendState(viewer(), ['[data-gen-send]', '[data-gen-send-as]']).map(([disabled]) => disabled), [false, false]);
const pastedBeforeViewer = pasted.txt2img;
press(viewer().querySelector('[data-gen-send]'));
await waitFor('the viewer\'s paste', () => pasted.txt2img > pastedBeforeViewer);
check('408. and the viewer\'s Send sends it, the viewer closed', [pasted.txt2img - pastedBeforeViewer, !!viewer()], [1, false]);
const pastedBeforeAsOnly = pasted.txt2img;
await act('modelManager.sendGenerationAs', { generation: 6 });
await waitFor('its Resources dialog', () => document.querySelector('.mm-resources-modal [data-action="resources.sendAgain"]'));
check('408. its card\'s Send as…: the Resources dialog with a Send line, naming the tab; nothing pasted yet',
      [document.querySelector('.mm-resources-modal [data-action="resources.sendAgain"]')?.textContent.trim(),
       pasted.txt2img - pastedBeforeAsOnly], ['Send to txt2img', 0]);
document.querySelectorAll('#mm_meta_modal').forEach((m) => { m.close?.(); m.remove(); });
CARDS.splice(-3, 3);

done();
