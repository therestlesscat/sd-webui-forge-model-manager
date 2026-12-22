// Download all, in the Resources dialog's header (#222): every row's own
// download button - Download, Download newest, Retry - pressed in turn, in the
// order the dialog draws the rows, the next once the one before is answered.
// Shown while any row offers a download, one row included, and only once every
// answer the rows wait on is in; a row pressed meanwhile is skipped, whatever came of its
// press; a pass stays with the dialog it was pressed in.
import { act, checker, mountTab, sharedModule, startServices } from './harness.mjs';

mountTab('model_manager/ui/tab_model_manager.py');
const { check, waitFor, done } = checker();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// A wait for Download all: met within a few looks on the change, and kept short, so a run on code
// that draws none ends inside the minute.
const BUTTON_TRIES = 20;

// ------------------------------------------------------------ the stand-in server
// What a test sets: the versions the library holds, Civitai's answers, how each
// download post is answered, and holds on the answers a case races against.
const server = {
    installed: new Set(),
    civitai: {},                    // version id -> its missing-resources answer
    hashes: {},                     // image hash -> resolve-hashes answer
    refuse: {},                     // version id -> HTTP status of its refusal
    postHold: 0,                    // ms each post is held
    holdLibrary: null,              // a promise the library's answer waits on
    holdCivitai: null,              // a promise Civitai's answer waits on
    holdHashes: null,               // a promise the hash lookup waits on
    sizes: {},                      // "version:hash" or version -> the size in KB Civitai gives (#379)
    otherFiles: {},                 // image hash -> the other file of its version the library holds
    away: {},                       // version id -> why the library's file is not there
    asked: [],                      // every item the missing-resources route was asked about
    noSizeFiles: new Set(),         // image hashes whose file Civitai lists with no size
    civitaiFails: false,            // the missing-resources route failing, as when Civitai cannot be asked
};
const posts = [];                   // { version, model, file, newest }, in the order asked
let inFlight = 0;
let mostInFlight = 0;
const listed = new Map();           // file id -> the progress the server lists
const FILE = (versionId) => versionId * 10 + 1;
const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const params = new URL(href, 'http://webui').searchParams;
    if (href.includes('/civitai/download/progress')) return reply({ success: true, downloads: [...listed.values()] });
    if (href.includes('/civitai/file-by-hash')) {
        const versionId = Number(params.get('hash').replace('hash', ''));
        return reply({ success: true, file: { file_id: FILE(versionId) + 5, name: 'own.safetensors',
                                              ...(server.noSizeFiles.has(params.get('hash')) ? {} : { size_kb: 1 }) } });
    }
    if (href.includes('/civitai/download')) {
        const body = init.body;
        const version = Number(body?.get?.('version_id'));
        posts.push({ version, model: body?.get?.('model_id') ? Number(body.get('model_id')) : null,
                     file: body?.get?.('file_id') ? Number(body.get('file_id')) : null,
                     newest: body?.get?.('newer_if_gone') === 'true' });
        inFlight += 1;
        mostInFlight = Math.max(mostInFlight, inFlight);
        try {
            if (server.postHold) await sleep(server.postHold);
            const status = server.refuse[version];
            if (status) return reply({ success: false, error: status === 404 ? 'Version not found on Civitai' : 'Paid, not bought' }, status);
            const file = posts.at(-1).file ?? FILE(version);
            const progress = { version_id: version, file_id: file, status: 'pending', percent: 0, file_name: 'x.safetensors' };
            listed.set(file, progress);
            return reply({ success: true, version_id: version, version_name: 'v1', file_id: file, progress });
        } finally {
            inFlight -= 1;
        }
    }
    if (href.includes('/image-resources')) {
        if (server.holdLibrary) await server.holdLibrary;
        const ids = (params.get('version_ids') || '').split(',').filter(Boolean);
        return reply({ success: true, hashes: {}, other_files: server.otherFiles,
                       away: Object.fromEntries(ids.filter((id) => server.away[id]).map((id) => [id, server.away[id]])),
                       versions: Object.fromEntries(ids.filter((id) => server.installed.has(Number(id)))
                           .map((id) => [id, { version_id: Number(id) }])) });
    }
    if (href.includes('/missing-resources')) {
        if (server.holdCivitai) await server.holdCivitai;
        if (server.civitaiFails) return reply({ success: false, error: 'Civitai is down' }, 500);
        const asked = JSON.parse(init.body?.get?.('versions') || '[]');
        server.asked.push(...asked);
        // As the server: a version's size is of the file its first item's hash names, else the default's.
        const hashOf = {};
        for (const item of asked) if (!(item.version_id in hashOf)) hashOf[item.version_id] = item.hash || '';
        return reply({ success: true, versions: Object.fromEntries(asked.map(({ version_id: id }) => {
            const size = server.sizes[`${id}:${hashOf[id]}`] ?? server.sizes[id];
            return [id, server.civitai[id] || { model_id: id - 3000, ...(size !== undefined ? { size_kb: size } : {}) }];
        })) });
    }
    if (href.includes('/resolve-hashes')) {
        if (server.holdHashes) await server.holdHashes;
        return reply({ success: true, deferred: [], resolved: server.hashes });
    }
    if (href.includes('/ui-options')) return reply({ success: true, samplers: [], schedulers: [], has_api_key: true });
    return reply({ success: true, versions: {}, hashes: {}, downloads: [], resources: {} });
};

