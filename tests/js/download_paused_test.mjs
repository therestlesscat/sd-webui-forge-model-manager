// A paused download in the Resources dialog and in a chip (#221): Resume, and why
// where it paused by itself - Civitai's storage would not send the rest, its disk
// has no room. Both said "Paused, 0%" alone: the reason and the Resume button
// were only in the downloads list, in the Model Manager and the Civitai Browser.
import { checker, mountTab, press, sharedModule, startServices, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_generations.py');
window.mmTiming = { poll: 20, downloadQuick: 20, sendRecheck: 20, sendRecheckMax: 300, refreshMax: 1500, frame: 5 };
const { check, waitFor, done } = checker();
const TRIES = 25;
document.body.insertAdjacentHTML('beforeend', `
    <div id="txt2img_prompt"><textarea></textarea></div>
    <div id="txt2img_neg_prompt"><textarea></textarea></div>
    <div id="txt2img_neg_prompt_row"></div>`);

const WHY = 'Not enough room on D: for this file. It needs 6.46 GB. 3.20 GB is free, and 100.00 MB is always left free. '
    + 'Make 3.36 GB more room there, then press Resume.';
const item = (id, change) => ({ version_id: id, file_id: id * 10, file_name: `v${id}.safetensors`, status: 'paused',
                                percent: 0, error: null, ...change });
let progress = [item(7001, { error: WHY }), item(7002, { percent: 40 }), item(7003, { percent: 12.7, error: WHY })];
const controls = [];
let out = 0;
let most = 0;                                             // the most resumes asked at once
let asked = 0;
let fails = null;                                         // how a control is refused
let seen = null;                                          // what a look answers, while the list has moved on
let late = null;                                          // 'next' holds the next look's answer back; then what lets it go
let refuses = null;                                       // the reason a resume is answered with, still paused
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => structuredClone(body) });
    if (href.includes('/civitai/download/progress')) {
        const was = structuredClone(seen || progress);
        if (late === 'next') await new Promise((go) => { late = go; });
        return reply({ success: true, downloads: was });
    }
    if (href.includes('/civitai/download/control')) {
        const file = Number(init.body.get('file_id'));
        if (fails) return fails();
        const action = init.body.get('action');
        controls.push([action, file]);
        out += 1;
        most = Math.max(most, out);
        await new Promise((r) => setTimeout(r, 5));
        out -= 1;
        const then = action === 'pause' ? { status: 'paused' } : refuses ? { error: refuses } : { status: 'pending', error: null };
        progress = progress.map((p) => (p.file_id === file ? { ...p, ...then } : p));
        return reply({ success: true, downloads: progress });
    }
    if (href.includes('/civitai/download')) { asked += 1; return reply({ success: false, error: 'not asked for here' }); }
    if (href.includes('/image-resources')) return reply({ success: true, embeddings: [], names: {}, versions: {}, hashes: {}, other_files: {} });
    if (href.includes('/missing-resources')) {
        const wanted = JSON.parse(new URLSearchParams(String(init.body)).get('versions'));
        return reply({ success: true, hashes: {}, versions: Object.fromEntries(wanted.map(({ version_id: id }) =>
            [id, id === 7005 ? { model_id: 8005, version_gone: true, newest: { version_id: 7009, version_name: 'v9', file_stem: 'nine', size_kb: 1024 } }
                             : { model_id: id + 1000, file_stem: `lora${id}`, size_kb: 1024 }])) });
    }
    if (href.includes('/ui-options')) return reply({ success: true, samplers: [], schedulers: [], has_api_key: true, family_names: {} });
    return reply({ success: true });
};

const { downloads } = await sharedModule('downloads.mjs');
const resources = await sharedModule('resources.mjs');
const chips = await sharedModule('chips.mjs');
await startServices('core.mjs', 'calls.mjs', 'forge.mjs', 'downloads.mjs', 'resources.mjs', 'chips.mjs');
for (const one of progress) downloads().track(structuredClone(one));

const lora = (id) => ({ type: 'LORA', name: `L${id}`, modelVersionId: id, modelId: id + 1000, modelVersionName: 'v1' });
const img = { id: 1, meta: { prompt: 'a cat', civitaiResources: [7001, 7002, 7003].map(lora) } };

