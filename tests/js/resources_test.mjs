// What went into an image, gathered from two lists that disagree.
//
// The generation data names an image's resources twice: Civitai's own list,
// which carries modelVersionId, and the legacy infotext list, which carries an
// AutoV2 hash and whatever filename the generator had on disk. Every row used
// to be shown from both, so each resource appeared twice under two spellings,
// and the model the gallery belongs to appeared in nearly every image.
//
// The lists share no key, so the hashes are resolved into version ids and the
// merge is done on those - never on name similarity, which does not survive
// real data: "stablydiffuseds_26" is "StablyDiffused's Aesthetic Mix". What
// this checks is therefore which endpoint was asked and what came back, not
// only the number of rows.
import { ROOT, act, checker, mountTab, press, sharedModule, startTab, withGalleryPages } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
const { check, waitFor, done } = checker();

// What a press opens, through the page's one click listener (#144).
function opens(element) {
    const opened = [];
    const before = window.open;
    window.open = (...args) => { opened.push(args); return null; };
    element?.dispatchEvent(new window.Event('click', { bubbles: true }));
    window.open = before;
    return opened;
}

// --- the server -------------------------------------------------------------
const VERSION_ID = 5001;                  // the version whose gallery this is

const MODEL = {
    id: VERSION_ID, model_id: 4001, name: 'A Model', display_name: 'A Model',
    version_name: 'v1', base_model: 'SDXL 1.0', model_type: 'LORA',
    file_path: 'C:/models/a.safetensors', file_name: 'a.safetensors',
    file_size: 1e9, nsfw_level: 1, has_civitai_data: true,
    local_version_count: 1, trained_words: [], tags: [],
};

const IMAGE = {
    id: 4242, url: 'https://example.invalid/4242.jpeg', browsingLevel: 1,
    meta: {
        prompt: 'a prompt long enough to read', steps: 20,
        sampler: 'Euler a', cfgScale: 7,
        civitaiResources: [
            // The model this gallery belongs to. An image is an example *of*
            // it, so naming it says nothing.
            { type: 'Checkpoint', name: 'The Model Itself', modelVersionId: VERSION_ID },
            { type: 'LORA', name: 'Sci-fi Environments', modelVersionId: 6001 },
            { type: 'LORA', name: 'Space Worlds', modelVersionId: 6002 },
        ],
        resources: [
            // The same two LoRAs, under the filenames whoever made the image had.
            { type: 'lora', name: 'scifi_env_v1', hash: 'aaaaaaaaaa' },
            { type: 'lora', name: 'spaceworlds01', hash: 'bbbbbbbbbb' },
            // A VAE, which Civitai's list does not mention at all.
            { type: 'vae', name: 'vae-ft-mse', hash: 'cccccccccc' },
            // Nothing can resolve these.
            { type: 'lora', name: 'a_private_merge', hash: 'dddddddddd' },
            { type: 'lora', name: 'eulaHard' },
            { type: 'lora', name: 'eulaHard' },      // one resource, not two
        ],
    },
};

const RESOLVED = {
    // Deliberately a different spelling from Civitai's list: whichever name
    // the row ends up with says which side the merge kept.
    aaaaaaaaaa: { version_id: 6001, name: 'Sci Fi Environments (resolved)',
                  version_name: 'v1', model_type: 'LORA' },
    bbbbbbbbbb: { version_id: 6002, name: 'Space Worlds',
                  version_name: 'v1', model_type: 'LORA' },
    cccccccccc: { version_id: 7001, name: 'VAE ft MSE',
                  version_name: '840000', model_type: 'VAE' },
    // Asked about; Civitai has never heard of it.
    dddddddddd: { version_id: null, name: null, version_name: null, model_type: null },
};

const resolveCalls = [];
// How the fake server answers /resolve-hashes. By default it knows everything
// in RESOLVED and answers it all at once. `cap` makes it answer only that many
// per request and defer the rest, as the real one does for Civitai lookups.
// `hold` makes it wait for a promise first, to stand for a slow Civitai.
// `holdFrom`: only the requests from that one on wait for `hold` - a round answered, the next held.
const resolver = { cap: null, hold: null, holdFrom: null, answers: RESOLVED };
// What the server already knows without asking Civitai - its library and
// earlier lookups - which is all a local_only request is answered from. The
// gallery asks it once, to label the Resources buttons.
const localAnswers = {};
const localCalls = [];

globalThis.fetch = withGalleryPages(async (url, init = {}) => {
    const href = String(url);
    if (href.includes('/model-manager/ui-options')) {
        return { ok: true, json: async () => ({
            success: true, samplers: ['Euler'], schedulers: ['Simple'],
            has_api_key: true, image_browsing: 'continuous' }) };
    }
    if (href.includes('/model-manager/resolve-hashes')) {
        const form = new URLSearchParams(String(init.body || ''));
        const asked = form.get('hashes') || '';
        if (form.get('local_only') === 'true') {
            localCalls.push(asked);
            const resolved = {};
            for (const hash of asked.split(',')) {
                if (hash in localAnswers) resolved[hash] = localAnswers[hash];
            }
            return { ok: true, json: async () => ({ success: true, resolved,
                deferred: asked.split(',').filter((h) => !(h in localAnswers)) }) };
        }
        resolveCalls.push(asked);
        if (resolver.hold && (!resolver.holdFrom || resolveCalls.length >= resolver.holdFrom)) await resolver.hold;
        const wanted = asked.split(',').filter(Boolean);
        const now = resolver.cap ? wanted.slice(0, resolver.cap) : wanted;
        const resolved = {};
        for (const hash of now) {
            if (hash in resolver.answers) resolved[hash] = resolver.answers[hash];
        }
        return { ok: true, json: async () => ({
            success: true, resolved,
            deferred: resolver.cap ? wanted.slice(resolver.cap) : [] }) };
    }
    if (href.includes('/model-manager/models/details')) {
        return { ok: true, json: async () => ({ success: true, model: {
            ...MODEL, images: [IMAGE],
            images_state: { version_id: VERSION_ID, next_cursor: null,
                            sync_date: '2026-01-01T00:00:00Z', total_count: 1,
                            hidden_count: 0, hidden_nsfw: 0, hidden_promptless: 0,
                            nsfw_images: 'all', hide_promptless_images: true },
        } }) };
    }
    if (href.includes('/model-manager/models/versions')) {
        return { ok: true, json: async () => ({ success: true, versions: [MODEL] }) };
    }
    if (href.includes('/model-manager/models')) {
        return { ok: true, json: async () => ({
            success: true, total: 1, page: 1, page_size: 10, models: [MODEL] }) };
    }
    return { ok: true, json: async () => ({ success: true }) };
});

// --- run --------------------------------------------------------------------
const panel = () => document.querySelector('.mm-resources-modal');
// A row's status line, fact by fact (#451): its kind, and its words without the mark.
const rowFacts = (row) => Array.from(row?.querySelectorAll('.mm-res-status .mm-res-fact') || [])
    .map((f) => [f.className.replace(/.*mm-res-fact-/, ''), f.textContent.replace(f.querySelector('.mm-res-mark')?.textContent || '', '').trim()]);