const { showImageResources, resourceDownloads } = await sharedModule('resources.mjs');
const { closeMetaModal } = await sharedModule('viewer.mjs');
const { downloads } = await sharedModule('downloads.mjs');
// Downloads off at first: the Model Manager and the Civitai Browser start the list (#182).
await startServices('core.mjs', 'calls.mjs', 'resources.mjs');

const header = () => document.querySelector('.mm-resources-modal [data-res-download-all]');
const allButton = () => header()?.querySelector('[data-action="resources.downloadAll"]') || null;
const allText = () => allButton()?.textContent.trim() || '';
const cell = (id) => document.querySelector(`.mm-resources-modal [data-res-download="${id}"]`);
const status = (id) => document.querySelector(`.mm-resources-modal [data-res-status="${id}"]`)?.textContent || '';
const offered = () => [...document.querySelectorAll('.mm-resources-modal [data-res-download]')]
    .filter((c) => c.querySelector('[data-action="resources.download"]')).map((c) => Number(c.dataset.resDownload));
const posted = (from) => posts.slice(from).map((p) => p.version);
const lora = (id, name = `LoRA ${id}`) => ({ type: 'LORA', name, modelVersionId: id, modelId: id - 3000 });
const image = (id, civitaiResources, resources = []) => ({ id, meta: { prompt: 'a prompt', civitaiResources, resources } });

// Press Download all as a click on it does; with none drawn, a failed check rather than a crash,
// so every later check still runs and says what it found; a wait on a pass not pressed is skipped.
function pressAll(what) {
    if (allButton()) return act('resources.downloadAll');
    check(`${what}: Download all is there to press`, false);
    return null;
}

// Press a row's own download button, as a click on it does; with none drawn, a failed check.
function pressRow(id, what) {
    if (cell(id)?.querySelector('[data-action="resources.download"]')) return act('resources.download', { versionId: id });
    check(`${what}: row ${id} offers its own button to press`, false);
    return null;
}

// Open the dialog for an image; unsettled, return at once - a held answer would hold the opening.
async function open(img, settled = true) {
    closeMetaModal();
    const shown = showImageResources(img, null);
    if (!settled) return;
    await shown;
    await sleep(120);
}

// ------------------------------------------------------------ 9. downloads off, then on
await open(image(1, [lora(7101), lora(7102)]));
check('9. downloads off: no Download all, the line at the top says why',
      [allButton(), document.querySelector('.mm-resources-modal [data-res-downloads-off]')?.textContent.includes('turn one on')],
      [null, true]);
await startServices('downloads.mjs');       // as the Model Manager starts it
await open(image(1, [lora(7101), lora(7102)]));
await waitFor('9. the button once downloads run', () => allButton(), BUTTON_TRIES);
check('9. downloads on: Download all 2, the holder in the header beside the close button',
      [allText(), header()?.parentElement?.classList.contains('mm-modal-header'),
       header()?.nextElementSibling?.classList.contains('mm-modal-close')], ['Download all 2', true, true]);

