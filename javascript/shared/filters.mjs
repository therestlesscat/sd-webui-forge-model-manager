/**
 * What both tabs' filter bars share: base models in order, the file size
 * boxes, a saved search and its button, and the Options button.
 */

/**
 * Base model names in the order a filter lists them: alphabetical, with
 * 'Other' - a catch-all - at the bottom rather than in the middle.
 */
export function sortBaseModels(values) {
    const named = values.filter(v => v !== 'Other');
    named.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    return values.includes('Other') ? named.concat('Other') : named;
}

/**
 * A file size box's value in GB, or '' when it is empty or not a positive
 * number - which apiCall and the stream both leave out of the request. Both
 * tabs' File Size filters.
 */
export function sizeBound(id) {
    const value = parseFloat(document.getElementById(id)?.value);
    return Number.isFinite(value) && value > 0 ? value : '';
}

// ------------------------------------------------------ saved searches
// A tab's Save Search: one set of filters, kept in the database (the same in
// every browser, and in both WebUIs when they share it).

/** A tab's saved filters, or null: none saved, or the server not answering. */
export async function savedSearch(tab) {
    try {
        const data = await (await fetch(`/model-manager/saved-search?tab=${encodeURIComponent(tab)}`,
                                        { cache: 'no-store' })).json();
        return data && data.success ? data.filters : null;
    } catch (e) {
        return null;
    }
}

/** Save a tab's filters, or forget them with null. Whether the server kept it. */
export async function saveSearch(tab, filters) {
    try {
        const data = await (await fetch('/model-manager/saved-search', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tab, filters }) })).json();
        return Boolean(data && data.success);
    } catch (e) {
        return false;
    }
}

// Each icon button's flash under way, so a second press starts it again.
const saveFlashes = new Map();

/**
 * Say on a tab's Save Search button what happened, for a moment. An icon
 * button (#497) shows a tick, or a cross for "Cleared", in its disk's place,
 * and says the words to a screen reader (`<id>_said`); a button of words
 * shows them in place of its own.
 */
export function flashSaveSearch(buttonId, text) {
    const btn = document.getElementById(buttonId);
    if (!btn) return;
    if (!btn.querySelector('.filter-save-disk')) {
        btn.textContent = text;
        setTimeout(() => { btn.textContent = 'Save Search'; }, 1500);
        return;
    }
    const words = text.replace(/^[^A-Za-z]+/, '');
    const cleared = words === 'Cleared';
    const said = document.getElementById(`${buttonId}_said`);
    if (said) said.textContent = words;
    btn.classList.toggle('filter-saved', !cleared);
    btn.classList.toggle('filter-cleared', cleared);
    clearTimeout(saveFlashes.get(buttonId));
    // The words go with the mark, so the next press's words are news to a screen reader.
    saveFlashes.set(buttonId, setTimeout(() => {
        document.getElementById(buttonId)?.classList.remove('filter-saved', 'filter-cleared');
        const status = document.getElementById(`${buttonId}_said`);
        if (status) status.textContent = '';
    }, 1500));
}

/**
 * A tab's Options button (#497): how many of its choices narrow the results
 * and are in force - "(none)", "(1)" - marked while any is; its tooltip names
 * every ticked choice, counted or not. Each choice is a box, named by its
 * label, or a name and whether it is on; `counts` says whether it narrows
 * the results now. Written only where it differs: it is drawn after every
 * update of the page too.
 */
export function drawOptionsButton(buttonId, choices) {
    const btn = document.getElementById(buttonId);
    if (!btn) return;
    const on = (choice) => choice.on ?? Boolean(choice.box?.checked);
    const count = choices.filter((choice) => on(choice) && choice.counts).length;
    const ticked = choices.filter(on)
        .map((choice) => choice.name ?? choice.box?.closest('label')?.textContent.trim() ?? '');
    const text = count ? `(${count})` : '(none)';
    const shown = btn.querySelector('.filter-menu-choice');
    if (shown && shown.textContent !== text) shown.textContent = text;
    const title = `Options ${text}\n${ticked.length ? `Ticked: ${ticked.join('; ')}` : 'Nothing ticked'}`;
    if (btn.title !== title) btn.title = title;
    if (btn.classList.contains('gen-filters-on') !== count > 0) btn.classList.toggle('gen-filters-on', count > 0);
}

/**
 * Trained or merged is a question only checkpoints answer: a tab's
 * checkpoint-type filter (`<prefix>_checkpoint_type`) is usable only while
 * Checkpoint is among the types its Type has ticked - beside others too, as
 * it then narrows the checkpoints alone (#341).
 *
 * Disabled rather than hidden, so the filter bar keeps its shape and the
 * control explains itself when it cannot be used.
 */
export function syncCheckpointType(prefix, types) {
    const checkpointType = document.getElementById(`${prefix}_checkpoint_type`);
    if (!checkpointType) return;

    const applies = (types || []).includes('Checkpoint');
    checkpointType.disabled = !applies;
    checkpointType.title = applies
        ? 'Show only trained checkpoints, or only merges'
        : 'Only applies when Type includes Checkpoint';
    // Its box greyed: the menu's holder since #497, the captioned group before.
    // Drawn as a menu, its button copies the dropdown's disabled state and
    // tooltip each time it is drawn (pick_menu.mjs).
    checkpointType.closest('.filter-pick, .filter-group')?.classList.toggle('filter-disabled', !applies);
}
