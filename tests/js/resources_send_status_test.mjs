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
            [id, id === GONE ? { gone: true } : { model_id: model }])) });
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

check('nothing was sent', sent, []);
done();
