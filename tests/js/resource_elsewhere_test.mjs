// A chip, and a Resources row, for a download started elsewhere (#206). A
// chip and a row read a download only through what a press of theirs
// recorded (resourceDownloads): one the Civitai Browser's Download started
// left the chip yellow, "click to download", while the Browser's button said
// Downloading..., and nothing turned it green once it landed.
//
// Now a chip or row drawn for a version whose download is on its way in the
// downloads list follows it as a press's own, and the chips and rows are
// drawn again whenever a download comes on its way. Never for a version the
// library holds; and once such a download lands, the library says whether
// the image's file came (another file of the version may have, #374). A
// deleted version's newest coming is followed as the stand-in its own button
// would fetch (#205). And a Dismiss tells the chips, so a dismissed failed
// download's chip stops saying it failed.
//
// A download "from the Browser" is put into the list the way the Browser's
// press puts it there - the server's answer handed to `track` - and moved on
// by the list's own poll over the stand-in's answers.
import { checker, forgeRefreshButtons, mountTab, sharedModule, startServices, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_generations.py');
window.mmTiming = { poll: 20, downloadQuick: 20, sendRecheck: 20, sendRecheckMax: 300, refreshMax: 1500, frame: 5 };
const { check, waitFor, done } = checker();
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const TRIES = 25;
document.body.insertAdjacentHTML('beforeend', `
    <div id="txt2img_prompt"><textarea></textarea></div>
    <div id="txt2img_neg_prompt"><textarea></textarea></div>
    <div id="txt2img_neg_prompt_row"></div>`);

// ------------------------------------------------------------- the server
const FILE = (id, n = 1) => id * 10 + n;
let progress = [];                 // the downloads list, as the server keeps it
const held = new Set();            // versions the library holds
const heldHashes = new Map();      // a file the library holds, by its hash -> its version
const otherFiles = {};             // hash -> another file of its version the library holds (#374)
let imageResourceAsks = 0;
let renameSwitch = false;
const posts = [];
const hashVersions = {};           // what Civitai says a hash is
const hashTypes = {};              // its model's type, where not a LoRA
let predictDelay = 0;
// 7301 is deleted from Civitai; its model's newest is 7309.
const GONE = 7301;
const NEWEST = 7309;
const missingAnswer = (id) => (id === GONE
    ? { model_id: id + 1000, version_gone: true, newest: { version_id: NEWEST, version_name: 'v9', file_stem: 'nine' } }
    : { model_id: id + 1000, file_stem: `lora${id}` });
const fileOf = (id) => ({ version_id: id, file_stem: id === NEWEST ? 'nine' : `lora${id}`, file_type: 'LORA',
                          architecture: 'sd', in_prompt: true });
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => structuredClone(body) });
    if (href.includes('/civitai/download/progress')) return reply({ success: true, downloads: progress });
    if (href.includes('/civitai/download/dismiss')) return reply({ success: true });
    if (href.includes('/civitai/download')) {
        // A chip's own press: the server names the version's primary file.
        const id = Number(init.body.get('version_id'));
        posts.push(id);
        const item = { version_id: id, file_id: FILE(id, 7), file_name: `v${id}.safetensors`, status: 'pending', percent: 0 };
        progress = [...progress, item];
        return reply({ success: true, version_id: id, version_name: 'v1', file_id: item.file_id, progress: item });
    }
    if (href.includes('/image-resources')) {
        imageResourceAsks += 1;
        const params = new URL(href, 'http://webui').searchParams;
        const ids = (params.get('version_ids') || '').split(',').filter(Boolean).map(Number);
        const hashes = (params.get('hashes') || '').split(',').filter(Boolean);
        return reply({ success: true, embeddings: [], names: {},
                       versions: Object.fromEntries(ids.filter((id) => held.has(id)).map((id) => [id, fileOf(id)])),
                       hashes: Object.fromEntries(hashes.filter((h) => heldHashes.has(h)).map((h) => [h, fileOf(heldHashes.get(h))])),
                       other_files: Object.fromEntries(hashes.filter((h) => otherFiles[h]).map((h) => [h, otherFiles[h]])) });
    }
    if (href.includes('/missing-resources')) {
        const wanted = JSON.parse(new URLSearchParams(String(init.body)).get('versions'));
        return reply({ success: true, hashes: {},
                       versions: Object.fromEntries(wanted.map(({ version_id: id }) => [id, missingAnswer(id)])) });
    }
    // Forge's checkpoint refresh, answered after `predictDelay`: a slow Forge, for guard 7.
    if (href.includes('/run/predict')) { await pause(predictDelay); return reply({}); }
    if (href.includes('/resolve-hashes')) {
        const asked = new URLSearchParams(String(init.body)).get('hashes').split(',');
        return reply({ success: true, resolved: Object.fromEntries(asked.map((h) => [h, hashVersions[h]
            ? { version_id: hashVersions[h], model_id: hashVersions[h] + 1000, name: `L${hashVersions[h]}`,
                model_type: hashTypes[h] || 'LORA', version_name: 'v1' } : { version_id: null }])) });
    }
    if (href.includes('/model-manager/send/checkpoints')) {
        return reply({ success: true, checkpoints: [], suggested: [], picked: null,
                       same_base: { base_model: 'SD 1.5', names: [] }, loaded: null, family: 'sd' });
    }
    if (href.includes('/ui-options')) {
        return reply({ success: true, samplers: [], schedulers: [], has_api_key: true, rename_loras: renameSwitch,
                       family_names: { sd: 'SD 1.x' } });
    }
    return reply({ success: true });
};

