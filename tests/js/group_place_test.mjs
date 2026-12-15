// Group by's list and its "then by" lists kept inside the tab (#444), in the
// Civitai Images and the Generations tabs alike (shared/grouping.mjs).
//
// The toolbar wraps onto more rows in a narrow tab, and Group by can end up
// near its right edge: the list, opened from the button's left edge, ran
// past the tab from 480 px of tab width, and a "then by" list, opened to the
// right of its grouping, from 760 px. Where it fits, the list opens where it
// always did - below the button, from its left edge - and a "then by" list
// to the right; else the list is moved in from the tab's edge, or opens above
// the button where below has no room, by placeMenu's rule read from the left;
// a "then by" list opens to the left, or over the list where neither side has
// room, and its bottom is kept in the window. A resize places an open list
// again.
//
// linkedom has no layout: the tab's box, the button's, the list's and its
// items' are stood in for, as a browser would measure them - the list where
// the stylesheet puts it until a place is set on it.
import { checker, mountTab, startTab, tabMarkup } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_gallery.py');
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_generations.py'));
const { check, waitFor, done } = checker();

globalThis.onAfterUiUpdate = () => {};
globalThis.fetch = async (url) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    if (href.includes('/gallery/browse')) {
        return reply({ success: true, seed: 1, more: false, state: { total: 0, filtered: 0 }, scope: { count: 0 },
                       tiles: [] });
    }
    if (href.includes('/generations/browse')) {
        return reply({ success: true, tiles: [], more: false, scope: { count: 0 },
                       state: { total: 0, filtered: 0, hidden_nsfw: 0, nsfw_count: 0, stored_generations: 0 } });
    }
    return reply({ success: true });
};

// The layout: the tab `frame` px wide, `frameLeft` from the window's left
// edge, the button at `button` (its top-left) inside its anchor, which the
// list is absolute in; the list 200 x 320, a row of it 39 px under "Nothing",
// a "then by" list 200 x 270.
const box = (left, top, width, height) => ({ x: left, y: top, left, top, width, height,
                                             right: left + width, bottom: top + height });
const layout = { frame: 1400, frameLeft: 0, button: { left: 300, top: 100 } };
const BUTTON = { width: 70, height: 33 };
const LIST = { width: 200, height: 320 };
const SUB = { width: 200, height: 270 };
// The Civitai Images tab's Order and Filters buttons, 200 px as the stylesheet
// draws them, and their menus: Filters' panel 280 x 420, and Order's list 240
// px - wider than its button, as a rule's test needs, where the tab's is 200 -
// each its own height unless a cap is set on it.
const TOOL_BUTTON = { width: 200, height: 33 };
const TOOL_MENUS = { 'gen-filters-panel': { width: 280, height: 420 }, 'gen-order-list': { width: 240, height: 200 } };
const toolButton = (el) => el.id === 'gal_filters' || el.id === 'gal_order' || el.id === 'gal_period'
    || Boolean(el.querySelector?.(':scope > #gal_filters, :scope > #gal_order, :scope > #gal_period'));
const px = (value) => (value && value !== 'auto' ? parseFloat(value) : null);
const proto = Object.getPrototypeOf(Object.getPrototypeOf(document.createElement('div')));
const real = proto.getBoundingClientRect;
proto.getBoundingClientRect = function getBoundingClientRect() {
    const classes = this.classList;
    if (this.id === 'gallery_app' || this.id === 'generations_app') return box(layout.frameLeft, 0, layout.frame, 2000);
    if (toolButton(this)) return box(layout.button.left, layout.button.top, TOOL_BUTTON.width, TOOL_BUTTON.height);
    const toolMenu = Object.entries(TOOL_MENUS).find(([name]) => classes?.contains(name))?.[1];
    if (toolMenu) {
        const anchor = this.parentElement.getBoundingClientRect();
        const cap = px(this.style.maxHeight);
        return box(anchor.left + (px(this.style.left) ?? 0), anchor.top + (px(this.style.top) ?? TOOL_BUTTON.height + 4),
                   toolMenu.width, cap !== null ? Math.min(toolMenu.height, cap) : toolMenu.height);
    }
    if (classes?.contains('gen-group-button') || classes?.contains('gen-group-anchor')) {
        return box(layout.button.left, layout.button.top, BUTTON.width, BUTTON.height);
    }
    if (classes?.contains('gen-group-sub')) {
        const item = this.parentElement.getBoundingClientRect();
        const left = px(this.style.left) !== null ? item.left + px(this.style.left)
            : this.style.right === '100%' ? item.left - SUB.width : item.right;
        const top = px(this.style.top) !== null ? item.top + px(this.style.top) : item.top - 5;
        return box(left, top, SUB.width, SUB.height);
    }
    if (classes?.contains('gen-group-item')) {
        const list = this.parentElement.getBoundingClientRect();
        const row = [...this.parentElement.querySelectorAll(':scope > .gen-group-item')].indexOf(this) + 1;
        return box(list.left + 4, list.top + 4 + 39 * row, LIST.width - 8, 39);
    }
    if (classes?.contains('gen-group-list')) {
        // Absolute in its anchor, which is the button's box: the stylesheet
        // puts it at the anchor's left, 4 px under it.
        const anchor = this.parentElement.getBoundingClientRect();
        const left = anchor.left + (px(this.style.left) ?? 0);
        const top = anchor.top + (px(this.style.top) ?? BUTTON.height + 4);
        return box(left, top, LIST.width, LIST.height);
    }
    return real ? real.call(this) : box(0, 0, 0, 0);
};

