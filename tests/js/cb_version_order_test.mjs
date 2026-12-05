// The Civitai Browser's versions, newest published first (#463).
//
// The server stamps each model with its versions' order (mm_version_order,
// newest_first); modelVersions stays in Civitai's order. The pills are drawn
// in the stamped order, each keeping its place in modelVersions as its index,
// and a card's version - drawn, opened, downloaded - is the first in it,
// unless a search under Only stood the card on its paid version (#437) or a
// lookup named one (#456). A model with no stamp - a server not restarted
// since the update - keeps Civitai's order. The server's side is
// browser_api_test.py's.
import { act, checker, mountTab, openTab, press, startTab, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_civitai_browser.py');
// The paid switch is hidden since 0.92.10, and a hidden switch is Show: shown here, its code is checked as before.
document.getElementById('cb_paid_switch').hidden = false;
const { check, waitFor, done } = checker();

const file = (id) => ({ id, name: `f${id}.safetensors`, primary: true, sizeKB: 1024 });
const version = (id, name, publishedAt, baseModel, extra = {}) => ({
    id, name, publishedAt, baseModel, images: [], paid_access: null, files: [file(id * 10)], ...extra });
const PAID = { permanent: true, ends_at: null, owned: null };

// Listed by its creator oldest first, the newest in the middle.
const LISTED = {
    id: 70, name: 'Model 70', type: 'LORA', stats: {}, creator: {}, owned_locally: false,
    modelVersions: [version(701, 'Jan', '2025-01-01T10:00:00.000Z', 'SD 1.5'),
                    version(702, 'Mar', '2026-03-01T10:00:00.000Z', 'SDXL 1.0'),
                    version(703, 'Sep', '2025-09-01T10:00:00.000Z', 'Pony')],
    mm_version_order: [702, 703, 701],
};
// The same shape with no stamp: as a server not yet restarted answers.
const UNSTAMPED = {
    id: 71, name: 'Model 71', type: 'LORA', stats: {}, creator: {}, owned_locally: false,
    modelVersions: [version(711, 'Old', '2025-01-01T10:00:00.000Z', 'SD 1.5'),
                    version(712, 'New', '2026-03-01T10:00:00.000Z', 'SDXL 1.0')],
};
// Under Only: its newest free; two paid, the first in Civitai's order the older.
const PAID_MODEL = {
    id: 72, name: 'Model 72', type: 'LORA', stats: {}, creator: {}, owned_locally: false,
    modelVersions: [version(721, 'Free', '2026-06-01T10:00:00.000Z', 'SDXL 1.0'),
                    version(722, 'Paid old', '2025-06-01T10:00:00.000Z', 'Pony', { paid_access: PAID }),
                    version(723, 'Paid new', '2026-01-01T10:00:00.000Z', 'Illustrious', { paid_access: PAID })],
    mm_version_order: [721, 723, 722],
};

const posted = [];
const stream = (lines) => {
    const queue = lines.map((line) => new TextEncoder().encode(JSON.stringify(line) + '\n'));
    return { ok: true, status: 200, body: { getReader: () => ({
        read: async () => (queue.length ? { done: false, value: queue.shift() } : { done: true }),
        cancel: async () => {},
    }) } };
};
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (href.includes('/civitai/download/progress')) return reply({ success: true, downloads: [] });
    if (href.includes('/civitai/download')) {
        const asked = { model: Number(init.body.get('model_id')), version: Number(init.body.get('version_id')),
                        file: Number(init.body.get('file_id')) };
        posted.push(asked);
        return reply({ success: true, progress: { version_id: asked.version, file_id: asked.file,
                                                  file_name: 'x.safetensors', status: 'pending', synced: false } });
    }
    if (href.includes('/civitai/owned')) return reply({ success: true, models: {}, versions: {} });
    // A lookup by a list (#456): 799 a version Civitai no longer lists, 703 one it does.
    // Two named, the second model 71's: two cards, and the details stay closed.
    if (href.includes('/civitai/models/by-id')) {
        const named = (new URLSearchParams(init.body || '').get('versions') || '').split(',').map(Number);
        const models = named.length > 1 ? [LISTED, UNSTAMPED] : [LISTED];
        return reply({ success: true, models: structuredClone(models),
                       opens: Object.fromEntries(models.map((m, i) => [String(m.id), named[i]])),
                       missing: { models: [], versions: [] }, unasked: { models: [], versions: [] } });
    }
    if (href.includes('/civitai/models/stream')) {
        return stream([{ type: 'meta', pageSize: 20 }, { type: 'model', model: structuredClone(PAID_MODEL) },
                       { type: 'done', nextCursor: null, filterStats: null }]);
    }
    const single = href.match(/\/civitai\/models\/(\d+)/);
    if (single) return reply({ success: true, model: structuredClone([LISTED, UNSTAMPED].find((m) => m.id === Number(single[1]))) });
    if (href.includes('/model-manager/civitai/models')) {
        return reply({ success: true, pageSize: 20, nextCursor: null, cardWidth: 200, cardHeight: 280,
                       filterStats: null, models: structuredClone([LISTED, UNSTAMPED]) });
    }
    return reply({ success: true });
};

window.mmTiming = { poll: 60 };
await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));

