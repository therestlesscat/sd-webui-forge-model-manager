/**
 * The long job: Sync with Civitai (#92) - the Model Manager's
 * buttons and the dialogs behind them, starting a job, following it, cancelling
 * it, and finding one still running when the page loads, or is looked at again.
 * One of each kind at a time, as the server runs them (model_manager/jobs.py).
 * They lived in the Model Manager's script; a note's button opens their
 * dialog (showSyncDialog). Scan Disk was the other, until every sync came to
 * walk the library itself (0.48).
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
const { TIMING, apiCall, apiUrl, escapeHtml, setText } = await shared('core.mjs');
const { refreshWebUiModelLists } = await shared('forge.mjs');

/** A sync that changed files refreshes Forge's lists in line (#321): through forge.mjs. */
export const STARTS = ['forge.mjs'];
const { ask, openDialog } = await shared('dialog.mjs');
const { showNotice } = await shared('notices.mjs');

// What the Model Manager connects the jobs to (connectJobs): its status line;
// its grid and the base models listed for it, loaded again once a job has
// changed the library; and its filters and how many models they match, for a
// sync of "these results".
const UNCONNECTED = { setStatus: () => {}, loadModels: () => {}, loadBaseModelOptions: () => {},
                      getFilters: () => ({}), gridTotal: () => 0 };
let setStatus = UNCONNECTED.setStatus;
let loadModels = UNCONNECTED.loadModels;
let loadBaseModelOptions = UNCONNECTED.loadBaseModelOptions;
let getFilters = UNCONNECTED.getFilters;
let gridTotal = UNCONNECTED.gridTotal;

/**
 * Connect the jobs to the Model Manager's status line and grid: it calls this
 * as it starts, and what this answers as it stops (#183) - a sync's progress
 * then calls nothing of it.
 */
export function connectJobs(tab) {
    ({ setStatus, loadModels, loadBaseModelOptions, getFilters, gridTotal } = { ...UNCONNECTED, ...tab });
    return () => connectJobs(UNCONNECTED);
}

// Sync state
let isSyncing = false;
let syncPollInterval = null;
// The service's scope while it runs (#186): the sync's poll, and the
// Model Manager's sync controls, go through it, and go with it.
let jobsScope = null;

/** Follow the sync's progress, each TIMING.poll, unless it is followed already or this service has stopped. */
function pollSync() {
    if (!syncPollInterval && jobsScope?.live) syncPollInterval = jobsScope.every(pollSyncProgress, TIMING.poll);
}

// ==================== THE SYNC'S LOG ====================
// Every line the extension writes to the console while a sync runs
// (model_manager/console.py), in a panel that stands in for the grid until
// hidden - the walk, each file looked up, each gallery, every error.

const LOG_KEPT = 2000;              // lines the panel keeps, as the server does
let logNext = null;                 // the console line to ask from next; null: from the sync's start
// What reads as an error, or a warning, in a line said for the console.
const LOG_ERROR = new RegExp('\\b(error|failed|could not|cannot|exception|traceback)\\b', 'i');
const LOG_WARN = new RegExp('\\bwarning\\b', 'i');

/** Show the log in place of the grid, or the grid again; Log brings a hidden log back. */
function showSyncLog(show) {
    const panel = document.getElementById('mm_sync_log');
    const button = document.getElementById('mm_sync_log_btn');
    const lines = document.getElementById('mm_sync_log_lines');
    if (panel) panel.hidden = !show;
    document.getElementById('model_manager_app')?.classList.toggle('mm-log-open', show);
    if (button) button.style.display = !show && lines?.childElementCount ? '' : 'none';
}

/** A sync begins, or is found running: its log from its first line, shown. */
function startSyncLog() {
    logNext = null;
    const lines = document.getElementById('mm_sync_log_lines');
    if (lines) lines.textContent = '';
    showSyncLog(true);
}

/** Add lines to the log, following them down unless the reader has scrolled up. */
function appendSyncLog(lines) {
    const box = document.getElementById('mm_sync_log_lines');
    if (!box || !lines || !lines.length) return;
    const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 8;
    const rows = document.createDocumentFragment();
    for (const line of lines) {
        const row = document.createElement('div');
        row.className = 'mm-sync-log-line'
            + (LOG_ERROR.test(line.text) ? ' mm-sync-log-error' : LOG_WARN.test(line.text) ? ' mm-sync-log-warn' : '');
        const time = document.createElement('span');
        time.className = 'mm-sync-log-time';
        time.textContent = line.time;
        const text = document.createElement('span');
        text.className = 'mm-sync-log-text';
        text.textContent = line.text;
        row.append(time, text);
        rows.appendChild(row);
    }
    box.appendChild(rows);
    while (box.childElementCount > LOG_KEPT) box.firstElementChild.remove();
    if (atEnd) box.scrollTop = box.scrollHeight;
}

