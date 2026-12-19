// The Resources dialog's row after its download lands (#504). It read
// "Downloaded" the moment the file was in the library, then nothing moved for
// 1.3 to 2 s while Forge's two refreshes ran and the list of your checkpoints
// was asked again: the list changed seconds after the row said done, and a
// LoRA could not yet be loaded by a prompt.
//
// Now the row reads Setting up... until Forge's refreshes for it have ended
// and, where the list is shown, the list has answered; then Installed. A
// dialog download that lands while another still runs gets Forge's refreshes
// at once, not when the other ends. Forge's refresh buttons hold their
// answers here until the suite releases them (harness.mjs, `hold`).
import { checker, forgeRefreshButtons, mountTab, press, sharedModule, startServices, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_generations.py');
// The give-up is read once, as forge.mjs loads: every hold here is released well inside it.
window.mmTiming = { poll: 20, downloadQuick: 20, sendRecheck: 20, sendRecheckMax: 5000, refreshMax: 1500, frame: 5 };
const { check, waitFor, done } = checker();
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Each step comes within a few hundred ms here: a wait gives up at 0.75 s, so a run on code without the
// change prints its failures within the runner's minute rather than waiting 10 s at each.
const TRIES = 15;

// ------------------------------------------------------------- the server
const FILE = (id) => id * 10 + 1;
const CHECKPOINTS = new Set([111, 112, 113]);   // the images' checkpoints; the rest are LoRAs
let progress = [];                 // the downloads list, as the server keeps it
const listed = new Set();          // versions Forge lists, once its checkpoint refresh has answered
const landedHere = new Set();      // versions downloaded: listed at the next checkpoint refresh's answer
const heldInstalled = new Set();   // a press the server answers "already installed" (a deleted version's newest)
let listAsks = 0;
let listHold = null;               // set: each list answer waits for it
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => structuredClone(body) });
    if (href.includes('/civitai/download/progress')) return reply({ success: true, downloads: progress });
    if (href.includes('/civitai/download')) {
        const id = Number(init.body.get('version_id'));
        if (heldInstalled.has(id)) {
            return reply({ success: true, already_installed: true, version_id: id + 1, version_name: 'v9', substituted: true });
        }
        const item = { version_id: id, file_id: FILE(id), file_name: `v${id}.safetensors`, status: 'pending', percent: 0 };
        progress = [...progress.filter((p) => p.version_id !== id), item];
        return reply({ success: true, version_id: id, version_name: 'v1', file_id: FILE(id), progress: item });
    }
    // Forge's checkpoint refresh answered: the checkpoints that have landed are in its list now.
    if (href.includes('/run/predict')) {
        landedHere.forEach((id) => { if (CHECKPOINTS.has(id)) listed.add(id); });
        return reply({});
    }
    if (href.includes('/queue/join')) return reply({});
    if (href.includes('/model-manager/send/checkpoints')) {
        listAsks += 1;
        const answer = listAnswer();
        if (listHold) await listHold;
        return reply(answer);
    }
    if (href.includes('/image-resources')) {
        return reply({ success: true, versions: {}, hashes: {}, other_files: {}, names: {}, embeddings: [] });
    }
    if (href.includes('/missing-resources')) {
        const wanted = JSON.parse(new URLSearchParams(String(init.body)).get('versions'));
        return reply({ success: true, versions: Object.fromEntries(wanted.map(({ version_id: id, model_id: model }) =>
            [id, { model_id: model, base_model: 'SD 1.5' }])) });
    }
    if (href.includes('/ui-options')) {
        return reply({ success: true, samplers: [], schedulers: [], has_api_key: true, family_names: { sd: 'SD 1.x' } });
    }
    return reply({ success: true });
};
const OLD = { name: 'old.safetensors [1111]', file: 'old.safetensors', family: 'sd', read: true, supported: true,
              model: 'Old', version: 'v1', base_model: 'SD 1.5' };
const named = (id) => ({ name: `new${id}.safetensors [${id}]`, file: `new${id}.safetensors`, family: 'sd', read: true,
                         supported: true, model: `New ${id}`, version: 'v1', base_model: 'SD 1.5' });
// What the list holds now: the old checkpoint, and each new one Forge lists.
const listAnswer = () => ({ success: true, checkpoints: [OLD, ...[...listed].map(named)], suggested: [], picked: null,
                            same_base: { base_model: 'SD 1.5', names: [] }, loaded: null, family: 'sd' });

const { downloads } = await sharedModule('downloads.mjs');
const { showImageResources } = await sharedModule('resources.mjs');
await (await sharedModule('ui_options.mjs')).uiOptions();
await startServices('core.mjs', 'calls.mjs', 'forge.mjs', 'downloads.mjs', 'resources.mjs');
const refresh = forgeRefreshButtons(document, window, { hold: true });

