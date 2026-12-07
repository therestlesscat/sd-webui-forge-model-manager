/**
 * The Queue tab (#156-#158): the generation queue, managed.
 *
 * A status line - the queue's state, the task it is on and how far along,
 * how many tasks wait, are done, stopped or failed - with Start, Pause or
 * Resume, and Stop. Under it the Active list, in the order the tasks will
 * run, and History, newest first, each a page at a time. A row says what its
 * task asks for, and how many images its run made: Show images opens the
 * Generations tab on them (task:<id>), as this tab shows none. The running
 * task's row has a bar along its bottom edge, as far along as the whole task
 * is - never falling back within it (#337) - read with the status line. A click on a
 * row opens its details: everything the task holds, and Load to UI, which
 * sets txt2img or img2img up with it (shared/send.mjs).
 *
 * A pending task can be run next, before any other (#169), or cancelled: it
 * moves to History, as Cancelled (#177).
 * An ended task can be retried - a copy queued with the first run's seed or
 * a random one (#161) - and any task but a running one deleted, with the
 * images its run made or without (#162). Select ticks tasks in a list, a
 * shift-click a range, for one Run next, Cancel, Retry or Delete (#163), as the
 * Generations tab ticks images. Clear history hides History (#164); Show
 * hidden brings those tasks back among the rest, marked, to retry, delete or
 * unhide (#178). It is not remembered.
 *
 * The status line is asked for only while the tab shows, and writes only
 * what changed. The lists are read again when the tab opens, after an
 * action, and when the status finds the counts or the running task
 * changed: a task started, ended or queued. Each list is drawn whole again;
 * drawing only the rows that changed is #172's.
 *
 * Start and Run next may answer with tasks whose scripts are gone: a dialog
 * lists them, to run anyway or not start at all (#151).
 *
 * Generate itself asks before making more images than a setting says - batch
 * count times batch size - whether to generate, queue the run instead, or
 * cancel (#166). A browser can be told not to ask again. The server is api/scheduler.py;
 * how far along a task's run is, Forge's own progress, asked by the run's job id.
 */

// The shared modules, under the version this script was asked for under: the
// loading module imports it with the one the loader asked the server for
// (loader.mjs), so every tab and the loading module use one copy of each.
// One ask a page for each module: WebKit before Safari 27 resolves a second
// import() of a module still at its top-level awaits before it has finished,
// and its exports are read before they exist (#465). A failed ask is dropped,
// so the next one goes to the browser again, as before.
const shared = (name) => {
    const url = new URL(`../shared/${name}${new URL(import.meta.url).search}`, import.meta.url).href;
    const asked = (globalThis.__mmModules ||= new Map());
    if (!asked.has(url)) {
        asked.set(url, import(url).catch((error) => { asked.delete(url); throw error; }));
    }
    return asked.get(url);
};

// Asked for all at once, then taken one by one below: see generations.mjs.
const SHARED_MODULES = ['core.mjs', 'loading.mjs', 'calls.mjs', 'tabs.mjs', 'ui_options.mjs', 'notes.mjs', 'grid.mjs',
    'generations.mjs', 'viewer.mjs', 'send.mjs', 'update_notice.mjs', 'feedback.mjs', 'settings.mjs', 'notices.mjs',
    'dialog.mjs'];
SHARED_MODULES.forEach((name) => shared(name).catch(() => {}));

const { TIMING, apiCall, escapeHtml, setText, settingLink } = await shared('core.mjs');
const { ready, call } = await shared('calls.mjs');
const { tabShowing, IMG2IMG_NAMES } = await shared('tabs.mjs');
const { tabWork, queueEnabled, linkTo, open } = await shared('loading.mjs');
const { uiOptions, refreshUiOptions } = await shared('ui_options.mjs');
const { showNotes } = await shared('notes.mjs');
const { renderGridPagination } = await shared('grid.mjs');
const { selectBarHtml, pickRange } = await shared('generations.mjs');
const { openMetaModal, closeMetaModal } = await shared('viewer.mjs');
const { ask } = await shared('dialog.mjs');
const { loadTask } = await shared('send.mjs');

// The notice of a newer version beside the header's: it draws itself.
await shared('update_notice.mjs');

// Feedback in the header (#443): its menu opens itself.
await shared('feedback.mjs');

// The settings window behind the gear in the header.
await shared('settings.mjs');

// What this tab uses that has work of its own - a listener, a request: the
// loading module starts each once for the page, before this tab (#182, #183).
// Several mode (#400) is the Queue's: it stops with this tab, Generate back,
// and its click listener comes before this tab's large-batch one.
export const STARTS = ['core.mjs', 'calls.mjs', 'ui_options.mjs', 'notes.mjs', 'send.mjs', 'update_notice.mjs',
    'feedback.mjs', 'settings.mjs', 'several.mjs'];

// What this tab does once started, declared where it belongs below and done by
// start(scope) through the scope (shared/loading.mjs, #183): nothing runs as
// this script is imported, and all it added goes when the tab stops.
const work = tabWork();
let tabScope = null;        // this tab's, from start()

// What the status line calls each state of the queue (runner.Progress).
const STATES = {
    running: 'Running', pausing: 'Pausing…', paused: 'Paused', stopping: 'Stopping…', stopped: 'Stopped',
};
// What a row calls each status of a task (db/tasks_ops.py).
const STATUSES = {
    pending: 'Pending', running: 'Running', paused: 'Paused', completed: 'Completed', stopped: 'Stopped',
    failed: 'Failed', cancelled: 'Cancelled',
};
// Why a run is made in one call, and so finishes before it pauses (runner.runs_whole, #168).
const WHOLE = {
    script: 'its script runs as one', 'batch tab': "img2img's Batch runs as one", 'one batch': 'it is one batch',
    'no seed': 'it has no Seed box to carry the seeds on', 'drawn prompt': 'its prompt draws from variants or wildcards',
};
// The statuses of a task that has ended: History's (db/tasks_ops.py).
const ENDED = ['completed', 'stopped', 'failed', 'cancelled'];
// What Run next and Cancel say they do, on a row and in a task's details.
const RUN_NEXT_TITLE = 'Run it before any other: now, or after the running task';
const AHEAD_TITLE = 'Already next in line';
const UNHIDE_TITLE = 'Show it in History again, as before Clear history';
const CANCEL_TITLE = 'Take it out of the queue. It moves to History, where Retry queues it again';
// The two lists, each with its element, its page, and its count.
const LISTS = {
    active: { element: 'queue_active', count: 'queue_active_count', empty: 'No task is waiting. '
              + 'Press Queue beside Generate, in txt2img or img2img, to add one.' },
    history: { element: 'queue_history', count: 'queue_history_count', empty: 'History is empty: no task has ended, or Clear history hid them.' },
};

const pages = { active: 1, history: 1 };
let showing = false;
let polling = false;
// The counts and the running task the lists were last read under.
let lastSeen = null;
// The counts as last read, and whether History shows the tasks Clear history hid.
let lastCounts = {};
let showHidden = false;
// The status answer last drawn: a paused queue's line is drawn again from
// the Active list once it is read (#168).
let lastStatus = null;
// How far along the running task is, as its row's bar shows it.
const along = { task: null, percent: 0 };
// Select, per list: whether it is on, the ids ticked, the rows of the page
// shown, and the last row ticked - a shift-click's range starts there.
const selecting = { active: false, history: false };
const picked = { active: new Set(), history: new Set() };
const shown = { active: [], history: [] };
// What each list was last drawn from: each part's HTML, by its key - a task's
// id, "pages", "empty" or "error" (#172).
const drawnParts = { active: new Map(), history: new Map() };
const lastPicked = { active: -1, history: -1 };

