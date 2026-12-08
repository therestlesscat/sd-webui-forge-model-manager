/**
 * Move (#470): the dialog that moves every model file of a type from one of its folders to another, over
 * the settings window. It asks the server nothing as it opens - a window opening reads no disk - and once
 * Move is pressed follows the job (`/model-manager/folders/move/progress`): the files found, then two
 * bars by bytes - the file being moved, and the whole move - and at the end what moved, what was left
 * where it was and why, and what was pointed at the new place. Forge's own lists are refreshed once it
 * ends, as after a sync that moved files.
 */

// The other shared modules, under the version this one was asked for under, one ask a page (#465).
const shared = (name) => {
    const url = new URL(`./${name}${new URL(import.meta.url).search}`, import.meta.url).href;
    const asked = (globalThis.__mmModules ||= new Map());
    if (!asked.has(url)) {
        asked.set(url, import(url).catch((error) => { asked.delete(url); throw error; }));
    }
    return asked.get(url);
};

const { escapeHtml, formatBytes, setText } = await shared('core.mjs');
const { openDialog } = await shared('dialog.mjs');
const { refreshWebUiModelLists } = await shared('forge.mjs');

// How often the dialog asks how far the move has got.
const POLL_MS = 500;
const ENDED = new Set(['done', 'cancelled', 'failed']);

const percent = (done, total) => (total > 0 ? Math.min(100, Math.round((100 * done) / total)) : 0);
const words = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] || '');

/**
 * Open the Move dialog for one root of a type: `kind` and its `label` as the table names it, the root
 * `source`, the folders it may move to (`targets`), the other types loaded from the same folder (`also`,
 * their labels: their files move too), and whether a database file is set (`shared`). Resolves once the
 * dialog closes, with whether any file moved.
 */