// ------------------------------------------------------------ 10. no row offering, then one
server.installed.add(7111);
server.installed.add(7113);
await open(image(2, [lora(7111), lora(7113)]));
await waitFor('10. both rows Installed', () => [7111, 7113].every((id) => cell(id)?.textContent.trim() === 'Installed'));
await sleep(100);
check('10. no row offering a download: no Download all', [offered(), allButton()], [[], null]);
await open(image(3, [lora(7110), lora(7111)]));
await waitFor('10. the one row offering', () => allButton(), BUTTON_TRIES);
check('10. one row offering a download: Download all 1, its sentence in the singular',
      [offered(), allText(), allButton()?.getAttribute('title')], [[7110], 'Download all 1', '1 resource is not in your library.']);
{
    // A download of another version on its way: every row is drawn again, and Download all with
    // them - written only where it changed, so a press is never met by a button just replaced.
    const drawn = allButton();
    downloads().track({ version_id: 7999, file_id: 79991, status: 'pending', percent: 0, file_name: 'other.safetensors' });
    await sleep(100);
    check('10. a redraw of the rows that changes nothing leaves the button as drawn', Boolean(drawn) && allButton() === drawn, true);
}
// One row, its version deleted: the sentence says it comes as its model's newest.
server.civitai[7115] = { model_id: 4115, version_gone: true, newest: { version_id: 7119, version_name: 'v2', file_stem: 'n' } };
await open(image(20, [lora(7115)]));
await waitFor('10. the one deleted row', () => allButton(), BUTTON_TRIES);
check('10. one row, its version deleted: Download all 1, and its sentence names the newest', [allText(), allButton()?.getAttribute('title')],
      ['Download all 1', '1 resource is not in your library. It comes as its model\'s newest version: Civitai deleted the one the image names.']);

// ------------------------------------------------------------ 11. the library answering late
// 7121's version is deleted: the sentence says one comes as its model's newest.
server.civitai[7121] = { model_id: 4121, version_gone: true, newest: { version_id: 7129, version_name: 'v2', file_stem: 'n' } };
{
    let release;
    server.holdLibrary = new Promise((resolve) => { release = resolve; });
    await open(image(4, [lora(7120), lora(7121)]), false);
    await sleep(150);
    const before = allButton();
    release();
    server.holdLibrary = null;
    await waitFor('11. the button once the library has answered', () => allButton(), BUTTON_TRIES);
    check('11. no Download all before the library answers; drawn after', [before, allText()], [null, 'Download all 2']);
    check('11. its sentence names the one that comes as its model\'s newest', allButton()?.getAttribute('title'),
          '2 resources are not in your library. One comes as its model\'s newest version: Civitai deleted the one the image names.');
}

// ------------------------------------------------------------ 12. Civitai answering after the library
{
    let release;
    server.holdCivitai = new Promise((resolve) => { release = resolve; });
    await open(image(5, [lora(7130), lora(7131)]), false);
    await sleep(150);
    const before = allButton();
    release();
    server.holdCivitai = null;
    await waitFor('12. the button once Civitai has answered', () => allButton(), BUTTON_TRIES);
    check('12. Civitai after the library, no deleted row: none before its answer, drawn at it',
          [before, allText()], [null, 'Download all 2']);
}

// ------------------------------------------------------------ 13. a hash row resolved after the library
{
    let release;
    server.holdHashes = new Promise((resolve) => { release = resolve; });
    server.hashes = { hash7142: { version_id: 7142, model_id: 4142, name: 'Hashed', version_name: 'v1', model_type: 'LORA' } };
    const seen = [];
    const watch = new window.MutationObserver(() => { if (allText() && seen.at(-1) !== allText()) seen.push(allText()); });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
    await open(image(6, [lora(7140), lora(7141)], [{ type: 'lora', name: 'hashed', hash: 'hash7142' }]), false);
    await sleep(200);
    release();
    server.holdHashes = null;
    await waitFor('13. the hash row drawn and counted', () => allText() === 'Download all 3', BUTTON_TRIES);
    await sleep(50);
    watch.disconnect();
    check('13. a row named by hash, resolved after the library: never a count without it', seen, ['Download all 3']);
}

// 13b. A row a hash round adds, which the library holds: the dialog draws it before the library
// is asked about it, so a button drawn then would count it, and go from 3 to 2.
{
    server.installed.add(7147);
    server.hashes = { hash7147: { version_id: 7147, model_id: 4147, name: 'Held by hash', version_name: 'v1', model_type: 'LORA' } };
    const seen = [];
    const watch = new window.MutationObserver(() => { if (allText() && seen.at(-1) !== allText()) seen.push(allText()); });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
    await open(image(13, [lora(7145), lora(7146)], [{ type: 'lora', name: 'held', hash: 'hash7147' }]));
    await waitFor('13b. Download all 2', () => allText() === 'Download all 2', BUTTON_TRIES);
    watch.disconnect();
    check('13b. a held row a hash round adds is never counted', seen, ['Download all 2']);
}

