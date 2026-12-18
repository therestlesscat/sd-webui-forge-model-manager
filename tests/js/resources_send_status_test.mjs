// A send stopped for its checkpoint opens the image's Resources dialog, whose
// own Send stays disabled until the server says Forge can load the
// checkpoint (#211). The reason was in Send's tooltip alone: a checkpoint
// downloaded from the dialog read "Downloaded" on its row while Send stayed
// grey, for a second or more, saying nothing.
//
// Now a line beside Send says what it waits for - the download, then Forge
// listing the file - and, once the dialog has stopped asking with the
// checkpoint still not ready, offers Check again. How Send finds out does not
// change: a check at once, then one each TIMING.sendRecheck for
// TIMING.sendRecheckMax. Since #377 a stop opens with its box ticked, to pick
// one of your checkpoints; these are the image's own, the box unticked.
import { checker, mountTab, press, sharedModule, startServices, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_generations.py');
// The page's waits, shortened: the fake server answers at once.
window.mmTiming = { poll: 20, sendRecheck: 20, sendRecheckMax: 200 };
const { check, waitFor, done } = checker();

// ------------------------------------------------------------- the server
const CHECKPOINT = 111;
const GONE = 333;
const installed = new Set([222]);
let listed = [];                          // the downloads list, as the server keeps it
let away = {};                            // version id -> why its file is not there (#418)
const goneAnswers = {};                   // version id -> /missing-resources' answer for a deleted version (#402)
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => structuredClone(body) });
    if (href.includes('/civitai/download/progress')) return reply({ success: true, downloads: listed });
    if (href.includes('/civitai/download')) {
        const versionId = Number(init.body.get('version_id'));
        // Found by its file (#374), which the server names.
        listed = [{ version_id: versionId, file_id: versionId * 10 + 1, status: 'pending', percent: 0,
                    file_name: 'checkpoint.safetensors' }];
        return reply({ success: true, version_id: versionId, version_name: 'v1', file_id: versionId * 10 + 1,
                       progress: listed[0] });
    }
    if (href.includes('/image-resources')) {
        return reply({ success: true, versions: Object.fromEntries([...installed].map((id) => [id, { version_id: id }])),
                       hashes: {}, other_files: {}, names: {}, embeddings: [], away });
    }
    if (href.includes('/missing-resources')) {
        const asked = JSON.parse(new URLSearchParams(String(init.body)).get('versions'));
        return reply({ success: true, versions: Object.fromEntries(asked.map(({ version_id: id, model_id: model }) =>
            [id, goneAnswers[id] || (id === GONE ? { gone: true } : { model_id: model })])) });
    }
    if (href.includes('/ui-options')) return reply({ success: true, samplers: [], schedulers: [], has_api_key: true });
    return reply({ success: true });
};

await sharedModule('downloads.mjs');
const { showImageResources } = await sharedModule('resources.mjs');
await startServices('core.mjs', 'calls.mjs', 'downloads.mjs', 'resources.mjs');

// What a stopped send hands the dialog (send.mjs): why it waits, as a reason
// and its sentence, and how to ask the server again - the reason, '' once
// the checkpoint can be loaded.
const WAITS = {
    missing: 'The checkpoint is not in your library yet.',
    elsewhere: 'The checkpoint is in a folder this WebUI does not load.',
    not_listed: 'Forge does not list the checkpoint yet.',
    not_checkpoint: 'The image names no checkpoint.',
    unseen: 'The checkpoint\'s drive or folder is not there now.',
};
let answer = 'missing';
let asks = 0;
// A server slow to answer: each check waits for this, while it is set.
let holding = null;
const sent = [];
const stoppedSend = (reason) => ({ why: WAITS[reason], reason, waits: WAITS, run: () => sent.push(reason),
                                   check: async () => { asks += 1; await holding; return answer; } });
const image = (checkpoint) => ({ meta: { civitaiResources: [
    { type: 'checkpoint', modelVersionId: checkpoint, modelId: 11, name: 'A Checkpoint', modelVersionName: 'v1' },
    { type: 'lora', modelVersionId: 222, modelId: 22, name: 'A LoRA', modelVersionName: 'v1' }] } });

