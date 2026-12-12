/**
 * Both tabs' grids, and the settings window's card previews, are drawn here:
 * a card, the page strip under the grid, and the grid itself, its rows kept
 * even at the card size a tab sets. They take what to show and read no
 * setting; each tab turns its own data into that.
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
const { escapeHtml, dataAttributes, formatNumber, formatDay } = await shared('core.mjs');
const { cardVideoTag, mediaFallback } = await shared('media.mjs');

// How many newer versions the badge's tooltip names before "and N more".
const NEWER_NAMED = 5;

/**
 * A card's New version badge (#218), both tabs alike: what the server says
 * was published after every version held (`newer_versions`, #463), newest
 * first.
 * The tooltip names each with its base model and what keeps it from a plain
 * download; `onSite(id)` answers for a version the server could not say of
 * (the Civitai Browser's own marks), and `versions_synced_at`, where the
 * list is the stored one, says how old it is. Nothing, when nothing is newer.
 * With a base model picked (#387) the server names it (`newer_for`) and
 * says whether a version is held on it (`newer_held_on_base`): the first
 * line says what the versions are newer than.
 */
export function newerVersionsBadge(model, onSite = () => null) {
    const newer = model?.newer_versions || [];
    if (!newer.length) return [];
    const why = (v) => [v.base_model, v.paid ? v.paid.toLowerCase() : '',
                        (v.on_site_only ?? onSite(v.id)) ? 'on-site only' : ''].filter(Boolean).join(', ');
    const named = newer.slice(0, NEWER_NAMED).map((v) => (why(v) ? `${v.name} (${why(v)})` : v.name));
    const more = newer.length > NEWER_NAMED ? [`and ${newer.length - NEWER_NAMED} more`] : [];
    const asOf = model.versions_synced_at ? [`As of the last sync, ${formatDay(model.versions_synced_at)}`] : [];
    const than = !model.newer_for ? 'any version you have'
        : model.newer_held_on_base ? `the ${model.newer_for} versions you have`
        : `every version you have, none of them for ${model.newer_for}`;
    return [{
        cls: 'newer-badge',
        text: newer.length === 1 ? 'New version' : `${newer.length} new versions`,
        title: [`Newer on Civitai than ${than}: ${[...named, ...more].join(', ')}`, ...asOf].join('\n'),
    }];
}

/**
 * A model's reception, as Civitai reports it since star ratings went away.
 *
 * Renders nothing when nobody has voted, so a card is not cluttered with
 * two zeroes. A down count of zero still shows once there are up votes,
 * because "52.9K up, 0 down" is worth knowing.
 */
export function renderThumbs(up, down) {
    const ups = Number(up) || 0;
    const downs = Number(down) || 0;
    if (!ups && !downs) return '';

    const total = ups + downs;
    const share = Math.round((ups / total) * 100);
    const title = `${ups.toLocaleString()} up, ${downs.toLocaleString()} down (${share}% positive)`;

    return `<span class="mm-thumbs" title="${escapeHtml(title)}">`
         + `<span class="mm-thumbs-up">▲ ${formatNumber(ups)}</span>`
         + `<span class="mm-thumbs-down">▼ ${formatNumber(downs)}</span>`
         + `</span>`;
}

/**
 * A model's Rating, Votes and Downloads, as rows of a details table - the
 * same in both tabs (#208). Each is shown only when there is one; `downloads`
 * null when not known. The rating had the downloads in brackets in the Model
 * Manager, read as how many had rated it, and the thumbs as its count of
 * ratings for a version not downloaded.
 */
export function statsRows({ rating, up, down, downloads }) {
    const votes = renderThumbs(up, down);
    return (Number(rating) > 0 ? `<tr><td>Rating</td><td>★ ${Number(rating).toFixed(1)}</td></tr>` : '')
        + (votes ? `<tr><td>Votes</td><td>${votes}</td></tr>` : '')
        + (downloads !== null && downloads !== undefined
            ? `<tr><td>Downloads</td><td>${formatNumber(downloads)}</td></tr>` : '');
}

const COMMERCIAL_USES = {
    // Each permission named in full.
    'None': 'No commercial use permitted',
    'Image': 'Sell generated images',
    'Rent': 'Use in paid generation services outside Civitai',
    'RentCivit': 'Use in paid generation services on Civitai',
    'Sell': 'Sell the original model',
    'SellMerge': 'Sell merged models',
};