// --------------------------------------------------- the Resources dialog
const modal = () => document.querySelector('.mm-resources-modal');
const cell = (id) => modal()?.querySelector(`[data-res-download="${id}"]`);
const button = (id) => cell(id)?.querySelector('button');
const line = (id) => (modal()?.querySelector(`[data-res-status="${id}"]`)?.textContent || '').trim();
await resources.showImageResources(img, false);
await waitFor('the rows', () => cell(7001)?.textContent.trim() && cell(7003)?.textContent.trim(), TRIES);
check('1. paused by itself: the row says why on its status line, and offers Resume',
      [line(7001).includes(`Paused at 0%. ${WHY}`), button(7001)?.textContent.trim()], [true, 'Resume']);
check('1. and how far it got', line(7003).includes('Paused at 12%. '), true);
check('2. paused by the person, or by a restart, with no reason to give: how far it got, and Resume',
      [button(7002)?.textContent.trim(), line(7002).includes('Paused at 40%'), line(7002).includes('null')], ['Resume', true, false]);
const kind = (id) => modal()?.querySelector(`[data-res-status="${id}"] .mm-res-fact`)?.className.split('mm-res-fact-')[1];
check('1. a reason is a warning, 2. and how far one got alone is not', [kind(7001), kind(7002)], ['warn', 'muted']);
const all = () => modal()?.querySelector('[data-res-download-all] button');
await waitFor('Download all', () => all(), TRIES);
const ALL3 = 'Download all 3 · 3.00 MB';
check('9. Download all counts the paused rows, as it counts the failed ones, and their files\' whole sizes', all()?.textContent.trim(), ALL3);
// Every download paused, the page asks for the list no more: what the press's own answer says is all there is.
const LESS = WHY.replace('3.20 GB is free', '5.20 GB is free').replace('3.36', '1.36');
refuses = LESS;
if (button(7001)) press(button(7001));
await waitFor('the press answered', () => controls.length, TRIES);
await waitFor('the new reason', () => line(7001).includes(LESS), TRIES);
check('10. Resume with no room yet: the row says what is free now, from the press\'s own answer', line(7001).includes(LESS), true);
refuses = null;
controls.length = 0;
if (button(7001)) press(button(7001));
await waitFor('its row queued', () => cell(7001)?.textContent.trim() === 'Queued', TRIES);
check('3. Resume pressed: that file is resumed, nothing asked for again, and the row reads Queued',
      [controls, asked, cell(7001)?.textContent.trim(), line(7001).includes('Paused')], [[['resume', 70010]], 0, 'Queued', false]);

// ------------------------------------------------------- Download all
controls.length = 0;
progress = progress.map((p) => ({ ...p, status: 'paused' }));
await waitFor('all paused again', () => all()?.textContent.trim() === ALL3, TRIES);
most = 0;
if (all()) press(all());
await waitFor('each resumed', () => controls.length === 3 && !out, TRIES);
check('9. pressed, it resumes each of them in the dialog\'s order, one after another, and asks for none again',
      [controls, most, asked], [[['resume', 70010], ['resume', 70020], ['resume', 70030]], 1, 0]);
progress = [item(7001, { error: WHY }), item(7002, { percent: 40 }), item(7003, { percent: 12.7, error: WHY })];
await waitFor('paused once more', () => all()?.textContent.trim() === ALL3, TRIES);

// --------------------------- a stopped Send's line, its checkpoint paused
const ckpt = { type: 'checkpoint', name: 'A Checkpoint', modelVersionId: 7004, modelId: 8004, modelVersionName: 'v1' };
const beside = () => (modal()?.querySelector('.mm-res-send-status')?.textContent || '').replace(/\s+/g, ' ').trim();
const stopped = async (change) => {
    document.querySelectorAll('#mm_meta_modal').forEach((n) => n.close());
    progress = [...progress.filter((p) => p.file_id !== 70040), item(7004, change)];
    downloads().track(structuredClone(progress.at(-1)));
    await resources.showImageResources({ id: 2, meta: { civitaiResources: [ckpt] } }, null, { note: 'Not in your library.',
        send: { why: 'Not here.', reason: 'missing', waits: { missing: 'Not here.' }, run: () => {}, check: async () => 'missing' } });
    await tick('resources.chooseTick', false);
    await waitFor('the line beside Send', () => beside(), TRIES);
    return beside();
};
for (const [who, change] of [['by itself', { error: WHY }], ['by the person', { percent: 40 }]]) {
    check(`7. a stopped Send whose checkpoint is paused ${who}: the line beside it says so, not that it waits for it to finish`,
          await stopped(change), 'The checkpoint\'s download is paused: press Resume on its row above.');
}
check('8. whose checkpoint is on its way: the line as before',
      await stopped({ status: 'downloading', percent: 40 }), 'Waiting for the checkpoint\'s download to finish…');