const { downloads } = await sharedModule('downloads.mjs');
const resources = await sharedModule('resources.mjs');
const chips = await sharedModule('chips.mjs');
await startServices('core.mjs', 'calls.mjs', 'forge.mjs', 'downloads.mjs', 'resources.mjs', 'chips.mjs');
const refresh = forgeRefreshButtons(document, window);
const presses = () => refresh.filter((p) => p === 'checkpoints').length;

// ------------------------------------------------------------- the page
/** The Browser's Download for a version: the server queues the file, and its answer is followed. */
const browser = (id, n = 1, change = {}) => {
    const item = { version_id: id, file_id: FILE(id, n), file_name: `v${id}-${n}.safetensors`, status: 'pending',
                   percent: 0, ...change };
    progress = [...progress.filter((p) => p.file_id !== item.file_id), item];
    downloads().track(structuredClone(item));
};
const set = (file, change) => { progress = progress.map((p) => (p.file_id === file ? { ...p, ...change } : p)); };
const land = (file) => set(file, { status: 'complete', percent: 100, synced: true });
// One download no chip shows keeps the list polling, as a batch does.
const KEEPER = FILE(8888);

const lora = (id, extra = {}) => ({ type: 'LORA', name: `L${id}`, modelVersionId: id, modelId: id + 1000,
                                    modelVersionName: 'v1', ...extra });
const imageOf = (...ids) => ({ id: ids[0], meta: { prompt: 'a cat', civitaiResources: ids.map((id) => lora(id)) } });
// Named in the prompt by a tag the infotext's list gives a hash for, the name not the file's: a rename's case.
const tagged = (id) => ({ id, meta: { prompt: `a cat, <lora:L${id}:1>`, civitaiResources: [lora(id)],
                                      resources: [{ type: 'lora', name: `L${id}`, hash: `h${id}` }] } });