// linkedom has no offsetParent: the list's is its anchor, as in a browser.
for (const list of document.querySelectorAll('.gen-group-list, #gal_filters_panel, #gal_order_list, #gal_period_list')) {
    Object.defineProperty(list, 'offsetParent', { get: () => list.parentElement, configurable: true });
}

await startTab('gallery');
// The keydown listeners the Generations tab adds as it starts - some after
// its start has returned - and on which phase: linkedom runs a capture
// listener with the rest (tests/README.md). The Civitai Images tab's are in
// before this is listened for.
const generationsKeys = [];
const addListener = document.addEventListener.bind(document);
document.addEventListener = (type, listener, options) => {
    if (type === 'keydown') generationsKeys.push([options === true || Boolean(options?.capture), listener]);
    return addListener(type, listener, options);
};
await startTab('generations');

const TABS = [['Civitai Images', '#gallery_app', 'gal_group_by'], ['Generations', '#generations_app', 'gen_group_by']];
const click = (el) => el.dispatchEvent(new window.Event('click', { bubbles: true }));
const hover = (el) => el.dispatchEvent(new window.Event('mouseover', { bubbles: true }));
const rect = (el) => el.getBoundingClientRect();
const inside = (el) => {
    const r = rect(el);
    return r.left >= layout.frameLeft + 8 && r.right <= layout.frameLeft + layout.frame - 8
        && r.top >= 8 && r.bottom <= window.innerHeight - 8;
};

