/**
 * An image's resources - the LoRAs, embeddings and checkpoints its generation
 * data names - and the Resources dialog that lists them (#90): which Civitai
 * versions they are, merged from the two lists the data keeps, whether the
 * library has each, and a Download into it for one it does not. The Model
 * Manager's gallery, your generations and the Civitai Browser open the same
 * dialog, each naming the version its gallery is of (`own`), drawn first
 * among what is not a checkpoint (#479); and the chips under a sent prompt
 * (chips.mjs) use the same lookups and downloads.
 */

// The other shared modules, under the version this one was asked for under -
// the copy the tabs loaded. A plain import would be another URL, and another
// copy of it, with state of its own.
// One ask a page for each module: WebKit before Safari 27 resolves a second
// import() of a module still at its top-level awaits before it has finished,
// and its exports are read before they exist (#465). A failed ask is dropped,
// so the next one goes to the browser again, as before.
const shared = (name) => {
    const url = new URL(`./${name}${new URL(import.meta.url).search}`, import.meta.url).href;
    const asked = (globalThis.__mmModules ||= new Map());
    if (!asked.has(url)) {
        asked.set(url, import(url).catch((error) => { asked.delete(url); throw error; }));
    }
    return asked.get(url);
};
const { TIMING, apiCall, escapeHtml, dataAttributes, formatBytes, formatDay, formatNumber, safeId, safeUrl, withStandIn } = await shared('core.mjs');
const { ON_ITS_WAY, downloadControl, downloads, downloadState, onItsWay, whenDownloading } = await shared('downloads.mjs');
const { openMetaModal, closeMetaModal, closeViewer } = await shared('viewer.mjs');
const { available, linkTo, open, showing } = await shared('loading.mjs');
const { familyName, fetchUiOptions } = await shared('ui_options.mjs');
const { afterRefreshes, refreshWebUiModelLists } = await shared('forge.mjs');
const { USUAL_NAMES, askRuns, dropAsk, newAsk, runsHtml, shownValue } = await shared('several_runs.mjs');

// ------------------------------------------- an image's resources, looked up
// Which Civitai versions an image's resource hashes are, and the downloads of
// them under way - the chips' and the Model Manager's Resources dialog's.

/**
 * Turn resource hashes into Civitai versions, a round at a time.
 *
 * The server asks Civitai about a bounded number per request and hands the
 * rest back as `deferred`, so a big image is resolved over several requests
 * instead of one that runs for minutes. onRound is called after each round
 * that leaves work outstanding, so the panel can show what is known so far.
 *
 * Returns every answer the server gave: hash -> { version_id, ... }, where a
 * null version_id means Civitai does not know that hash. A hash missing from
 * the result was never answered - its lookup failed.
 */
export async function resolveResourceHashes(hashes, onRound) {
    const resolved = {};
    let pending = hashes;

    while (pending.length) {
        let data;
        try {
            const response = await fetch('/model-manager/resolve-hashes', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: 'hashes=' + encodeURIComponent(pending.join(',')),
            });
            data = await response.json();
        } catch (e) {
            console.warn('[ModelManager] Could not resolve resource hashes:', e);
            break;
        }
        if (!data.success) break;

        Object.assign(resolved, data.resolved || {});
        const deferred = data.deferred || [];
        // A round that gets nowhere would loop for ever; stop instead.
        if (deferred.length >= pending.length) break;
        pending = deferred;
        if (pending.length && onRound) onRound(resolved, pending.length);
    }

    return resolved;
}

// Every hash answer this page has seen: hash -> { version_id, ... }, as
// resolveResourceHashes() returns them. The answers are the server's too -
// it keeps them - so this only saves asking again within a page load.
export const knownHashes = {};

/** An image's legacy resource hashes, lower-cased and each once - those kept apart from their names too. */
export function imageResourceHashes(img) {
    const meta = img.meta || {};
    const legacy = meta.resources || [];
    return [...new Set(legacy.map((r) => String(r.hash || resourceHash(meta, r) || '').toLowerCase()).filter(Boolean))];
}

// What Forge loads through <lora:...>, by the file's own type or Civitai's.
const LORA_TYPES = new Set(['lora', 'locon', 'loha', 'lokr', 'dora', 'lycoris', 'lycoris full']);
const EMBEDDING_TYPES = new Set(['textualinversion', 'embedding', 'embed']);

/** A resource's kind as Forge loads it: 'lora' through <lora:...>, 'embedding' by its word, else null. */
export function resourceKind(type) {
    const value = String(type || '').toLowerCase();
    if (LORA_TYPES.has(value)) return 'lora';
    if (EMBEDDING_TYPES.has(value)) return 'embedding';
    return null;
}

/**
 * A resource's hash from the image's `hashes`, where its own entry has none:
 * Forge writes {"lora:Ghibli_v6": "58549cc3d3"} there and leaves the
 * resources list without them. Some write the kind in capitals - "LORA:",
 * "EMBED:", 5,561 and 35 keys in one library - so its case is ignored; the
 * name after it has to match as written. The chips and the Resources dialog
 * both read it (#377, R4): read beside the name alone, six of one image's
 * seven LoRAs were drawn again under "not found", each a row above.
 */
export function resourceHash(meta, resource) {
    const hashes = (meta && meta.hashes) || {};
    const kind = resourceKind(resource.type);
    const prefixes = kind === 'lora' ? ['lora', 'lyco'] : kind === 'embedding' ? ['embed'] : [];
    for (const [key, hash] of Object.entries(hashes)) {
        const at = key.indexOf(':');
        if (hash && at > 0 && key.slice(at + 1) === resource.name
            && prefixes.includes(key.slice(0, at).toLowerCase())) return hash;
    }
    return '';
}

// A <lora:...> tag as Forge reads one (modules/extra_networks.py): `lora` in
// lower case - <LORA:...> is no tag - its name to the first : or >, then all
// it holds after the name: its weight first, 1 where it gives none
// (extra_networks_lora.py), then whatever else - a second weight for the
// UNet, a schedule, an extension's own fields (#202).
const LORA_TAG = /<lora:([^:>]+)(?::([^>]*))?>/g;

/**
 * The LoRAs an image's prompts name in a <lora:...> tag: [{ name, weight,
 * written }], once each, the first tag of a name winning. `written` is what
 * the tag holds after its name, as the prompt has it - '' for nothing: a chip
 * and the Resources dialog give the tag back so, never its first number alone
 * (#202). A chip is made for one no resource lists (#179).
 */
export function promptLoras(meta) {
    const found = new Map();
    for (const text of [meta && meta.prompt, meta && meta.negativePrompt]) {
        for (const tag of String(text || '').matchAll(LORA_TAG)) {
            const name = tag[1];
            const written = tag[2] || '';
            const weight = Number.parseFloat(written.split(':')[0]);
            if (!found.has(name.toLowerCase())) {
                found.set(name.toLowerCase(), { name, weight: Number.isFinite(weight) ? weight : 1, written });
            }
        }
    }
    return [...found.values()];
}

/**
 * How the prompt names a legacy resource: an embedding's word; a LoRA's tag
 * as the prompt's own tag of that name has it (`tags`, promptLoras()) - the
 * list can give no weight, or its first number alone (#202) - else with the
 * list's weight.
 */
function promptTag(resource, tags) {
    const name = String(resource.name || '');
    const kind = resourceKind(resource.type);
    if (!name || !kind) return '';
    if (kind === 'embedding') return name;
    const tag = tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (tag) return `<lora:${tag.name}${tag.written ? `:${tag.written}` : ''}>`;
    const weight = resource.weight === undefined || resource.weight === null ? '' : `:${resource.weight}`;
    return `<lora:${name}${weight}>`;
}

// A row's kind as a person reads it: Civitai's types and the infotext's words, one spelling each.
const KIND_NAMES = { lora: 'LoRA', locon: 'LoCon', lycoris: 'LyCORIS', dora: 'DoRA', textualinversion: 'Embedding',
                     embed: 'Embedding', embedding: 'Embedding', checkpoint: 'Checkpoint', model: 'Checkpoint',
                     diffusionmodel: 'Checkpoint', vae: 'VAE', controlnet: 'ControlNet', upscaler: 'Upscaler',
                     hypernetwork: 'Hypernetwork' };
const rowKindName = (type) => KIND_NAMES[String(type || '').toLowerCase()] || String(type || 'Unknown');

// Version id (as the image names it) -> what the downloads list cannot say
// of its download: { modelId, asking, target, versionName, substituted,
// refused, held, announced, warned, batched, ready }. `target` is the version downloaded - another,
// when the image's is gone - `refused` the server's no ({ status, error })
// before the list had it, `held` its answer that the library has a
// substitute already. `batched`: Forge's refreshes for its landing are under
// way; `ready`: they have ended and the list has answered, so its row reads
// Installed, not Setting up... (#504). How it is going is the list's (resourceDownload).
export const resourceDownloads = {};
// The downloads on their way at the downloads list's last look (followResourceDownloads, #206).
let comingBefore = new Set();

/**
 * Where a resource's download stands, for its chip and its row in the
 * dialog: the record's own word where the list has none, else the list's,
 * as a Download button reads it (downloadState) - with the record's
 * versionName and substituted. Null when nothing was asked and nothing of
 * the version is on its way, or the list has forgotten the download: a
 * Download again, as the button. `hash`, the image's file, and `newest`, a
 * deleted version's newest, say which download started elsewhere is this
 * one's (elsewhereDownload): a read can make a record.
 */
export function resourceDownload(versionId, { hash = '', newest = null } = {}) {
    let job = resourceDownloads[versionId];
    // One started elsewhere - the Civitai Browser's Download, say - is followed
    // as a press's own once something draws its version (#206): the chips and
    // the rows read only what a press recorded, and stayed on Download.
    // Looked for again once the file a record follows has failed, been
    // cancelled or been forgotten - a press's record too - and once one made
    // from the list has landed and the library has answered.
    if (!job || (job.elsewhere && job.settled) || lostFile(job)) {
        const made = elsewhereDownload(versionId, hash, newest);
        if (made) job = resourceDownloads[versionId] = made;
        else if (job?.elsewhere && job.settled) return null;
    }
    if (!job) return null;
    if (job.refused) return { ...job, ...job.refused };
    if (job.asking) return { ...job, status: 'starting', percent: 0 };
    if (job.held) return { ...job, status: 'complete', percent: 100 };
    // Followed by its file (#374): the one its press was answered with.
    const state = job.file != null ? downloadState(job.file) : null;
    if (!state) return null;
    // Landed, it is the library's to say whether it is the image's file - another
    // file of its version may have come (#374): never Installed by the record alone.
    if (job.elsewhere && !job.substituted) return { ...job, ...state, ready: false };
    return { ...job, ...state };
}

/** Whether a record's file has failed, been cancelled, or gone from the downloads list: one asked for and answered. */
function lostFile(job) {
    if (job.asking || job.refused || job.held || job.file == null) return false;
    const state = downloadState(job.file);
    return !state || state.status === 'error' || state.status === 'cancelled';
}

/**
 * A record for a download of the version on its way that nothing here asked
 * for, or null (#206): never for a version the library holds - its row reads
 * Installed while the Browser fetches its other file. A deleted version's
 * newest (`newest`: { versionId, versionName }) is followed as the stand-in
 * its own button would fetch (#205).
 */
function elsewhereDownload(versionId, hash, newest) {
    const list = downloads();
    if (!list || ownHeld({ versionId: Number(versionId), hash })) return null;
    const file = list.comingFile(versionId);
    if (file !== null) return { target: Number(versionId), file, elsewhere: true };
    const standIn = newest?.versionId ? list.comingFile(newest.versionId) : null;
    if (standIn === null) return null;
    return { target: Number(newest.versionId), file: standIn, elsewhere: true, substituted: true,
             versionName: newest.versionName || '' };
}

// What the tabs and the chips are told, as page events: they import this
// module, so it cannot call them. New hash answers relabel each tab's
// Resources buttons; a download's progress redraws the chips, and one in the
// library has them look again.
function announceHashes() {
    window.dispatchEvent(new Event('mm-resource-hashes'));
}

function announceDownloads({ installed = false, landed = null } = {}) {
    window.dispatchEvent(new CustomEvent('mm-resource-downloads', { detail: { installed, landed } }));
}

/**
 * The version a download record fetched in place of `versionId` - the
 * model's newest, the image's being gone from Civitai - with its name: the
 * chips look its file up as the image's (#205). Null where the image's own
 * version came, or nothing was asked in this page.
 */
export function substituteOf(versionId) {
    const job = resourceDownloads[versionId];
    return job && job.substituted && !job.refused && job.target
        ? { versionId: job.target, versionName: job.versionName || '' } : null;
}

/**
 * Gather an image's resources into one list, without guessing.
 *
 * The generation data names them twice. Civitai's own list carries
 * modelVersionId; the legacy infotext list carries an AutoV2 hash and the
 * filename whoever generated the image had on disk. The two share no key, so
 * the hashes are resolved into version ids and the lists merged on that -
 * never on name similarity, which does not survive contact with real data:
 * "stablydiffuseds_26" is "StablyDiffused's Aesthetic Mix".
 *
 * The model whose gallery the image is in is one of them, whatever its type:
 * left out as saying nothing, the list was short of a LoRA the image used,
 * opened from that LoRA's own gallery (#479).
 *
 * `finished` says whether every hash has had its answer. Until then a hash
 * with no answer yet is still being looked up, and is left out rather than
 * listed as unknown.
 *
 * Returns { known, unknown, checkpointAside }: resources with a Civitai version
 * behind them, and the rest - a filename with no hash, a hash Civitai does not
 * know, or one that could not be checked. Those are shown as they are rather
 * than guessed at. `checkpointAside`: the image's checkpoint's hash has had no
 * answer yet.
 */
export function mergeImageResources(img, resolved, finished) {
    const meta = img.meta || {};
    const civitai = meta.civitaiResources || [];
    const legacy = meta.resources || [];
    // A LoRA tagged in both prompts: the negative prompt's tag, as its chip
    // goes back into the negative prompt (#202).
    const tags = [...promptLoras({ prompt: meta.negativePrompt }), ...promptLoras({ prompt: meta.prompt })];

    const byVersion = new Map();
    // Whether a checkpoint's hash has no answer yet: the dialog draws no row for it as text
    // (withNamedCheckpoint) - the row said "named only by its name" for a checkpoint it knew.
    let checkpointAside = false;
    for (const resource of civitai) {
        const versionId = resource.modelVersionId;
        if (!versionId || byVersion.has(versionId)) continue;
        byVersion.set(versionId, {
            versionId,
            modelId: resource.modelId || null,
            type: resource.type || 'Unknown',
            name: resource.name || 'Unknown',
            versionName: resource.modelVersionName || '',
        });
    }

    const unknown = [];
    const seenUnknown = new Set();
    for (const resource of legacy) {
        const hash = String(resource.hash || resourceHash(meta, resource) || '').toLowerCase();
        const answered = hash && Object.prototype.hasOwnProperty.call(resolved, hash);
        const match = answered ? resolved[hash] : null;

        if (match && match.version_id) {
            if (byVersion.has(match.version_id)) {   // Civitai named it already: its row takes the prompt's tag
                const row = byVersion.get(match.version_id);
                if (!row.tag) row.tag = promptTag(resource, tags);
                continue;
            }
            byVersion.set(match.version_id, {
                versionId: match.version_id,
                modelId: match.model_id || null,
                type: match.model_type || resource.type || 'Unknown',
                name: match.name || resource.name || 'Unknown',
                versionName: match.version_name || '',
                // The file it names, not only its version: a version can hold
                // an fp16 and an fp32 file, and only one made the image (#233).
                hash,
                tag: promptTag(resource, tags),
            });
            continue;
        }

        // Asked about, but its answer has not come back yet.
        if (hash && !answered && !finished) {
            if (isCheckpoint(resource.type)) checkpointAside = true;
            continue;
        }

        // No hash, or Civitai has never heard of it, or the lookup failed.
        // Nothing more can be done with these, so they are shown rather than
        // dropped - deduplicated only where they are exactly the same thing.
        const key = hash || ((resource.type || '') + ':' + (resource.name || ''));
        if (seenUnknown.has(key)) continue;
        seenUnknown.add(key);
        unknown.push({
            type: resource.type || 'Unknown',
            name: resource.name || 'Unknown',
            hash: hash || null,
            tag: promptTag(resource, tags),
            reason: !hash ? 'No hash recorded'
                : answered ? 'Not on Civitai'
                : 'Could not be checked',
        });
    }

    return { known: [...byVersion.values()], unknown, checkpointAside };
}

// Which resources panel is current. A slow one - many hashes, no API key -
// must not paint over one opened after it, and it now repaints each round.
let resourcesRequest = 0;

/**
 * What an image's Resources button says, or '' for no button.
 *
 * The count is the panel's own - mergeImageResources() over the hashes
 * answered so far - so the button and the list it opens agree: duplicates
 * counted once. It used to add the two lists up raw, and said 5 over a
 * panel of 2, or appeared over an empty one.
 *
 * A hash nobody has looked up yet may turn out to be another resource or a
 * duplicate, so while any is outstanding the count is a floor: "Resources
 * (2+)", or just "Resources" with none known yet. Opening the panel looks
 * them up, and the button becomes exact.
 *
 * `gallery`: the gallery's own model as a row (withGalleryRow), counted where
 * the image's data does not name it - for an image that names some resource:
 * one naming none still has no button.
 */
export function resourceButtonLabel(img, gallery = null) {
    const meta = img.meta || {};
    if (!(meta.civitaiResources || []).length && !(meta.resources || []).length) return '';

    const pending = imageResourceHashes(img)
        .some(hash => !Object.prototype.hasOwnProperty.call(knownHashes, hash));
    // The gallery's own model, where the image's data does not name it, as the dialog lists it.
    const { known, unknown } = withGalleryRow(mergeImageResources(img, knownHashes, false), gallery);
    const count = known.length + unknown.length;

    if (pending) return count ? `Resources (${count}+)` : 'Resources';
    return count ? `Resources (${count})` : '';
}

