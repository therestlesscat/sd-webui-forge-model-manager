/**
 * A list to choose one thing from, with a search over it (#507): a dropdown
 * for a choice too long to scroll through, such as Send as in the settings
 * window, with every sampler this WebUI has. The caller draws the button that
 * says what is chosen and opens this on its press, naming the choices; a pick
 * is told to the caller, and nothing is kept here.
 *
 * The focus stays in the search. The arrows move through the choices that hold
 * what is typed, Enter or a click picks one, Esc closes the list alone - the
 * dialog it stands in stays open - and Tab closes it and goes on from the
 * button. A click elsewhere closes it too, and a scroll of what lies behind,
 * as its place is worked out for the moment it opens. Its size is kept while
 * the search narrows it, so nothing moves under the pointer. One is open at a
 * time, for the page.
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
const { escapeHtml } = await shared('core.mjs');
const { placeToolbarMenu } = await shared('menu.mjs');

const ID = 'mm_search_menu';
let shown = null;   // the one open: { button, close }

// ComfyUI writes dpmpp_2m where Forge writes DPM++ 2M: either finds the other.
const plain = (text) => text.toLowerCase().replace(/\+\+/g, 'pp').replace(/[\s_-]+/g, ' ').trim();

/** Whether a name holds every word typed, in any order, however it spells its spaces. */
export function nameMatches(name, typed) {
    const text = plain(name);
    return plain(typed).split(' ').every((word) => text.includes(word));
}

/** The open list closed, if one is; the focus goes back to its button when `refocus`. */
export function closeSearchMenu(refocus = false) {
    shown?.close(refocus);
}

/**
 * The list opened under `button`, or closed when it is that button's already.
 *
 * @param {object} parts
 * @param {HTMLElement} parts.button - what opens it: its aria-expanded is kept here
 * @param {HTMLElement} parts.inside - what the list is added to: the open dialog, as nothing outside it can be pressed
 * @param {string} parts.label - what is chosen, for a screen reader
 * @param {{value: string, label: string}[]} parts.choices - one with an empty value chooses nothing
 * @param {string} parts.chosen - the value chosen now, marked
 * @param {(value: string) => void} parts.onPick - told the value picked, once the list is closed
 */
export function openSearchMenu({ button, inside, label, choices, chosen, onPick }) {
    const again = shown?.button === button;
    closeSearchMenu(again);
    if (again) return;

    const panel = document.createElement('div');
    panel.className = 'gen-menu-panel mm-search-menu';
    panel.innerHTML = `
        <input type="search" class="mm-settings-input" role="combobox" aria-expanded="true" aria-autocomplete="list"
               aria-controls="${ID}_list" aria-label="${escapeHtml(`Search: ${label}`)}" placeholder="Search"
               autocomplete="off" spellcheck="false">
        <div class="mm-search-menu-list" id="${ID}_list" role="listbox" aria-label="${escapeHtml(label)}">${
        choices.map((choice, at) => `<button type="button" role="option" tabindex="-1" id="${ID}_${at}" data-at="${at}"
            aria-selected="${choice.value === chosen}" class="${choice.value === chosen ? 'gen-group-chosen' : ''}">${
            escapeHtml(choice.label)}</button>`).join('')}</div>
        <div class="mm-search-menu-none" role="status"></div>`;
    const search = panel.querySelector('input');
    const list = panel.querySelector('.mm-search-menu-list');
    const options = [...list.querySelectorAll('button')];
    let active = null;

    const point = (option, scroll = true) => {
        active?.classList.remove('mm-search-menu-active');
        active = option ?? null;
        active?.classList.add('mm-search-menu-active');
        if (active) search.setAttribute('aria-activedescendant', active.id);
        else search.removeAttribute('aria-activedescendant');
        if (scroll) active?.scrollIntoView?.({ block: 'nearest' });
    };
    /**
     * What is typed: the choices that hold it, the one it names in full pointed
     * at, else the first - the one that chooses nothing (Not mapped) last of
     * all, or "ma" for Euler Max and Enter would undo the choice.
     */
    const narrow = () => {
        const found = options.filter((option) => {
            option.hidden = !nameMatches(option.textContent, search.value);
            return !option.hidden;
        });
        panel.querySelector('.mm-search-menu-none').textContent = found.length ? '' : 'No match';
        const named = search.value.trim()
            ? found.find((option) => plain(option.textContent) === plain(search.value))
            : options.find((option) => option.getAttribute('aria-selected') === 'true');
        point(named ?? found.find((option) => choices[Number(option.dataset.at)].value) ?? found[0]);
    };
    const step = (by) => {
        const found = options.filter((option) => !option.hidden);
        if (found.length) point(found[(found.indexOf(active) + by + found.length) % found.length]);
    };
    const pick = (option) => {
        const { value } = choices[Number(option.dataset.at)];
        close(true);
        onPick(value);
    };

    const onKey = (event) => {
        // A word still being composed keeps its Enter and its arrows.
        if (event.isComposing) return;
        if (event.key === 'Tab') {
            close(true);
            return;
        }
        if (event.key === 'ArrowDown') step(1);
        else if (event.key === 'ArrowUp') step(-1);
        else if (event.key === 'Enter') {
            if (active) pick(active);
        } else if (event.key === 'Escape') close(true);
        else return;
        event.preventDefault();
        event.stopPropagation();
    };
    const onAway = (event) => {
        if (!panel.contains(event.target) && !button.contains(event.target)) close(false);
    };
    const onScroll = (event) => {
        if (!panel.contains(event.target)) close(false);
    };
    const place = () => placeToolbarMenu(panel, button);
    function close(refocus) {
        if (shown?.button !== button) return;
        shown = null;
        document.removeEventListener('click', onAway, true);
        document.removeEventListener('scroll', onScroll, true);
        window.removeEventListener('resize', place);
        panel.remove();
        button.setAttribute('aria-expanded', 'false');
        if (refocus) button.focus({ preventScroll: true });
    }

    panel.addEventListener('keydown', onKey);
    search.addEventListener('input', narrow);
    // The focus stays in the search, whatever of the list is pressed: gone
    // from it, Esc would reach the dialog and close that.
    panel.addEventListener('mousedown', (event) => {
        if (event.target !== search) event.preventDefault();
    });
    panel.addEventListener('mousemove', (event) => {
        const option = event.target.closest?.('button');
        if (option && option !== active) point(option, false);
    });
    panel.addEventListener('click', (event) => {
        const option = event.target.closest?.('button');
        if (option) pick(option);
    });
    document.addEventListener('click', onAway, true);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', place);

    shown = { button, close };
    panel.style.minWidth = `${button.getBoundingClientRect().width}px`;
    inside.appendChild(panel);
    button.setAttribute('aria-expanded', 'true');
    place();
    panel.style.width = `${panel.getBoundingClientRect().width}px`;
    list.style.height = `${list.getBoundingClientRect().height}px`;
    narrow();
    search.focus({ preventScroll: true });
}