for (const [name, app, id] of TABS) {
    const button = document.getElementById(id);
    const list = document.querySelector(`${app} .gen-group-list`);
    const open = async (frame, at, height = 900, frameLeft = 0) => {
        if (!list.hidden) click(button);
        layout.frame = frame;
        layout.frameLeft = frameLeft;
        layout.button = at;
        window.innerWidth = frameLeft + frame;
        window.innerHeight = height;
        click(button);
        await waitFor(`${name}: the list`, () => !list.hidden);
    };
    const item = (n) => list.querySelectorAll('.gen-group-item')[n === 'last' ? list.querySelectorAll('.gen-group-item').length - 1 : n];
    const subOf = (el) => el.querySelector('.gen-group-sub');

    // ------------------------------------------------------------ where it fits
    await open(1400, { left: 300, top: 100 });
    check(`${name}: in a wide tab the list opens where the stylesheet puts it, below the button from its left edge`,
          [list.style.left, list.style.top], ['', '']);
    hover(item(0));
    check(`${name}: and a "then by" list to the right of its grouping`,
          [subOf(item(0)).hidden, subOf(item(0)).style.left, subOf(item(0)).style.right, subOf(item(0)).style.top],
          [false, '', '', '']);

    // ------------------------------------------------------------ near the tab's right edge
    await open(360, { left: 250, top: 100 });
    check(`${name}: in a 360 px tab, Group by near its right edge, the list opens leftward from the button's right edge, below it`,
          [inside(list), rect(list).right, rect(list).top], [true, 320, 137]);
    hover(item(0));
    check(`${name}:     a "then by" list with no room on either side opens over the list, inside the tab`,
          [subOf(item(0)).hidden, inside(subOf(item(0)))], [false, true]);

    await open(600, { left: 300, top: 100 });
    check(`${name}: in a 600 px tab the list fits, and stays`, [list.style.left, list.style.top], ['', '']);
    hover(item(0));
    check(`${name}:     its "then by" list, with no room to its right, opens to its left`,
          [subOf(item(0)).style.right, rect(subOf(item(0))).right <= rect(item(0)).left, inside(subOf(item(0)))],
          ['100%', true, true]);

    // ------------------------------------------------------------ near the window's bottom
    await open(1400, { left: 300, top: 380 }, 700);
    check(`${name}: with no room below the button, the list opens above it, still from the button's left edge`,
          [rect(list).bottom <= 380, rect(list).left, inside(list)], [true, 300, true]);
    await open(1400, { left: 300, top: 100 }, 600);
    hover(item('last'));
    check(`${name}: the last grouping's "then by" list is kept inside the window`,
          [rect(subOf(item('last'))).bottom <= 592, inside(subOf(item('last')))], [true, true]);

    // ------------------------------------------------------------ a tab not at the window's left edge
    await open(600, { left: 500, top: 100 }, 900, 200);
    hover(item(0));
    check(`${name}: in a 600 px tab 200 px from the window's edge, the list stays and its "then by" list opens to the left`,
          [list.style.left, subOf(item(0)).style.right, inside(subOf(item(0)))], ['', '100%', true]);
    await open(360, { left: 450, top: 100 }, 900, 200);
    check(`${name}:     in a 360 px tab there, the list opens leftward from the button's right edge`,
          [inside(list), rect(list).right], [true, 520]);
    hover(item(0));
    check(`${name}:     and a "then by" list with no room inside the tab on either side opens over the list, not past the tab's left edge`,
          inside(subOf(item(0))), true);

    // ------------------------------------------------------------ a short window
    await open(1400, { left: 300, top: 100 }, 260);
    hover(item('last'));
    check(`${name}: in a window shorter than a "then by" list, it starts at the window's top, not above it`,
          rect(subOf(item('last'))).top, 8);

    // ------------------------------------------------------------ a grouping already chosen
    // Two levels chosen: the first's "then by" list opens with the menu, placed as it opens.
    await open(1400, { left: 300, top: 100 });
    list.querySelector('[data-group-pick="model>day"]').dispatchEvent(new window.Event('click', { bubbles: true }));
    await waitFor(`${name}: model then day chosen`, () => list.hidden && button.textContent.includes('Day'));
    await open(600, { left: 300, top: 100 });
    const chosen = list.querySelector('.gen-group-item[data-group-first="model"]');
    check(`${name}: with Model then Day chosen, the menu opens on Model's "then by" list, to the left where the right has no room`,
          [subOf(chosen).hidden, subOf(chosen).style.right, inside(subOf(chosen))], [false, '100%', true]);
    await open(360, { left: 250, top: 100 });
    const moved = list.querySelector('.gen-group-item[data-group-first="model"]');
    check(`${name}:     and in a 360 px tab, where the list moves in, Model's "then by" list is placed from where the list is`,
          [subOf(moved).hidden, inside(subOf(moved))], [false, true]);
    click(button);
    list.hidden = false;
    list.querySelector('[data-group-pick=""]')?.dispatchEvent(new window.Event('click', { bubbles: true }));
    await waitFor(`${name}: back to Nothing`, () => button.textContent === 'Group by');

    // ------------------------------------------------------------ a resize while open
    await open(1400, { left: 300, top: 100 });
    layout.frame = 360;
    layout.button = { left: 250, top: 100 };
    window.innerWidth = 360;
    window.dispatchEvent(new window.Event('resize'));
    check(`${name}: the window narrowed while it is open, the list is placed again inside the tab`,
          inside(list), true);
    click(button);
    check(`${name}: and closes as before`, list.hidden, true);
}