/**
 * Resources as an item of a tile's ⋯ menu (#362): labelled as the viewer's
 * button, opening the same dialog. Where the viewer draws no button, greyed,
 * saying why - a press that would do nothing. `own`: the gallery's version;
 * `gallery`, its model as a row (withGalleryRow).
 */
export function resourcesMenuItem(img, own, { leaving = null, send = null, gallery = null } = {}) {
    const label = resourceButtonLabel(img, gallery);
    // `send`: the Send line's, made when pressed (send.mjs resourcesSendLine, #377).
    if (label) return { label, run: () => showImageResources(img, own, { leaving, send: send?.() || null, gallery }) };
    return { label: 'Resources', disabled: true, title: 'This image\'s data names no resources' };
}

/**
 * Learn what the server already knows about these images' hashes, in one
 * request, and tell the tabs, which relabel their buttons with it. Nothing is
 * asked of Civitai: that happens only when a panel is opened.
 */
export async function learnResourceHashes(images) {
    const unknown = [...new Set(images.flatMap(imageResourceHashes))]
        .filter(hash => !Object.prototype.hasOwnProperty.call(knownHashes, hash));
    if (!unknown.length) return;
    try {
        const response = await fetch('/model-manager/resolve-hashes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'hashes=' + encodeURIComponent(unknown.join(',')) + '&local_only=true',
        });
        const data = await response.json();
        if (!data.success) return;
        Object.assign(knownHashes, data.resolved || {});
        announceHashes();
    } catch (e) {
        console.warn('[ModelManager] Could not read known resource hashes:', e);
    }
}

// What the open dialog says above its list, if anything: why a send opened it.
let resourcesNote = '';

// What the opener does before CB or MM takes the page to another tab: note its
// Previous Position (#250, #260, #268). Replaced with each dialog.
let resourcesLeaving = null;
// The version whose gallery the dialog was opened from, if any: drawn first among the others (#479).
let resourcesOwn = null;

// The dialog's Send line (#377), handed by Send (send.mjs) to every dialog
// but the Civitai Browser's: { opened, why, reason, waits, check, run, pick,
// button, list, goesOn, ready }. `opened` says why the dialog is open - a
// send that `stop`ped for its checkpoint, one that asked to `choose` (the
// tab's box, Send as…), or the `resources` button. `run()` sends with the
// image's own checkpoint, `pick(name, model)` with one picked in the list, by
// Forge's name. `reason` says why the image's own waits - `missing`,
// `not_listed`... - and `why` in words, from `waits`; `check()` asks the
// server again, resolving to '' once it can be loaded; no `check`: nothing
// the dialog offers can help. `gaveUp`: the dialog stopped asking. `goesOn`:
// a send into img2img, which goes with the loaded checkpoint (#299).
// `choosing`: the box ticked; `chosen`: the name picked; `touched`: the box
// pressed, which nothing then changes. `usualSource`: what send/usual is
// asked with for a pick (#378); `usualAnswers`: its answer per name, kept
// while the dialog is open; `usual`: its tick, as the setting says at each
// pick (`usualOn`, read as the dialog opens); `usualPressed`: the tick
// pressed for this pick. `picksSet`: the ticks set in the dialog, after which
// no answer of the list picks for the person (#417). With several ticked, what
// each runs with, as it is asked (several_runs.mjs, askRuns), and the first
// ticked it was asked against (`askedFirst`, #407). `among`: the names ticked
// among several, whose usual settings a Send of one alone waits for.
let resourcesSend = null;
// The dialog's resources, as last drawn: Send's line finds the checkpoint's row in them.
let resourcesRows = [];
// What it drew with no Civitai version, and whether a checkpoint's hash had no answer yet:
// the Resources button's box reads a checkpoint Civitai does not know from them.
let resourcesUnresolved = [];
let checkpointPending = false;
// Send's bar as last drawn, so a redraw that would change nothing writes nothing.
let drawnSendBar = '';
// Download all as last drawn, the same way (#222); and how many of the image's hashes the dialog
// still waits on, as its last draw said: a round can add rows, so Download all waits for none.
let drawnDownloadAll = '';
let resourcesPending = 0;
// Whether the library has said which of this dialog's resources it holds:
// the Resources button's box waits on it (startBox).
let installedAsked = false;
// The versions the library has answered for in this dialog: the line at the top waits for every
// row's, as rows a hash round adds are drawn before they are asked about (#451).
const answeredVersions = new Set();
// The deleted versions asked about again in the dialog showing (#402): once a dialog, though it asks
// twice for an image with hashes.
const reaskedVersions = new Set();

/**
 * The Resources dialog for an image - a Civitai image, or one of your own.
 * `own`: the version whose gallery it was opened from, or null.
 * `note`, if given, is said at the top: a send stopped for a checkpoint the
 * library lacks opens it, to download it there (#134). `send` adds the Send
 * line at the bottom (#377): a box that shows your checkpoints to pick from,
 * and Send. `recheck` asks at once whether the image's own can be loaded,
 * as a download landing does. `leaving`, if given, is called as CB or MM leaves
 * for another tab: the opener notes its place. `gallery`: the
 * gallery's own model as a row, listed where the image's data does not name
 * it (withGalleryRow) - by the tabs whose Send uses that model.
 *
 * @returns {Promise<boolean>} whether there was anything to show
 */
export async function showImageResources(img, own, { note = '', send = null, recheck = false,
                                                         leaving = null, gallery = null } = {}) {
    if (!img || !img.meta) return false;

    const civitai = img.meta.civitaiResources || [];
    const legacy = img.meta.resources || [];
    // A send opens it whatever the image lists: its Send line is the way on (#377).
    if (civitai.length === 0 && legacy.length === 0 && !send) return false;

    resourcesNote = note;
    installedAsked = false;
    answeredVersions.clear();
    reaskedVersions.clear();
    resourcesSend = send ? startSendLine(send) : null;
    resourcesLeaving = leaving;
    resourcesOwn = own ?? null;
    const request = ++resourcesRequest;
    const stillWanted = () => request === resourcesRequest
        && !!document.querySelector('.mm-resources-modal');

    // Up straight away, with whatever needs no lookup, because an uncached
    // hash takes a moment and a dialog that opens late reads as a dead button.
    const hashes = imageResourceHashes(img);
    const first = withGalleryRow(withNamedCheckpoint(img, mergeImageResources(img, knownHashes, !hashes.length)), gallery);
    renderResourcesModal(first, hashes.length);
    checkInstalledResources(first.known, first.unknown);
    askCivitaiModels(first.known);
    if (recheck) recheckSend();
    if (!hashes.length) {
        askPickList();
        return true;
    }

    const resolved = await resolveResourceHashes(hashes, (partial, remaining) => {
        Object.assign(knownHashes, partial);
        announceHashes();
        if (stillWanted()) {
            renderResourcesModal(withGalleryRow(withNamedCheckpoint(img, mergeImageResources(img, partial, false)), gallery),
                                 remaining);
        }
    });
    Object.assign(knownHashes, resolved);
    announceHashes();

    if (stillWanted()) {
        const merged = withGalleryRow(withNamedCheckpoint(img, mergeImageResources(img, resolved, true)), gallery);
        renderResourcesModal(merged, 0);
        checkInstalledResources(merged.known, merged.unknown);
        askCivitaiModels(merged.known);
        askPickList();
    }
    return true;
}

/**
 * A resource's type, read as a checkpoint's: Civitai's "Checkpoint", the infotext's "model", and
 * "diffusionmodel", which Civitai's own generator writes for the checkpoint of some newer models
 * (#480). Send's reading takes it too, and the server's `CHECKPOINT_TYPES` (comfy_graph.py) holds
 * the same three: page_constants_test fails when the two differ.
 */
export const isCheckpoint = (type) => /^(checkpoint|model|diffusionmodel)$/i.test(String(type || ''));

/**
 * The dialog's rows, with one for a checkpoint the image names only as text
 * (`Model`, #377 case 1) where no row, found or not, is a checkpoint already:
 * it drew none, and the stop pointed at nothing. Drawn by the dialog alone -
 * not in mergeImageResources, which each tile's Resources button counts.
 */
function withNamedCheckpoint(img, resources) {
    const name = String(img?.meta?.Model || '').trim();
    // Not while its hash is still being looked up: the row said "named only by its name" for a
    // checkpoint it knew - in a checkpoint's own gallery, where that version was then left out.
    if (!name || resources.checkpointAside
        || [...resources.known, ...resources.unknown].some((r) => isCheckpoint(r.type))) return resources;
    return { known: resources.known,
             unknown: [...resources.unknown, { type: 'Checkpoint', name, reason: 'Named only by its name' }] };
}

/**
 * The rows, with the gallery's own model where no row the image's data gives
 * has its version (#479's follow-up): Send uses that model in a gallery whose
 * Send sets it up, and the list left it out. `gallery`: { versionId, modelId,
 * name, versionName, type }, built by the tab that knows its shapes; null for
 * none. Marked `fromGallery`. Compared as numbers, as the order's `isOwn`
 * compares: an image can name its version as text. A hash still being looked
 * up may turn out to be it: the row the data names then takes its place.
 */
function withGalleryRow(resources, gallery) {
    const id = Number(gallery?.versionId);
    if (!id || resources.known.some((r) => Number(r.versionId) === id)) return resources;
    return { ...resources,
             known: [...resources.known, { versionId: id, modelId: gallery.modelId ?? null, type: gallery.type || 'Unknown',
                                           name: gallery.name || 'Unknown', versionName: gallery.versionName || '',
                                           fromGallery: true }] };
}

/**
 * The rows the image's data gives, as Send's line reads them: never the gallery's added row, which
 * the image does not name - read as the image's checkpoint, a pick of another version of the
 * gallery's model would be sent as the image's model's (`pick_kind`).
 */
const imageRows = () => resourcesRows.filter((r) => !r.fromGallery);

/** The image's checkpoint row, as Send's line reads it: the first checkpoint row the image's data gives. */
const imageCheckpointRow = () => imageRows().find((r) => isCheckpoint(r.type));

/**
 * The Send line's state as a dialog opens: the box ticked when the dialog
 * was opened to send - a stop, the tab's box, Send as… - and, opened with the
 * Resources button, as the checkpoint's row and the setting say once known
 * (startBox).
 */
function startSendLine(send) {
    // Opened with the Resources button, `ready` stays unknown until the library has said (startBox).
    const line = { ...send, ready: send.opened === 'resources' ? undefined : send.ready ?? false,
                   choosing: send.opened !== 'resources',
                   chosen: null, touched: false, pickList: null, usualAnswers: new Map(), ...newAsk(), askedFirst: null, among: new Set(),
                   usualOn: true, usual: true, usualPressed: false };
    // The settings asked afresh as the dialog opens: Forge's Settings page
    // does not refresh the page's copy (#377).
    fetchUiOptions().then((data) => {
        startSeveral(line, data);
        line.usualOn = data?.usual_settings !== false;
        // Picked before the answer came, the tick unpressed: it starts as the setting says.
        if (line.chosen && !line.usualPressed && line.usual !== line.usualOn && resourcesSend === line) {
            line.usual = line.usualOn;
            redrawUsual();
        }
        if (send.opened !== 'resources') return;
        line.settingOn = data?.choose_checkpoint === true;
        startBox(line);
    });
    return line;
}

// The Send line's Select several, as last pressed in this page: null until
// pressed, then it lasts until the page is reloaded, the setting starting it
// again after.
let severalPressed = null;

/**
 * The Send line's Select several (#400): drawn beside Choose the checkpoint to
 * send with for a send into txt2img alone, and greyed, saying why, while the
 * Queue is off or was turned on since the WebUI started - its button is made
 * only as the WebUI starts. Ticked, the list ticks several checkpoints. It
 * starts as last pressed in this page; else as the setting Queue a generation
 * with several checkpoints says - nested under Choose the checkpoint at every
 * Send, which does nothing while that is off.
 */
function startSeveral(line, data) {
    const queue = data?.tabs?.queue;
    const queueOn = data?.queue_enabled !== false && queue?.on !== false;
    line.severalBox = line.tab === 'txt2img';
    line.severalWhy = !line.severalBox || (queueOn && queue?.built === true) ? ''
        : !queueOn ? 'Turn the Queue on to tick several checkpoints here and queue them.'
            : 'Restart the WebUI to tick several checkpoints here: the Queue was turned on since it started.';
    const setting = data?.queue_several === true && data?.choose_checkpoint === true;
    setSeveral(line, line.severalBox && !line.severalWhy && (severalPressed ?? setting));
    if (resourcesSend === line && line.severalBox) redrawSendBar();
}

/**
 * The list as Select several says: tick boxes, the one picked ticked; or round
 * buttons again, the first ticked the one picked.
 */
function setSeveral(line, on) {
    line.several = on;
    if (on) {
        line.ticked = line.chosen ? [line.chosen] : [];
        // The first tick is Send's, the rest a queued run's.
        line.loads = 'Send or a queued run';
    } else {
        delete line.ticked;
        delete line.loads;
    }
}

/**
 * The Resources button's dialog's box: unticked while the image's checkpoint
 * row says Installed - the dialog's own answer, a database read, so opening
 * it runs no send plan - ticked when it does not, or with the setting on. A
 * box the person pressed stays as they left it.
 */
function startBox(line = resourcesSend) {
    if (!line || line !== resourcesSend || line.opened !== 'resources') return;
    const installed = checkpointInstalled();
    // Whether its unticked Send can go follows the row, a download landing too.
    if (installed !== null) line.ready = installed;
    if (line.touched || (installed === null && !line.settingOn)) {
        redrawSendBar();
        return;
    }
    const choosing = Boolean(line.settingOn) || installed === false;
    if (choosing !== line.choosing) {
        line.choosing = choosing;
        if (choosing) askPickList();
    }
    redrawSendBar();
}

/**
 * Whether the library holds the image's own checkpoint; null before the library has answered. A
 * stand-in - the newest of a deleted version, held or downloaded in its place - is not it (#402):
 * its row reads Installed or Downloaded, and Send "as made" would name the deleted version again.
 */
function checkpointInstalled() {
    // A checkpoint's gallery sends its own file.
    if (resourcesSend?.galleryOwn) return true;
    const row = imageCheckpointRow();
    if (!row) {
        // Its hash not answered yet, it may still turn out a found row.
        if (!installedAsked || checkpointPending) return null;
        // One Civitai does not know - a merge of your own - is installed where the library holds its hash.
        const unknown = resourcesUnresolved.find((r) => isCheckpoint(r.type) && r.hash);
        return Boolean(unknown && installedResourceHashes.has(unknown.hash));
    }
    if (!installedAsked) return null;
    return heldAsItself(row);
}

/**
 * The dialog (#377, R4, option F of its POC): a row in two lines, as the list of your
 * checkpoints - the name, which opens the model as View did, and the version; under them the
 * kind, a checkpoint's family and base model, the prompt's tag and the row's notes - its Download at
 * the right. The image's checkpoint first, then the model whose gallery this is (#479), then the rest
 * in the image's order; what has no Civitai version greyed in the same list. The Send line at the
 * dialog's foot, outside what scrolls: 17 rows of one image put it at the bottom edge of a 1080 px
 * screen, the list below the fold.
 */
function renderResourcesModal(resources, pending = 0) {
    resourcesRows = resources.known;
    resourcesUnresolved = resources.unknown;
    checkpointPending = Boolean(resources.checkpointAside);
    resourcesPending = pending;
    const knownRow = (resource) => `
            <div class="mm-res-row">
                <div class="mm-res-name" data-res-name="${safeId(resource.versionId)}">${resourceNameHtml(resource)}</div>
                <div class="mm-res-actions" data-res-download="${safeId(resource.versionId)}">${resourceDownloadCell(resource)}</div>
                <div class="mm-res-open" data-res-open="${safeId(resource.versionId)}">${openButtons(resource)}</div>
            </div>`;
    const unknownRow = (resource) => `
            <div class="mm-res-row mm-res-unresolved">
                <div class="mm-res-name"><div class="mm-res-line"><span class="mm-res-title">${escapeHtml(resource.name)}</span></div>
                    <div class="mm-res-sub"><span class="mm-res-type">${escapeHtml(rowKindName(resource.type))}</span>${
                        resource.tag ? ` · <code class="mm-res-tag">${escapeHtml(resource.tag)}</code>` : ''}</div>
                    <div class="mm-res-status">${resourceStatusHtml({ rowFact: { kind: 'muted', text: resource.reason } })}</div></div>
                <div class="mm-res-actions"></div>
                <div class="mm-res-open"></div>
            </div>`;
    // The gallery's added checkpoint row after every checkpoint the image gives, found or not.
    const checkpoints = [...resources.known.filter((r) => isCheckpoint(r.type) && !r.fromGallery).map(knownRow),
                         ...resources.unknown.filter((r) => isCheckpoint(r.type)).map(unknownRow),
                         ...resources.known.filter((r) => isCheckpoint(r.type) && r.fromGallery).map(knownRow)];
    // An image can name its version as text: compared as numbers.
    const isOwn = (r) => resourcesOwn !== null && Number(r.versionId) === Number(resourcesOwn);
    const rest = resources.known.filter((r) => !isCheckpoint(r.type));
    const others = [...[...rest.filter(isOwn), ...rest.filter((r) => !isOwn(r))].map(knownRow),
                    ...resources.unknown.filter((r) => !isCheckpoint(r.type)).map(unknownRow)];
    const head = (title, count) => `<div class="mm-res-head">${escapeHtml(title)}${
        count ? ` <span class="mm-res-count">${count}</span>` : ''}</div>`;
    const rows = checkpoints.length && others.length
        ? head('Checkpoint') + checkpoints.join('') + head('Other resources', others.length) + others.join('')
        : [...checkpoints, ...others].join('');

    // Still asking: say how many are left rather than claim there is nothing.
    const stillLooking = pending > 0
        ? `<div class="mm-res-loading">Looking up ${pending} more on Civitai...</div>`
        : '';

    const nothingKnown = pending === 0 && resources.known.length === 0
        ? '<div class="mm-res-loading">Nothing here has a Civitai model behind it.</div>'
        : '';

    drawnSendBar = sendAgainButton();
    drawnDownloadAll = downloadAllHtml();
    const modalHtml = `
        <dialog class="mm-window" id="mm_meta_modal">
            <div class="mm-modal mm-resources-modal">
                <div class="mm-modal-header">
                    <h3>Resources</h3>
                    <div class="mm-res-all" data-res-download-all>${drawnDownloadAll}</div>
                    <button class="mm-modal-close">&times;</button>
                </div>
                <div class="mm-modal-body">
                    ${resourcesNote ? `<div class="mm-banner"><span class="mm-banner-icon">!</span>`
                        + `<span data-res-note>${escapeHtml(resourcesNote)}</span></div>` : ''}
                    <div data-res-downloads-off>${downloadsOffHtml()}</div>
                    <div class="mm-resources-list">${rows}${stillLooking}${nothingKnown}</div>
                </div>
                ${drawnSendBar ? `<div class="mm-modal-footer mm-resources-foot">${drawnSendBar}</div>` : ''}
            </div>
        </dialog>
    `;

    openMetaModal(modalHtml);
}