/** Chips under the prompt, as a Send leaves them: the source kept, the library and Civitai asked. */
const sendChips = async (img) => {
    document.querySelector('#txt2img_prompt textarea').value = img.meta.prompt;
    const files = await chips.fetchImageFiles(img);
    const missing = { success: true, hashes: Object.fromEntries((img.meta.resources || [])
        .filter((r) => hashVersions[r.hash]).map((r) => [r.hash, hashVersions[r.hash]])), versions: Object.fromEntries(
        (img.meta.civitaiResources || []).filter((r) => !(files.versions || {})[String(r.modelVersionId)])
            .map((r) => [r.modelVersionId, missingAnswer(r.modelVersionId)])) };
    const source = { img, gallery: null, files, missing };
    chips.resourceChipSources.txt2img = source;
    chips.showResourceChips('txt2img', chips.arrangeChips(chips.collectResourceChips(img.meta, files, null, missing).chips, source));
};
const row = () => document.querySelector('#mm_resource_chips_txt2img');
const chipNames = { [GONE]: 'nine', 7020: 'L7020' };
const chipOf = (id) => [...document.querySelectorAll('#mm_resource_chips_txt2img [data-chip]')]
    .find((b) => b.querySelector('.mm-resource-chip-name')?.textContent === (chipNames[id] || `lora${id}`));
const chipState = (id) => {
    const chip = chipOf(id);
    const status = chip && document.querySelector(`#mm_resource_chips_txt2img [data-status-chip="${chip.dataset.chip}"]`);
    return { disabled: chip?.disabled ?? null, state: chip?.dataset.state ?? null,
             progress: chip?.style.getPropertyValue('--mm-chip-progress') || null,
             line: (status?.textContent || '').replace(/^[^:]*:\s*/, '').trim() || null };
};
/** A page with no record of any download, as a fresh page is: the redraw for a new download is what finds one. */
const noRecords = () => { for (const id of Object.keys(resources.resourceDownloads)) delete resources.resourceDownloads[id]; };

browser(8888);

// --------------------------- guard 3, guard 1: a download no chip shows
await sendChips(imageOf(7001, 7003, 7004, 7006, 7007));
await waitFor('the chips', () => chipOf(7001), TRIES);
let writes = 0;
const watcher = new window.MutationObserver(() => { writes += 1; });
watcher.observe(row(), { childList: true, subtree: true, characterData: true });
let looks = 0;
downloads().onChange(() => { looks += 1; });
browser(8001);
await waitFor('the list looking on', () => looks >= 1, TRIES);
const afterArrival = writes;
const looksThen = looks;
await waitFor('three more looks at the list', () => looks >= looksThen + 3, TRIES);
check('guard 3. a download no chip shows, in a page with no record: the chips not written again over three more looks',
      writes - afterArrival, 0);
watcher.disconnect();
const pressesBefore = presses();
land(FILE(8001));
await waitFor('it landing', () => downloads().progress(FILE(8001))?.synced, TRIES);
await pause(80);
check('guard 1. it makes no record, and its landing, another download still running, presses no Forge refresh for it',
      [resources.resourceDownloads[8001] === undefined, presses() - pressesBefore], [true, 0]);

// ----------------------------------- 1: drawn before the download comes
check('1 (before). the chip is yellow, pressable', [chipState(7001).disabled, chipState(7001).state], [false, 'download']);
browser(7001);
await waitFor('the chip following it', () => chipState(7001).disabled === true, TRIES);
check('1. the Browser\'s download of the chip\'s version: the chip is disabled and says it is queued',
      [chipState(7001).disabled, chipState(7001).line], [true, 'queued']);
set(FILE(7001), { status: 'downloading', percent: 40 });
await waitFor('40%', () => chipState(7001).line === 'downloading, 40%', TRIES);
check('1. at 40%: filled to 40%, its line says so', [chipState(7001).progress, chipState(7001).line], ['40%', 'downloading, 40%']);

// ----------------------------------------------- 3: paused elsewhere
browser(7003, 1, { status: 'paused', percent: 40 });
await waitFor('the paused one', () => chipState(7003).line === 'paused at 40%, click to resume', TRIES);
check('3. a download paused in the Browser: says so, and a press resumes it', [chipState(7003).disabled, chipState(7003).line], [false, 'paused at 40%, click to resume']);