// ------------------------------------------------------------ Order's and Filters' menus
// Placed by Group by's rule, read from the left (#444): the left edge on the
// button's; the right edge on it where the tab has no room to the right;
// moved in where neither side has room; above where below has none; capped
// with a scroll of its own in a window too short for it.
for (const [name, buttonId, menuId] of [['Filters', 'gal_filters', 'gal_filters_panel'], ['Order', 'gal_order', 'gal_order_list'],
                                       ['Uploaded', 'gal_period', 'gal_period_list']]) {
    const button = document.getElementById(buttonId);
    const menu = document.getElementById(menuId);
    // A menu not in the markup fails a check, not the suite.
    if (!button || !menu) {
        check(`${name}: its button and its menu are in the toolbar`, [!!button, !!menu], [true, true]);
        continue;
    }
    const open = (frame, at, height = 900, frameLeft = 0, windowWidth = frameLeft + frame + 400) => {
        if (!menu.hidden) click(button);
        layout.frame = frame;
        layout.frameLeft = frameLeft;
        layout.button = at;
        window.innerWidth = windowWidth;
        window.innerHeight = height;
        click(button);
    };
    open(1400, { left: 300, top: 100 });
    check(`444. ${name}: in a wide tab its menu opens below the button, its left edge on the button's`,
          [menu.hidden, rect(menu).left, rect(menu).top], [false, 300, 137]);
    open(1400, { left: 1160, top: 100 });
    check(`444. ${name}:     near the tab's right edge, its right edge on the button's`, rect(menu).right, 1360);
    open(360, { left: 80, top: 100 });
    check(`444. ${name}:     with no room either side, moved in, inside the tab`, inside(menu), true);
    open(1400, { left: 300, top: 600 }, 700);
    check(`444. ${name}:     with no room below, above the button`, [rect(menu).bottom, rect(menu).left], [596, 300]);
    open(1400, { left: 300, top: 60 }, 180);
    check(`444. ${name}:     in a window too short for it, capped with a scroll of its own, inside the window`,
          [menu.style.maxHeight, inside(menu)], ['164px', true]);
    open(1400, { left: 300, top: 100 });
    check(`444. ${name}:     opened again in a taller window, the cap is gone`, menu.style.maxHeight, '');
    // A tab 600 px wide, 200 px from the window's left: kept inside the tab, not the window.
    open(600, { left: 560, top: 100 }, 900, 200);
    check(`444. ${name}:     in a tab away from the window's edge, near its right edge: the right edge on the button's, inside the tab`,
          [rect(menu).right, inside(menu)], [760, true]);
    // The tab cut to the window (frameOf), and a menu wider than its tab
    // (placeFromLeft's capped width): kept to the window's and the tab's edges
    // (#497, a guard of the rule moved to menu.mjs).
    open(1400, { left: 700, top: 100 }, 900, 0, 800);
    check(`444. ${name}:     in a tab wider than the window, near the window's right edge: inside the window`,
          rect(menu).right, 792);
    open(1400, { left: -50, top: 100 }, 900, -200, 1200);
    check(`444. ${name}:     in a tab that starts left of the window, its button cut by the edge: inside the window`,
          rect(menu).left, 8);
    open(200, { left: 0, top: 100 }, 900, 0, 600);
    check(`444. ${name}:     wider than its tab: moved in from the tab's left edge`, rect(menu).left, 8);
    click(button);
    check(`444. ${name}:     and closes as before`, menu.hidden, true);
}

// Esc with the Generations tab's Group by open: closed on the way down, as
// the Civitai Images tab's is - the WebUI's own Esc, added before any of the
// page's, threw an error in the console (#444).
// Since #468 the tabs' own Esc listeners are on the way down too: Group by's
// is found by name, and a key is handed to every listener on the way down in
// the order added, as a browser hands it, until one stops it.
const onTheWayDown = generationsKeys.filter(([capture]) => capture).map(([, listener]) => listener);
check('444. the Generations tab listens for Group by\'s Esc on the way down',
      onTheWayDown.filter((listener) => listener.name === 'escapeGroupMenu').length, 1);
const genList = document.querySelector('#generations_app .gen-group-list');
const key = (name) => {
    const seen = [];
    let stopped = false;
    const event = { key: name, preventDefault: () => seen.push('preventDefault'),
                    stopPropagation: () => {},
                    stopImmediatePropagation: () => { seen.push('stopImmediatePropagation'); stopped = true; } };
    for (const listener of onTheWayDown) {
        listener(event);
        if (stopped) break;
    }
    return seen;
};
if (!genList.hidden) click(document.getElementById('gen_group_by'));
click(document.getElementById('gen_group_by'));
check('444.     Esc with Group by\'s list open: closed, and the key goes no further',
      [key('Escape'), genList.hidden], [['preventDefault', 'stopImmediatePropagation'], true]);
click(document.getElementById('gen_group_by'));
check('444.     another key leaves the list open and the key alone', [key('Enter'), genList.hidden], [[], false]);
click(document.getElementById('gen_group_by'));
check('444.     with nothing open, Esc goes on (back up a level, the viewer, the WebUI)', key('Escape'), []);

done();