// ------------------------------------------- the Send line, and the list
// The image's own checkpoint, or one of yours picked from a list (#377, R4:
// option A of its second POC) - a search, then Suggested, a tab per family
// and All. Every pick is sent one way, by Forge's name for it.

/** The picks that send the image as it was made. */
const AS_MADE = ['this gallery\'s', 'the image\'s own', 'same file'];

/**
 * The Send line: the list once ticked, and under it the box, what Send will
 * do, and Send - disabled, saying why, until there is something to send with -
 * at the dialog's foot, as a dialog's action is.
 */
function sendAgainButton() {
    if (!resourcesSend) return '';
    const line = resourcesSend;
    const box = `<label class="mm-res-choose"><input type="checkbox" data-action="resources.chooseTick"${
        line.choosing ? ' checked' : ''}> Choose the checkpoint to send with</label>${severalBoxHtml(line)}`;
    const own = !line.choosing && (line.ready || line.goesOn);
    const enabled = line.choosing ? Boolean(line.chosen) : own;
    const status = sendLineStatus();
    const text = status.text ? `<span class="mm-res-send-status">${escapeHtml(status.text)}</span>` : '';
    const again = status.again ? '<button type="button" class="mm-btn secondary mm-btn-small" '
                                 + 'data-action="resources.checkAgain">Check again</button>' : '';
    return `<div class="mm-resources-send-wrap">
            ${line.choosing ? `<div class="mm-pick-area">${pickListHtml(line, 'dialog')}`
                              + `<div class="mm-usual" data-usual>${usualHtml()}</div></div>` : ''}
            <div class="mm-dialog-buttons mm-resources-send">${box}${text}${again}
                <button type="button" class="mm-btn primary" data-action="resources.sendAgain"${
                    enabled ? '' : ` disabled title="${escapeHtml((line.choosing ? status.text : line.why) || status.text || '')}"`}>${
                    escapeHtml(line.button || 'Send to txt2img')}</button>
            </div>
        </div>`;
}

/** Select several, beside the box while the list is shown; greyed, saying why, where it cannot tick. */
function severalBoxHtml(line) {
    if (!line.choosing || !line.severalBox) return '';
    const title = line.severalWhy || 'Tick several of your checkpoints, to queue one generation with each in turn.';
    return `<label class="mm-res-choose mm-res-several" title="${escapeHtml(title)}"><input type="checkbox" `
           + `data-action="resources.severalTick"${line.several ? ' checked' : ''}${line.severalWhy ? ' disabled' : ''}>`
           + ' Select several</label>';
}

/** What Send will do, said left of it; with `again`, Check again beside it. */
function sendLineStatus() {
    const line = resourcesSend;
    if (line.choosing) {
        const row = line.chosen && pickRows(line).find((r) => r.name === line.chosen);
        if (!row) return { text: line.ticked ? 'Tick a checkpoint to send with.' : 'Pick a checkpoint to send with.' };
        if (line.ticked?.length > 1) {
            return { text: `Sends with ${pickRowName(row)}, then Generate or Queue for ${line.ticked.length} checkpoints in txt2img `
                           + 'queues them all.' };
        }
        const asMade = (row.why || []).some((why) => AS_MADE.includes(why));
        const usual = line.usual && usualApplies(line.usualAnswers.get(line.chosen)) ? ' With its usual settings.' : '';
        return { text: `Sends with ${pickRowName(row)}. ${asMade ? 'The image comes out as made.'
                                                                  : 'It will not come out exactly as made.'}${usual}` };
    }
    if (line.goesOn && !line.ready) return { text: 'Sends with the checkpoint loaded now.' };
    if (line.opened === 'resources' && !line.check) {
        if (line.ready === undefined) return { text: '' };
        if (line.ready) return { text: 'Sends with the image\'s own checkpoint.' };
        // An image that names no checkpoint (#455): nothing is missing from the library.
        if (line.named === false) return { text: 'This image names no checkpoint: pick one of yours.' };
        // In the library, not there (#418): said so, as its row says it.
        const away = imageRows().filter((r) => isCheckpoint(r.type)).map(rowAway).find(Boolean);
        if (away) {
            return { text: away === 'unseen' ? 'The checkpoint\'s drive or folder is not there now: pick one of yours.'
                                             : 'The checkpoint is no longer on disk: pick one of yours.' };
        }
        // Deleted from Civitai, its newest in the library in its place (#402): said of the newest.
        const stand = imageRows().filter((r) => isCheckpoint(r.type)).map(standIn).find(Boolean);
        if (stand) return { text: standInSendText(stand) };
        // "Download it above" only where a Download is drawn: a checkpoint Civitai does not know has none.
        const offered = imageRows().some((r) => isCheckpoint(r.type)
                                                && resourceDownloadCell(r).includes('data-action="resources.download"'));
        return { text: offered ? 'The checkpoint is not in your library yet: download it above, or pick one of yours.'
                               : 'The checkpoint is not in your library: pick one of yours.' };
    }
    if (line.ready) return { text: '' };
    return sendStatus();
}

/**
 * What the stopped Send waits for, said beside it (#211): its tooltip alone
 * said it, and a checkpoint downloaded here read "Downloaded" on its row
 * while Send stayed grey. Its download, then Forge listing it - and once the
 * dialog has stopped asking, that it still waits, with Check again (`again`).
 */
function sendStatus() {
    const { reason, why, gaveUp } = resourcesSend;
    const checkpoint = imageCheckpointRow();
    const job = checkpoint && rowDownload(checkpoint);
    if (job?.status === 'paused') return { text: 'The checkpoint\'s download is paused: press Resume on its row above.' };
    if (job && ON_ITS_WAY.has(job.status)) return { text: 'Waiting for the checkpoint\'s download to finish…' };
    // Landed, and the check it set off not answered yet: Forge is next. The
    // reason was still the last answer's, and on 7880 the line said "not in
    // your library" for 120 ms beside a row saying Downloaded.
    const landing = job?.status === 'complete' && reason === 'missing' && resourcesSend.checking;
    if (reason === 'not_listed' || landing) {
        return gaveUp ? { text: why, again: true } : { text: 'Waiting for Forge to list the checkpoint…' };
    }
    // In the library, not there (#418): Check again from the start, hidden
    // only while its own press asks. So for a Civitai Browser image whose
    // fetch failed (#458): the next press may go through. One Civitai no
    // longer has, or gave no data for, is said alone.
    if (isAway(reason) || reason === 'image_failed') {
        return { text: why, again: !resourcesSend.checking };
    }
    if (reason === 'missing') {
        const stand = checkpoint && standIn(checkpoint);
        if (stand) return { text: standInSendText(stand) };
        const offered = checkpoint && resourceDownloadCell(checkpoint).includes('data-action="resources.download"');
        if (offered) return { text: `${why.replace(/\.$/, '')}: download it above.` };
        return { text: why, again: gaveUp };
    }
    return { text: why || '' };
}

/** A checkpoint the short way, as its row's first line and Send's line name it: "Anime Mix v12", else its file. */
export function pickRowName(row) {
    return row.model ? [row.model, row.version].filter(Boolean).join(' ') : row.file;
}

// Why a row is suggested, as its second line says it (send.py's SUGGESTED_ORDER).
const WHY_TEXT = {
    'this gallery\'s': 'This gallery\'s', 'the image\'s own': 'The image\'s own', 'same file': 'Same file',
    'same version, other file': 'Same version, other file', 'same name': 'Same file name',
    'same model': 'Same model, other version',
};

// ------------------------------------------- the list, wherever it is drawn
// The list draws from what it is handed - a holder, `{ pickList, chosen }`:
// the server's answer with the search and the family tab shown, and the name
// picked; or, for several picks (#400), `{ pickList, ticked }`, the names
// ticked, a tick box each - never from the open dialog itself. Its markup carries the name it
// was offered under (pickListHtml's data-pick-list), and its radios a group
// of that name, so its search, a tab and a pick act on that list alone. The
// Resources dialog's is one, `dialog`; several mode's Change window draws
// another (#400).

// Each list offered, by its name in the markup: what it is drawn from now, what a pick does there.
const pickLists = new Map();

/**
 * Offer a list by name: `holder()` answers what it is drawn from now -
 * null while there is none - `picked(name, input)` does a pick, and
 * `redrawn()`, if given, follows its rows drawn again. A list of tick boxes
 * gives `setTicked(names)`, which sets every tick at once and does what
 * follows a tick once (#415: Untick all). Answers how to take it back.
 */
export function addPickList(name, { holder, picked, redrawn = null, setTicked = null }) {
    const list = { holder, picked, redrawn, setTicked };
    pickLists.set(name, list);
    return () => {
        if (pickLists.get(name) === list) pickLists.delete(name);
    };
}

/** The list an element is drawn in: its offer, what it is drawn from now, and its element. */
function listOf(element) {
    const root = element?.closest?.('[data-pick-list]');
    const list = root && pickLists.get(root.dataset.pickList);
    const state = list?.holder();
    return state ? { ...list, state, root } : null;
}

/** A list's rows again, in its element: its search box left as it is - its focus and caret too. */
function redrawListBody(root, holder) {
    const body = root?.querySelector('.mm-pick-body');
    if (body && holder?.pickList?.data) body.innerHTML = pickBodyHtml(holder, root.dataset.pickList);
}

/**
 * A list's answer with a row first for each ticked name it does not hold -
 * a checkpoint gone since, or one Forge has renamed since the list was made
 * (#400) - ticked, saying so, so it can be unticked: hidden, it stayed
 * ticked, and the press refused the whole task for it.
 */
export function withUnlisted(data, names) {
    const listed = new Set((data.checkpoints || []).map((c) => c.name));
    const unlisted = names.filter((name) => !listed.has(name))
        .map((name) => ({ name, file: name, family: null, read: true, supported: true, unlisted: true }));
    return { ...data, checkpoints: [...unlisted, ...(data.checkpoints || [])] };
}

/** The tab a list opens on: Suggested first; with none, the image's own family, All where that is not known. */
function firstPickTab(data) {
    const families = new Set((data?.checkpoints || []).map((c) => c.family).filter(Boolean));
    return data?.suggested?.length ? 'suggested' : families.has(data?.family) ? data.family : 'all';
}

/** Every checkpoint of the list's answer, each with why it is suggested, if it is. */
export function pickRows(holder) {
    const data = holder?.pickList?.data;
    if (!data) return [];
    const why = new Map((data.suggested || []).map((s) => [s.name, s.why || []]));
    return (data.checkpoints || []).map((c) => ({ ...c, why: why.get(c.name) || [] }));
}

/** Whether a row can be picked: a family this WebUI has no UI preset for cannot (#377, question 12). */
const pickable = (row) => row.supported || !row.read;

/** Whether a row matches the search: any part of what it says. */
function matches(row, words) {
    if (!words.length) return true;
    const text = [row.model, row.version, row.base_model, row.file, row.name, row.family,
                  row.family ? familyName(row.family) : '', ...(row.why || []).map((why) => WHY_TEXT[why] || why)]
        .join(' ').toLowerCase();
    return words.every((word) => text.includes(word));
}

/**
 * A list's markup, drawn from `holder`, in an element named for the list as
 * offered (addPickList): the search, a tab per family held, then the rows of
 * the tab shown. Drawn under a name nothing offers, its controls do nothing.
 */
export function pickListHtml(holder, name) {
    return `<div class="mm-pick" data-pick-list="${escapeHtml(name)}">${pickListInner(holder, name)}</div>`;
}

/**
 * What the list's element holds: its line - the search and the Sort box, in one wrapper the
 * list's grid places as one cell (#415) - then its body.
 */
function pickListInner(holder, name) {
    const list = holder?.pickList;
    const line = (disabled) => `<div class="mm-pick-line"><input type="search" class="mm-pick-search"
                   placeholder="Search your checkpoints" aria-label="Search your checkpoints"
                   value="${escapeHtml(list?.search || '')}"${disabled ? ' disabled' : ''}>${sortBoxHtml(disabled, list?.data)}${
                   lineButtonsHtml(holder)}</div>`;
    if (!list || list.loading || list.error) {
        // Read or failed, the list takes the room it will take once read - its line, a tab's
        // height, the rows' box - so the dialog does not change height when it comes (#377, R4).
        const text = list?.error || 'Reading your checkpoints…';
        return `${line(true)}<div class="mm-pick-body"><div class="mm-pick-tabs">`
            + '<button type="button" class="mm-pick-tab mm-pick-tab-held" disabled tabindex="-1" aria-hidden="true">'
            + `&nbsp;</button></div><div class="mm-pick-rows"><div class="mm-pick-wait">${escapeHtml(text)}</div></div></div>`;
    }
    return `${line(false)}<div class="mm-pick-body">${pickBodyHtml(holder, name)}</div>`;
}

/**
 * Rows by the name each shows, ignoring case, a number read as one ("v2" before "v12"), Forge's
 * name breaking a tie; a ticked one Forge no longer lists first, to be let go. In Forge's order
 * they moved: Neo gathers the files in a set, whose order changes at every start.
 */
function byShownName(a, b) {
    if (Boolean(a.unlisted) !== Boolean(b.unlisted)) return a.unlisted ? -1 : 1;
    return pickRowName(a).localeCompare(pickRowName(b), undefined, { sensitivity: 'base', numeric: true })
        || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
}

// ------------------------------------------- the Sort box (#415)
// The orders the list's Sort box offers, each with its direction in its name, and how two rows
// compare under it; a tie, and a row with no value, which comes last, go by the name shown. One
// choice for both windows that draw the list, kept in the browser: the box has no setting
// (javascript/AGENTS.md, "A box with a setting starts from it").

const SORT_KEY = 'mm-pick-sort';
// The order chosen in this page when the browser would not keep it - its storage full, or refused:
// followed here all the same. Null while the browser keeps the choice.
let sortThisPage = null;

/** Text, A to Z as the names are - case aside, a number read as one - a row with none last. */
const byText = (value) => (a, b) => {
    const x = value(a) || '';
    const y = value(b) || '';
    if (Boolean(x) !== Boolean(y)) return x ? -1 : 1;
    return x.localeCompare(y, undefined, { sensitivity: 'base', numeric: true });
};

/** The most first, by a number or a date's text - its ISO form orders as its date does - a row with none last. */
const mostFirst = (value) => (a, b) => {
    const x = value(a);
    const y = value(b);
    const none = (v) => v === null || v === undefined || v === '';
    if (none(x) !== none(y)) return none(x) ? 1 : -1;
    if (none(x)) return 0;
    return x < y ? 1 : x > y ? -1 : 0;
};

/** A count on a row: shortened as the grid's are, the exact number in its tooltip; a real 0 is a count. */
const counted = (value, one, many, inFull = many, inFullOne = one) => {
    if (value === null || value === undefined) return null;
    const n = Number(value);
    return { text: `${formatNumber(n)} ${n === 1 ? one : many}`,
             title: `${n.toLocaleString('en-US')} ${n === 1 ? inFullOne : inFull}` };
};

// The values the server sends for these (#415, send.your_checkpoints): `needs` names a flag of
// its answer an order is offered under - your images are counted only while Your generations is on.
// `shown` is what a row says of it, at its second line's end - an order by a value the row does not
// otherwise show looked sorted by nothing; none for a row with no value.
const PICK_SORTS = [
    { id: 'name', label: 'Name, A to Z', compare: () => 0 },
    { id: 'file', label: 'File name, A to Z', compare: byText((row) => row.file) },
    { id: 'base', label: 'Base model, A to Z', compare: byText((row) => row.base_model) },
    { id: 'added', label: 'Newest added first', compare: mostFirst((row) => row.added),
      shown: (row) => (row.added ? { text: `Added ${formatDay(row.added)}` } : null) },
    { id: 'size', label: 'Largest first', compare: mostFirst((row) => row.size),
      shown: (row) => (row.size ? { text: formatBytes(row.size) } : null) },
    { id: 'published', label: 'Newest on Civitai first', compare: mostFirst((row) => row.published),
      shown: (row) => (row.published ? { text: `Published ${formatDay(row.published)}` } : null) },
    { id: 'downloads', label: 'Most downloaded on Civitai', compare: mostFirst((row) => row.downloads),
      shown: (row) => counted(row.downloads, 'download', 'downloads') },
    { id: 'likes', label: 'Most liked on Civitai', compare: mostFirst((row) => row.likes),
      shown: (row) => counted(row.likes, 'like', 'likes') },
    { id: 'pinned', label: 'Pinned first', compare: mostFirst((row) => (row.pinned ? 1 : null)),
      shown: (row) => (row.pinned ? { text: 'Pinned' } : null) },
    { id: 'generated', label: 'Most generated by you', compare: mostFirst((row) => row.generated), needs: 'generations',
      shown: (row) => counted(row.generated, 'image', 'images', 'of your images', 'of your images') },
    { id: 'civitai_images', label: 'Most Civitai images stored', compare: mostFirst((row) => row.civitai_images),
      shown: (row) => counted(row.civitai_images, 'image', 'images', 'Civitai images', 'Civitai image') },
];