function byId(id) {
    return document.getElementById(id);
}

async function post(endpoint, form = null) {
    const response = await fetch(endpoint, form ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(form).toString(),
    } : { method: 'POST' });
    return response.json();
}

// ----------------------------------------------------------- the status line

/** How far along Forge is with a job: its own progress, or null. */
async function forgeProgress(job) {
    try {
        const response = await fetch('/internal/progress', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id_task: job, id_live_preview: -1, live_preview: false }),
        });
        return await response.json();
    } catch (e) {
        return null;
    }
}

/** "3 pending · 9 completed · 1 failed · 2 cancelled": the statuses some task has. */
function countsText(counts = {}) {
    const parts = [`${counts.pending || 0} pending`];
    if (counts.paused) parts.push(`${counts.paused} paused`);
    for (const status of ENDED) {
        if (counts[status]) parts.push(`${counts[status]} ${status}`);
    }
    return parts.join(' · ');
}

/**
 * Where a Paused task stands (#168), from its row: the run it paused in -
 * the first not ended that has batches made - its batches made of the run's,
 * and how far along the whole task that is, as its bar showed it. Null when
 * it has no place to show.
 */
function pausedAt(task) {
    const runs = task.checkpoints || [];
    const at = runs.findIndex((c) => !c.status && c.done !== null && c.done !== undefined);
    if (at < 0) return null;
    const batches = Math.max(Number(task.n_iter) || 1, 1);
    const done = Math.min(Number(runs[at].done) || 0, batches);
    const percent = Math.round((at + done / batches) / Math.max(runs.length, 1) * 100);
    // Paused as a run ended, none of the next run's batches made (#168).
    if (!done && runs.length > 1) return { text: `paused before run ${at + 1} of ${runs.length}`, percent };
    const of = runs.length > 1 ? ` of run ${at + 1} of ${runs.length}` : '';
    return { text: `paused after ${done} of ${batches} batches${of}`, percent };
}

/** The status line of a paused queue (#168): the task paused in the middle, or how many are. */
function pausedText() {
    const paused = (shown.active || []).filter((t) => t.status === 'paused' && pausedAt(t));
    if (paused.length > 1) return `${paused.length} tasks paused in the middle · Resume carries them on, oldest first`;
    return paused.length ? `Task #${Number(paused[0].id)} · ${pausedAt(paused[0]).text}` : '';
}

/**
 * The task the queue is on and how far along it is, as its bar shows it - or
 * that it waits for the person's own run (#170), between two of its runs too.
 * Forge's time left is its current run's: it starts its clock at each Generate.
 */
function nowText(progress, forge) {
    if (!progress?.task_id) return progress?.holding ? 'Waiting for your own generation to end' : '';
    let text = `Task #${progress.task_id}`;
    if (progress.runs > 1 && progress.run) text += ` · run ${progress.run} of ${progress.runs}`;
    if (progress.batches > 1 && progress.batch) text += ` · batch ${progress.batch} of ${progress.batches}`;
    if (along.task === progress.task_id) text += ` · ${along.percent}%`;
    // Pause pressed (#168): when the task will pause, and why not sooner.
    if (progress.state === 'pausing' && progress.run_pausing) {
        const why = WHOLE[progress.whole] || progress.whole;
        if (!progress.whole) return `${text} · pauses when this batch ends`;
        return `${text} · pauses when this ${progress.runs > 1 ? 'run' : 'task'} ends: ${why}`;
    }
    if (progress.state === 'pausing' && progress.run_pausing === false) text += ' · run while paused';
    if (progress.holding) text += ' · waiting for your own generation to end';
    else if (forge?.queued) text += ' · waiting for Forge';
    else if (forge?.active && forge.eta) {
        const part = progress.batches > 1 ? ' in this batch' : progress.runs > 1 ? ' in this run' : '';
        text += ` · ${Math.round(forge.eta)} s left${part}`;
    }
    return text;
}

/** What the queue has to say: why it stopped, or inputs that ran at their defaults. */
function messageText(progress) {
    if (progress?.error) return `The queue stopped: ${progress.error}`;
    const notes = progress?.notes || [];
    return notes.length ? `Task #${progress.task_id}: ${notes.join('; ')}` : '';
}

/**
 * How far along the running task is, 0 to 100 (#337): the runs it has
 * finished and Forge's figure for the current one, over its runs - each run
 * an equal share, and within a run each of its calls (#168), Forge's figure
 * being the call's - and never lower than `held`, what its bar showed so far.
 * Forge's figure falls within a run when a script adds jobs as it goes
 * (ADetailer, once it has found faces), and starts from 0 at each run of a
 * task of several checkpoints (#400). A run Forge has finished counts whole.
 * 100 waits for Forge to finish the last run: it counts a run's last image
 * done before ADetailer looks at it, and says 100% for a while before then.
 */
function taskPercent(progress, forge, held) {
    const runs = Math.max(Number(progress?.runs) || 1, 1);
    const finished = Math.min(Math.max((Number(progress?.run) || 0) - 1, 0), runs - 1);
    const batches = Math.max(Number(progress?.batches) || 1, 1);
    const made = Math.min(Math.max((Number(progress?.batch) || 0) - 1, 0), batches - 1);
    let current = null;
    if (forge?.completed) current = 1;
    else if (forge?.active && typeof forge.progress === 'number') current = Math.min(Math.max(forge.progress, 0), 1);
    else if (forge?.queued) current = 0;
    const share = (call) => (finished + (made + call) / batches) / runs * 100;
    // The cap is the new figure's alone: a 100 shown stays.
    const now = Math.max(Math.round(share(0)), current === null ? 0 : Math.round(share(current)));
    const last = finished === runs - 1 && made === batches - 1;
    return Math.max(held, Math.min(now, forge?.completed && last ? 100 : 99));
}

/**
 * The running task's bar: how far along the whole task is (`taskPercent`).
 * It starts from 0 with each task, and never moves back within one.
 */
function drawProgress(progress, forge) {
    const taskId = progress?.task_id ?? null;
    if (taskId !== along.task) Object.assign(along, { task: taskId, percent: 0 });
    if (taskId !== null) along.percent = taskPercent(progress, forge, along.percent);
    const bar = taskId === null ? null : document.querySelector(`.queue-task[data-task="${taskId}"] .queue-progress`);
    const value = String(along.percent);
    if (!bar || bar.getAttribute('aria-valuenow') === value) return;
    bar.setAttribute('aria-valuenow', value);
    bar.firstElementChild.style.width = `${value}%`;
}

// The queue's progress as last read: a row drawn again says its run at once,
// as its bar keeps how far along it was (`along`).
let lastProgress = null;

/** Which run a task of several checkpoints is on, as the queue last said (#400): "run 2 of 3", or nothing. */
function runText(taskId) {
    const p = lastProgress;
    return p && Number(p.task_id) === Number(taskId) && p.runs > 1 && p.run ? `run ${p.run} of ${p.runs}` : '';
}

/** Which run a running task of several checkpoints is on, on its row. */
function drawRun(progress) {
    lastProgress = progress;
    document.querySelectorAll('.queue-run').forEach((label) => setText(label, runText(label.dataset.task)));
}

function setShown(element, shown) {
    if (element && element.hidden === shown) element.hidden = !shown;
}

