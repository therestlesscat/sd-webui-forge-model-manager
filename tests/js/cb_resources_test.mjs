// The Civitai Browser's images have the Model Manager's Resources.
//
// An image in the browser names what went into it, and a person looking at it
// may want one LoRA it used without the model it is an example of. The
// browser once had a dialog of its own: a bare list, unstyled, every
// resource named twice (Civitai's list and the infotext's), the model the
// gallery belongs to among them, a View link and no Download. It now opens
// the Model Manager's - the same table, the same lookups, the same Download
// into the library - its own gallery's version first among what is not a
// checkpoint (#479). Both tabs' scripts are on one page, as in the WebUI.
import { readFileSync } from 'node:fs';
import { ROOT, act, browserGalleryAnswer, checker, mountTab, press, startTab, tabMarkup } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_civitai_browser.py');
const { check, waitFor, done } = checker();
const managerMarkup = tabMarkup('model_manager/ui/tab_model_manager.py');
document.body.insertAdjacentHTML('beforeend', managerMarkup);

const GALLERY_VERSION = 70;               // the version whose images these are
const IMAGE = {
    id: 1, url: 'https://example.invalid/1.jpeg', nsfw: true, nsfwLevel: 1, browsingLevel: 1,
    mm_level: 1, mm_level_from_prompt: false,
    meta: {
        prompt: 'a lighthouse by the sea',
        civitaiResources: [
            { type: 'Checkpoint', name: 'The Model Itself', modelVersionId: GALLERY_VERSION },
            { type: 'LORA', name: 'Sea Spray', modelVersionId: 6001, modelId: 600 },
        ],
        resources: [
            // The same LoRA, by the filename whoever made it had, and a VAE
            // only the infotext names.
            { type: 'lora', name: 'sea_spray_v1', hash: 'aaaaaaaaaa' },
            { type: 'vae', name: 'vae-ft-mse', hash: 'cccccccccc' },
        ],
    },
};
// An image of the LoRA's own gallery, which it names last (#479).
const LORA_IMAGE = { ...IMAGE, id: 2, url: 'https://example.invalid/2.jpeg', meta: { prompt: 'a lighthouse at dusk',
    civitaiResources: [{ type: 'LORA', name: 'Grain Remover', modelVersionId: 6002, modelId: 601 },
                       { type: 'Checkpoint', name: 'The Model Itself', modelVersionId: GALLERY_VERSION },
                       { type: 'LORA', name: 'Sea Spray', modelVersionId: 6001, modelId: 600 }] } };
// An image of a checkpoint's gallery that does not name it (#479's follow-up): the browser's Send
// does not use the gallery's version, so the dialog adds no row for it.
const ALONE_IMAGE = { ...IMAGE, id: 3, url: 'https://example.invalid/3.jpeg', meta: { prompt: 'a lighthouse at noon',
    civitaiResources: [{ type: 'LORA', name: 'Grain Remover', modelVersionId: 6002, modelId: 601 }] } };
const RESOLVED = {
    aaaaaaaaaa: { version_id: 6001, model_id: 600, name: 'Sea Spray', version_name: 'v1', model_type: 'LORA' },
    cccccccccc: { version_id: 7001, model_id: 700, name: 'VAE ft MSE', version_name: '840000', model_type: 'VAE' },
};
const downloads = [];
const MANAGER_MODEL = { id: 1, model_id: 600, version_id: 6001, name: 'Sea Spray', model_type: 'LORA',
                        file_path: 'C:/models/Lora/sea_spray.safetensors' };

globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, json: async () => body });
    if (href.includes('/model-manager/ui-options')) {
        return reply({ success: true, gallery_hide_nsfw: false, hide_promptless_images: false, has_api_key: true });
    }
    if (href.includes('/model-manager/resolve-hashes')) {
        const hashes = (new URLSearchParams(String(init.body || '')).get('hashes') || '').split(',');
        const resolved = {};
        for (const hash of hashes) if (hash in RESOLVED) resolved[hash] = RESOLVED[hash];
        return reply({ success: true, resolved, deferred: [] });
    }
    // The download itself - not its progress, which the page asks for at load.
    if (href.endsWith('/model-manager/civitai/download')) {
        // As every download is asked for (downloads().start): a form.
        downloads.push(Object.fromEntries(init.body instanceof FormData ? init.body
            : new URLSearchParams(String(init.body || ''))));
        return reply({ success: true, version_id: 6001, version_name: 'v1' });
    }
    // The Model Manager, showing the LoRA's own model: its version is 6001.
    if (href.includes('/model-manager/models/versions')) {
        return reply({ success: true, versions: [MANAGER_MODEL], civitai_versions: [] });
    }
    if (href.includes('/model-manager/models/details')) {
        return reply({ success: true, model: { civitai_version: { id: 6001 }, images: [],
                                               images_state: { version_id: 6001 } } });
    }
    if (href.includes('/model-manager/models')) {
        return reply({ success: true, total: 1, page: 1, page_size: 20, models: [MANAGER_MODEL] });
    }
    if (href.includes('/model-manager/images/gallery-page')) {
        return reply({ success: true, images: [], images_state: { version_id: 6001 } });
    }
    if (href.includes('/images')) {
        return reply(browserGalleryAnswer(href, [href.includes('6001') ? LORA_IMAGE : href.includes('8100') ? ALONE_IMAGE : IMAGE]));
    }
    if (href.includes('/model-manager/civitai/models')) {
        return reply({ success: true, nextCursor: null, pageSize: 20,
            models: [{ id: 7, name: 'Model 7', type: 'Checkpoint', stats: {}, creator: {},
                       modelVersions: [{ id: GALLERY_VERSION, images: [IMAGE], files: [] }] },
                     { id: 600, name: 'Sea Spray', type: 'LORA', stats: {}, creator: {},
                       modelVersions: [{ id: 6001, images: [LORA_IMAGE], files: [] }] },
                     { id: 810, name: 'River Base', type: 'Checkpoint', stats: {}, creator: {},
                       modelVersions: [{ id: 8100, images: [ALONE_IMAGE], files: [] }] }] });
    }
    return reply({ success: true });
};