/** The orders the box offers for a list's answer; while it is read, every one, so a kept choice shows. */
const offeredSorts = (data) => PICK_SORTS.filter((sort) => !sort.needs || !data || data[sort.needs]);

/** The order chosen, as kept; one the box does not offer is Name, and stays kept for when it is. */
function pickSort(data) {
    let kept = sortThisPage;
    if (kept === null) {
        try {
            kept = localStorage.getItem(SORT_KEY);
        } catch (e) { /* no storage: the default */ }
    }
    return offeredSorts(data).find((sort) => sort.id === kept) || PICK_SORTS[0];
}

/** Rows as the Sort box says: one Forge no longer lists still first, a tie by the name shown. */
function sortedRows(rows, data) {
    const sort = pickSort(data);
    return rows.sort((a, b) => (Boolean(a.unlisted) !== Boolean(b.unlisted) ? (a.unlisted ? -1 : 1) : 0)
        || sort.compare(a, b) || byShownName(a, b));
}

/** The rows a list shows: its answer, sorted, narrowed by its search. */
function shownRows(holder) {
    const words = String(holder.pickList?.search || '').toLowerCase().split(/\s+/).filter(Boolean);
    return sortedRows(pickRows(holder), holder.pickList?.data).filter((r) => matches(r, words));
}

/** The ticked among the rows shown, in run order - the order they were ticked. */
function tickedShown(holder, shown) {
    const byName = new Map(shown.map((r) => [r.name, r]));
    return holder.ticked.map((name) => byName.get(name)).filter(Boolean);
}

/**
 * What the line's buttons say, worked out from the list as it stands: drawn
 * with the line, and set in place after a tab, a search, a sort and a tick -
 * the line is outside the rows a redraw rewrites (#415). Tick boxes alone.
 */
function lineState(holder) {
    const count = holder?.ticked?.length || 0;
    const failed = Boolean(holder?.pickList?.error);
    // A list asked again that failed keeps its last answer, and shows only the error: not read either.
    const reading = !holder?.pickList?.data || failed;
    // Select all: what the open tab shows, top to bottom, that is not ticked - and can be: not greyed,
    // nor a checkpoint Forge no longer lists, which a list holds only to let go (#400).
    const view = reading || !Array.isArray(holder?.ticked) ? null : pickView(holder);
    const inTicked = view?.tab === 'ticked';
    const toTick = !view || inTicked ? [] : view.parts.flatMap(([, rows]) => rows)
        .filter((r) => pickable(r) && !r.unlisted && !holder.ticked.includes(r.name));
    const unread = failed ? 'Your checkpoints could not be read.' : 'Your checkpoints are still being read.';
    return {
        all: { disabled: !toTick.length, names: toTick.map((r) => r.name),
               title: reading ? unread : inTicked ? 'Open another tab to tick what it shows.'
                   : !toTick.length ? 'Every checkpoint shown that can be ticked is ticked.'
                       : toTick.length === 1 ? 'Tick the checkpoint shown.' : `Tick the ${toTick.length} checkpoints shown.` },
        untick: { disabled: reading || !count,
                  title: reading ? unread
                      : !count ? 'Nothing is ticked.'
                      : count === 1 ? 'Untick the checkpoint ticked.' : `Untick the ${count} checkpoints ticked.` },
    };
}

/** The line's buttons: Select all and Untick all, for tick boxes. */
function lineButtonsHtml(holder) {
    if (!Array.isArray(holder?.ticked)) return '';
    const { all, untick } = lineState(holder);
    const button = (action, state, label) => `<button type="button" class="mm-btn secondary mm-btn-small" data-action="${
        action}"${state.disabled ? ' disabled' : ''} title="${escapeHtml(state.title)}">${label}</button>`;
    return button('resources.pickAll', all, 'Select all') + button('resources.untickAll', untick, 'Untick all');
}

/** The line's buttons and the Ticked tab's count, set in place - the rows and their scroll left as they are. */
function drawLineState(root, holder) {
    if (!root || !holder || !Array.isArray(holder.ticked)) return;
    const state = lineState(holder);
    for (const [action, { disabled, title }] of [['resources.pickAll', state.all], ['resources.untickAll', state.untick]]) {
        const button = root.querySelector(`[data-action="${action}"]`);
        if (!button) continue;
        button.disabled = disabled;
        button.title = title;
    }
    const count = root.querySelector('.mm-pick-tab[data-family="ticked"] .mm-pick-count');
    if (count && holder.pickList?.data) count.textContent = String(tickedShown(holder, shownRows(holder)).length);
}

/** The Sort box, set to the order chosen, offering what the list's answer allows; disabled while the list is read. */
function sortBoxHtml(disabled, data) {
    const chosen = pickSort(data).id;
    const options = offeredSorts(data).map((sort) => `<option value="${sort.id}"${sort.id === chosen ? ' selected' : ''}>${
        escapeHtml(sort.label)}</option>`).join('');
    return `<label class="mm-pick-sort">Sort <select class="mm-dialog-select" data-action="resources.pickSort"
                   aria-label="Sort your checkpoints"${disabled ? ' disabled' : ''}>${options}</select></label>`;
}

/**
 * The tabs and the rows, redrawn as the search narrows them - the search box kept, focus and all.
 * Suggested is a tab of its own, first (#377, R4): the suggestions sat on top of every tab. A
 * family's tab holds every checkpoint of it, suggested or not, the image's base model first.
 */
function pickBodyHtml(holder, name) {
    const view = pickView(holder);
    const { shown, families, suggested, hasSuggested, ticks, ticked, tab } = view;
    const count = (n) => ` <span class="mm-pick-count">${n}</span>`;
    const tabs = [...(hasSuggested ? [['suggested', 'Suggested', suggested.length, 'What suits this image']] : []),
                  ...families.map((f) => [f, familyName(f), shown.filter((r) => r.family === f).length,
                                          `Forge's UI preset: ${f}`]),
                  ['all', 'All', shown.length, 'Every checkpoint Forge lists'],
                  ...(ticks ? [['ticked', 'Ticked', ticked.length, 'The checkpoints ticked, in the order they run']] : [])]
        .map(([id, label, n, tip]) => `<button type="button" class="mm-pick-tab${id === tab ? ' active' : ''}"`
            + ` data-action="resources.pickTab" data-family="${escapeHtml(id)}" title="${escapeHtml(tip)}">${
                escapeHtml(label)}${count(n)}</button>`)
        .join('')
        // Round buttons: the Ticked tab's place held, unseen, so Select several turned on or off moves no
        // row - the tab coming wrapped the row of tabs onto a second line, 29 px, at 1,024 px with 9
        // families (#415).
        + (ticks ? '' : '<button type="button" class="mm-pick-tab mm-pick-tab-held" disabled tabindex="-1" '
                        + `aria-hidden="true">Ticked${count(0)}</button>`);
    const section = ([title, list2, family]) => (list2.length
        ? (title ? `<div class="mm-pick-head">${escapeHtml(title)}${count(list2.length)}</div>` : '')
          + list2.map((r) => pickRowHtml(holder, name, r, family)).join('') : '');
    const body = view.parts.map(section).join('')
        || (tab === 'ticked' && !holder.ticked.length ? '<div class="mm-pick-wait">Nothing is ticked.</div>' : '');
    return `<div class="mm-pick-tabs" role="tablist">${tabs}</div>
            <div class="mm-pick-rows">${body || '<div class="mm-pick-wait">No checkpoint matches.</div>'}</div>`;
}

/**
 * What a list shows now, worked out once for its drawing and for Select all (#415): the rows its
 * search leaves, the tabs, the tab open, and that tab's parts top to bottom - each `[heading, rows,
 * whether a row says its family]`. Suggested is the suggestions, closest first; a family's tab its
 * rows, the image's base model first, each part sorted on its own; Ticked the ticked in run order.
 */
function pickView(holder) {
    const list = holder.pickList;
    const data = list.data;
    const shown = shownRows(holder);
    // By the name each tab shows: in the order Forge listed them, the tabs moved as files were added or read.
    const families = [...new Set(pickRows(holder).map((r) => r.family).filter(Boolean))]
        .sort((a, b) => familyName(a).localeCompare(familyName(b), undefined, { sensitivity: 'base' }) || (a < b ? -1 : 1));
    const suggested = (data.suggested || []).map((s) => shown.find((r) => r.name === s.name)).filter(Boolean);
    const hasSuggested = Boolean(data.suggested?.length);
    // Tick boxes (#415): a Ticked tab, last, so no other tab moves as it comes - the ticked in run order.
    const ticks = Array.isArray(holder.ticked);
    const ticked = ticks ? tickedShown(holder, shown) : [];
    const tab = families.includes(list.tab) || list.tab === 'all' || (list.tab === 'suggested' && hasSuggested)
        || (list.tab === 'ticked' && ticks) ? list.tab : 'all';
    let parts;
    if (tab === 'suggested') parts = [['', suggested, true]];
    else if (tab === 'all') parts = [['', shown, true]];
    else if (tab === 'ticked') parts = [['', ticked, true]];
    else {
        const inTab = shown.filter((r) => r.family === tab);
        const base = data.same_base?.base_model;
        const sameBase = base ? inTab.filter((r) => r.base_model === base) : [];
        const rest = inTab.filter((r) => !sameBase.includes(r));
        parts = sameBase.length
            ? [[`${base}, like the image`, sameBase, false], [`Other ${familyName(tab)}`, rest, false]]
            : [['', rest, false]];
    }
    return { shown, families, suggested, hasSuggested, ticks, ticked, tab, parts };
}

/**
 * One row, in two lines: the model and its version, the base model at the right; then, smaller,
 * why it is suggested, loaded now, its family where the tab does not say it, and its file - and,
 * at the right, the value the list is sorted by, where the row does not show it already (#415).
 */
function pickRowHtml(holder, name, row, family) {
    const can = pickable(row);
    const sub = [...row.why.filter((w) => w !== 'loaded now')
                     .map((w) => `<span class="mm-pick-why">${escapeHtml(WHY_TEXT[w] || w)}</span>`),
                 ...(holder.pickList.data.loaded === row.name
                     ? ['<span class="mm-pick-loaded">Loaded in Forge now</span>'] : []),
                 ...(family && row.family ? [escapeHtml(familyName(row.family))] : []),
                 // A name a list holds that Forge's list does not (#400): gone, or renamed.
                 ...(row.unlisted ? ['Forge does not list it'] : []),
                 // Not asked of Civitai until a sync reads it.
                 ...(!row.model && row.read && !row.unlisted ? ['Not on Civitai'] : []),
                 ...(!row.read ? ['Not read by a sync yet'] : []),
                 ...(!can ? [row.family ? escapeHtml(`No UI preset for ${familyName(row.family)} in this WebUI`)
                                        : 'Forge could not tell what model this is'] : []),
                 ...(row.model ? [`<span class="mm-pick-file">${escapeHtml(row.file)}</span>`] : [])]
        .join(' · ');
    // Several picks (#400): a tick box each, and what could not load it is a queued run, not Send.
    // How each ticked one runs is the usual-settings block's to say: a third line on its row
    // moved the rows under the pointer at every tick.
    const ticks = Array.isArray(holder.ticked);
    const on = ticks ? holder.ticked.includes(row.name) : holder.chosen === row.name;
    const loads = holder.loads || (ticks ? 'a queued run' : 'Send');
    const title = can ? row.name
        : row.family ? `This WebUI has no UI preset for this checkpoint's family, so ${loads} could not load it.`
            : `Forge's model detector could not tell what model this checkpoint is, so ${loads} could not set Forge up for it.`;
    const input = ticks ? '<input type="checkbox"' : `<input type="radio" name="mm_pick_${escapeHtml(name)}"`;
    // A tick box ticked stays open to untick, whatever the row: a list holds it, and must be able to let it go.
    const off = !can && !(ticks && on);
    return `<label class="mm-pick-row${can ? '' : ' mm-pick-greyed'}${on ? ' picked' : ''}"`
        + ` title="${escapeHtml(title)}">`
        + `${input} value="${escapeHtml(row.name)}" data-action="resources.pickRow"${
            on ? ' checked' : ''}${off ? ' disabled' : ''}>`
        + `<span class="mm-pick-name">${escapeHtml(row.model || row.file)}${
            row.model && row.version ? ` <span class="mm-pick-ver">${escapeHtml(row.version)}</span>` : ''}</span>`
        + `<span class="mm-pick-base">${escapeHtml(row.base_model || '')}</span>`
        + `<span class="mm-pick-sub">${sub}</span>${sortValueHtml(holder, row)}</label>`;
}

/** What a row says of the order chosen, under its base model - in every tab: the value belongs to the row. */
function sortValueHtml(holder, row) {
    const value = pickSort(holder.pickList?.data).shown?.(row);
    if (!value) return '';
    return `<span class="mm-pick-value"${value.title ? ` title="${escapeHtml(value.title)}"` : ''}>${escapeHtml(value.text)}</span>`;
}

/** The model the image's checkpoint is of, as the dialog has learnt it - its row's, or Civitai's answer. */
function imageModel() {
    const row = imageCheckpointRow();
    if (!row) return null;
    return row.modelId || civitaiModels.get(row.versionId)?.modelId || null;
}

/**
 * The image's checkpoint version as the dialog's own rows have it, typed by its
 * lookup: Civitai's generator lists a resource by its version alone, so a
 * drawn image's copy can name none the dialog has learnt (#481's follow-up).
 * The dialog writes nothing into the image: Send completes it.
 */
function rowCheckpointId() {
    return imageCheckpointRow()?.versionId || null;
}

/** The line's ids, or - where the image's copy names none - the dialog's checkpoint row's, read when asked. */
const withRowCheckpoint = (params) => (params?.version_ids || !rowCheckpointId() ? params
    : { ...params, version_ids: String(rowCheckpointId()) });

/** The usual settings' source, read when asked (askUsual, severalSource). */
const usualSourceOf = (line) => withRowCheckpoint(line.usualSource);

/**
 * Once the lookup has typed the rows: a checkpoint row the image's copy did not
 * name makes the line name one, and the box starts again from the row - it ran
 * after the library's answer, when the row was still untyped.
 */
function rowsTyped() {
    const line = resourcesSend;
    if (!line || !rowCheckpointId()) return;
    if (line.named === false) line.named = true;
    startBox(line);
}

/** What the list is asked with: the image's checkpoint as the dialog's lookup learnt it. */
function pickListParams(line) {
    const row = imageCheckpointRow();
    const civitai = row ? civitaiModels.get(row.versionId) : null;
    return { ...withRowCheckpoint(line.list), model_id: imageModel() || '', base_model: civitai?.baseModel || '',
             same_file: civitai?.sameFile?.version_id || '' };
}

/**
 * Ask for the list (`send/checkpoints`), once the dialog's missing-resources
 * lookup has answered: the suggestions are worked out from what it said of
 * the image's checkpoint - its model, its base model, the same file held -
 * which the server keeps only in memory. Asked again when a download lands.
 * Asked only once Forge's refreshes in line have ended: each empties Forge's
 * list while it walks the folders (#425).
 */
async function askPickList({ again = false } = {}) {
    const line = resourcesSend;
    if (!line?.choosing || !line.list || (line.pickList && !again)) return;
    const list = line.pickList || (line.pickList = { loading: true, search: '', tab: null });
    if (!list.data) redrawSendBar();
    await modelsAsked;
    // Forge rebuilds its list from nothing at each refresh: asked meanwhile, it is empty (#425).
    await afterRefreshes();
    if (resourcesSend !== line) return;
    const params = pickListParams(line);
    try {
        const data = await apiCall({ endpoint: '/model-manager/send/checkpoints', params });
        if (resourcesSend !== line) return;
        if (!data?.success) throw new Error(data?.error || 'the server did not answer');
        // Asked again - a download landed, Forge listed the checkpoint - a tick it no longer lists stays in sight.
        list.data = line.ticked?.length ? withUnlisted(data, line.ticked) : data;
        list.loading = false;
        list.error = '';
        if (list.tab === null) list.tab = firstPickTab(data);
        // The pick made first: the image comes out as made (#304's same file among them).
        // Also at a later answer - the image's own may be there by then, the stop's way back -
        // unless the person set the ticks here (#417).
        if (!line.chosen && !line.picksSet && data.picked) {
            line.chosen = data.picked;
            if (line.ticked) line.ticked = [data.picked];
            askUsual(line, line.chosen);
        }
    } catch (error) {
        if (resourcesSend !== line) return;
        Object.assign(list, { loading: false, error: `Could not read your checkpoints: ${error.message || error}` });
    }
    redrawSendBar();
    // What each ticked one runs with, by the list as it is now: after the bar, whose baseline a draw of the block renews.
    if (line.ticked?.length > 1 && !list.error) askSeveral(line);
}

/** After the dialog's rows are drawn again: what its Send line says, and what a full redraw would draw. */
function dialogListRedrawn() {
    const status = document.querySelector('.mm-resources-modal .mm-res-send-status');
    if (status) status.textContent = sendLineStatus().text || '';
    // What a full redraw would draw now: one that would change nothing writes nothing.
    if (resourcesSend) drawnSendBar = sendAgainButton();
}