document.querySelectorAll('#mm_meta_modal').forEach((n) => n.close());

// ----------------------------------- paused in other ways, and one paused now
// The image's version deleted, its newest's download paused; one a restart brought back, its file
// not named yet, so under a key below 0 (#223); and one paused as its last bytes came (#390).
const WHOLE = 'It is whole and matches Civitai\'s SHA-256, kept as v7007.safetensors.partial. '
    + 'Resume puts it in place without downloading it again.';
const others = [item(7009, { percent: 40, error: WHY }), item(7006, { file_id: -7006 }), item(7007, { percent: 100, error: `Paused. ${WHOLE}` }),
                item(7008, { status: 'downloading', percent: 20 })];
progress = [...progress, ...others];
for (const one of others) downloads().track(structuredClone(one));
await resources.showImageResources({ id: 3, meta: { civitaiResources: [7005, 7006, 7007, 7008].map(lora) } }, false);
await waitFor('their rows', () => all()?.textContent.trim().startsWith('Download all 3'), TRIES);
check('11. a deleted version whose newest is paused: Resume, why, and what comes in its place',
      [button(7005)?.textContent.trim(), line(7005).includes(`Paused at 40%. ${WHY}`), line(7005).includes('the newest is v9')], ['Resume', true, true]);
check('12. one brought back with no file named yet: Resume', [button(7006)?.textContent.trim(), line(7006).includes('Paused at 0%')], ['Resume', true]);
check('13. one paused as it came whole: Paused is said once', line(7007).includes(`Paused at 100%. ${WHOLE}`), true);
seen = structuredClone(progress);                         // a look says what it said before: only the answer knows
await downloads().control('pause', 70080);
check('14. Pause pressed in the downloads list: the row says so from that press\'s own answer', line(7008).includes('Paused at 20%'), true);
seen = null;
controls.length = 0;
if (all()) press(all());
await waitFor('each of these resumed', () => controls.length === 4 && !out, TRIES);
check('11, 12. Download all resumes each by the key the list has it under', controls, [['resume', 70090], ['resume', -7006], ['resume', 70070], ['resume', 70080]]);
document.querySelectorAll('#mm_meta_modal').forEach((n) => n.close());

// -------------------------------------------------------------- the chips
controls.length = 0;
const HELD = 'Windows would not let the finished file be renamed into place: [WinError 32] The process cannot access the file';
progress = [item(7001, { error: `${HELD}. ${WHOLE}` }), item(7002, { percent: 40 }), item(7003, { percent: 12.7, error: WHY })];
for (const one of progress) downloads().track(structuredClone(one));
document.querySelector('#txt2img_prompt textarea').value = img.meta.prompt;
const files = await chips.fetchImageFiles(img);
const source = { img, gallery: null, files, missing: { success: true, hashes: {}, versions: Object.fromEntries(
    [7001, 7002, 7003].map((id) => [id, { model_id: id + 1000, file_stem: `lora${id}` }])) } };
chips.resourceChipSources.txt2img = source;
chips.showResourceChips('txt2img', chips.arrangeChips(chips.collectResourceChips(img.meta, files, null, source.missing).chips, source));
const chipOf = (id) => [...document.querySelectorAll('#mm_resource_chips_txt2img [data-chip]')]
    .find((b) => b.querySelector('.mm-resource-chip-name')?.textContent === `lora${id}`);
const said = (id) => (document.querySelector(`#mm_resource_chips_txt2img [data-status-chip="${chipOf(id)?.dataset.chip}"]`)
    ?.textContent || '').replace(/^[^:]*:\s*/, '').trim();