// ==================== SYNC FUNCTIONS ====================

// Start sync with Civitai
/**
 * Identify files by hashing them, and ask Civitai what they are.
 *
 * `targets` picks which of the files on disk to read: all of them, only the
 * ones that already resolve to a Civitai model, or only the ones that do not.
 * `walk` is what the walk every sync starts with does besides: rereadHeaders,
 * moveMisplaced, forgetUnseen.
 */
async function startSync(targets = 'all', keepImageCount = false, walk = {}) {
    if (isSyncing) return;

    isSyncing = true;
    updateSyncUI(true);
    setStatus(`Starting force sync (${targets})...`);

    try {
        const bodyData = `force=true&targets=${encodeURIComponent(targets)}&keep_image_count=${keepImageCount}`
            + `&reread_headers=${!!walk.rereadHeaders}&move_misplaced=${!!walk.moveMisplaced}`
            + `&forget_unseen=${!!walk.forgetUnseen}`;
        console.log('[ModelManager] Sending sync request with body:', bodyData);

        const response = await fetch('/model-manager/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: bodyData
        });

        const data = await response.json();

        if (data.success) {
            startSyncLog();
            // Start polling for progress
            pollSync();
        } else {
            setStatus('Sync failed: ' + (data.error || 'Unknown error'), true);
            isSyncing = false;
            updateSyncUI(false);
        }
    } catch (error) {
        console.error('[ModelManager] Sync error:', error);
        setStatus('Sync error: ' + error.message, true);
        isSyncing = false;
        updateSyncUI(false);
    }
}

// Poll sync progress
async function pollSyncProgress() {
    try {
        // With the console's lines since the last poll: -1, from the sync's start.
        const data = await apiCall({ endpoint: '/model-manager/sync/progress', params: { since: logNext ?? -1 } });
        if (data.success && Array.isArray(data.log)) {
            appendSyncLog(data.log);
            logNext = data.log_next;
        }

        if (data.success && data.progress) {
            const p = data.progress;

            // Update progress bar
            const percent = p.total > 0 ? (p.processed / p.total * 100) : 0;
            const fillEl = document.getElementById('mm_sync_fill');
            const textEl = document.getElementById('mm_sync_text');

            if (fillEl) fillEl.style.width = percent + '%';
            if (textEl) {
                // No total yet while the walk every sync starts with runs:
                // it says its own progress, and a "0/0" before it said nothing.
                textEl.textContent = p.cancelling && !p.is_complete
                    ? `Cancelling: ${p.processed}/${p.total} done - finishing what is in progress`
                    : p.total > 0
                        ? `Syncing: ${p.processed}/${p.total} - ${p.current_model || 'Preparing...'}`
                        : (p.current_model || 'Preparing...');
            }

            // Update status
            setStatus(p.cancelling
                ? `Cancelling the sync: no new file starts, the ones in progress finish first - ${p.synced} synced so far`
                : `Sync: ${p.synced} synced, ${p.not_found} not found, ${p.skipped} skipped, ${p.errors} errors`);

            // Check if complete
            if (p.is_complete) {
                clearInterval(syncPollInterval);
                syncPollInterval = null;
                isSyncing = false;
                updateSyncUI(false);

                // Show final status
                const errorInfo = p.errors > 0 ? ` (${p.error_messages.slice(-3).join('; ')})` : '';
                // What the walk every sync starts with did to the library.
                const fileInfo = (p.added ? `, ${p.added} new on disk` : '')
                    + (p.removed ? `, ${p.removed} gone from disk` : '')
                    + (p.found_twice ? `, ${p.found_twice} found again by another path` : '')
                    + (p.kept_unseen ? `, ${p.kept_unseen} kept: their folder is not there` : '')
                    + (p.moved ? `, ${p.moved} moved into their type's folder` : '')
                    + (p.not_moved ? `, ${p.not_moved} left where ${p.not_moved === 1 ? 'it was' : 'they were'} (a file of that name is already there)` : '');
                setStatus(`Sync ${p.cancelled ? 'cancelled' : 'complete'}: ${p.synced} synced, ${p.not_found} not found, ${p.skipped} skipped${fileInfo}, ${p.errors} errors${errorInfo}`);
                loadBaseModelOptions();

                // Reload models to show updated data
                if (p.synced > 0 || p.added > 0 || p.removed > 0 || p.found_twice > 0 || p.moved > 0) {
                    setTimeout(loadModels, 500);
                }
                // Files found, forgotten or moved: Forge's lists too (#193). Only
                // then - a sync that changed no file, whatever was ticked, does not.
                if (p.added > 0 || p.removed > 0 || p.moved > 0) refreshWebUiModelLists();
            }
        }
    } catch (error) {
        console.error('[ModelManager] Progress poll error:', error);
    }
}