// ------------------------------------------- the pick's usual settings (#378)
// Beside the list's rows - under them on a narrow dialog - once a pick is made
// that the server says they apply to - not as made: until then a line saying
// what a pick will show. The pick's usual sampler, schedule type, steps and CFG scale,
// and a fifth where its UI preset takes one, beside the image's own; where
// they come from; and a tick that sends with them, ticked at each pick
// unless the setting says otherwise.

// The block as last drawn, so an answer that changes nothing writes nothing.
let drawnUsual = { block: null, html: '' };

/** Whether an answer has anything the tick would send: a value 5 or more uses record that this WebUI lists, or has a stand-in for. */
function usualApplies(answer) {
    return Boolean(answer?.applies && answer.source
                   && (answer.settings || []).some((r) => r.value !== null && r.value !== undefined && !r.thin && !r.missing));
}

// The block's column before a pick, and for an as-made one; on a dialog too
// narrow for the column, the block under the rows, which keeps its height (style.css).
const USUAL_HINT = {
    none: 'Pick a checkpoint to see what it is usually run with.',
    asMade: 'Sends as made: the image\'s own settings go with it.',
};
const usualHint = (text) => `<div class="mm-usual-note mm-usual-hint">${escapeHtml(text)}</div>`;

/** The block's markup for the pick: asking, its answer, or a hint before a pick and for an as-made one. */
function usualHtml() {
    const line = resourcesSend;
    if (!line) return '';
    if (line.ticked?.length > 1) return severalHtml(line);
    const row = line.chosen && pickRows(line).find((r) => r.name === line.chosen);
    if (!row) return usualHint(USUAL_HINT.none);
    const answer = line.usualAnswers.get(line.chosen);
    const name = escapeHtml(pickRowName(row));
    if (!answer || answer.loading) {
        // A pick the list says is as made draws no values while it asks: the server decides.
        return (row.why || []).some((why) => AS_MADE.includes(why)) ? usualHint(USUAL_HINT.asMade)
            : `<div class="mm-usual-note">Reading what ${name} is usually run with…</div>`;
    }
    if (answer.error) return `<div class="mm-usual-note">Could not read its usual settings: ${escapeHtml(answer.error)}.</div>`;
    if (!answer.applies) return usualHint(USUAL_HINT.asMade);
    if (!answer.source) {
        return '<div class="mm-usual-note">Not enough to go by: it takes 5 of your generations with it, or 5 of its '
               + 'version\'s stored Civitai images, that record settings.</div>';
    }
    const cells = (answer.settings || []).map((r) => {
        const value = r.thin ? '<span class="mm-usual-thin">Not recorded enough</span>'
            : r.missing ? `${escapeHtml(shownValue(r.value))} <span class="mm-usual-thin">· not in this WebUI</span>`
                : escapeHtml(withStandIn(shownValue(r.value), r.as));
        const count = r.thin ? '' : `${Number(r.count)} of ${Number(r.of)}`;
        return `<span class="mm-usual-name">${escapeHtml(USUAL_NAMES[r.key] || r.key)}</span>`
            + `<span class="mm-usual-value" data-usual-key="${escapeHtml(r.key)}">${value}</span>`
            + `<span class="mm-usual-count">${count}</span>`
            + `<span class="mm-usual-own">${escapeHtml(shownValue(answer.image?.[r.key]))}</span>`;
    }).join('');
    const from = answer.source === 'yours' ? `From ${Number(answer.uses)} of your generations with it.`
        : `From ${Number(answer.uses)} of Civitai's images of its version.`;
    const hires = answer.image?.hires ? ' Hires fix keeps the image\'s settings.' : '';
    // A Civitai Browser image's own values, which Civitai could not give at this ask (#458).
    const lost = answer.image_problem
        ? `<div class="mm-usual-note mm-usual-image-problem">${escapeHtml(answer.image_problem.message)}</div>` : '';
    const tick = usualApplies(answer)
        ? `<label class="mm-usual-tick"><input type="checkbox" data-action="resources.usualTick"${
            line.usual ? ' checked' : ''}> Send with these instead of the image's</label>` : '';
    return `<div class="mm-usual-grid"><span class="mm-usual-head">${name} is usually run with</span>`
        + `<span class="mm-usual-head mm-usual-own">The image has</span>`
        // Beside the rows the name takes the whole row, and this heads the image's column under it.
        + `<span class="mm-usual-colhead mm-usual-own">The image has</span>${cells}</div>`
        + `<div class="mm-usual-from">${escapeHtml(from + hires)}</div>${lost}${tick}`;
}

/**
 * Two or more ticked (#400): what each runs with, one after another, as the
 * press will decide it - its usual settings, as made, or yours, or what stops
 * the press - and no tick: each takes its own when the task is queued, and
 * Hires fix follows each run's. Families are compared with the first ticked.
 */
function severalHtml(line) {
    const rows = new Map(pickRows(line).map((row) => [row.name, row]));
    const nameOf = (name) => (rows.has(name) ? pickRowName(rows.get(name)) : name);
    const first = nameOf(line.ticked[0]);
    return runsHtml(line, { nameOf, task: null, subject: first, than: first });
}

/** Where a list ticked in the dialog comes from, as Queue for N is handed it: the image, as send/usual is asked. */
const severalSource = (line) => ({ image: { ...usualSourceOf(line), image_model: imageModel() || '' } });

/**
 * Ask what each ticked one runs with (#407), and draw the block: with two or
 * more ticked, against the first, which Send loads before the press. A new
 * first leaves no line drawn from the old one's answer, which would mark the
 * checkpoint Send loads as of another family; one ticked or none, nothing is
 * asked, and an answer out is dropped.
 */
function askSeveral(line) {
    const names = () => (line.ticked?.length > 1 ? [...line.ticked] : []);
    const [first = null] = names();
    if (first && first !== line.askedFirst) Object.assign(line, { runs: null, askedFirst: first });
    return askRuns(line, { body: () => ({ names: names(), source: severalSource(line), against: names()[0] }),
                           open: () => resourcesSend === line && Boolean(document.querySelector('.mm-resources-modal')),
                           drawn: redrawUsual });
}

/** The block again, in place: the list's rows, their scroll and the search box are left as they are. */
function redrawUsual() {
    const block = document.querySelector('.mm-resources-modal .mm-usual');
    // Only what differs: a rewrite would take focus from the tick (#292: Esc then reaches the page).
    // Compared with what was drawn, not the markup read back, which the browser rewrites.
    const html = usualHtml();
    if (block && (block !== drawnUsual.block || html !== drawnUsual.html)) {
        block.innerHTML = html;
        drawnUsual = { block, html };
    }
    const status = document.querySelector('.mm-resources-modal .mm-res-send-status');
    if (status) status.textContent = sendLineStatus().text || '';
    if (resourcesSend) drawnSendBar = sendAgainButton();
}

/**
 * Ask what a pick is usually run with (`send/usual`), once per name while
 * the dialog is open. Its answer is kept, and the block drawn again for the
 * pick picked now: one asked for an earlier pick draws that pick's, and none
 * once the dialog has closed.
 */
function askUsual(line, name) {
    if (!line?.usualSource || !name || line.usualAnswers.has(name)) return;
    const ask = async () => {
        const params = { ...usualSourceOf(line), checkpoint: name, image_model: imageModel() || '' };
        let answer;
        try {
            const data = await apiCall({ endpoint: '/model-manager/send/usual', params });
            answer = data?.success ? data : { error: data?.error || 'the server did not answer' };
        } catch (error) {
            answer = { error: String(error?.message || error) };
        }
        line.usualAnswers.set(name, answer);
        redrawUsual();
    };
    // `loading`: settled once the answer is kept, for a Send that waits for it.
    const answered = {};
    line.usualAnswers.set(name, answered);
    answered.loading = ask();
}

/**
 * Ask the server again whether the stopped send's checkpoint can be loaded,
 * and redraw the dialog's Send: at once, then every TIMING.sendRecheck for
 * TIMING.sendRecheckMax - Forge lists a download only once its refresh is
 * done. Stops when the dialog closes or is opened for another image; stopped
 * by the time with the checkpoint not ready, it has given up (`gaveUp`) until
 * asked again - Check again, or a download landing. A checkpoint the library
 * has whose file is not there (isAway) is asked once a press.
 */
async function recheckSend() {
    const wanted = resourcesSend;
    if (!wanted?.check || wanted.ready || wanted.checking) return;
    wanted.checking = true;
    if (wanted.gaveUp) {
        wanted.gaveUp = false;
        redrawSendBar();
    }
    const until = Date.now() + TIMING.sendRecheckMax;
    // A Civitai Browser image's each ask is a fetch from Civitai (#458): fewer
    // of them, and none that would start past the limit - at most four in 10 s.
    const step = wanted.live ? TIMING.sendRecheckLive : TIMING.sendRecheck;
    const late = () => Date.now() + (wanted.live ? step : 0) >= until;
    try {
        while (resourcesSend === wanted && document.querySelector('.mm-resources-modal')) {
            let reason = wanted.reason;
            try {
                reason = await wanted.check();
            } catch (error) {
                console.warn('[ModelManager] Could not ask again about the checkpoint:', error);
            }
            if (resourcesSend !== wanted) return;
            const why = reason ? wanted.waits?.[reason] || wanted.waits?.missing || wanted.why : '';
            // A checkpoint not there is asked once a press (#418).
            // A Civitai Browser image Civitai could not give (#458): no wait mends it.
            const imageGone = String(reason || '').startsWith('image_');
            Object.assign(wanted, { reason, why, ready: !reason,
                                    gaveUp: Boolean(reason) && (isAway(reason) || imageGone || late()) });
            // Ready: Forge lists it now, and the list's answer names it the image's own (#377).
            if (!reason) {
                askPickList({ again: true });
                // A row that said its drive was not there is asked again: it is back (#418).
                if (resourcesRows.some(rowAway)) checkInstalledResources(resourcesRows, resourcesUnresolved);
            }
            redrawSendBar();
            if (!reason || wanted.gaveUp) return;
            await new Promise((resolve) => setTimeout(resolve, step));
        }
    } finally {
        wanted.checking = false;
        // Check again back, for a checkpoint not there (#418): it hid while asking.
        if (resourcesSend === wanted) redrawSendBar();
    }
}

/** A pick in the dialog's list: what Send says, and Send itself, without redrawing the rows - their scroll stays. */
function pickInDialog(name, input) {
    if (resourcesSend.ticked) {
        tickInDialog(name, input);
        return;
    }
    resourcesSend.chosen = name;
    const button = document.querySelector('.mm-resources-modal [data-action="resources.sendAgain"]');
    if (button) {
        button.disabled = false;
        button.removeAttribute('title');
    }
    document.querySelectorAll('.mm-resources-modal .mm-pick-row').forEach((row) => {
        row.classList.toggle('picked', row.querySelector('input')?.value === name);
    });
    // A new pick: its usual settings asked, the tick as the setting says (#378).
    resourcesSend.usual = resourcesSend.usualOn;
    resourcesSend.usualPressed = false;
    askUsual(resourcesSend, name);
    redrawUsual();
}

/**
 * A tick in the dialog's list (#400): the first ticked is the one Send loads,
 * its usual settings asked, and with two or more what each runs with; the
 * rows are not drawn again - their scroll stays - only the block, and the
 * Send line.
 */
function tickInDialog(name, input) {
    const ticked = resourcesSend.ticked.filter((n) => n !== name);
    if (input?.checked) ticked.push(name);
    input?.closest('.mm-pick-row')?.classList.toggle('picked', Boolean(input?.checked));
    tickedInDialog(ticked);
}

/** Every tick of the dialog's list at once, in run order: what a tick does after it, done once (#415). */
function tickedInDialog(ticked) {
    const line = resourcesSend;
    if (!Array.isArray(line?.ticked)) return;
    // The person set the ticks: a list asked again no longer picks for them, even none left (#417).
    line.picksSet = true;
    line.ticked = ticked;
    const first = ticked[0] || null;
    // The usual tick is one pick's: it starts as the setting says again only for a new first.
    if (first !== line.chosen) {
        line.usual = line.usualOn;
        line.usualPressed = false;
    }
    line.chosen = first;
    if (ticked.length > 1) ticked.forEach((name) => line.among.add(name));
    // The first's alone, what Send loads: back to it as the one tick, its usual settings are there for Send (#407).
    if (first) askUsual(line, first);
    const button = document.querySelector('.mm-resources-modal [data-action="resources.sendAgain"]');
    if (button) {
        button.disabled = !line.chosen;
        if (line.chosen) button.removeAttribute('title');
        else button.title = 'Tick a checkpoint to send with.';
    }
    askSeveral(line);
}

// The dialog's Send: closed, and the image sent - with the checkpoint picked,
// or, the box unticked, its own. It goes through every check, and never
// opens the dialog again: the tab's box is read by the tab's own Send alone.
function sendAgain() {
    const send = resourcesSend;
    if (!send) return undefined;
    if (send.choosing) {
        if (!send.chosen) return undefined;
        if (send.ticked?.length > 1) return sendSeveral(send);
        // One ticked among several is asked only as it becomes the first: left alone, its usual settings are waited
        // for (#407) - each was asked as it was ticked, and there.
        const name = send.chosen;
        const asked = send.usual && send.among.has(name) && send.usualAnswers.get(name)?.loading;
        return asked ? asked.then(() => sendWaited(send, name)) : sendPick(send);
    }
    if (!send.ready && !send.goesOn) return undefined;
    closeMetaModal();
    resourcesSend = null;
    return send.run();
}

/** Send's one pick, closing the dialog: with its usual settings, ticked, where they have something to send. */
function sendPick(send) {
    const row = pickRows(send).find((r) => r.name === send.chosen);
    const usual = send.usual && usualApplies(send.usualAnswers.get(send.chosen)) && row
        ? { name: pickRowName(row) } : null;
    closeMetaModal();
    resourcesSend = null;
    return send.pick(send.chosen, imageModel(), usual);
}

/** A Send that waited for its pick's usual settings: sent if the dialog is still open on that one pick, and not sent already. */
function sendWaited(send, name) {
    const still = resourcesSend === send && send.choosing && !(send.ticked?.length > 1) && send.chosen === name
        && document.querySelector('.mm-resources-modal');
    return still ? sendPick(send) : undefined;
}

/**
 * Two or more ticked (#400): the image sent with the first, as made - each
 * run takes its own usual settings when the task is queued - then txt2img
 * enters several mode with them all, where they came from - the image, as
 * send/usual is asked - how each is named, and what the list was asked with,
 * for Change.
 */
async function sendSeveral(send) {
    const names = [...send.ticked];
    const rows = new Map(pickRows(send).map((row) => [row.name, row]));
    const labels = Object.fromEntries(names.filter((name) => rows.has(name))
        .map((name) => [name, pickRowName(rows.get(name))]));
    const model = imageModel();
    const source = severalSource(send);
    const listParams = pickListParams(send);
    closeMetaModal();
    resourcesSend = null;
    return send.pickSeveral(names, model, { source, labels, listParams });
}

// ------------------------------------------- CB: View, in the Civitai Browser
// View showed the version on civitai.com, out of the WebUI. It shows the
// model in the Civitai Browser (#260), by its model id - asked of the server
// where the image's list leaves it out - and says a model Civitai answers
// 404 for is deleted. The website stays the way out where the Civitai
// Browser cannot help.

// What the server says of each version and its model, once asked: version
// id -> { modelId, sameFile, baseModel, family, versionGone, newest }, or
// { gone: true, family }. A version it could not answer for is absent, and
// asked about again by the next dialog.
const civitaiModels = new Map();
// The size in KB of the file each row's press takes, by version and the row's own file hash (#379):
// a version's files differ, and the server answers the file a hash names, else the default. null
// where Civitai gave none. A row whose key is not here is asked again, the server answering from
// memory. A deleted version's size is its newest's, in its answer.
const civitaiSizes = new Map();
const sizeKey = (versionId, hash) => `${safeId(versionId)}:${String(hash || '').toLowerCase()}`;
// The hash a row's press asks with: the image's file's, else the one its download record was
// pressed with - a row a later image names by version alone still asks for that file.
const pressHash = (resource) => resource.hash || resourceDownloads[resource.versionId]?.hash || '';
// The versions being asked about, and all the asking under way: View waits on it.
const askingVersions = new Set();
let modelsAsked = Promise.resolve();
// The version whose View waits on that answer.
let viewing = null;

/**
 * Ask the server what Civitai says of these rows' models - the route the
 * chips ask (resources.missing_files): each version's model id, base model
 * and family, or gone, only on a 404 for the model alone. One request a
 * dialog; answers kept - but a deleted version's with a newest, asked again
 * at each opening: whether the library holds the newest here is read at each
 * answer (#402), and it may have been downloaded or removed since. The
 * server keeps Civitai's part: Civitai is not asked again.
 */
