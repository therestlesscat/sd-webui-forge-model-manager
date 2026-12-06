// The Civitai Images tab's viewer shows a Civitai image as the other tabs'
// viewers do (#267).
//
// Those show a copy of the image's card: its id, the resources its data lists,
// its prompt and settings, and Send, Copy Prompt, Show All, View on Civitai
// and Resources with its count. This tab's viewer (0.57.0) built a panel of
// its own with part of it: no id, no resources list, no Copy Prompt, Show All
// or View on Civitai, and a Resources with no count, offered on an image
// with none. It now draws the card's own text, and the card's buttons.
// And the Rate row, always (#361), with Hide (#440): a click rates or hides
// the image shown, and one the grid loses stays shown, so it can be taken
// back there, until the viewer moves on (#440's decision 8).
import { checker, mountTab, press, startServices, startTab } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_gallery.py');
const { check, waitFor, done } = checker();

const image = (id, meta) => ({
    id, url: `https://image.civitai.com/x/original=true/${id}.jpeg`, width: 1024, height: 1536, mm_level: 1,
    mm_level_from_prompt: false, meta,
});
const tile = (img) => ({
    kind: 'image', image: img,
    model: { id: 40, name: 'A LoRA', civitai_type: 'LORA', model_type: 'LORA', base_model: 'SDXL 1.0' },
    version: { id: 400, name: 'v1', file_path: 'C:/models/Lora/a.safetensors', file_type: 'LORA', base_model: 'SDXL 1.0' },
});
const WITH = image(9001, {
    prompt: 'a lighthouse at dusk', steps: 20, sampler: 'Euler', Model: 'someCheckpoint',
    civitaiResources: [{ type: 'LORA', name: 'Sea Spray', modelVersionId: 6001, modelId: 600 }],
    resources: [{ type: 'lora', name: 'sea_spray_v1', weight: 0.8 }],
});
const WITHOUT = image(9002, { prompt: 'no resources here', Model: 'someCheckpoint' });
// A checkpoint's image Civitai gave no generation data (#266).
const NO_DATA = image(9003, null);
const checkpointTile = (img) => ({ ...tile(img),
    model: { id: 50, name: 'A Checkpoint', civitai_type: 'Checkpoint', model_type: 'Checkpoint', base_model: 'SDXL 1.0' },
    version: { id: 500, name: 'v1', file_path: 'C:/models/a.safetensors', file_type: 'Checkpoint', base_model: 'SDXL 1.0' } });

globalThis.onAfterUiUpdate = () => {};
// The rate route, as api/gallery.rated_tile answers it: XXX leaves the image
// out, as if the mode hid it, and so does Hide; the image as it now is comes
// with it.
const rates = [];
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    if (href.includes('/model-manager/gallery/rate')) {
        const body = new URLSearchParams(String(init.body || ''));
        rates.push(body);
        const of = [WITH, WITHOUT, NO_DATA].find((img) => img.id === Number(body.get('image')));
        const hiding = body.has('hidden');
        const level = hiding ? of.user_level ?? of.mm_level : Number(body.get('level')) || 1;
        Object.assign(of, hiding ? { mm_hidden: body.get('hidden') === '1' || undefined }
            : { mm_level: level, user_level: body.get('level') ? level : undefined });
        const drawn = level === 16 || of.mm_hidden ? null : (of === NO_DATA ? checkpointTile : tile)({ ...of });
        return reply({ success: true, ...(hiding ? { hidden: !!of.mm_hidden } : { level }), tile: drawn, image: { ...of },
                       state: { total: 3, filtered: drawn ? 3 : 2 }, scope: { count: drawn ? 3 : 2 } });
    }
    if (href.includes('/model-manager/gallery/browse')) {
        return reply({ success: true, seed: 1, more: false, state: { total: 3, filtered: 3 }, scope: { count: 3 },
                       tiles: [tile(WITH), tile(WITHOUT), checkpointTile(NO_DATA)] });
    }
    if (href.includes('/model-manager/ui-options')) return reply({ success: true, samplers: [], schedulers: [], gallery_grid: 'Classic' });
    return reply({ success: true });
};

// The page's one listener for data-action, which another tab would have started.
await startServices('calls.mjs');
await startTab('gallery');
await waitFor('the grid', () => document.querySelectorAll('#gal_grid .gen-tile').length === 3);

const viewer = () => document.querySelector('.mm-viewer');
const buttons = () => Array.from(viewer()?.querySelectorAll('.mm-viewer-actions > button') || [])
    .map((b) => b.textContent.trim());
const button = (label) => Array.from(viewer()?.querySelectorAll('.mm-viewer-actions > button') || [])
    .find((b) => b.textContent.trim().startsWith(label));

await press(document.querySelector('#gal_grid [data-action="gallery.view"][data-tile="0"]'));
await waitFor('the viewer', () => viewer());
check('its id, as the card shows it', viewer()?.querySelector('.mm-image-id')?.textContent.replace(/\s+/g, ' ').trim(),
      'Image ID: 9001');
check('the resources its data lists, as the card shows them',
      viewer()?.querySelector('.mm-image-resources')?.textContent.includes('sea_spray_v1'), true);
check('its prompt, as before', viewer()?.querySelector('.mm-image-prompt')?.textContent.includes('a lighthouse at dusk'), true);
check('the card\'s buttons, in its order, Save image after View on Civitai (#130), and Show model',
      buttons().map((b) => b.replace(/ \(.*\)$/, '')),
      ['Send to txt2img', 'Copy Prompt', 'Show All', 'View on Civitai', 'Save image', 'Resources', 'Show model']);