export function openMove({ kind, label, source, targets, also = [], shared: sharedDatabase = false }) {
    const others = targets;
    const what = also.length
        ? `Every model file in this folder and its subfolders - it is loaded for ${escapeHtml(words([label, ...also]))}
           alike - moves to the folder picked, which all of them load from,`
        : `Every ${escapeHtml(label)} file in this folder and its subfolders moves to the folder picked,`;
    const element = document.createElement('dialog');
    element.className = 'mm-window mm-move-window';
    element.innerHTML = `
        <div class="mm-dialog mm-move-dialog" role="document">
            <h3>Move ${also.length ? 'the model files in this folder' : `${escapeHtml(label)} files`}</h3>
            <div class="mm-move-from">From <b>${escapeHtml(source)}</b></div>
            <label class="mm-move-row">Move them to
                <select class="mm-dialog-select" data-move-to>${others.map((r) =>
                    `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join('')}</select></label>
            <div class="mm-dialog-estimate" data-move-what>
                ${what} keeping its subfolder, with every file and folder beside it under its name. Nothing is written
                over: a file whose name is taken there stays where it is, and is listed at the end.
                <ul class="mm-move-follow">
                    <li>Your library, pins and generations follow each file.</li>
                    <li>Queued tasks waiting or paused, and Forge's saved VAE / text encoder choice, are pointed at
                        the new place.</li>
                    <li>Downloads and queued tasks wait until the move ends. Sync with Civitai, Sync images,
                        Restart, Start now, and a model's own Sync and Delete are refused meanwhile.</li>
                    <li>Between drives each file is copied, then removed. Cancel stops the file it is on, which
                        stays where it was.</li>
                    <li>A Generate pressed by hand during the move may miss a file that is moving.</li>
                    ${sharedDatabase ? `<li>If another WebUI shares this database, its library rows follow, but its
                        own settings and queued tasks are not pointed at the new place, and it must load the
                        new folder.</li>` : ''}
                </ul>
            </div>
            <div class="mm-move-progress" data-move-progress hidden>
                <div class="mm-move-label" data-move-file-label></div>
                <div class="mm-move-bar"><span data-move-file-bar></span></div>
                <div class="mm-move-label" data-move-all-label></div>
                <div class="mm-move-bar"><span data-move-all-bar></span></div>
            </div>
            <div class="mm-move-status" data-move-status></div>
            <div class="mm-dialog-actions" data-move-actions></div>
        </div>`;
    const $ = (selector) => element.querySelector(selector);
    let running = false;
    let moved = false;
    let resolve;
    const closed = new Promise((r) => { resolve = r; });
    // Esc is the dialog's own: it closes it only while no move runs - a move under way would go on, unseen,
    // with nothing left to cancel it. Opened with no Esc of openDialog's, which also opens the dialog again
    // should the browser close it unasked (Chrome lets a cancel be held back only once).
    element.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        // Taken here: the browser's cancel, and what lies under the dialog, hear nothing of it.
        event.preventDefault();
        if (!running) shown.close('cancel');
        else setText($('[data-move-status]'), 'A move is running: press Cancel the move to stop it first.');
    });
    const shown = openDialog(element, {
        escape: false,
        outside: false,
        beforeClose: () => !running,
        onClose: () => {
            element.remove();
            resolve(moved);
        },
    });

    function buttons(list) {
        const box = $('[data-move-actions]');
        box.innerHTML = '';
        for (const [text, kindOf, act] of list) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = `mm-btn ${kindOf}`;
            button.textContent = text;
            button.addEventListener('click', act);
            box.appendChild(button);
        }
        // The button pressed is gone with its row: focus stays in the dialog, where Esc is heard.
        box.querySelector('button')?.focus();
    }

    function draw(p) {
        $('[data-move-progress]').hidden = p.phase === 'finding' && !p.total_files;
        if (p.phase === 'finding') {
            setText($('[data-move-status]'), `Finding files: ${p.found} so far.`);
            return;
        }
        setText($('[data-move-file-label]'), p.file_name
            ? `${p.file_name} - ${formatBytes(p.file_done)} of ${formatBytes(p.file_bytes)}` : '');
        $('[data-move-file-bar]').style.width = `${percent(p.file_done, p.file_bytes)}%`;
        setText($('[data-move-all-label]'), `${p.done_files} of ${p.total_files} files - `
            + `${formatBytes(p.done_bytes)} of ${formatBytes(p.total_bytes)}`);
        $('[data-move-all-bar]').style.width = `${percent(p.done_bytes, p.total_bytes)}%`;
        if (!ENDED.has(p.phase)) setText($('[data-move-status]'), '');
    }

    function ended(p) {
        const lines = [];
        const count = (p.moved || []).length;
        const files = `${count} file${count === 1 ? '' : 's'}`;
        if (p.phase === 'failed') {
            lines.push(count ? `Moved ${files}, then the move stopped: ${p.error}` : `The move did not run: ${p.error}`);
        } else if (p.phase === 'cancelled') {
            lines.push(`Cancelled after ${files} moved. A file it was partway through stays where it was.`);
        } else {
            lines.push(`Moved ${files}.`);
        }
        for (const [path, why] of p.left || []) lines.push(`Left where it was: ${path} - ${why}.`);
        for (const [path, why] of p.failed || []) lines.push(`Could not move ${path}: ${why}.`);
        const pointed = [];
        if (p.tasks_pointed) pointed.push(`${p.tasks_pointed} queued task${p.tasks_pointed === 1 ? '' : 's'}`);
        if ((p.forge_pointed || []).length) pointed.push("Forge's saved VAE / text encoder choice");
        if (pointed.length) lines.push(`Pointed at the new place: ${words(pointed)}.`);
        const status = $('[data-move-status]');
        status.innerHTML = lines.map((line) => `<div>${escapeHtml(line)}</div>`).join('');
        moved = (p.moved || []).length > 0;
        // Forge's lists, as after a sync that moved files: the moved models are offered from their new place.
        if (moved) refreshWebUiModelLists();
        buttons([['Close', 'primary', () => shown.close('code')]]);
    }

    // Asks that failed in a row before the dialog stops following and offers Close.
    const GIVE_UP = 5;

    async function follow() {
        let failures = 0;
        for (;;) {
            let answer = null;
            try {
                answer = await fetch('/model-manager/folders/move/progress').then((r) => r.json());
            } catch (e) {
                failures += 1;
                setText($('[data-move-status]'), `Could not ask how far the move has got: ${e.message}`);
            }
            if (answer && (answer.success === false || !answer.progress)) {
                // No move here any more - the WebUI restarted, say: nothing left to follow.
                running = false;
                setText($('[data-move-status]'), 'The move is no longer running here'
                    + `${answer.error || answer.message ? `: ${answer.error || answer.message}` : ''}.`);
                buttons([['Close', 'primary', () => shown.close('code')]]);
                return;
            }
            if (answer?.progress) {
                failures = 0;
                draw(answer.progress);
                if (ENDED.has(answer.progress.phase)) {
                    running = false;
                    ended(answer.progress);
                    return;
                }
            }
            if (failures >= GIVE_UP) {
                running = false;
                setText($('[data-move-status]'), 'The move could not be followed: the WebUI does not answer. It may '
                    + 'still be running; Sync with Civitai and Move are refused until it ends.');
                buttons([['Close', 'primary', () => shown.close('code')]]);
                return;
            }
            await new Promise((r) => setTimeout(r, POLL_MS));
        }
    }

    let starting = false;

    async function start() {
        if (starting || running) return;
        starting = true;
        const target = $('[data-move-to]').value;
        const body = new URLSearchParams({ kind, source, target });
        // Neither button while the start is on its way: Cancel would close a dialog the move then runs without,
        // and a second Move would ask again.
        $('[data-move-actions]').querySelectorAll('button').forEach((b) => { b.disabled = true; });
        let answer;
        try {
            answer = await fetch('/model-manager/folders/move', { method: 'POST', body }).then((r) => r.json());
        } catch (e) {
            answer = { success: false, error: e.message };
        }
        $('[data-move-actions]').querySelectorAll('button').forEach((b) => { b.disabled = false; });
        starting = false;
        if (!answer.success) {
            // Refused, with the server's words: nothing started, and Move may be pressed again.
            setText($('[data-move-status]'), answer.error || 'The move did not start.');
            return;
        }
        running = true;
        $('[data-move-to]').disabled = true;
        $('[data-move-what]').hidden = true;
        $('[data-move-progress]').hidden = false;
        setText($('[data-move-status]'), 'Finding files: 0 so far.');
        buttons([['Cancel the move', '', async () => {
            await fetch('/model-manager/folders/move/cancel', { method: 'POST' }).catch(() => {});
        }]]);
        await follow();
    }

    buttons([['Cancel', '', () => shown.close('cancel')], ['Move', 'primary', start]]);
    return closed;
}
