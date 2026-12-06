// One Civitai image, the same in both tabs (#88). The Model Manager and the
// Civitai Browser each drew a Civitai image's card, from copies that had
// drifted: two sampler splits gave one image two readings - the browser's
// looked for six schedulers anywhere in the text, the Model Manager's for
// Forge's own at its end - and only the Model Manager listed ADetailer's
// "inpaint only masked". Show All opened a table in one and the JSON in the
// other.
//
// Here one image is drawn in both tabs: the card says the same in each, and
// Show All opens the same window - the table, with a Copy JSON button.
import { readFileSync } from 'node:fs';
import { ROOT, act, browserGalleryAnswer, checker, mountTab, saves, sharedModule, startTab, tabMarkup } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_civitai_browser.py');
const { check, waitFor, done } = checker();
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_model_manager.py'));

const IMAGE = {
    id: 4242, url: 'https://example.invalid/4242.jpeg', width: 512, height: 768, nsfwLevel: 1, browsingLevel: 1,
    mm_level: 1, mm_level_from_prompt: false,
    // Its sampler and schedule type as the server reads them, beside its
    // level (send.card_reading, #302) - from the data's one text below.
    mm_sampler: 'Euler a', mm_scheduler: 'Uniform',
    meta: {
        prompt: 'a lighthouse at dusk', negativePrompt: 'blurry', steps: 20, cfgScale: 7, seed: 9,
        // A scheduler Forge has and the browser's six did not.
        sampler: 'Euler a Uniform', Size: '512x768',
        'ADetailer model': 'face_yolov8n.pt', 'ADetailer inpaint only masked': 'True',
    },
};
const MODEL = { id: 1, model_id: 7, version_id: 70, name: 'Lighthouse', model_type: 'Checkpoint',
                file_path: 'C:/models/Stable-diffusion/lighthouse.safetensors' };

globalThis.onAfterUiUpdate = () => {};
let chooseSetting = false;               // Choose the checkpoint at every Send (#377)
globalThis.fetch = async (url) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, json: async () => body });
    if (href.includes('/model-manager/ui-options')) {
        return reply({ success: true, gallery_hide_nsfw: false, hide_promptless_images: false, has_api_key: true,
                       choose_checkpoint: chooseSetting,
                       samplers: ['Euler', 'Euler a', 'DPM++ 2M'],
                       // No Uniform: the card reads the server's stamp (#302), not these lists -
                       // a card splitting the data's text itself could not find it.
                       schedulers: ['Automatic', 'Karras', 'Exponential', 'SGM Uniform'] });
    }
    // The Model Manager, showing the model whose image this is.
    if (href.includes('/model-manager/models/versions')) return reply({ success: true, versions: [MODEL], civitai_versions: [] });
    if (href.includes('/model-manager/models/details')) {
        return reply({ success: true, model: { civitai_version: { id: 70 }, images: [], images_state: { version_id: 70 } } });
    }
    if (href.includes('/model-manager/models')) return reply({ success: true, total: 1, page: 1, page_size: 20, models: [MODEL] });
    if (href.includes('/model-manager/images/gallery-page')) {
        return reply({ success: true, images: [IMAGE], page: { number: 1, shown: 1 },
                       images_state: { version_id: 70, total_count: 1, filtered_count: 1 } });
    }
    // The Civitai Browser, showing the same model's gallery.
    if (href.includes('/images')) return reply(browserGalleryAnswer(href, [IMAGE]));
    if (href.includes('/model-manager/civitai/models')) {
        return reply({ success: true, nextCursor: null, pageSize: 20,
            models: [{ id: 7, name: 'Lighthouse', type: 'Checkpoint', stats: {}, creator: {},
                       modelVersions: [{ id: 70, images: [IMAGE], files: [] }] }] });
    }
    return reply({ success: true });
};

await startTab('modelManager');
await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));

const $ = (id) => document.getElementById(id);
// What a card says about its image: all but its buttons, which are the tab's.
const said = (card) => {
    const right = card?.querySelector('.mm-image-right')?.cloneNode(true);
    right?.querySelector('.mm-image-actions')?.remove();
    return (right?.textContent || '').replace(/\s+/g, ' ').trim();
};
const managerCard = () => document.querySelector('#mm_images .mm-image-card');
const browserCard = () => document.querySelector('#cb_images .mm-image-card');

$('mm_load_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the Model Manager\'s grid', () => document.querySelectorAll('#mm_grid .model-card').length > 0, 40);
await act('modelManager.selectModel', { index: 0 });
await waitFor('its gallery', () => managerCard(), 40);
$('cb_status').textContent = '';
act('civitaiBrowser.search');
await waitFor('the browser\'s grid', () => $('cb_status').textContent.startsWith('Showing'), 40);
await act('civitaiBrowser.openModel', { index: 0 });
await waitFor('its gallery', () => browserCard(), 40);

