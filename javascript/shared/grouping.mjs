/**
 * Group by and search, for the tabs of tiles - the Generations tab and the
 * Civitai Images tab alike (#283): what a Group by value groups by, one
 * grouping or two; its menu, each grouping with what to group its groups by
 * then, kept inside the tab (#444); and the search box. Each tab says its own groupings and what a choice
 * does; neither imports the other's script.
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
// The rule that keeps a list inside its tab is menu.mjs's, which every tab
// loads; the Civitai Images and Generations tabs still take placeToolbarMenu
// from here.
const { placeFromLeft, frameOf, placeToolbarMenu } = await shared('menu.mjs');
export { placeToolbarMenu };

// Kept from the tab's edges, as the ⋯ menus are from the window's (menu.mjs).
const MARGIN = 8;

/**
 * Group by's list, placed in its tab: it stays absolute in its anchor, so it
 * moves with the toolbar as the page scrolls, set where placeFromLeft says. It
 * is not capped in height: a scroll of its own would cut off its "then by"
 * lists. Its eight rows stand about 320 px in the theme's font (headless Edge).
 */
function placeList(list, button, frame) {
    list.style.left = '';
    list.style.top = '';
    const size = list.getBoundingClientRect();
    // Where it fits, it stays where the stylesheet puts it, to the pixel.
    if (size.left >= frame.left + MARGIN && size.right <= frame.right - MARGIN
        && size.bottom <= frame.height - MARGIN) return;
    const at = placeFromLeft({ width: size.width, height: size.height }, button.getBoundingClientRect(), frame);
    const anchor = list.offsetParent?.getBoundingClientRect() ?? { left: 0, top: 0 };
    list.style.left = `${at.left - anchor.left}px`;
    list.style.top = `${at.top - anchor.top}px`;
}

/**
 * A toolbar menu button's words (#444): into its text part - which the
 * stylesheet cuts with "…" where longer than the button - or the button where
 * it has none; and on hover, the whole of them over what the button does
 * (`data-hint`). Each written only where it differs: this runs after every
 * update.
 */
export function showButtonText(button, text) {
    if (!button) return;
    setText(button.querySelector('.gen-group-text') || button, text);
    setTitle(button, button.dataset.hint ? `${text}\n${button.dataset.hint}` : text);
}

/**
 * A "then by" list: to the right of its grouping, as it always opened; else to
 * its left; where neither side has room, over the list, placed as the list is.
 * Its bottom is kept inside the window.
 */
function placeSub(sub, item, frame) {
    sub.style.left = '';
    sub.style.right = '';
    sub.style.top = '';
    let box = sub.getBoundingClientRect();
    if (box.right > frame.right - MARGIN) {
        sub.style.left = 'auto';
        sub.style.right = '100%';
        box = sub.getBoundingClientRect();
        if (box.left < frame.left + MARGIN) {
            sub.style.right = 'auto';
            const at = placeFromLeft({ width: box.width, height: box.height }, item.getBoundingClientRect(), frame);
            const parent = item.getBoundingClientRect();
            sub.style.left = `${at.left - parent.left}px`;
            sub.style.top = `${at.top - parent.top}px`;
            return;
        }
    }
    const over = box.bottom - (frame.height - MARGIN);
    if (over > 0) sub.style.top = `${Math.max(MARGIN, box.top - over) - item.getBoundingClientRect().top}px`;
}

/**
 * What a Group by value groups by, in order: one grouping, or two joined by
 * ">" ("model>day"), a group of the first opening onto groups of the second.
 * Anything not in `names` is no grouping - grouping_chain() on the server.
 */
export function groupChain(value, names) {
    const keys = String(value || '').split('>');
    return keys.length <= 2 && keys.every((key) => names[key]) ? keys : [];
}

/** What the Group by button says: Group by, and the chain's names in brackets where there is one. */
export function groupLabel(value, names) {
    const chain = groupChain(value, names);
    return chain.length ? `Group by (${chain.map((key) => names[key]).join(' › ')})` : 'Group by';
}