// ------------------------------------------------------------- the page
const WAITS = { missing: 'The checkpoint is not in your library yet.', not_listed: 'Forge does not list the checkpoint yet.' };
// A stopped send, as send.mjs hands it: its check says ready once Forge lists the image's checkpoint.
const stoppedSend = (checkpoint) => ({ opened: 'stop', ready: false, why: WAITS.missing, reason: 'missing', waits: WAITS,
    check: async () => (listed.has(checkpoint) ? '' : landedHere.has(checkpoint) ? 'not_listed' : 'missing'),
    run: () => {}, pick: () => {}, button: 'Send to txt2img', list: { generation: 7 } });
const image = (checkpoint, ...loras) => ({ meta: { civitaiResources: [
    ...(checkpoint ? [{ type: 'checkpoint', modelVersionId: checkpoint, modelId: checkpoint + 1000, name: `CK ${checkpoint}`, modelVersionName: 'v1' }] : []),
    ...loras.map((id) => ({ type: 'lora', modelVersionId: id, modelId: id + 1000, name: `L ${id}`, modelVersionName: 'v1' }))] } });
const modal = () => document.querySelector('.mm-resources-modal');
const cellOf = (id) => modal()?.querySelector(`[data-res-download="${id}"]`);
const cell = (id) => (cellOf(id)?.textContent || '').trim();
const installedClass = (id) => Boolean(cellOf(id)?.querySelector('.mm-res-state.installed'));
const all = () => (modal()?.querySelector('.mm-pick-tab[data-family="all"]')?.textContent || '').replace(/\s+/g, ' ').trim();
const sendButton = () => modal()?.querySelector('[data-action="resources.sendAgain"]');
const close = () => document.querySelectorAll('#mm_meta_modal').forEach((n) => n.close());
const download = (id) => {
    const button = modal()?.querySelector(`[data-action="resources.download"][data-version-id="${id}"]`);
    if (button) press(button);
    return Boolean(button);
};
const set = (id, change) => { progress = progress.map((p) => (p.version_id === id ? { ...p, ...change } : p)); };
const land = (id) => { landedHere.add(id); set(id, { status: 'complete', percent: 100, synced: true }); };
const presses = () => refresh.filter((p) => p === 'checkpoints').length;
/** Forge's next answer held: release it - the checkpoint refresh's, or the step after the extra networks. */
const releaseOne = async (what) => {
    await waitFor(what, () => refresh.held.length > 0, TRIES);
    refresh.release(false);
};
/** A whole refresh pair: the checkpoint refresh answered, then the extra networks' chained step. */
const releasePair = async (what) => {
    await releaseOne(`${what}: the checkpoint refresh`);
    await releaseOne(`${what}: the extra networks`);
};
const forget = () => { progress = []; listed.clear(); landedHere.clear(); };

// Over the whole run: a row that says Installed while the list shown lacks its checkpoint.
const early = [];
new window.MutationObserver(() => {
    const row = modal()?.querySelector('[data-res-download="111"]');
    if (row && row.textContent.includes('Installed') && all() && !all().includes('All 2')) early.push(all());
}).observe(document.body, { childList: true, subtree: true, characterData: true });

// ------------------------------- 1, 2: landed, the list shown
await showImageResources(image(111), null, { note: 'Not in your library.', send: stoppedSend(111) });
await waitFor('the list', () => all().includes('All 1'), TRIES);
await waitFor('the Download', () => download(111), TRIES);
await waitFor('it on its way', () => cell(111) === 'Queued' || /%|Downloading/.test(cell(111)), TRIES);
listHold = new Promise((resolve) => { window.releaseList = resolve; });
const asksBefore = listAsks;
land(111);
await waitFor('the landing', () => cell(111) && cell(111) !== 'Queued' && !/%/.test(cell(111)), TRIES);
await waitFor('the checkpoint refresh pressed', () => refresh.held.length > 0, TRIES);
check('1. landed, Forge\'s checkpoint refresh not answered: the row says Setting up..., not in the Installed colour',
      [cell(111), installedClass(111)], ['Setting up...', false]);
await releasePair('the batch');
await waitFor('the list asked again', () => listAsks > asksBefore, TRIES);
await pause(60);
check('2. refreshes ended, the list not answered yet: still Setting up..., the list as it was',
      [cell(111), all()], ['Setting up...', 'All 1']);
window.releaseList();
listHold = null;
await waitFor('Installed', () => cell(111) === 'Installed', TRIES);
check('    the list answered: Installed, in its colour, and the new checkpoint in the list',
      [cell(111), installedClass(111), all()], ['Installed', true, 'All 2']);
