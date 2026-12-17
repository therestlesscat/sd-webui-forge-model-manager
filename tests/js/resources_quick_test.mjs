// The Resources dialog's row between two looks at the downloads list (#477).
// A LoRA is here in a second or two, and the list is looked at once a second:
// its row showed one number on the way, 46% say, then Downloaded.
//
// Here: while the open dialog shows the row of a download coming, its percent
// is asked for more often, and drawn in that row alone. What a look
// does besides - the panel, the chips, a landing - stays the look's.
import { checker, mountTab, sharedModule, startServices } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
window.mmTiming = { poll: 400, downloadQuick: 20 };
const { check, waitFor, done } = checker();
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let asks = 0;
let answer = () => [];                     // each ask's downloads
let hold = null;                           // set: the next answer waits for it
const FILE = (versionId) => versionId * 10 + 1;
const dl = (id, percent, extra = {}) => ({ version_id: id, file_id: FILE(id), file_name: `v${id}.safetensors`, percent,
    status: 'downloading', total_bytes: 1000, downloaded_bytes: percent * 10, ...extra });
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    if (href.includes('/civitai/download/progress')) {
        asks += 1;
        const body = { success: true, downloads: structuredClone(answer()) };
        const held = hold;
        hold = null;
        if (held) await held;
        return reply(body);
    }
    if (href.includes('/civitai/download')) {
        const id = Number(init.body.get('version_id'));
        return reply({ success: true, version_id: id, version_name: 'v1', file_id: FILE(id), progress: dl(id, 0) });
    }
    if (href.includes('/ui-options')) return reply({ success: true, samplers: [], schedulers: [], has_api_key: true });
    return reply({ success: true });
};

const { downloads } = await sharedModule('downloads.mjs');
const { downloadResource, showImageResources } = await sharedModule('resources.mjs');
await startServices('downloads.mjs', 'resources.mjs');
const landed = [];
const batches = [];
downloads().onComplete((one) => landed.push(one.version_id));
downloads().onBatchDone(() => batches.push(1));
downloads().addPanel('mm');
let told = 0;
window.addEventListener('mm-resource-downloads', () => { told += 1; });

const open = (...ids) => showImageResources({ meta: { civitaiResources: ids.map((id) => (
    { type: 'lora', name: `L${id}`, modelVersionId: id, modelId: id + 100 })) } });
const cell = (id) => document.querySelector(`.mm-resources-modal [data-res-download="${id}"]`);
const words = (id) => cell(id)?.textContent.trim();
const panelRow = () => document.querySelector('#mm_download_list .mm-download-item');
/** Right after a look: the next is 400 ms away. */
const afterLook = async () => {
    const was = told;
    await waitFor('a look', () => told > was, 200);
};
/** How many asks come between two looks. */
const askedBetween = async () => {
    await afterLook();
    const before = asks;
    await pause(200);
    return asks - before;
};

// Each ask answers one percent more: what the row shows is what was asked.
let percent = 10;
answer = () => [dl(6001, percent++)];
await open(6001);
await downloadResource(6001, 6101);
await afterLook();
const row = panelRow();
const toldAt = told;
const seen = new Set();
for (let i = 0; i < 15; i++) {
    seen.add(words(6001));
    await pause(10);
}
check('a download coming: its row moves between two looks', seen.size >= 4, true);
check('    the panel is not drawn again by them, so a press on its buttons lands', panelRow() === row, true);
check('    nor are the chips told', told, toldAt);

answer = () => [dl(6001, 0, { status: 'pending' })];
// Pressed, it reads pending until its bytes come.
check('one not begun yet: asked about between two looks', await askedBetween() > 0, true);

// One that joins the list - started in another page, say - is the next look's, with its row in the panel.
answer = () => [dl(6001, 30)];
await afterLook();
answer = () => [dl(6001, 35), dl(6009, 5)];
await waitFor('a quick look', () => words(6001) === '35%', 200);
check('one that joins the list: not taken by them', downloads().get(FILE(6009)) === undefined, true);
await waitFor('the look', () => downloads().get(FILE(6009)), 200);

// One at a time: an answer slow to come is waited for.
answer = () => [dl(6001, 40)];
await afterLook();
let release;
hold = new Promise((resolve) => { release = resolve; });
await waitFor('the held ask', () => hold === null, 200);
const before = asks;
await pause(150);
check('an answer slow to come: no second ask beside it', asks - before, 0);
// Paused meanwhile, as a look says: the old answer does not bring it back.
answer = () => [dl(6001, 41, { status: 'paused' }), dl(6002, 5)];
await waitFor('the pause', () => words(6001) === 'Paused, 41%', 200);
release();
await pause(50);
check('    and what a look said since stands', words(6001), 'Paused, 41%');

// The end is the look's: what a landing sets off happens once.
answer = () => [dl(6001, 90)];
await waitFor('it goes on', () => words(6001) === '90%', 200);
await afterLook();
answer = () => [dl(6001, 100, { status: 'complete', synced: true })];
await pause(150);
check('ended between two looks: the row waits for the look', [words(6001), landed], ['90%', []]);
await waitFor('the landing', () => words(6001) === 'Downloaded', 200);
await pause(30);
check('    which says it landed, once', [landed, batches.length], [[6001], 1]);
const atEnd = asks;
await pause(500);
check('    nothing running: nothing asked', asks - atEnd, 0);

// Its row reads Downloaded, and another file comes from elsewhere: no row of that one to draw.
answer = () => [dl(6001, 100, { status: 'complete', synced: true }), dl(6010, 20)];
downloads().track(dl(6010, 20));
check('another file coming, with no row here: not asked about between two looks', [words(6001), await askedBetween()], ['Downloaded', 0]);

// Closed, the dialog has no row to draw.
answer = () => [dl(6003, 50)];
await open(6003);
await downloadResource(6003, 6103);
check('another, its row on screen: asked about between two looks', await askedBetween() > 0, true);
// A failed row beside it keeps its Retry: replaced under the pointer, a press on it is lost.
await open(6003, 6004);
await downloadResource(6004, 6104);
answer = () => [dl(6003, 50), dl(6004, 5, { status: 'error', error: 'no' })];
await waitFor('the failure', () => words(6004) === 'Retry', 200);
await afterLook();
const retry = cell(6004).querySelector('button');
const moved = asks;
await pause(200);
check('    a failed row beside it is not drawn again by them', [asks > moved, cell(6004).querySelector('button') === retry], [true, true]);
document.querySelector('#mm_meta_modal')?.close();
check('    the dialog closed: no longer', await askedBetween(), 0);

done();
process.exit(process.exitCode || 0);
