/**
 * A version to download, and the downloads on their way - the same in both
 * tabs.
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
const { TIMING, apiCall, escapeHtml, dataAttributes, safeId, safeUrl, setText, formatBytes, sizeText, formatDay } = await shared('core.mjs');
const { apiKeyIsMissing, ignoredTag } = await shared('ui_options.mjs');
const { refreshWebUiModelLists } = await shared('forge.mjs');
const { showNotice } = await shared('notices.mjs');

/** Forge's lists are refreshed in line, as each batch lands (#321): through forge.mjs. A press that failed is told by a notice (#221). */
export const STARTS = ['forge.mjs', 'notices.mjs'];

// ------------------------------------------------------ a version to download
// Both tabs show a version that is not in the library the same way: what it
// is, what it costs, which of its files a download produces. The Civitai
// Browser shows every version of a search result; the Model Manager shows the
// versions of a local model that were never downloaded.

/**
 * Describe a version's paywall, or '' when it is free.
 *
 * `paid_access` is attached by the backend: Civitai leaves `availability`
 * as "Public" for paid versions, so the field is the only marker.
 */
export function paidAccessLabel(version) {
    const paid = version?.paid_access;
    if (!paid) return '';
    if (paid.permanent) return 'Paid';
    return paid.ends_at ? `Early Access until ${formatDay(paid.ends_at)}` : 'Early Access';
}

export function isPaid(version) {
    return !!version?.paid_access;
}

/**
 * Whether Civitai allows this version only for generating on its site (#229):
 * `on_site_only`, as the server read it from the lookup by hash - true, false,
 * or not known. Only a known true marks it.
 */
export function onSiteOnly(version) {
    return version?.on_site_only === true;
}

/** What a mark of it says, on a card, a pill and Download alike. */
export const ON_SITE_ONLY = 'The creator allows this version only for generating on Civitai.';

/**
 * Index of the file a download of this version will produce.
 *
 * Mirrors download_service.pick_file_index: files[0] is often the full
 * fp32 weights, roughly twice the size of the pruned file Civitai marks
 * primary, so the primary one is the default rather than the first.
 */
export function primaryFileIndex(version) {
    const files = version?.files || [];
    const primary = files.findIndex(f => f.primary);
    return primary === -1 ? 0 : primary;
}

/**
 * How a file reads in the picker: "pruned fp16 - 1.99 GB".
 *
 * metadata carries format/size/fp for model files; anything without it
 * (a VAE, a config, training data) falls back to its name and type.
 */
export function describeFile(file) {
    const meta = file?.metadata || {};
    const parts = [meta.size, meta.fp].filter(Boolean);

    if (!parts.length) {
        const type = file?.type && file.type !== 'Model' ? file.type : '';
        parts.push(type || file?.name || 'File');
    } else if (file?.type && file.type !== 'Model') {
        parts.push(file.type);
    }

    const size = file?.sizeKB ? formatBytes(file.sizeKB * 1024) : '';
    return size ? `${parts.join(' ')} - ${size}` : parts.join(' ');
}

// What a Download button says while its file is on its way, and is
// disabled for: one click, one download.
const DOWNLOAD_BUTTON_BUSY = {
    starting: 'Starting...', pending: 'Queued', downloading: 'Downloading...',
    finishing: 'Adding to library...', complete: 'Downloaded', paused: 'Paused',
};

// A file asked for and not yet over is not asked for again: the server
// answers the download it has (#119). A finished one can be - it may have
// been deleted since - though its Download button, saying Downloaded,
// takes no click until the list forgets it. A download is one file, found by
// its Civitai file id (#374): another file of the same version is a download
// of its own.
export const ON_ITS_WAY = new Set(['starting', 'pending', 'downloading', 'finishing', 'paused']);

/**
 * What a download is found by, as the server sends it: a Civitai file id, or
 * a stand-in below 0 for one whose file its turn has not named yet - which
 * safeId would turn away, and a row's Cancel would then cancel every one.
 */
export function downloadKey(value) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n !== 0 ? n : null;
}

/** Whether a file's download is on its way: asked for, queued, coming, being added, or paused. */
export function onItsWay(fileId) {
    return ON_ITS_WAY.has(downloads()?.status(fileId));
}

/**
 * Where a file's download stands, as the downloads list says: its status
 * ('starting' once asked for, then the server's), percent and error - or
 * null when the list has none. The one answer a Download button, a chip and
 * the Resources dialog all draw from (#111): the chips kept a copy of their
 * own, which at "complete" dropped the list's word and drew a chip yellow
 * while the library was asked about it. Complete is in the library: the
 * server says it only once the file is synced.
 */