// ------------------------------------------------------------ 1 to 4. the pass
// Clean Hands is named first, the checkpoint second, so the dialog's order is not the image's; a
// LoRA is held; Paper Cut's version is deleted, its newest
// 7259, and the image names it by its file's hash - its press, as its own button's, asks for the
// newest and names no file; Clean Hands failed before; Wind Lines is named by the image's file
// hash; Torn Paper's version is deleted too, its newest 7258, and its newest's download failed
// before: Retry, which asks for the newest again; one resource Civitai does not know.
server.installed.add(7251);
server.civitai[7252] = { model_id: 4252, version_gone: true, newest: { version_id: 7259, version_name: 'v3', file_stem: 'paper_v3' } };
server.civitai[7256] = { model_id: 4256, version_gone: true, newest: { version_id: 7258, version_name: 'v2', file_stem: 'torn_v2' } };
server.hashes = { hash7254: { version_id: 7254, model_id: 4254, name: 'Wind Lines', version_name: 'v4', model_type: 'LORA' },
                  // No model id with the hash's answer: Paper Cut's button takes it from Civitai's answer.
                  hash7252: { version_id: 7252, model_id: null, name: 'Paper Cut', version_name: 'v1', model_type: 'LORA' },
                  hash7256: { version_id: 7256, model_id: 4256, name: 'Torn Paper', version_name: 'v1', model_type: 'LORA' },
                  deadbeef00: null };
const PASS = image(7, [{ type: 'TextualInversion', name: 'Clean Hands', modelVersionId: 7253, modelId: 4253 },
                       { type: 'Checkpoint', name: 'Anime Mix', modelVersionId: 7250, modelId: 4250 }, lora(7251, 'Soft Light')],
                   [{ type: 'lora', name: 'paper_cut', hash: 'hash7252' }, { type: 'lora', name: 'wind_lines', hash: 'hash7254' },
                    { type: 'lora', name: 'torn_paper', hash: 'hash7256' },
                    { type: 'lora', name: 'mystery', hash: 'deadbeef00' }]);
await open(PASS);
await waitFor('the pass image: its rows', () => cell(7253)?.querySelector('[data-action="resources.download"]'));
// Clean Hands' own press refused once: its row offers Retry.
server.refuse[7253] = 403;
await act('resources.download', { versionId: 7253 });
delete server.refuse[7253];
await waitFor('4. Clean Hands offers Retry', () => cell(7253)?.textContent.trim() === 'Retry');
// Torn Paper's own Download newest refused once: its row offers Retry, for the newest.
await waitFor('4. Torn Paper offers Download newest', () => cell(7256)?.textContent.trim() === 'Download newest');
server.refuse[7256] = 403;
await act('resources.download', { versionId: 7256 });
delete server.refuse[7256];
await waitFor('4. Torn Paper offers Retry', () => cell(7256)?.textContent.trim() === 'Retry');
await waitFor('1. Download all 5', () => allText() === 'Download all 5', BUTTON_TRIES);
const order = offered();
check('1. the dialog draws the checkpoint first; the held and the unknown rows offer nothing',
      [order[0], order.includes(7251), order.length], [7250, false, 5]);
// The model id each row's own button would send, to hold the pass's posts to.
const modelOf = Object.fromEntries(order.map((id) => [id, Number(cell(id)?.querySelector('[data-action="resources.download"]')?.dataset.modelId) || null]));
check('2. the sentence names the newest that comes in a deleted version\'s place',
      allButton()?.getAttribute('title'),
      '5 resources are not in your library. 2 come as their models\' newest versions: Civitai deleted the ones the image names.');
server.postHold = 60;
mostInFlight = 0;
let from = posts.length;
const running = pressAll('1. the pass');
if (running) await waitFor('7. the pass under way', () => posts.length - from === 2);
check('7. while the pass runs, the button is disabled and says how far it has come',
      [allButton()?.hasAttribute('disabled'), allText()], [true, 'Queuing 2 of 5...']);
if (allButton()) act('resources.downloadAll');   // the harness dispatches it on a disabled button too
await running;
server.postHold = 0;
check('1. one press asked for every row offering, once each, in the dialog\'s order', posted(from), order);
check('1. the next asked once the one before was answered', mostInFlight, 1);
check('7. a second press while it ran asked nothing more', posts.length - from, 5);
const byVersion = (id) => posts.slice(from).find((p) => p.version === id) || {};
check('2. the deleted version asked as its own button asks: the newest, no file named',
      [byVersion(7252).newest, byVersion(7252).file], [true, null]);