// ------------------------------------------------- 4: it lands
const asksAtLanding = imageResourceAsks;
held.add(7001);
land(FILE(7001));
await waitFor('the chip in the library', () => chipState(7001).state === 'have' && !chipState(7001).line, TRIES);
check('4. landed: the chips are looked up again, and the chip is green, in the library',
      [imageResourceAsks > asksAtLanding, chipState(7001).state, chipState(7001).disabled], [true, 'have', false]);

// ------------------------------------------------- 5, 12: it fails, dismissed
browser(7004);
await waitFor('7004 followed', () => chipState(7004).line === 'queued', TRIES);
set(FILE(7004), { status: 'error', error: 'Civitai answered 503' });
await waitFor('7004 failed', () => /download failed/.test(chipState(7004).line || ''), TRIES);
check('5. failed in the Browser: the chip says why, and offers a retry',
      [chipState(7004).disabled, chipState(7004).line], [false, 'download failed: Civitai answered 503, click to retry']);

// 12: a chip's own download, failed, then dismissed in the panel.
// The chips' row listens for its own clicks, not through the page's actions.
chipOf(7007).dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await waitFor('7007 asked for', () => posts.includes(7007) && chipState(7007).line === 'queued', TRIES);
set(FILE(7007, 7), { status: 'error', error: 'Civitai answered 503' });
await waitFor('7007 failed', () => /download failed/.test(chipState(7007).line || ''), TRIES);
// Nothing else on its way: the poll stops, as it does once a batch is over.
land(KEEPER);
set(FILE(7003), { status: 'cancelled' });
await waitFor('the poll stopping', () => !downloads().busy(), TRIES);
await pause(60);
downloads().dismiss(FILE(7007, 7));
await pause(60);
check('12. a chip\'s own failed download, dismissed: the chip no longer says it failed, and is missing again',
      [chipState(7007).line, chipState(7007).state, chipState(7007).disabled], [null, 'download', false]);
browser(8888, 2);                                   // the list polls again from here

// ----------------------- 6: the same file come back on its way (Retry)
noRecords();
browser(7005);
await pause(80);
set(FILE(7005), { status: 'error', error: 'Civitai answered 503' });
await waitFor('7005 failed', () => downloads().progress(FILE(7005))?.status === 'error', TRIES);
await sendChips(imageOf(7001, 7005));
check('6 (before). drawn after the Browser\'s download failed: the chip is yellow',
      [chipState(7005).disabled, chipState(7005).state], [false, 'download']);
set(FILE(7005), { status: 'pending', error: null });
await waitFor('7005 again', () => chipState(7005).line === 'queued', TRIES);
check('6. the panel\'s Retry puts the same file on its way: the chip follows it', chipState(7005).line, 'queued');

// ------------------------------------------- 7: file A gone, file B comes
await sendChips(imageOf(7001, 7006));
browser(7006, 1);
await waitFor('7006 on file A', () => chipState(7006).line === 'queued', TRIES);
set(FILE(7006, 1), { status: 'cancelled' });
await waitFor('A cancelled', () => downloads().progress(FILE(7006, 1))?.status === 'cancelled', TRIES);
downloads().dismiss(FILE(7006, 1));
browser(7006, 2);
set(FILE(7006, 2), { status: 'downloading', percent: 25 });
await waitFor('7006 on file B', () => chipState(7006).line === 'downloading, 25%', TRIES);
check('7. A cancelled and dismissed, then B of the same version from the Browser: the chip follows B',
      chipState(7006).line, 'downloading, 25%');