const modal = () => document.querySelector('.mm-resources-modal');
const line = () => (modal()?.querySelector('.mm-res-send-status')?.textContent || '').replace(/\s+/g, ' ').trim();
const sendButton = () => modal()?.querySelector('[data-action="resources.sendAgain"]');
const checkAgain = () => modal()?.querySelector('[data-action="resources.checkAgain"]');
const download = () => modal()?.querySelector(`[data-action="resources.download"][data-version-id="${CHECKPOINT}"]`);
const close = () => document.querySelectorAll('#mm_meta_modal').forEach((n) => n.close());

// ------------------------------------- not in the library, Download offered
await showImageResources(image(CHECKPOINT), null, { note: 'The checkpoint is not in your library.',
                                                    send: stoppedSend('missing') });
await tick('resources.chooseTick', false);
await waitFor('the checkpoint\'s Download', () => download());
await waitFor('the line', () => line().includes('download it above'));
check('not in the library: the line says to download it above, and nothing to check again',
      [line(), Boolean(checkAgain())], ['The checkpoint is not in your library yet: download it above.', false]);
check('Send stays disabled, its tooltip as before',
      [sendButton()?.disabled, sendButton()?.getAttribute('title')], [true, WAITS.missing]);

// ---------------------------------------------------- its download on its way
if (download()) press(download());
await waitFor('the download listed', () => listed.length);
listed = [{ ...listed[0], status: 'downloading', percent: 40 }];
await waitFor('the download\'s line', () => line().includes('download to finish'));
check('its download on its way: the line says Send waits for it',
      line(), 'Waiting for the checkpoint\'s download to finish…');

// ------------------------------------------- landed, Forge not listing it yet
// Landed, the check it sets off still on its way: on 7880 the line said
// "not in your library yet" for 120 ms beside a row saying Downloaded.
let release;
holding = new Promise((resolve) => { release = resolve; });
answer = 'not_listed';
listed = [{ ...listed[0], status: 'complete', percent: 100, synced: true }];
await waitFor('the row to say Downloaded', () => (modal()?.querySelector(`[data-res-download="${CHECKPOINT}"]`)
    ?.textContent || '').includes('Downloaded'));
check('landed, the server not answered yet: the line already says Send waits for Forge',
      line(), 'Waiting for Forge to list the checkpoint…');
holding = null;
release();
await waitFor('the line about Forge', () => line().includes('Forge to list'));
check('landed, Forge not listing it yet: the line says Send waits for Forge',
      [line(), sendButton()?.disabled], ['Waiting for Forge to list the checkpoint…', true]);
answer = '';
await waitFor('Send', () => sendButton() && !sendButton().disabled);
check('once Forge lists it: Send works, and the line is gone',
      [sendButton()?.disabled, Boolean(modal()?.querySelector('.mm-res-send-status'))], [false, false]);
close();

// ------------------------- Forge still not listing it once the dialog stops
answer = 'not_listed';
await showImageResources(image(CHECKPOINT), null, { note: 'Forge does not list it yet.',
                                                    send: stoppedSend('not_listed'), recheck: true });
await tick('resources.chooseTick', false);
await waitFor('the line about Forge', () => line().includes('Forge to list'));
check('asking: the line says Send waits for Forge, nothing to check again',
      [line(), Boolean(checkAgain())], ['Waiting for Forge to list the checkpoint…', false]);
await waitFor('Check again', () => checkAgain());
check('stopped asking with Forge not listing it: the line says so, with Check again',
      [line(), Boolean(checkAgain()), sendButton()?.disabled],
      ['Forge does not list the checkpoint yet.', true, true]);
const before = asks;
answer = '';
if (checkAgain()) press(checkAgain());
await waitFor('Send after Check again', () => sendButton() && !sendButton().disabled);
check('Check again asks the server again, and Send works once it says so',
      [asks > before, sendButton()?.disabled, Boolean(checkAgain())], [true, false, false]);
close();

// --------------------- in the library by its row, still missing to the server
answer = 'missing';
await showImageResources(image(CHECKPOINT), null, { note: 'Not in your library.',
                                                    send: stoppedSend('missing'), recheck: true });
await tick('resources.chooseTick', false);
await waitFor('Check again', () => checkAgain());
check('stopped asking with the checkpoint still missing: the line, with Check again',
      [line(), Boolean(checkAgain())], ['The checkpoint is not in your library yet.', true]);