export function downloadState(fileId) {
    const list = downloads();
    const status = list?.status(fileId);
    if (!status) return null;
    const item = list.progress(fileId) || {};
    return { status: status === 'complete' && !item.synced ? 'finishing' : status,
             // One paused as its last bytes came says "Paused. It is whole…" (#390): what draws it says Paused itself (#221).
             percent: Math.floor(item.percent || 0), error: (item.error || '').replace(/^Paused\. /, '') || null };
}

/**
 * A Download button's label and whether it is disabled, from its file's
 * download; `tryPaid`, a paid version's own (#436), named for what it does.
 */
function downloadButtonState(fileId, tryPaid = false) {
    const busy = DOWNLOAD_BUTTON_BUSY[downloadState(fileId)?.status];
    return { disabled: !!busy, label: busy || (tryPaid ? 'Try download' : 'Download') };
}

/** Whether a drawn Download button is a paid version's Try download. */
const isTryPaid = (button) => button.getAttribute('data-try-paid') === 'true';

/**
 * For a paid version: why its button is Try download (#436). Whether the API
 * key's account bought it, no public route of Civitai's says (#474).
 */
function whyNotBought() {
    return apiKeyIsMissing()
        ? 'Set a Civitai API key in the settings: a version you have bought then downloads here.'
        : 'Civitai does not say whether your account bought it.';
}

/** What Try download does, after why it is offered: with a key, Civitai decides; without one, it asks all the same. */
const tryDownloadSays = () => (apiKeyIsMissing()
    ? 'Try download asks Civitai for the file anyway.'
    : 'Try download asks Civitai for the file: it sends it if your account bought it, and refuses it if not.');

/**
 * The Download button and, when there is a choice, the file picker.
 *
 * `controls` is the tab's, named once there: the `prefix` of its ids - the
 * button is `<prefix>_download_btn` - and what its markup does
 * (shared/calls.mjs): `download`, reading data-model-id, data-version-id,
 * data-file-id, the file's data-file-name and data-size-kb - the row's
 * until its turn (#223) - and data-try-paid, set on a Try download; and `selectFile`, the picker's value its file's index.
 * A paid version's download answers 403 until it is bought on Civitai, and
 * whether the API key's account bought it no public route says (#474): its
 * button is Try download, saying why, with its Paid or Early Access label
 * beside it (#436), and pressed, the server asks Civitai for the file. While
 * the file is downloading - from the click until it is in the library - the
 * button says so and takes no clicks: a second click started it again. It is
 * the file's alone: another file of the version is a download of its own (#374).
 */
export function renderDownloadControls({ controls, modelId, version, fileIndex, owned, ownedOther = false,
                                        ignoredBecause = null }) {
    const { prefix, download, selectFile } = controls;
    const files = version?.files || [];
    const file = files[fileIndex];
    const paidLabel = paidAccessLabel(version);
    const notBought = paidLabel ? whyNotBought() : '';

    let button = '';
    if (owned) {
        button = `<button class="mm-btn secondary" disabled>Already Owned</button>`;
    } else if (onSiteOnly(version)) {
        // Civitai refuses its download; its page, beside this, generates with it.
        const why = `${ON_SITE_ONLY} Generate with it on its page: View on Civitai, beside this.`;
        button = `<button class="mm-btn secondary" disabled title="${escapeHtml(why)}">On-site only</button>`;
    } else if (notBought && !file) {
        // Nothing to ask for. Its page is the panel's View on Civitai.
        button = `<button class="mm-btn secondary" disabled title="${escapeHtml(notBought)}">${escapeHtml(paidLabel)}</button>`;
    } else if (file) {
        const state = downloadButtonState(file?.id, Boolean(notBought));
        // Another file of the version held is no reason not to fetch this one
        // (#189), nor is a copy in a folder this WebUI does not load (#195).
        const title = notBought
            ? ` title="${escapeHtml(`${notBought} ${tryDownloadSays()}`)}"`
            : ownedOther ? ' title="You have another file of this version."'
            : ignoredBecause ? ` title="${escapeHtml(ignoredTag(ignoredBecause).download)}"` : '';
        button = `<button class="mm-btn primary" id="${prefix}_download_btn"${title} `
            + `data-download-file="${safeId(file?.id)}" ${state.disabled ? 'disabled' : ''} `
            + `data-action="${escapeHtml(download)}"`
            + `${dataAttributes({ modelId: safeId(modelId), versionId: safeId(version?.id), fileId: safeId(file?.id),
                                  fileName: file?.name, sizeKb: file?.sizeKB })}`
            + `${notBought ? dataAttributes({ tryPaid: 'true' }) : ''}>`
            + `${state.label}</button>`
            + `${notBought ? `<span class="mm-paid-label">${escapeHtml(paidLabel)}</span>` : ''}`;
    }

    // Only worth a control when there is something to choose between.
    const picker = files.length > 1
        ? `<select class="${prefix}-file-select" data-action="${escapeHtml(selectFile)}"
                   title="Which file to download">
             ${files.map((f, i) => `<option value="${i}" ${i === fileIndex ? 'selected' : ''}
                    title="${escapeHtml(f.name || '')}">${escapeHtml(describeFile(f))}`
                    + `${f.primary ? ' (default)' : ''}</option>`).join('')}
           </select>`
        : '';

    return `${button}\n${picker}`;
}