// ---------- 14, 15, 16: a record whose file failed, then another download of its version
await sendChips(imageOf(7001, 7014, 7015, 7016));
// 14: a chip's own press, failed and dismissed, then the Browser's download of the version.
chipOf(7014).dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await waitFor('7014 asked for', () => posts.includes(7014) && chipState(7014).line === 'queued', TRIES);
set(FILE(7014, 7), { status: 'error', error: 'Civitai answered 503' });
await waitFor('7014 failed', () => /download failed/.test(chipState(7014).line || ''), TRIES);
downloads().dismiss(FILE(7014, 7));
await waitFor('7014 missing again', () => chipState(7014).state === 'download' && !chipState(7014).disabled, TRIES);
browser(7014, 2);
await waitFor('7014 following the Browser', () => chipState(7014).line === 'queued', TRIES);
check('14. a chip\'s own download failed and dismissed, then the Browser\'s download of the version: the chip follows it',
      [chipState(7014).disabled, chipState(7014).line], [true, 'queued']);
// 15: the Browser's file A fails and stays in the list; its file B comes.
browser(7015, 1);
await waitFor('7015 on A', () => chipState(7015).line === 'queued', TRIES);
set(FILE(7015, 1), { status: 'error', error: 'Civitai answered 503' });
await waitFor('7015 A failed', () => /download failed/.test(chipState(7015).line || ''), TRIES);
browser(7015, 2);
set(FILE(7015, 2), { status: 'downloading', percent: 30 });
await waitFor('7015 on B', () => chipState(7015).line === 'downloading, 30%', TRIES);
check('15. the Browser\'s file A failed and still listed, then its file B: the chip follows B', chipState(7015).line, 'downloading, 30%');
// 16: the same, A cancelled - the fp32 cancelled, the fp16 taken.
browser(7016, 1);
await waitFor('7016 on A', () => chipState(7016).line === 'queued', TRIES);
set(FILE(7016, 1), { status: 'cancelled' });
await waitFor('7016 A cancelled', () => /cancelled/.test(chipState(7016).line || ''), TRIES);
browser(7016, 2);
set(FILE(7016, 2), { status: 'downloading', percent: 30 });
await waitFor('7016 on B', () => chipState(7016).line === 'downloading, 30%', TRIES);
check('16. the Browser\'s file A cancelled, not dismissed, then its file B: the chip follows B', chipState(7016).line, 'downloading, 30%');

// ------------------------------------------ 2: drawn after it began
browser(7002, 1, { status: 'downloading', percent: 40 });
await pause(80);
await sendChips(imageOf(7001, 7002));
check('2. drawn while the Browser\'s download is at 40%: busy at once',
      [chipState(7002).disabled, chipState(7002).line], [true, 'downloading, 40%']);

// -------------------------- 10, guard 6: a deleted version's newest, renames
renameSwitch = true;
await sendChips(imageOf(7001, GONE));
check('10 (before). a deleted version\'s chip says a press downloads the newest',
      /deleted from Civitai; a press downloads v9/.test(chipState(GONE).line || ''), true);
browser(NEWEST);
await waitFor('the newest followed', () => chipState(GONE).line === 'queued', TRIES);
held.add(NEWEST);
land(FILE(NEWEST));
await waitFor('the newest in the library', () => chipState(GONE).state === 'have', TRIES);
const prompt = () => document.querySelector('#txt2img_prompt textarea').value;
check('10. the Browser\'s download of its newest followed; landed, green under the newest\'s file, standing in',
      [chipState(GONE).state, chipOf(GONE)?.title.includes('the newest')], ['have', true]);

// guard 6: a version's own download from the Browser renames with the switch on, not off.
for (const [on, id] of [[false, 7011], [true, 7012]]) {
    renameSwitch = on;
    hashVersions[`h${id}`] = id;
    await sendChips(tagged(id));
    browser(id);
    await waitFor(`${id} followed`, () => chipState(id).line === 'queued', TRIES);
    held.add(id);
    heldHashes.set(`h${id}`, id);
    land(FILE(id));
    await waitFor(`${id} in the library`, () => chipState(id).state === 'have', TRIES);
    await pause(40);
    // Off, a guard: nothing renames it today either. On, new: today the chips never look up again.
    check(on ? '6 (rename). landed with Send may rename on, the tag is renamed to the file'
             : 'guard 6. landed with Send may rename off, the tag is left as it was',
          [prompt().includes(`<lora:L${id}:1>`), prompt().includes(`<lora:lora${id}:1>`)], [!on, on]);
}
renameSwitch = false;