check('3. the hash row asked for the file its hash names', byVersion(7254).file, 72546);
check('4. the Retry row asked again', byVersion(7253).newest, false);
check('4. the deleted version\'s Retry asked for the newest again, no file named',
      [byVersion(7256).newest, byVersion(7256).file], [true, null]);
check('1. a plain row asked by its version, no file named', [byVersion(7250).file, byVersion(7250).newest], [null, false]);
check('1, 2 and 4. each row asked with the model id its own button sends',
      order.map((id) => [id, byVersion(id).model]), order.map((id) => [id, modelOf[id]]));
check('1, 2 and 4. every row sends one', order.every((id) => modelOf[id] > 0), true);
if (running) await waitFor('1. every row on its way', () => [7250, 7252, 7253, 7254, 7256].every((id) => cell(id)?.textContent.trim() === 'Queued'));
check('1. after the pass nothing is left to count: no button', allButton(), null);

// ------------------------------------------------------------ 1b. the gallery's own model
// Opened from a LoRA's gallery whose model the image's data does not name: the dialog adds that
// model as a row (#479), and Download all takes it as any row.
{
    closeMetaModal();
    await showImageResources(image(18, [lora(7340)]), null,
                             { gallery: { versionId: 7341, modelId: 4341, name: 'Gallery LoRA', versionName: 'v1', type: 'LORA' } });
    await sleep(120);
    await waitFor('1b. Download all 2, the gallery\'s row counted', () => allText() === 'Download all 2', BUTTON_TRIES);
    from = posts.length;
    await pressAll('1b. the pass');
    check('1b. the gallery\'s own model is asked with the image\'s', [...posted(from)].sort(), [7340, 7341]);
}

// ------------------------------------------------------------ 5. a row pressed by hand mid-pass
for (const refused of [false, true]) {
    const ids = refused ? [7270, 7271, 7272] : [7260, 7261, 7262];
    await open(image(refused ? 9 : 8, ids.map((id) => lora(id))));
    await waitFor(`5. Download all 3 (${refused ? 'refused' : 'on its way'})`, () => allText() === 'Download all 3', BUTTON_TRIES);
    from = posts.length;
    server.postHold = 80;
    const pass = pressAll('5. the pass');
    if (pass) await waitFor('5. the pass on its first row', () => posts.length - from === 1);
    if (refused) server.refuse[ids[2]] = 403;
    const hand = pressRow(ids[2], '5. the hand press');
    await Promise.all([pass, hand]);
    server.postHold = 0;
    delete server.refuse[ids[2]];
    check(`5. a row pressed by hand mid-pass, ${refused ? 'refused at once' : 'on its way'}: asked once`,
          posted(from).filter((id) => id === ids[2]).length, 1);
}

// ------------------------------------------------------------ 6 and 14. refusals during the pass
{
    const ids = [7280, 7281, 7282, 7283];
    server.refuse[7280] = 403;
    server.refuse[7281] = 403;
    server.refuse[7282] = 404;
    await open(image(10, ids.map((id) => lora(id))));
    await waitFor('6. Download all 4', () => allText() === 'Download all 4', BUTTON_TRIES);
    from = posts.length;
    const pass = pressAll('6. the pass');
    await pass;
    check('6. the rows after a refusal are still asked', posted(from), ids);
    if (pass) await waitFor('6. the two refused rows offer Retry', () => cell(7280)?.textContent.trim() === 'Retry'
                                                             && cell(7281)?.textContent.trim() === 'Retry');
    check('6. each refused row says why', [status(7280).includes('Download failed'), status(7281).includes('Download failed')], [true, true]);
    check('14. a 404 reads Not on Civitai, with no button', [cell(7282)?.textContent.trim(), offered().includes(7282)], ['Not on Civitai', false]);
    if (pass) await waitFor('6. the button back for the two refused', () => allText() === 'Download all 2');
    check('6. and 14. Download all counts the two to retry, not the one Civitai lacks', allText(), 'Download all 2');
    ids.forEach((id) => delete server.refuse[id]);
}