// Every Download cell a dialog draws holds a short state, a button or nothing (#451): any other
// words a cell takes, at any moment, are kept here, and checked at the end (shortCells).
function shortCells() {
    const SHORT = /^(|Installed|Setting up\.\.\.|Queued|Starting\.\.\.|Downloading\.\.\.|\d+%|Paused, \d+%|Adding to library\.\.\.|Not on Civitai|Download|Download newest|Retry)$/;
    const long = new Set();
    new window.MutationObserver(() => document.querySelectorAll('.mm-resources-modal .mm-res-actions').forEach((c) => {
        const words = c.textContent.replace(/\s+/g, ' ').trim();
        if (!SHORT.test(words)) long.add(words);
    })).observe(document.body, { childList: true, subtree: true, characterData: true });
    return long;
}
const longCells = shortCells();
// A row's name: its first line's button, or its words where it has none (#377, R4).
const names = (selector) => Array.from(panel().querySelectorAll(selector))
    .map((row) => row.querySelector('.mm-res-view, .mm-res-title'))
    .filter(Boolean)
    .map((name) => name.textContent.trim());

await startTab('modelManager');
document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));

document.getElementById('mm_load_btn')
    .dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the grid', () => document.querySelectorAll('#mm_grid .model-card').length > 0);
await act('modelManager.selectModel', { index: 0 });
await waitFor('the gallery', () => document.querySelectorAll('#mm_images .mm-image-card').length > 0);

const button = document.querySelector('.mm-image-actions button[data-action="modelManager.showResources"]');
check('the image offers its resources', !!button, true);

// The button counts what the panel would list - duplicates once, the model
// itself only as the image's checkpoint (#377) - from what is known. It used to
// add the two lists up raw: "Resources (8)" over a panel of five.
await waitFor('the known answers', () => localCalls.length === 1);
check('the gallery asks the server what it already knows, once, and asks Civitai nothing',
      [(localCalls[0] || '').split(',').sort(), resolveCalls.length],
      [['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc', 'dddddddddd'], 0]);
check('with four hashes not looked up yet, the count is a floor: the gallery\'s own checkpoint, the two Civitai names '
      + 'and the one hash-less file, with more to come',
      button.textContent.trim(), 'Resources (4+)');

const showing = act('modelManager.showResources', { index: 0 });
check('the panel goes up before the lookups finish, not after',
      !!panel() && panel().textContent.includes('Looking up 4 more'), true);
check('already showing what needed no lookup',
      names('.mm-res-row:not(.mm-res-unresolved)').includes('Space Worlds'), true);
await showing;
await waitFor('the lookups', () => !!panel() && !panel().textContent.includes('Looking up'));

check('the hashes go in one request', resolveCalls.length, 1);
check('each distinct hash asked about once',
      resolveCalls[0].split(',').sort(),
      ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc', 'dddddddddd']);

const offered = names('.mm-res-row:not(.mm-res-unresolved)').sort();
check('each resource appears once, under the name Civitai gives it',
      offered, ['Sci-fi Environments', 'Space Worlds', 'The Model Itself', 'VAE ft MSE']);
// Left out it was, and an image naming nothing else opened on "Nothing here has a Civitai model behind it".
check('the checkpoint this gallery belongs to: its first row (#377), and no row says whose gallery it is (#439)',
      [names('.mm-res-row:not(.mm-res-unresolved)')[0], panel().textContent.includes('gallery')],
      ['The Model Itself', false]);
check('nor the filename its duplicate was listed under',
      offered.includes('scifi_env_v1'), false);
check("where both lists name it, the Civitai name is the one kept",
      offered.includes('Sci Fi Environments (resolved)'), false);
check('one the legacy list alone knew about is still offered',
      offered.includes('VAE ft MSE'), true);
check('and every offer can be viewed, by its name and by View at its right, or downloaded here',
      [panel().querySelectorAll('.mm-res-name button[data-action="resources.view"]').length,
       panel().querySelectorAll('.mm-res-open button[data-action="resources.view"]').length,
       Array.from(panel().querySelectorAll('.mm-res-actions button'))
           .filter((b) => b.textContent.trim() === 'Download').length], [4, 4, 4]);

// View shows the model in the Civitai Browser (#260): this page has none, so
// it opens the version on Civitai, as it always did.
const viewButton = panel().querySelector('.mm-res-name [data-action="resources.view"]');
check("an offer's name is a button, and with no Civitai Browser opens its version on Civitai (#144, #260, #377 R4)",
      [panel().querySelectorAll('.mm-res-row a').length, viewButton?.tagName,
       opens(viewButton).map(([url, ...rest]) => [/^https:\/\/civitai\.com\/model-versions\/\d+$/.test(url), ...rest])],
      [0, 'BUTTON', [[true, '_blank', 'noopener']]]);

const unresolved = names('.mm-res-unresolved').sort();
check('what nothing could be found for is shown rather than dropped',
      unresolved, ['a_private_merge', 'eulaHard']);
check('listed once, not once per mention',
      unresolved.filter((n) => n === 'eulaHard').length, 1);
check('with nothing to click',
      panel().querySelectorAll('.mm-res-unresolved a').length, 0);
check('their View cell empty, so the columns stay in line with the rows above (#377, R4)',
      Array.from(panel().querySelectorAll('.mm-res-unresolved')).map((r) => [r.children.length, r.querySelector('.mm-res-open')?.innerHTML.trim()]),
      [[3, ''], [3, '']]);
check('each greyed in the same list, saying why on its status line, its cell empty (#377, R4; #451)',
      Array.from(panel().querySelectorAll('.mm-res-unresolved'))
          .map((r) => [r.querySelector('.mm-res-actions').textContent.trim(), rowFacts(r)]).sort((a, b) => (a[1][0]?.[1] < b[1][0]?.[1] ? -1 : 1)),
      [['', [['muted', 'No hash recorded']]], ['', [['muted', 'Not on Civitai']]]]);

check('nothing offers a lookup any more, it has already happened',
      panel().textContent.includes('Lookup'), false);

const listed = offered.length + unresolved.length;       // 4 offered, 2 not found
check('once looked up, the button says exactly what the panel lists',
      [document.querySelector('[data-resources-index="0"]')?.textContent.trim(), listed],
      ['Resources (6)', 6]);

// ------------------------------------------------------------- in rounds
// The server asks Civitai about a bounded number per request and defers the
// rest, so a big image resolves over several requests, showing what it has
// after each.
resolver.cap = 1;
resolveCalls.length = 0;
const rounds = act('modelManager.showResources', { index: 0 });
await waitFor('a first round', () => resolveCalls.length >= 1);
await rounds;
check('a capped server is asked again for what it deferred', resolveCalls.length, 4);
check('each round asks only for what is still outstanding',
      resolveCalls.map((c) => c.split(',').length), [4, 3, 2, 1]);
check('and the finished panel is the same as in one go',
      names('.mm-res-row:not(.mm-res-unresolved)').sort(),
      ['Sci-fi Environments', 'Space Worlds', 'The Model Itself', 'VAE ft MSE']);
resolver.cap = null;

// ----------------------------------------------- what could not be checked
// A hash whose lookup failed is not the same as one Civitai does not know.
resolver.answers = { ...RESOLVED };
delete resolver.answers.dddddddddd;
await act('modelManager.showResources', { index: 0 });
await waitFor('the panel', () => !!panel() && !panel().textContent.includes('Looking up'));
const reasons = Array.from(panel().querySelectorAll('.mm-res-unresolved'))
    .map((row) => rowFacts(row).map((f) => f[1]).join());
check('a lookup that got no answer says it could not be checked',
      reasons.includes('Could not be checked'), true);
check('rather than claiming Civitai does not have it',
      reasons.includes('Not on Civitai'), false);
resolver.answers = RESOLVED;

// ------------------------------------------------ a newer panel wins
// The panel repaints after each round, so a slow one - many hashes, no API
// key - could paint over one opened after it. It must not.
let release;
resolver.hold = new Promise((resolve) => { release = resolve; });
const slow = act('modelManager.showResources', { index: 0 });
await waitFor('the slow lookup to be in flight', () => resolveCalls.length > 0);

// Meanwhile the panel is closed and a different one opened in its place.
document.querySelector('#mm_meta_modal')?.close();
document.body.insertAdjacentHTML('beforeend',
    '<dialog class="mm-window" id="newer_panel_window"><div class="mm-modal mm-resources-modal" id="newer-panel"></div></dialog>');
resolver.hold = null;
await act('modelManager.showResources', { index: 0 });
const newer = panel();

release();
await slow;
check('the older lookup does not paint over the panel opened after it',
      panel() === newer, true);

// ------------------------------------------------ downloading from here
// Download was a link to Civitai's download URL: the right version, saved
// wherever the browser saves things and unknown to the library. It now
// downloads as the Civitai Browser does - into the library - the version the
// image names: that version alone (#372). A version Civitai deleted says so,
// and its own button names the model's newest before the press.
const downloadsAsked = [];
const progressAsked = [];            // a version's own progress, asked for by version
let listAsked = 0;                   // the downloads list's, every download at once
// What Civitai says of each row's model (resources.missing_files): 7001, the
// VAE named by hash, is a version Civitai deleted, its model's newest v3.
const server = { download: {}, progress: {}, missing: {
    7001: { version_gone: true, model_id: 4701, name: 'VAE ft MSE', file_type: 'VAE',
            newest: { version_id: 7009, version_name: 'v3', file_stem: 'vae_ft_mse_v3' } } } };
const fetchBefore = globalThis.fetch;
globalThis.fetch = withGalleryPages(async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: !body.status, status: body.status || 200, json: async () => body });
    if (href.includes('/model-manager/image-resources')) {
        return reply({ success: true, versions: { 6002: { version_id: 6002, file_stem: 'space' } },
                       hashes: {} });
    }
    if (href.includes('/model-manager/missing-resources')) {
        const versions = JSON.parse(new URLSearchParams(String(init.body || '')).get('versions') || '[]');
        const answered = {};
        for (const { version_id: id } of versions) if (server.missing[id]) answered[id] = server.missing[id];
        return reply({ success: true, versions: answered, hashes: {} });
    }
    if (href.includes('/model-manager/civitai/download/progress')) {
        const asked = new URL(href, 'http://webui').searchParams.get('file_id');
        if (!asked) {
            listAsked += 1;
            return reply({ success: true, downloads: Object.values(server.progress) });
        }
        progressAsked.push(Number(asked));
        return reply({ success: true, progress: server.progress[Number(asked)] || null });
    }
    if (href.includes('/model-manager/civitai/download')) {
        // As every download is asked for (downloads().start): a form.
        const form = init.body instanceof FormData ? init.body : new URLSearchParams(String(init.body || ''));
        downloadsAsked.push(Object.fromEntries(form));
        return reply(server.download[form.get('version_id')]);
    }
    return fetchBefore(url, init);
});
const cell = (id) => panel()?.querySelector(`[data-res-download="${id}"]`);
// The row's own Download, pressed: what it carries is part of what is checked.
const download = (id) => press(cell(id).querySelector('button'));