check('    over the whole run, Installed was never drawn while the list lacked it', early, []);
close();
forget();

// ------------------------------- 3, 10: Choose unticked, no list
await showImageResources(image(112), null, { note: 'Not in your library.', send: stoppedSend(112) });
await waitFor('the list', () => all(), TRIES);
await tick('resources.chooseTick', false);
await waitFor('the Download', () => download(112), TRIES);
await waitFor('it on its way', () => cell(112) === 'Queued' || /%|Downloading/.test(cell(112)), TRIES);
const unticked = listAsks;
land(112);
await waitFor('the checkpoint refresh pressed', () => refresh.held.length > 0, TRIES);
await waitFor('the row', () => cell(112) === 'Setting up...', TRIES);
check('3. Choose unticked: Setting up... while Forge\'s refresh is held', cell(112), 'Setting up...');
await releaseOne('the checkpoint refresh');
await waitFor('Send', () => sendButton() && !sendButton().disabled, TRIES);
check('10. Forge lists it, the extra networks still rescanning: Send is pressable (guard)', sendButton()?.disabled, false);
check('    while the row still says Setting up...', cell(112), 'Setting up...');
await releaseOne('the extra networks');
await waitFor('Installed', () => cell(112) === 'Installed', TRIES);
check('3. once the refreshes end: Installed, and the batch asked for no list', [cell(112), listAsks - unticked], ['Installed', 0]);
close();
forget();

// ------------------------------- 3b: opened from a card's Resources, no Send line
await showImageResources(image(null, 223), null);
await waitFor('the Download', () => download(223), TRIES);
await waitFor('it on its way', () => cell(223) === 'Queued' || /%|Downloading/.test(cell(223)), TRIES);
land(223);
await waitFor('the checkpoint refresh pressed', () => refresh.held.length > 0, TRIES);
await waitFor('the row', () => cell(223) === 'Setting up...', TRIES);
check('3b. no Send line: Setting up... while Forge\'s refreshes are held', cell(223), 'Setting up...');
await releasePair('the batch');
await waitFor('Installed', () => cell(223) === 'Installed', TRIES);
check('    Installed once they end', cell(223), 'Installed');
close();
forget();

// ------------------------------- 4: landed while another download still runs
await showImageResources(image(null, 224, 225), null);
await waitFor('the Downloads', () => download(224) && download(225), TRIES);
await waitFor('both on their way', () => progress.length === 2, TRIES);
set(225, { status: 'downloading', percent: 30 });
const before4 = presses();
land(224);
await waitFor('Forge pressed for it', () => presses() > before4, TRIES);
check('4. one lands while another runs: Forge\'s refresh pressed for it at once, it Setting up...',
      [presses() - before4, cell(224), downloads().busy?.() ?? null], [1, 'Setting up...', true]);
await releasePair('its own refresh');
await waitFor('Installed', () => cell(224) === 'Installed', TRIES);
check('    Installed once its refreshes end, the other still running', [cell(224), cell(225)], ['Installed', '30%']);
land(225);
await waitFor('the batch\'s refresh', () => presses() > before4 + 1, TRIES);
check('    the other landing ends the batch: Forge refreshed again, it Setting up...', cell(225), 'Setting up...');
await releasePair('the batch');
await waitFor('Installed', () => cell(225) === 'Installed', TRIES);
close();
forget();

// ------------------------------- 4b: the other one still queued, not begun
// Two pressed from one dialog: the second waits its turn while the first lands. A queued download
// is still running for the batch, so the first is not held behind it.
await showImageResources(image(null, 232, 233), null);
await waitFor('the Downloads', () => download(232) && download(233), TRIES);
await waitFor('both on their way', () => progress.length === 2, TRIES);
const before4b = presses();
land(232);
await waitFor('Forge pressed for it', () => presses() > before4b, TRIES);
check('4b. one lands while another is still queued: Forge\'s refresh pressed for it at once',
      [presses() - before4b, cell(232), cell(233)], [1, 'Setting up...', 'Queued']);
await releasePair('its own refresh');
await waitFor('Installed', () => cell(232) === 'Installed', TRIES);
land(233);
await waitFor('the batch\'s refresh', () => presses() > before4b + 1, TRIES);
await releasePair('the batch');
await waitFor('Installed', () => cell(233) === 'Installed', TRIES);
close();
forget();