// Cancel sync
async function cancelSync() {
    // Pressed once: what is in progress finishes, and the poll says so.
    const button = document.getElementById('mm_sync_cancel_btn');
    if (button) {
        button.disabled = true;
        setText(button, 'Cancelling...');
    }
    try {
        await fetch('/model-manager/sync/cancel', { method: 'POST' });
        setStatus('Cancelling the sync: no new file starts, the ones in progress finish first...');
    } catch (error) {
        console.error('[ModelManager] Cancel error:', error);
    }
}

/**
 * Refresh Civitai data for models that were already identified.
 *
 * "Sync with Civitai" hashes every file to work out what it is. Once that
 * has happened the answer is stored, so this only re-reads the metadata,
 * a hundred models per request. Images are optional because they are the
 * slow half - they cannot be batched.
 */
// The sync dialog asks two questions - which models, and how much of each -
// and answers a third before either is committed to: what it will cost. The
// estimate comes from the server, counted by the same code that does the
// batching, so the figure cannot drift from what actually happens.

let syncEstimateTimer = null;
let syncResultFilters = null;   // the filter bar as the dialog opened, for the "these results" scope
let syncImagesBefore = null;        // Images as it was before a scope that locks it
let syncEstimateAsked = 0;          // the newest estimate: an older answer, arriving late, is dropped
// How many each choice takes, drawn beside it; and the files of each of Force sync's.
const syncCounts = { all: null, results: null, stale: {}, force: null };

const picked = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value;
const several = (count, what) => `${(count || 0).toLocaleString()} ${what}${count === 1 ? '' : 's'}`;

/** What a Force sync reads, in files: the sync's own walk may find more. */
function forceSyncText(mode) {
    if (!syncCounts.force) return 'Reads your model folders, then each file in full.';
    const files = several(syncCounts.force[mode === 'all' ? 'total' : mode], 'file');
    // Why they are unidentified: asked before, Civitai will mostly answer the same.
    const { never_asked: never = 0, asked_not_found: before = 0 } = syncCounts.force;
    const split = mode === 'unidentified' ? `: ${never.toLocaleString()} never asked about, ${before.toLocaleString()} asked before` : '';
    return `${files} to read in full${split}. Plus any ${mode === 'identified' ? 'that are new or changed' : 'new to the library'}.`;
}

/** What a refresh takes and costs. New files are counted by the sync, once its walk has found them (#369). */
function refreshText({ versions, requests }) {
    return (versions ? `${several(versions, 'model')}, ${several(requests.total, 'request')} to Civitai.` : 'No model to refresh.')
        + ' New or changed files are read and looked up too.';
}

/** The count beside each choice, and beside each of the two choices' own. */
function drawSyncCounts() {
    const said = (count) => (typeof count === 'number' ? count.toLocaleString() : '');
    const force = { all: syncCounts.force?.total, identified: syncCounts.force?.identified,
                    unidentified: syncCounts.force?.unidentified };
    const beside = { mm_scope_all: syncCounts.all, mm_scope_results: syncCounts.results,
                     mm_scope_stale: syncCounts.stale[picked('mm_sync_stale_days')],
                     mm_scope_force: force[picked('mm_sync_force_mode')] };
    for (const [id, count] of Object.entries(beside)) setText(document.getElementById(id), said(count));
    for (const [name, counts] of [['mm_sync_stale_days', syncCounts.stale], ['mm_sync_force_mode', force]]) {
        for (const radio of document.querySelectorAll(`input[name="${name}"]`)) {
            setText(radio.parentElement.querySelector('.mm-settings-count'), said(counts[radio.value]));
        }
    }
}

/** Under the fold: how many of its options are on, and how many files Move files would move. */
function drawMoreState() {
    const on = ['mm_sync_reread', 'mm_sync_move', 'mm_sync_forget']
        .filter((id) => document.getElementById(id)?.checked).length;
    setText(document.getElementById('mm_sync_more_state'), (on ? `${on} on` : 'none on')
        + (misplaced.failed ? `, could not look for files in another type's folder`
            : misplaced.movable ? `, ${several(misplaced.movable, 'file')} in another type's folder` : ''));
}