function setDisabled(element, disabled) {
    if (element && element.disabled !== disabled) element.disabled = disabled;
}

/** Draw the status line from the server's answer; only what changed is written. */
function drawStatus(answer, forge = null) {
    const progress = answer?.progress || null;
    const state = answer?.running ? (progress?.state || 'running') : 'stopped';
    // A task Run next runs under a paused queue: the queue is Paused still (#168).
    const label = state === 'pausing' && progress?.run_pausing === false ? 'paused' : state;
    const shown = byId('queue_state');
    setText(shown, STATES[label] || label);
    if (shown && shown.getAttribute('data-state') !== label) shown.setAttribute('data-state', label);
    lastStatus = answer;
    // The bar first: the status line says the same figure.
    drawProgress(answer?.running ? progress : null, forge);
    setText(byId('queue_task'), !answer?.running ? ''
        : progress?.task_id ? nowText(progress, forge) : state === 'paused' ? pausedText() : nowText(progress, forge));
    drawRun(answer?.running ? progress : null);
    setText(byId('queue_counts'), countsText(answer?.counts));
    const message = messageText(progress);
    setText(byId('queue_message'), message);
    setShown(byId('queue_message'), Boolean(message));
    const running = Boolean(answer?.running);
    setDisabled(byId('queue_start'), running || !answer?.counts?.pending);
    // Pausing, the running task still runs: Pause says so, and Resume waits
    // until nothing does - offered at once, it read as though it had stopped.
    // A task Run next runs under a paused queue reads Pausing… too, and Pause
    // still pauses it between its batches (#168): offered until pressed.
    const pausing = state === 'pausing' && progress?.run_pausing !== false;
    setShown(byId('queue_pause'), running && (state === 'running' || state === 'pausing'));
    setText(byId('queue_pause'), pausing ? STATES.pausing : 'Pause');
    setDisabled(byId('queue_pause'), pausing);
    setShown(byId('queue_resume'), running && state === 'paused');
    setDisabled(byId('queue_stop'), !running || state === 'stopping');
    lastCounts = answer?.counts || {};
    setDisabled(byId('queue_clear_history'), !endedCount());
    const hidden = Number(lastCounts.hidden) || 0;
    setText(byId('queue_hidden_label'), hidden ? `Show hidden (${hidden})` : 'Show hidden');
    setDisabled(byId('queue_history_hidden'), !hidden && !showHidden);
}

/** How many ended tasks History shows, hidden ones left out: what Clear history hides. */
function endedCount() {
    return ENDED.reduce((n, status) => n + (Number(lastCounts[status]) || 0), 0);
}

/** Draw the status line; true when the counts or the running task changed since last read. */
async function refreshStatus() {
    try {
        const answer = await apiCall({ endpoint: '/model-manager/queue/status' });
        if (!answer?.success) return false;
        const job = answer.running ? answer.progress?.job : null;
        drawStatus(answer, job ? await forgeProgress(job) : null);
        const seen = JSON.stringify([answer.counts, answer.running ? answer.progress?.task_id ?? null : null]);
        const changed = lastSeen !== null && seen !== lastSeen;
        lastSeen = seen;
        return changed;
    } catch (e) {
        console.warn('[ModelManager] Could not read the queue:', e);
        return false;
    }
}

// ----------------------------------------------------------------- the lists

function fileName(path) {
    return String(path || '').split(/[\\/]/).pop().replace(/\.(safetensors|ckpt|gguf|pt|pth|bin)$/i, '');
}