// ------------------------------- 5a: a second landing while the first's refreshes run, no list
await showImageResources(image(null, 226, 227), null);
await waitFor('the first Download', () => download(226), TRIES);
await waitFor('it on its way', () => progress.length === 1, TRIES);
land(226);
await waitFor('the first batch\'s refresh', () => refresh.held.length > 0, TRIES);
await waitFor('the second Download', () => download(227), TRIES);
await waitFor('it on its way', () => progress.length === 2, TRIES);
land(227);
await waitFor('it landed', () => cell(227) === 'Setting up...', TRIES);
await releasePair('the first batch');
await waitFor('the first Installed', () => cell(226) === 'Installed', TRIES);
check('5a. the first batch\'s refreshes end: its row Installed, the second still Setting up...',
      [cell(226), cell(227)], ['Installed', 'Setting up...']);
await releasePair('the second batch');
await waitFor('the second Installed', () => cell(227) === 'Installed', TRIES);
check('    the second Installed once its own refreshes end', cell(227), 'Installed');
close();
forget();

// ------------------------------- 5b: the same, the list shown
await showImageResources(image(113, 228), null, { note: 'Not in your library.', send: stoppedSend(113) });
await waitFor('the list', () => all().includes('All 1'), TRIES);
await waitFor('the LoRA\'s Download', () => download(228), TRIES);
await waitFor('it on its way', () => progress.length === 1, TRIES);
land(228);
await waitFor('the first batch\'s refresh', () => refresh.held.length > 0, TRIES);
await waitFor('the checkpoint\'s Download', () => download(113), TRIES);
await waitFor('it on its way', () => progress.length === 2, TRIES);
land(113);
await waitFor('it landed', () => cell(113) === 'Setting up...', TRIES);
await releasePair('the first batch');
await pause(80);
check('5b. the list shown: the first batch\'s refreshes end, but its list ask waits for the second\'s (#425)',
      [cell(228), cell(113)], ['Setting up...', 'Setting up...']);
await releasePair('the second batch');
await waitFor('both Installed', () => cell(228) === 'Installed' && cell(113) === 'Installed', TRIES);
check('    both Installed once the second\'s refreshes end and the list answers', [cell(228), cell(113), all()],
      ['Installed', 'Installed', 'All 2']);
close();
forget();

// ------------------------------- 6: closed while Setting up..., opened again
await showImageResources(image(null, 229), null);
await waitFor('the Download', () => download(229), TRIES);
await waitFor('it on its way', () => progress.length === 1, TRIES);
land(229);
await waitFor('the refresh pressed', () => refresh.held.length > 0, TRIES);
await waitFor('the row', () => cell(229) === 'Setting up...', TRIES);
close();
await showImageResources(image(null, 229), null);
await waitFor('the reopened row', () => cell(229), TRIES);
check('6. closed while Setting up..., opened again: still Setting up...', cell(229), 'Setting up...');
await releasePair('the batch');
await waitFor('Installed', () => cell(229) === 'Installed', TRIES);
check('    and Installed in the reopened dialog once the refreshes end', cell(229), 'Installed');
close();
forget();

// ------------------------------- 7: a press answered "already installed"
heldInstalled.add(230);
await showImageResources(image(null, 230), null);
const before7 = presses();
await waitFor('the Download', () => download(230), TRIES);
await waitFor('the answer', () => cell(230) === 'Installed', TRIES);
await pause(60);
check('7. a press answered "already installed": Installed at once, no refresh pressed for it',
      [cell(230), presses() - before7], ['Installed', 0]);
close();
forget();

// ------------------------------- 8, 9: Forge never answers its checkpoint refresh
await showImageResources(image(null, 231), null);
const button = document.createElement('button');
button.setAttribute('data-download-file', String(FILE(231)));
document.body.appendChild(button);
// A downloads panel, as the Model Manager and the Civitai Browser draw it.
document.body.insertAdjacentHTML('beforeend', '<div id="t504_downloads"><div id="t504_download_list"></div></div>');
downloads().addPanel('t504');
const badge = () => [...document.querySelectorAll('#t504_download_list .t504-download-item')]
    .find((row) => row.textContent.includes('v231.safetensors'))?.querySelector('.t504-download-status-badge')?.textContent;
await waitFor('the Download', () => download(231), TRIES);
await waitFor('it on its way', () => progress.length === 1, TRIES);
land(231);
await waitFor('the refresh pressed', () => refresh.held.length > 0, TRIES);
await pause(500);
check('8. Forge not answering its refresh: Setting up... while it is waited for', cell(231), 'Setting up...');
await waitFor('the give-up', () => cell(231) === 'Installed', 80);
check('    Installed once the refresh is given up', cell(231), 'Installed');
refresh.held.length = 0;
check('9. the same file outside the dialog, as before: its Download button says Downloaded, its downloads panel row Complete (guard)',
      [button.textContent, badge()], ['Downloaded', 'Complete']);
close();

done();
process.exit(process.exitCode || 0);