await waitFor('the chips', () => chipOf(7003), TRIES);
check('4. its chip says why in one sentence, the whole of it in the tooltip, and can be pressed',
      [said(7003), chipOf(7003)?.title, chipOf(7003)?.disabled],
      ['paused: Not enough room on D: for this file, click to resume', `L7003 - v1: ${WHY}`, false]);
check('5. paused with no reason to give: the chip says how far it got, and can be pressed',
      [said(7002), chipOf(7002)?.disabled], ['paused at 40%, click to resume', false]);
check('5. its fill is how far it got', chipOf(7002)?.getAttribute('style'), '--mm-chip-progress: 40%');
check('4. a long reason is cut on the chip, and whole in the tooltip', [said(7001), chipOf(7001)?.title],
      [`paused: ${HELD.slice(0, 60)}..., click to resume`, `L7001 - v1: ${HELD}. ${WHOLE}`]);
chipOf(7003)?.click();
await waitFor('the chip queued', () => said(7003) === 'queued', TRIES);
check('6. the chip pressed: that file is resumed, not asked for again', [controls, asked, said(7003)],
      [[['resume', 70030]], 0, 'queued']);

// ----------------------- what a press's answer says beside its own download
// A file that landed since the last look: the press's answer is the first to say so, and a landing
// said there was never announced - the row stayed on Setting up..., Forge's lists as they were.
let landings = 0;
let batches = 0;
downloads().onComplete(() => { landings += 1; });
downloads().onBatchDone(() => { batches += 1; });
progress = [item(7001, { status: 'downloading', percent: 90 }), item(7002, { percent: 40 })];
for (const one of progress) downloads().track(structuredClone(one));
await resources.showImageResources({ id: 4, meta: { civitaiResources: [7001, 7002].map(lora) } }, false);
await waitFor('their rows', () => button(7002) && cell(7001)?.textContent.trim() === '90%', TRIES);
seen = structuredClone(progress);                         // every look from here says what it said before
progress = [{ ...progress[0], status: 'complete', percent: 100, synced: true }, progress[1]];
await downloads().control('pause', 70020);
seen = null;
await waitFor('the landing announced', () => landings && batches, TRIES);
check('15. a file landed since the last look, in the answer to another press: announced once, its batch too', [landings, batches], [1, 1]);
// One cancelled in another page of the browser: the server lists it no more.
progress = [];
await downloads().control('resume', 70020);
check('16. a paused one the server no longer has: its row offers Download again', button(7002)?.textContent.trim(), 'Download');

// ------------------------------------------------------- a press refused
const notices = () => [...document.querySelectorAll('.mm-notice')].map((n) => n.textContent);
check('17. a press that worked: no notice', notices().some((n) => n.includes('Nothing was changed')), false);
fails = () => ({ ok: false, status: 500, json: async () => ({ success: false, error: 'database is locked' }) });
await downloads().control('resume', 70020);
check('17. a press the server refuses: a notice says why', notices().some((n) => n.includes('Nothing was changed in the downloads: database is locked.')), true);
fails = () => { throw new TypeError('Failed to fetch'); };
await downloads().control('resume', 70020);
check('17. and one it does not answer', notices().some((n) => n.includes('Nothing was changed in the downloads: the server did not answer.')), true);
fails = null;

// ------------------------------------------- an older look, answered last
// Asked before the file landed, answered after the press whose answer said it had. Nothing runs any
// more, so no look comes to put right what it says.
progress = [item(7001, { status: 'downloading', percent: 90 }), item(7002, { percent: 40 })];
for (const one of progress) downloads().track(structuredClone(one));
late = 'next';
await waitFor('a look on its way', () => typeof late === 'function', TRIES);
progress = [{ ...progress[0], status: 'complete', percent: 100, synced: true }, progress[1]];
await downloads().control('pause', 70020);
await new Promise((r) => setTimeout(r, 100));              // the landing told, and the looks over
if (typeof late === 'function') late();
await new Promise((r) => setTimeout(r, 100));
check('18. a look asked before the press and answered after it: the landed file stays landed',
      [downloads().progress(70010)?.status, downloads().busy()], ['complete', false]);

done();