function askCivitaiModels(resources) {
    // A version answered before - in this dialog or another - names its rows now.
    for (const resource of resources) if (withKnownNames(resource)) redrawView(resource.versionId, resource);
    rowsTyped();
    const again = (id) => !reaskedVersions.has(id) && Boolean(civitaiModels.get(id)?.versionGone && civitaiModels.get(id).newest);
    // Answered for another of its files, or for none: its own file's size is asked (#379).
    const sizeUnknown = (r) => {
        const known = civitaiModels.get(r.versionId);
        return Boolean(known) && !known.gone && !known.versionGone && !civitaiSizes.has(sizeKey(r.versionId, pressHash(r)));
    };
    const versions = resources.filter((r) => r.versionId && (!civitaiModels.has(r.versionId) || again(r.versionId) || sizeUnknown(r))
                                             && !askingVersions.has(r.versionId))
        .map((r) => ({ version_id: r.versionId, model_id: r.modelId || null,
                       ...(pressHash(r) ? { hash: String(pressHash(r)).toLowerCase() } : {}) }));
    // The server answers a version for its first item's hash; its size is kept under that one -
    // by number, as the answer names it, where an image can give a version as text.
    const sentHash = new Map();
    for (const item of versions) if (!sentHash.has(Number(item.version_id))) sentHash.set(Number(item.version_id), item.hash || '');
    for (const { version_id: id } of versions) reaskedVersions.add(id);
    if (!versions.length) return modelsAsked;
    for (const { version_id: id } of versions) askingVersions.add(id);
    // A row drawn from its kept answer, asked again: drawn waiting for the answer (resourceRowState).
    for (const { version_id: id } of versions) {
        if (civitaiModels.has(id)) redrawResourceDownload(id, resources.find((r) => r.versionId === id));
    }
    const asking = (async () => {
        try {
            const response = await fetch('/model-manager/missing-resources', {
                method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({ versions: JSON.stringify(versions), hashes: '' }) });
            const data = await response.json();
            if (data && data.success) {
                for (const [id, answer] of Object.entries(data.versions || {})) {
                    civitaiModels.set(Number(id), answer.gone ? { gone: true, family: answer.family || null }
                                                              : { modelId: safeId(answer.model_id), sameFile: answer.same_file || null,
                                                                  baseModel: answer.base_model || null,
                                                                  family: answer.family || null,
                                                                  versionGone: Boolean(answer.version_gone),
                                                                  newest: answer.newest || null,
                                                                  name: answer.name || null,
                                                                  versionName: answer.version_name || null,
                                                                  type: answer.file_type || null });
                    if (!answer.gone && !answer.version_gone && sentHash.has(Number(id))) {
                        civitaiSizes.set(sizeKey(id, sentHash.get(Number(id))), answer.size_kb || null);
                    }
                }
            }
        } catch (error) {
            console.warn('[ModelManager] Could not ask Civitai about the resources\' models:', error);
        }
        for (const { version_id: id } of versions) {
            askingVersions.delete(id);
            const resource = resources.find((r) => r.versionId === id);
            redrawView(id, resource);
            if (civitaiModels.get(id)?.gone) redrawResourceDownload(id, resource);
            if (civitaiModels.get(id)?.versionGone) {
                const cell = document.querySelector(`.mm-resources-modal [data-res-name="${safeId(id)}"]`);
                if (cell && resource) cell.innerHTML = resourceNameHtml(resource);
                redrawResourceDownload(id, resource);
            }
        }
        rowsTyped();
        // The line at the top waits for every row's answer (#451).
        redrawDownloadsOff();
    })();
    modelsAsked = Promise.all([modelsAsked, asking]);
    return modelsAsked;
}

/**
 * What View does, as a row's name and as its CB button (#377, R4): the model in the Civitai
 * Browser, or the website. Its model deleted from Civitai, neither - the red words go on the
 * row's second line.
 */
function viewAttributes(resource) {
    const id = resource.versionId;
    const title = available('civitaiBrowser') ? 'Show this model in the Civitai Browser tab' : 'Open this version on Civitai';
    return ` data-action="resources.view"`
        + `${dataAttributes({ versionId: safeId(id), modelId: resource.modelId ? safeId(resource.modelId) : null })}`
        + ` title="${escapeHtml(title)}"${viewing === id ? ' disabled' : ''}`;
}

function nameButton(resource) {
    if (civitaiModels.get(resource.versionId)?.gone) return `<span class="mm-res-title">${escapeHtml(resource.name)}</span>`;
    return `<button type="button" class="mm-res-view"${viewAttributes(resource)}>${escapeHtml(resource.name)}</button>`;
}

/**
 * View, in a column of its own at the row's right: CB, or View where it opens the website, no tab
 * (#268). It keeps its word while it looks a model up - the second line says "Looking up..." - as
 * "Looking up..." in it would widen the column.
 */
function viewButton(resource) {
    if (civitaiModels.get(resource.versionId)?.gone) return '';
    return `<button type="button" class="mm-btn secondary mm-btn-small"${viewAttributes(resource)}>${
        available('civitaiBrowser') ? 'CB' : 'View'}</button>`;
}

// ------------------------------------------- MM: the library's own, in the Model Manager (#268)
// The versions and the models of the dialogs' rows that the Model Manager lists: any the library has
// a file of, one not Installed here included (resources.listed_here). By the ids a row has, never a
// file's hash. Set by each answer for the rows it was asked about.
const libraryVersions = new Set();
const libraryModels = new Set();

// The model id the image gives; the library is asked about no other.
const rowModel = (resource) => safeId(resource?.modelId);

/** The library's answer for these rows: a file deleted since the last one takes its button with it. */
function keepListed(resources, listed) {
    const keep = (set, id, has) => (has ? set.add(id) : set.delete(id));
    for (const { versionId, modelId } of resources) {
        keep(libraryVersions, safeId(versionId), listed.versions.includes(safeId(versionId)));
        if (modelId) keep(libraryModels, safeId(modelId), listed.models.includes(safeId(modelId)));
    }
}

/**
 * What a row's MM opens: { versionId }, its version, or { modelId }, where the library has another
 * version of its model alone. Null for neither, and for where the Model Manager is already: the
 * version whose gallery the dialog was opened from there, or that version's model.
 */
function libraryTarget(resource) {
    const version = safeId(resource.versionId);
    const model = rowModel(resource);
    const own = showing('modelManager') ? safeId(resourcesOwn) : null;
    if (libraryVersions.has(version)) return version === own ? null : { versionId: version };
    if (!model || !libraryModels.has(model)) return null;
    const ownModel = own && rowModel(resourcesRows.find((r) => safeId(r.versionId) === own));
    return model === ownModel ? null : { modelId: model };
}

function libraryButton(resource) {
    const target = libraryTarget(resource);
    if (!target) return '';
    const title = target.versionId ? 'Show this version in the Model Manager tab'
        : 'You have another version of this model: show the model in the Model Manager tab';
    return `<button type="button" class="mm-btn secondary mm-btn-small" data-action="resources.library"${
        dataAttributes(target)}${linkTo('modelManager', title)}>MM</button>`;
}

/** The buttons at a row's right, each to a tab that shows its model. */
function openButtons(resource) {
    return libraryButton(resource) + viewButton(resource);
}

/**
 * A row's buttons again, as the dialog showing has the row: an answer can be a closed dialog's. Written
 * only where they differ, as a click on a button replaced between its press and its release is lost.
 */
function redrawOpen(versionId) {
    const row = resourcesRows.find((r) => String(r.versionId) === String(versionId));
    const cell = document.querySelector(`.mm-resources-modal [data-res-open="${versionId}"]`);
    if (!row || !cell) return;
    const drawn = document.createElement('div');
    drawn.innerHTML = openButtons(row);
    if (cell.innerHTML !== drawn.innerHTML) cell.innerHTML = drawn.innerHTML;
}

/**
 * MM: the dialog closed, and the viewer under it, the opener's place noted first - but from the Model
 * Manager itself, where the place noted would be in the gallery this replaces.
 */
function showInLibrary(versionId, modelId) {
    const leaving = showing('modelManager') ? null : resourcesLeaving;
    closeMetaModal();
    closeViewer();
    leaving?.();
    return versionId ? open('modelManager', 'showVersion', versionId)
        : open('modelManager', 'showModel', `model:${modelId}`);
}

/**
 * A row's download in the library: the Model Manager lists it from now on - its version, or for a
 * deleted version's newest, its model - which another version's row can name too. The next dialog
 * asks the library again.
 */
function listDownloaded(versionId) {
    const row = resourcesRows.find((r) => safeId(r.versionId) === safeId(versionId));
    if (!resourceDownloads[versionId].substituted) libraryVersions.add(safeId(versionId));
    libraryModels.add(rowModel(row));
    for (const { versionId: id } of resourcesRows) redrawOpen(id);
}

/**
 * Civitai's public meta names a resource by its version alone (withMeta=true):
 * a row with no name or type takes the names and the type the server gave for its version, kept for
 * the page, so every dialog naming it - and a row rebuilt once hashes answer -
 * has them. A name the row has stays.
 */
function withKnownNames(resource) {
    const known = resource && civitaiModels.get(resource.versionId);
    if (!known || known.gone) return false;
    let changed = false;
    if ((!resource.name || resource.name === 'Unknown') && known.name) {
        resource.name = known.name;
        changed = true;
    }
    if (!resource.versionName && known.versionName) {
        resource.versionName = known.versionName;
        changed = true;
    }
    // Civitai's generator lists a resource by its version alone, its type too.
    if ((!resource.type || resource.type === 'Unknown') && known.type) {
        resource.type = known.type;
        changed = true;
    }
    return changed;
}

/** A row's name, notes and View again: View's state, its model deleted. */
function redrawView(versionId, resource) {
    const row = resourcesRows.find((r) => String(r.versionId) === String(versionId)) || resource;
    if (!row) return;
    withKnownNames(row);
    const cell = document.querySelector(`.mm-resources-modal [data-res-name="${versionId}"]`);
    if (cell) cell.innerHTML = resourceNameHtml(row);
    redrawOpen(versionId);
}

/**
 * View: the model in the Civitai Browser, at the image's version - the
 * dialog closed, and the viewer under it, the opener's place noted first.
 * With the Civitai Browser off, or no model id to be had, the website.
 */
async function viewResource(versionId, modelId) {
    const website = () => {
        const url = safeUrl(`https://civitai.com/model-versions/${versionId}`);
        if (url) window.open(url, '_blank', 'noopener');
    };
    if (!available('civitaiBrowser')) return website();
    let model = modelId || civitaiModels.get(versionId)?.modelId || null;
    if (!model && askingVersions.has(versionId)) {
        viewing = versionId;
        redrawView(versionId, { versionId, modelId: null });
        await modelsAsked;
        viewing = null;
        redrawView(versionId, { versionId, modelId: null });
        model = civitaiModels.get(versionId)?.modelId || null;
    }
    if (civitaiModels.get(versionId)?.gone) return undefined;
    if (!model) return website();
    const leaving = resourcesLeaving;
    closeMetaModal();
    closeViewer();
    leaving?.();
    return open('civitaiBrowser', 'showModel', `model:${model} version:${versionId}`);
}

// ------------------------------------------- downloading from the dialog
// The dialog's Download used to be a link to Civitai's download URL: the
// right version, but saved wherever the browser saves things, and unknown to
// the library. It now downloads as the Civitai Browser does - into the folder
// for its type, and into the library - the version the image names, or the
// model's newest if that version is gone from Civitai.

// Version ids of the dialog's resources that are in the library.
/**
 * Whether a send's reason is a checkpoint the library has, whose file is not
 * there (#418): its drive or folder away ("unseen"), or deleted and not yet
 * forgotten ("gone"). Nothing changes until its drive is back, so it is
 * asked once a press, and Check again is there from the start.
 */
export function isAway(reason) {
    return reason === 'unseen' || reason === 'gone';
}

const installedResourceVersions = new Set();
// The library's files of versions it holds, not there (#418): version id
// or hash -> "unseen" or "gone". Asked again with each answer.
const awayResourceVersions = new Map();
const awayResourceHashes = new Map();
// The hashes of the files the library holds, of the dialog's resources named by one;
// of those it holds another file of the version of, provably, that file (#233);
// and the image's own file by its hash, as Civitai lists it.
const installedResourceHashes = new Set();
const otherFileHashes = new Map();
const imageFiles = new Map();

/** A file as a person tells it apart from its version's others: "fp32 full, 5.5 GB". */
function fileLabel(file, bytes) {
    const kind = [file?.fp, file?.size].filter(Boolean).join(' ');
    return [kind, bytes ? formatBytes(bytes) : ''].filter(Boolean).join(', ');
}

/** The other file of the row's version the library holds, where it holds one and not the image's. */
const otherFileHeld = (resource) => (resource.hash && !installedResourceHashes.has(resource.hash)
    && otherFileHashes.get(resource.hash)) || null;

/** The image's own file, as Civitai lists it, where the row's first line names it (otherFileHeld). */
const namedImageFile = (resource) => (otherFileHeld(resource) && imageFiles.get(resource.hash)) || null;

/**
 * The size at the end of a row's second line (#379): of the file its press takes, while it offers
 * one or its download is on its way (resourceRowState) - but not where its first line names the
 * image's file with its size already. Nothing where it is not known, never "Unknown".
 */
function rowSizeHtml(resource, state) {
    const named = namedImageFile(resource);
    if (!state.size || named?.size_kb) return '';
    return ` · ${escapeHtml(formatBytes(state.size))}`;
}

/** A row's name: the model, its version - and the image's file, with the one the library has instead. */
function resourceNameHtml(resource) {
    const held = otherFileHeld(resource);
    const made = namedImageFile(resource);
    const madeLabel = made ? fileLabel(made, made.size_kb ? made.size_kb * 1024 : 0) : '';
    const version = [resource.versionName, madeLabel].filter(Boolean).join(' · ');
    // The version the image used: its family, as the list's tab names it, and Civitai's base model
    // (#439) - once where they are the same (Anima). The answers are kept under numbers, and an image
    // can name its version as text.
    const civitai = isCheckpoint(resource.type) ? civitaiModels.get(safeId(resource.versionId)) : null;
    const kind = [...new Set([familyName(civitai?.family), civitai?.baseModel].filter(Boolean))];
    const notes = [`<span class="mm-res-type">${escapeHtml(rowKindName(resource.type))}</span>`,
                   ...kind.map((name) => escapeHtml(name)),
                   ...(resource.tag ? [`<code class="mm-res-tag">${escapeHtml(resource.tag)}</code>`] : []),
                   ...(viewing === resource.versionId ? ['<span class="mm-res-looking">Looking up...</span>'] : []),
                   ...(held ? [`<span class="mm-res-held">you have its ${escapeHtml(fileLabel(held, held.file_size) || held.name)} file</span>`] : [])];
    // What the row is doing and what Civitai says of it, on a line of their own: in the 9em
    // Download cell long words wrapped out of a one-line button (#451).
    const state = resourceRowState(resource);
    return `<div class="mm-res-line">${nameButton(resource)}${
        version ? ` <span class="mm-res-version">${escapeHtml(version)}</span>` : ''}</div>`
        + `<div class="mm-res-sub">${notes.join(' · ')}<span data-res-size="${safeId(resource.versionId)}">${rowSizeHtml(resource, state)}</span></div>`
        + `<div class="mm-res-status" data-res-status="${safeId(resource.versionId)}">${resourceStatusHtml(state)}</div>`;
}

// What a row says while its download is on its way: the words a Download
// button says (downloads.mjs), with the percent where there is room.
function onItsWayText({ status, percent }) {
    if (status === 'starting') return 'Starting...';
    if (status === 'pending') return 'Queued';
    if (status === 'finishing') return 'Adding to library...';
    return percent ? `${percent}%` : 'Downloading...';
}

/** Why a row's file, in the library, is not there - "unseen" or "gone" - or undefined (#418). */
function rowAway(resource) {
    const hash = resource.hash || resourceDownloads[resource.versionId]?.hash || '';
    return (hash && awayResourceHashes.get(hash)) || awayResourceVersions.get(resource.versionId);
}

// The line at the top of the dialog when no tab runs downloads and a row would offer one (#451):
// said once there, not in every row's cell.
const DOWNLOADS_OFF = 'Downloads run while the Model Manager or the Civitai Browser is on: '
    + 'turn one on to download what is not in your library.';

// Each kind of fact on a row's status line, and the mark before its words (#451).
// The gallery's added row (withGalleryRow): why a model the image's data does not name is listed.
const GALLERY_FACT = 'The image\'s data does not name this model; the image is in its gallery.';

const FACT_MARKS = { info: '↑', ok: '✓', warn: '!', err: '✕', muted: '?' };

/**
 * What Civitai says of a row's version or model, whatever its cell says (#451, Plan 1's decision
 * 3): a deleted version names the newest that stands in - offered, downloading, or downloaded in
 * its place - and a deleted model is said on a row the library holds too.
 */
function civitaiFact(civitai, job) {
    if (civitai?.gone) return { kind: 'err', text: 'Model deleted from Civitai' };
    if (!civitai?.versionGone) return null;
    if (!civitai.newest) return { kind: 'err', text: 'this version is deleted from Civitai' };
    if (job?.status === 'complete' && job.substituted) {
        const name = job.versionName || civitai.newest.version_name || '';
        // Answered "already installed" (job.held): nothing was downloaded (#402).
        if (job.held) return standInFact({ name });
        return { kind: 'ok', text: name ? `deleted from Civitai · the newest, ${name}, downloaded in its place`
                                        : 'deleted from Civitai · its newest downloaded in its place' };
    }
    const name = civitai.newest.version_name || '';
    return { kind: 'info', text: name ? `deleted from Civitai · the newest is ${name}` : 'this version is deleted from Civitai' };
}

/**
 * Whether the library holds the row's own version: its file by its hash, or its version - not where
 * it provably holds another file of the version, fp16 for the image's fp32, which would not make the
 * image again; where that cannot be told, the version is. Its Download is the image's own file
 * (downloadResource), the row's name says which.
 */
function ownHeld(resource) {
    const hash = resource.hash || resourceDownloads[resource.versionId]?.hash || '';
    const other = Boolean(hash) && otherFileHashes.has(hash) && !installedResourceHashes.has(hash);
    return !other && ((hash && installedResourceHashes.has(hash)) || installedResourceVersions.has(resource.versionId));
}

/** The row's own version in the library: held with no press, or a press that brought that version itself. */
function heldAsItself(resource) {
    const job = rowDownload(resource);
    // One started elsewhere is the library's to say: another file of the version may have come (#206).
    if (job && !(job.elsewhere && !job.substituted)) return job.status === 'complete' && !job.substituted;
    return ownHeld(resource);
}