/**
 * A tab's Group by menu: a menu rather than a list - the groupings, a click
 * grouping by one, and beside each, on hover, what to group its groups by
 * then: any other. Built from `names` into the tab's empty list each time it
 * opens. Its listeners go through the tab's `work`, so they stop with it.
 *
 * @param work      the tab's tabWork()
 * @param options   app: the tab's root selector; button: the Group by button's id;
 *                  names: grouping -> its name; current(): the value chosen;
 *                  choose(value): what a pick does
 * @returns {showChoice, close}: the button made to say the choice, the menu closed
 */
export function groupMenu(work, { app, button, names, current, choose }) {
    const byId = (id) => document.getElementById(id);
    const list = () => document.querySelector(`${app} .gen-group-list`);
    const frame = () => frameOf(document.querySelector(app));

    function html() {
        const keys = Object.keys(names);
        const value = current();
        const chain = groupChain(value, names);
        const pick = (choice, text) => `<button type="button" data-group-pick="${escapeHtml(choice)}"
            class="${choice === value ? 'gen-group-chosen' : ''}">${escapeHtml(text)}</button>`;
        return pick('', 'Nothing') + keys.map((first) => `
            <div class="gen-group-item" data-group-first="${first}">
                <button type="button" data-group-pick="${first}" class="${chain[0] === first ? 'gen-group-chosen' : ''}"
                        aria-haspopup="true">${escapeHtml(names[first])}<span>▸</span></button>
                <div class="gen-group-sub gen-menu-panel" hidden>
                    <div class="gen-group-sub-title">then by</div>
                    ${keys.filter((key) => key !== first).map((key) => pick(`${first}>${key}`, names[key])).join('')}
                </div>
            </div>`).join('');
    }

    /** The "then by" list of one grouping open, any other closed. */
    function openItem(item) {
        list()?.querySelectorAll('.gen-group-item').forEach((other) => {
            const open = other === item;
            other.classList.toggle('gen-group-open', open);
            const sub = other.querySelector('.gen-group-sub');
            if (sub) sub.hidden = !open;
            if (sub && open) placeSub(sub, other, frame());
        });
    }

    /** The list, and its open "then by" list, placed again - as it opens, and as the window changes size. */
    function place() {
        const menu = list();
        if (!menu || menu.hidden) return;
        placeList(menu, byId(button), frame());
        const item = menu.querySelector('.gen-group-item.gen-group-open');
        const sub = item?.querySelector('.gen-group-sub');
        if (sub) placeSub(sub, item, frame());
    }

    function close() {
        const menu = list();
        if (!menu || menu.hidden) return false;
        menu.hidden = true;
        byId(button)?.setAttribute('aria-expanded', 'false');
        return true;
    }

    work.listen(document, 'click', (event) => {
        const target = event.target;
        const menu = list();
        if (!menu) return;
        if (target.closest?.(`#${button}`)) {
            if (!close()) {
                menu.innerHTML = html();
                menu.hidden = false;
                byId(button)?.setAttribute('aria-expanded', 'true');
                placeList(menu, byId(button), frame());
                // The chosen grouping's "then by" list open, to change the second.
                openItem(menu.querySelector('.gen-group-item > .gen-group-chosen')?.parentElement || null);
            }
            return;
        }
        if (menu.hidden) return;
        const pick = target.closest?.('[data-group-pick]');
        if (pick && menu.contains(pick)) {
            close();
            choose(pick.dataset.groupPick);
            return;
        }
        const item = target.closest?.('.gen-group-item');
        if (item && menu.contains(item)) {
            openItem(item);
            return;
        }
        if (!target.closest?.(`${app} .gen-group-menu`)) close();
    });

    // Open while the window changes size - the toolbar's rows with it - it is placed again.
    work.listen(window, 'resize', place);

    work.listen(document, 'mouseover', (event) => {
        const item = event.target.closest?.('.gen-group-item');
        if (item && list()?.contains(item) && !item.classList.contains('gen-group-open')) openItem(item);
    });

    return {
        /** The button says the grouping - writing nothing when it already does: this runs after every update. */
        showChoice: () => showButtonText(byId(button), groupLabel(current(), names)),
        close,
    };
}

/**
 * A tab's search box, as it starts: empty, whatever the browser kept in it,
 * and searching again when its × empties it - which changes nothing a change
 * event would tell, only a search event.
 */
export function startSearchBox(box, search) {
    if (!box) return;
    box.value = '';
    box.addEventListener('search', () => search(box.value));
}
