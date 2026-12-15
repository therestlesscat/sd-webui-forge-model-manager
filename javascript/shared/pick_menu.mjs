/**
 * A dropdown drawn as a menu (#497): a button that says the filter's name and
 * what is chosen ("Has Civitai Data All"), opening under it a list of the
 * dropdown's choices, the chosen one marked. The dropdown stays in the page,
 * hidden, as what the search, Save Search and every reader by id read: a pick
 * sets its value and fires its own change, so whatever listens to it hears a
 * pick as it heard a hand pick in the dropdown.
 *
 * The dropdown is the state; this keeps none of its own, and finds its parts
 * by id each time - `<id>` the dropdown, `<id>_btn` the button, `<id>_list`
 * the list - as Gradio can redraw the markup they are in. The list is built
 * from the dropdown's options each time it opens.
 *
 * As the tick lists (tick_list.mjs): one list open at a time, of either kind -
 * a click outside closes it, heard on the document's way down; Esc closes it,
 * heard on the way down from the menu's making, and goes no further, unless
 * it is not showing or a dialog or the viewer is open over it. Each list is
 * placed in its tab as it opens (menu.mjs's placeToolbarMenu).
 *
 * Setting a dropdown from code fires nothing: whoever sets one calls the
 * menu's `draw()` after, and each menu draws itself again after every update
 * of the page as a net, writing only what differs.
 *
 * It does nothing as it is imported.
 */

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
const { escapeHtml, setText, setTitle } = await shared('core.mjs');
const { placeToolbarMenu } = await shared('menu.mjs');
const { dialogShowing } = await shared('dialog.mjs');
const { viewerIsOpen } = await shared('viewer.mjs');

/**
 * @param {object} parts
 * @param {string} parts.id - the dropdown's id; its button is `<id>_btn`, its list `<id>_list`
 * @param {string} [parts.tab] - the id of the tab the list is kept inside
 * @param {object} scope - the tab's scope: every listener and the after-update net go through it
 * @returns {{open: () => boolean, close: () => void, toggle: () => void, draw: () => void}}
 */
export function pickMenu({ id, tab = null }, scope) {
    const select = () => document.getElementById(id);
    const button = () => document.getElementById(`${id}_btn`);
    const list = () => document.getElementById(`${id}_list`);

    const menu = {
        open: () => list()?.hidden === false,
        close() {
            const el = list();
            if (!el || el.hidden) return;
            el.hidden = true;
            button()?.setAttribute('aria-expanded', 'false');
        },
        toggle() {
            const el = list();
            const btn = button();
            const dropdown = select();
            if (!el || !btn || !dropdown) return;
            if (!el.hidden) {
                menu.close();
                return;
            }
            if (btn.disabled) return;
            el.innerHTML = [...dropdown.options].map((option) => {
                const chosen = option.value === dropdown.value;
                return `<button type="button" role="menuitemradio" aria-checked="${chosen}"`
                    + ` class="${chosen ? 'gen-group-chosen' : ''}" data-value="${escapeHtml(option.value)}"`
                    + `${option.disabled ? ` disabled title="${escapeHtml(option.title)}"` : ''}>`
                    + `${escapeHtml(option.textContent.trim())}</button>`;
            }).join('');
            el.hidden = false;
            btn.setAttribute('aria-expanded', 'true');
            placeToolbarMenu(el, btn, tab ? document.getElementById(tab) : null);
        },
        /** The button's words, its tooltip and whether it can be pressed, from the dropdown. */
        draw() {
            const btn = button();
            const dropdown = select();
            if (!btn || !dropdown) return;
            const name = btn.querySelector('.filter-menu-name')?.textContent.trim() || '';
            const choice = dropdown.selectedOptions?.[0]?.textContent.trim()
                ?? [...dropdown.options].find((option) => option.value === dropdown.value)?.textContent.trim() ?? '';
            const shown = btn.querySelector('.filter-menu-choice');
            if (shown) setText(shown, choice);
            const hint = dropdown.title || btn.dataset.hint || '';
            setTitle(btn, hint ? `${name} ${choice}\n${hint}` : `${name} ${choice}`);
            if (btn.disabled !== dropdown.disabled) btn.disabled = dropdown.disabled;
            if (dropdown.disabled) menu.close();
        },
    };

    /** A choice picked: the dropdown's value and its own change, which draws the button again. */
    function pick(value) {
        const dropdown = select();
        menu.close();
        if (!dropdown || dropdown.value === value) return;
        dropdown.value = value;
        dropdown.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // A press on the button opens or closes the list; a press on a choice
    // picks it; any other click closes the list. On the way down: Sync and
    // Load Models stop their click before it bubbles.
    scope.listen(document, 'click', (event) => {
        const target = event.target;
        if (target?.closest?.(`#${id}_btn`)) {
            menu.toggle();
            return;
        }
        const choice = target?.closest?.(`#${id}_list button[data-value]`);
        if (choice) {
            if (!choice.disabled) pick(choice.dataset.value);
            return;
        }
        if (target?.closest?.(`#${id}_list`)) return;
        menu.close();
    }, true);

    // Esc closes the open list, and only while it is open and showing, with
    // no dialog or viewer over it - heard on the document's way down from the
    // menu's making, and stopped there, as a tick list's is.
    scope.listen(document, 'keydown', (event) => {
        if (event.key !== 'Escape' || !menu.open() || list().offsetParent === null) return;
        if (dialogShowing() || viewerIsOpen()) return;
        event.preventDefault?.();
        event.stopImmediatePropagation?.();
        menu.close();
    }, true);

    // A change the dropdown fires - a pick, or code that fires one - and every
    // update of the page, as a net for code that sets it silently.
    scope.listen(document, 'change', (event) => {
        if (event.target === select()) menu.draw();
    });
    scope.afterUpdate(menu.draw);

    menu.draw();
    return menu;
}