// ------------------------------------------------------------ 8. another dialog during a pass
{
    const first = [7290, 7291, 7292];
    await open(image(11, first.map((id) => lora(id))));
    await waitFor('8. Download all 3', () => allText() === 'Download all 3', BUTTON_TRIES);
    from = posts.length;
    server.postHold = 400;
    const pass = pressAll('8. the first pass');
    let firstEnded = !pass;
    pass?.then(() => { firstEnded = true; });
    if (pass) await waitFor('8. the pass on its first row', () => posts.length - from === 1);
    await open(image(12, [lora(7295), lora(7296)]), false);
    // Read while the first pass still runs (three posts held 400 ms each): once it has ended, any
    // dialog would draw its own count.
    await waitFor('8. the second dialog\'s own count', () => allText() === 'Download all 2' || firstEnded, 40);
    check('8. while the first pass runs, the second dialog draws its own count, not that pass',
          [firstEnded, allText()], [false, 'Download all 2']);
    const second = pressAll('8. the second pass');
    await Promise.all([pass, second]);
    server.postHold = 0;
    check('8. the first image\'s rows are all asked, the dialog closed', first.every((id) => posted(from).includes(id)), true);
    check('8. and the second dialog\'s press ran beside it', [7295, 7296].every((id) => posted(from).includes(id)), true);
    check('8. each asked once', posted(from).length, 5);
}

// ------------------------------------------------------------ 8b. a deleted row both dialogs name
// A dialog opened mid-pass asks Civitai again about a deleted version with a newest, and while it
// asks the row offers nothing: the pass waits that answer out, so the row is still asked, once.
{
    server.civitai[7313] = { model_id: 4313, version_gone: true, newest: { version_id: 7319, version_name: 'v2', file_stem: 'n' } };
    await open(image(14, [lora(7311), lora(7312), lora(7313)]));
    await waitFor('8b. Download all 3', () => allText() === 'Download all 3', BUTTON_TRIES);
    from = posts.length;
    server.postHold = 300;
    const pass = pressAll('8b. the pass');
    if (pass) await waitFor('8b. the pass on its first row', () => posts.length - from === 1);
    let release;
    server.holdCivitai = new Promise((resolve) => { release = resolve; });
    await open(image(15, [lora(7313), lora(7314)]), false);
    setTimeout(() => { release(); server.holdCivitai = null; }, 900);
    await pass;
    await sleep(950);
    server.postHold = 0;
    check('8b. the deleted row both images name is asked once, by the first pass', posted(from).filter((id) => id === 7313).length, 1);
}

// ------------------------------------------------------------ 8c. a row the library holds by its turn
// A dialog opened mid-pass finds a row of the pass in the library: at its turn its record is as the
// pass took it, and the row, read again, offers nothing - it is passed over, the pass going on.
{
    await open(image(16, [lora(7321), lora(7322), lora(7323)]));
    await waitFor('8c. Download all 3', () => allText() === 'Download all 3', BUTTON_TRIES);
    from = posts.length;
    server.postHold = 300;
    const pass = pressAll('8c. the pass');
    if (pass) await waitFor('8c. the pass on its first row', () => posts.length - from === 1);
    server.installed.add(7323);
    await open(image(17, [lora(7323), lora(7324)]), false);
    let error = '';
    await Promise.resolve(pass).catch((e) => { error = String(e?.message || e); });
    server.postHold = 0;
    check('8c. a row the library holds by its turn is not asked, and the pass ends without an error',
          [posted(from), error], [[7321, 7322], '']);
}

