// What is offered only while what it needs runs (#182): a download, while the
// downloads list runs. The Model Manager and the Civitai Browser start it,
// and a tab without them - Generations, the Queue - sends without it. The
// Resources dialog and the chips then offer no Download. A note's Sync,
// while the Model Manager is available: tab_links_test.mjs (#184).
import { checker, mountTab, sharedModule, startServices } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_generations.py');
const { check, waitFor, done } = checker();
document.body.insertAdjacentHTML('beforeend', '<div id="txt2img_neg_prompt_row"></div>');

globalThis.fetch = async () => ({ ok: true, status: 200,
    json: async () => ({ success: true, versions: {}, hashes: {}, downloads: [], resources: {} }) });

// As the Generations tab starts them: Send, and with it the Resources dialog
// and the chips - not the downloads list.
await startServices('core.mjs', 'calls.mjs', 'send.mjs');
const resources = await sharedModule('resources.mjs');
const chips = await sharedModule('chips.mjs');

// ------------------------------------------------------------ a download
const IMAGE = { id: 1, meta: { prompt: 'a prompt',
    civitaiResources: [{ type: 'LORA', name: 'Some LoRA', modelVersionId: 6001, modelId: 4001 }] } };
const CHIP = { kind: 'lora', name: 'some_lora', title: 'Some LoRA', weight: 1, versionId: 6001, modelId: 4001,
               installed: false };
const cell = () => document.querySelector('.mm-resources-modal [data-res-download="6001"]')?.innerHTML || '';
const chip = () => document.querySelector('#mm_resource_chips_txt2img [data-chip="0"]');

await resources.showImageResources(IMAGE, null);
const topLine = () => document.querySelector('.mm-resources-modal [data-res-downloads-off] .mm-banner > span:last-child')?.textContent.trim() || '';
await waitFor('the Resources dialog', () => document.querySelector('.mm-resources-modal [data-res-download="6001"]'));
await waitFor('the line at the top', () => topLine());
check('downloads off: the dialog says once, at its top, that downloads run with those tabs, and offers no Download (#451)',
      [topLine().startsWith('Downloads run while the Model Manager or the Civitai Browser is on'), cell().includes('resources.download')],
      [true, false]);
chips.showResourceChips('txt2img', [{ ...CHIP }]);
check('nor does its chip: it cannot be pressed, and says it is not available',
      [chip()?.disabled, chip()?.dataset.state], [true, 'unavailable']);
let asked = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (url) => { if (String(url).includes('/civitai/download')) asked += 1; return realFetch(url); };
await resources.downloadResource(6001, 4001);
check('and a download asked for all the same asks for nothing', asked, 0);

// A deleted version's newest held here (#402): the row offers nothing, so the line at the top is not drawn.
{
    const fetchBefore = globalThis.fetch;
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    globalThis.fetch = async (url) => {
        const href = String(url);
        if (href.includes('/missing-resources')) {
            return reply({ success: true, versions: { 6101: { model_id: 4101, version_gone: true, newest: {
                version_id: 6109, version_name: 'v2', file_stem: 'held_v2',
                file: { version_id: 6109, file_stem: 'held_v2', file_type: 'LORA', architecture: 'xl', in_prompt: true } } } } });
        }
        return fetchBefore(url);
    };
    document.querySelector('#mm_meta_modal')?.close();
    await resources.showImageResources({ id: 3, meta: { prompt: 'p', civitaiResources: [
        { type: 'LORA', name: 'Held newest', modelVersionId: 6101, modelId: 4101 }] } }, null);
    const heldCell = () => document.querySelector('.mm-resources-modal [data-res-download="6101"]')?.textContent.trim();
    await waitFor('the stand-in row', () => heldCell() === 'Installed');
    await new Promise((resolve) => setTimeout(resolve, 50));
    check('402. a deleted version\'s newest held here, downloads off: Installed, and no line at the top',
          [heldCell(), topLine()], ['Installed', '']);
    document.querySelector('#mm_meta_modal')?.close();
    globalThis.fetch = fetchBefore;
}

// A row found by its hash, the library holding it, downloads off: the line at the top never shows.
// The row is drawn before the library is asked about it, so a line drawn then would go again (#451).
{
    const fetchBefore = globalThis.fetch;
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    globalThis.fetch = async (url) => {
        const href = String(url);
        if (href.includes('/resolve-hashes')) {
            await sleep(80);
            return reply({ success: true, deferred: [], resolved: { abc1234567: { version_id: 9001, model_id: 900, name: 'Hashed',
                                                                                 version_name: 'v1', model_type: 'LORA' } } });
        }
        if (href.includes('/image-resources')) {
            await sleep(60);
            const ids = (new URL(href, 'http://x').searchParams.get('version_ids') || '').split(',').filter(Boolean);
            return reply({ success: true, versions: Object.fromEntries(ids.map((id) => [id, { version_id: Number(id) }])), hashes: {} });
        }
        if (href.includes('/missing-resources')) return reply({ success: true, versions: { 9001: { model_id: 900 } } });
        return reply({ success: true, versions: {}, hashes: {}, downloads: [], resources: {} });
    };
    document.querySelector('#mm_meta_modal')?.close();
    let lineSeen = false;
    const watch = new window.MutationObserver(() => {
        if (document.querySelector('.mm-resources-modal [data-res-downloads-off]')?.textContent.trim()) lineSeen = true;
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    await resources.showImageResources({ id: 2, meta: { prompt: 'p', resources: [{ type: 'lora', name: 'Hashed', hash: 'abc1234567' }] } }, null);
    await waitFor('the hashed row Installed',
                  () => document.querySelector('.mm-resources-modal [data-res-download="9001"]')?.textContent.includes('Installed'), 200);
    await sleep(200);
    watch.disconnect();
    check('a row found by its hash and Installed, downloads off: the line at the top never shown', lineSeen, false);
    document.querySelector('#mm_meta_modal')?.close();
    globalThis.fetch = fetchBefore;
}

await startServices('downloads.mjs');   // as the Model Manager or the Civitai Browser starts it
await resources.showImageResources(IMAGE, null);
await waitFor('the dialog again', () => cell().includes('resources.download'));
check('downloads on: the dialog offers Download', cell().includes('data-action="resources.download"'), true);
chips.showResourceChips('txt2img', [{ ...CHIP }]);
check('and so does the chip', [chip()?.disabled, chip()?.dataset.state], [false, 'download']);


done();