/** When, as a row says it: "Oct 5, 14:05". */
function when(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return String(iso);
    return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** The size a task asks for, and hires fix's, as it was set. */
function sizeText(task) {
    let text = task.width && task.height ? `${task.width}×${task.height}` : '';
    if (task.scale_by) text = `×${task.scale_by} of the image`;
    const hires = task.hires;
    if (hires?.scale) text += ` → hires ×${hires.scale}`;
    else if (hires?.resize) {
        const [x, y] = hires.resize;
        text += ` → hires ${x || 'auto'}×${y || 'auto'}`;
    }
    return text;
}

/** A number as a row says it: at most two decimals, a whole one without (CFG 7, 3.5, 0.75). */
function numberText(value) {
    const n = Number(value);
    return value === null || value === undefined || value === '' || !Number.isFinite(n)
        ? '' : String(Math.round(n * 100) / 100);
}

const TOOK_TITLE = "From the task's start to its end, checkpoint loads and waits included";

/**
 * How long a task took, from its start to its end (#432) - for one that
 * completed or failed alone: a task a restart ended is marked stopped at the
 * next start, its end that start's time, and a Stop cannot be told from it.
 * Times are kept to the second, in local time: one below zero (a clock moved
 * back) says nothing.
 */
function tookText(task) {
    if (!['completed', 'failed'].includes(task.status) || !task.started_at || !task.finished_at) return '';
    const seconds = Math.round((new Date(task.finished_at) - new Date(task.started_at)) / 1000);
    if (!Number.isFinite(seconds) || seconds < 0) return '';
    if (seconds < 1) return 'took under 1 s';
    if (seconds < 60) return `took ${seconds} s`;
    if (seconds < 3600) return `took ${Math.floor(seconds / 60)} min ${seconds % 60} s`;
    return `took ${Math.floor(seconds / 3600)} h ${Math.floor((seconds % 3600) / 60)} min`;
}

/** How a task of several checkpoints' runs ended, once it has (#432): "1 completed, 1 failed, 1 not run". */
function outcomesText(task) {
    if (!hasSeveral(task) || !ENDED.includes(task.status)) return '';
    const count = (status) => task.checkpoints.filter((c) => (c.status || null) === status).length;
    return [['completed', 'completed'], ['failed', 'failed'], ['stopped', 'stopped'], [null, 'not run']]
        .map(([status, said]) => [count(status), said]).filter(([n]) => n).map(([n, said]) => `${n} ${said}`)
        .join(', ');
}

/** What one run of a task of several ran with (#403), as the server worked it out; nothing where it sent none. */
function ranWithText(ran) {
    if (!ran) return '';
    const cfg = numberText(ran.cfg);
    return [ran.sampler, ran.schedule_type, ran.steps != null && ran.steps !== '' ? `${ran.steps} steps` : '',
            cfg ? `CFG ${cfg}` : ''].filter(Boolean).map(String).join(', ');
}

/** One fact of a row, with its whole text on hover. */
function fact(text, title = '') {
    return text ? `<span class="queue-fact" title="${escapeHtml(title || text)}">${escapeHtml(text)}</span>` : '';
}

/** A task of several checkpoints (#400), one generation with each. */
const hasSeveral = (task) => (task.checkpoints || []).length > 1;

/**
 * Its checkpoints, a line each: with its VAE / text encoders, what its run
 * ran with where the server says (#403), and how its run ended once it has -
 * "not run" for one an ended task never reached, which ran with nothing.
 */
function checkpointLines(task) {
    return (task.checkpoints || []).map((c) => {
        const modules = (c.modules || []).map(fileName).join(', ');
        const notRun = !c.status && ENDED.includes(task.status);
        const ran = notRun ? '' : ranWithText(c.ran_with);
        const ended = c.status ? ` - ${STATUSES[c.status] || c.status}${c.error ? `: ${c.error}` : ''}`
            : (notRun ? ' - not run' : '');
        return `${c.checkpoint || 'no checkpoint'}${modules ? ` (${modules})` : ''}${ran ? ` - ${ran}` : ''}${ended}`;
    }).join('\n');
}

/** A running task is the queue's, and a paused one it carries on (#168): neither is ticked nor deleted. */
const deletable = (task) => task.status !== 'running' && task.status !== 'paused';
const retryable = (task) => ENDED.includes(task.status);
const waiting = (task) => task.status === 'pending';

function taskRowHtml(task, which) {
    const status = STATUSES[task.status] || task.status;
    const id = Number(task.id);
    const pick = selecting[which] && deletable(task);
    const ticked = pick && picked[which].has(id);
    const modules = (task.modules || []).map(fileName).join(', ');
    // A task of several states no settings: each run had its own (#403), in the checkpoints' tip.
    const several = hasSeveral(task);
    const sampler = several ? '' : [task.sampler, task.scheduler].filter(Boolean).join(' · ');
    const cfg = several ? '' : numberText(task.cfg);
    const batch = task.batch_size || task.n_iter ? `${task.batch_size || 1} × ${task.n_iter || 1}` : '';
    // img2img's own tab is the row's head already.
    const img2img = task.mode === 'img2img';
    const tab = img2img && Number(task.img2img_tab) > 0 ? IMG2IMG_NAMES[Number(task.img2img_tab)] || '' : '';
    const denoising = img2img ? numberText(task.denoising) : '';
    // A Paused task's own place and bar, whatever the status line names (#168).
    const place = task.status === 'paused' ? pausedAt(task) : null;
    return `
        <div class="queue-task ${ticked ? 'queue-picked' : ''}" data-action="queue.details" data-task="${id}"
             data-list="${which}" data-status="${escapeHtml(task.status)}"
             title="${pick ? 'Click to tick it' : 'Click for everything this task holds'}">
            ${pick ? `<input type="checkbox" class="queue-pick" data-queue-pick="${id}" data-list="${which}"
                       aria-label="Tick task #${id}" ${ticked ? 'checked' : ''}>` : ''}
            <div class="queue-task-text">
                <div class="queue-task-head">
                    <span class="queue-status" data-status="${escapeHtml(task.status)}">${escapeHtml(status)}</span>
                    <span class="queue-mode">${escapeHtml(task.mode)}</span>
                    <span class="queue-id">#${Number(task.id)}</span>
                    ${task.script ? `<span class="queue-script">${escapeHtml(task.script)}</span>` : ''}
                    ${task.retry_of ? `<span class="queue-copy">a copy of #${Number(task.retry_of)}</span>` : ''}
                    ${task.retried_as ? `<span class="queue-requeued">Requeued as #${Number(task.retried_as)}</span>` : ''}
                    ${task.hidden ? '<span class="queue-hidden-mark" title="Clear history hid it">Hidden</span>' : ''}
                    ${hasSeveral(task) && task.status === 'running' ? `<span class="queue-run" data-task="${id}">${escapeHtml(runText(id))}</span>` : ''}
                    ${place ? `<span class="queue-paused-at">${escapeHtml(place.text)}</span>` : ''}
                </div>
                <div class="queue-prompt" title="${escapeHtml(task.prompt)}">${escapeHtml(task.prompt) || '<em>No prompt</em>'}</div>
                <div class="queue-facts">
                    ${several ? `
                    ${fact(`${task.checkpoints.length} checkpoints`, checkpointLines(task))}
                    ${fact(outcomesText(task), checkpointLines(task))}` : `
                    ${fact(fileName(task.checkpoint), task.checkpoint)}
                    ${fact(modules, (task.modules || []).join('\n'))}`}
                    ${fact(sizeText(task))}
                    ${fact(tab, 'The img2img tab it was queued from')}
                    ${fact(denoising ? `denoising ${denoising}` : '', 'Denoising strength')}
                    ${fact(sampler)}
                    ${fact(!several && task.steps ? `${task.steps} steps` : '')}
                    ${fact(cfg ? `CFG ${cfg}` : '', 'CFG scale')}
                    ${fact(batch ? `batch ${batch}` : '', 'Batch size × batch count')}
                    ${fact(task.created_at ? `queued ${when(task.created_at)}` : '')}
                    ${fact(task.started_at ? `started ${when(task.started_at)}` : '')}
                    ${fact(task.finished_at ? `ended ${when(task.finished_at)}` : '')}
                    ${fact(tookText(task), TOOK_TITLE)}
                </div>
                ${task.error ? `<div class="queue-error">${escapeHtml(task.error)}</div>` : ''}
            </div>
            <div class="queue-actions">
                ${task.image_count ? showImagesHtml(task) : ''}
                ${waiting(task) ? `${runNextHtml(task, 'mm-btn secondary mm-btn-small')}
                <button type="button" class="mm-btn secondary mm-btn-small" data-action="queue.cancel"
                    data-task="${id}" title="${CANCEL_TITLE}">Cancel</button>` : ''}
                ${task.hidden ? `<button type="button" class="mm-btn secondary mm-btn-small" data-action="queue.unhide"
                    data-task="${id}" title="${UNHIDE_TITLE}">Unhide</button>` : ''}
                ${retryable(task) ? `<button type="button" class="mm-btn secondary mm-btn-small" data-action="queue.retry"
                    data-task="${id}" title="Queue a copy of this task, at the end of the queue">Retry...</button>` : ''}
                ${deletable(task) ? `<button type="button" class="mm-btn danger mm-btn-small" data-action="queue.delete"
                    data-task="${id}" title="Delete this task for good">Delete...</button>` : ''}
            </div>
            ${task.status === 'running' ? progressHtml(id) : place ? progressHtml(id, place.percent) : ''}
        </div>`;
}

/**
 * The bar along a running task's row, as far along as last read: the sync
 * dialog's, thinner - or a Paused task's, at its place (#168).
 */
function progressHtml(taskId, at = null) {
    const percent = at ?? (along.task === taskId ? along.percent : 0);
    return `<div class="sync-progress-bar queue-progress" role="progressbar" aria-label="How far along task #${taskId} is"
                 aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}">
                <div class="sync-progress-fill" style="width: ${percent}%"></div>
            </div>`;
}

/** Run next, for a waiting task: disabled where it would move nothing - the task is next in line (`ahead`). */
function runNextHtml(task, classes) {
    return `<button type="button" class="${classes}" data-action="queue.runNext" data-task="${Number(task.id)}"
        ${task.ahead ? 'disabled' : ''} title="${task.ahead ? AHEAD_TITLE : RUN_NEXT_TITLE}">Run next</button>`;
}

/**
 * "Show images (3)": the Generations tab, on what a task's run made - while
 * that tab is there, else disabled, saying why (#184); and while it made any.
 */
function showImagesHtml(task, classes = 'mm-btn secondary mm-btn-small') {
    const n = Number(task.image_count) || 0;
    const title = `Open the Generations tab on the ${n} image${n === 1 ? '' : 's'} this task made`;
    return `<button type="button" class="${classes}" data-action="queue.showImages" data-task="${Number(task.id)}"`
        + `${linkTo('generations', title, { disabled: !n })}>Show images (${n})</button>`;
}

/** A list's page strip, while it has more than one page. */
function pagesHtml(which, answer) {
    if (!answer || answer.pages <= 1) return '';
    return renderGridPagination({ current: answer.page, last: answer.pages, hasNext: answer.page < answer.pages,
                                  goTo: `queue.${which}Page`, prev: `queue.${which}Prev`, next: `queue.${which}Next` });
}

const lastAnswers = {};

async function refreshList(which) {
    const list = LISTS[which];
    const element = byId(list.element);
    if (!element) return;
    try {
        const hidden = which === 'history' && showHidden ? { hidden: 'true' } : {};
        const answer = await apiCall({ endpoint: '/model-manager/queue/tasks',
                                       params: { which, page: pages[which], ...hidden } });
        if (!answer?.success) throw new Error(answer?.error || 'no answer');
        // Past the end, after a delete: the last page there is.
        if (answer.page > answer.pages) {
            pages[which] = answer.pages;
            return refreshList(which);
        }
        lastAnswers[which] = answer;
        shown[which] = answer.tasks;
        // A tick stays on a task still on the page, and still deletable.
        const here = new Set(answer.tasks.filter(deletable).map((t) => Number(t.id)));
        for (const id of [...picked[which]]) if (!here.has(id)) picked[which].delete(id);
        setText(byId(list.count), answer.total ? `(${answer.total})` : '');
        const parts = answer.tasks.map((task) => [String(task.id), taskRowHtml(task, which)]);
        const strip = pagesHtml(which, answer);
        if (strip) parts.push(['pages', strip]);
        if (!parts.length) parts.push(['empty', `<div class="queue-empty">${escapeHtml(list.empty)}</div>`]);
        drawParts(element, which, parts);
        updateSelectBar(which);
        // A paused queue names its paused tasks from this list: drawn again now it is read (#168).
        const progress = lastStatus?.progress;
        if (which === 'active' && lastStatus?.running && progress?.state === 'paused' && !progress.task_id) {
            setText(byId('queue_task'), pausedText());
        }
    } catch (e) {
        drawParts(element, which, [['error', `<div class="queue-empty">Could not read the list: ${escapeHtml(e.message)}</div>`]]);
    }
}


/**
 * Draw a list from its parts, in order, writing only what changed (#172): a
 * part drawn from the same HTML as before keeps its element - and with it
 * the hover, and a running task's bar as the status line last set it. One
 * that changed is replaced; a new one is added, one gone removed, and the
 * order put right. Each list was drawn whole again on every change before.
 */
function drawParts(element, which, parts) {
    const drawn = drawnParts[which];
    const onScreen = new Map();
    for (const child of [...element.children]) {
        const key = child.dataset.part;
        if (key && drawn.get(key) !== undefined) onScreen.set(key, child);
    }
    const wanted = parts.map(([key, html]) => {
        const kept = onScreen.get(key);
        if (kept && drawn.get(key) === html) return kept;
        const box = document.createElement('div');
        box.innerHTML = html.trim();
        const made = box.firstElementChild;
        made.dataset.part = key;
        return made;
    });
    wanted.forEach((node, at) => {
        if (element.children[at] !== node) element.insertBefore(node, element.children[at] || null);
    });
    while (element.children.length > wanted.length) element.lastElementChild.remove();
    drawn.clear();
    for (const [key, html] of parts) drawn.set(key, html);
}

function refreshLists() {
    return Promise.all([refreshList('active'), refreshList('history')]);
}

function refresh() {
    return Promise.all([refreshStatus(), refreshLists()]);
}

function goToPage(which, page) {
    const last = lastAnswers[which]?.pages || 1;
    pages[which] = Math.min(Math.max(1, Number(page) || 1), last);
    picked[which].clear();
    lastPicked[which] = -1;
    return refreshList(which);
}

// --------------------------------------------------------------- the controls

/** Whether to run tasks without the extensions they used: Cancel runs nothing. */
async function runAnyway(missing) {
    const go = await ask({
        className: 'queue-dialog',
        title: 'Some tasks need missing extensions',
        message: 'These tasks use extensions this WebUI does not have now. Run anyway, and they run without them.',
        list: missing.map((m) => ({ text: `#${Number(m.task)} ${String(m.prompt || '').slice(0, 80)}`,
                                    detail: (m.missing || []).join(', ') })),
        buttons: [{ label: 'Cancel', value: false }, { label: 'Run anyway', value: true, type: 'primary' }],
    });
    return Boolean(go?.value);
}