await startTab('modelManager');
await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));

const $ = (id) => document.getElementById(id);
const card = () => document.querySelector('#cb_images .mm-image-card');
const button = () => Array.from(card()?.querySelectorAll('.mm-image-actions button') || [])
    .find((b) => b.textContent.trim().startsWith('Resources'));
const panel = () => document.querySelector('.mm-resources-modal');
const rows = () => Array.from(panel()?.querySelectorAll('.mm-res-row') || [])
    .map((row) => [row.querySelector('.mm-res-type')?.textContent.trim(),
                   row.querySelector('.mm-res-view, .mm-res-title')?.textContent.trim()]);

$('cb_status').textContent = '';
act('civitaiBrowser.search');
await waitFor('the grid', () => $('cb_status').textContent.startsWith('Showing'));
await act('civitaiBrowser.openModel', { index: 0 });
await waitFor('the gallery', () => card());
check('a PG image has no badge, whatever Civitai\'s old nsfw flag says (it once read "true")',
      card().querySelector('.mm-nsfw-badge')?.textContent ?? null, null);
await waitFor('the button relabelled', () => button()?.textContent.trim() === 'Resources (3)');
check('the button counts each resource once, the gallery\'s own checkpoint among them (#377)',
      button()?.textContent.trim(), 'Resources (3)');

// The Model Manager showing the LoRA's own model, whose version its gallery
// puts first among the others in its Resources. The browser's goes by its own gallery's
// version, and only that: it once fell back to the Model Manager's (#90).
// That version, a checkpoint, is kept (#377), with no note of whose gallery it is (#439).
$('mm_load_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the Model Manager\'s grid', () => document.querySelectorAll('#mm_grid .model-card').length > 0);
await act('modelManager.selectModel', { index: 0 });

check('its button opens the image\'s resources', [button()?.dataset.action, button()?.dataset.index],
      ['civitaiBrowser.showResources', '0']);
press(button());
await waitFor('the dialog', () => rows().length === 3);
check('it opens the Model Manager\'s Resources dialog: the same list, the same rows - the LoRA among them, '
      + 'though the Model Manager shows its model, and the browser\'s own checkpoint first, no row saying whose gallery it is',
      [!!panel()?.querySelector('.mm-resources-list'), rows(),
       panel().querySelector('.mm-resources-list').textContent.includes('gallery')],
      [true, [['Checkpoint', 'The Model Itself'], ['LoRA', 'Sea Spray'], ['VAE', 'VAE ft MSE']], false]);

const download = panel().querySelector('[data-res-download="6001"] button');
// Its images are sent since #458, the record fetched by the server: the
// dialog has the Send line every gallery's has, its box unticked.
const chooseBox = panel()?.querySelector('[data-action="resources.chooseTick"]');
check('25. the Send line, as every gallery\'s: the box, unticked, and Send (#458)',
      [!!panel()?.querySelector('.mm-resources-send'), !!chooseBox, chooseBox?.checked,
       !!panel()?.querySelector('[data-action="resources.sendAgain"]')],
      [true, true, false, true]);
check('with a Download for each: the LoRA alone, into the library',
      [download?.dataset.action, download?.dataset.versionId, download?.dataset.modelId],
      ['resources.download', '6001', '600']);
await press(download);
check('which downloads that version, not the model the image is an example of',
      downloads.map((d) => d.version_id), ['6001']);

// A LoRA's own gallery: the LoRA is in the list, where it was left out (#479).
document.querySelector('#mm_meta_modal')?.close();
await act('civitaiBrowser.openModel', { index: 1 });
await waitFor('the LoRA\'s gallery', () => card()?.innerHTML.includes('/2.jpeg'));
check('479. in a LoRA\'s own gallery: the button counts the LoRA', button()?.textContent.trim(), 'Resources (3)');
press(button());
await waitFor('its dialog', () => rows().length > 0);
check('    and the dialog lists it first under the checkpoint, though the image names it last',
      rows().map(([, name]) => name), ['The Model Itself', 'Sea Spray', 'Grain Remover']);

// A checkpoint's gallery whose image does not name it: the browser's Send goes by the image's data
// alone (#458), so the gallery's version is no row here - in the other galleries it is (#479's follow-up).
document.querySelector('#mm_meta_modal')?.close();
await act('civitaiBrowser.openModel', { index: 2 });
await waitFor('the checkpoint\'s gallery', () => card()?.innerHTML.includes('/3.jpeg'));
check('10. a gallery\'s image not naming the shown version: the button counts what it names alone',
      button()?.textContent.trim(), 'Resources (1)');
press(button());
await waitFor('its dialog', () => rows().length > 0);
check('    and the dialog lists that alone, no row for the shown version', rows(), [['LoRA', 'Grain Remover']]);

done();