// ----------------------- 13: landed, not yet in the library, when drawn
browser(7013, 1, { status: 'complete', percent: 100, synced: false });
await pause(60);
await sendChips(imageOf(7001, 7013));
check('13. drawn while the Browser\'s download is being added to the library: busy, "adding to library..."',
      [chipState(7013).disabled, chipState(7013).line], [true, 'adding to library...']);
held.add(7013);
land(FILE(7013));

// Nothing else on its way from here: each landing below ends its batch, as a lone download's does -
// Forge told at the batch's end (onBatchDone), not at once beside another download (#504).
for (const file of [FILE(7005), FILE(7006, 2), FILE(7002), FILE(7014, 2), FILE(7015, 2), FILE(7016, 2)]) set(file, { status: 'cancelled' });
land(FILE(8888, 2));
await waitFor('the list at rest', () => !downloads().busy(), TRIES);

// ----------- guard 7: a chip named by its file's hash, the version's other file lands - alone, and
// Forge slow to answer its refresh, so the chips are looked up before the library's answer for the record;
// before any Resources dialog has opened, as a closed one's rows are asked about again at a landing too
predictDelay = 300;
hashVersions.h7020 = 7020;
await sendChips({ id: 20, meta: { prompt: 'a cat', resources: [{ type: 'lora', name: 'L7020', hash: 'h7020' }] } });
await waitFor('the hash-named chip', () => chipState(7020).state === 'download', TRIES);
const seen7 = [];
const watch7 = new window.MutationObserver(() => {
    const { state, line } = chipState(7020);
    const now = `${state}|${line}`;
    if (seen7.at(-1) !== now) seen7.push(now);
});
watch7.observe(row(), { childList: true, subtree: true, characterData: true });
browser(7020, 2);
await waitFor('7020 followed', () => chipState(7020).line === 'queued', TRIES);
held.add(7020);                            // the version, not the image's file
land(FILE(7020, 2));
await waitFor('7020 settled', () => resources.resourceDownloads[7020]?.settled, TRIES);
await pause(60);
watch7.disconnect();
predictDelay = 0;
check('guard 7. a chip naming its file by hash, the Browser\'s other file of its version lands: never green, never '
      + '"downloaded", and missing again once the library has answered',
      [seen7.some((s) => s.startsWith('have|') || s.endsWith('|downloaded')), chipState(7020).state, chipState(7020).line],
      [false, 'download', null]);

// ------------------------------------------------ 8: a Resources row
const modal = () => document.querySelector('.mm-resources-modal');
const cell = (id) => (modal()?.querySelector(`[data-res-download="${id}"]`)?.textContent || '').trim();
const close = () => document.querySelectorAll('#mm_meta_modal').forEach((n) => n.close());
await resources.showImageResources(imageOf(7008), null);
await waitFor('the row\'s Download', () => cell(7008) === 'Download', TRIES);
const seen = [];
const rowWatch = new window.MutationObserver(() => { const text = cell(7008); if (text && seen.at(-1) !== text) seen.push(text); });
rowWatch.observe(document.body, { childList: true, subtree: true, characterData: true });
browser(7008);
set(FILE(7008), { status: 'downloading', percent: 40 });
await waitFor('the row at 40%', () => /40%/.test(cell(7008)), TRIES);
held.add(7008);
land(FILE(7008));                          // alone: the batch ends, Forge's refreshes, then the library asked
await waitFor('the row Installed', () => cell(7008) === 'Installed', TRIES);
rowWatch.disconnect();
check('8. the row shows the Browser\'s download, then Setting up..., then Installed once the library holds it',
      [seen.some((t) => /40%/.test(t)), seen.includes('Setting up...'), seen.at(-1),
       seen.indexOf('Setting up...') < seen.indexOf('Installed')], [true, true, 'Installed', true]);
close();