function syncDialogChoice() {
    const scope = picked('mm_sync_scope') || 'new';
    return {
        scope,
        staleDays: scope === 'stale'
            ? parseInt(picked('mm_sync_stale_days') || '7', 10)
            : 0,
        images: document.getElementById('mm_sync_images')?.checked || false,
        // As many images as each model has, unless the first page is chosen (#103).
        // Under Never synced that choice is locked: a changed file's model gets back as many as it has.
        keepImageCount: scope === 'new'
            || picked('mm_sync_images_count') !== 'first',
        // What the walk every sync starts with does besides (walk_library).
        rereadHeaders: document.getElementById('mm_sync_reread')?.checked || false,
        moveMisplaced: document.getElementById('mm_sync_move')?.checked || false,
        forgetUnseen: document.getElementById('mm_sync_forget')?.checked || false,
        // A force sync reads files rather than asking about ids, so it is a
        // scope of its own rather than a depth.
        forceMode: scope === 'force'
            ? (picked('mm_sync_force_mode') || 'all')
            : null,
    };
}

/**
 * "These results": the filter bar as it stood when the dialog opened, which
 * the cost and the sync both send - the server finds the files (#355).
 */
function resultFilters() {
    if (!syncResultFilters) syncResultFilters = getFilters();
    return syncResultFilters;
}

const NEVER_SYNCED = 'Reads your model folders, then each new or changed file in full. No other model is refreshed.';

/**
 * Ask the server what the current choice would cost, and show it.
 *
 * Debounced, because every control in the dialog calls it. Until the answer
 * is in, the line does not go on saying what the choice before would cost.
 */
function refreshSyncEstimate() {
    clearTimeout(syncEstimateTimer);
    const asked = ++syncEstimateAsked;
    const now = syncDialogChoice();
    const estimateEl = document.getElementById('mm_sync_estimate');
    setText(estimateEl, now.scope === 'new' ? NEVER_SYNCED : 'Estimating...');
    if (now.scope === 'new') {
        // Nor the costs, and the notice of images deleted, of the choice before.
        setText(document.getElementById('mm_cost_metadata'), '');
        showImageOptions(null, now);
    }
    syncEstimateTimer = setTimeout(async () => {
        const choice = syncDialogChoice();
        const params = {
            include_images: choice.images,
            keep_image_count: choice.keepImageCount,
            stale_days: choice.staleDays,
        };
        if (choice.scope === 'results') Object.assign(params, resultFilters(), { scope: 'results' });
        // Costed in files: it is bound by reading them. Its images are in requests, as any.
        if (choice.forceMode) params.force_mode = choice.forceMode;
        try {
            const data = await apiCall({ endpoint: '/model-manager/sync/estimate', params });
            if (!data?.success) throw new Error(data?.error || 'no answer');

            const { estimate } = data;
            // The library's own counts are no one choice's: drawn from any answer.
            syncCounts.all = estimate.all_versions;
            syncCounts.force = data.unidentified || null;
            for (const window of data.windows || []) syncCounts.stale[window.days] = window.versions;
            drawSyncCounts();
            if (asked !== syncEstimateAsked) return;

            // Requests, not minutes: how long they take depends on the rate
            // limit, the round trip and any retries - none of which this knows,
            // and two of which differ from one machine to the next. Metadata's
            // are with the checkpoints' trained/merged check and the lookup by
            // hash of each model's versions (#229): the total counts them.
            const refresh = !choice.forceMode && choice.scope !== 'new';
            const { metadata, checkpoints = 0, lookups = 0 } = estimate.requests;
            setText(document.getElementById('mm_cost_metadata'),
                    refresh ? several(metadata + checkpoints + lookups, 'request') : '');
            showImageOptions(choice.forceMode ? data.force_images : estimate.image_options, choice);
            if (choice.forceMode) setText(estimateEl, forceSyncText(choice.forceMode));
            else if (refresh) setText(estimateEl, refreshText(estimate));
        } catch (error) {
            console.error('[ModelManager] Sync estimate failed:', error);
            if (asked === syncEstimateAsked && choice.scope !== 'new') {
                setText(estimateEl, 'Could not work out what this costs. The sync can still be started.');
                // Nor the figures of the choice before.
                setText(document.getElementById('mm_cost_metadata'), '');
                showImageOptions(null, choice);
            }
        }
    }, TIMING.estimate);
}

/**
 * The Images choice (#103): what each way of refetching costs, and, where
 * images are asked for, the notice under it. `options` is the server's
 * (image_options, or force_images for a force sync), or null where it has
 * no figure: Never synced, whose files the sync's own walk finds, and a cost
 * that could not be worked out - where the first page still says it deletes.
 */