document.querySelector('#mm_meta_modal')?.close();
document.getElementById('newer_panel_window')?.remove();
await act('modelManager.showResources', { index: 0 });
await waitFor('the installed check', () => cell(6002)?.textContent.includes('Installed'));
check('a version the library has says so, and offers no download',
      [cell(6002).textContent.trim(), !!cell(6002).querySelector('button')], ['Installed', false]);
check('one it does not have offers Download', cell(6001).textContent.trim(), 'Download');

const facts = (id) => Array.from(panel()?.querySelectorAll(`[data-res-status="${id}"] .mm-res-fact`) || [])
    .map((f) => [f.className.replace(/.*mm-res-fact-/, ''), f.textContent.replace(f.querySelector('.mm-res-mark')?.textContent || '', '').trim()]);
// A refusal first, with no reason of its own: "Download failed" alone, then Retry (#451).
server.download[6001] = { success: false };
download(6001);
await waitFor('the refusal', () => cell(6001)?.textContent.includes('Retry'));
check('a refusal with no reason of its own says "Download failed" alone, and offers Retry',
      [facts(6001), cell(6001).textContent.trim()], [[['err', 'Download failed']], 'Retry']);
downloadsAsked.length = 0;

// Found by its file (#374): the server names it, 60011 of version 6001.
server.download[6001] = { success: true, version_id: 6001, version_name: 'v1', substituted: false, file_id: 60011,
                          progress: { version_id: 6001, file_id: 60011, percent: 0, status: 'pending' } };
server.progress[60011] = { version_id: 6001, file_id: 60011, percent: 40.2, status: 'downloading', synced: false };
download(6001);
await waitFor('the download to be asked for', () => downloadsAsked.length === 1);
check('it asks the server for that very version, never a newer one (#372)',
      [downloadsAsked[0].version_id, 'newer_if_gone' in downloadsAsked[0]], ['6001', false]);
await waitFor('progress', () => cell(6001)?.textContent.includes('40%'));
check('and shows how far it has got', cell(6001).textContent.trim(), '40%');
server.progress[60011] = { version_id: 6001, file_id: 60011, percent: 100, status: 'complete', synced: true };
await waitFor('the finish', () => cell(6001)?.textContent.includes('Installed'), 200);
// The Download button's word, from the same downloads list (#111).
check('in the library and Forge told of it, it says Installed (#504)', cell(6001).textContent.trim(), 'Installed');

// A version Civitai deleted, its model there (#372): drawn apart, and the
// newest offered, named before the press. Its name is on the row's status
// line, not on the button: in the 9em cell a name wrapped the label out of
// the button's one-line box, and the cell keeps one-line states (#451).
const subLine = (id) => panel()?.querySelector(`[data-res-name="${id}"] .mm-res-sub`)?.textContent.replace(/\s+/g, ' ').trim();
// A row's status line, fact by fact: its kind, and its words without the mark.
const topLine = () => panel()?.querySelector('[data-res-downloads-off]')?.textContent.trim() ?? null;
const newestOffered = [["info", "deleted from Civitai · the newest is v3"]];
await waitFor('the deleted version said', () => facts(7001).length);
check('a version Civitai deleted says so on its status line, naming the newest; its button says Download newest',
      [subLine(7001), facts(7001), cell(7001).textContent.replace(/\s+/g, ' ').trim()], ['VAE', newestOffered, 'Download newest']);
check('    and its tooltip names the newest too',
      cell(7001).querySelector('button')?.title, "Civitai deleted the image's version: this downloads v3, the model's newest");
check('a version Civitai still lists has no status line', [facts(6001), facts(6002)], [[], []]);
check('with downloads running, no line at the top', !topLine(), true);
// Cancelled: Download newest again, named in its tooltip, and the press asks for the newest.
server.download[7001] = { success: true, version_id: 7009, version_name: 'v3', substituted: true, file_id: 70092,
                          progress: { version_id: 7009, file_id: 70092, percent: 0, status: 'pending' } };
server.progress[70092] = { version_id: 7009, file_id: 70092, percent: 5, status: 'cancelled', synced: false };
download(7001);
await waitFor('the newest cancelled', () => facts(7001).some((f) => f[0] === 'muted'), 200);
check('the newest cancelled: Download newest again, the newest named in its tooltip and on the status line',
      [cell(7001).textContent.trim(), cell(7001).querySelector('button')?.title, facts(7001)],
      ['Download newest', "Civitai deleted the image's version: this downloads v3, the model's newest",
       [['muted', 'Download cancelled'], ...newestOffered]]);