async function startQueue() {
    let answer = await post('/model-manager/queue/start');
    if (answer?.success && !answer.started && answer.missing?.length) {
        if (!await runAnyway(answer.missing)) return;
        answer = await post('/model-manager/queue/start?force=true');
    }
    if (!answer?.success) console.warn('[ModelManager] Could not start the queue:', answer?.error);
    await refresh();
}

/** Resume: a paused task whose script is gone since a restart is asked about first, as Start asks (#168). */
async function resumeQueue() {
    let answer = await post('/model-manager/queue/resume');
    if (answer?.success && !answer.acted && answer.missing?.length) {
        if (!await runAnyway(answer.missing)) return;
        answer = await post('/model-manager/queue/resume?force=true');
    }
    if (!answer?.success) console.warn('[ModelManager] Could not resume the queue:', answer?.error);
    await refresh();
}

// The Queue Tab's switch, which Run next's "the queue is off" links to (#320).
const QUEUE_SETTING = 'model_manager_queue_enabled';

/** What Run next did: "Task #12 runs next, after task #10." */
function runNextText(answer) {
    const skipped = skippedText(answer.skipped);
    const not = skipped ? ` Not run: ${skipped}.` : '';
    if (answer.off) return { html: `The queue is off: ${settingLink(QUEUE_SETTING, 'Queue Tab')}, in the settings.` };
    if (answer.stopping) return `The queue is stopping: press Run next once it has stopped.${not}`;
    const first = answer.first || [];
    if (!first.length) return `Nothing to run.${not}`;
    const one = first.length === 1;
    const names = `${one ? 'Task' : 'Tasks'} ${first.map((id) => `#${Number(id)}`).join(', ')}`;
    const when = answer.after ? `next, after task #${Number(answer.after)}` : 'now';
    return `${names} run${one ? 's' : ''} ${when}.${not}`;
}

/**
 * Run next: these pending tasks before any other, in the order they were
 * queued (#169) - after the running task, or now. A stopped queue starts for
 * them alone; a paused one runs them and stays paused. Tasks whose
 * extensions are gone ask first, as Start does.
 */
async function runNext(ids) {
    if (!ids.length) return;
    let answer = await post('/model-manager/queue/run-next', { ids: ids.join(',') });
    if (answer?.success && answer.missing?.length) {
        if (!await runAnyway(answer.missing)) return;
        answer = await post('/model-manager/queue/run-next', { ids: ids.join(','), force: 'true' });
    }
    report(answer?.success ? runNextText(answer) : `Could not run it next: ${answer?.error || 'no answer'}`);
    clearPicks();
    await refresh();
}

async function control(action) {
    const answer = await post(`/model-manager/queue/${action}`);
    if (!answer?.success) console.warn(`[ModelManager] Could not ${action} the queue:`, answer?.error);
    await refresh();
}

// ------------------------------------------ Cancel, Retry, Delete, Clear history

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** How the last action went, under the status line. */
/** What a press did, in the line above the list: text, or { html } where it links to a setting (#320). */
function report(text) {
    const line = byId('queue_report');
    if (text?.html !== undefined) line.innerHTML = text.html;
    else setText(line, text);
    setShown(line, Boolean(text));
}

/** "#15: still pending; #16: not found" - what the server did not do, and why. */
function skippedText(skipped = []) {
    return skipped.map((s) => `#${Number(s.id)}: ${s.why}`).join('; ');
}

/** The tasks these ids are, among the rows shown. */
function tasksOf(ids) {
    const all = [...shown.active, ...shown.history];
    return ids.map((id) => all.find((t) => Number(t.id) === Number(id))).filter(Boolean);
}