/**
 * What a model allows for commercial use, as markup: escaped, since a record
 * file beside a model can hold any text here. Civitai sends a list
 * (["Image","Rent"]); the library stores it as "{Image,Rent}".
 */
function formatCommercialUse(value) {
    if (Array.isArray(value)) value = `{${value.join(',')}}`;
    if (!value) return 'Unknown';
    value = String(value);
    // Civitai's list of what is allowed, empty: nothing is (#444).
    if (value.trim() === '{}') return 'No commercial use permitted';

    const match = value.match(/^\{(.+)\}$/);
    if (match) {
        const values = match[1].split(',').map(v => v.trim());
        return escapeHtml(values.map(v => COMMERCIAL_USES[v] || v).join(', '));
    }
    return escapeHtml(COMMERCIAL_USES[value] || value);
}

const yesNo = (value) => (value === true ? 'Yes' : value === false ? 'No' : 'Unknown');

/**
 * A model's licence, as rows of a details table - the same in both tabs, and
 * in a version not downloaded (#490): Civitai sets it per model. Nothing when
 * none of it is known.
 */
export function licenceRows({ commercial, derivatives, differentLicense }) {
    if ([commercial, derivatives, differentLicense].every((v) => v === null || v === undefined)) return '';
    return `<tr><td rowspan="3" class="license-label-cell">License</td><td>Commercial: ${formatCommercialUse(commercial)}</td></tr>`
        + `<tr><td>Share merges or derivative models: ${yesNo(derivatives)}</td></tr>`
        + `<tr><td>Apply a different license to derivative models: ${yesNo(differentLicense)}</td></tr>`;
}

/**
 * How many columns to lay a page of cards out in, so its rows come out even.
 *
 * Use the fewest rows the width allows, then spread the cards across them:
 * ten cards with room for nine is 5 + 5, not 9 + 1, and stays 5 + 5 down to
 * room for five. Only when another row is unavoidable does it change - room
 * for four is 4 + 4 + 2, which is as even as equal columns get.
 */
export function balancedColumns(cardCount, fit) {
    if (cardCount < 1 || fit < 1) return Math.max(fit, 1);
    const rows = Math.ceil(cardCount / fit);
    return Math.ceil(cardCount / rows);
}

/**
 * Keep a card grid's rows even: cap its card list at the balanced column
 * count, so the flex-wrap layout wraps there.
 *
 * Call it after each render. The first call also starts watching the grid's
 * width, so a resize re-balances it. The card width is measured from the
 * cards, so the card size setting needs no wiring of its own; a hidden tab
 * has no width and is left as it was until it is shown.
 *
 * @param {string} gridId - the element holding the .model-grid-inner list.
 */
export function balanceGridRows(gridId) {
    const grid = document.getElementById(gridId);
    const inner = grid?.querySelector('.model-grid-inner');
    if (!inner) return;
    watchGridWidth(gridId, grid);

    const cards = inner.querySelectorAll('.model-card');
    const cardWidth = cards[0]?.getBoundingClientRect().width || 0;
    const available = grid.clientWidth;
    if (!cards.length || !cardWidth || !available) return;

    const gap = parseFloat(window.getComputedStyle(inner).columnGap) || 0;
    const fit = Math.max(1, Math.floor((available + gap) / (cardWidth + gap)));
    const cols = balancedColumns(cards.length, fit);
    inner.style.maxWidth = `${Math.ceil(cols * cardWidth + (cols - 1) * gap)}px`;
}

// One observer per grid element. Capping the inner list's width does not
// change the grid's own, so an observer cannot feed itself.
const gridObservers = new Map();   // gridId -> { grid, observer }
function watchGridWidth(gridId, grid) {
    if (gridObservers.get(gridId)?.grid === grid || typeof ResizeObserver !== 'function') return;
    gridObservers.get(gridId)?.observer.disconnect();   // the tab's markup was replaced
    let lastWidth = -1;
    const observer = new ResizeObserver(() => {
        if (grid.clientWidth === lastWidth) return;
        lastWidth = grid.clientWidth;
        balanceGridRows(gridId);
    });
    observer.observe(grid);
    gridObservers.set(gridId, { grid, observer });
}

/**
 * Push a card size onto a container. Every card is sized by one rule from
 * --mm-card-width and --mm-card-height, so a card takes the size of the
 * container it is in: a tab, or the settings window's preview row.
 */
export function applyCardSize({ width, height, containerId, logTag }) {
    const container = document.getElementById(containerId);
    if (!container) return;
    setCardSize(container, width, height);
    console.log(`[${logTag}] Card size set to ${width}x${height}`);
}