function showImageOptions(options, { scope, images, keepImageCount }) {
    const cost = (option) => (scope === 'new' || !option ? '' : several(option.requests, 'request'));
    setText(document.getElementById('mm_cost_images_kept'), cost(options?.kept));
    setText(document.getElementById('mm_cost_images_first'), cost(options?.first));
    if (options) setText(document.getElementById('mm_sync_images_first_label'), `First ${options.page} images per model`);
    const notice = document.getElementById('mm_sync_images_notice');
    if (!notice) return;
    const said = notice.hidden ? '' : notice.textContent;
    const deletes = options ? deletedImages(options)
        : 'This deletes the images stored past the first page of each version. How many could not be worked out.';
    notice.hidden = scope === 'new' || !images || keepImageCount || !deletes;
    if (notice.hidden) return;
    setText(notice, deletes);
    // What deletes images is read before Start: in a short window this side
    // scrolls. Once: not at each change after it.
    if (notice.textContent !== said) notice.scrollIntoView?.({ block: 'nearest' });
}

/**
 * What the first page of images deletes (#103), in words, or '' for nothing:
 * how many stored images go - and that they can still be seen, Load More
 * fetching them again. `one` words it for a single model: its Sync button.
 */
function deletedImages(options, { one = false } = {}) {
    const { images = 0, versions = 0 } = options?.deletes || {};
    if (!images) return '';
    return (one
        ? `This deletes ${images.toLocaleString()} of this model's stored images, past the first ${options.page} of each version.`
        : `This deletes ${images.toLocaleString()} stored images from your library: `
          + `${versions.toLocaleString()} ${versions === 1 ? 'version has' : 'versions have'} more than ${options.page} each.`)
        + ' You can still see them as usual - Load More fetches them from Civitai again; only the stored copies go.';
}

/**
 * The question a model's Sync asks first (#103): as many images as each of
 * its versions has - chosen to start with - or the first page of each;
 * each costed in requests, with the notice
 * of what the choice does. Resolves to { keep }, or null for Cancel.
 * `options` is the estimate's image_options over the model's files.
 */
export async function askImageCount(options) {
    const cost = (option) => `~${(option?.requests || 0).toLocaleString()} req`;
    const answer = await ask({
        className: 'mm-image-count-dialog',
        title: 'Sync this model',
        choices: [
            { label: 'As many images as it has now', value: 'kept', note: cost(options.kept), checked: true },
            { label: `First ${options.page} images of each version`, value: 'first', note: cost(options.first) },
        ],
        note: ({ choice }) => [choice === 'first' ? deletedImages(options, { one: true }) : '',
            "The images synced won't necessarily be the ones you have now: Civitai's order changes as new images arrive."]
            .filter(Boolean).join(' '),
        buttons: [{ label: 'Cancel', value: false }, { label: 'Sync', value: true, type: 'primary' }],
    });
    return answer?.value ? { keep: answer.choice !== 'first' } : null;
}

/**
 * "These search results" only means something once a search has run: before
 * that it would sync nothing, or quietly everything. Disabled then, and
 * counted once there is one, without waiting to be picked: how many models
 * that sync would refresh, as All models counts its own.
 */
async function syncDialogResultsScope() {
    const radio = document.querySelector('input[name="mm_sync_scope"][value="results"]');
    if (!radio) return;
    radio.disabled = !gridTotal();
    syncCounts.results = null;
    drawSyncCounts();
    if (radio.disabled) return;
    const filters = resultFilters();
    try {
        const data = await apiCall({ endpoint: '/model-manager/sync/estimate', params: { ...filters, scope: 'results' } });
        // The dialog opened again since, over another search: its own answer draws the count.
        if (!data?.success || filters !== syncResultFilters) return;
        syncCounts.results = data.estimate.versions;
        drawSyncCounts();
    } catch (error) {
        console.error('[ModelManager] Counting the search results failed:', error);
    }
}

/**
 * Metadata and Images are not a choice where the sync identifies files -
 * Never synced, Force sync: identifying one fetches both (sync_model()).
 * Both are shown ticked and locked, and Images comes back as it was after.
 * And the picked choice's own side: what it is, what it has to pick, and
 * what Start will do.
 */