check('    and its press asks for the newest', [downloadsAsked.at(-1).version_id, downloadsAsked.at(-1).newer_if_gone], ['7001', 'true']);
check('    the marks are not read aloud: the words say it', panel()?.querySelector('[data-res-status="7001"] .mm-res-mark')?.getAttribute('aria-hidden'), 'true');
// The newest's download failing: the row still names it, and trying again asks for the newest,
// as its own button did - the image's version is gone (#451).
server.download[7001] = { success: false, error: 'Early access: needs an API key' };
download(7001);
await waitFor('the failure', () => facts(7001).some((f) => f[0] === 'err'));
check('the newest failing: Retry, the status line saying why and still naming the newest',
      [cell(7001).textContent.replace(/\s+/g, ' ').trim(), facts(7001)],
      ['Retry', [['err', 'Download failed: Early access: needs an API key'], ...newestOffered]]);
// The server's name for what it downloaded wins over Civitai's earlier answer: v3.1 here.
server.download[7001] = { success: true, version_id: 7009, version_name: 'v3.1', substituted: true, file_id: 70091,
                          progress: { version_id: 7009, file_id: 70091, percent: 0, status: 'pending' } };
server.progress[70091] = { version_id: 7009, file_id: 70091, percent: 30, status: 'downloading', synced: false };
download(7001);
await waitFor('the newest on its way', () => cell(7001)?.textContent.includes('30%'), 200);
check('    and the press after it asks for the newest again', [downloadsAsked.at(-1).version_id, downloadsAsked.at(-1).newer_if_gone],
      ['7001', 'true']);
check('while the newest downloads, the row still names it', [cell(7001).textContent.trim(), facts(7001)], ['30%', newestOffered]);
// Only the Download cell follows a download's progress, so the status line is read again from a
// dialog drawn afresh in each state too: a fact that hung on the row's state would show there.
const reopened = async (what, ready) => {
    document.querySelector('#mm_meta_modal')?.close();
    await act('modelManager.showResources', { index: 0 });
    await waitFor(what, () => ready() && facts(7001).length, 200);
};
await reopened('the dialog again, the newest on its way', () => cell(7001)?.textContent.includes('30%'));
check('    and so it does in a dialog drawn afresh', [cell(7001).textContent.trim(), facts(7001)], ['30%', newestOffered]);
const landed = [['ok', 'deleted from Civitai · the newest, v3.1, downloaded in its place']];
server.progress[70091] = { version_id: 7009, file_id: 70091, percent: 100, status: 'complete', synced: true };
await waitFor('the newer version', () => cell(7001)?.textContent.includes('Installed'), 200);
check('that button asks for the newest, the version being gone',
      [downloadsAsked.at(-1).version_id, downloadsAsked.at(-1).newer_if_gone], ['7001', 'true']);
check('landed: the cell says Installed, the status line what came in its place - without reopening',
      [cell(7001).textContent.replace(/\s+/g, ' ').trim(), facts(7001)], ['Installed', landed]);
await reopened('the dialog again, the newest downloaded', () => cell(7001)?.textContent.includes('Installed'));
check('    and in a dialog drawn afresh', [cell(7001).textContent.replace(/\s+/g, ' ').trim(), facts(7001)], ['Installed', landed]);
// A newest no one named: the fact says what came, without a name.
IMAGE.meta.resources.push({ type: 'lora', name: 'nameless_style', hash: 'eeeeeeeeee' });
RESOLVED.eeeeeeeeee = { version_id: 7002, name: 'Nameless Style', version_name: 'v1', model_type: 'LORA' };
server.missing[7002] = { version_gone: true, model_id: 4702, name: 'Nameless Style', file_type: 'LORA',
                         newest: { version_id: 7019, version_name: '', file_stem: 'nameless_style' } };
server.download[7002] = { success: true, version_id: 7019, version_name: '', substituted: true, file_id: 70191,
                          progress: { version_id: 7019, file_id: 70191, percent: 0, status: 'pending' } };
server.progress[70191] = { version_id: 7019, file_id: 70191, percent: 100, status: 'complete', synced: true };
document.querySelector('#mm_meta_modal')?.close();
await act('modelManager.showResources', { index: 0 });
await waitFor('the nameless newest offered', () => facts(7002).length && cell(7002)?.textContent.includes('Download newest'));
check('a newest Civitai names no name: the deletion alone said', facts(7002), [['info', 'this version is deleted from Civitai']]);
download(7002);
await waitFor('the nameless newest downloaded', () => cell(7002)?.textContent.includes('Installed'), 200);
check('    and once it lands, what came, unnamed', facts(7002), [['ok', 'deleted from Civitai · its newest downloaded in its place']]);

// One poller: the dialog follows its downloads in the downloads list, which
// asks after every download at once. It used to ask after each of its own
// as well, beside the list, for the same jobs - two requests a tick.
check('the dialog follows its downloads in the downloads list, asking nothing of its own',
      [listAsked > 0, progressAsked], [true, []]);

check('with no model id to send, none is sent - the server looks it up',
      'model_id' in downloadsAsked[0], false);

// A model id the image does carry is passed along, saving that lookup; and a
// download that fails says so, and can be tried again.
IMAGE.meta.civitaiResources.push({ type: 'LORA', name: 'Third', modelVersionId: 6003, modelId: 4103 });
document.querySelector('#mm_meta_modal')?.close();
await act('modelManager.showResources', { index: 0 });
await waitFor('the panel again', () => !!cell(6003)?.querySelector('button'));
server.download[6003] = { success: false, error: 'Early access: needs an API key' };
download(6003);
await waitFor('the failure', () => cell(6003)?.textContent.includes('Retry'));
check('a model id the image carries is sent along', downloadsAsked.at(-1).model_id, '4103');
check('a failed download says why on its status line, and its button is Retry (#451)',
      [facts(6003), cell(6003).textContent.trim()], [[['err', 'Download failed: Early access: needs an API key']], 'Retry']);
// Cancelled is done on purpose: said quietly, and Download offered again.
server.download[6003] = { success: true, version_id: 6003, version_name: 'v1', substituted: false, file_id: 60031,
                          progress: { version_id: 6003, file_id: 60031, percent: 0, status: 'pending' } };
server.progress[60031] = { version_id: 6003, file_id: 60031, percent: 10, status: 'cancelled', synced: false };
download(6003);
await waitFor('the cancel', () => facts(6003).some((f) => f[0] === 'muted'), 200);
check('a cancelled download says so quietly, and offers Download again',
      [facts(6003), cell(6003).textContent.trim()], [[['muted', 'Download cancelled']], 'Download']);

// Not found is for good: the version and its whole model are gone.
IMAGE.meta.civitaiResources.push({ type: 'LORA', name: 'Gone', modelVersionId: 6004, modelId: 4104 });
document.querySelector('#mm_meta_modal')?.close();
await act('modelManager.showResources', { index: 0 });
await waitFor('the panel again', () => !!cell(6004)?.querySelector('button'));
server.download[6004] = { status: 404, success: false, error: 'Model not found on Civitai' };
download(6004);
await waitFor('the answer', () => !!cell(6004)?.textContent.includes('Not on Civitai'));
check('one Civitai no longer has says so, and offers no retry',
      [cell(6004).textContent.trim(), !!cell(6004).querySelector('button')], ['Not on Civitai', false]);