// ------------------------------------------------------------ 379. what a row's file comes to
// A row offering a download, or whose download is on its way, says its file's size at the end of
// its second line; Download all says what they come to, once every one is known.
const sizeText = (id) => document.querySelector(`.mm-resources-modal [data-res-size="${id}"]`)?.textContent ?? null;
{
    server.sizes = { 7401: 102400, 7402: 200, 7403: 50000, 7404: 60000, 7405: 70000 };
    server.installed.add(7403);
    server.away[7404] = 'gone';
    server.civitai[7405] = { model_id: 4405, version_gone: true, newest: { version_id: 7409, version_name: 'v9', file_stem: 'held',
                                                                           size_kb: 80000, file: { version_id: 7409, file_stem: 'held' } } };
    server.civitai[7406] = { model_id: 4406, version_gone: true, newest: { version_id: 7408, version_name: 'v3', file_stem: 'n3',
                                                                           size_kb: 150000 } };
    await open(image(30, [lora(7401), lora(7402), lora(7403), lora(7404), lora(7405), lora(7406)]));
    await waitFor('379. Download all 3 with its total', () => allText().startsWith('Download all 3'), BUTTON_TRIES);
    check('8. a size on each row offering a download; none Installed, away, or with its newest held',
          [7401, 7402, 7403, 7404, 7405, 7406].map(sizeText), [' · 100.00 MB', ' · 200.00 KB', '', '', '', ' · 146.48 MB']);
    check('11. a deleted version\'s row: the newest\'s size', sizeText(7406), ' · 146.48 MB');
    check('12. Download all says what the rows it counts come to, in its label and its sentence',
          [allText(), allButton()?.getAttribute('title')],
          ['Download all 3 · 246.68 MB', '3 resources are not in your library, 246.68 MB in all. '
           + 'One comes as its model\'s newest version: Civitai deleted the one the image names.']);
    const pressed = pressRow(7402, '8. the row pressed');
    await pressed;
    await waitFor('8. the row on its way', () => /Queued|%|Downloading|Starting/.test(cell(7402)?.textContent || ''));
    check('8. on its way, the size stays', sizeText(7402), ' · 200.00 KB');
    listed.set(FILE(7402), { ...listed.get(FILE(7402)), status: 'complete', percent: 100, synced: true });
    await waitFor('8. the landing', () => /Installed|Setting up/.test(cell(7402)?.textContent || ''), 40);
    check('8. landed, the size goes', sizeText(7402), '');
}
{
    // A deleted version whose newest's download failed: Retry asks for the newest again, its size the newest's.
    server.civitai[7407] = { model_id: 4407, version_gone: true, newest: { version_id: 7410, version_name: 'v4', file_stem: 'n4',
                                                                           size_kb: 40000 } };
    server.refuse[7407] = 403;
    await open(image(35, [lora(7407)]));
    await waitFor('11. Download newest', () => cell(7407)?.textContent.trim() === 'Download newest');
    await waitFor('12. Download all 1 with its size', () => allText().startsWith('Download all 1'), BUTTON_TRIES);
    check('12. one row: its size in the label, and in the sentence in the singular', [allText(), allButton()?.getAttribute('title')],
          ['Download all 1 · 39.06 MB', '1 resource is not in your library, 39.06 MB. '
           + 'It comes as its model\'s newest version: Civitai deleted the one the image names.']);
    await pressRow(7407, '11. the newest pressed');
    await waitFor('11. Retry', () => cell(7407)?.textContent.trim() === 'Retry');
    check('11. the newest\'s Retry: the newest\'s size', sizeText(7407), ' · 39.06 MB');
    delete server.refuse[7407];
}
{
    server.sizes = { 7411: 1000 };
    await open(image(31, [lora(7411), lora(7412)]));
    await waitFor('12. Download all 2', () => allText().startsWith('Download all 2'), BUTTON_TRIES);
    check('12. one size not known: no total, and that row says no size, never "Unknown"',
          [allText(), allButton()?.getAttribute('title'), sizeText(7412)],
          ['Download all 2', '2 resources are not in your library.', '']);
}
{
    // 9. The image's own file named on the first line - the library holds another file of its
    // version - says its size there, and not again; another row named by hash says it, and so
    // does one whose named file Civitai lists with no size (looked up first, so done by 7431's).
    server.hashes = { hash7431: { version_id: 7431, model_id: 4431, name: 'Other Held', version_name: 'v1', model_type: 'LORA' },
                      hash7432: { version_id: 7432, model_id: 4432, name: 'By Hash', version_name: 'v1', model_type: 'LORA' },
                      hash7433: { version_id: 7433, model_id: 4433, name: 'No Size Named', version_name: 'v1', model_type: 'LORA' } };
    server.otherFiles = { hash7431: { name: 'other.safetensors', file_size: 2048 }, hash7433: { name: 'other3.safetensors', file_size: 2048 } };
    server.noSizeFiles.add('hash7433');
    server.sizes = { '7431:hash7431': 1, '7432:hash7432': 5000, '7433:hash7433': 6000, 7431: 999, 7432: 999, 7433: 999 };
    await open(image(32, [], [{ type: 'lora', name: 'no size named', hash: 'hash7433' }, { type: 'lora', name: 'other held', hash: 'hash7431' },
                              { type: 'lora', name: 'by hash', hash: 'hash7432' }]));
    await waitFor('9. the image\'s file named on the first line', () => (document.querySelector('.mm-resources-modal [data-res-name="7431"]')
        ?.textContent || '').includes('1.00 KB'), 40);
    check('9. no second size where the first line names the image\'s file; the size on the other row',
          [sizeText(7431), sizeText(7432)], ['', ' · 4.88 MB']);
    check('9. the first line names the image\'s file with no size: the size on the second line', sizeText(7433), ' · 5.86 MB');
    server.otherFiles = {};
}
{
    // 10. A row named by hash: its hash sent with its version, its file's size drawn. A later row of
    // the same version with no hash is asked again, and shows the default file's size.
    server.hashes = { hash7441: { version_id: 7441, model_id: 4441, name: 'Own File', version_name: 'v1', model_type: 'LORA' } };
    server.sizes = { '7441:hash7441': 3000, '7441:': 1000 };
    server.asked = [];
    await open(image(33, [], [{ type: 'lora', name: 'own file', hash: 'hash7441' }]));
    await waitFor('10. the hash row\'s size', () => sizeText(7441) === ' · 2.93 MB', 40);
    check('10. the hash sent with its version', server.asked.filter((item) => item.version_id === 7441),
          [{ version_id: 7441, model_id: 4441, hash: 'hash7441' }]);
    server.asked = [];
    await open(image(34, [lora(7441)]));
    await waitFor('10. the later row\'s size', () => sizeText(7441) === ' · 1000.00 KB', 40);
    check('10. a later row with no hash: asked again, the default file\'s size',
          [server.asked.filter((item) => item.version_id === 7441), sizeText(7441)],
          [[{ version_id: 7441, model_id: 4441 }], ' · 1000.00 KB']);
}