function syncDialogDependencies() {
    const images = document.getElementById('mm_sync_images');
    const radio = document.querySelector('input[name="mm_sync_scope"]:checked');
    const scope = radio?.value;
    const locked = scope === 'new' || scope === 'force';

    if (images) {
        if (locked && syncImagesBefore === null) syncImagesBefore = images.checked;
        if (locked) images.checked = true;
        else if (syncImagesBefore !== null) {
            images.checked = syncImagesBefore;
            syncImagesBefore = null;
        }
        images.disabled = locked;
    }
    for (const id of ['mm_sync_metadata', 'mm_sync_images']) {
        document.getElementById(id)?.closest('.mm-dialog-option')?.classList.toggle('mm-dialog-muted', locked);
    }

    // How many images come back, and that they may be others, is for models
    // that have some already. Never synced is for files new to the library.
    const refetched = scope !== 'new' && Boolean(images?.checked);
    for (const way of document.querySelectorAll('input[name="mm_sync_images_count"]')) {
        way.disabled = !refetched;
        way.closest('.mm-dialog-option').classList.toggle('mm-dialog-muted', way.disabled);
    }
    setText(document.getElementById('mm_sync_scope_name'), radio?.nextElementSibling.firstElementChild.textContent);
    setText(document.getElementById('mm_sync_scope_hint'), radio?.dataset.hint);
    setText(document.getElementById('mm_sync_dialog_start'), radio?.dataset.start);
    for (const name of ['stale', 'force']) {
        const picks = document.getElementById(`mm_sync_${name}`);
        if (picks) picks.hidden = scope !== name;
    }
    document.getElementById('mm_sync_images_note')?.classList.toggle('mm-sync-no-note', !refetched);
    // Gone at once where nothing is deleted; it comes with the cost, which counts the images.
    const deletion = document.getElementById('mm_sync_images_notice');
    if (deletion && (!refetched || picked('mm_sync_images_count') !== 'first')) deletion.hidden = true;
    drawSyncCounts();
    drawMoreState();
}

/**
 * The dialog as it opens, every time: on the files new to the library, and
 * the rest as the usual sync has it: reading every header, moving files, or
 * forgetting those it cannot see, is asked for each time.
 */
function resetSyncDialog() {
    for (const value of ['new', 'kept', '7', 'unidentified']) {
        const radio = document.querySelector(`#mm_sync_dialog input[type="radio"][value="${value}"]`);
        if (radio) radio.checked = true;
    }
    for (const id of ['mm_sync_images', 'mm_sync_reread', 'mm_sync_move', 'mm_sync_forget']) {
        const box = document.getElementById(id);
        if (box) box.checked = false;
    }
    const more = document.getElementById('mm_sync_more');
    if (more) more.open = false;
    syncImagesBefore = null;
}

// The Sync window's handle in the dialog container, while it is open.
let syncWindow = null;

function openSyncDialog() {
    if (isSyncing) return;
    syncResultFilters = null;
    const dialog = document.getElementById('mm_sync_dialog');
    if (!dialog) return;
    resetSyncDialog();
    // In the dialog container (#292): Esc and a click beside it close it.
    if (!syncWindow) {
        syncWindow = openDialog(dialog, {
            focus: () => document.getElementById('mm_sync_dialog_start'),
            onClose: () => { syncWindow = null; },
        });
    }
    syncDialogDependencies();
    syncDialogResultsScope();
    refreshSyncEstimate();
    showMisplaced();
}

/**
 * The Sync dialog, from elsewhere - a note: with Force sync and its mode
 * chosen if asked ("unidentified": the files Civitai has not identified
 * yet). Opened, never started.
 */
export function showSyncDialog({ force = null, rereadHeaders = false } = {}) {
    if (isSyncing) {
        // In a notice: the sync writes its progress over the status line each second.
        showNotice('A sync is running: open Sync once it has ended.', { info: true });
        return;
    }
    openSyncDialog();
    const reread = document.getElementById('mm_sync_reread');
    if (reread) reread.checked = rereadHeaders;
    const more = document.getElementById('mm_sync_more');
    if (more) more.open = rereadHeaders;
    if (force) {
        const mode = document.querySelector(`input[name="mm_sync_force_mode"][value="${force}"]`);
        if (mode) mode.checked = true;
        document.querySelector('input[name="mm_sync_scope"][value="force"]').checked = true;
    }
    syncDialogDependencies();
    refreshSyncEstimate();
}

function closeSyncDialog() {
    syncWindow?.close('code');
}

async function startSyncFromDialog() {
    const choice = syncDialogChoice();
    closeSyncDialog();

    const walk = { rereadHeaders: choice.rereadHeaders, moveMisplaced: choice.moveMisplaced,
                   forgetUnseen: choice.forgetUnseen };
    if (choice.scope === 'force') {
        startSync(choice.forceMode || 'all', choice.keepImageCount, walk);
        return;
    }

    startMetadataSync({
        includeImages: choice.images,
        keepImageCount: choice.keepImageCount,
        staleDays: choice.staleDays,
        onlyNew: choice.scope === 'new',
        filters: choice.scope === 'results' ? resultFilters() : null,
        ...walk,
    });
}