/**
 * Point the File and File Size rows and the Download button at another file.
 *
 * In place rather than re-rendering the panel, which would scroll the reader
 * back to the top. The rows are `<prefix>_file_name` and `<prefix>_file_size`;
 * `controls` as for renderDownloadControls.
 */
export function showChosenFile(controls, modelId, version, file) {
    const { prefix } = controls;
    const nameCell = document.getElementById(`${prefix}_file_name`);
    if (nameCell) nameCell.textContent = file.name || 'Unknown';

    const sizeCell = document.getElementById(`${prefix}_file_size`);
    if (sizeCell) {
        sizeCell.textContent = file.sizeKB ? formatBytes(file.sizeKB * 1024) : 'Unknown';
    }

    // The button's action reads these (renderDownloadControls).
    const button = document.getElementById(`${prefix}_download_btn`);
    if (button) {
        const ids = { 'data-model-id': modelId, 'data-version-id': version?.id, 'data-file-id': file.id,
                      'data-download-file': file.id };
        for (const [name, id] of Object.entries(ids)) button.setAttribute(name, String(safeId(id) ?? ''));
        // The row's name and size until the download's turn asks Civitai (#223).
        button.setAttribute('data-file-name', file.name || '');
        button.setAttribute('data-size-kb', String(Number(file.sizeKB) || ''));
        // Labelled by the new file's download, not the one picked before (#374).
        const state = downloadButtonState(file.id, isTryPaid(button));
        button.disabled = state.disabled;
        setText(button, state.label);
    }
}

// ---------------------------------------------------------------- downloads
// A download takes minutes, and neither tab should make anyone stay in it to
// see how it is going. So there is one list, polled once, and each tab draws
// it in a panel of its own: a download started in either shows in both.
// The tabs share this module's one copy (#53), so the list is its own.

/** Bytes a second as a person reads them: "12.4 MB", "800 KB" - one decimal, none when it is 0. */
function formatSpeed(bytes) {
    const [unit, size] = [['GB', 1073741824], ['MB', 1048576], ['KB', 1024]].find(([, s]) => bytes >= s)
        || ['B', 1];
    return `${(bytes / size).toFixed(1).replace(/\.0$/, '')} ${unit}`;
}

/**
 * How fast a download is going, and how long it has left, as the server
 * measured them (DownloadProgress.rate): "12.4 MB/s · about 5 min left", or
 * "stalled" - never "0 B/s" - and nothing while there is nothing to say yet.
 * A resumed one first reads what it has, and says so (#492).
 */
export function downloadRateText(dl) {
    if (dl.status !== 'downloading') return '';
    if (dl.checking) return 'reading what is already downloaded';
    if (dl.stalled) return 'stalled';
    if (!dl.speed_bps) return '';
    const parts = [`${formatSpeed(dl.speed_bps)}/s`];
    const left = dl.eta_seconds;
    if (typeof left === 'number') {
        const minutes = Math.ceil(left / 60);        // rounded up: "about 1 min" is never late
        if (left < 60) parts.push('less than a minute left');
        else if (minutes < 60) parts.push(`about ${minutes} min left`);
        else parts.push(`about ${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''} left`);
    }
    return parts.join(' · ');
}

const DOWNLOAD_STATUS_TEXT = {
    downloading: 'Downloading', pending: 'Queued', finishing: 'Adding to library',
    complete: 'Complete', error: 'Error', cancelled: 'Cancelled', paused: 'Paused',
};