check('the same image says the same in both tabs', said(browserCard()), said(managerCard()));
check('its sampler and scheduler as the server read them apart, not the data\'s one text',
      [said(managerCard()).includes('Sampler: Euler a'), said(managerCard()).includes('Scheduler: Uniform')], [true, true]);
check('with its id and every ADetailer setting',
      [said(managerCard()).includes('4242'), said(managerCard()).includes('Inpaint masked: True')], [true, true]);
// A seed of 0 is a seed (#409): the settings line once left it out.
const { imageTextHtml } = await sharedModule('image_card.mjs');
const textOf = (meta) => {
    const box = document.createElement('div');
    box.innerHTML = imageTextHtml({ ...IMAGE, meta: { ...IMAGE.meta, ...meta } });
    return box.textContent;
};
check('409. a seed of 0 is said, as any other', textOf({ seed: 0 }).includes('Seed: 0'), true);
check('    and a seed of 9 as before', textOf({ seed: 9 }).includes('Seed: 9'), true);

// ------------------------------------------------------- Send as… (#377)
// The Model Manager's cards have Send as… beside Send - which opens the
// Resources dialog with your checkpoints to pick from - disabled whenever
// Send is, with the same reason. The Civitai Browser's the same since #458,
// its image fetched by the server at the press.
const labels = (card) => Array.from(card?.querySelectorAll('.mm-image-actions > button') || [])
    .map((b) => b.textContent.trim());
const managerSend = () => managerCard()?.querySelector('[data-action="modelManager.sendImage"]');
const managerSendAs = () => managerCard()?.querySelector('[data-action="modelManager.sendImageAs"]');
check('30. the Model Manager\'s card: Send as… right after Send; the Civitai Browser\'s the same (#458)',
      [labels(managerCard()).slice(0, 2), labels(browserCard()).slice(0, 2),
       browserCard()?.querySelector('.mm-send-btn')?.dataset.action,
       browserCard()?.querySelector('.mm-send-as-btn')?.dataset.action],
      [['Send to txt2img', 'Send as…'], ['Send to txt2img', 'Send as…'], 'civitaiBrowser.sendImage',
       'civitaiBrowser.sendImageAs']);
check('    disabled whenever Send is, with the same reason',
      [managerSendAs()?.disabled, managerSendAs()?.getAttribute('title')],
      [managerSend()?.disabled, managerSend()?.disabled ? managerSend()?.getAttribute('title') : 'Pick the checkpoint to send with']);

// An image Send cannot go from - drawn with Send's reason: Send as… too.
const { renderImageCard } = await sharedModule('image_card.mjs');
const holder = document.createElement('div');
holder.innerHTML = renderImageCard ? renderImageCard({ id: 1, url: 'https://example.invalid/1.jpeg', meta: {} }, 0, {
    width: 300, exclude: null, actions: { send: 'modelManager.sendImage', sendAs: 'modelManager.sendImageAs',
                                          showAll: 'modelManager.showImageMeta', resources: 'modelManager.showResources' },
    sendBlocked: 'Civitai gave this image no generation data: nothing to send.' }) : '';
const blockedAs = holder.querySelector('[data-action="modelManager.sendImageAs"]');
check('    an image Send cannot go from: Send as… disabled too, saying why',
      [blockedAs?.disabled, blockedAs?.getAttribute('title')],
      [true, 'Civitai gave this image no generation data: nothing to send.']);

// Its viewer copies the card's buttons, and closes on Send as… as on Send.
managerCard()?.querySelector('img[data-view-index]')?.dispatchEvent(new window.Event('click', { bubbles: true }));
const viewer = () => document.querySelector('.mm-viewer');
await waitFor('the viewer', () => viewer());
const viewerSendAs = viewer()?.querySelector('.mm-viewer-actions .mm-send-as-btn');
check('    the Model Manager\'s viewer: Send as… copied with the card\'s buttons, ready in a checkpoint\'s gallery',
      [viewerSendAs?.textContent.trim(), viewerSendAs?.disabled], ['Send as…', false]);
viewerSendAs?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the viewer closed', () => !viewer());
const pickDialog = () => document.querySelector('.mm-resources-modal [data-action="resources.chooseTick"]');
await waitFor('the dialog from the viewer', () => pickDialog());
check('    pressed, the viewer closes, and the Resources dialog opens with its box ticked, to pick',
      [!!viewer(), pickDialog()?.checked], [false, true]);
document.querySelectorAll('#mm_meta_modal').forEach((m) => { m.close?.(); m.remove(); });
// The card's own Send as…: the same dialog, nothing sent yet.
managerSendAs()?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the dialog from the card', () => pickDialog());
check('    the card\'s Send as…: the Resources dialog, its box ticked, to pick',
      [pickDialog()?.checked, document.querySelector('.mm-resources-modal [data-action="resources.sendAgain"]')?.textContent.trim()],
      [true, 'Send to txt2img']);