/**
 * Cancel: each pending task out of the queue, into History (#177). Nothing
 * is asked: Retry queues it again. One the queue started meanwhile is
 * skipped, and said - Stop ends it.
 */
async function cancelTasks(ids) {
    if (!ids.length) return;
    const result = await post('/model-manager/queue/cancel', { ids: ids.join(',') });
    if (!result?.success) {
        report(`Could not cancel: ${result?.error || 'no answer'}`);
        return;
    }
    const skipped = skippedText(result.skipped);
    report(`Cancelled ${plural(result.cancelled.length, 'task')}.` + (skipped ? ` Not cancelled: ${skipped}.` : ''));
    clearPicks();
    await refresh();
}

/**
 * Retry: a copy of each, queued at the end, asking once which seed (#161).
 * The first run's makes the same images again; a task that never got one
 * keeps the seed it was queued with.
 */
async function retry(ids) {
    if (!ids.length) return;
    const one = ids.length === 1;
    const answer = await ask({
        className: 'queue-dialog',
        title: one ? `Retry task #${Number(ids[0])}?` : `Retry ${ids.length} tasks?`,
        message: `${one ? 'A copy is' : 'Copies are'} queued at the end of the queue.`,
        choices: [{ label: "The first run's seed: the same images again", value: 'first', checked: true },
                  { label: 'A random seed', value: 'random' }],
        note: 'A task that never got a seed keeps the one it was queued with.',
        buttons: [{ label: 'Cancel', value: false }, { label: 'Retry', value: true, type: 'primary' }],
    });
    if (!answer?.value) return;
    const result = await post('/model-manager/queue/retry', { ids: ids.join(','), seed: answer.choice || 'first' });
    if (!result?.success) {
        report(`Could not retry: ${result?.error || 'no answer'}`);
        return;
    }
    const skipped = skippedText(result.skipped);
    const n = result.queued.length;
    report(`Queued ${n} ${n === 1 ? 'copy' : 'copies'}.` + (skipped ? ` Not retried: ${skipped}.` : ''));
    clearPicks();
    await refresh();
}

/**
 * Delete, for good, asking once whether the images their runs made go too:
 * their records and their files, as the Generations tab deletes them (#162).
 * Either way a task's own files go with it.
 */
async function deleteTasks(ids) {
    if (!ids.length) return;
    const images = tasksOf(ids).reduce((n, t) => n + (Number(t.image_count) || 0), 0);
    const one = ids.length === 1;
    const answer = await ask({
        className: 'queue-dialog',
        title: one ? `Delete task #${Number(ids[0])}?` : `Delete ${ids.length} tasks?`,
        message: `${one ? 'It goes' : 'They go'} for good, with the files ${one ? 'it' : 'they'} kept to run.`,
        ...(images ? {
            tick: { label: `Also delete the ${plural(images, 'image')} ${one ? 'its run' : 'their runs'} made, files included` },
            note: 'Otherwise the images stay in the Generations tab.',
        } : {}),
        buttons: [{ label: 'Cancel', value: false }, { label: 'Delete', value: true, type: 'danger' }],
    });
    if (!answer?.value) return;
    const withData = Boolean(images && answer.ticked);
    const result = await post('/model-manager/queue/delete', { ids: ids.join(','), with_data: String(withData) });
    if (!result?.success) {
        report(`Could not delete: ${result?.error || 'no answer'}`);
        return;
    }
    const skipped = skippedText(result.skipped);
    const failed = (result.failed || []).length;
    report(`Deleted ${plural(result.deleted.length, 'task')}`
           + (withData ? `, and ${plural(result.deleted_files, 'image file')}` : '') + '.'
           + (skipped ? ` Not deleted: ${skipped}.` : '')
           + (failed ? ` ${plural(failed, 'file')} could not be deleted.` : ''));
    clearPicks();
    await refresh();
}

/** Clear history: every task in History hidden, asking first (#164). Nothing is deleted. */
async function clearHistory() {
    const total = endedCount();
    if (!total) return;
    const answer = await ask({
        className: 'queue-dialog',
        title: `Clear ${plural(total, 'task')} from History?`,
        message: 'They are hidden, not deleted: the tasks, the images their runs made and their files all stay.',
        buttons: [{ label: 'Cancel', value: false }, { label: 'Clear history', value: true, type: 'primary' }],
    });
    if (!answer?.value) return;
    const result = await post('/model-manager/queue/history/clear', {});
    report(result?.success ? `Hid ${plural(result.hidden, 'task')} from History.`
        : `Could not clear History: ${result?.error || 'no answer'}`);
    picked.history.clear();
    pages.history = 1;
    await refresh();
}

/** Unhide: these hidden tasks shown in History again (#178). Nothing is asked. */
async function unhideTasks(ids) {
    if (!ids.length) return;
    const result = await post('/model-manager/queue/unhide', { ids: ids.join(',') });
    if (!result?.success) {
        report(`Could not unhide: ${result?.error || 'no answer'}`);
        return;
    }
    const skipped = skippedText(result.skipped);
    report(`Unhid ${plural(result.unhidden.length, 'task')}.` + (skipped ? ` Not unhidden: ${skipped}.` : ''));
    clearPicks();
    await refresh();
}

/** Show hidden: History with the tasks Clear history hid, from its first page. */
function setShowHidden(on) {
    showHidden = Boolean(on);
    pages.history = 1;
    picked.history.clear();
    lastPicked.history = -1;
    return refreshList('history');
}

// ------------------------------------------------------------------ Select

const BAR_ACTIONS = {
    active: { all: 'queue.activeSelectAll', clear: 'queue.activeSelectClear', delete: 'queue.activeDeleteSelected',
              more: [{ action: 'queue.activeRunNextSelected', label: 'Run next' },
                     { action: 'queue.activeCancelSelected', label: 'Cancel' }] },
    history: { all: 'queue.historySelectAll', clear: 'queue.historySelectClear', delete: 'queue.historyDeleteSelected',
               more: [{ action: 'queue.historyRetrySelected', label: 'Retry...' },
                      { action: 'queue.historyUnhideSelected', label: 'Unhide' }] },
};

function updateSelectBar(which) {
    const bar = byId(`queue_${which}_select_bar`);
    if (!bar) return;
    setShown(bar, selecting[which]);
    const html = selecting[which]
        ? selectBarHtml(picked[which].size, BAR_ACTIONS[which], { noun: 'task', all: 'Select all on this page' })
        : '';
    if (bar.innerHTML !== html) bar.innerHTML = html;
}

/** The ticks drawn as the selection is. */
function showPicks(which) {
    document.querySelectorAll(`#queue_${which} [data-queue-pick]`).forEach((box) => {
        const on = picked[which].has(Number(box.dataset.queuePick));
        box.checked = on;
        box.closest('.queue-task')?.classList.toggle('queue-picked', on);
        // Changed here, not drawn: no HTML says how it looks now, so the next reload draws it again.
        drawnParts[which].delete(box.dataset.queuePick);
    });
    updateSelectBar(which);
}

function clearPicks() {
    for (const which of ['active', 'history']) {
        picked[which].clear();
        lastPicked[which] = -1;
    }
}

function setSelecting(which, on) {
    selecting[which] = Boolean(on);
    const box = byId(`queue_${which}_select`);
    if (box) box.checked = selecting[which];
    picked[which].clear();
    lastPicked[which] = -1;
    return refreshList(which);
}