check('Save image asks this server for the image\'s original, by its id alone',
      button('Save image')?.getAttribute('data-save-url'), '/model-manager/images/save?image_id=9001');
check('Resources with its count', /^Resources \(\d+\+?\)$|^Resources$/.test(button('Resources')?.textContent.trim() || ''), true);
check('Copy Prompt copies the prompt', button('Copy Prompt')?.getAttribute('data-copy'), 'a lighthouse at dusk');
check('View on Civitai opens the image there', button('View on Civitai')?.getAttribute('data-open-url'),
      'https://civitai.com/images/9001');
button('Show All')?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('Show All', () => document.querySelector('#mm_meta_modal'));
check('Show All opens every field, over the viewer', !!document.querySelector('#mm_meta_modal'), true);
document.querySelector('#mm_meta_modal .mm-modal-close')?.dispatchEvent(new window.Event('click', { bubbles: true }));

viewer()?.querySelector('.mm-viewer-next')?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the second image', () => viewer()?.querySelector('.mm-image-id')?.textContent.includes('9002'));
check('an image whose data names no resource offers no Resources', buttons(),
      ['Send to txt2img', 'Copy Prompt', 'Show All', 'View on Civitai', 'Save image', 'Show model']);

// No generation data, in a checkpoint's gallery: Send disabled on the tile
// and in the viewer, saying why - it was pressable, and threw (#266).
const WHY = 'Civitai gave this image no generation data: nothing to send.';
const tileSend = document.querySelector('#gal_grid [data-action="gallery.send"][data-tile="2"]');
check('the tile\'s Send disabled, saying why', [tileSend?.disabled, tileSend?.getAttribute('title')], [true, WHY]);
viewer()?.querySelector('.mm-viewer-next')?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the third image', () => viewer()?.querySelector('.mm-image-id')?.textContent.includes('9003'));
check('the viewer\'s Send disabled, saying why', [button('Send')?.disabled, button('Send')?.getAttribute('title')], [true, WHY]);

// ------------------------------------------------------------- Rate (#361)
try {
const chip = (name) => [...(viewer()?.querySelectorAll('.mm-viewer-actions .mm-rate-chip') || [])]
    .find((el) => el.textContent.trim() === name);
viewer()?.querySelector('.mm-viewer-prev')?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the second image again', () => viewer()?.querySelector('.mm-image-id')?.textContent.includes('9002'));
const hideChip = () => viewer()?.querySelector('.mm-viewer-actions .mm-rate-hide');
const shownId = () => viewer()?.querySelector('.mm-image-id')?.textContent.replace(/\D+/g, '');
const gridIds = () => [...document.querySelectorAll('#gal_grid [data-action="gallery.view"]')]
    .map((el) => el.querySelector('img')?.getAttribute('data-src')?.match(/(\d+)\.jpeg/)?.[1]);
check('the viewer has the Rate row, the level it has outlined, and Hide after the levels',
      [viewer()?.querySelectorAll('.mm-viewer-actions .mm-rate-chip:not(.mm-rate-hide)').length,
       chip('PG')?.classList.contains('mm-rate-current'),
       viewer()?.querySelector('.mm-viewer-actions .mm-rate > :last-child')?.classList.contains('mm-rate-hide')],
      [5, true, true]);
press(chip('X'));
await waitFor('rated', () => chip('X')?.classList.contains('mm-rate-mine'));
check('a click rates the image shown; it stays shown, your rating filled',
      [rates.at(-1)?.get('image'), rates.at(-1)?.get('level'), shownId()], ['9002', '8', '9002']);
press(chip('XXX'));
await waitFor('rated away', () => gridIds().length === 2 && chip('XXX')?.classList.contains('mm-rate-mine'));
check('440. rated so the grid loses its tile: the viewer still shows it, XXX filled, so it can be taken back',
      [shownId(), gridIds()], ['9002', ['9001', '9003']]);
press(chip('XXX'));
await waitFor('cleared', () => gridIds().length === 3);
check('440. cleared there: shown in the grid again, back at its place; the viewer on it, no rating filled',
      [gridIds(), shownId(), viewer()?.querySelectorAll('.mm-viewer-actions .mm-rate-mine').length],
      [['9001', '9002', '9003'], '9002', 0]);
press(hideChip());
await waitFor('hidden', () => gridIds().length === 2 && hideChip()?.classList.contains('mm-rate-mine'));
check('440. Hide: asked for, the grid loses its tile, the viewer still shows it, Hide filled',
      [rates.at(-1)?.get('hidden'), rates.at(-1)?.has('level'), shownId(), gridIds(), hideChip()?.getAttribute('aria-pressed')],
      ['1', false, '9002', ['9001', '9003'], 'true']);
press(hideChip());
await waitFor('shown again', () => gridIds().length === 3);
check('440. Hide again: shown again, its tile back at its place', [rates.at(-1)?.get('hidden'), gridIds(), shownId()],
      ['0', ['9001', '9002', '9003'], '9002']);
press(hideChip());
await waitFor('hidden again', () => gridIds().length === 2);
viewer()?.querySelector('.mm-viewer-next')?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('on', () => shownId() === '9003');
check('440. moving on from it: the image after it, none skipped', shownId(), '9003');
viewer()?.querySelector('.mm-viewer-prev')?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('back', () => shownId() === '9001');
check('440. and back: the one before it - the hidden image is let go', [shownId(), gridIds()], ['9001', ['9001', '9003']]);
} catch (error) {
    check('Rate in the viewer: the row, a press, the image after', String(error), null);
}

done();