document.querySelectorAll('#mm_meta_modal').forEach((m) => { m.close?.(); m.remove(); });
document.querySelector('.mm-viewer')?.remove();
// The two tabs' boxes are theirs alone (#377): with their setting on, the
// Model Manager card's Send goes at once.
chooseSetting = true;
await act('modelManager.sendImage', { index: 0 });
await new Promise((resolve) => setTimeout(resolve, 100));
check('31. the tabs\' boxes\' setting on: the Model Manager\'s Send of a Civitai image opens no dialog',
      !!document.querySelector('.mm-resources-modal'), false);
chooseSetting = false;
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

// ------------------------------------------------------- Save image (#130)
// The viewer's alone: the cards keep their row. The Civitai Browser's viewer
// adds it after the card's own buttons, by the image's id.
browserCard()?.querySelector('img[data-view-index]')?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the Civitai Browser\'s viewer', () => viewer());
const viewerLabels = Array.from(viewer()?.querySelectorAll('.mm-viewer-actions > button') || []).map((b) => b.textContent.trim());
check('130. the Civitai Browser\'s viewer: the card\'s buttons, then Save image; the card itself has none',
      [viewerLabels, labels(browserCard()).includes('Save image')], [[...labels(browserCard()), 'Save image'], false]);
const viewerSave = viewer()?.querySelector('.mm-viewer-actions [data-save-url]');
check('    by the image\'s id alone', viewerSave?.getAttribute('data-save-url'), '/model-manager/images/save?image_id=4242');
let savedFrom = saves.length;
viewerSave?.dispatchEvent(new window.Event('click', { bubbles: true }));
// The viewer is no <dialog> (openViewer): the anchor goes in the page, which it leaves live.
check('    pressed: the browser asks this server for it, the viewer staying open',
      [saves.slice(savedFrom).map(({ href, dialog }) => [href, dialog]), !!viewer()],
      [[['http://localhost:7860/model-manager/images/save?image_id=4242', null]], true]);
// Copy Prompt and View on Civitai act as before: the listener's new branch takes neither's click.
const opened = [];
window.open = (url) => opened.push(url);
savedFrom = saves.length;
const viewerButton = (label) => Array.from(viewer()?.querySelectorAll('.mm-viewer-actions > button') || [])
    .find((b) => b.textContent.trim() === label);
viewerButton('View on Civitai')?.dispatchEvent(new window.Event('click', { bubbles: true }));
const copyButton = viewerButton('Copy Prompt');
copyButton?.dispatchEvent(new window.Event('click', { bubbles: true }));
check('    View on Civitai opens Civitai\'s page, Copy Prompt copies, and neither saves',
      [opened, copyButton?.textContent.trim(), saves.length - savedFrom],
      [['https://civitai.com/images/4242'], 'Copied!', 0]);
(await sharedModule('viewer.mjs')).closeViewer();
// An image with no id: no Save image, as no View on Civitai.
const { cardSource } = await sharedModule('viewer.mjs');
const noId = document.createElement('div');
noId.innerHTML = renderImageCard({ url: 'https://example.invalid/0.jpeg', meta: {} }, 0, {
    width: 300, exclude: null, actions: { showAll: 'civitaiBrowser.showImageMeta', resources: 'civitaiBrowser.showResources' } });
const noIdButtons = cardSource({ cards: () => [noId.firstElementChild], more: () => false, loadMore: async () => {} }).buttons(0);
check('    an image with no id: no Save image in its viewer, as no View on Civitai',
      [noIdButtons.includes('Save image'), noIdButtons.includes('View on Civitai'), noIdButtons.includes('Show All')],
      [false, false, true]);

// ------------------------------------------------------------ Show All
const shown = () => document.querySelector('#mm_meta_modal');
const windowSays = () => ({
    table: !!shown()?.querySelector('table.mm-meta-table'),
    rows: shown()?.querySelectorAll('table.mm-meta-table tr').length || 0,
    copy: (() => { try { return JSON.parse(shown()?.querySelector('[data-copy]')?.getAttribute('data-copy') || 'null'); }
                   catch { return 'not JSON'; } })(),
});
act('modelManager.showImageMeta', { index: 0 });
const inManager = windowSays();
shown()?.remove();
act('civitaiBrowser.showImageMeta', { index: 0 });
const inBrowser = windowSays();
shown()?.remove();
check('Show All opens the same window in both', inBrowser, inManager);
check('a table of every field, with a Copy JSON of the image\'s generation data',
      [inManager.table, inManager.rows > 5, inManager.copy], [true, true, IMAGE.meta]);

done();