/** Tick a row, or untick it - with shift, every row from the last ticked, as this one now is. */
function pick(which, id, on, shift) {
    const rows = shown[which];
    const index = rows.findIndex((t) => Number(t.id) === Number(id));
    if (index < 0) return;
    const [from, to] = pickRange(lastPicked[which], index, shift);
    for (let i = from; i <= to; i++) {
        if (!deletable(rows[i])) continue;
        if (on) picked[which].add(Number(rows[i].id));
        else picked[which].delete(Number(rows[i].id));
    }
    lastPicked[which] = index;
    showPicks(which);
}

function selectAll(which) {
    shown[which].filter(deletable).forEach((t) => picked[which].add(Number(t.id)));
    showPicks(which);
}

function selectClear(which) {
    picked[which].clear();
    lastPicked[which] = -1;
    showPicks(which);
}

// Selecting, a click on a row ticks it rather than opening its details -
// caught on the way down, before the row's own action. So is a click on its
// tick, which went on to the row and opened them: the box is ticked by then,
// and only the row's action is stopped. The row's buttons still work.
work.listen(document, 'click', (event) => {
    const row = event.target.closest?.('.queue-task');
    const which = row?.dataset.list;
    if (!which || !selecting[which]) return;
    const box = event.target.closest('[data-queue-pick]');
    if (box) {
        event.stopPropagation();
        pick(which, box.dataset.queuePick, box.checked, event.shiftKey);
        return;
    }
    if (event.target.closest('button')) return;
    const id = Number(row.dataset.task);
    if (!deletable(shown[which].find((t) => Number(t.id) === id) || {})) return;
    event.stopPropagation();
    event.preventDefault();
    pick(which, id, !picked[which].has(id), event.shiftKey);
}, true);

// ------------------------------------------------------------ a task's details

/** A kept value as text: a file by its name, an object by its class and fields. */
function valueText(value) {
    if (value === null || value === undefined) return '';
    if (Array.isArray(value)) return value.map(valueText).join(', ');
    if (typeof value !== 'object') return String(value);
    if (value.__kind__ === 'object') {
        const fields = Object.entries(value.fields || {}).map(([k, v]) => `${k}: ${valueText(v)}`);
        return `${value.name} (${fields.join(', ')})`;
    }
    if (value.__kind__ === 'missing') return `not kept (${value.name})`;
    if (value.__kind__) return `${value.__kind__}: ${value.name}`;
    return JSON.stringify(value);
}

function rowsHtml(pairs) {
    return pairs.filter(([, value]) => value !== '' && value !== null && value !== undefined)
        .map(([key, value]) => `<tr><th>${escapeHtml(key)}</th><td>${escapeHtml(String(value))}</td></tr>`).join('');
}

/** Everything a task holds (#159): its prompts and files, Generate's inputs, each script's controls. */
function detailsHtml(task, inputs) {
    const fixed = Object.fromEntries((inputs.fixed || []).map((f) => [f.name, f.value]));
    const about = rowsHtml([
        ['Prompt', valueText(fixed.prompt)],
        ['Negative prompt', valueText(fixed.negative_prompt)],
        ...(hasSeveral(task) ? [['Checkpoints', checkpointLines(task)]]
            : [['Checkpoint', task.checkpoint], ['VAE / Text Encoder', (task.modules || []).join('\n')]]),
        ['Queued', when(task.created_at)],
        ['Started', when(task.started_at)],
        ['Ended', when(task.finished_at)],
        ['First seed', task.first_seed],
        ['A copy of', task.retry_of ? `#${task.retry_of}` : ''],
        ['Requeued as', task.retried_as ? `#${task.retried_as}` : ''],
        ['Queued by', task.username],
    ]);
    const settings = rowsHtml((inputs.fixed || []).filter((f) => !['prompt', 'negative_prompt'].includes(f.name))
        .map((f) => [f.name, valueText(f.value)]));
    const scripts = (inputs.scripts || []).map((script) => {
        const selected = script.title === inputs.script;
        const controls = rowsHtml(script.controls.map((c, i) => [c.label || c.id || `#${i}`, valueText(c.value)]));
        return `<details class="queue-section" ${selected ? 'open' : ''}>
            <summary>${escapeHtml(script.title)}${selected ? ' <span class="queue-selected">the script selected</span>' : ''}</summary>
            <table class="mm-meta-table"><tbody>${controls || '<tr><td>Nothing set</td></tr>'}</tbody></table>
        </details>`;
    }).join('');
    const status = STATUSES[task.status] || task.status;
    return `
        <dialog class="mm-window" id="mm_meta_modal">
            <div class="mm-modal queue-details">
                <div class="mm-modal-header">
                    <h3>Task #${Number(task.id)} · ${escapeHtml(task.mode)} · ${escapeHtml(status)}</h3>
                    <button class="mm-modal-close" aria-label="Close">&times;</button>
                </div>
                <div class="mm-modal-body">
                    ${task.error ? `<div class="queue-error">${escapeHtml(task.error)}</div>` : ''}
                    <table class="mm-meta-table"><tbody>${about}</tbody></table>
                    <details class="queue-section" open>
                        <summary>Generate's settings</summary>
                        <table class="mm-meta-table"><tbody>${settings}</tbody></table>
                    </details>
                    ${scripts}
                </div>
                <div class="mm-modal-footer">
                    ${showImagesHtml(task, 'mm-btn secondary')}
                    ${waiting(task) ? `${runNextHtml(task, 'mm-btn secondary')}
                    <button type="button" class="mm-btn secondary" data-action="queue.cancel"
                        data-task="${Number(task.id)}" title="${CANCEL_TITLE}">Cancel</button>` : ''}
                    ${task.hidden ? `<button type="button" class="mm-btn secondary" data-action="queue.unhide"
                        data-task="${Number(task.id)}" title="${UNHIDE_TITLE}">Unhide</button>` : ''}
                    ${retryable(task) ? `<button type="button" class="mm-btn secondary" data-action="queue.retry"
                        data-task="${Number(task.id)}">Retry...</button>` : ''}
                    ${deletable(task) ? `<button type="button" class="mm-btn danger" data-action="queue.delete"
                        data-task="${Number(task.id)}">Delete...</button>` : ''}
                    <button type="button" class="mm-btn primary" data-action="queue.load" data-task="${Number(task.id)}"
                        title="Set ${escapeHtml(task.mode)} up with this task, to change it or run it by hand">Load to UI</button>
                </div>
            </div>
        </dialog>`;
}

async function showDetails(taskId) {
    try {
        const answer = await apiCall({ endpoint: `/model-manager/queue/tasks/${Number(taskId)}` });
        if (!answer?.success) throw new Error(answer?.error || 'no answer');
        openMetaModal(detailsHtml(answer.task, answer.inputs));
    } catch (e) {
        console.warn('[ModelManager] Could not read the task:', e);
    }
}

/**
 * A row's click: its details - but not while its list is selecting and the
 * row can be ticked. The click ticks it then, taken on the way down; this
 * holds as well where it is not, as the Generations tab's actions do.
 */
function rowClicked({ task, list }) {
    const row = (shown[list] || []).find((t) => Number(t.id) === Number(task));
    if (selecting[list] && row && deletable(row)) return undefined;
    return showDetails(task);
}

/**
 * The Generations tab, on a task's images, through the loading module (#184):
 * a task of several checkpoints opened onto its runs, each named by its
 * checkpoint (#401), where it shows as one tile.
 */
async function showImages(taskId) {
    closeMetaModal();
    await open('generations', 'showTask', Number(taskId));
}