// ------------------------------- a checkpoint named only as text (#377)
// An image whose data names its checkpoint only by `Model` - a ComfyUI path,
// a merge - had no checkpoint row, and its stop pointed at nothing. The
// dialog draws one, among what was not found; the Resources button's count,
// which mergeImageResources makes, is left as it was.
const { showImageResources, resourceButtonLabel } = await sharedModule('resources.mjs');
document.querySelector('#mm_meta_modal')?.close();
const textOnly = { meta: { prompt: 'a lighthouse', Model: 'workflows/my_merge_v3',
                           resources: [{ type: 'lora', name: 'eulaHard' }] } };
await showImageResources(textOnly, null);
const unfound = () => Array.from(panel()?.querySelectorAll('.mm-res-unresolved') || [])
    .map((row) => [...['.mm-res-type', '.mm-res-title'].map((c) => row.querySelector(c)?.textContent.trim()), rowFacts(row)[0]?.[1]]);
check('14. a checkpoint named only as text: a row of its own, first, among what was not found',
      unfound(), [['Checkpoint', 'workflows/my_merge_v3', 'Named only by its name'], ['LoRA', 'eulaHard', 'No hash recorded']]);
document.querySelector('#mm_meta_modal')?.close();
const keptByName = { meta: { prompt: 'a lighthouse', Model: 'my_merge_v3',
                             resources: [{ type: 'model', name: 'my_merge_v3' }] } };
await showImageResources(keptByName, null);
check('    one your generation already lists as its checkpoint: that row alone, not a second',
      unfound(), [['Checkpoint', 'my_merge_v3', 'No hash recorded']]);
document.querySelector('#mm_meta_modal')?.close();
// A checkpoint's own gallery keeps the image's checkpoint (#377), with no note of whose it is (#439):
// left out, an image naming nothing else opened on "Nothing here has a Civitai model behind it".
const known = () => Array.from(panel()?.querySelectorAll('.mm-res-row:not(.mm-res-unresolved)') || [])
    .map((row) => [row.querySelector('.mm-res-view')?.textContent.trim(),
                   row.querySelector('.mm-res-sub')?.textContent.trim()]);
const inOwnGallery = { meta: { prompt: 'a lighthouse', Model: 'animeBase_v10',
                               civitaiResources: [{ type: 'Checkpoint', name: 'Anime Base', modelVersionId: 8800 }],
                               resources: [{ type: 'lora', name: 'eulaHard' }] } };
await showImageResources(inOwnGallery, 8800);
check('    in the checkpoint\'s own gallery: its row, as in any other, and none for it as text',
      [known(), unfound()], [[['Anime Base', 'Checkpoint']], [['LoRA', 'eulaHard', 'No hash recorded']]]);
check('    and the Resources button counts it, as the dialog lists it',
      resourceButtonLabel(inOwnGallery), 'Resources (2)');
document.querySelector('#mm_meta_modal')?.close();
// ------------------- the model whose gallery it is, of any other type (#479)
// Left out until then: opened from a LoRA's gallery, the list was short of that LoRA. It is the
// first of the other resources, wherever the image names it; the rest keep the image's order.
const inLoraGallery = { meta: { prompt: 'a lighthouse <lora:seaSpray:1>',
                                civitaiResources: [{ type: 'LORA', name: 'Grain Remover', modelVersionId: 8802 },
                                                   { type: 'Checkpoint', name: 'Anime Base', modelVersionId: 8800 },
                                                   { type: 'LORA', name: 'Good Hands', modelVersionId: 8803 },
                                                   { type: 'LORA', name: 'Sea Spray', modelVersionId: 8801 }] } };
const order = () => known().map(([name]) => name);
await showImageResources(inLoraGallery, 8801);
check('479. in a LoRA\'s own gallery: that LoRA first under Other resources, the rest in the image\'s order',
      order(), ['Anime Base', 'Sea Spray', 'Grain Remover', 'Good Hands']);
check('    and the Resources button counts it', resourceButtonLabel(inLoraGallery), 'Resources (4)');
document.querySelector('#mm_meta_modal')?.close();
await showImageResources(inLoraGallery, null);
check('    opened from no gallery: the image\'s order', order(), ['Anime Base', 'Grain Remover', 'Good Hands', 'Sea Spray']);
document.querySelector('#mm_meta_modal')?.close();
await showImageResources({ meta: { civitaiResources: [{ type: 'LORA', name: 'Grain Remover', modelVersionId: 8802 },
                                                      { type: 'TextualInversion', name: 'Soft Eyes', modelVersionId: '8804' }] } }, 8804);
check('    an embedding\'s gallery the same, its version named as text', order(), ['Soft Eyes', 'Grain Remover']);
document.querySelector('#mm_meta_modal')?.close();
await showImageResources({ meta: { civitaiResources: [{ type: 'Checkpoint', name: 'Refiner', modelVersionId: 8805 },
                                                      { type: 'Checkpoint', name: 'Anime Base', modelVersionId: 8800 },
                                                      { type: 'LORA', name: 'Sea Spray', modelVersionId: 8801 }] } }, 8800);
check('    a checkpoint\'s gallery: its checkpoints in the image\'s order, as before',
      order(), ['Refiner', 'Anime Base', 'Sea Spray']);
document.querySelector('#mm_meta_modal')?.close();
// Named by its hash alone, the gallery's own comes with the hash's answer.
RESOLVED.dddd000001 = { version_id: 8801, name: 'Sea Spray', version_name: 'v1.0', model_type: 'LORA' };
const byHash = { meta: { prompt: 'a lighthouse', civitaiResources: [{ type: 'LORA', name: 'Grain Remover', modelVersionId: 8802 }],
                         resources: [{ type: 'lora', name: 'eulaHard' }, { type: 'lora', name: 'seaSpray', hash: 'dddd000001' }] } };
await showImageResources(byHash, 8801);
check('    named by its hash alone: listed, first, once the hash is answered, what has no version last, and all counted',
      [names('.mm-res-row'), resourceButtonLabel(byHash)], [['Sea Spray', 'Grain Remover', 'eulaHard'], 'Resources (3)']);
document.querySelector('#mm_meta_modal')?.close();
// ------------- a checkpoint Civitai's generator types "diffusionmodel" (#480)
// Civitai's on-site generator lists the checkpoint of some newer models as
// "diffusionmodel": read as no checkpoint, its row stood under Other resources
// with the raw type, a second row named it "only by its name", and the Send
// line called it missing though the library held it (6002, held here).
const SEND_ROW = '.mm-res-send-status';
const heads = () => Array.from(panel()?.querySelectorAll('.mm-res-head') || [])
    .map((h) => h.textContent.replace(/\s+/g, ' ').trim());
const generated = { meta: { prompt: 'a night garden', Model: 'nightBloom_v2',
                            civitaiResources: [{ type: 'diffusionmodel', name: 'Night Bloom', modelVersionName: 'v2',
                                                 modelVersionId: 6002 },
                                               { type: 'LORA', name: 'Sea Spray', modelVersionId: 8801 }] } };
const resourcesLine = { opened: 'resources', named: true, ready: undefined, galleryOwn: false, why: '', reason: '',
                        waits: {}, check: null, run: () => {}, pick: () => {}, tab: 'img2img', list: null };
await showImageResources(generated, null, { send: resourcesLine });
await waitFor('its row\'s installed check', () => (panel()?.querySelector('[data-res-download="6002"]')?.textContent || '')
    .includes('Installed'));
