/**
 * The search for the images older generations were sent from (#108): its
 * window. A generation made before 0.113.1 names none, and neither does one
 * Sync images added; Find and update looks for the likely one among the
 * stored Civitai images, by the prompt and the seed, and saves it.
 *
 * Kept as a repair (model_manager/repairs/sent_from_match.py on the server):
 * the loading module imports it only where the server says there are
 * generations to look for and Civitai images to look through, and stops it
 * with the Generations tab. It does nothing as it is imported. Started, it
 * offers its window - its note's Review opens it - and draws its line in the
 * settings window's database box, in the place the box keeps for repairs.
 * The search runs on the server as a long job: Close leaves it running, and
 * the window opened again, or in another page, shows where it is.
 */

// The shared modules, under the version this script was asked for under (loader.mjs).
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
// Asked for at once, then awaited in turn: each awaited before the next was asked
// waited a round trip.
const SHARED_MODULES = ['core.mjs', 'dialog.mjs'];
SHARED_MODULES.forEach((name) => shared(name).catch(() => {}));

const { apiCall, escapeHtml } = await shared('core.mjs');
const { openDialog } = await shared('dialog.mjs');

const ROUTE = '/model-manager/repairs/sent-from-match';
// How often a running search is asked where it is.
const POLL_MS = 1000;
let search = { state: 'idle' }; // the latest run, as the server last said
let left = true;                // whether there is still something to look for
let searched = null;            // when it last ran to its end, and how many images it named
let refusal = null;             // why the server refused the last press, until the next answer
let lost = false;               // the last press went unanswered: it may be running
let showing = null;             // the window, while it is open
let watched = false;            // whether this window saw the run it now tells the end of
let drawn = '';                 // which of its states the window shows
let polling = null;             // the timer asking a running search where it is
let asking = false;             // a question out: the poll skips its turn
let pressing = false;           // a button pressed, its answer not yet in
let stopping = false;           // Cancel pressed, the run not yet ended
let presses = 0;                // an answer to a question asked before the latest press is the server as it was

/** Start it. Its window is offered as `repairs.sent_from_match`, the name the note's action calls. */
export function start(scope) {
    scope.provide('repairs.sent_from_match', () => review(scope));
    scope.listen(window, 'mm-upkeep-drawn', (event) => drawLine(event.detail?.slot));
    scope.onStop(() => {
        document.querySelector('[data-repair="sent_from_match"]')?.remove();
        showing?.close('code');
        polling = null;
    });
    // A run started from another page shows here too, and its line in a
    // settings window open already.
    ask(scope);
}

const number = (n) => Number(n || 0).toLocaleString('en-US');
const running = () => search.state === 'running';

/** A reason as a clause: its own full stop taken off, as the sentence ends it. */
const reason = (text) => String(text || 'the server did not say why').replace(/\.+\s*$/, '');

/** Where a running search is, in a sentence. */
function progressText() {
    if (stopping) return 'Cancelling...';
    if (search.waiting) return 'Waiting for your generation to finish.';
    return running() && search.total != null
        ? `Step ${search.step} of 2, ${search.step === 1 ? 'counting how common each word is' : 'comparing with your images'}: ${
            number(search.done)} of ${number(search.total)} Civitai images.` : 'Reading your generations...';
}

/** What it found, counted as the run was: the Civitai images it went through, and your images. */
function resultText() {
    const through = `Looked through ${number(search.done)} Civitai images. `;
    // The images with no prompt are said, or the numbers do not add up to the library's.
    const out = !search.left_out ? '' : search.left_out === 1 ? ' 1 more image has no prompt, so it could not be compared.'
        : ` ${number(search.left_out)} more images have no prompt, so they could not be compared.`;
    if (!search.named) return `${through}No match was found for your ${number(search.images)} older images.${out}`;
    return `${through}${number(search.named)} of your ${number(search.images)} older images now ${
        search.named === 1 ? 'says which image it was' : 'say which image they were'} likely sent from.${out}`;
}