// --------------------------- guard 4: held, its other file downloading
browser(8888, 3);
await resources.showImageResources(imageOf(7008), null);
await waitFor('the held row', () => cell(7008) === 'Installed', TRIES);
browser(7008, 2);
set(FILE(7008, 2), { status: 'downloading', percent: 40 });
await pause(100);
check('guard 4. a row the library holds stays Installed while the Browser downloads its version\'s other file',
      cell(7008), 'Installed');
close();

// ------------------- guard 5: the image's fp32 by hash, the fp16 lands
const HASH = 'abcdef0123';
hashVersions[HASH] = 7009;
await resources.showImageResources({ id: 9, meta: { prompt: 'p', resources: [{ type: 'lora', name: 'L7009', hash: HASH }] } }, null);
await waitFor('7009\'s Download', () => cell(7009) === 'Download', TRIES);
const seen5 = [];
const watch5 = new window.MutationObserver(() => { const text = cell(7009); if (text && seen5.at(-1) !== text) seen5.push(text); });
watch5.observe(document.body, { childList: true, subtree: true, characterData: true });
browser(7009, 2);
await waitFor('7009 followed', () => cell(7009) && cell(7009) !== 'Download', TRIES);
// The fp16 lands: the library now holds the version, not the image's file.
held.add(7009);
otherFiles[HASH] = { file_name: 'v7009-fp16.safetensors' };
land(FILE(7009, 2));
land(FILE(8888, 3));
await waitFor('the landing settled', () => resources.resourceDownloads[7009]?.settled, TRIES);
await pause(40);
watch5.disconnect();
check('guard 5. the Browser\'s other file of the version lands: the row never reads Installed, and ends offering the image\'s file',
      [seen5.includes('Installed'), cell(7009)], [false, 'Download']);
close();

// ---------------------------- 9: the Send line, the checkpoint coming
browser(8888, 4);
const CHECKPOINT = 7111;
let checkAnswer = 'missing';
const WAITS = { missing: 'The checkpoint is not in your library yet.', not_listed: 'Forge does not list the checkpoint yet.' };
const stopped = { why: WAITS.missing, reason: 'missing', waits: WAITS, run: () => {},
                  check: async () => checkAnswer };
const line = () => (modal()?.querySelector('.mm-res-send-status')?.textContent || '').replace(/\s+/g, ' ').trim();
await resources.showImageResources({ id: 11, meta: { civitaiResources: [
    { type: 'checkpoint', modelVersionId: CHECKPOINT, modelId: 11, name: 'A Checkpoint', modelVersionName: 'v1' }] } },
    null, { note: 'The checkpoint is not in your library.', send: stopped });
await tick('resources.chooseTick', false);
await waitFor('the line', () => line().includes('download it above'), TRIES);
browser(CHECKPOINT);
await waitFor('the line waiting', () => line().startsWith('Waiting for the checkpoint\'s download to finish'), TRIES);
check('9. a stopped Send, the checkpoint downloading from the Browser: the line says it waits for that download',
      line().startsWith('Waiting for the checkpoint\'s download to finish'), true);
held.add(CHECKPOINT);
checkAnswer = '';
land(FILE(CHECKPOINT));
land(FILE(8888, 4));
const sendButton = () => modal()?.querySelector('[data-action="resources.sendAgain"]');
await waitFor('Send ready', () => sendButton() && !sendButton().disabled, TRIES);
check('9. landed and listed: Send goes with the image\'s own checkpoint', Boolean(sendButton() && !sendButton().disabled), true);
close();

// 9: the Resources button's dialog - its box ticked while the image's checkpoint is missing - unticks itself
// once the Browser's download of it is in the library, and Send goes with it.
browser(8888, 6);
const box = () => modal()?.querySelector('[data-action="resources.chooseTick"]');
await resources.showImageResources({ id: 12, meta: { civitaiResources: [
    { type: 'checkpoint', modelVersionId: 7112, modelId: 12, name: 'B Checkpoint', modelVersionName: 'v1' }] } },
    null, { send: { opened: 'resources', run: () => {}, pick: () => {}, button: 'Send to txt2img' } });