/**
 * A row's download, as `resourceDownload` reads it, handed what draws a download started
 * elsewhere (#206): the image's file by its hash, and a deleted version's newest where the
 * library does not hold it - the stand-in its own button would fetch.
 */
function rowDownload(resource) {
    const civitai = civitaiModels.get(resource.versionId);
    const newest = civitai?.versionGone && civitai.newest && !civitai.newest.file
        ? { versionId: civitai.newest.version_id, versionName: civitai.newest.version_name || '' } : null;
    return resourceDownload(resource.versionId, { hash: resource.hash || '', newest });
}

/**
 * The newest standing in for a deleted version (#402): { name, away } where the library holds a
 * file of it here - by the press's rule, the server's newest.file - or a press found it held or
 * downloaded it in its place; `away`, "unseen" or "gone", for a checkpoint's newest whose file is
 * in this WebUI's folders and not there now. Null where the row's own version is held or away.
 */
function standIn(resource) {
    const civitai = civitaiModels.get(resource.versionId);
    if (!civitai?.versionGone || !civitai.newest) return null;
    const job = rowDownload(resource);
    if (job) {
        return job.status === 'complete' && job.substituted
            ? { name: job.versionName || civitai.newest.version_name || '' } : null;
    }
    // Asked again at this opening: the kept answer may say otherwise than the library does now.
    if (askingVersions.has(resource.versionId)) return null;
    if (ownHeld(resource) || rowAway(resource)) return null;
    const name = civitai.newest.version_name || '';
    if (civitai.newest.file) return { name };
    if (civitai.newest.away) return { name, away: civitai.newest.away };
    return null;
}

/** A stand-in's words on its row's status line. */
function standInFact({ name, away }) {
    const newest = name ? `the newest, ${name}, is in your library` : 'its newest is in your library';
    if (!away) return { kind: 'ok', text: `deleted from Civitai · ${newest} in its place` };
    return { kind: 'warn', text: `deleted from Civitai · ${newest}, but ${away === 'unseen'
        ? 'its drive or folder is not there now' : 'it is no longer on disk'}` };
}

/** A stand-in's words on the Send line, the box unticked: of the newest, which the library holds. */
function standInSendText({ name, away }) {
    const newest = `The image's version is deleted from Civitai. ${name ? `Its newest, ${name},` : 'Its newest'} is in your library`;
    if (!away) return `${newest}: tick the box to pick it.`;
    return `${newest}, but ${away === 'unseen' ? 'its drive or folder is not there now' : 'it is no longer on disk'}: `
        + 'pick one of yours.';
}

/**
 * A row of the dialog, decided once (#451): its Download cell - short states and buttons - the
 * facts of its status line, and whether it would offer a download were downloads running, which
 * the line at the top asks of every row - and, where its cell is a download button or Resume, what
 * that button's press asks for (`press`, which Download all presses, #222). One tree, so the cell, the
 * status line and Download all never disagree.
 */
function resourceRowState(resource) {
    const id = resource.versionId;
    const job = rowDownload(resource);
    const hash = pressHash(resource);
    const civitai = civitaiModels.get(id);
    const state = { cell: '', rowFact: null, civitaiFact: civitaiFact(civitai, job), offers: false, press: null, size: null,
                    galleryFact: resource.fromGallery ? { kind: 'muted', text: GALLERY_FACT } : null };
    // Named by a hash, it is not installed while the library provably holds
    // another file of its version (ownHeld).
    const other = Boolean(hash) && otherFileHashes.has(hash) && !installedResourceHashes.has(hash);
    const held = ownHeld(resource);
    if (!job && held) {
        state.cell = '<span class="mm-res-state installed">Installed</span>';
        return state;
    }
    // In the library, its file not there: nothing to download - it is
    // there again once its drive is (#418).
    const away = !job && !other && rowAway(resource);
    if (away) {
        state.rowFact = { kind: 'warn', text: away === 'unseen' ? 'In your library - its drive or folder is not there now'
                                                                : 'In your library - no longer on disk' };
        return state;
    }
    // Deleted from Civitai: nothing to download, and the status line says so (#260).
    if (!job && civitai?.gone) return state;
    // The version deleted, its newest in the library here (#402): Installed, the newest named as
    // standing in - nothing to download, as a press would answer "already installed". Its newest's
    // file away: said so, nothing offered. Only with no press: a press's answer says it then.
    // Asked again at this opening (askCivitaiModels): its cell waits for the answer, as nothing is
    // drawn of the newest before the library is known - Civitai's part, kept, is said meanwhile.
    if (!job && civitai?.versionGone && civitai.newest && askingVersions.has(id)) return state;
    const stand = !job && standIn(resource);
    if (stand) {
        state.civitaiFact = standInFact(stand);
        if (!stand.away) state.cell = '<span class="mm-res-state installed">Installed</span>';
        return state;
    }
    // The version deleted, its model there: the newest instead, named before
    // the press - on the status line and in the tooltip - and only from its
    // own button (#372, #451). A model with no version left has nothing to offer.
    if (civitai?.versionGone && (!job || job.status === 'unavailable')) {
        if (!civitai.newest) return state;
        state.offers = true;
        if (!downloads()) return state;
        state.cell = newestButton(id, resource.modelId || civitai.modelId, civitai, 'Download newest');
        state.press = pressOf(id, resource.modelId || civitai.modelId, '', true);
        state.size = pressSize(resource, civitai);
        return state;
    }
    // In the library, and Forge not yet told: a LoRA is loaded by no prompt and the list lacks a
    // checkpoint until Forge's refreshes end, so the row says Setting up... until then (#504).
    if (job && job.status === 'complete') {
        state.cell = job.ready ? '<span class="mm-res-state installed">Installed</span>'
                               : '<span class="mm-res-state">Setting up...</span>';
        return state;
    }
    if (job && job.status === 'unavailable') {
        state.cell = `<span class="mm-res-state error" title="${escapeHtml(job.error || '')}">Not on Civitai</span>`;
        return state;
    }
    const failed = job && (job.status === 'error' || job.status === 'cancelled');
    // Paused - by the person, by itself, or before a restart: Resume here, and why where there is a
    // reason (#221). The row read "Paused, 0%" alone, Resume and the reason only in the downloads list.
    if (job && job.status === 'paused') {
        state.cell = downloadControl('resume', job.file, 'Resume', 'Carry on from where it stopped', { kind: 'primary' });
        state.rowFact = { kind: job.error ? 'warn' : 'muted', text: `Paused at ${job.percent}%${job.error ? `. ${job.error}` : ''}` };
        state.press = { resume: job.file };
        state.size = pressSize(resource, civitai);
        return state;
    }
    if (job && !failed) {
        state.cell = `<span class="mm-res-state">${onItsWayText(job)}</span>`;
        state.size = pressSize(resource, civitai);
        return state;
    }
    // Downloads run with the Model Manager or the Civitai Browser (#182); with
    // neither on, the line at the top says so, once.
    state.offers = true;
    if (!downloads()) return state;
    // A failed download says why on the status line, its button Retry; a cancelled one, done on
    // purpose, says so quietly and offers Download again (#451).
    const retry = failed && job.status === 'error';
    if (failed) {
        // A refusal with no reason of its own already says "Download failed" (downloadResource).
        const why = job.error && job.error !== 'Download failed' ? `: ${job.error}` : '';
        state.rowFact = retry ? { kind: 'err', text: `Download failed${why}` } : { kind: 'muted', text: 'Download cancelled' };
    }
    const modelId = resource.modelId || resourceDownloads[id]?.modelId;
    // The newest's download failed or was cancelled: trying again asks for the newest, named as
    // its own button named it - the image's version is gone (#451).
    if (failed && civitai?.versionGone && civitai.newest) {
        state.cell = newestButton(id, modelId, civitai, retry ? 'Retry' : 'Download newest');
        state.press = pressOf(id, modelId, '', true);
        state.size = pressSize(resource, civitai);
        return state;
    }
    state.cell = `<button type="button" class="mm-btn primary mm-btn-small" data-action="resources.download"`
        + `${dataAttributes({ versionId: safeId(id), modelId: modelId ? safeId(modelId) : null, hash: hash || null })}`
        + `${other ? ' title="Download the file this image was made with"' : ''}>${retry ? 'Retry' : 'Download'}</button>`;
    state.press = pressOf(id, modelId, hash, false);
    state.size = pressSize(resource, civitai);
    return state;
}

/**
 * The size in bytes of the file a row's press takes, as the server answered it (#379): a deleted
 * version's newest's, else the file the press's hash names (pressHash), else the default's. null
 * where it is not known.
 */
function pressSize(resource, civitai) {
    const kb = civitai?.versionGone ? civitai.newest?.size_kb : civitaiSizes.get(sizeKey(resource.versionId, pressHash(resource)));
    return kb ? kb * 1024 : null;
}

/**
 * What a row's download button hands the action `resources.download`, as that action reads it
 * (#222): the ids through `safeId`, the hash in lower case. Download all presses the same. A
 * newest's press carries no hash, as its button carries none: the image's file would be asked
 * for, and marked held when the newest came in its place (finishResourceDownload).
 */
function pressOf(versionId, modelId, hash, newest) {
    return { versionId: safeId(versionId), modelId: safeId(modelId), hash: String(hash || '').toLowerCase(), newest };
}

/** The button that downloads a deleted version's newest, the newest named in its tooltip (#372, #451). */
function newestButton(id, modelId, civitai, label) {
    const named = civitai.newest.version_name ? `${escapeHtml(civitai.newest.version_name)}, ` : '';
    return `<button type="button" class="mm-btn primary mm-btn-small" data-action="resources.download"`
        + `${dataAttributes({ versionId: safeId(id), modelId: modelId ? safeId(modelId) : null, newest: 1 })}`
        + ` title="Civitai deleted the image's version: this downloads ${named}the model's newest">${label}</button>`;
}

function resourceDownloadCell(resource) {
    return resourceRowState(resource).cell;
}

/** A row's status line: its facts, each marked and coloured by its kind; empty when there are none. */
function resourceStatusHtml(state) {
    return [state.rowFact, state.civitaiFact, state.galleryFact].filter(Boolean)
        .map(({ kind, text }) => `<span class="mm-res-fact mm-res-fact-${kind}"><span class="mm-res-mark" aria-hidden="true">`
                                 + `${FACT_MARKS[kind]}</span>${escapeHtml(text)}</span>`).join(' · ');
}

/**
 * The line at the top: drawn when no tab runs downloads and a row would offer one - and only once
 * the library has answered for every row shown and Civitai has answered, so
 * it does not appear and then go as rows turn out Installed or gone (#451).
 */
function downloadsOffHtml() {
    if (downloads() || !installedAsked || askingVersions.size) return '';
    if (!resourcesRows.every((row) => answeredVersions.has(Number(row.versionId)))) return '';
    if (!resourcesRows.some((row) => resourceRowState(row).offers)) return '';
    return `<div class="mm-banner mm-banner-quiet"><span class="mm-banner-icon" aria-hidden="true">↓</span>`
        + `<span>${escapeHtml(DOWNLOADS_OFF)}</span></div>`;
}

/**
 * Draw the line at the top again, where the dialog shows it - written only when it differs - and
 * Download all with it (#222): this runs after every row's redraw and at the end of Civitai's
 * answer, which redraws only the rows it changed.
 */
function redrawDownloadsOff() {
    const top = document.querySelector('.mm-resources-modal [data-res-downloads-off]');
    const html = top ? downloadsOffHtml() : '';
    if (top && top.innerHTML !== html) top.innerHTML = html;
    redrawDownloadAll();
}

// ------------------------------------------- Download all (#222)
// Every row's own download button pressed for the person, top to bottom, one after another: the
// same press each button makes (`press`, resourceRowState), so the rows and Download all never
// disagree about what is offered. A paused download's is its Resume (#221). Shown while any row
// offers one, a single row included, so the press is in the same place whatever the image lacks.
// In the header, beside the close button, so nothing under it moves as it shows and goes.

// The passes running, by the dialog they were pressed in (`resourcesRequest`): a dialog opened since
// draws its own count, and a press there runs beside the first.
const downloadAllPasses = new Map();

/** The rows of the dialog showing whose download button Download all would press. */
const downloadAllRows = () => resourcesRows.filter((row) => resourceRowState(row).press);

/**
 * Download all: its button, or nothing - while no row offers a download (none does while
 * downloads are off: a row's `press` is its drawn button's), and until every answer the rows wait on
 * is in (the library's for each row - a row a hash round adds is drawn before the library is asked
 * about it - Civitai's, and the image's last hash round, which can add rows): drawn sooner, it
 * counted 4, then nothing, then 5. With every counted row's size known, what they come to (#379).
 * While a pass pressed in this dialog runs, how far it has come.
 */
function downloadAllHtml() {
    const pass = downloadAllPasses.get(resourcesRequest);
    if (pass) {
        return '<button type="button" class="mm-btn primary mm-btn-small" data-action="resources.downloadAll" disabled>'
            + `Queuing ${pass.at} of ${pass.total}...</button>`;
    }
    if (askingVersions.size || resourcesPending) return '';
    if (!resourcesRows.every((row) => answeredVersions.has(Number(row.versionId)))) return '';
    const rows = downloadAllRows();
    if (!rows.length) return '';
    const states = rows.map((row) => resourceRowState(row));
    const newest = states.filter((state) => state.press.newest).length;
    // What they come to, once every one's size is known (#379): a total of some would say too little.
    const total = states.every((state) => state.size) ? formatBytes(states.reduce((sum, state) => sum + state.size, 0)) : '';
    const sentence = rows.length === 1
        ? `1 resource is not in your library${total ? `, ${total}` : ''}.${newest
            ? ' It comes as its model\'s newest version: Civitai deleted the one the image names.' : ''}`
        : `${rows.length} resources are not in your library${total ? `, ${total} in all` : ''}.${newest === 1
            ? ' One comes as its model\'s newest version: Civitai deleted the one the image names.'
            : newest ? ` ${newest} come as their models' newest versions: Civitai deleted the ones the image names.` : ''}`;
    return `<button type="button" class="mm-btn primary mm-btn-small" data-action="resources.downloadAll"`
        + ` title="${escapeHtml(sentence)}">Download all ${rows.length}${total ? ` · ${escapeHtml(total)}` : ''}</button>`;
}

/**
 * Draw Download all again, where the dialog shows it - written only when it differs from what was
 * drawn last, as the browser writes a drawn button's markup back otherwise than it was handed.
 */
function redrawDownloadAll() {
    const holder = document.querySelector('.mm-resources-modal [data-res-download-all]');
    if (!holder) return;
    const html = downloadAllHtml();
    if (html === drawnDownloadAll) return;
    drawnDownloadAll = html;
    holder.innerHTML = html;
}

/**
 * The pass: the rows offering a press at the press, in the order the dialog draws them, each
 * pressed in turn as its own button presses it, the next once its press has been answered - so
 * the downloads queue in that order and Civitai is asked one question at a time. A row pressed
 * meanwhile - by hand, or from a chip - is skipped, whatever came of that press: its record has
 * changed since the pass took the rows. A paused one resumed meanwhile keeps its record: its row is
 * read again here, and offers no press once it is on its way (#221). Closing the dialog, or opening
 * it for another image, does not stop it: the press asked for these.
 */
async function downloadAll() {
    const request = resourcesRequest;
    if (downloadAllPasses.has(request)) return;
    const order = [...new Set([...document.querySelectorAll('.mm-resources-modal [data-res-download]')]
        .map((cell) => safeId(cell.dataset.resDownload)))];
    const offered = downloadAllRows();
    const rows = order.map((id) => offered.find((row) => safeId(row.versionId) === id)).filter(Boolean);
    const records = new Map(rows.map((row) => [row, resourceDownloads[row.versionId]]));
    const pass = { total: rows.length, at: 0 };
    downloadAllPasses.set(request, pass);
    try {
        for (const row of rows) {
            pass.at += 1;
            redrawDownloadAll();
            if (resourceDownloads[row.versionId] !== records.get(row)) continue;
            // A dialog opened meanwhile asks Civitai again about a deleted version with a newest
            // (askCivitaiModels), and while it asks the row offers nothing: read then, a row both
            // images name was asked by neither pass. The answer is waited out first.
            if (askingVersions.size) await modelsAsked;
            const press = resourceRowState(row).press;
            if (!press) continue;
            if (press.resume) await downloads()?.control('resume', press.resume);
            else await downloadResource(press.versionId, press.modelId, press.hash, { newest: press.newest });
        }
    } finally {
        downloadAllPasses.delete(request);
        redrawDownloadAll();
    }
}

/** A row's Download cell in the open dialog, or null. */
const downloadCell = (versionId) => document.querySelector(`.mm-resources-modal [data-res-download="${versionId}"]`);

/** The percents alone, between two looks at the downloads list (#477): no button is in a cell that has one. */
function drawResourcePercents() {
    for (const id of Object.keys(resourceDownloads)) {
        if (resourceDownload(id)?.status !== 'downloading') continue;
        const cell = downloadCell(id);
        if (cell) cell.innerHTML = resourceDownloadCell({ versionId: Number(id), modelId: null });
    }
}

/** Redraw one row's download cell, if the dialog is showing it - and Send's line, which says what the checkpoint's row does. */
function redrawResourceDownload(versionId, resource) {
    // The row as the dialog holds it: a download's progress hands over the version alone, and a
    // row away is found by its hash (#451) - as is one whose version's other file is held (#206).
    const row = resourcesRows.find((r) => String(r.versionId) === String(versionId)) || resource;
    const cell = downloadCell(versionId);
    if (cell) cell.innerHTML = resourceDownloadCell(resource || row || { versionId, modelId: null });
    const status = document.querySelector(`.mm-resources-modal [data-res-status="${versionId}"]`);
    const state = row ? resourceRowState(row) : null;
    if (status && state) status.innerHTML = resourceStatusHtml(state);
    // The size goes as the row stops offering, and comes as it offers again (#379).
    const size = document.querySelector(`.mm-resources-modal [data-res-size="${versionId}"]`);
    if (size && state) {
        const html = rowSizeHtml(row, state);
        if (size.innerHTML !== html) size.innerHTML = html;
    }
    redrawDownloadsOff();
    redrawSendBar();
}