await waitFor('the Send line', () => !!panel()?.querySelector(SEND_ROW)?.textContent.trim());
check('480. a checkpoint typed "diffusionmodel": its row under Checkpoint, its kind Checkpoint, Installed',
      [heads(), known()[0], panel()?.querySelector('[data-res-download="6002"]')?.textContent.trim()],
      [['Checkpoint', 'Other resources 1'], ['Night Bloom', 'Checkpoint'], 'Installed']);
check('    no row naming it "only by its name", and the Send line sends with it',
      [unfound(), panel()?.querySelector(SEND_ROW)?.textContent.trim()],
      [[], 'Sends with the image\'s own checkpoint.']);
document.querySelector('#mm_meta_modal')?.close();
await showImageResources(generated, 6002);
check('    in its own gallery: its row kept, first, as a checkpoint\'s own version is',
      [heads(), known()[0]], [['Checkpoint', 'Other resources 1'], ['Night Bloom', 'Checkpoint']]);
document.querySelector('#mm_meta_modal')?.close();
// Named by hash alone: while Civitai is asked, and once it answers with the gallery's version.
RESOLVED.cccc000001 = { version_id: 8800, name: 'Anime Base', version_name: 'v1.0', model_type: 'Checkpoint' };
let letHashGo;
resolver.hold = new Promise((resolve) => { letHashGo = resolve; });
const hashOnly = showImageResources({ meta: { prompt: 'a lighthouse', Model: 'animeBase_v10',
                                              resources: [{ type: 'model', name: 'animeBase_v10', hash: 'cccc000001' }] } }, 8800);
await waitFor('the dialog', () => panel());
check('    named by a hash still being looked up: no row for it as text meanwhile', unfound(), []);
letHashGo();
resolver.hold = null;
await hashOnly;
check('    and once the hash is the gallery\'s own version: its row, and none as text',
      [known(), unfound()], [[['Anime Base', 'Checkpoint']], []]);
document.querySelector('#mm_meta_modal')?.close();
// ---------------- a LoRA named only by file name, its hash kept apart (#377, R4)
// Civitai's data lists such a LoRA as a name alone and keeps its hash under
// `hashes`, either case: read beside the name only, it came again under "not
// found", the row above it the same version.
RESOLVED.eeee000001 = { version_id: 9101, name: 'Grain Remover (resolved)', version_name: 'v0.9', model_type: 'LORA' };
RESOLVED.eeee000002 = { version_id: null, name: null, version_name: null, model_type: null };
const kept = { meta: { prompt: 'a lighthouse <lora:grainremover_v090:0.6> <lora:goodhands:1>',
                       civitaiResources: [{ type: 'LORA', name: 'Grain Remover', modelVersionId: 9101, modelVersionName: 'v0.9' }],
                       resources: [{ type: 'lora', name: 'grainremover_v090', weight: 0.6 }, { type: 'lora', name: 'goodhands', weight: 1 }],
                       hashes: { 'LORA:grainremover_v090': 'EEEE000001', 'lora:goodhands': 'eeee000002' } } };
resolveCalls.length = 0;
await showImageResources(kept, null);
await waitFor('the lookups', () => !!panel() && !panel().textContent.includes('Looking up'));
check('35. a LoRA named by file name alone: its hash, kept apart, is asked',
      (resolveCalls[0] || '').split(',').sort(), ['eeee000001', 'eeee000002']);
check('    and its row is the Civitai one, not again under not found, the prompt\'s tag on its second line',
      [names('.mm-res-row:not(.mm-res-unresolved)'),
       panel().querySelector('[data-res-name="9101"] .mm-res-sub')?.textContent.replace(/\s+/g, ' ').trim()],
      [['Grain Remover'], 'LoRA · <lora:grainremover_v090:0.6>']);
check('    one Civitai does not know: a greyed row, its tag and why', [unfound(),
      panel().querySelector('.mm-res-unresolved .mm-res-tag')?.textContent], [[['LoRA', 'goodhands', 'Not on Civitai']], '<lora:goodhands:1>']);
check('    and the Resources button counts it once', resourceButtonLabel(kept), 'Resources (2)');
document.querySelector('#mm_meta_modal')?.close();
// A row's tag is the prompt's own, as written (#202): the list can name a
// LoRA with no weight, or with the tag's first number alone - on each of the
// three rows that show one: a Civitai row the infotext's hash leads to, a
// version only that hash names, and one Civitai does not know. The prompt
// spells the second otherwise than the list does.
RESOLVED.eeee000003 = { version_id: 9103, name: 'Film Grain', version_name: 'v1', model_type: 'LORA' };
const asWritten = { meta: { prompt: 'a lighthouse <lora:grainremover_v090:0.6:lbw=X> <lora:goodhands:1.25@0,0@0.5> <lora:FilmGrain:0.7:1.2>',
                            civitaiResources: kept.meta.civitaiResources,
                            hashes: { ...kept.meta.hashes, 'lora:filmgrain': 'eeee000003' },
                            resources: [{ type: 'lora', name: 'grainremover_v090' }, { type: 'lora', name: 'goodhands', weight: 1.25 },
                                        { type: 'lora', name: 'filmgrain' }] } };
await showImageResources(asWritten, null);
await waitFor('the lookups', () => !!panel() && !panel().textContent.includes('Looking up'));
check('    the same rows, each tag as the prompt wrote it (#202): Civitai\'s, the hash\'s own version\'s, and one not known',
      [subLine(9101), subLine(9103), panel().querySelector('.mm-res-unresolved .mm-res-tag')?.textContent],
      ['LoRA · <lora:grainremover_v090:0.6:lbw=X>', 'LoRA · <lora:FilmGrain:0.7:1.2>', '<lora:goodhands:1.25@0,0@0.5>']);
document.querySelector('#mm_meta_modal')?.close();
// One tagged in both prompts shows the negative prompt's tag, the prompt its
// chip goes back into; one tagged in the negative alone, its own; one tagged
// with nothing after its name, as it is, not at the list's weight (#202).
await showImageResources({ meta: { prompt: 'a lighthouse <lora:bothlora:0.8> <lora:barelora>',
    negativePrompt: 'blurry <lora:bothlora:-0.5:lbw=Y> <lora:neglora:-1>',
    resources: [{ type: 'lora', name: 'bothlora' }, { type: 'lora', name: 'neglora' }, { type: 'lora', name: 'barelora', weight: 0.7 }] } }, null);
await waitFor('the rows', () => !!panel() && !panel().textContent.includes('Looking up'));
check('    rows Civitai does not know: a tag in both prompts the negative\'s, one in the negative alone, one with nothing after its name',
      Array.from(panel().querySelectorAll('.mm-res-unresolved .mm-res-tag')).map((t) => t.textContent),
      ['<lora:bothlora:-0.5:lbw=Y>', '<lora:neglora:-1>', '<lora:barelora>']);
document.querySelector('#mm_meta_modal')?.close();
await showImageResources({ meta: { prompt: 'a lighthouse', civitaiResources: [
    { type: 'LORA', name: 'Grain Remover', modelVersionId: 9101 }, { type: 'Checkpoint', name: 'Anime Base', modelVersionId: 9102 }] } }, null);
check('37. the image\'s checkpoint first, under its heading, then the rest in the image\'s order',
      [Array.from(panel().querySelectorAll('.mm-res-head')).map((h) => h.textContent.replace(/\s+/g, ' ').trim()),
       names('.mm-res-row')], [['Checkpoint', 'Other resources 1'], ['Anime Base', 'Grain Remover']]);