async function startMetadataSync({ includeImages = false, keepImageCount = false,
                                   staleDays = 0,
                                   onlyNew = false, filters = null, rereadHeaders = false, moveMisplaced = false,
                                   forgetUnseen = false } = {}) {
    if (isSyncing) return;

    isSyncing = true;
    updateSyncUI(true);
    setStatus(onlyNew ? 'Looking for files new to the library...' : includeImages
        ? 'Refreshing Civitai metadata and images...'
        : 'Refreshing Civitai metadata...');

    try {
        const body = new URLSearchParams({
            include_images: String(includeImages),
            keep_image_count: String(keepImageCount),
            stale_days: String(staleDays),
            reread_headers: String(rereadHeaders),
            move_misplaced: String(moveMisplaced),
            forget_unseen: String(forgetUnseen),
        });
        // The grid's filters go in the address, as the grid's own request sends them.
        if (filters) body.set('scope', 'results');
        if (onlyNew) body.set('scope', 'new');

        const response = await fetch(apiUrl('/model-manager/sync/metadata', filters || {}), {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString()
        });
        const data = await response.json();

        if (data.success) {
            startSyncLog();
            // pollSyncProgress() is a single sample that clears this
            // interval once the run reports complete - without the
            // interval the bar freezes and isSyncing is never released.
            pollSync();
        } else {
            setStatus(`Metadata sync failed: ${data.error}`, true);
            isSyncing = false;
            updateSyncUI(false);
        }
    } catch (error) {
        console.error('[ModelManager] Metadata sync error:', error);
        setStatus(`Metadata sync failed: ${error.message}`, true);
        isSyncing = false;
        updateSyncUI(false);
    }
}

// Update UI based on sync state
function updateSyncUI(syncing) {
    const syncBtn = document.getElementById('mm_sync_btn');
    const cancelBtn = document.getElementById('mm_sync_cancel_btn');
    const progressDiv = document.getElementById('mm_sync_progress');
    const loadBtn = document.getElementById('mm_load_btn');

    if (syncBtn) syncBtn.disabled = syncing;
    if (loadBtn) loadBtn.disabled = syncing;
    // '' leaves it to .mm-btn, as for Sync beside it; 'inline-block' was a
    // box of its own.
    if (cancelBtn) cancelBtn.style.display = syncing ? '' : 'none';
    // A new sync's Cancel, as it was before the last one was cancelled.
    if (cancelBtn && syncing) {
        cancelBtn.disabled = false;
        setText(cancelBtn, 'Cancel');
    }
    if (progressDiv) progressDiv.style.display = syncing ? 'block' : 'none';

    // Reset progress bar when starting
    if (syncing) {
        const fillEl = document.getElementById('mm_sync_fill');
        const textEl = document.getElementById('mm_sync_text');
        if (fillEl) fillEl.style.width = '0%';
        if (textEl) textEl.textContent = 'Preparing...';
    }
}

const MOVE_LABEL = 'Move files into their type\'s folder';
// What the box has to say beyond its count: the files listed, or an error.
const misplaced = { listed: false, failed: false, movable: 0 };

/**
 * What moving files does, and which files, said only while the box is ticked
 * - the box itself says how many it can move. An error is said either way:
 * the box cannot be ticked to read it.
 */
function showMoveDetails() {
    const ticked = !!document.getElementById('mm_sync_move')?.checked;
    const note = document.getElementById('mm_sync_move_note');
    const details = document.getElementById('mm_sync_misplaced');
    if (note) note.hidden = !(misplaced.failed || (ticked && misplaced.listed));
    if (details) details.hidden = !(ticked && misplaced.listed);
}

/**
 * Which files a sync would move into their type's folder, before anyone ticks
 * the box: how many it can move, on the box - the ones whose name is taken
 * there stay, and are not counted - and, once it is ticked, why each would
 * move and which will stay. Its box is never ticked for anyone - a note's
 * button ticks "Read every file's header again", and must not move files.
 */