await waitFor('the box ticked', () => box()?.checked === true, TRIES);
browser(7112);
await waitFor('7112 followed', () => cell(7112) && cell(7112) !== 'Download', TRIES);
held.add(7112);
land(FILE(7112));
land(FILE(8888, 6));
await waitFor('the box unticked', () => box()?.checked === false, TRIES);
check('9. the Resources button\'s dialog: landed, Choose the checkpoint unticks itself and Send goes with the image\'s own',
      [box()?.checked, line()], [false, 'Sends with the image\'s own checkpoint.']);
close();

// ------------------------------ 11: a deleted version's row, its newest
browser(8888, 5);
held.delete(NEWEST);
// A fresh page: no record of 10's download of the newest, which the list forgets.
downloads().dismiss(FILE(NEWEST));
noRecords();
await resources.showImageResources(imageOf(GONE), null);
await waitFor('the deleted row offers its newest', () => cell(GONE) === 'Download newest', TRIES);
browser(NEWEST, 2);
set(FILE(NEWEST, 2), { status: 'downloading', percent: 40 });
await waitFor('the newest\'s progress', () => /40%/.test(cell(GONE)), TRIES);
check('11. a deleted version\'s row, its newest from the Browser: the newest\'s progress', /40%/.test(cell(GONE)), true);
held.add(NEWEST);
land(FILE(NEWEST, 2));
land(FILE(8888, 5));
const status = () => (modal()?.querySelector(`[data-res-status="${GONE}"]`)?.textContent || '').replace(/\s+/g, ' ');
// As after the newest's own button: named as downloaded in the deleted version's place.
await waitFor('the newest standing in', () => /the newest, v9, downloaded in its place/.test(status()) && cell(GONE) === 'Installed', TRIES);
check('11. landed: the newest, v9, named as standing in, and the row Installed',
      [/the newest, v9, downloaded in its place/.test(status()), cell(GONE)], [true, 'Installed']);
close();

// ----- guard 8: the Resources button's box, the checkpoint's other file lands
browser(8888, 8);
hashVersions.h7130 = 7130;
hashTypes.h7130 = 'Checkpoint';
const box8 = () => modal()?.querySelector('[data-action="resources.chooseTick"]');
await resources.showImageResources({ id: 13, meta: { resources: [{ type: 'Checkpoint', name: 'C7130', hash: 'h7130' }] } },
    null, { send: { opened: 'resources', run: () => {}, pick: () => {}, button: 'Send to txt2img' } });
await waitFor('its box ticked', () => box8()?.checked === true, TRIES);
const seen8 = [];
const watch8 = new window.MutationObserver(() => { const on = box8()?.checked; if (on !== undefined && seen8.at(-1) !== on) seen8.push(on); });
watch8.observe(document.body, { childList: true, subtree: true, attributes: true });
browser(7130, 2);
await waitFor('7130 followed', () => cell(7130) && cell(7130) !== 'Download', TRIES);
held.add(7130);
otherFiles.h7130 = { file_name: 'v7130-other.safetensors' };
land(FILE(7130, 2));
land(FILE(8888, 8));
await waitFor('7130 settled', () => resources.resourceDownloads[7130]?.settled, TRIES);
await pause(60);
watch8.disconnect();
check('guard 8. the checkpoint\'s other file lands from the Browser: Choose the checkpoint never unticks itself',
      [seen8.includes(false), box8()?.checked], [false, true]);
close();

// ------------------------------------- guard 2: complete before the draw
browser(7010, 1, { status: 'complete', percent: 100, synced: true });
await pause(60);
await sendChips(imageOf(7001, 7010));
check('guard 2. a download already in the library when the chip is drawn makes no record; the chip says what the library says',
      [resources.resourceDownloads[7010] === undefined, chipState(7010).state], [true, 'download']);

done();