document.querySelector('#mm_meta_modal')?.close();
check('22. the Resources button\'s count is the one it was: the dialog\'s row is not counted',
      resourceButtonLabel(textOnly), 'Resources (1)');

// ------------------------- a stop for an image listing no resources (#377)
const bare = { meta: { prompt: 'a lighthouse' } };
check('21. an image listing no resources: no dialog from its Resources button, as before',
      [await showImageResources(bare, null), !!panel()], [false, false]);
const stopped = { opened: 'stop', ready: false, why: 'The checkpoint is not in your library yet.', reason: 'missing',
                  waits: {}, check: null, run: () => {}, pick: () => {}, list: null };
check('    a stop for one opens the dialog all the same, with its note and Send line',
      [await showImageResources(bare, null, { note: 'Not in your library.', send: stopped }),
       panel()?.querySelector('[data-res-note]')?.textContent,
       !!panel()?.querySelector('[data-action="resources.sendAgain"]')],
      [true, 'Not in your library.', true]);
document.querySelector('#mm_meta_modal')?.close();

// A row named by its hash alone, its download failed: Retry asks for the image's own file again,
// by that hash, as its Download did (#451).
IMAGE.meta.resources.push({ type: 'lora', name: 'hash_only_style', hash: 'ffff000099' });
resolver.answers = { ...resolver.answers, ffff000099: { version_id: 6005, name: 'Hash Only', version_name: 'v1', model_type: 'LORA' } };
await act('modelManager.showResources', { index: 0 });
await waitFor('the hash-named row', () => !!cell(6005)?.querySelector('button'));
const firstHash = cell(6005).querySelector('button').dataset.hash;
server.download[6005] = { success: false, error: 'Server busy' };
download(6005);
await waitFor('its failure', () => cell(6005)?.textContent.includes('Retry'));
check('a row named by its hash: Download and then Retry both carry that hash',
      [firstHash, cell(6005).querySelector('button')?.dataset.hash], ['ffff000099', 'ffff000099']);
document.querySelector('#mm_meta_modal')?.close();

// An image asked with withMeta=true names its resources as Civitai's public
// meta does - type, version id and weight, no names. The row takes the model's
// and the version's names from what the server says of the version.
const thin = { id: 4343, meta: { prompt: 'a harbour at dawn',
                                 civitaiResources: [{ type: 'lora', modelVersionId: 6101, weight: 0.8 }] } };
server.missing[6101] = { model_id: 610, name: 'Thin Model', version_name: 'v7', file_type: 'LORA' };
await showImageResources(thin, null);
await waitFor('the thin row\'s answer', () => (panel()?.querySelector('[data-res-name="6101"]')?.textContent || '').includes('v7'));
check('a resource named by its version alone takes its model\'s and version\'s names from the server',
      [panel()?.querySelector('[data-res-name="6101"]')?.closest('.mm-res-row')?.querySelector('.mm-res-view, .mm-res-title')?.textContent,
       (panel()?.querySelector('[data-res-name="6101"]')?.textContent || '').includes('v7')],
      ['Thin Model', true]);
document.querySelector('#mm_meta_modal')?.close();
// Civitai's generator lists a resource by its version alone, with no type
// either: the row takes its type from the same answer (the 0.92.9 fix).
server.missing[6105] = { model_id: 615, name: 'Typeless Model', version_name: 'v2', file_type: 'LORA' };
await showImageResources({ id: 4347, meta: { prompt: 'a lily field',
                                             civitaiResources: [{ modelVersionId: 6105, weight: 0.6 }] } }, null);
await waitFor('the typeless row\'s answer', () => (panel()?.querySelector('[data-res-name="6105"]')?.textContent || '').includes('v2'));
check('a resource listed with no type takes its type from the server\'s answer',
      panel()?.querySelector('[data-res-name="6105"] .mm-res-type')?.textContent, 'LoRA');
document.querySelector('#mm_meta_modal')?.close();
server.missing[6106] = { model_id: 616, name: 'Given Type', version_name: 'v3', file_type: 'Checkpoint' };
await showImageResources({ id: 4348, meta: { prompt: 'a reed bank',
                                             civitaiResources: [{ type: 'LORA', modelVersionId: 6106, weight: 1 }] } }, null);
await waitFor('the typed row\'s answer', () => (panel()?.querySelector('[data-res-name="6106"]')?.textContent || '').includes('v3'));
check('   a type the image gives is never replaced by the answer\'s',
      panel()?.querySelector('[data-res-name="6106"] .mm-res-type')?.textContent, 'LoRA');
document.querySelector('#mm_meta_modal')?.close();

// The names are kept for the page: a second image naming the same version
// has them though the version is not asked again.
const thinName = (id) => panel()?.querySelector(`[data-res-name="${id}"]`)?.closest('.mm-res-row')
    ?.querySelector('.mm-res-view, .mm-res-title')?.textContent;
await showImageResources({ id: 4344, meta: { prompt: 'a pier at noon',
                                             civitaiResources: [{ type: 'lora', modelVersionId: 6101 }] } }, null);
await waitFor('the second dialog\'s row', () => (panel()?.querySelector('[data-res-name="6101"]')?.textContent || '').includes('v7'));
check('another dialog naming the same version has its names, not asked again', thinName(6101), 'Thin Model');
document.querySelector('#mm_meta_modal')?.close();

// A row rebuilt once a hash lookup answers keeps its names too.
server.missing[6102] = { model_id: 611, name: 'Beside A Hash', version_name: 'v3', file_type: 'LORA' };
resolver.answers = { ...resolver.answers, eeee111122: { version_id: 6103, name: 'Hashed', version_name: 'v1', model_type: 'LORA' } };
await showImageResources({ id: 4345, meta: { prompt: 'a dune at dusk',
                                             civitaiResources: [{ type: 'lora', modelVersionId: 6102 }],
                                             resources: [{ type: 'lora', name: 'hashed_style', hash: 'eeee111122' }] } }, null);
await waitFor('both rows', () => !!panel()?.querySelector('[data-res-name="6103"]')
                                 && (panel()?.querySelector('[data-res-name="6102"]')?.textContent || '').includes('v3'));
check('a row beside one named by its hash keeps its names once the hash answers', thinName(6102), 'Beside A Hash');
document.querySelector('#mm_meta_modal')?.close();

// A name the image gives is never replaced by the server's.
server.missing[6104] = { model_id: 612, name: 'Server Name', version_name: 'v9', file_type: 'LORA' };
await showImageResources({ id: 4346, meta: { prompt: 'a reef at dawn', civitaiResources: [
    { type: 'lora', modelVersionId: 6104, name: 'Its Own Name', modelVersionName: 'own' }] } }, null);
await waitFor('the named row', () => !!panel()?.querySelector('[data-res-name="6104"]'));
await new Promise((resolve) => setTimeout(resolve, 200));
check('a resource the image names keeps its own names',
      [thinName(6104), (panel()?.querySelector('[data-res-name="6104"]')?.textContent || '').includes('own'),
       (panel()?.querySelector('[data-res-name="6104"]')?.textContent || '').includes('v9')],
      ['Its Own Name', true, false]);
document.querySelector('#mm_meta_modal')?.close();