/**
 * A tab's card size, as the server last gave it with a page of models,
 * applied to the tab's container only when it changes. `width` is what the
 * tab sizes its cards' images by.
 */
export function createCardSize({ containerId, logTag, width = 200, height = 280 }) {
    const size = {
        width,
        height,
        apply: (w, h) => {
            if (w && h && (w !== size.width || h !== size.height)) {
                size.width = w;
                size.height = h;
                applyCardSize({ width: w, height: h, containerId, logTag });
            }
        },
    };
    return size;
}

/** The same, on an element already in hand. */
export function setCardSize(element, width, height) {
    element.style.setProperty('--mm-card-width', `${width}px`);
    element.style.setProperty('--mm-card-height', `${height}px`);
}

/** What a card shows when it has no image, or its image does not load. */
export const CARD_PLACEHOLDER = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect fill='%23333' width='100' height='100'/%3E%3Ctext x='50' y='50' text-anchor='middle' dy='.3em' fill='%23666' font-size='10'%3ENo Image%3C/text%3E%3C/svg%3E";

// A card's name is cut to this many characters, with "..." after.
const CARD_NAME_LENGTH = 30;

/**
 * One model card.
 *
 * Every text is escaped here, and a name is cut before it is escaped, so an
 * entity is never cut in half. The markup - its classes and their nesting -
 * is what the stylesheet, balanceGridRows(), the selection highlight and the
 * bookmark star patched in place all look for.
 *
 * @param {object} card
 * @param {number} card.index - its place in the grid, as data-index.
 * @param {string} card.action - what a click does, a name provided in
 *     shared/calls.mjs, e.g. "modelManager.selectModel"; it reads data-index.
 * @param {string} card.name - the model's name, in full; the card cuts it.
 * @param {{src: string, video: boolean, original?: string}} [card.media] - the
 *     card image's URL, as cardMediaUrl() gives it, and the upload's, to fall
 *     back to; none, or an empty src, shows the placeholder.
 * @param {string[]} [card.classes] - added to model-card: owned, nsfw-x, ...
 * @param {Object<string, string|number>} [card.data] - data- attributes.
 * @param {{cls: string, text?: string, html?: string, title?: string, action?: string, data?: object}[]} [card.overlays] -
 *     on the image: Owned, No Civitai Data, the bookmark star. One with an
 *     action is a button, whose click is its own, not the card's; `data` is
 *     what the action reads. `html`, on one without an action, is markup its
 *     caller escaped. The Civitai Browser's price, a sale's list price struck
 *     through (#437), was the one; no caller hands it since #474.
 * @param {{cls: string, text: string, title?: string}[]} [card.badges] -
 *     under the name: type, base model, versions.
 * @param {({text: string, title?: string}|{html: string})[]} [card.stats] -
 *     the bottom row. `html` is for renderThumbs(), which escapes its own.
 * @param {{checked: boolean}} [card.tick] - a Select mode's tick box, in the
 *     image's bottom-left corner, `data-card-pick` its index (#223). None
 *     without it, and the card is as it was.
 * @returns {string} the card's HTML.
 */