async function showMisplaced() {
    const move = document.getElementById('mm_sync_move');
    const note = document.getElementById('mm_sync_move_note');
    const list = document.getElementById('mm_sync_misplaced_list');
    const label = document.getElementById('mm_sync_move_label');
    if (!move || !note) return;
    move.disabled = true;
    misplaced.listed = misplaced.failed = false;
    misplaced.movable = 0;
    drawMoreState();
    setText(label, MOVE_LABEL);
    showMoveDetails();
    let files = [];
    try {
        const data = await apiCall({ endpoint: '/model-manager/sync/misplaced' });
        files = data.success ? data.files || [] : null;
    } catch (e) {
        files = null;
    }
    if (files === null) {
        setText(note, 'Could not tell which files are in another type\'s folder.');
        misplaced.failed = true;
        drawMoreState();
        showMoveDetails();
        return;
    }
    const staying = files.filter((f) => f.clash).length;
    const movable = files.length - staying;
    misplaced.movable = movable;
    drawMoreState();
    setText(label, `${MOVE_LABEL} (${movable.toLocaleString()})`);
    if (!movable) return;
    setText(note, `${files.length} file${files.length === 1 ? ' is' : 's are'} in a folder for another type - `
        + 'a VAE in Stable-diffusion, say, where Forge offers it as a checkpoint. Ticked, each is moved '
        + 'with its .civitai.info and preview into its type\'s folder; its place in the library, its pin '
        + 'and its generations go with it.'
        + (staying ? ` ${staying} will stay where ${staying === 1 ? 'it is' : 'they are'}: `
            + 'a file of that name is already in the folder.' : ''));
    const clashText = { same: 'the same file is already there', different: 'a different file of that name is already there',
                        exists: 'a file of that name is already there' };
    if (list) {
        list.innerHTML = files.map((f) => `<li>${escapeHtml(f.path)} → ${escapeHtml(f.to)}
            <span class="mm-misplaced-why">(${escapeHtml(f.file_type)}${f.identified_by ? ': ' + escapeHtml(f.identified_by) : ''})${
            f.clash ? ' - stays: ' + clashText[f.clash] : ''}</span></li>`).join('');
    }
    misplaced.listed = true;
    move.disabled = false;
    showMoveDetails();
}

// Check for an ongoing sync and resume polling
export async function checkOngoingProcesses() {
    console.log('[ModelManager] Checking for ongoing processes...');

    // Check for ongoing sync
    try {
        const syncData = await apiCall({ endpoint: '/model-manager/sync/progress' });
        if (syncData.success && syncData.progress && !syncData.progress.is_complete) {
            console.log('[ModelManager] Found ongoing sync, resuming...');
            isSyncing = true;
            updateSyncUI(true);
            startSyncLog();
            setStatus(`Sync in progress: ${syncData.progress.processed}/${syncData.progress.total}`);

            // Resume polling
            pollSync();
        }
    } catch (error) {
        console.log('[ModelManager] No ongoing sync');
    }
}

/**
 * Started by the Model Manager, whose sync this is (#182): a sync is looked
 * for again when the page comes back into view. A note's Sync opens its
 * dialog through the Model Manager's entries (#184). Stopped with it (#186):
 * the poll of a sync still running stopped only once the sync ended, and the
 * page went on asking with the tab gone.
 */
export function start(scope) {
    jobsScope = scope;
    scope.onStop(() => {
        clearInterval(syncPollInterval);
        syncPollInterval = null;
        isSyncing = false;
    });
    if (typeof document === 'undefined') return;
    scope.listen(document, 'visibilitychange', () => {
        // Only check if we're not already tracking a process
        if (document.visibilityState === 'visible' && !isSyncing) checkOngoingProcesses();
    });
}

/**
 * Wire the sync's button, its Cancel and its dialog - the Model Manager's
 * markup, which its bindElements() calls this for once it is there.
 */
export function bindJobControls() {
    const syncBtn = document.getElementById('mm_sync_btn');
    const cancelBtn = document.getElementById('mm_sync_cancel_btn');

    // Bind sync button
    if (syncBtn) {
        const newSyncBtn = syncBtn.cloneNode(true);
        syncBtn.parentNode.replaceChild(newSyncBtn, syncBtn);

        newSyncBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            openSyncDialog();
        });
    }

    // The dialog behind that button. Every control re-costs the choice, so
    // the figure at the bottom always describes what Start would do.
    const syncDialog = document.getElementById('mm_sync_dialog');
    if (syncDialog) {
        syncDialog.addEventListener('change', (e) => {
            if (e.target.id === 'mm_sync_move') showMoveDetails();
            syncDialogDependencies();
            refreshSyncEstimate();
        });
        const dialogCancel = document.getElementById('mm_sync_dialog_cancel');
        if (dialogCancel) dialogCancel.addEventListener('click', closeSyncDialog);
        const dialogStart = document.getElementById('mm_sync_dialog_start');
        if (dialogStart) dialogStart.addEventListener('click', startSyncFromDialog);
    }

    // The log's Hide, and the Log that brings it back.
    document.getElementById('mm_sync_log_hide')?.addEventListener('click', () => showSyncLog(false));
    document.getElementById('mm_sync_log_btn')?.addEventListener('click', () => showSyncLog(true));

    // Bind sync cancel button
    if (cancelBtn) {
        const newCancelBtn = cancelBtn.cloneNode(true);
        cancelBtn.parentNode.replaceChild(newCancelBtn, cancelBtn);

        newCancelBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            cancelSync();
        });
    }
}