// ------------- the gallery's own model, where the image's data does not name it (#479's follow-up)
// Send in a gallery sets up the gallery's model whatever the image lists; the list showed only what
// the image's data named, so a model Send used was missing from it. The Model Manager's gallery
// here is a LoRA's: version 5001 of model 4001, the library row's `id` being the version's.
const GALLERY_FACT = ['muted', 'The image\'s data does not name this model; the image is in its gallery.'];
const rowOf = (id) => panel()?.querySelector(`[data-res-name="${id}"]`)?.closest('.mm-res-row');
const marked = (id) => rowFacts(rowOf(id)).some(([kind, text]) => kind === GALLERY_FACT[0] && text === GALLERY_FACT[1]);
const cardLabel = () => {
    window.dispatchEvent(new window.Event('mm-resource-hashes'));
    return document.querySelector('[data-resources-index="0"]')?.textContent.trim();
};
const kept479 = { civitai: IMAGE.meta.civitaiResources, resources: IMAGE.meta.resources };
document.querySelector('#mm_meta_modal')?.close();
IMAGE.meta.civitaiResources = [{ type: 'Checkpoint', name: 'Anime Base', modelVersionId: 8800 },
                               { type: 'LORA', name: 'Sci-fi Environments', modelVersionId: 6001 }];
IMAGE.meta.resources = [];
await act('modelManager.showResources', { index: 0 });
await waitFor('the dialog of an image not naming the gallery', () => !!rowOf(5001));
check('3. a LoRA\'s gallery, the image naming a checkpoint and another LoRA: this LoRA added, first under Other resources',
      [heads(), names('.mm-res-row')], [['Checkpoint', 'Other resources 2'], ['Anime Base', 'A Model', 'Sci-fi Environments']]);
check('    marked as the gallery\'s, the image\'s own rows not',
      [marked(5001), marked(8800), marked(6001)], [true, false, false]);
check('    its model id the model\'s, not the library row\'s `id` (the version\'s)',
      rowOf(5001)?.querySelector('.mm-res-view')?.dataset.modelId, '4001');
check('    and the card\'s Resources button counts it', cardLabel(), 'Resources (3)');
document.querySelector('#mm_meta_modal')?.close();
act('modelManager.sendImageAs', { index: 0 });
await waitFor('Send as…\'s dialog', () => !!rowOf(5001) && !!panel()?.querySelector('[data-action="resources.chooseTick"]'));
check('    its Send as…: the same rows, this LoRA marked', [names('.mm-res-row'), marked(5001)],
      [['Anime Base', 'A Model', 'Sci-fi Environments'], true]);
document.querySelector('#mm_meta_modal')?.close();
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

// The image names the gallery's version: no second row, no mark, the count unchanged (#479's case).
IMAGE.meta.civitaiResources = [{ type: 'LORA', name: 'A Model', modelVersionId: '5001' },
                               { type: 'LORA', name: 'Sci-fi Environments', modelVersionId: 6001 }];
await act('modelManager.showResources', { index: 0 });
await waitFor('the dialog of an image naming it as text', () => !!rowOf(6001));
check('4. the gallery\'s version named by the image, its id as text: one row, first, unmarked, counted once',
      [names('.mm-res-row'), marked(5001), cardLabel()], [['A Model', 'Sci-fi Environments'], false, 'Resources (2)']);
document.querySelector('#mm_meta_modal')?.close();

// Named by a hash: while the lookup is held the added row stands in, then the hash's row takes its place.
IMAGE.meta.civitaiResources = [{ type: 'LORA', name: 'Sci-fi Environments', modelVersionId: 6001 }];
IMAGE.meta.resources = [{ type: 'lora', name: 'a_model_v1', hash: 'aaaa500100' }];
resolver.answers = { ...resolver.answers, aaaa500100: { version_id: 5001, name: 'A Model', version_name: 'v1', model_type: 'LORA' } };
let letGalleryHashGo;
resolver.hold = new Promise((resolve) => { letGalleryHashGo = resolve; });
const heldOpen = act('modelManager.showResources', { index: 0 });
await waitFor('the dialog, its hash held', () => !!rowOf(6001));
check('5. a hash still being looked up: the added row meanwhile, marked, the button a floor',
      [names('.mm-res-row'), marked(5001), cardLabel()], [['A Model', 'Sci-fi Environments'], true, 'Resources (2+)']);
letGalleryHashGo();
resolver.hold = null;
await heldOpen;
await waitFor('the hash answered', () => !panel()?.textContent.includes('Looking up'));
check('    once it answers with the gallery\'s version: its row, unmarked, never two, the button exact',
      [names('.mm-res-row'), panel()?.querySelectorAll('[data-res-name="5001"]').length, marked(5001), cardLabel()],
      [['A Model', 'Sci-fi Environments'], 1, false, 'Resources (2)']);
document.querySelector('#mm_meta_modal')?.close();
check('4. named by that hash, answered: the same, once more opened',
      [await act('modelManager.showResources', { index: 0 }), names('.mm-res-row'), marked(5001)],
      [true, ['A Model', 'Sci-fi Environments'], false]);
document.querySelector('#mm_meta_modal')?.close();

// In rounds, the server answering one hash a request: the added row is drawn between them too.
IMAGE.meta.resources = [{ type: 'lora', name: 'round_one', hash: 'aaaa500201' }, { type: 'lora', name: 'round_two', hash: 'aaaa500202' }];
resolver.answers = { ...resolver.answers,
                     aaaa500201: { version_id: 6201, name: 'Round One', version_name: 'v1', model_type: 'LORA' },
                     aaaa500202: { version_id: 6202, name: 'Round Two', version_name: 'v1', model_type: 'LORA' } };
let letRoundGo;
Object.assign(resolver, { cap: 1, holdFrom: 2, hold: new Promise((resolve) => { letRoundGo = resolve; }) });
resolveCalls.length = 0;
const inRounds = act('modelManager.showResources', { index: 0 });
await waitFor('a round answered, the next held', () => resolveCalls.length === 2 && (rowOf(6201) || rowOf(6202)));
check('5. between two rounds of lookups: the added row drawn, marked',
      [Boolean(rowOf(5001)), marked(5001), panel()?.textContent.includes('Looking up 1 more')], [true, true, true]);
letRoundGo();
Object.assign(resolver, { cap: null, holdFrom: null, hold: null });
await inRounds;
document.querySelector('#mm_meta_modal')?.close();

// A VAE Civitai files as a Checkpoint: the row is the VAE Send treats it as, not a checkpoint.
Object.assign(MODEL, { file_type: 'VAE', model_type: 'Checkpoint' });
await act('modelManager.selectModel', { index: 0 });
await waitFor('the VAE\'s gallery', () => document.querySelectorAll('#mm_images .mm-image-card').length > 0);
IMAGE.meta.civitaiResources = [{ type: 'Checkpoint', name: 'Anime Base', modelVersionId: 8800 },
                               { type: 'LORA', name: 'Sci-fi Environments', modelVersionId: 6001 }];
IMAGE.meta.resources = [];
await act('modelManager.showResources', { index: 0 });
await waitFor('the VAE\'s dialog', () => !!rowOf(5001));
check('6. a gallery of a VAE Civitai files as a Checkpoint: the added row under Other resources, typed VAE',
      [heads(), names('.mm-res-row'), rowOf(5001)?.querySelector('.mm-res-type')?.textContent],
      [['Checkpoint', 'Other resources 2'], ['Anime Base', 'A Model', 'Sci-fi Environments'], 'VAE']);
document.querySelector('#mm_meta_modal')?.close();
delete MODEL.file_type;
MODEL.model_type = 'LORA';
IMAGE.meta.civitaiResources = kept479.civitai;
IMAGE.meta.resources = kept479.resources;

check('every Download cell the dialogs drew held a short state, a button or nothing (#451)', [...longCells], []);
done();