export function renderModelCard({ index, action, name, media, classes = [], data = {},
                                  overlays = [], badges = [], stats = [], tick = null }) {
    const full = name || 'Unknown';
    const shown = full.length > CARD_NAME_LENGTH ? full.substring(0, CARD_NAME_LENGTH) + '...' : full;
    const title = (item) => (item.title ? ` title="${escapeHtml(item.title)}"` : '');
    const src = media?.src || '';
    // "Play videos on model cards" off (#220): the still, the video kept for
    // the play button - which loads it only when pressed.
    const still = () => `<img class="mm-card-still" src="${escapeHtml(media.poster || CARD_PLACEHOLDER)}" alt="${
        escapeHtml(full)}" loading="lazy" ${mediaFallback('', CARD_PLACEHOLDER)}${
        dataAttributes({ video: src, videoOriginal: media.original || '' })}>`
        + '<button type="button" class="mm-card-play" title="Play the video" data-action="media.cardVideo">▶</button>';
    const image = !src
        ? `<img src="${CARD_PLACEHOLDER}" alt="${escapeHtml(full)}">`
        : media.video
            ? (media.play === false ? still() : cardVideoTag(src, media.original))
            : `<img src="${escapeHtml(src)}" alt="${escapeHtml(full)}" loading="lazy" ${mediaFallback(media.original, CARD_PLACEHOLDER)}>`;
    return `
        <div class="${['model-card', ...classes.filter(Boolean)].join(' ')}" data-index="${Number(index)}"${dataAttributes(data)} data-action="${escapeHtml(action)}">
            <div class="model-card-image">
                ${image}
                ${overlays.map((o) => (o.action
                    ? `<button type="button" class="${escapeHtml(o.cls)}"${title(o)} data-action="${escapeHtml(o.action)}"${dataAttributes(o.data)}>${escapeHtml(o.text)}</button>`
                    : `<div class="${escapeHtml(o.cls)}"${title(o)}>${o.html !== undefined ? o.html : escapeHtml(o.text)}</div>`)).join('')}${tick ? `
                <label class="mm-select-tick" title="Select"><input type="checkbox" data-card-pick="${Number(index)}"${
                    tick.checked ? ' checked' : ''}></label>` : ''}
            </div>
            <div class="model-card-info">
                <div class="model-card-name" title="${escapeHtml(full)}">${escapeHtml(shown)}</div>
                <div class="model-card-meta">
                    ${badges.map((b) => `<span class="badge ${escapeHtml(b.cls)}"${title(b)}>${escapeHtml(b.text)}</span>`).join('')}
                </div>
                <div class="model-card-stats">
                    ${stats.map((s) => (s.html !== undefined ? s.html : `<span${title(s)}>${escapeHtml(s.text)}</span>`)).join('')}
                </div>
            </div>
        </div>
    `;
}

/**
 * The page strip under a grid: Prev, five page numbers around the current
 * one with the first and last beyond them, Next.
 *
 * It shows only the pages it is told exist and never works out a count: the
 * Model Manager knows its last page, the Civitai Browser only how far it has
 * been, and whether Civitai has more. Prev is disabled on page 1, Next when
 * there is no page after this one.
 *
 * @param {object} p
 * @param {number} p.current - the page shown.
 * @param {number} p.last - the highest page there is to go to.
 * @param {boolean} p.hasNext - whether there is a page after this one; it may
 *     not be numbered yet.
 * @param {string} p.goTo - what a page number does (shared/calls.mjs); it reads data-page.
 * @param {string} p.prev - what Prev does.
 * @param {string} p.next - what Next does.
 */
export function renderGridPagination({ current, last, hasNext, goTo, prev, next }) {
    const visible = 5;
    let start = Math.max(1, current - Math.floor(visible / 2));
    const end = Math.min(last, start + visible - 1);
    if (end - start < visible - 1) start = Math.max(1, end - visible + 1);

    const pages = [];
    if (start > 1) {
        pages.push(1);
        if (start > 2) pages.push(null);
    }
    for (let page = start; page <= end; page++) pages.push(page);
    if (end < last) {
        if (end < last - 1) pages.push(null);
        pages.push(last);
    }

    const numbers = pages.map((page) => (page === null
        ? '<span class="mm-page-ellipsis">...</span>'
        : `<button class="mm-page-num ${page === current ? 'active' : ''}" data-action="${escapeHtml(goTo)}" data-page="${page}">${page}</button>`
    )).join('');
    return `
        <div class="mm-pagination">
            <button class="mm-btn mm-page-btn" data-action="${escapeHtml(prev)}" ${current <= 1 ? 'disabled' : ''}>
                ← Prev
            </button>
            <div class="mm-page-numbers">
                ${numbers}
            </div>
            <button class="mm-btn mm-page-btn" data-action="${escapeHtml(next)}" ${hasNext ? '' : 'disabled'}>
                Next →
            </button>
        </div>
    `;
}

/**
 * A grid: its cards and the page strip under them, or a line saying why
 * there are none. Its rows are then balanced.
 *
 * @param {object} g
 * @param {string} g.gridId - the element to draw into.
 * @param {string[]} g.cards - renderModelCard()'s HTML, one per card.
 * @param {string} g.empty - the line shown when there are no cards.
 * @param {string} [g.pagination] - renderGridPagination()'s HTML, if the tab shows it.
 */
export function renderModelGrid({ gridId, cards, empty, pagination = '' }) {
    const grid = document.getElementById(gridId);
    if (!grid) return;
    if (!cards.length) {
        grid.innerHTML = `<div class="model-grid-empty">${escapeHtml(empty)}</div>`;
        return;
    }
    grid.innerHTML = `<div class="model-grid-inner">${cards.join('')}</div>${pagination}`;
    balanceGridRows(gridId);
}