const $ = (id) => document.getElementById(id);
const cards = () => Array.from(document.querySelectorAll('#cb_grid .model-card'));
const status = () => $('cb_status').textContent.trim();
const pills = () => Array.from(document.querySelectorAll('#cb_details .mm-version-pill'));
const pillNames = () => pills().map((pill) => pill.textContent.trim());
const shown = () => pills().filter((pill) => pill.classList.contains('active')).map((pill) => pill.textContent.trim());
const opened = (name) => waitFor(`the details on ${name}`, () => $('cb_details').style.display === 'block'
    && shown().join() === name, 100);

// ------------------------------------------------------------ a search
$('cb_search').value = 'loras';
act('civitaiBrowser.search');
await waitFor('the page', () => cards().length === 2);
check('463. the card draws its newest version: its base model', cards()[0].querySelector('.base-model')?.textContent,
      'SDXL 1.0');
check('    guard: with no stamp, Civitai\'s first, as before', cards()[1].querySelector('.base-model')?.textContent,
      'SD 1.5');

act('civitaiBrowser.openModel', { index: 0 });
await opened('Mar');
check('463. opened with nothing named: on the newest, its pills newest first', [pillNames(), shown()],
      [['Mar', 'Sep', 'Jan'], ['Mar']]);
check('    each pill keeps its place in Civitai\'s list as its index',
      pills().map((pill) => pill.dataset.index), ['1', '2', '0']);

// The Model Manager's pills on the page too, its second one shown: a press
// here must not touch them. Sep is pressed: shown by neither the old code
// (Jan) nor the new (Mar), so the press runs its loop either way.
document.body.insertAdjacentHTML('beforeend', '<div id="mm_details">'
    + '<button class="mm-version-pill" data-index="0">a</button>'
    + '<button class="mm-version-pill active" data-index="1">b</button></div>');
const theirs = () => Array.from(document.querySelectorAll('#mm_details .mm-version-pill'))
    .map((pill) => pill.classList.contains('active'));
press(pills().find((pill) => pill.textContent.trim() === 'Sep'));
await opened('Sep');
check('    guard: a pill pressed is the one shown, its version\'s details with it',
      [shown(), $('cb_details').textContent.includes('703')], [['Sep'], true]);
check('463. a pill pressed leaves the Model Manager\'s pills as they were', theirs(), [false, true]);
document.getElementById('mm_details').remove();

act('civitaiBrowser.openModel', { index: 1 });
await opened('Old');
check('    guard: with no stamp, pills in Civitai\'s order, opened on its first', [pillNames(), shown()],
      [['Old', 'New'], ['Old']]);

// --------------------------------------------------- Download selected
tick('civitaiBrowser.selecting', true);
cards()[0].dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
await act('civitaiBrowser.downloadSelected');
check('463. Download selected queues the card\'s newest version', posted, [{ model: 70, version: 702, file: 7020 }]);
tick('civitaiBrowser.selecting', false);

// ------------------------------------------------------------- lookups
await openTab('civitaiBrowser', 'showModel', 'model:70');
await opened('Mar');
check('463. model:70, naming no version: opened on the newest', shown(), ['Mar']);

const lookUp = async (words) => {
    $('cb_status').textContent = '';
    $('cb_search').value = words;
    act('civitaiBrowser.search');
    await waitFor(`the lookup ${words}`, () => status().startsWith('Showing'));
};
await lookUp('version:799');
await opened('Mar');
check('463. a version: lookup naming a version no longer listed: opened on the newest, and it says so',
      [shown(), /no longer among model 70's versions/.test(status())], [['Mar'], true]);

await lookUp('version:703');
await opened('Sep');
check('    guard: a version a lookup named opens as named', shown(), ['Sep']);

// The lookup's other way: a model and its version, the version gone.
$('cb_status').textContent = '';
await openTab('civitaiBrowser', 'showModel', 'model:70 version:799');
await waitFor('the lookup of model 70\'s gone version', () => status().startsWith('Version 799'));
await opened('Mar');
check('463. model:70 version:799, a version no longer listed: opened on the newest', shown(), ['Mar']);

// Two named, one gone: no details open, and the card pressed, or ticked for
// Download selected, takes the newest in the gone one's place.
await lookUp('version:799, 711');
check('    two models: their cards, no details', [cards().length, $('cb_details').style.display], [2, 'none']);
act('civitaiBrowser.openModel', { index: 0 });
await opened('Mar');
check('463. a card whose named version is gone, pressed: opened on the newest', shown(), ['Mar']);
// The first Download selected's file is off the downloads list first, or it
// reads as on its way and is not asked for again.
await waitFor('the downloads list to empty', () => !document.getElementById('cb_download_list')?.children.length);
posted.length = 0;
tick('civitaiBrowser.selecting', true);
cards()[0].dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
await act('civitaiBrowser.downloadSelected');
check('463. and Download selected queues the newest for it', posted, [{ model: 70, version: 702, file: 7020 }]);
tick('civitaiBrowser.selecting', false);

// --------------------------------------------- under Only (#437, unchanged)
$('cb_search').value = '';
$('cb_paid_only').checked = true;
act('civitaiBrowser.search');
await waitFor('the Only page', () => cards().length === 1 && cards()[0].textContent.includes('Model 72'));
check('    guard: under Only the card draws its first paid version in Civitai\'s order, not the newest',
      cards()[0].querySelector('.base-model')?.textContent, 'Pony');
act('civitaiBrowser.openModel', { index: 0 });
await opened('Paid old ⬥');
check('    guard: and opens on it', shown(), ['Paid old ⬥']);
check('463. its pills newest first', pillNames(), ['Free', 'Paid new ⬥', 'Paid old ⬥']);
$('cb_paid_show').checked = true;

done();