function lineText() {
    const what = 'the images older generations were sent from';
    if (running()) {
        return `Finding ${what}: ${search.waiting ? 'waiting for your generation' : search.total != null
            ? `step ${search.step} of 2, ${number(search.done)} of ${number(search.total)} Civitai images` : 'starting'}`;
    }
    if (!searched) return 'Older generations can be searched for the image they were sent from';
    const day = new Date(searched.at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
    return `Searched ${day} for ${what}${searched.images == null ? '' : `: ${number(searched.images)} images named`}`;
}

/** Its line in the database box's place for repairs: while there is something to look for. */
function drawLine(slot) {
    if (!slot) return;
    let line = slot.querySelector('[data-repair="sent_from_match"]');
    if (!left && !running()) {
        line?.remove();
        return;
    }
    if (!line) {
        line = document.createElement('div');
        line.className = 'mm-upkeep-row';
        line.dataset.repair = 'sent_from_match';
        slot.appendChild(line);
    }
    line.innerHTML = `<span class="mm-upkeep-line">${escapeHtml(lineText())}</span>
        <button type="button" class="mm-btn mm-btn-small" data-action="repairs.sent_from_match">${
            searched && !running() ? 'Look again' : 'Review'}</button>`;
}

/** Ask the server where it is; keep asking while it runs, one question at a time. */
async function ask(scope) {
    if (asking) return;
    asking = true;
    const asked = presses;
    let answer = null;
    try {
        answer = await apiCall({ endpoint: ROUTE });
    } catch (error) {
        console.warn('[ModelManager] Could not ask where the search is:', error);
    } finally {
        asking = false;
    }
    if (!scope.live || !answer?.success) return;
    // Asked before the latest press: it may say "idle" over a job the press
    // began. Asked again instead.
    if (asked !== presses) {
        ask(scope);
        return;
    }
    taken(scope, answer);
}

/**
 * An answer taken in: the line and the window drawn again, the poll kept while
 * it runs. A run that ended since the last one, or since the press it answers,
 * is told to the Generations tab, whose grid was asked before.
 */
function taken(scope, answer, pressed = false) {
    const ran = running() || pressed;
    search = answer.search || { state: 'idle' };
    left = Boolean(answer.needed);
    searched = answer.searched || null;
    refusal = null;
    lost = false;
    if (running()) watched = true;
    else stopping = false;
    drawLine(document.querySelector('[data-repairs-slot]'));
    if (showing) drawWindow();
    if (running() && !polling) {
        polling = scope.every(() => ask(scope), POLL_MS);
    } else if (!running() && polling) {
        clearInterval(polling);
        polling = null;
    }
    if (ran && search.state === 'done' && search.named) window.dispatchEvent(new CustomEvent('mm-sent-from-found'));
    // Run once: its note has nothing left to offer.
    if (searched) window.dispatchEvent(new CustomEvent('mm-repair-done', { detail: { repair: 'sent_from_match' } }));
}

const BEFORE = `
    <p class="mm-question-message">Generations made before version 0.113.1, and those Sync images added, do not say
        which image they were sent from. Find and update looks for it among the Civitai images in your library,
        and saves it on each generation it finds one for. It only looks at images uploaded before the
        generation was made.</p>
    <p class="mm-question-message">What the two have in common gives points, and the image with the most is taken
        if it has 55 or more. The prompt gives up to 60: words few images use count for more than common ones, and
        LoRA tags are left out. The same seed gives 25, the same model 5, and 3 more for the same version of it.
        Steps, size and negative prompt give 2 each, and CFG 1. If a generation made within half an hour points to
        an image with the same prompt, that gives 10 more. For example, the same prompt is enough by itself, but the
        same seed and settings with a completely different prompt are not.</p>
    <p class="mm-question-message"><b>This is a likeness, not a record: some of what it finds will be wrong.</b>
        What it finds looks the same as an image noted by Send, and cannot be told apart or taken back later. If
        you would rather not have that, do not run it.</p>
    <p class="mm-question-note">It takes a minute or more in a large library, and waits while you generate, your
        whole queue included.</p>`;

function status(text, error = false) {
    return `<p class="mm-question-message${error ? ' mm-question-error' : ''}" role="status" data-repair-status>${
        escapeHtml(text)}</p>`;
}

/** Which of its states the window shows: its name, its body, and its buttons after Close. */
function windowState() {
    if (pressing || running()) {
        return ['running', `${status(progressText())}
            <p class="mm-question-note">Close leaves it running.</p>`, 'cancel'];
    }
    if (lost) {
        return ['lost', status('The server did not answer the press. The search may be running: '
            + 'this window asks the server again.'), ''];
    }
    if (refusal) return ['refused', status(`The search was not started: ${reason(refusal)}.`, true), 'find'];
    if (search.state === 'failed') {
        const kept = search.named ? `${number(search.named)} of your images were named before it stopped` : 'Nothing was changed';
        return ['failed', status(`The search stopped: ${reason(search.error)}. ${kept}.`, true) + BEFORE, 'find'];
    }
    if (watched && search.state === 'done') {
        return ['done', status(resultText()), ''];
    }
    if (watched && search.state === 'cancelled') return ['cancelled', status('Cancelled: nothing was changed.'), 'find'];
    if (!left) return ['nothing', status('There is no older generation left to look for an image of.'), ''];
    return ['before', BEFORE, 'find'];
}

/**
 * The window's body and buttons, as the search stands. While it runs only its
 * status line is written again: rebuilt every second, the window took the
 * focus off its buttons.
 */
function drawWindow() {
    const element = showing?.element;
    if (!element) return;
    const [state, body, more] = windowState();
    if (state === drawn && state === 'running') {
        const line = element.querySelector('[data-repair-status]');
        if (line && line.textContent !== progressText()) line.textContent = progressText();
        const cancel = element.querySelector('[data-repair-cancel]');
        if (cancel) cancel.disabled = pressing || stopping;
        return;
    }
    drawn = state;
    const close = `<button type="button" class="mm-btn ${more === 'find' ? 'secondary' : 'primary'}" data-repair-close>Close</button>`;
    element.innerHTML = `<div class="mm-dialog mm-question-box">
            <h3 id="mm_repair_sent_from_match">Find the images older generations were sent from</h3>
            ${body}
            <div class="mm-dialog-buttons">${more === 'cancel'
                ? `<button type="button" class="mm-btn secondary" data-repair-cancel${pressing || stopping ? ' disabled' : ''}>Cancel</button>` : ''}${close}${
                more === 'find' ? '<button type="button" class="mm-btn primary" data-repair-find>Find and update</button>' : ''}</div>
        </div>`;
}

/** Find and update, or Cancel, pressed: `what` is 'start' - joined where it runs - or 'cancel'. */
async function press(scope, what) {
    pressing = true;
    stopping = what === 'cancel';
    presses += 1;
    refusal = null;
    lost = false;
    watched = true;
    if (what === 'start') search = { state: 'idle' };
    drawWindow();
    let answer = null;
    try {
        const response = await fetch(`${ROUTE}/${what}`, { method: 'POST' });
        answer = await response.json()
            .catch(() => ({ success: false, error: `the server answered ${response.status}, not what it says` }));
    } catch (error) {
        console.warn('[ModelManager] The search\'s press went unanswered:', error);
    }
    pressing = false;
    // Asked while the press was out: read before it, perhaps, and come after.
    presses += 1;
    if (!scope.live) return;
    if (!answer?.success) stopping = false;
    if (!answer) {
        // Sent, and perhaps taken: what the server says now decides.
        lost = true;
        drawWindow();
        ask(scope);
        return;
    }
    if (!answer.success) {
        refusal = answer.error;
        drawWindow();
        return;
    }
    taken(scope, answer, true);
}

/** The window: what the search does, before the press; where it is, while it runs; what it found, after. */
function review(scope) {
    if (showing) return;
    const element = document.createElement('dialog');
    element.className = 'mm-question mm-repair';
    element.setAttribute('aria-labelledby', 'mm_repair_sent_from_match');
    drawn = '';
    watched = running();
    showing = openDialog(element, { onClose: () => { element.remove(); showing = null; } });
    // On its own elements: they go with it.
    element.addEventListener('click', (event) => {
        if (event.target.closest('[data-repair-close]')) showing?.close('cancel');
        else if (event.target.closest('[data-repair-find]')) press(scope, 'start');
        else if (event.target.closest('[data-repair-cancel]')) press(scope, 'cancel');
    });
    drawWindow();
    ask(scope);
}