close();

// ------------------------------------------------- no Download to offer
answer = 'missing';
await showImageResources(image(GONE), null, { note: 'Not in your library.', send: stoppedSend('missing') });
await tick('resources.chooseTick', false);
await waitFor('the gone checkpoint\'s row', () => modal()?.querySelector(`[data-res-download="${GONE}"]`)
    && !modal().querySelector(`[data-res-download="${GONE}"]`).textContent.trim()
    && document.querySelectorAll('[data-res-download]').length === 2);
await waitFor('the line', () => line());
check('no Download offered for it: the line does not point at one',
      line(), 'The checkpoint is not in your library yet.');
close();

// ------------------------------- in the library, its drive away (#418)
// Its row has nothing to download - the file is there once its drive is -
// and the line offers Check again from the start.
// A checkpoint of its own: the one above was downloaded here, and its row says so.
const AWAY_ID = 444;
answer = 'unseen';
away = { [AWAY_ID]: 'unseen' };
await showImageResources(image(AWAY_ID), null, { note: 'Its drive is not there.', send: stoppedSend('unseen') });
await tick('resources.chooseTick', false);
const cell = () => (modal()?.querySelector(`[data-res-download="${AWAY_ID}"]`)?.textContent || '').trim();
// A row's status line, fact by fact: its kind, and its words without the mark (#451).
const said = (id) => Array.from(modal()?.querySelectorAll(`[data-res-status="${id}"] .mm-res-fact`) || [])
    .map((f) => [f.className.replace(/.*mm-res-fact-/, ''), f.textContent.replace(f.querySelector('.mm-res-mark')?.textContent || '', '').trim()]);
await waitFor('the row', () => said(AWAY_ID).length);
check('its row: in the library, its drive or folder not there - said on its status line, its cell empty, no Download',
      [cell(), said(AWAY_ID), Boolean(modal()?.querySelector(`[data-action="resources.download"][data-version-id="${AWAY_ID}"]`))],
      ['', [['warn', 'In your library - its drive or folder is not there now']], false]);
await waitFor('the line', () => line());
check('the line says why, with Check again at once', [line(), Boolean(checkAgain())], [WAITS.unseen, true]);
// The drive back: Check again finds it ready, and the row is asked again -
// on 7880 it went on saying its drive was not there beside a ready Send.
// The server then answers it held, as the library holds the file.
away = {};
installed.add(AWAY_ID);
answer = '';
if (checkAgain()) press(checkAgain());
await waitFor('Send', () => sendButton() && !sendButton().disabled);
await waitFor('the row asked again', () => cell() === 'Installed');
check('ready once the drive is back, and the row says Installed again, its status line empty',
      [sendButton()?.disabled, cell(), said(AWAY_ID)], [false, 'Installed', []]);
installed.delete(AWAY_ID);
close();

// Opened by the Resources button, its box unticked: the line says what the row says.
away = { [AWAY_ID]: 'unseen' };
await showImageResources(image(AWAY_ID), null, { send: { opened: 'resources', waits: WAITS, run: () => sent.push('box') } });
await tick('resources.chooseTick', false);
await waitFor('the row', () => said(AWAY_ID).length);
await waitFor('the line', () => line());
check('the Resources button\'s line, its checkpoint away: not "not in your library"',
      line(), 'The checkpoint\'s drive or folder is not there now: pick one of yours.');
close();

// Installed earlier in this page, then its drive away: the row follows the newer answer.
away = { 222: 'unseen' };
await showImageResources(image(AWAY_ID), null, { note: 'x', send: stoppedSend('unseen') });
const lora = () => (modal()?.querySelector('[data-res-download="222"]')?.textContent || '').trim();
await waitFor('the LoRA\'s row', () => said(222).length);
check('a row Installed earlier, named away now: it says so, and its cell no longer says Installed',
      [said(222), lora()], [[['warn', 'In your library - its drive or folder is not there now']], '']);
close();
away = {};
await showImageResources(image(AWAY_ID), null, { note: 'x', send: stoppedSend('unseen') });
await waitFor('the LoRA\'s row again', () => lora() === 'Installed');
check('and back: Installed again', lora(), 'Installed');
close();