/**
 * A waiting row's words: its place in the queue - or, waiting for a place in a
 * folder with its own number of downloads at once (#470), that folder, as one
 * further down may start before it.
 */
function waitingText(dl) {
    if (dl.waiting_for) {
        return `Waiting for a place in ${escapeHtml(dl.waiting_for)}${dl.waiting_limit ? ` (${dl.waiting_limit} at once)` : ''}`;
    }
    return dl.queue_position ? `Waiting - ${ordinal(dl.queue_position)} in the queue` : 'Waiting...';
}

/** 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th, 21st. */
function ordinal(n) {
    const tens = n % 100;
    const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
    return `${n}${suffix}`;
}

/** A small button in a download's row, here and in the Resources dialog: downloads.control, as the panel's Pause all. */
export function downloadControl(action, fileId, label, title, { disabled = false, kind = 'secondary' } = {}) {
    return `<button class="mm-btn mm-btn-small ${kind}" title="${escapeHtml(title)}" ${disabled ? 'disabled' : ''}
                    data-action="downloads.control" data-control="${escapeHtml(action)}"`
        + `${dataAttributes({ fileId: downloadKey(fileId) })}>${label}</button>`;
}

/** One download, as a panel shows it. Classes are the tab's own: `<prefix>-download-*`. */
function renderDownloadItem(dl, prefix) {
    const status = dl.status || 'pending';
    const percent = dl.percent?.toFixed(1) || 0;
    const downloaded = sizeText(dl.downloaded_bytes);
    const total = formatBytes(dl.total_bytes || 0);
    // finishing: on disk, being added to the library. Not complete until
    // it is, so that Complete and "Show in MM" arrive together.
    const showProgress = status === 'downloading' || status === 'pending' || status === 'finishing'
        || status === 'paused';
    const showCancel = status === 'downloading' || status === 'pending' || status === 'paused';
    const id = dl.file_id;
    // Running: Pause. Waiting: Start now, and up or down the queue. Paused: Resume.
    const controls = status === 'downloading'
        ? downloadControl('pause', id, 'Pause', 'Pause: keeps what has arrived, and lets the next in the queue start')
        : status === 'pending'
            ? downloadControl('start_now', id, 'Start now', 'Start it now, beside those running')
              + downloadControl('up', id, '↑', 'Move up the queue', { disabled: dl.queue_position === 1 })
              + downloadControl('down', id, '↓', 'Move down the queue', { disabled: !!dl.last_in_queue })
            : status === 'paused'
                ? downloadControl('resume', id, 'Resume', 'Carry on from where it stopped', { kind: 'primary' })
                : '';
    const showDismiss = status === 'complete' || status === 'error' || status === 'cancelled';
    // Civitai is asked at the download's turn (#223), so a failure there is
    // this row's: Retry waits again at the end of the queue, asking afresh.
    const retry = status === 'error'
        ? downloadControl('retry', id, 'Retry', 'Ask Civitai again, and download it', { kind: 'primary' })
        : '';
    const p = prefix;
    // The server's word, but drawn as markup: escaped like any other text.
    const statusWord = escapeHtml(status);
    const pageUrl = safeUrl(dl.page_url);

    return `
        <div class="${p}-download-item ${statusWord}">
            <div class="${p}-download-item-header">
                <div class="${p}-download-name" title="${escapeHtml(dl.file_name || 'Unknown')}">${escapeHtml(dl.file_name || 'Unknown')}</div>
                <span class="${p}-download-status-badge ${statusWord}">${DOWNLOAD_STATUS_TEXT[status] || statusWord}</span>
            </div>
            ${showProgress ? `
                <div class="${p}-download-progress">
                    <div class="${p}-download-bar" style="width: ${status === 'pending' || status === 'finishing' ? 100 : percent}%"></div>
                </div>
            ` : ''}
            <div class="${p}-download-info">
                <span class="${p}-download-percent">
                    ${status === 'downloading' ? `${percent}% - ${downloaded} / ${total}` : ''}
                    ${downloadRateText(dl) ? ` · ${escapeHtml(downloadRateText(dl))}` : ''}
                    ${status === 'downloading' && dl.started_over ? ' · started over: the server would not resume' : ''}
                    ${status === 'pending' ? waitingText(dl) : ''}
                    ${status === 'paused' ? `Paused - ${downloaded} / ${total}` : ''}
                    ${status === 'paused' && dl.error ? ` · ${escapeHtml(dl.error)}` : ''}
                    ${status === 'finishing' ? `Adding to library... ${total}` : ''}
                    ${status === 'complete' ? `${total}` : ''}
                    ${status === 'complete' && dl.filed ? ` · ${escapeHtml(dl.filed)}` : ''}
                    ${status === 'error' ? escapeHtml(dl.error || 'Download failed') : ''}
                    ${status === 'error' && pageUrl
                        ? ` <a class="mm-download-page-link" href="${escapeHtml(pageUrl)}" target="_blank" rel="noopener">Open on Civitai</a>`
                        : ''}
                    ${status === 'cancelled' ? 'Download cancelled' : ''}
                </span>
                <div class="${p}-download-actions">
                    ${controls}
                    ${retry}
                    ${showCancel ? `
                        <button class="mm-btn mm-btn-small danger" data-action="downloads.cancel"${dataAttributes({ fileId: downloadKey(dl.file_id) })}>Cancel</button>
                    ` : ''}
                    ${showDismiss ? `
                        <button class="mm-btn mm-btn-small secondary" data-action="downloads.dismiss"${dataAttributes({ fileId: downloadKey(dl.file_id) })}>Dismiss</button>
                    ` : ''}
                </div>
            </div>
        </div>
    `;
}