{
    // A row a later image names by version alone, whose download was pressed under the image's file
    // hash and refused: its Retry asks for that file again, and the size is that file's.
    server.hashes = { hash7451: { version_id: 7451, model_id: 4451, name: 'Pressed By Hash', version_name: 'v1', model_type: 'LORA' } };
    server.sizes = { '7451:hash7451': 4000, 7451: 2000 };
    server.refuse[7451] = 403;
    await open(image(36, [], [{ type: 'lora', name: 'pressed by hash', hash: 'hash7451' }]));
    await waitFor('8. the hash row offers Download', () => cell(7451)?.textContent.trim() === 'Download', 40);
    await pressRow(7451, '8. the hash row pressed');
    await waitFor('8. the hash row refused', () => cell(7451)?.textContent.trim() === 'Retry');
    delete server.refuse[7451];
    await open(image(37, [lora(7451)]));
    await waitFor('8. Download all 1 for the Retry', () => allText().startsWith('Download all 1'), BUTTON_TRIES);
    check('8. a row named by version alone, its Retry under the image\'s file hash: that file\'s size, in the row and the total',
          [sizeText(7451), allText()], [' · 3.91 MB', 'Download all 1 · 3.91 MB']);
}
{
    // The same, where the dialog that pressed it under the image's file hash never had Civitai's
    // answer: the later dialog asks with that hash, which no answer came for before.
    server.hashes = { hash7471: { version_id: 7471, model_id: 4471, name: 'Asked Before', version_name: 'v1', model_type: 'LORA' } };
    server.sizes = { '7471:hash7471': 4000, 7471: 2000 };
    server.refuse[7471] = 403;
    server.civitaiFails = true;
    await open(image(40, [], [{ type: 'lora', name: 'asked before', hash: 'hash7471' }]));
    await waitFor('8. the row offers Download, Civitai not answered', () => cell(7471)?.textContent.trim() === 'Download', 40);
    await pressRow(7471, '8. the row pressed');
    await waitFor('8. the row refused', () => cell(7471)?.textContent.trim() === 'Retry');
    delete server.refuse[7471];
    server.civitaiFails = false;
    server.asked = [];
    await open(image(39, [lora(7471)]));
    await waitFor('8. Download all 1 for the chip\'s Retry', () => allText().startsWith('Download all 1'), BUTTON_TRIES);
    check('8. a row pressed under a hash in a dialog Civitai did not answer: asked with that hash, and that file\'s size',
          [server.asked.filter((item) => item.version_id === 7471), sizeText(7471), allText()],
          [[{ version_id: 7471, model_id: 4471, hash: 'hash7471' }], ' · 3.91 MB', 'Download all 1 · 3.91 MB']);
}
{
    // An image that gives its version as text: its row's size and the total all the same.
    server.sizes = { 7461: 1000 };
    await open(image(38, [{ type: 'LORA', name: 'Text Id', modelVersionId: '7461', modelId: 4461 }]));
    await waitFor('8. Download all 1 for a version given as text', () => allText().startsWith('Download all 1'), BUTTON_TRIES);
    check('8. a version the image gives as text: its size, and the total', [sizeText(7461), allText()],
          [' · 1000.00 KB', 'Download all 1 · 1000.00 KB']);
}

check('the records the passes made are the rows\' own', Boolean(resourceDownloads[7290] && resourceDownloads[7295]), true);
closeMetaModal();
done();