// No longer on disk: said so on its status line, its cell empty (#418, #451).
away = { 222: 'gone' };
await showImageResources(image(AWAY_ID), null, { note: 'x', send: stoppedSend('unseen') });
await waitFor('the LoRA\'s row, its file gone', () => said(222).length);
check('a row whose file is no longer on disk: it says so on its status line, its cell empty',
      [said(222), lora()], [[['warn', 'In your library - no longer on disk']], '']);
close();
away = {};

// A deleted version's newest, a checkpoint in the library, its file not there (#402): the row says so of the
// newest, offering nothing; the line says it of the newest, not of the image's checkpoint.
const NEWEST_AWAY = 555;
const awayNewest = (why) => ({ model_id: 11, version_gone: true, newest: { version_id: 556, version_name: 'v2', file_stem: 'a_v2', away: why } });
goneAnswers[NEWEST_AWAY] = awayNewest('unseen');
await showImageResources(image(NEWEST_AWAY), null, { send: { opened: 'resources', waits: WAITS, run: () => sent.push('box') } });
await tick('resources.chooseTick', false);
await waitFor('the row', () => said(NEWEST_AWAY).length);
await waitFor('the line', () => line());
const awayCell = () => (modal()?.querySelector(`[data-res-download="${NEWEST_AWAY}"]`)?.textContent || '').trim();
check('402. the newest away: its row says so, its cell empty, no Download',
      [awayCell(), said(NEWEST_AWAY), Boolean(modal()?.querySelector(`[data-action="resources.download"][data-version-id="${NEWEST_AWAY}"]`))],
      ['', [['warn', 'deleted from Civitai · the newest, v2, is in your library, but its drive or folder is not there now']], false]);
check('    the Resources button\'s line says it of the newest',
      [line(), sendButton()?.disabled],
      ['The image\'s version is deleted from Civitai. Its newest, v2, is in your library, but its drive or folder is not there now: pick one of yours.', true]);
close();
// A stopped Send, the newest's file deleted: the same, of the newest, in the stopped Send's line.
goneAnswers[NEWEST_AWAY] = awayNewest('gone');
answer = 'missing';
await showImageResources(image(NEWEST_AWAY), null, { note: 'Not in your library.', send: stoppedSend('missing') });
await tick('resources.chooseTick', false);
await waitFor('the row', () => said(NEWEST_AWAY).length);
await waitFor('the line', () => line().includes('no longer on disk'), 100);
check('    a stopped Send, the newest no longer on disk: the row and the line say it of the newest',
      [said(NEWEST_AWAY), line()],
      [[['warn', 'deleted from Civitai · the newest, v2, is in your library, but it is no longer on disk']],
       'The image\'s version is deleted from Civitai. Its newest, v2, is in your library, but it is no longer on disk: pick one of yours.']);
close();
// A stopped Send, the newest held: the line points at the box.
goneAnswers[NEWEST_AWAY] = { model_id: 11, version_gone: true, newest: { version_id: 556, version_name: 'v2', file_stem: 'a_v2',
    file: { version_id: 556, file_stem: 'a_v2', file_type: 'Checkpoint', architecture: 'sd', in_prompt: true } } };
await showImageResources(image(NEWEST_AWAY), null, { note: 'Not in your library.', send: stoppedSend('missing') });
await tick('resources.chooseTick', false);
await waitFor('the line', () => line().includes('tick the box'), 100);
check('402. a stopped Send, the newest held: its row Installed, the line naming the newest to pick',
      [awayCell(), line(), sendButton()?.disabled],
      ['Installed', 'The image\'s version is deleted from Civitai. Its newest, v2, is in your library: tick the box to pick it.', true]);
close();
// The image's own deleted version held too: no stand-in - the stopped Send's own words, as before.
installed.add(NEWEST_AWAY);
await showImageResources(image(NEWEST_AWAY), null, { note: 'Not in your library.', send: stoppedSend('missing') });
await tick('resources.chooseTick', false);
await waitFor('the row', () => awayCell() === 'Installed');
await new Promise((resolve) => setTimeout(resolve, 30));
check('    the image\'s own version held as well: the stopped Send\'s words, not the stand-in\'s',
      [said(NEWEST_AWAY), line()], [[['info', 'deleted from Civitai · the newest is v2']], WAITS.missing]);