async function load(taskId) {
    closeMetaModal();
    await loadTask(Number(taskId));
}

// -------------------------------------------------------------- the polling

/**
 * Each poll - once a second, and as the WebUI's tabs change: the status line
 * while the tab shows, and both lists as it opens or the queue changes.
 * Nothing is asked while it is hidden.
 */
async function poll() {
    if (polling) {
        // Left while a look is out: hidden all the same, so the next opening reads the lists.
        if (!tabShowing('queue')) showing = false;
        return;
    }
    polling = true;
    try {
        const now = tabShowing('queue');
        const opened = now && !showing;
        showing = now;
        if (opened) await refresh();
        else if (now && await refreshStatus()) await refreshLists();
    } finally {
        polling = false;
    }
}

// ------------------------------------------- asking before a large batch

// Generate asks before making more images than the setting allows (#166). A
// browser told not to ask again keeps that in its own storage (#180 would
// give a way back).
const ASK_SETTING = 'model_manager_queue_ask_above';
const NEVER_ASK = 'mm_queue_never_ask_large_batch';
let askAbove = 0;
// When Ctrl+Enter last pressed Generate: Forge's script clicks it then, for the person.
let ctrlEnterAt = 0;
// Generate pressed again after the question: let it by.
let passing = false;

function neverAsk() {
    try {
        return localStorage.getItem(NEVER_ASK) === 'true';
    } catch (e) {
        return false;
    }
}

/** Batch count and batch size, as the tab's controls say now. */
function batchOf(tab) {
    const read = (name) => Math.max(1, Number(document.querySelector(`#${tab}_${name} input[type="number"]`)?.value) || 1);
    return { count: read('batch_count'), size: read('batch_size') };
}

/**
 * Whether this press of Generate asks first: the person's own - a click, or
 * Ctrl+Enter - above the setting, with the queue on and its button there.
 * Generate forever presses Generate itself, and is never asked.
 */
function asksFirst(tab, event) {
    if (passing || !askAbove || !queueEnabled() || neverAsk() || !byId(`${tab}_queue`)) return false;
    if (!event.isTrusted && Date.now() - ctrlEnterAt > 1000) return false;
    const { count, size } = batchOf(tab);
    return count * size > askAbove;
}

/** The question: Generate, Queue or Cancel - and, with either of the first two, not again in this browser. */
async function askLargeBatch(tab, generate) {
    const { count, size } = batchOf(tab);
    const answer = await ask({
        className: 'queue-dialog',
        title: `Generate ${count * size} images?`,
        message: [`Batch count ${count} × batch size ${size} makes more than ${askAbove} images.`,
                  'Queue it instead, to run later from the Queue tab?'],
        tick: { label: "Don't ask again in this browser" },
        buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Queue', value: 'queue' },
                  { label: 'Generate', value: 'generate', type: 'primary' }],
    });
    const choice = answer?.value;
    if (choice !== 'generate' && choice !== 'queue') return;
    if (answer.ticked) {
        try {
            localStorage.setItem(NEVER_ASK, 'true');
        } catch (e) { /* no storage here: asked again next time */ }
    }
    if (choice === 'queue') {
        byId(`${tab}_queue`)?.click();
        return;
    }
    passing = true;
    try {
        generate.click();
    } finally {
        passing = false;
    }
}

function takeAskAbove(value) {
    askAbove = Math.max(0, Number(value) || 0);
}

work.listen(document, 'keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) ctrlEnterAt = Date.now();
}, true);
// Caught on the way down, before Forge's own listener on the button.
work.listen(document, 'click', (event) => {
    const generate = event.target.closest?.('#txt2img_generate, #img2img_generate');
    if (!generate) return;
    const tab = generate.id.split('_')[0];
    if (!asksFirst(tab, event)) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    askLargeBatch(tab, generate);
}, true);
work.run(() => uiOptions().then((data) => takeAskAbove(data?.queue_ask_above)));
work.listen(window, 'mm-settings-saved', (event) => {
    const value = event.detail?.settings?.[ASK_SETTING]?.value;
    if (value !== undefined) takeAskAbove(value);
});
work.listen(window, 'mm-settings-page-applied', (event) => {
    if (!(event.detail?.changed || []).includes(ASK_SETTING)) return;
    refreshUiOptions();
    uiOptions().then((data) => takeAskAbove(data?.queue_ask_above));
});

// ---------------------------------------------------------------- markup
work.provide('queue.start', () => startQueue());
work.provide('queue.pause', () => control('pause'));
work.provide('queue.resume', () => resumeQueue());
work.provide('queue.stop', () => control('stop'));
work.provide('queue.refresh', () => refresh());
work.provide('queue.details', (data) => rowClicked(data));
work.provide('queue.showImages', ({ task }) => showImages(task));
work.provide('queue.load', ({ task }) => load(task));
work.provide('queue.runNext', ({ task }) => { closeMetaModal(); return runNext([Number(task)]); });
work.provide('queue.cancel', ({ task }) => { closeMetaModal(); return cancelTasks([Number(task)]); });
work.provide('queue.retry', ({ task }) => { closeMetaModal(); return retry([Number(task)]); });
work.provide('queue.delete', ({ task }) => { closeMetaModal(); return deleteTasks([Number(task)]); });
work.provide('queue.clearHistory', () => clearHistory());
work.provide('queue.showHidden', (data, box) => setShowHidden(box.checked));
work.provide('queue.unhide', ({ task }) => { closeMetaModal(); return unhideTasks([Number(task)]); });
work.provide('queue.selecting', ({ list }, box) => setSelecting(list, box.checked));
work.provide('queue.activeSelectAll', () => selectAll('active'));
work.provide('queue.activeSelectClear', () => selectClear('active'));
work.provide('queue.activeRunNextSelected', () => runNext([...picked.active]));
work.provide('queue.activeCancelSelected', () => cancelTasks([...picked.active]));
work.provide('queue.activeDeleteSelected', () => deleteTasks([...picked.active]));
work.provide('queue.historySelectAll', () => selectAll('history'));
work.provide('queue.historySelectClear', () => selectClear('history'));
work.provide('queue.historyRetrySelected', () => retry([...picked.history]));
work.provide('queue.historyUnhideSelected', () => unhideTasks([...picked.history]));
work.provide('queue.historyDeleteSelected', () => deleteTasks([...picked.history]));
work.provide('queue.activePage', ({ page }) => goToPage('active', page));
work.provide('queue.activePrev', () => goToPage('active', pages.active - 1));
work.provide('queue.activeNext', () => goToPage('active', pages.active + 1));
work.provide('queue.historyPage', ({ page }) => goToPage('history', page));
work.provide('queue.historyPrev', () => goToPage('history', pages.history - 1));
work.provide('queue.historyNext', () => goToPage('history', pages.history + 1));

/**
 * Started by the loading module once Gradio has drawn the tab (#183): what is
 * declared above, then the notes, the boxes, and the status line, asked for
 * while the tab shows.
 */
export async function start(scope) {
    tabScope = scope;
    work.start(scope);
    showNotes('queue', 'queue_notes');
    // Select and Show hidden start off, whatever the browser kept ticked from before.
    for (const id of ['queue_active_select', 'queue_history_select', 'queue_history_hidden']) {
        const box = byId(id);
        if (box) box.checked = false;
    }
    await poll();
    tabScope.every(poll, TIMING.poll);
    // As the tab is opened too: the look alone came up to a second after the press (#435).
    tabScope.tabChange(poll);
}