/** Mark which of the dialog's versions the library holds, and redraw them. */
async function checkInstalledResources(resources, unresolved = []) {
    const ids = resources.map((r) => r.versionId).filter(Boolean);
    const line = resourcesSend;
    // A checkpoint Civitai does not know - a merge of your own - by its hash: the Send line's
    // box starts from whether the library holds it (checkpointInstalled).
    const hashes = [...resources, ...unresolved.filter((r) => isCheckpoint(r.type))].map((r) => r.hash).filter(Boolean);
    if (ids.length || hashes.length) {
        try {
            const data = await apiCall({ endpoint: '/model-manager/image-resources',
                                         params: { version_ids: ids.join(','), hashes: hashes.join(','),
                                                   // One for each row, 0 where it names none: an empty list is not sent.
                                                   model_ids: resources.map((r) => safeId(r.modelId) || 0).join(',') } });
            if (data?.listed) keepListed(resources, data.listed);
            for (const id of Object.keys((data && data.versions) || {})) installedResourceVersions.add(Number(id));
            ids.forEach((id) => awayResourceVersions.delete(Number(id)));
            hashes.forEach((hash) => awayResourceHashes.delete(hash.toLowerCase()));
            // Named away, it is not Installed, whatever an earlier answer in this page said.
            for (const [id, why] of Object.entries((data && data.away) || {})) {
                awayResourceVersions.set(Number(id), why);
                installedResourceVersions.delete(Number(id));
            }
            for (const [hash, why] of Object.entries((data && data.away_hashes) || {})) {
                awayResourceHashes.set(hash.toLowerCase(), why);
                installedResourceHashes.delete(hash.toLowerCase());
            }
            for (const hash of Object.keys((data && data.hashes) || {})) installedResourceHashes.add(hash.toLowerCase());
            for (const [hash, held] of Object.entries((data && data.other_files) || {})) {
                otherFileHashes.set(hash.toLowerCase(), held);
            }
        } catch (error) {
            console.warn('[ModelManager] Could not check which resources are installed:', error);
        }
    }
    // The Resources button's box starts from the checkpoint's row (#377).
    if (line === resourcesSend) {
        installedAsked = true;
        ids.forEach((id) => answeredVersions.add(Number(id)));
    }
    for (const resource of resources) {
        redrawResourceDownload(resource.versionId, resource);
        redrawOpen(resource.versionId);
    }
    startBox();
    await labelImageFiles(resources);
}

/** What Civitai says each image file named by a hash is, where the library holds another file of it. */
async function labelImageFiles(resources) {
    for (const resource of resources) {
        if (!resource.hash || !otherFileHashes.has(resource.hash) || imageFiles.has(resource.hash)) continue;
        try {
            const found = await apiCall({ endpoint: '/model-manager/civitai/file-by-hash', params: { hash: resource.hash } });
            if (found?.file?.file_id) imageFiles.set(resource.hash, found.file);
        } catch (error) {
            console.warn('[ModelManager] Could not ask Civitai which file this image used:', error);
        }
        const cell = document.querySelector(`.mm-resources-modal [data-res-name="${safeId(resource.versionId)}"]`);
        if (cell) cell.innerHTML = resourceNameHtml(resource);
    }
}

function redrawSendBar() {
    const box = document.querySelector('.mm-resources-modal .mm-resources-send-wrap');
    if (!box) return;
    // Redrawn as each row is - the downloads list's every look: only when it would differ.
    const bar = sendAgainButton();
    if (bar === drawnSendBar) return;
    drawnSendBar = bar;
    box.outerHTML = bar;
}

/**
 * Download a resource into the library: the version the image names. Its
 * model's newest if that is gone, only for a chip's press - a chip says so
 * before it (#205) - or the Resources dialog's own button for it (#372):
 * the dialog's Download is the exact version. `chip` is kept on the record:
 * a chip's own download renames its tag whatever the switch says.
 */
export async function downloadResource(versionId, modelId, hash = '', { chip = false, newest = false } = {}) {
    if (!downloads()) return;
    resourceDownloads[versionId] = { modelId, hash, asking: true, chip };
    redrawResourceDownload(versionId, { versionId, modelId, hash });
    announceDownloads();
    // As every other download is: the downloads list asks for it and follows
    // it, and this follows the list (followResourceDownloads). Named by a
    // hash, the file Civitai lists with that hash is asked for, not the
    // version's primary: another file of the version did not make the image.
    let data;
    try {
        let fileId;
        let listed;
        if (hash) {
            const found = await apiCall({ endpoint: '/model-manager/civitai/file-by-hash', params: { hash } })
                .catch(() => null);
            fileId = found?.file?.file_id || undefined;
            listed = found?.file;
        }
        if (fileId && onItsWay(fileId)) {
            // Coming already - started in the Civitai Browser, say: followed as
            // it is, not asked for again. It was refused, marked failed and never
            // followed, and stayed failed once it had landed (#119). A file the
            // server names itself, it answers with any download of it coming.
            Object.assign(resourceDownloads[versionId], { asking: false, target: versionId, file: fileId });
            followResourceDownloads();
            redrawResourceDownload(versionId, { versionId, modelId });
            announceDownloads();
            return;
        }
        // No file Civitai lists by the hash - the version deleted, say - is
        // downloaded as before: the version's primary, or, for a chip or the
        // newest's own button, the model's newest. One found is queued at
        // once, its name and size the row's (#223).
        data = await downloads().start(modelId, versionId, fileId,
                                       { newerIfGone: !fileId && (chip || newest), fileName: listed?.name,
                                         sizeKb: listed?.size_kb });
    } catch (error) {
        data = { success: false, error: String(error.message || error) };
    }
    const status = data && data.status;
    const job = resourceDownloads[versionId];
    job.asking = false;
    if (!data || !data.success) {
        // Not found is for good - the version and its model are gone - and
        // is said as such, with nothing to retry; anything else can be.
        job.refused = { status: status === 404 ? 'unavailable' : 'error',
                        error: (data && data.error) || 'Download failed' };
        console.warn(`[ModelManager] Download of version ${versionId} refused: ${job.refused.error}`);
    } else {
        Object.assign(job, { target: data.version_id, file: data.progress?.file_id ?? data.file_id ?? null,
                             versionName: data.version_name,
                             substituted: !!data.substituted });
        // A substitute the library has already: nothing is downloaded.
        if (data.already_installed) {
            // Nothing landed: Forge lists it already, so nothing to set up (#504).
            Object.assign(job, { held: true, ready: true });
            finishResourceDownload(versionId);
            listDownloaded(versionId);
        }
    }
    redrawResourceDownload(versionId, { versionId, modelId });
    announceDownloads();
}

// In the library: the chips look it up, and a stopped send asks again.
function finishResourceDownload(versionId) {
    const job = resourceDownloads[versionId];
    job.announced = true;
    // A substitute is the newest, not the image's version: held as it, the row would read Installed
    // as the image's own once the downloads list forgets the download (#402). One started elsewhere
    // may be another file of the version: the library is asked once Forge is told (settle, #206).
    if (!job.substituted && !job.elsewhere) installedResourceVersions.add(versionId);
    if (job.hash) installedResourceHashes.add(job.hash);
    // Which resource landed, whether a chip asked for it, and whether it is
    // the newest in its place: the chips rename by it (#205).
    announceDownloads({ installed: true,
                        landed: { versionId, chip: Boolean(job.chip), substituted: Boolean(job.substituted) } });
    recheckSend();
    startBox();
    // Landed while another download still runs: Forge would be told only once that one ends,
    // minutes later behind a large file, so it is told now, for this one (#504).
    if (!job.ready && !job.batched && downloads()?.busy?.()) {
        job.batched = true;
        settle([versionId], refreshWebUiModelLists);
    }
}

/**
 * Landed downloads made ready (#504): Forge's refreshes for them - `refresh`,
 * pressed for them alone, or those the batch's end pressed - then the list
 * asked again where it shows; then their rows read Installed. Marked in a
 * `finally`: a failure on the way cannot leave a row on Setting up...
 */
async function settle(ids, refresh = null) {
    try {
        if (refresh) await refresh();
        await listAfterDownloads();
    } catch (error) {
        console.warn('[ModelManager] Could not wait for Forge after a download:', error);
    } finally {
        for (const id of ids) {
            if (resourceDownloads[id]) {
                resourceDownloads[id].ready = true;
                listDownloaded(id);
            }
            redrawResourceDownload(Number(id));
        }
    }
    // Started elsewhere, landed: whether the image's own file came is the library's to say (#206).
    // Asked about the open dialog's rows, then the record answers no more - the library does.
    const elsewhere = ids.filter((id) => resourceDownloads[id]?.elsewhere && !resourceDownloads[id].substituted);
    if (!elsewhere.length) return;
    if (resourcesRows.length) await checkInstalledResources(resourcesRows, resourcesUnresolved);
    for (const id of elsewhere) {
        if (resourceDownloads[id]) resourceDownloads[id].settled = true;
        redrawResourceDownload(Number(id));
    }
    startBox();
    announceDownloads();
}

/**
 * Downloads landed and Forge's list refreshed (downloads.mjs): the list is
 * asked again, so a deleted version's newest, once here, shows as "same
 * model" (#372, #377) - only now, as Forge lists it only after its refresh.
 * Unticked, the answer it holds is dropped, and the box ticked asks afresh.
 * Resolves once Forge's refreshes in line have ended and the list's answer
 * is drawn: a row reads Installed only then (#504). It waited for nothing
 * where no list was shown, and a row would have read Installed before Forge
 * was told. The ask's own wait for the refreshes stays (#425).
 */
async function listAfterDownloads() {
    const line = resourcesSend;
    const listed = Boolean(line?.pickList);
    await afterRefreshes();
    if (!listed || resourcesSend !== line) return;
    if (line.choosing) await askPickList({ again: true });
    else line.pickList = null;
}

/**
 * Follow the dialog's downloads in the downloads list, which polls every
 * download at once: each row and chip is redrawn from it, and one that has
 * reached the library is announced, once.
 */
function followResourceDownloads() {
    // A download come on its way since the last look - new, or the same file queued again by a
    // Retry: the rows and chips are drawn again, so one showing its version follows it (#206).
    const coming = downloads()?.comingFiles() || [];
    const arrived = coming.some((id) => !comingBefore.has(id));
    comingBefore = new Set(coming);
    if (arrived) {
        for (const row of resourcesRows) redrawResourceDownload(row.versionId, row);
        announceDownloads();
    }
    const followed = Object.entries(resourceDownloads).filter(([, job]) => job.target && !job.refused);
    if (!followed.length) return;
    for (const [id, job] of followed) {
        const state = resourceDownload(id);
        if (state && state.status === 'complete' && !job.announced) finishResourceDownload(Number(id));
        else if (state && (state.status === 'error' || state.status === 'cancelled') && !job.warned) {
            job.warned = true;
            const name = downloads().progress(job.file)?.file_name || `version ${id}`;
            console.warn(`[ModelManager] Download of ${name} failed: ${state.error || state.status}`);
        }
        redrawResourceDownload(Number(id));
    }
    announceDownloads();
}
/**
 * Started by what opens the dialog - Send, an image's card, the Civitai
 * Browser (#182): its Send and Download offered by name, and the downloads
 * list followed once a tab that downloads has started it. It used to start
 * the list itself, as it was imported.
 */
export function start(scope) {
    scope.provide('resources.sendAgain', () => sendAgain());
    scope.provide('resources.checkAgain', () => recheckSend());
    scope.provide('resources.view', ({ versionId, modelId }) => viewResource(safeId(versionId), safeId(modelId)));
    scope.provide('resources.library', ({ versionId, modelId }) => showInLibrary(safeId(versionId), safeId(modelId)));
    scope.provide('resources.download', ({ versionId, modelId, hash, newest }) =>
        downloadResource(safeId(versionId), safeId(modelId), String(hash || '').toLowerCase(),
                         { newest: Boolean(newest) }));
    scope.provide('resources.downloadAll', () => downloadAll());
    // The box: ticked, the list; unticked, the image's own. Pressed, it stays so.
    scope.provide('resources.chooseTick', (data, box) => {
        if (!resourcesSend) return;
        Object.assign(resourcesSend, { choosing: Boolean(box?.checked), touched: true });
        if (resourcesSend.choosing) askPickList();
        redrawSendBar();
    });
    // Select several: the list's rows drawn again as tick boxes or round buttons, their scroll kept.
    scope.provide('resources.severalTick', (data, box) => {
        const line = resourcesSend;
        if (!line?.severalBox || line.severalWhy) return;
        severalPressed = Boolean(box?.checked);
        setSeveral(line, severalPressed);
        dropAsk(line);
        const rows = document.querySelector('.mm-resources-modal [data-pick-list="dialog"] .mm-pick-rows');
        const top = rows?.scrollTop || 0;
        redrawSendBar();
        const again = document.querySelector('.mm-resources-modal [data-pick-list="dialog"] .mm-pick-rows');
        if (again) again.scrollTop = top;
    });
    // A family's tab, a pick and the search act on the list they are drawn in.
    scope.provide('resources.pickTab', ({ family }, button) => {
        const list = listOf(button);
        if (!list?.state.pickList?.data) return;
        list.state.pickList.tab = String(family || 'all');
        redrawListBody(list.root, list.state);
        list.redrawn?.();
        drawLineState(list.root, list.holder());
    });
    // The Sort box: kept for both windows, and the rows of the list it is in drawn again, from
    // the top - the search, the tab and the ticks as they were.
    scope.provide('resources.pickSort', (data, select) => {
        const chosen = String(select?.value || 'name');
        try {
            localStorage.setItem(SORT_KEY, chosen);
            sortThisPage = null;
        } catch (e) {
            sortThisPage = chosen;
        }
        const list = listOf(select);
        if (!list?.state.pickList?.data) return;
        redrawListBody(list.root, list.state);
        list.redrawn?.();
        drawLineState(list.root, list.holder());
    });
    scope.provide('resources.pickRow', (data, input) => {
        const list = listOf(input);
        if (!list || !input?.value) return;
        list.picked(input.value, input);
        drawLineState(list.root, list.holder());
    });
    // Select all (#415): what the open tab shows and can be ticked, top to bottom, after the ticks
    // there are - set at once, the boxes ticked in place, the rows and their scroll kept. In the
    // Resources dialog the first ticked is what Send loads: with none ticked, the top row shown.
    scope.provide('resources.pickAll', (data, button) => {
        const list = listOf(button);
        if (!list?.setTicked || !Array.isArray(list.state.ticked)) return;
        const { all } = lineState(list.state);
        if (!all.names.length) return;
        list.setTicked([...list.state.ticked, ...all.names]);
        for (const input of list.root.querySelectorAll('.mm-pick-row input[type="checkbox"]')) {
            if (!all.names.includes(input.value)) continue;
            input.checked = true;
            input.closest('.mm-pick-row')?.classList.add('picked');
        }
        drawLineState(list.root, list.holder());
    });
    // Untick all (#415): every tick of the list it is in, set at once; the boxes unticked in place,
    // a greyed row's box disabled again as a full draw draws it - the rows and their scroll kept.
    scope.provide('resources.untickAll', (data, button) => {
        const list = listOf(button);
        if (!list?.setTicked || !Array.isArray(list.state.ticked)) return;
        list.setTicked([]);
        for (const input of list.root.querySelectorAll('.mm-pick-row input[type="checkbox"]')) {
            const row = input.closest('.mm-pick-row');
            input.checked = false;
            row?.classList.remove('picked');
            if (row?.classList.contains('mm-pick-greyed')) input.disabled = true;
        }
        drawLineState(list.root, list.holder());
    });
    scope.onStop(addPickList('dialog', { holder: () => resourcesSend, picked: pickInDialog,
                                         redrawn: dialogListRedrawn, setTicked: tickedInDialog }));

    scope.provide('resources.usualTick', (data, box) => {
        if (!resourcesSend) return;
        resourcesSend.usual = Boolean(box?.checked);
        resourcesSend.usualPressed = true;
        const status = document.querySelector('.mm-resources-modal .mm-res-send-status');
        if (status) status.textContent = sendLineStatus().text || '';
        drawnSendBar = sendAgainButton();
    });
    // The search narrows as it is typed: the rows redrawn, the box kept.
    if (typeof document !== 'undefined') {
        scope.listen(document, 'input', (event) => {
            if (!event.target?.matches?.('.mm-pick-search')) return;
            const list = listOf(event.target);
            if (!list?.state.pickList) return;
            list.state.pickList.search = event.target.value;
            redrawListBody(list.root, list.state);
            list.redrawn?.();
            drawLineState(list.root, list.holder());
        });
    }
    whenDownloading((list) => {
        // Downloads landed, and Forge's list refreshed (downloads.mjs): the
        // checkpoint may be one of them.
        // The landings this batch's refreshes are for, taken now: one that lands while they
        // run starts a batch of its own, whose refreshes it waits for (#504).
        list.onBatchDone(() => {
            const landed = Object.keys(resourceDownloads)
                .filter((id) => resourceDownloads[id].announced && !resourceDownloads[id].ready
                                && !resourceDownloads[id].batched);
            landed.forEach((id) => { resourceDownloads[id].batched = true; });
            recheckSend();
            settle(landed);
        });
        list.onChange(followResourceDownloads);
        list.onQuickLook((fileId) => Object.entries(resourceDownloads)
            .some(([id, job]) => job.file === fileId && downloadCell(id)), drawResourcePercents);
    });
}