installed.delete(NEWEST_AWAY);
close();

// ------------- the gallery's own checkpoint, added to the rows (#479's follow-up)
// Where Send does not go by the gallery's own file, the line reads the rows: the gallery's added
// checkpoint row is never the image's - not Installed for it, not away for it, not offered for it.
const loraAlone = { meta: { civitaiResources: [{ type: 'lora', modelVersionId: 222, modelId: 22, name: 'A LoRA', modelVersionName: 'v1' }] } };
const galleryRow = (versionId) => ({ versionId, modelId: 66, name: 'River Base', versionName: 'v3', type: 'Checkpoint' });
installed.add(666);
await showImageResources(loraAlone, 666, { gallery: galleryRow(666),
                                          send: { opened: 'resources', named: false, waits: WAITS, run: () => sent.push('box') } });
await tick('resources.chooseTick', false);
await waitFor('the line', () => line());
check('14. the gallery\'s checkpoint Installed, the image naming none: the line says the image names none',
      line(), 'This image names no checkpoint: pick one of yours.');
close();
installed.delete(666);
away = { 667: 'gone' };
await showImageResources(image(777), 667, { gallery: galleryRow(667),
                                           send: { opened: 'resources', named: true, waits: WAITS, run: () => sent.push('box') } });
await tick('resources.chooseTick', false);
await waitFor('the line', () => line().includes('library'));
check('    the gallery\'s checkpoint no longer on disk: the line speaks of the image\'s own, offered for download',
      line(), 'The checkpoint is not in your library yet: download it above, or pick one of yours.');
close();
away = {};
answer = 'missing';
await showImageResources(loraAlone, 668, { note: 'Not in your library.', gallery: galleryRow(668), send: stoppedSend('missing') });
await tick('resources.chooseTick', false);
await waitFor('the library\'s answer', () => (modal()?.querySelector('[data-res-download="222"]')?.textContent || '').includes('Installed'));
await waitFor('the line', () => line());
check('    a stopped Send: the gallery\'s checkpoint, offered for download, is not the one the line points at',
      line(), WAITS.missing);
close();
// The image's checkpoint gone from Civitai, nothing to download: the gallery's Download is not offered as its.
await showImageResources(image(GONE), 669, { gallery: galleryRow(669),
                                            send: { opened: 'resources', named: true, waits: WAITS, run: () => sent.push('box') } });
await tick('resources.chooseTick', false);
// The image's row answered gone (its cell empty); the gallery's, where drawn, offering its Download.
await waitFor('the rows answered', () => modal()?.querySelector(`[data-res-download="${GONE}"]`)
    && !modal().querySelector(`[data-res-download="${GONE}"]`).textContent.trim()
    && (!modal().querySelector('[data-res-download="669"]') || modal().querySelector('[data-action="resources.download"][data-version-id="669"]')));
await waitFor('the line', () => line().includes('library'));
check('    the image\'s checkpoint with no Download, the gallery\'s offered: the line offers none',
      line(), 'The checkpoint is not in your library: pick one of yours.');
close();
// The gallery's version deleted, its newest held: no stand-in is named for the image's checkpoint.
goneAnswers[670] = { model_id: 11, version_gone: true, newest: { version_id: 671, version_name: 'v2', file_stem: 'a_v2',
    file: { version_id: 671, file_stem: 'a_v2', file_type: 'Checkpoint', architecture: 'sd', in_prompt: true } } };
await showImageResources(image(777), 670, { gallery: galleryRow(670),
                                           send: { opened: 'resources', named: true, waits: WAITS, run: () => sent.push('box') } });
await tick('resources.chooseTick', false);
await waitFor('the gallery\'s row, where drawn, Installed', () => !modal()?.querySelector('[data-res-download="670"]')
    || (modal().querySelector('[data-res-download="670"]').textContent || '').includes('Installed'));
await waitFor('the line', () => line().includes('library'));
check('    the gallery\'s version deleted, its newest held: the line speaks of the image\'s own',
      line(), 'The checkpoint is not in your library yet: download it above, or pick one of yours.');
close();

check('nothing was sent', sent, []);
done();