function createDownloads(scope) {
    const items = {};          // file id -> the server's progress (#374)
    // The list's order, as the server keeps it: the order downloads were
    // added in, which ↑/↓ change - never their state, so no row moves when
    // one is paused or resumed. (An object's number keys come out sorted.)
    let sequence = [];
    const panels = new Set();  // tab prefixes with a panel on the page
    const completed = [];      // callbacks, each given a download once it is in the library
    const batchDone = [];      // callbacks, once nothing is left running
    const changed = [];        // callbacks, after each look at the list - the Resources dialog's
    // Dismissed here, and asked of the server to forget. A poll already on its
    // way can still carry one; it is not taken back unless it starts again.
    const dismissed = new Set();
    let poll = null;
    // Between two looks, a quick one (#477): a LoRA is here in a second or two,
    // and its row in the Resources dialog showed one number on the way.
    let quick = null;
    let quickOut = false;      // asked, and not answered yet: one at a time
    const quickRows = [];      // { shows, draw }: who draws a row between looks
    /** Ask for the list each TIMING.poll - unless asking already, or the list has stopped (#186). */
    const follow = () => {
        if (!scope.live) return;
        if (!poll) poll = setInterval(tick, TIMING.poll);
        if (!quick) quick = setInterval(quickLook, TIMING.downloadQuick);
    };
    const unfollow = () => {
        clearInterval(poll);
        clearInterval(quick);
        poll = quick = null;
    };
    let landed = false;        // a download reached the library in this batch
    // The list looked at once. At the first look every finished download
    // counts as arrived; it was finished before this page (#193).
    let looked = false;
    const finished = (dl) => ['complete', 'error', 'cancelled'].includes(dl.status);

    const running = (dl) => dl.status === 'downloading' || dl.status === 'pending'
        || dl.status === 'finishing' || (dl.status === 'complete' && !dl.synced);
    const starting = new Set();  // clicked, and the server has not answered yet
    /** The files in the list's order: the server's, then any it has not ordered yet. */
    const listOrder = () => {
        const ordered = new Set(sequence);
        return [...sequence.filter((id) => items[id]), ...Object.keys(items).map(Number).filter((id) => !ordered.has(id))];
    };
    /** A file's state as a Download button reads it (downloadState): landed, not yet in the library, is finishing. */
    const comingStatus = (id) => {
        const status = store.status(id);
        return status === 'complete' && !items[id]?.synced ? 'finishing' : status;
    };

    /** Every Download button on the page, as its file's download stands. */
    function renderButtons() {
        for (const button of document.querySelectorAll('[data-download-file]')) {
            const state = downloadButtonState(Number(button.getAttribute('data-download-file')), isTryPaid(button));
            button.disabled = state.disabled;
            button.textContent = state.label;
        }
    }

    function render() {
        const listed = sequence.filter((id) => items[id]);
        const downloads = [...listed, ...Object.keys(items).map(Number).filter((id) => !listed.includes(id))]
            .map((id) => items[id]);
        const lastPlace = Math.max(0, ...downloads.map((d) => d.queue_position || 0));
        downloads.forEach((d) => { d.last_in_queue = d.status === 'pending' && d.queue_position === lastPlace; });

        const active = downloads.filter(d => d.status === 'downloading' || d.status === 'finishing').length;
        const queued = downloads.filter(d => d.status === 'pending').length;
        const paused = downloads.filter(d => d.status === 'paused').length;
        const done = downloads.filter(finished).length;
        const summary = [active && `${active} downloading`, queued && `${queued} pending`,
                         paused && `${paused} paused`, done && `${done} finished`].filter(Boolean).join(', ')
            || `${downloads.length} total`;

        renderButtons();
        for (const prefix of panels) {
            const panel = document.getElementById(`${prefix}_downloads`);
            const list = document.getElementById(`${prefix}_download_list`);
            const summaryEl = document.getElementById(`${prefix}_downloads_summary`);
            const dismissAll = document.getElementById(`${prefix}_downloads_dismiss_all`);
            const pauseAll = document.getElementById(`${prefix}_downloads_pause_all`);
            const resumeAll = document.getElementById(`${prefix}_downloads_resume_all`);
            if (panel) panel.style.display = downloads.length ? 'block' : 'none';
            if (dismissAll) dismissAll.style.display = done ? '' : 'none';
            if (pauseAll) pauseAll.style.display = active + queued ? '' : 'none';
            if (resumeAll) resumeAll.style.display = paused ? '' : 'none';
            if (!list) continue;
            if (summaryEl) summaryEl.textContent = summary;
            list.innerHTML = downloads.map(dl => renderDownloadItem(dl, prefix)).join('');
        }
    }

    /** Coming, or about to: pressed, a download reads pending until its bytes come. */
    const moving = (dl) => dl?.status === 'downloading' || dl?.status === 'pending';

    /**
     * How far the downloads are, for the rows drawn between two looks. It takes
     * the answer for one still queued or coming, as it was: one that has ended,
     * been paused or joined the list is the next look's, with the panels, the
     * chips and what a landing sets off.
     */
    async function quickLook() {
        if (quickOut || !Object.values(items).some((dl) => moving(dl) && quickRows.some((r) => r.shows(dl.file_id)))) return;
        quickOut = true;
        try {
            const result = await apiCall({ endpoint: '/model-manager/civitai/download/progress' });
            for (const dl of result.downloads || []) {
                if (moving(items[dl.file_id]) && moving(dl)) items[dl.file_id] = dl;
            }
            quickRows.forEach((r) => r.draw());
        } catch (e) {
            // The look each second asks too, and says what failed.
        } finally {
            quickOut = false;
        }
    }

    let asked = 0;               // looks, numbered as they are asked, and a control's answers, as they come
    let newest = 0;              // the newest taken in
    /** A look at the list; or a control's `answer`, taken in as one, with all that a landing in it sets off (#221). */
    async function tick(answer = null) {
        const number = ++asked;
        try {
            const result = answer || await apiCall({ endpoint: '/model-manager/civitai/download/progress' });
            if (!result.success || !result.downloads) return;
            // One that comes after a newer one says what was: a download landed since would be put
            // back to downloading, with no look to come once nothing else runs.
            if (number < newest) return;
            newest = number;
            // The list is the server's: one it no longer has is gone here too.
            const listed = new Set(result.downloads.map((dl) => dl.file_id));
            for (const id of Object.keys(items)) {
                if (!listed.has(items[id].file_id)) delete items[id];
            }
            sequence = result.downloads.map((dl) => dl.file_id);
            for (const dl of result.downloads) {
                if (dismissed.has(dl.file_id)) {
                    if (finished(dl)) continue;
                    dismissed.delete(dl.file_id);         // started again
                }
                const prev = items[dl.file_id];
                // The file lands well before its database row does; until
                // `synced` the model is not in the library yet.
                const arrived = dl.status === 'complete' && dl.synced && !(prev && prev.synced);
                items[dl.file_id] = dl;
                if (arrived) {
                    landed = true;
                    for (const callback of completed) {
                        try { callback(dl); } catch (e) { console.error('[ModelManager] Download callback:', e); }
                    }
                }
            }
            render();
            told();

            if (!Object.values(items).some(running)) {
                unfollow();
                // Once per batch - re-scanning walks every model directory,
                // so there is no point doing it per file.
                if (landed) {
                    landed = false;
                    // Not for what was finished before the page: each load
                    // refreshed Forge's lists, while one stayed listed.
                    if (looked) refreshWebUiModelLists();
                    for (const callback of batchDone) {
                        try { callback(); } catch (e) { console.error('[ModelManager] Download callback:', e); }
                    }
                }
            }
            looked = true;
        } catch (e) {
            console.error('[ModelManager] Download poll error:', e);
        }
    }

    /** A press of Resume, Pause or another of the list's buttons that came to nothing, and why. */
    const refused = (why) => showNotice(`Nothing was changed in the downloads: ${why || 'the server did not answer'}.`);

    function told() {
        for (const callback of changed) {
            try { callback(); } catch (e) { console.error('[ModelManager] Download callback:', e); }
        }
    }

    const store = {
        /** Draw the list in this tab's panel: `<prefix>_downloads` and the ids inside it. */
        // Each answers how to take it back: a tab that stops does (#183).
        addPanel: (prefix) => { panels.add(prefix); render(); return () => panels.delete(prefix); },
        onComplete: (callback) => {
            completed.push(callback);
            return () => { if (completed.includes(callback)) completed.splice(completed.indexOf(callback), 1); };
        },
        onBatchDone: (callback) => { batchDone.push(callback); },
        /** Called after each look at the list, after a control's answer, and when one is added or dismissed. */
        onChange: (callback) => { changed.push(callback); },
        /** Rows drawn between two looks too: `shows(fileId)` whether one is on screen, `draw()` them. */
        onQuickLook: (shows, draw) => { quickRows.push({ shows, draw }); },
        /** A file's download as the server last said, or undefined. */
        progress: (fileId) => items[fileId],
        /**
         * The file of a download of this version on its way, the first in the
         * list's order, or null: one started elsewhere - the Civitai Browser,
         * say - that a chip or a Resources row then follows (#206). The list's
         * version ids are numbers; the page's records are kept under strings.
         */
        comingFile: (versionId) => {
            const found = listOrder().find((id) => String(items[id].version_id) === String(versionId)
                                                   && ON_ITS_WAY.has(comingStatus(id)));
            return found === undefined ? null : found;
        },
        /** The files of every download on its way, in the list's order (#206). */
        comingFiles: () => listOrder().filter((id) => ON_ITS_WAY.has(comingStatus(id))),
        /** Whether a download in the list still runs: Forge is told of a batch once none does (#504). */
        busy: () => Object.values(items).some(running),

        /** Follow a download the server has accepted. */
        track: (progress) => {
            if (!progress || progress.file_id == null) return;
            dismissed.delete(progress.file_id);
            items[progress.file_id] = progress;
            if (!sequence.includes(progress.file_id)) sequence.push(progress.file_id);
            render();
            told();
            follow();
        },

        /**
         * Ask for a version, and follow it. Returns the server's answer, with
         * its HTTP status. `newerIfGone`: the model's newest version if this
         * one is gone from Civitai - what the Resources dialog asks for.
         * `tryPaid`: a paid version, tried whatever this side would refuse (#436).
         */
        start: async function start(modelId, versionId, fileId,
                                    { newerIfGone = false, fileName, sizeKb, tryPaid = false } = {}) {
            // Without a file the server names it, and answers with any
            // download of it already on its way.
            const key = downloadKey(fileId);
            if (key !== null && onItsWay(key)) return { success: false, error: 'Already downloading' };
            if (key !== null) starting.add(key);
            renderButtons();
            try {
                const form = new FormData();
                if (modelId) form.append('model_id', modelId);
                form.append('version_id', versionId);
                // Omitted when unknown, which leaves the backend on the primary.
                if (fileId !== undefined && fileId !== null) form.append('file_id', fileId);
                if (newerIfGone) form.append('newer_if_gone', 'true');
                if (tryPaid) form.append('try_paid', 'true');
                // Named by model and version, it is queued at once, and Civitai
                // asked at its turn (#223): until then the row shows these.
                if (fileName) form.append('file_name', fileName);
                if (Number(sizeKb) > 0) form.append('size_kb', String(Number(sizeKb)));
                const response = await fetch('/model-manager/civitai/download', { method: 'POST', body: form });
                const result = await response.json();
                starting.delete(key);
                if (result.success && result.progress) store.track(result.progress);
                return { ...result, status: response.status };
            } finally {
                starting.delete(key);
                renderButtons();
            }
        },

        /** Where a file's download stands: 'starting', the server's status, or undefined. */
        status: (fileId) => (starting.has(Number(fileId)) ? 'starting'
            : items[fileId]?.status),

        /**
         * Steer the downloads (pause, resume, start_now, up, down, pause_all,
         * resume_all): the server's answer is the list afresh, and one that
         * starts something running polls again.
         */
        control: async function control(action, fileId = 0) {
            try {
                const form = new FormData();
                form.append('action', action);
                form.append('file_id', fileId);
                const response = await fetch('/model-manager/civitai/download/control', { method: 'POST', body: form });
                const result = await response.json();
                await tick(result);          // the dialog's rows and the chips too, not at the next look (#221)
                if (Object.values(items).some(running)) follow();
                if (!result.success) refused(result.error);
                return result;
            } catch (e) {
                console.error('[ModelManager] Download control error:', e);
                refused();
                return { success: false, error: String(e) };
            }
        },

        cancel: async function cancel(fileId) {
            try {
                const form = new FormData();
                form.append('file_id', fileId);
                await fetch('/model-manager/civitai/download/cancel', { method: 'POST', body: form });
                // A waiting or paused one is cancelled at once, and nothing
                // may be polling to show it: the list is asked for now.
                await tick();
            } catch (e) {
                console.error('[ModelManager] Cancel error:', e);
            }
        },

        /** Take a finished download off the list, here and on the server. */
        dismiss: (fileId) => store.forget([fileId], fileId),

        /** Take every finished download off the list. */
        dismissFinished: () => store.forget(
            Object.values(items).filter(finished).map((dl) => dl.file_id), 0),

        // The server forgets them too: it kept every download until the WebUI
        // restarted, and the next poll brought back what was dismissed here.
        forget: async function forget(fileIds, asked) {
            for (const id of fileIds) {
                dismissed.add(id);
                delete items[id];
            }
            render();
            // The chips and the Resources dialog too: a dismissed download's
            // chip kept "download failed" under it, no poll left to redraw it (#206).
            told();
            try {
                const form = new FormData();
                form.append('file_id', asked);
                await fetch('/model-manager/civitai/download/dismiss', { method: 'POST', body: form });
            } catch (e) {
                console.error('[ModelManager] Dismiss error:', e);
            }
        },

        get: (fileId) => items[fileId],
    };

    // The list as the server has it, once, when the page loads: after a
    // restart its paused downloads are there to resume - and in a page opened
    // while downloads run, they are followed. It used to be asked for only
    // once a download was started in this page, so neither was ever shown.
    if (typeof fetch === 'function') {
        tick().then(() => {
            if (Object.values(items).some(running)) follow();
        });
    }

    // The tabs' panels are drawn by Gradio after this runs, and redrawn
    // empty whenever it re-renders them: with downloads to show and a panel
    // empty, they are drawn again. A paused download is not running, so no
    // poll comes to draw it - after a restart the panel stayed hidden. Once a
    // panel holds its rows nothing is written, so this cannot set off the
    // next update itself (quiet_updates_test.mjs).
    if (typeof onAfterUiUpdate === 'function') {
        scope.afterUpdate(() => {
            if (!Object.keys(items).length) return;
            const empty = [...panels].some((prefix) => {
                const list = document.getElementById(`${prefix}_download_list`);
                return list && !list.children.length;
            });
            if (empty) render();
        });
    }

    // What the panels' buttons do - a row's, and Pause all, Resume all and
    // Dismiss all in the tabs' markup; a file 0 is all of them.
    scope.provide('downloads.control', ({ control, fileId }) => store.control(control, downloadKey(fileId) ?? 0));
    scope.provide('downloads.cancel', ({ fileId }) => store.cancel(downloadKey(fileId)));
    scope.provide('downloads.dismiss', ({ fileId }) => store.dismiss(downloadKey(fileId)));
    scope.provide('downloads.dismissFinished', () => store.dismissFinished());
    // Stopped with the last tab that downloads (#186): the poll too, which
    // ran on while a download did.
    scope.onStop(unfollow);
    return store;
}

let downloadsPanel = null;
const waiting = [];         // what follows the list once it runs

/**
 * The downloads list, started by the tabs that download - the Model Manager
 * and the Civitai Browser (#182). Send's Resources dialog and chips download
 * through it, and only while it runs. It used to start with the first module
 * to ask, and the Queue alone, through Send, asked for the list. It stops
 * with the last of them (#186): null again, Download offered nowhere.
 */
export function start(scope) {
    if (downloadsPanel) return;
    downloadsPanel = createDownloads(scope);
    scope.onStop(() => { downloadsPanel = null; });
    waiting.splice(0).forEach((follow) => follow(downloadsPanel));
}

/** The downloads both tabs show (see above): null until a tab that downloads has started it. */
export function downloads() {
    return downloadsPanel;
}

/** `follow(list)` once the downloads list runs - now, if it does. */
export function whenDownloading(follow) {
    if (downloadsPanel) follow(downloadsPanel);
    else waiting.push(follow);
}
