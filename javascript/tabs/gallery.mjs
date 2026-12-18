/**
 * The Civitai Images tab (#209): the Civitai images stored for the models in your
 * library, laid out as the Generations tab lays out your own, in an order a
 * sorting seed picks.
 *
 * The seed is the server's, kept in the database: the same seed always gives
 * the same order, and the toolbar changes it - typed, or New seed - starting
 * the grid again from its top. "Group by" gathers the images of one model,
 * base model, type or size into a tile, its first four images and how many it
 * has; a click opens it in a grid of its own, with Back. A click on an image
 * opens the viewer every gallery uses: Send, Resources, Show model, and its
 * text beside it. An image's ⋯ lists the checkpoints and LoRAs it was made
 * with, each in the Model Manager or the Civitai Browser (#298). The grid
 * scrolls: the next part loads as its end comes near. At its end, where the
 * search names models or versions that have more on Civitai, a button loads
 * more of them from there (#502): the one way this mode asks Civitai.
 * The NSFW switch hides, and so do you. Rate draws a row of levels under each
 * image's tile, and the viewer always has it (#361): a rating takes the place
 * of the level judged from Civitai's, and the tile is drawn again as the
 * level now draws it - or taken away, where the NSFW switch now hides it.
 * The row's eye hides the image (#440): its tile goes, and the banner counts
 * it as hidden by you. In the viewer, an image rated away or hidden stays
 * shown until the viewer moves on, so it can be taken back there.
 *
 * Civitai mode (#481), beside this Library mode, draws images at random from
 * Civitai by a seed of its own (api/gallery.py's draw), from those posted in
 * the period Uploaded picks - the last ~30 days at first - or from all of it
 * (#485): the seed, the period, the NSFW switch or the level filter, and
 * Filters' base models - Civitai's own list - and images or videos decide
 * them; the search, Order, Group by and Rate go. A part is as many images
 * as fill the view, the next as the grid's end comes near; a new draw aborts
 * the one running. A drawn image is live:
 * Send sends it with no model, and its ⋯ has no list of the library's models.
 * Every page load opens on Library mode.
 *
 * The order, the groups and the parts are the server's (api/gallery.py); the
 * grid's layout is the Generations tab's (shared/tiles.mjs).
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

// Asked for all at once, then taken one by one below.
const SHARED_MODULES = ['core.mjs', 'loading.mjs', 'ui_options.mjs', 'notes.mjs', 'gallery.mjs', 'media.mjs',
    'nsfw.mjs', 'image_card.mjs', 'resources.mjs', 'send.mjs', 'update_notice.mjs', 'feedback.mjs', 'viewer.mjs', 'settings.mjs', 'notices.mjs',
    'tiles.mjs', 'previous_position.mjs', 'grouping.mjs', 'dialog.mjs', 'menu.mjs', 'rating.mjs', 'image_info.mjs'];
SHARED_MODULES.forEach((name) => shared(name).catch(() => {}));

const { apiCall, apiCallTelling, escapeHtml, safeId, saveFile } = await shared('core.mjs');
const { tabWork, open } = await shared('loading.mjs');
const {
    galleryDefaults, nsfwModelNoteHtml, asUploaded, CHOOSE_CHECKPOINT_SETTING,
} = await shared('ui_options.mjs');
const { showNotes } = await shared('notes.mjs');
const { modesHtml, nsfwSwitch, picksHtml, renderFilterBanner } = await shared('gallery.mjs');
const {
    setupLazyMedia, sizedMediaUrl, IMAGE_PLACEHOLDER_SVG, isVideoUrl, videoPosterUrl, originalMediaUrl,
    mediaFallback, mediaShape, viewerVideoUrl, civitaiSaveUrl,
} = await shared('media.mjs');
const { nsfwBadge, NSFW_LEVELS } = await shared('nsfw.mjs');
const { showImageMeta } = await shared('image_card.mjs');
// The viewer's panel, the same in every gallery (#495).
const { imageInfoHtml } = await shared('image_info.mjs');
const { showImageResources, resourceButtonLabel, resourcesMenuItem } = await shared('resources.mjs');
const { sendGalleryImage, cannotSend, gallerySendLine, galleryKind, IMG2IMG_SENDS } = await shared('send.mjs');
const { wide, aspect, layoutTiles, pathHtml, endIsNear, watchEnd: watchGridEnd, currentScroll, topOf, MAX_SPAN,
    placedGrid, showTile } = await shared('tiles.mjs');

// The notice of a newer version beside the header's: it draws itself.
await shared('update_notice.mjs');

// Feedback in the header (#443): its menu opens itself.
await shared('feedback.mjs');

// The image viewer every gallery opens.
const { openViewer, closeViewer, viewerIsOpen, viewerIndex, refreshViewer, refreshNext } = await shared('viewer.mjs');
const { dialogShowing } = await shared('dialog.mjs');
// The ⋯ menu, as the Generations tab opens it too (#298).
const { openMenu, closeMenu, closeMenuOf, tabItem } = await shared('menu.mjs');

// The settings window behind the gear in the header.
await shared('settings.mjs');

// Previous Position (#250): Send and Show model note where the page was, and
// the toolbar's button goes back there.
const { previousPosition, TILE_BUTTON } = await shared('previous_position.mjs');
const { groupChain: chainOf, groupMenu: makeGroupMenu, placeToolbarMenu, showButtonText, startSearchBox } = await shared('grouping.mjs');
// The row of levels to rate an image with, as your generations' (#361).
const { ratingRowHtml, EYE } = await shared('rating.mjs');
// The grid as Previous Position looks for the tile left in it (#264).
const placeGrid = {
    count: () => tiles.length,
    ids: (index) => tileIds(tiles[index]),
    parts: () => part,
    more: () => more,
    load: () => viewerSource.loadMore(),
    show: (index) => bringTile(index),
    status: (text) => setStatus(text),
    view: () => views,
};
const previousPlace = previousPosition({ id: 'gal_scroll_restore_btn', action: 'gallery.previousPosition',
                                         row: '#gallery_app .gen-toolbar-actions', before: 'gal_refresh_btn',
                                         storageKey: 'gal_scroll', grid: placeGrid, ...TILE_BUTTON });

// What this tab uses that has work of its own: the loading module starts each
// once for the page, before this tab (#182, #183).
export const STARTS = ['core.mjs', 'calls.mjs', 'ui_options.mjs', 'notes.mjs', 'media.mjs', 'image_card.mjs',
    'resources.mjs', 'send.mjs', 'update_notice.mjs', 'feedback.mjs', 'settings.mjs', 'image_info.mjs'];

// What this tab does once started, done by start(scope) through the scope.
const work = tabWork();
let tabScope = null;

// "Group by", remembered in this browser.
const GROUP_BY_KEY = 'mm_gallery_group_by';
// "Order" (#444, #360), remembered in this browser, as Group by is.
const ORDER_KEY = 'mm_gallery_order';
// The orders, as the server names them (db/gallery_ops.ORDERS), and as the menu does.
const ORDER_NAMES = {
    shuffled: 'Shuffled', newest: 'Newest first', oldest: 'Oldest first',
    checkpoint: 'Checkpoint, A to Z', id: 'Image id, highest first',
};
// The Filters menu's sections (#444), by the field the server takes, in the
// menu's order; each a list of which any value lets an image through.
const FILTERS = [
    ['base_models', 'Base model'], ['commercial', 'Commercial use'], ['types', 'Type'], ['media', 'Images and videos'],
];
// What a value is called, where the list's own value is not a name: Civitai's
// permissions named in full, as the Model Manager's Commercial Use names them.
const FILTER_NAMES = {
    commercial: { None: 'No commercial use permitted', Image: 'Sell generated images',
                  Rent: 'Use in paid generation services outside Civitai',
                  RentCivit: 'Use in paid generation services on Civitai', Sell: 'Sell the original model',
                  SellMerge: 'Sell merged models',
                  Unknown: 'Unknown (no licence known)' },
    media: { image: 'Images', video: 'Videos' },
};
// How the grid is placed (#240), as Settings -> Model Manager says.
const GRID_SETTING = 'model_manager_gallery_grid';
// What this tab shows, above it until closed - closed, remembered in this browser.
const ABOUT_CLOSED_KEY = 'mm_gallery_about_closed';
// What a group is called, by what the images are grouped by (GROUPINGS on the server).
// What a group is called, by what the images are grouped by (GROUPINGS on the server): the
// gallery's model, its base model, its file's type; the image's size, prompt, LoRAs, day (#283).
const GROUP_NAMES = {
    model: 'Model', base_model: 'Base model', type: 'Type', size: 'Size',
    prompt: 'Prompt', loras: 'LoRA combination', day: 'Day',
};
const GROUP_PLURALS = {
    model: 'models', base_model: 'base models', type: 'types', size: 'sizes',
    prompt: 'prompts', loras: 'LoRA combinations', day: 'days',
};
// A tile's column and its image's height, as the stylesheet draws them
// (--gen-column-width, --gen-image-height): what a copy is sized for.
const COLUMN_WIDTH = 200;
const IMAGE_HEIGHT = 300;
// What a type is called, as the Type menus in the Model Manager and the
// Civitai Browser call it; any other type by its own name.
const TYPE_NAMES = { TextualInversion: 'Embedding', Controlnet: 'ControlNet' };

let groupBy = chainOf(readSetting(GROUP_BY_KEY, ''), GROUP_NAMES).length ? readSetting(GROUP_BY_KEY, '') : '';
let order = Object.hasOwn(ORDER_NAMES, readSetting(ORDER_KEY, '')) ? readSetting(ORDER_KEY, '') : 'shuffled';
// The Filters menu's lists, as the server answers them once the menu first
// opens (null until then), and the boxes unticked: every box ticked is no
// filter. Each mode's filter can be saved in the browser (#481's follow-up 2)
// and comes back at each page load: its ticked values, sent as they are until
// the lists come, then made into the unticked boxes.
let filterLists = null;
const unticked = Object.fromEntries(FILTERS.map(([key]) => [key, new Set()]));
// The models picked by name in the panel's typed box (#444), id -> name; what
// is typed, and the library's models whose name holds it, as last answered.
const pickedModels = new Map();
let modelText = '';
let modelMatches = [];
let modelAsked = 0;            // a newer question drops an older one's answer
let modelTimer = null;
// How long typing pauses before the models are asked: one question for a name typed quickly.
const MODEL_SEARCH_WAIT = 250;
// "Choose the checkpoint at every Send" (#377): every Send in the tab opens
// the Resources dialog with the list. Kept in this browser; with nothing
// kept, as the setting says - read in start().
let chooseCheckpoint = false;
// "Rate": a row of levels under every image's tile - not remembered (#361).
let rating = false;
// Ratings and Hides asked and not yet answered: no part is asked meanwhile (markImage).
let ratingsOut = 0;
// Images the viewer keeps that the grid lost while the viewer showed them -
// rated away or hidden there (#440, decision 8) - by image id: each in the
// viewer's list where its tile was (keptAt) while `shown`, until the viewer
// moves on or closes; then only while a change of it is out (`changesOut`),
// so that a Show again puts its tile back. Known by id, never by place:
// tiles come and go before it.
const kept = new Map();
// Changes asked and not yet answered, by image id.
const changesOut = new Map();
let search = '';
// The NSFW switch's mode (shared/gallery.mjs, NSFW_MODES): Safe until the setting is read.
let nsfwMode = 'safe';
// The level filter (#440): its picks in the NSFW switch's place while it is
// on - the levels picked, and Hidden - and the mode it was turned on from.
// Off at each page load: nothing kept.
let byLevel = false;
let picks = new Set();
let pickHidden = false;
let modeBefore = 'safe';
// Each mode's levels, as the picks start from it and are matched to it.
const MODE_PICKS = { safe: [1, 2], all: [1, 2, 4, 8, 16, 32, 64], nsfw: [4, 8, 16, 32, 64] };
// How the grid is placed, as the settings say (#240): Fast, by the tab - its
// placement, from start() - or Classic, by the browser.
let fast = true;
let placed = null;
let seed = null;            // as the server last said
// The level shown: its tiles, as loaded, and where it is. The level above,
// when a group is open, is kept whole for Back.
let tiles = [];
let state = null;           // the totals, for the banner
let scope = null;           // what the level is, for its header
let part = 0;
let more = true;
// Tiles taken off since the level's first part - rated where the NSFW switch
// hides them: the server starts each later part as many places earlier (#361).
let removed = 0;
let at = {};                // the groups opened: {in_group, in_subgroup}
let title = '';             // the level's title, in the path
const levels = [];
let loading = false;
let request = 0;            // a newer load drops an older one's answer
let views = 0;              // a new grid - a reload, Back - ends Previous Position's search

// Load more from Civitai (#502): how many of the versions the search names
// have more there, as the server last said; the press running, or null; and
// what the line under the button says.
let onCivitai = 0;
let morePress = null;
let moreSaid = '';

// Civitai mode (#481): every page load opens on Library mode.
let civitai = false;
const CIVITAI_ABOUT_CLOSED_KEY = 'mm_gallery_civitai_about_closed';
let civitaiAboutClosed = readSetting(CIVITAI_ABOUT_CLOSED_KEY, '') === 'true';
let civitaiSeed = null;     // as the server last said: its own, apart from Library mode's
const CIVITAI_MOST_SEED = 2147483646;
// Its Filters: Civitai's base models (#481's Decided 15) and images or videos, ticked apart from Library mode's.
const CIVITAI_FILTERS = [['base_models', 'Base model'], ['media', 'Images and videos']];
let civitaiLists = null;
const civitaiUnticked = { base_models: new Set(), media: new Set() };
// What Civitai mode's panel shows and its ticks change (#481's follow-up 2):
// drawn only once Apply copies it to civitaiUnticked, so a run of ticks is one
// draw against Civitai's limit, not one each.
const civitaiPending = { base_models: new Set(), media: new Set() };
// A mode's saved filter, read at start: each filtered list's ticked values, until its lists come.
const SAVED_FILTERS_KEYS = { library: 'mm_gallery_filters_library', civitai: 'mm_gallery_filters_civitai' };
const savedFilters = { library: null, civitai: null };
// The level filter in Civitai mode: PG to XXX - no Blocked, Unknown or Hidden.
const CIVITAI_LEVELS = [1, 2, 4, 8, 16];
// Uploaded (#485): how far back Civitai mode draws, in days as the server takes
// them, in the menu's order; All time is none. Kept in this browser; a first
// visit, or a value no list holds, draws from the last ~30 days.
const PERIOD_KEY = 'mm_gallery_civitai_period';
const PERIODS = [[30, 'Last ~30 days'], [91, 'Last ~3 months'], [182, 'Last ~6 months'],
    [365, 'Last ~12 months'], [548, 'Last ~1.5 years'], [730, 'Last ~2 years'], [0, 'All time']];
const periodName = (days) => PERIODS.find(([d]) => d === days)?.[1];
const keptPeriod = readSetting(PERIOD_KEY, '');
let period = keptPeriod !== '' && periodName(Number(keptPeriod)) ? Number(keptPeriod) : 30;
let drawPlace = 0;          // where the seed's sequence goes on from, as the last part said
let drawState = null;       // the draw so far, for the banner: drawn, shown, hidden, requests, ended
let drawAbort = null;       // the part running: a new draw aborts it, and the server stops it
// A part that stopped short at the time limit: the next waits for a scroll, not the grid end alone.
let drawWaits = false;
// Civitai's wait after its 429 (#481's follow-up): no part is asked before this
// time (Date.now()), whatever asks - a scroll, the viewer's Next, Previous
// Position. A scroll does not lift it, as it lifts drawWaits. `drawWaitGiven`:
// whether Civitai gave the time; `drawWaitTicket`: which draw the countdown is for.
let drawResumeAt = 0;
let drawWaitGiven = true;
let drawWaitTicket = 0;
// A tile's height, about: its image and the row of buttons under it.
const ROW_HEIGHT = 356;

function readSetting(key, fallback) {
    try {
        return localStorage.getItem(key) ?? fallback;
    } catch (e) {
        return fallback;
    }
}

/** Whether the browser kept it: a full or refused storage remembers it for this visit only. */
function writeSetting(key, value) {
    try {
        localStorage.setItem(key, String(value));
        return true;
    } catch (e) {
        return false;
    }
}

function removeSetting(key) {
    try {
        localStorage.removeItem(key);
        return true;
    } catch (e) {
        return false;
    }
}

const byId = (id) => document.getElementById(id);

// Kept here too: where the browser stores nothing, a Close holds for this visit.
let aboutClosed = readSetting(ABOUT_CLOSED_KEY, '') === 'true';

/** The message on what this tab shows, each mode its own: until it is closed. Written only when it differs. */
function showAbout() {
    const about = byId('gal_about');
    if (about && about.hidden !== (aboutClosed || civitai)) about.hidden = aboutClosed || civitai;
    const draw = byId('gal_about_civitai');
    if (draw && draw.hidden !== (civitaiAboutClosed || !civitai)) draw.hidden = civitaiAboutClosed || !civitai;
}

function closeAboutCivitai() {
    civitaiAboutClosed = true;
    writeSetting(CIVITAI_ABOUT_CLOSED_KEY, 'true');
    showAbout();
}

function closeAbout() {
    aboutClosed = true;
    writeSetting(ABOUT_CLOSED_KEY, 'true');
    showAbout();
}

// ------------------------------------------------------------- Group by
/** What a Group by value groups by, in order: one grouping or two (shared/grouping.mjs). */
function groupChain(value) {
    return chainOf(value, GROUP_NAMES);
}

// The menu, its "then by" lists and its listeners: shared/grouping.mjs.
const groupMenu = makeGroupMenu(work, {
    app: '#gallery_app', button: 'gal_group_by', names: GROUP_NAMES,
    current: () => groupBy, choose: (value) => setGroupBy(value),
});
const showGroupChoice = () => groupMenu.showChoice();
const closeGroupMenu = () => groupMenu.close();

// ------------------------------------------------------------- Order and Filters
/** The Order button says the order; the seed and New seed show while it is Shuffled - the seed's. */
function showOrder() {
    showButtonText(byId('gal_order'), `Order (${ORDER_NAMES[order]})`);
    // Civitai mode's draw is its seed's: the seed shows whatever Library mode's order.
    const hide = !civitai && order !== 'shuffled';
    const seedPart = byId('gal_seed_part');
    if (seedPart && seedPart.hidden !== hide) seedPart.hidden = hide;
}

function orderListHtml() {
    return Object.entries(ORDER_NAMES).map(([value, name]) => `<button type="button" data-action="gallery.order"
        data-order="${value}" class="${value === order ? 'gen-group-chosen' : ''}">${escapeHtml(name)}</button>`).join('');
}

/** Another order: kept, the menu closed, the tab from its top level again. */
function setOrder(value) {
    closeToolbarMenus();
    if (!Object.hasOwn(ORDER_NAMES, value) || value === order) return undefined;
    order = value;
    writeSetting(ORDER_KEY, order);
    showOrder();
    return toTop();
}

/** The Uploaded button says the period (#485). */
function showPeriod() {
    showButtonText(byId('gal_period'), `Uploaded (${periodName(period)})`);
}

function periodListHtml() {
    return PERIODS.map(([days, name]) => `<button type="button" data-action="gallery.period"
        data-days="${days}" class="${days === period ? 'gen-group-chosen' : ''}">${escapeHtml(name)}</button>`).join('');
}

/** Another period: kept, the menu closed, the draw from its first part - a part running dropped. */
function setPeriod(value) {
    closeToolbarMenus();
    const days = Number(value);
    if (!periodName(days) || days === period) return undefined;
    period = days;
    writeSetting(PERIOD_KEY, String(period));
    showPeriod();
    return toTop();
}

/** What Filters lists and keeps ticks of: Library mode's, or Civitai mode's own (#481). */
const librarySet = () => ({ filters: FILTERS, lists: filterLists, unticked, saved: savedFilters.library });
const civitaiSet = () => ({ filters: CIVITAI_FILTERS, lists: civitaiLists, unticked: civitaiUnticked,
                            saved: savedFilters.civitai });
const filterSet = () => (civitai ? civitaiSet() : librarySet());
/** What the panel shows and its ticks change: Civitai mode's pending ticks, Library mode's own. */
const panelSet = () => (civitai ? { ...civitaiSet(), unticked: civitaiPending } : librarySet());

/** Civitai mode's filters as the draw would send them, from the applied ticks or the pending ones. */
function civitaiFilterParams(set) {
    const params = {};
    for (const [key] of CIVITAI_FILTERS) {
        const on = ticked(key, set);
        if (on) params[key] = JSON.stringify(on);
    }
    return params;
}

/** Whether Civitai mode's panel shows other filters than the draw sends: Apply's to draw. */
const civitaiPendingDiffers = () => JSON.stringify(civitaiFilterParams(panelSet()))
    !== JSON.stringify(civitaiFilterParams(civitaiSet()));

/** A list's values ticked - what the server is sent - or null where none is filtered: every box ticked, or none. */
function ticked(key, set = filterSet()) {
    // Before its lists come, a saved filter is sent as it was saved: the lists are not asked at load.
    if (!set.lists && set.saved?.[key]) return set.saved[key];
    const values = set.lists?.[key] || [];
    const on = values.filter((value) => !set.unticked[key].has(value));
    return on.length && on.length < values.length ? on : null;
}

/** The filters as browse and rate take them: a JSON list for each list some, not all, of whose boxes are ticked. */
function filterParams() {
    const params = {};
    for (const [key] of FILTERS) {
        const on = ticked(key, librarySet());
        if (on) params[key] = JSON.stringify(on);
    }
    if (pickedModels.size) params.model_ids = JSON.stringify([...pickedModels.keys()].sort((a, b) => a - b));
    return params;
}

/** The Filters button: the filters that are on, named in the panel's order (#444), and marked while any is. */
function showFilters() {
    const button = byId('gal_filters');
    const set = filterSet();
    const on = [...(pickedModels.size && !civitai ? ['Model'] : []),
                ...set.filters.filter(([key]) => ticked(key, set)).map(([, title]) => title)];
    showButtonText(button, on.length ? `Filters (${on.join(', ')})` : 'Filters');
    button?.classList.toggle('gen-filters-on', on.length > 0);
    const pending = civitai && civitaiPendingDiffers();
    button?.classList.toggle('gen-filters-pending', pending);
    const apply = byId('gal_filters_apply');
    if (apply) apply.disabled = !pending;
}

function valueName(key, value) {
    if (FILTER_NAMES[key]) return FILTER_NAMES[key][value] || value;
    if (key === 'types') return value ? TYPE_NAMES[value] || value : 'Unknown type';
    return value || 'No base model';
}

/** The Model section: a box to type a name in, the models picked, and the library's that match. */
function modelSectionHtml() {
    return `<div class="gen-filter-section"><div class="gen-group-sub-title">Model</div>
        <input type="search" id="gal_filter_model" class="gen-filter-model" value="${escapeHtml(modelText)}"
               placeholder="Type a model's name" aria-label="A model of your library, by its name" autocomplete="off">
        <div id="gal_filter_model_parts">${modelPartsHtml()}</div></div>`;
}

/** The models picked, and the library's that match what is typed: drawn apart, the box left as it is. */
function modelPartsHtml() {
    const picked = [...pickedModels].map(([id, name]) => `<button type="button" class="gen-filter-picked"
        data-action="gallery.unpickModel" data-model="${id}" title="Take ${escapeHtml(name)} off">${escapeHtml(name)
        || `Model ${id}`} <span aria-hidden="true">×</span></button>`).join('');
    const matches = modelMatches.filter((m) => !pickedModels.has(m.id)).map((m) => `<button type="button"
        class="gen-filter-match" data-action="gallery.pickModel" data-model="${m.id}" data-name="${escapeHtml(m.name)}">${
        escapeHtml(m.name || `Model ${m.id}`)}</button>`).join('');
    return `${picked ? `<div class="gen-filter-picks">${picked}</div>` : ''}
        ${modelText.trim() ? `<div class="gen-filter-matches">${matches
            || '<div class="gen-filter-none">No model of the library has that name</div>'}</div>` : ''}`;
}

/**
 * A list's title, and at its right, while the list has values, Select none
 * with every box ticked or Select all with any unticked. What it does is
 * written in with its label, so a press does what the button said.
 */
function filterHeadHtml(key, title, values) {
    const name = `<div class="gen-group-sub-title">${escapeHtml(title)}</div>`;
    if (!values.length) return name;
    const select = values.some((value) => panelSet().unticked[key].has(value)) ? 'all' : 'none';
    const label = select === 'all' ? 'Select all' : 'Select none';
    return `<div class="gen-filter-head">${name}<button type="button" class="gen-filter-all"
        data-action="gallery.filterAll" data-filter="${key}" data-select="${select}"
        aria-label="${label}: ${escapeHtml(title)}">${label}</button></div>`;
}

function filtersPanelHtml() {
    const set = panelSet();
    if (!set.lists) return '<div class="gen-filter-none">Loading...</div>';
    const sections = set.filters.map(([key, title]) => {
        const values = set.lists[key] || [];
        const rows = values.map((value) => `<label class="gen-filter-row"><input type="checkbox"
            data-action="gallery.filter" data-filter="${key}" data-value="${escapeHtml(value)}"
            ${set.unticked[key].has(value) ? '' : 'checked'}> ${escapeHtml(valueName(key, value))}</label>`).join('');
        return `<div class="gen-filter-section">${filterHeadHtml(key, title, values)}
            <div class="gen-filter-list${values.length > 6 ? ' gen-filter-long' : ''}">${rows
                || '<div class="gen-filter-none">None in the library</div>'}</div></div>`;
    }).join('');
    const on = set.filters.some(([key]) => set.unticked[key].size);
    return `${civitai ? '' : modelSectionHtml()}${sections}<div class="gen-filter-foot"><button type="button" data-action="gallery.filtersOff"
        ${on ? '' : 'disabled'}>Tick every box</button></div>`;
}

/** The Filters panel drawn again where it is open, its scroll kept. */
function drawFiltersPanel() {
    const panel = byId('gal_filters_panel');
    if (!panel || panel.hidden) return;
    const lists = [...panel.querySelectorAll('.gen-filter-list')].map((list) => list.scrollTop);
    const top = panel.scrollTop;
    panel.innerHTML = filtersPanelHtml();
    panel.querySelectorAll('.gen-filter-list').forEach((list, n) => { list.scrollTop = lists[n] || 0; });
    panel.scrollTop = top;
}

/** The Model section's picks and matches drawn again, the box - its text, caret and focus - left as it is. */
function drawModelParts() {
    const parts = byId('gal_filter_model_parts');
    if (parts) parts.innerHTML = modelPartsHtml();
}

/** A name typed: the library's models that hold it, asked once typing pauses. */
function typedModel(text) {
    modelText = String(text || '');
    clearTimeout(modelTimer);
    if (!modelText.trim()) {
        modelMatches = [];
        modelAsked += 1;
        drawModelParts();
        return;
    }
    modelTimer = setTimeout(async () => {
        const asked = ++modelAsked;
        try {
            const data = await apiCall({ endpoint: '/model-manager/gallery/models', params: { search: modelText.trim() } });
            if (asked !== modelAsked) return;
            modelMatches = data.success ? data.models || [] : [];
        } catch (e) {
            if (asked !== modelAsked) return;
            modelMatches = [];
        }
        drawModelParts();
    }, MODEL_SEARCH_WAIT);
}

/** A model picked, or taken off: the tab from its top level again. */
function pickModel(id, name, picked) {
    if (!Number.isInteger(id)) return undefined;
    if (picked) pickedModels.set(id, name || '');
    else pickedModels.delete(id);
    if (picked) {
        modelText = '';
        modelMatches = [];
    }
    showFilters();
    drawFiltersPanel();
    return toTop();
}

/**
 * The lists, asked once, as the menu first opens: the library's base models
 * and types - or, in Civitai mode, Civitai's own active base models (#481).
 */
async function askFilterLists() {
    if (civitai) return askCivitaiLists();
    try {
        const data = await apiCall({ endpoint: '/model-manager/gallery/filters' });
        if (!data.success) throw new Error(data.error || 'no answer');
        const before = JSON.stringify(filterParams());
        filterLists = { base_models: data.base_models || [], commercial: data.commercial || [],
                        types: data.types || [], media: data.media || [] };
        fromSaved('library', [unticked]);
        if (JSON.stringify(filterParams()) !== before && !civitai) toTop();
        showFilters();
        drawFiltersPanel();
        placeOpenMenus();
    } catch (error) {
        const panel = byId('gal_filters_panel');
        if (panel && !panel.hidden) panel.innerHTML = `<div class="gen-filter-none">${escapeHtml(
            `Could not read the filters: ${error.message}`)}</div>`;
    }
}

async function askCivitaiLists() {
    try {
        const data = await apiCall({ endpoint: '/model-manager/civitai/enums' });
        if (!data.success) throw new Error(data.error || 'no answer');
        const before = JSON.stringify(civitaiFilterParams(civitaiSet()));
        civitaiLists = { base_models: [...(data.base_models || [])].sort((a, b) => a.localeCompare(b)),
                         media: ['image', 'video'] };
        fromSaved('civitai', [civitaiUnticked, civitaiPending]);
        if (JSON.stringify(civitaiFilterParams(civitaiSet())) !== before && civitai) toTop();
        showFilters();
        drawFiltersPanel();
        placeOpenMenus();
    } catch (error) {
        const panel = byId('gal_filters_panel');
        if (panel && !panel.hidden) panel.innerHTML = `<div class="gen-filter-none">${escapeHtml(
            `Could not read Civitai's base models: ${error.message}`)}</div>`;
    }
}

/**
 * A mode's lists have come: its saved filter becomes its unticked boxes - each
 * value of a list it filtered that it does not hold - and a saved value no
 * longer listed is dropped. Every saved value of a list gone, that list is
 * unfiltered, as every box ticked is.
 */
function fromSaved(mode, sets) {
    const saved = savedFilters[mode];
    if (!saved) return;
    const lists = mode === 'civitai' ? civitaiLists : filterLists;
    for (const [key] of (mode === 'civitai' ? CIVITAI_FILTERS : FILTERS)) {
        const keep = saved[key];
        if (!keep) continue;
        const values = lists[key] || [];
        const unticks = keep.some((value) => values.includes(value)) ? values.filter((value) => !keep.includes(value)) : [];
        for (const set of sets) {
            set[key].clear();
            for (const value of unticks) set[key].add(value);
        }
    }
}

/**
 * A saved filter as the browser holds it, checked before anything of it is
 * sent: the server refuses a commercial use or a media it does not know (400),
 * and the tab would not load. One that fails is forgotten; null for none.
 */
function readSavedFilter(mode) {
    const raw = readSetting(SAVED_FILTERS_KEYS[mode], '');
    if (!raw) return null;
    const lists = (mode === 'civitai' ? CIVITAI_FILTERS : FILTERS).map(([key]) => key);
    const allowed = { commercial: Object.keys(FILTER_NAMES.commercial), media: Object.keys(FILTER_NAMES.media) };
    const strings = (list, only) => Array.isArray(list) && list.length
        && list.every((value) => typeof value === 'string' && (!only || only.includes(value)));
    try {
        const saved = JSON.parse(raw);
        if (!saved || typeof saved !== 'object' || saved.v !== 1) throw new Error('not version 1');
        const kept = {};
        for (const [key, value] of Object.entries(saved)) {
            if (key === 'v') continue;
            if (key === 'models' && mode === 'library' && Array.isArray(value) && value.length
                && value.every((pair) => Array.isArray(pair) && pair.length === 2 && Number.isInteger(pair[0])
                    && typeof pair[1] === 'string')) {
                kept.models = value;
            } else if (lists.includes(key) && strings(value, allowed[key])) {
                kept[key] = value;
            } else {
                throw new Error(`what it holds of ${key}`);
            }
        }
        return kept;
    } catch (error) {
        console.warn(`[ModelManager] A saved filter of the Civitai Images tab could not be read (${error.message}); `
            + 'it is forgotten');
        removeSetting(SAVED_FILTERS_KEYS[mode]);
        return null;
    }
}

/** At start: each mode's saved filter, Library mode's picked models put back. */
function startSavedFilters() {
    for (const mode of ['library', 'civitai']) savedFilters[mode] = readSavedFilter(mode);
    for (const [id, name] of savedFilters.library?.models || []) pickedModels.set(id, name);
}

let savedFlash = null;

/**
 * Save: the mode's filter kept in the browser for the next page load. In
 * Civitai mode the panel's ticks, applied in the same press: what is saved is
 * what is drawn. Nothing filtered and nothing picked forgets it.
 */
function saveFilters() {
    const mode = civitai ? 'civitai' : 'library';
    if (civitai) applyFilters();
    const set = filterSet();
    const kept = { v: 1 };
    for (const [key] of set.filters) {
        const on = ticked(key, set);
        if (on) kept[key] = on;
    }
    if (!civitai && pickedModels.size) kept.models = [...pickedModels].map(([id, name]) => [id, name]);
    const key = SAVED_FILTERS_KEYS[mode];
    const done = Object.keys(kept).length > 1 ? writeSetting(key, JSON.stringify(kept)) : removeSetting(key);
    const said = byId('gal_filters_said');
    if (said) said.textContent = done ? 'Filters saved' : 'Could not save the filters';
    const button = byId('gal_filters_save');
    if (!done || !button) return;
    button.classList.add('gal-saved');
    clearTimeout(savedFlash);
    savedFlash = tabScope.later(() => button.classList.remove('gal-saved'), 1500);
}

/** A box ticked or unticked: in Library mode the tab from its top level again, under the filters as they now are; in Civitai mode a tick waiting for Apply. */
function setFilter(key, value, checked) {
    const { unticked } = panelSet();
    if (!unticked[key]) return undefined;
    if (checked) unticked[key].delete(value);
    else unticked[key].add(value);
    showFilters();
    drawFiltersPanel();
    // Civitai mode draws at Apply alone: each draw is requests against Civitai's limit.
    return civitai ? undefined : toTop();
}

/**
 * Select all or Select none: every box of one list ticked, or every one
 * unticked, focus back on the button. The tab starts again from its top
 * level only where what it asks changed: none ticked asks as all ticked
 * does, and a group opened stays open.
 */
function setFilterAll(key, select) {
    const { unticked, lists } = panelSet();
    const asked = () => JSON.stringify(civitai ? civitaiFilterParams(panelSet()) : filterParams());
    if (!unticked[key] || !lists || (select !== 'all' && select !== 'none')) return undefined;
    const before = asked();
    if (select === 'all') unticked[key].clear();
    else for (const value of lists[key] || []) unticked[key].add(value);
    showFilters();
    drawFiltersPanel();
    byId('gal_filters_panel')?.querySelector(`[data-action="gallery.filterAll"][data-filter="${key}"]`)?.focus();
    return civitai || asked() === before ? undefined : toTop();
}

/** Every box ticked again: no filter. */
function filtersOff() {
    const { filters, unticked } = panelSet();
    if (!filters.some(([key]) => unticked[key].size)) return undefined;
    for (const [key] of filters) unticked[key].clear();
    showFilters();
    drawFiltersPanel();
    return civitai ? undefined : toTop();
}

/** Apply: Civitai mode's pending ticks drawn, once, from the top. Its press closes the panel, as any click outside it does. */
function applyFilters() {
    if (!civitaiPendingDiffers()) return undefined;
    for (const [key] of CIVITAI_FILTERS) {
        civitaiUnticked[key].clear();
        for (const value of civitaiPending[key]) civitaiUnticked[key].add(value);
    }
    showFilters();
    return toTop();
}

const TOOLBAR_MENUS = [['gal_order', 'gal_order_list'], ['gal_period', 'gal_period_list'],
    ['gal_filters', 'gal_filters_panel']];

/** The menus placed in the tab where they are open: as they open, and as the window changes size. */
function placeOpenMenus() {
    for (const [button, menu] of TOOLBAR_MENUS) {
        if (byId(menu) && !byId(menu).hidden) placeToolbarMenu(byId(menu), byId(button), byId('gallery_app'));
    }
}

/** Order's, Uploaded's and Filters' menus closed; whether one was open. */
function closeToolbarMenus() {
    let closed = false;
    for (const [button, menu] of TOOLBAR_MENUS) {
        if (byId(menu) && !byId(menu).hidden) {
            byId(menu).hidden = true;
            byId(button)?.setAttribute('aria-expanded', 'false');
            closed = true;
        }
    }
    return closed;
}

/** One of the menus opened, or closed where it was open, the others closed. */
function toggleToolbarMenu(id) {
    const [button, menu] = TOOLBAR_MENUS.find(([b]) => b === id);
    const opening = byId(menu)?.hidden;
    closeToolbarMenus();
    if (!opening || !byId(menu)) return;
    closeGroupMenu();
    byId(menu).innerHTML = id === 'gal_order' ? orderListHtml()
        : id === 'gal_period' ? periodListHtml() : filtersPanelHtml();
    byId(menu).hidden = false;
    byId(button)?.setAttribute('aria-expanded', 'true');
    placeOpenMenus();
    if (id === 'gal_filters' && !filterSet().lists) askFilterLists();
}

// A press on a menu's button opens its menu; a click anywhere else but inside
// an open one closes it, as Group by's does.
work.listen(document, 'click', (event) => {
    const target = event.target;
    const pressed = TOOLBAR_MENUS.find(([button]) => target.closest?.(`#${button}`));
    if (pressed) {
        toggleToolbarMenu(pressed[0]);
        return;
    }
    if (TOOLBAR_MENUS.some(([, menu]) => target.closest?.(`#${menu}`))) return;
    // Taken off the page by the action it pressed - Tick every box and a
    // list's Select all / Select none redraw the panel before this hears the
    // click: it was inside.
    if (target.isConnected === false) return;
    closeToolbarMenus();
});
work.listen(window, 'resize', placeOpenMenus);
// Esc with Order, Uploaded, Filters or Group by open closes it, caught on the way down
// as the ⋯ menu catches it, and goes no further. It reached the WebUI's own
// Esc handler, which looks for the showing tab's Interrupt button, finds none
// in this tab, and threw an error in the console each time (Group by's until
// 0.92.2).
work.listen(document, 'keydown', (event) => {
    if (event.key !== 'Escape' || dialogShowing()) return;
    if (!(closeToolbarMenus() | closeGroupMenu())) return;
    event.preventDefault?.();
    event.stopImmediatePropagation?.();
}, true);
// The typed box asks as it is typed in, not only on its change.
work.listen(document, 'input', (event) => {
    if (event.target?.id === 'gal_filter_model') typedModel(event.target.value);
});

// ------------------------------------------------------------- loading
/**
 * This level again from its first part: a switch, a seed, Refresh, or
 * opening. Previous Position stays: its place is the tile left, which Back to
 * image looks for in whatever grid the tab shows (#264, #476).
 */
async function reload() {
    views += 1;
    closeViewer();
    kept.clear();
    tiles = [];
    part = 0;
    more = true;
    removed = 0;
    loading = false;
    request += 1;
    clearMore();
    // Civitai mode's draw from the seed's start; a part running is dropped, and stops on the server.
    drawAbort?.abort();
    drawAbort = null;
    drawPlace = 0;
    drawWaits = false;
    // The server still holds the new draw's first part until Civitai's wait is over, and says so.
    drawResumeAt = 0;
    drawWaitTicket += 1;
    drawState = civitai ? { drawn: 0, shown: 0, hidden: 0, requests: 0, ended: '' } : null;
    const grid = byId('gal_grid');
    if (grid) grid.innerHTML = '';
    placed?.reset();
    renderPath();
    // Civitai mode's switches show as its draw starts; Library mode's banner waits for its answer.
    if (civitai) renderBanner();
    setStatus(civitai ? 'Drawing...' : 'Loading...');
    await loadNext();
}

/** The next part, added to the end of the grid. */
async function loadNext() {
    if (civitai) return drawNext();
    if (loading || !more || ratingsOut) return;
    loading = true;
    const asked = ++request;
    try {
        const data = await apiCall({ endpoint: '/model-manager/gallery/browse', params: {
            page: part + 1, nsfw_images: nsfwMode, group: groupBy,
            in_group: at.in_group ?? '', in_subgroup: at.in_subgroup ?? '', search, removed, ...pickParams(),
            ...filterParams(), ...(order === 'shuffled' ? {} : { order }),
        } });
        if (asked !== request) return;
        if (!data.success) {
            setStatus(`Could not load the gallery: ${data.error || 'no answer'}`);
            return;
        }
        part += 1;
        more = !!data.more;
        state = data.state;
        scope = data.scope;
        onCivitai = Number(data.on_civitai) || 0;
        showSeed(data.seed);
        const first = tiles.length;
        tiles = tiles.concat(data.tiles || []);
        appendTiles(first);
        renderBanner();
        renderPath();
        setStatus(tiles.length ? '' : emptyText());
        drawMore();
    } catch (error) {
        if (asked === request) setStatus(`Could not load the gallery: ${error.message}`);
    } finally {
        if (asked === request) loading = false;
    }
    if (asked === request) loadIfNearEnd();
}

// ------------------------------------------------------------- Load more from Civitai (#502)
/**
 * The button, at the grid's end alone - every stored tile drawn - while a
 * version searched has more on Civitai, or a press runs; Stop beside it
 * while another version waits its turn; and the line of what a press did,
 * which stays once the button is gone. Civitai mode has none: a new grid
 * clears them, and its draw's answer names no version.
 */
function drawMore() {
    const foot = byId('gal_more');
    if (!foot) return;
    const button = byId('gal_more_btn');
    foot.hidden = more || !(onCivitai || morePress || moreSaid);
    button.hidden = !onCivitai && !morePress;
    button.disabled = Boolean(morePress);
    button.textContent = morePress ? 'Loading...' : 'Load more from Civitai';
    button.title = !onCivitai ? '' : `Asks Civitai for more images of ${onCivitai === 1 ? 'the version searched that has more'
        : `each of the ${onCivitai} versions searched that have more`}: as many as Civitai images per page says, in the settings`;
    byId('gal_more_stop').hidden = !morePress || morePress.number >= morePress.of;
    byId('gal_more_said').textContent = moreSaid;
}

/** The press running, if any, dropped: the server asks for no other batch, and what it still says is not heard. */
function dropPress() {
    const press = morePress;
    morePress = null;
    press?.abort.abort();
    return press;
}

/** A new grid: no press, no button and no line until its answer. */
function clearMore() {
    dropPress();
    onCivitai = 0;
    moreSaid = '';
    drawMore();
}

/** "1 image", "2 images". */
const howMany = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** What a press's line says once it ends: what came and where it is, and why it ended early. */
function pressText(press, answer) {
    const said = [];
    if (answer.stopped) {
        said.push(`Stopped after ${press.number - 1} of ${howMany(press.of, 'version')}. `
            + 'The one being asked may still be stored: Refresh shows it.');
    }
    const hidden = press.came - press.shown;
    if (press.came) {
        const parts = press.groups ? [press.shown && `${press.shown} ${press.shown === 1 ? 'is' : 'are'} in the groups`]
            : [press.shown > press.here && `${press.shown - press.here} added at the end of the grid`,
               press.here && `${press.here} ${press.here === 1 ? 'was' : 'were'} in ${press.shown > press.here ? 'it' : 'the grid'} already`];
        said.push(`${howMany(press.came, 'image')} came from Civitai: `
            + `${[...parts, hidden && `${hidden} not shown here`].filter(Boolean).join(', ')}.`);
        if (hidden) {
            said.push('The NSFW switch or the level picks, Filters, the search or your Hide leaves them out'
                + `${levels.length ? ', or they belong to another group' : ''}.`);
        }
    } else if (answer.success && !answer.ended && !answer.failed?.length && onCivitai) {
        said.push('Civitai sent only images already stored: press again to go on.');
    }
    if (answer.failed?.length) {
        const reasons = [...new Set(answer.failed)].map((why) => why.replace(/\.$/, '')).join('; ');
        said.push(`${howMany(answer.failed.length, 'version')} could not be loaded: ${reasons}.`);
    }
    if (answer.ended === 'rate') {
        said.push(answer.wait == null ? 'Civitai is limiting requests and gave no wait time: press again in a minute.'
            : `Civitai asks to wait ${answer.wait} s: press again after that.`);
    } else if (!answer.stopped && (answer.ended || !answer.success)) {
        said.push(`Could not load more: ${String(answer.error || 'no answer').replace(/\.$/, '')}.`);
    }
    if (!onCivitai && !answer.stopped && answer.success) said.push('Civitai has no more.');
    return said.join(' ');
}

/** A batch stored: the counts, and - where the grid is of images - its tiles the grid has not, at its end. */
function addFetched(press, batch) {
    state = batch.state;
    onCivitai = batch.on_civitai;
    press.came = batch.came;
    press.shown = batch.shown;
    if (batch.tiles) {
        scope = { ...scope, ...batch.scope };
        const held = new Set(tileImageIds());
        const fresh = batch.tiles.filter((tile) => !held.has(tile.image.id));
        press.here += batch.tiles.filter((tile) => press.before.has(tile.image.id) && press.before.delete(tile.image.id)).length;
        if (fresh.length) {
            const first = tiles.length;
            tiles = tiles.concat(fresh);
            appendTiles(first);
            refreshNext();
        }
        setStatus(tiles.length ? '' : emptyText());
    }
    renderBanner();
    renderPath();
}

/**
 * Load more from Civitai: one press, for every version the search names that
 * has more. The server works out which, and sends each batch as it has
 * stored it. Images join the grid's end in the tab's order, and are put in
 * their places as the grid next loads; a grid of groups loads again once the
 * press ends, at its place, as a batch's images go to any of them. It does
 * not hold `loading`: a rating waits on that, and a press takes a while.
 */
async function moreFromCivitai() {
    if (morePress || more || !onCivitai) return undefined;
    const press = { abort: new AbortController(), number: 1, of: onCivitai, came: 0, shown: 0, here: 0,
                    groups: groupChain(groupBy).length > levels.length, before: new Set(tileImageIds()) };
    const say = (text) => {
        moreSaid = press.of > 1 ? `Version ${press.number} of ${press.of}: ${text}` : text;
        drawMore();
    };
    morePress = press;
    // What comes can belong to any group above this level: Back asks them again.
    markAboveChanged();
    say('Asking Civitai for images...');
    let answer;
    try {
        answer = await apiCallTelling({
            endpoint: '/model-manager/gallery/more', signal: press.abort.signal,
            form: { nsfw_images: nsfwMode, group: groupBy, in_group: at.in_group ?? '', in_subgroup: at.in_subgroup ?? '',
                    search, ...pickParams(), ...filterParams(), ...(order === 'shuffled' ? {} : { order }) },
            onStatus: (status) => { if (morePress === press && status?.text) say(status.text); },
            onEvent: (event) => {
                if (morePress !== press) return;
                if (event.type === 'version') {
                    Object.assign(press, { number: event.number, of: event.of });
                    say('Asking Civitai for images...');
                } else if (event.type === 'images') addFetched(press, event);
            },
        });
    } catch (error) {
        answer = { success: false, error: error.message };
    }
    if (morePress !== press) return undefined;
    morePress = null;
    if ('on_civitai' in answer) onCivitai = answer.on_civitai;
    return endPress(press, answer);
}

/** A press over, by itself or by Stop: its line, and a grid of groups loaded again. */
function endPress(press, answer) {
    moreSaid = pressText(press, answer);
    drawMore();
    return press.groups && press.came ? reloadKeepingPlace() : undefined;
}

// ------------------------------------------------------------- Civitai mode (#481)
/**
 * How many images fill the view: the grid's columns, times its rows from its
 * top - or the window's top, past the first part - to the window's bottom,
 * and a row more.
 */
function toFill() {
    const grid = byId('gal_grid');
    const columns = Math.max(1, Math.floor(((grid?.clientWidth || 0) + 4) / (COLUMN_WIDTH + 4)));
    const top = tiles.length ? 0 : Math.max(0, grid?.getBoundingClientRect?.().top || 0);
    const rows = Math.max(1, Math.ceil(((window.innerHeight || 800) - top) / ROW_HEIGHT)) + 1;
    return Math.min(500, columns * rows);
}

/** What a draw is asked with: Filters' picks some, not all, of whose boxes are ticked, the level picks, the period. */
function drawParams() {
    const params = civitaiFilterParams(civitaiSet());
    const levels = [...picks].filter((level) => CIVITAI_LEVELS.includes(level)).sort((a, b) => a - b);
    if (byLevel && levels.length) params.levels = levels.join(',');
    if (period) params.days = period;
    return params;
}

/**
 * The draw's next part, added to the end of the grid: from where the last one
 * stopped in the seed's sequence. Its status lines say what it waits on; a
 * newer draw aborts it, and its answer is dropped.
 */
async function drawNext() {
    // Asked inside Civitai's wait - a scroll, Previous Position's search - the wait is said again.
    if (drawWaiting()) {
        setStatus(waitText());
        return;
    }
    if (loading || !more) return;
    loading = true;
    const asked = ++request;
    // A draw running is aborted by reload(), which every new draw starts with; a scroll asks none while one runs.
    const abort = new AbortController();
    drawAbort = abort;
    if (tiles.length) setStatus('Drawing more...');
    let ended = '';
    // The draw's counts before this part: each line's counts are the part's so
    // far, set on top of them, never added up twice.
    const base = { ...drawState };
    let shownHere = 0;
    const counted = (draw) => {
        drawState.requests = base.requests + (Number(draw.requests) || 0);
        drawState.hidden = base.hidden + (Number(draw.hidden_level) || 0) + (Number(draw.hidden_promptless) || 0);
        drawState.drawn = base.drawn + (Number(draw.drawn) || 0);
    };
    // The images as the part finds them (#481's follow-up), added to the grid at once.
    const add = (images) => {
        if (!images?.length) return;
        shownHere += images.length;
        drawState.shown = base.shown + shownHere;
        const first = tiles.length;
        tiles = tiles.concat(images.map((image) => ({ kind: 'image', image, drawn: true })));
        appendTiles(first);
    };
    try {
        const data = await apiCallTelling({
            endpoint: '/model-manager/gallery/draw',
            params: { seed: civitaiSeed ?? 0, place: drawPlace, count: toFill(), nsfw_images: nsfwMode, ...drawParams() },
            signal: abort.signal,
            onStatus: (said) => { if (asked === request && said?.text) setStatus(said.text); },
            onEvent: (event) => {
                // A line of a part dropped is not drawn, as its answer is not.
                if (asked !== request || event?.type !== 'images') return;
                // Its place is past its batch: a part cut after it goes on from there, its tiles not drawn twice.
                drawPlace = Number(event.draw?.place) || drawPlace;
                counted(event.draw || {});
                add(event.images);
                renderBanner();
            },
        });
        if (asked !== request) return;
        const draw = data.draw || {};
        ended = draw.ended || '';
        if (draw.seed) showCivitaiSeed(draw.seed);
        // A failure with no counts - an error after its lines - leaves the lines' counts as they are.
        if (data.draw) counted(draw);
        if (!data.success) {
            drawState.ended = data.error || 'Could not draw from Civitai.';
            more = false;
            renderBanner();
            setStatus(tiles.length ? '' : drawState.ended);
            return;
        }
        drawPlace = Number(draw.place) || drawPlace;
        // Counted as Library mode's parts are: Previous Position's search goes by them.
        part += 1;
        drawState.ended = data.ended || '';
        // A refused key or no answer: Refresh, not a scroll, asks again. A 429
        // ends the part, not the draw: it goes on once Civitai's wait is over.
        more = !['refused', 'error'].includes(ended);
        drawWaits = ended === 'limit';
        // An answer holding its images - a server not restarted onto the lines - still draws them.
        add(data.images || []);
        renderBanner();
        setStatus(tiles.length ? '' : emptyText());
        // The server always says the wait at a 429; 60 s only for an answer that does not.
        if (ended === 'rate') waitForCivitai(draw.wait == null ? 60 : Number(draw.wait), draw.wait_given !== false);
    } catch (error) {
        if (asked === request && error?.name !== 'AbortError') setStatus(`Could not draw from Civitai: ${error.message}`);
    } finally {
        if (asked === request) {
            loading = false;
            drawAbort = null;
        }
    }
    if (asked === request && !drawWaits) loadIfNearEnd();
}

/** Whether Civitai's wait after its 429 still runs: no part is asked in it. */
function drawWaiting() {
    return civitai && drawResumeAt > Date.now();
}

/** What the wait says, on the status line and in the viewer at the last image. */
function waitText() {
    const left = Math.max(1, Math.ceil((drawResumeAt - Date.now()) / 1000));
    return drawWaitGiven ? `Civitai asks to wait ${left} s before more images: the draw goes on after it.`
        : `Civitai is limiting requests and gave no wait time: the draw tries again in ${left} s.`;
}

/**
 * Civitai's 429: no part until its wait is over, counted down on the status
 * line, each second; then the next part if the grid's end is near, else at
 * the next scroll. A new draw (reload) ends the count: the ticket it holds is old.
 */
function waitForCivitai(seconds, given) {
    drawResumeAt = Date.now() + seconds * 1000;
    drawWaitGiven = given;
    const ticket = ++drawWaitTicket;
    const step = () => {
        if (ticket !== drawWaitTicket || !civitai) return;
        // The viewer at the last image says the wait too, and - drawn again at the
        // tick that finds it over - stops saying it.
        if (viewerIsOpen()) refreshViewer(viewerIndex());
        if (drawWaiting()) {
            setStatus(waitText());
            tabScope.later(step, Math.min(1000, Math.max(50, drawResumeAt - Date.now())));
            return;
        }
        drawResumeAt = 0;
        setStatus('Scroll down for more images.');
        loadIfNearEnd();
    };
    step();
}

/** Library mode, or Civitai mode: the controls the other has no use for go, and the grid starts again. */
function setMode(value) {
    const next = value === 'civitai';
    showMode(next);
    if (next === civitai) return undefined;
    civitai = next;
    closeToolbarMenus();
    closeGroupMenu();
    // Rate stays as it was for Library mode: a drawn tile draws no Rate row,
    // and the box is hidden. The level filter stays on, unless nothing it has
    // picked can be drawn (Hidden, Blocked, Unknown alone): the NSFW switch then.
    if (civitai && byLevel && ![...picks].some((level) => CIVITAI_LEVELS.includes(level))) setByLevel({ quiet: true });
    showAbout();
    showOrder();
    showFilters();
    // The mode's own seed at once, where it is known; its first answer says it too.
    const box = byId('gal_seed');
    const known = civitai ? civitaiSeed : seed;
    if (box) box.value = known === null ? '' : String(known);
    return toTop();
}

/** The switch, and the tab's mark that hides what Civitai mode has no use for. */
function showMode(on = civitai) {
    const app = byId('gallery_app');
    if (app && app.classList.contains('gal-civitai') !== on) app.classList.toggle('gal-civitai', on);
    for (const box of document.querySelectorAll('#gal_mode input[type="radio"]')) {
        const checked = (box.value === 'civitai') === on;
        if (box.checked !== checked) box.checked = checked;
    }
}

function showCivitaiSeed(value) {
    civitaiSeed = Number(value);
    if (civitai) showSeed(civitaiSeed);
}

/** The banner in Civitai mode: what the draw found, how a part ended early, and the NSFW switch or the level picks. */
function renderDrawBanner(banner) {
    if (!drawState) {
        banner.innerHTML = '';
        return;
    }
    const s = drawState;
    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    // The period after the seed, or first where no seed is known yet; All time unsaid (#485).
    const name = period ? periodName(period) : '';
    const seedSaid = civitaiSeed ? `Seed ${civitaiSeed}${name ? `, ${name[0].toLowerCase()}${name.slice(1)}` : ''}: `
        : (name ? `${name}: ` : '');
    // Before the first part answers, what it is doing, not a count of nothing.
    const sentence = !s.requests && !s.drawn ? `${seedSaid}drawing images from Civitai...`
        : `${seedSaid}${plural(s.drawn, 'image')} drawn from Civitai in `
          + `${plural(s.requests, 'request')} · ${s.shown} shown`
          + (s.hidden ? ` · ${s.hidden} hidden by the ${byLevel ? 'level filter' : 'NSFW filter'}` : '');
    const note = s.ended ? `<small class="filter-banner-note">${escapeHtml(s.ended)}</small>` : '';
    const control = byLevel ? picksHtml(levelPicks())
        : modesHtml({ id: 'gal_show_nsfw', mode: nsfwMode, action: 'gallery.nsfwMode' });
    banner.innerHTML = `<div class="mm-nsfw-warning filter-banner-sticky"><span>${escapeHtml(sentence)}${note}</span>`
        + `<div class="filter-banner-switches">${control}${levelSwitchHtml()}</div></div>`;
}

function emptyText() {
    if (civitai) {
        const filtered = Object.keys(civitaiFilterParams(civitaiSet())).length;
        if (period) {
            return filtered
                ? 'No image found in this part: scroll down to draw more, press the die beside the seed for other images, change the filters, or pick a longer period under Uploaded.'
                : 'No image found in this part: scroll down to draw more, press the die beside the seed for other images, or pick a longer period under Uploaded.';
        }
        return filtered
            ? 'No image found in this part: scroll down to draw more, press the die beside the seed for other images, or change the filters.'
            : 'No image found in this part: scroll down to draw more, or press the die beside the seed for other images.';
    }
    if (search && !(state && state.total)) return 'No image matches the search.';
    if (Object.keys(filterParams()).length && !(state && state.total)) return 'No image matches the filters: open Filters to change them.';
    if (byLevel && state && state.total) return 'No image is at the levels picked.';
    if (state && state.total) {
        const mine = state.hidden_mine || 0;
        if (mine >= state.total) return 'Every image here is hidden by you.';
        return mine ? 'Every image is hidden by the NSFW filter or by you.' : 'Every image is hidden by the NSFW filter.';
    }
    return 'No stored images yet: a sync with Civitai stores each model\'s images, and they appear here.';
}

function setStatus(text) {
    const status = byId('gal_status');
    if (status) status.textContent = text;
}

function loadIfNearEnd() {
    if (civitai && drawWaits) return;
    if (more && !loading && endIsNear(byId('gal_sentinel'))) loadNext();
}

// ------------------------------------------------------------- the seed
/** The seed in its box, as the server says - not while it is being typed in. */
function showSeed(value) {
    if (value === undefined || value === null) return;
    if (!civitai) seed = Number(value);
    const box = byId('gal_seed');
    if (box && document.activeElement !== box && box.value !== String(value)) box.value = String(value);
}

/** Keep a seed - the one typed, or a new one - and start again from the top, in its order. */
async function keepSeed(value) {
    // Whose seed it is, as asked: an answer that comes after a switch of mode is dropped.
    const forCivitai = civitai;
    const body = new URLSearchParams();
    if (value !== null) body.set('seed', String(value));
    // Civitai mode's seed is kept apart from Library mode's (#481).
    if (forCivitai) body.set('mode', 'civitai');
    try {
        const response = await fetch('/model-manager/gallery/seed', { method: 'POST', body });
        const data = await response.json();
        if (!data.success) {
            setStatus(`Could not keep the seed: ${data.error || 'no answer'}`);
            return;
        }
        if (forCivitai !== civitai) return;
        if (civitai) civitaiSeed = Number(data.seed);
        else seed = Number(data.seed);
        const box = byId('gal_seed');
        if (box) box.value = String(data.seed);
    } catch (error) {
        setStatus(`Could not keep the seed: ${error.message}`);
        return;
    }
    await toTop();
}

/** A seed typed: kept if it is a whole number from 1; anything else puts the kept one back. */
function typedSeed(box) {
    const value = Number(box.value);
    const current = civitai ? civitaiSeed : seed;
    if (!Number.isInteger(value) || value < 1 || (civitai && value > CIVITAI_MOST_SEED)) {
        if (current !== null) box.value = String(current);
        return undefined;
    }
    if (value === current) return undefined;
    return keepSeed(value);
}

// ------------------------------------------------------------- levels
/** The top level again, from its first part: the order or the grouping changed. */
function toTop() {
    levels.length = 0;
    at = {};
    title = '';
    scope = null;
    window.scrollTo?.(0, topOf(byId('gallery_app')));
    return reload();
}

/** Open a group in a grid of its own; this level is kept as it is, for Back. */
async function openTile(index) {
    const tile = tiles[index];
    if (!tile || tile.kind !== 'group') return;
    // Groups left while a press of Load more from Civitai runs are asked again on Back: its images went to some.
    levels.push({ tiles, state, scope, part, more, onCivitai, at, title, scrollY: currentScroll(), opened: tileIds(tile),
                  dirty: Boolean(morePress) });
    // A group of the first grouping opens onto the second's groups, when there is one.
    const key = String(tile.group.key ?? '');
    at = at.in_group !== undefined ? { in_group: at.in_group, in_subgroup: key } : { in_group: key };
    title = groupTitle(tile.group.value, tile.group.by);
    scope = null;
    window.scrollTo?.(0, topOf(byId('gallery_app')));
    await reload();
}

/**
 * Back to the level above, where it was left: the same tiles, drawn again -
 * or, where a rating inside may have changed them, asked again as far as
 * they had been loaded.
 */
async function goBack() {
    if (!levels.length) return;
    views += 1;
    closeViewer();
    kept.clear();
    request += 1;
    loading = false;
    clearMore();
    const above = levels.pop();
    ({ tiles, state, scope, part, more, onCivitai, at, title } = above);
    if (above.dirty) {
        renderPath();
        await reloadKeepingPlace(above.scrollY);
        return;
    }
    const grid = byId('gal_grid');
    if (grid) grid.innerHTML = '';
    placed?.reset();
    appendTiles(0);
    renderBanner();
    renderPath();
    setStatus(tiles.length ? '' : emptyText());
    drawMore();
    window.scrollTo?.(0, above.scrollY);
}

/** Something above this level may have changed - a group's images, its count: it loads again on Back. */
function markAboveChanged() {
    for (const level of levels) level.dirty = true;
}

/**
 * This level again, as far as it had been loaded, and the page at `y`: a
 * level above after a rating inside, or a server not yet restarted, which
 * answers a rating with no tile.
 */
async function reloadKeepingPlace(y = currentScroll()) {
    const parts = Math.max(part, 1);
    // A newer level - a reload, Back, a group opened - is told by `views`: a
    // part loaded meanwhile moves `request` too.
    const view = ++views;
    closeMenu();
    kept.clear();
    request += 1;
    loading = false;
    // A press running goes on adding to the grid this empties.
    if (dropPress()) moreSaid = '';
    tiles = [];
    part = 0;
    more = true;
    removed = 0;
    drawMore();
    const grid = byId('gal_grid');
    if (grid) grid.innerHTML = '';
    placed?.reset();
    // No part is asked while a rating is out (rateImage): wait for it, or
    // the level would stay empty and come back from its top. Its answer may
    // ask the next part itself: that one is waited for, not asked twice.
    setStatus('Loading...');
    while (part < parts && more) {
        while ((ratingsOut || loading) && view === views) await tabScope.sleep(50);
        if (view !== views) return;
        const before = part;
        await loadNext();
        if (part === before && !loading) break;
    }
    setStatus(tiles.length ? '' : emptyText());
    window.scrollTo?.(0, y);
}

/** "Model: xyz" - `by`, what the group's images share; the first grouping if not said. */
function groupTitle(value, by = groupChain(groupBy)[0]) {
    return `${GROUP_NAMES[by] || 'Group'}: ${value || emptyGroupValue(by)}`;
}

/** What a group of images that share nothing of `by` is called. */
function emptyGroupValue(by) {
    return by === 'loras' ? 'No LoRAs' : by === 'prompt' ? 'No prompt' : 'Unknown';
}

/** Inside a group: Back, the way here, how many images. */
function renderPath() {
    const path = byId('gal_path');
    if (!path) return;
    if (!levels.length) {
        path.innerHTML = '';
        return;
    }
    const facts = scope ? [`${scope.count} image${scope.count === 1 ? '' : 's'}`] : [];
    const trail = ['Civitai Images', ...levels.slice(1).map((level) => level.title), title];
    path.innerHTML = pathHtml({ trail, facts, back: 'gallery.back' });
}

// ------------------------------------------------------------- drawing
/**
 * How wide a tile draws an image: as wide as its height makes it, at least a
 * column, at most MAX_SPAN of them. A wide one's tile spans columns: asked
 * for at one column's width, a 16:9 image drawn 600px wide came as a copy
 * 320 wide, and soft.
 */
function drawnWidth(image) {
    return Math.min(Math.max(COLUMN_WIDTH, IMAGE_HEIGHT * aspect(image)), COLUMN_WIDTH * MAX_SPAN);
}

/** One image, lazily, as a copy the size the tile draws it - or as uploaded, where the settings say so. */
function imageHtml(image) {
    const src = image.url || '';
    const shown = sizedMediaUrl(src, { cssWidth: drawnWidth(image), originalWidth: image.width, type: image.type,
                                       asUploaded: asUploaded().gallery });
    const level = nsfwBadge(image);
    const badge = level ? `<span class="mm-nsfw-badge">${escapeHtml(level)}</span>` : '';
    // A video says so on its still (#438), as a model card does: a mark, not
    // a button - it lets a press through to the tile, whose viewer plays it.
    const media = isVideoUrl({ url: src, type: image.type })
        ? `<video data-src="${escapeHtml(shown)}" data-poster="${escapeHtml(videoPosterUrl(src))}" class="mm-lazy-media"
                  preload="none" muted loop ${mediaShape(image)} ${mediaFallback(originalMediaUrl(src))}></video>`
          + '<span class="gen-video-mark" role="img" aria-label="Video">▶</span>'
        : `<img data-src="${escapeHtml(shown || IMAGE_PLACEHOLDER_SVG)}" class="mm-lazy-media"
                src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" alt="Civitai image" loading="lazy"
                ${mediaShape(image)} ${mediaFallback(originalMediaUrl(src), IMAGE_PLACEHOLDER_SVG)}>`;
    // Hidden by you (#440), where it shows: faded, and said.
    const hidden = image.mm_hidden ? '<span class="gen-hidden-mark">Hidden</span>' : '';
    return `<div class="mm-generation-tile">${media}${badge}${hidden}</div>`;
}

/**
 * One tile: a group - its first four images, how many, and a click opens it -
 * or one image, which a click shows in the viewer, with Send and Show model.
 */
function tileHtml(tile, index) {
    const image = tileImage(tile);
    let media;
    let actions;
    if (tile.kind === 'group') {
        const preview = tile.images.slice(0, 4);
        media = `
            <div class="mm-generation-preview mm-generation-preview-${preview.length} gen-group-preview gen-openable"
                 data-action="gallery.open" data-tile="${index}" title="Open this group: all ${tile.matching_count} images">
                ${preview.map((img) => imageHtml(img)).join('')}
            </div>
            <span class="gen-count">×${tile.matching_count}</span>
            <span class="gen-group-name" title="${escapeHtml(groupTitle(tile.group.value, tile.group.by))}">`
            + `${escapeHtml(tile.group.value || emptyGroupValue(tile.group.by))}</span>`;
        actions = `<div class="gen-actions gen-group-facts">${tile.matching_count} image${tile.matching_count === 1 ? '' : 's'}</div>`;
    } else {
        media = `<div class="gen-viewable" data-action="gallery.view" data-tile="${index}" title="View">${imageHtml(image)}</div>`;
        // More, behind ⋯: Show All and Resources (#362), its sends into img2img
        // (#299) but for a video, and its models.
        media += `<button type="button" class="gen-menu-btn" title="More"
                          data-action="gallery.menu" data-tile="${index}">⋯</button>`;
        const blocked = cannotSend(image);
        // A drawn image (#481) has no library model around it: no Model button.
        actions = `<div class="gen-actions">
                <button type="button" class="mm-btn primary mm-btn-small" data-action="gallery.send" data-tile="${index}"
                        ${blocked ? `disabled title="${escapeHtml(blocked)}"` : 'title="Send to txt2img"'}>Send</button>
                ${tile.drawn ? '' : `<button type="button" class="mm-btn secondary mm-btn-small" data-action="gallery.showModel" data-tile="${index}"
                        title="Open ${escapeHtml(tile.model?.name || 'its model')} in the Model Manager">Model</button>`}
            </div>`;
        // What kind of model it is from, which, and the image's size: "LORA · A LoRA · 512×768";
        // a drawn image, its own base model and size: "SDXL 1.0 · 832×1216".
        const size = image.width && image.height ? `${Number(image.width)}×${Number(image.height)}` : '';
        const type = tile.model?.model_type;
        const label = (tile.drawn ? [image.baseModel, size] : [TYPE_NAMES[type] || type, tile.model?.name, size])
            .filter(Boolean).join(' · ');
        if (label) media += `<span class="gen-date">${escapeHtml(label)}</span>`;
    }
    // A group is not rated whole, nor hidden: its images are any model's (#361).
    const rateRow = rating && tile.kind === 'image' && !tile.drawn
        ? ratingRowHtml(image, 'gallery.rate', { tile: index }, { hide: 'gallery.hide' }) : '';
    const classes = ['gen-tile', wide(image) && 'gen-wide', tile.kind === 'group' && 'gen-group gen-grouping',
                     tile.kind === 'image' && image.mm_hidden && 'gen-hidden'].filter(Boolean).join(' ');
    return `
        <div class="${classes}" data-aspect="${aspect(image)}">
            <div class="gen-media">${media}</div>
            ${rateRow}
            ${actions}
        </div>`;
}

/** The image a tile shows first, which its width goes by. */
function tileImage(tile) {
    return tile?.images?.[0] || tile?.image || {};
}

function setHtml(index) {
    return `<div class="gen-set" data-tile="${index}">${tileHtml(tiles[index], index)}</div>`;
}

function layout() {
    if (fast) placed?.relayout();
    else layoutTiles(byId('gallery_app'), byId('gal_grid'));
}

function appendTiles(from) {
    const grid = byId('gal_grid');
    if (!grid) return;
    if (fast && placed) {
        placed.add();
        return;
    }
    grid.insertAdjacentHTML('beforeend', tiles.slice(from).map((_, i) => setHtml(from + i)).join(''));
    setupLazyMedia(grid);
    layout();
}

/** One tile drawn again, as it now is: where it is, if it is on the page. */
function redrawTile(index) {
    if (fast && placed) {
        placed.redraw(index);
        return;
    }
    const set = document.querySelector(`#gal_grid .gen-set[data-tile="${index}"]`);
    if (!set) return;
    set.outerHTML = setHtml(index);
    setupLazyMedia(byId('gal_grid'));
    layout();
}

/** Every tile drawn again, from the first - Rate, or one taken out - the grid as tall until they are placed. */
function redrawAll() {
    const grid = byId('gal_grid');
    if (!grid) return;
    grid.innerHTML = '';
    placed?.reset({ keepHeight: true });
    appendTiles(0);
}

function removeTile(index) {
    tiles.splice(index, 1);
    removed += 1;
    redrawAll();
    if (!tiles.length) setStatus(emptyText());
}

/**
 * Fast or Classic, as the setting now says: the tiles held drawn again the
 * new way, the page where it was.
 */
function switchGrid(on) {
    if (on === fast) return;
    fast = on;
    const grid = byId('gal_grid');
    if (!grid) return;
    const y = currentScroll();
    placed?.off();
    grid.innerHTML = '';
    appendTiles(0);
    window.scrollTo?.(0, y);
    if (fast) placed?.relayout();
}

function renderBanner() {
    const banner = byId('gal_banner');
    if (banner && civitai) return renderDrawBanner(banner);
    if (!banner || !state) return;
    const onScreen = tiles.reduce((sum, t) => sum + (t.kind === 'group' ? t.matching_count || 0 : 1), 0);
    banner.innerHTML = renderFilterBanner({
        matching: state.filtered || 0,
        total: state.total || 0,
        onScreen,
        // Searching, the total is what the search found, not all that is stored.
        word: search ? 'found by the search' : 'stored',
        bannerClass: 'mm-nsfw-warning',
        labelClass: 'mm-show-all-label',
        switches: [byLevel ? levelPicks() : nsfwSwitch({
            id: 'gal_show_nsfw', mode: nsfwMode, counts: state,
            action: 'gallery.nsfwMode', noteHtml: nsfwModelNoteHtml(),
        })],
        // Hidden picked, the images you hid are among what matches.
        mine: byLevel && pickHidden ? 0 : state.hidden_mine || 0,
        after: levelSwitchHtml(),
    });
}

// ------------------------------------------------------------- the level filter (#440)
// A sliders icon at the banner's end puts the level picks in the NSFW
// switch's place, starting as the mode had them, and back to the mode the
// picks are, else the one it was in. Each pick's number is the server's,
// its own (level_counts); Unknown and Blocked are drawn only where an image
// has them; the last pick cannot be taken off.
const SLIDERS = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"
     stroke-linecap="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/>
    <line x1="4" y1="18" x2="20" y2="18"/><circle cx="9" cy="6" r="2.2" fill="currentColor"/>
    <circle cx="15" cy="12" r="2.2" fill="currentColor"/><circle cx="7" cy="18" r="2.2" fill="currentColor"/></svg>`;

function levelSwitchHtml() {
    const title = byLevel ? 'Back to Safe, All and NSFW'
        : `Pick levels one by one: PG to XXX${civitai ? '' : ', and Hidden'}`;
    return `<button type="button" class="mm-level-switch" id="gal_by_level" data-action="gallery.byLevel"
        aria-pressed="${byLevel}" title="${title}" aria-label="${title}">${SLIDERS}</button>`;
}

/** The levels drawn as picks: PG to XXX, then Blocked and Unknown where an image has them. */
function drawnLevels() {
    if (civitai) return CIVITAI_LEVELS;
    const counts = state?.level_counts || {};
    return NSFW_LEVELS.map(([value]) => value).filter((value) => value <= 16 || counts[value] > 0);
}

/** How many picks are on, of those drawn, Hidden among them. */
function picksOn() {
    return drawnLevels().filter((value) => picks.has(value)).length + (pickHidden ? 1 : 0);
}

function levelPicks() {
    const counts = state?.level_counts || {};
    const last = picksOn() === 1;
    if (civitai) {
        // No numbers - another level's would need a draw of its own - and no Hidden, the library's (#481).
        return { id: 'gal_levels', action: 'gallery.pick', picks: CIVITAI_LEVELS.map((value) => ({
            value, name: NSFW_LEVELS.find(([v]) => v === value)[1], checked: picks.has(value),
            locked: last && picks.has(value) })) };
    }
    return {
        id: 'gal_levels', action: 'gallery.pick', hiddenAction: 'gallery.pickHidden', hidden: state?.hidden_levels || 0,
        picks: drawnLevels().map((value) => ({
            value, name: NSFW_LEVELS.find(([v]) => v === value)[1], count: counts[value] || 0,
            checked: picks.has(value), locked: last && picks.has(value),
        })),
        hiddenPick: { count: state?.hidden_mine || 0, checked: pickHidden, locked: last && pickHidden, icon: EYE },
    };
}

/** The picks as browse and rate take them: none while the filter is off, and the mode decides. */
function pickParams() {
    return byLevel ? { levels: [...picks].sort((a, b) => a - b).join(','), mine_hidden: pickHidden ? '1' : '' } : {};
}

function setByLevel({ quiet = false } = {}) {
    if (!byLevel) {
        modeBefore = nsfwMode;
        picks = new Set(MODE_PICKS[nsfwMode]);
        pickHidden = false;
    } else {
        const drawn = drawnLevels();
        const picked = drawn.filter((value) => picks.has(value)).join();
        const match = Object.keys(MODE_PICKS).find((mode) => drawn.filter((value) => MODE_PICKS[mode].includes(value))
            .join() === picked);
        nsfwMode = match || modeBefore;
    }
    byLevel = !byLevel;
    return quiet ? undefined : reload();
}

/** A pick pressed: on or off, unless it is the last one on - then it stays. */
function setPick(box, level) {
    const on = level === null ? pickHidden : picks.has(level);
    if (!box.checked && on && picksOn() === 1) {
        box.checked = true;
        return undefined;
    }
    if (level === null) pickHidden = box.checked;
    else if (box.checked) picks.add(level);
    else picks.delete(level);
    return reload();
}

// ------------------------------------------------------------- Previous Position
// The place is the tile left, by what it shows (#264): after a reload the
// grid starts again from its first part, and a sync adds images.

/** What a tile is, for Previous Position: a group or an image. */
function tileIds(tile) {
    if (!tile) return [];
    if (tile.kind === 'group') return [`group:${tile.group.by}:${tile.group.key}`];
    return tile.image ? [`image:${tile.image.id}`] : [];
}

/** A tile and its image as a place: the image, its tile, then each group opened to reach it. */
function placeOf(tile, image) {
    const ids = [image && `image:${image.id}`, ...tileIds(tile),
                 ...levels.slice().reverse().flatMap((level) => level.opened || [])];
    return [...new Set(ids.filter(Boolean))];
}

/** The tile found, in the middle of the window. */
function bringTile(index) {
    if (fast && placed) placed.scrollTo(index, { center: true });
    else showTile(byId('gal_grid'), index, { center: true });
}

// ------------------------------------------------------------- the tiles' actions
/** Send to txt2img - or, with `mode`, the image's original into that img2img mode (#299). */
function sendTile(tile, mode = null) {
    if (!tile || tile.kind !== 'image') return undefined;
    closeViewer();
    // Once it has closed: closing brought the image it showed last into
    // view, so the place is the image sent.
    previousPlace.remember(placeOf(tile, tile.image));
    return sendGalleryImage({ img: tile.image, ...sendContext(tile), gallery: galleryRowOf(tile),
                              into: mode === null ? null : { mode }, choose: chooseCheckpoint });
}

/**
 * What a tile's image is sent with: its gallery's model and version, or, for
 * a drawn image (#481), none - live, as the Civitai Browser's images are, its
 * own base model in a version's shape - and the server fetches its record.
 */
function sendContext(tile) {
    if (tile?.drawn) return { model: null, version: { id: null, base_model: tile.image?.baseModel || null }, live: true };
    return { model: tile?.model, version: tile?.version };
}

/**
 * The gallery's own model as the Resources dialog's row (#479's follow-up),
 * listed where the image's data does not name it: the model Send sets up for
 * a tile's image. None for a drawn image, which has no gallery, nor for a
 * version the library holds no file of, whose file Send cannot load. The
 * tile's `model.id` is the model's, `version.id` the version's.
 */
function galleryRowOf(tile) {
    if (!tile || tile.kind !== 'image' || tile.drawn) return null;
    const { model, version } = tile;
    if (!version?.id || !version.file_path) return null;
    return { versionId: Number(version.id), modelId: model?.id ?? null, name: model?.name || '',
             versionName: version.name || '', type: galleryKind(model, version) };
}

/** The Resources dialog's Send line for a tile's image (#377): Send's, with the list a box away. */
function sendLineOf(tile, image) {
    return tile?.kind === 'image' ? gallerySendLine({ img: image, ...sendContext(tile), gallery: galleryRowOf(tile) }) : null;
}

/** The toolbar's box, set: as pressed, or as the setting starts or changes it. */
function showChooseCheckpoint(value) {
    chooseCheckpoint = Boolean(value);
    const box = byId('gal_choose_checkpoint');
    if (box) box.checked = chooseCheckpoint;
}

/** Its model in the Model Manager, at the version the image is of, through the loading module (#184). */
function showModel(tile) {
    if (!tile?.version?.id) return undefined;
    closeViewer();
    previousPlace.remember(placeOf(tile, tile.image));
    return open('modelManager', 'showVersion', tile.version.id, tile.version.file_path);
}

// ------------------------------------------------------------- rating
/**
 * Rate an image (#361), or hide it or show it again (#440): the one a tile
 * shows, or the viewer - `fields` is the level, or hidden. Your rating again
 * clears it. The answer is its tile as this level now draws it, which takes
 * its place, or none, and the tile goes; and the level's counts. A part
 * asked while a change is out, or out while one is asked, would be cut from
 * an order the change may already have moved: a change waits for a part on
 * its way, and no part is asked until every change is answered - then
 * `removed` is the server's count.
 */
async function markImage(image, fields) {
    if (!image?.id) return;
    // At the press: Back while the answer is out asks the level above again.
    markAboveChanged();
    ratingsOut += 1;
    changesOut.set(image.id, (changesOut.get(image.id) || 0) + 1);
    let answer = null;
    try {
        while (loading) await tabScope.sleep(50);
        answer = await postMark(image.id, fields);
    } finally {
        ratingsOut -= 1;
        changesOut.set(image.id, changesOut.get(image.id) - 1);
        if (!changesOut.get(image.id)) changesOut.delete(image.id);
    }
    // After Refresh or Back the level is empty until this is answered: no tile of it is found, and the part
    // asked next brings the level's counts.
    if (answer) await drawMarked(image.id, answer);
    forgetKept();
    if (!ratingsOut) loadIfNearEnd();
}

/** A tile's or the viewer's level pressed: that level, or - your rating again - none. */
function rateImage(image, value) {
    return markImage(image, { level: image?.user_level === value ? '' : value });
}

/** The id of the image the viewer shows, or null. */
function viewerShownId() {
    return viewerIsOpen() ? viewerImages()[viewerIndex()]?.image?.id ?? null : null;
}

/** The viewer kept on image `id`, wherever the list now has it, drawn again as it now is. */
function followViewer(id) {
    if (!viewerIsOpen()) return;
    const at = id === null ? -1 : viewerImages().findIndex((place) => place.image?.id === id);
    refreshViewer(at >= 0 ? at : viewerIndex());
}

/**
 * Where a kept image goes back among `ids` - the grid's or the viewer's, in
 * order: before the image its tile came before, else after the one it came
 * after, else first or last as it was, else at its old place.
 */
function keptAt(entry, ids) {
    const next = entry.before === null ? -1 : ids.indexOf(entry.before);
    if (next >= 0) return next;
    const previous = entry.after === null ? -1 : ids.indexOf(entry.after);
    if (previous >= 0) return previous + 1;
    if (entry.after === null) return 0;
    if (entry.before === null) return ids.length;
    return Math.min(entry.t, ids.length);
}

/** The images of the grid's tiles, by id, in order - a group's as none. */
const tileImageIds = () => tiles.map((tile) => (tile.kind === 'image' ? tile.image?.id ?? null : null));

/** Kept images the viewer has left, with no change of them out: let go. */
function forgetKept() {
    for (const [id, entry] of kept) {
        if (!entry.shown && !changesOut.get(id)) kept.delete(id);
    }
}

/**
 * A change's answer drawn: the tile of that image - found by its id, as an
 * answer before it may have taken a tile off and moved the rest - put in its
 * place or taken away, and the counts. A tile taken away while the viewer
 * shows its image is kept in the viewer (`kept`); one kept and shown again
 * goes back to its place in the grid. The viewer stays on the image it
 * shows, wherever the list now has it.
 */
async function drawMarked(imageId, answer) {
    // No tile said - a server not restarted since 0.87.0, or the level not read: asked again.
    if (!('tile' in answer)) {
        await reloadKeepingPlace();
        return;
    }
    const shownId = viewerShownId();
    const index = tiles.findIndex((tile) => tile.kind === 'image' && tile.image?.id === imageId);
    const entry = kept.get(imageId);
    if (index >= 0 && answer.tile) {
        tiles[index] = answer.tile;
        redrawTile(index);
    } else if (index >= 0) {
        if (shownId === imageId) {
            const image = answer.image || tiles[index].image;
            kept.set(imageId, { place: { t: -1, image, tile: { ...tiles[index], image } }, t: index, shown: true,
                                after: index > 0 ? tiles[index - 1].image?.id ?? null : null,
                                before: index < tiles.length - 1 ? tiles[index + 1].image?.id ?? null : null });
        }
        removeTile(index);
    } else if (entry && answer.tile) {
        // Shown again: back where its tile was, and counted back, as the
        // server's order holds it again.
        tiles.splice(keptAt(entry, tileImageIds()), 0, answer.tile);
        removed = Math.max(removed - 1, 0);
        kept.delete(imageId);
        redrawAll();
        if (tiles.length) setStatus('');
    } else if (entry && answer.image) {
        entry.place = { t: -1, image: answer.image, tile: { ...entry.place.tile, image: answer.image } };
    }
    state = answer.state;
    scope = { ...scope, ...answer.scope };
    renderBanner();
    renderPath();
    followViewer(shownId);
}

/** Ask the server to rate or hide, naming the level shown as a part of it is asked for: its answer, or null, said. */
async function postMark(imageId, fields) {
    const body = new URLSearchParams({ image: String(imageId), nsfw_images: nsfwMode,
                                       group: groupBy, in_group: at.in_group ?? '', in_subgroup: at.in_subgroup ?? '',
                                       search, ...pickParams(), ...filterParams() });
    for (const [key, value] of Object.entries(fields)) body.set(key, String(value));
    const what = 'hidden' in fields ? (Number(fields.hidden) ? 'hide' : 'show') : 'rate';
    try {
        const response = await fetch('/model-manager/gallery/rate', {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString(),
        });
        const answer = await response.json();
        if (answer?.success) return answer;
        setStatus(`Could not ${what}: ${answer?.error || 'no answer'}`);
    } catch (error) {
        setStatus(`Could not ${what}: ${error.message}`);
    }
    return null;
}

/**
 * Rate, or hide, the image the viewer shows. Taken off the grid - the NSFW
 * switch now hides it, or you do - it stays shown, its row as it now is,
 * until the viewer moves on (#440, decision 8).
 */
function markInViewer(fields) {
    const image = viewerImages()[viewerIndex()]?.image;
    if (!viewerIsOpen() || !image) return undefined;
    return markImage(image, 'level' in fields ? { level: image.user_level === fields.level ? '' : fields.level } : fields);
}

/** Rate ticked or not: every tile drawn again, with its row or without. */
function switchRating(checked) {
    rating = !!checked;
    redrawAll();
}

// ------------------------------------------------------------- the ⋯ menu
// An image's Show All and Resources (#362); its sends into img2img's modes
// (#299), its original into the mode's canvas; then its checkpoints and LoRAs, each in the Model Manager when the
// library holds it, in the Civitai Browser when it does not (#298). Those are
// asked of the server when ⋯ is pressed, and only when the tile's `menu`
// says it has any: what the library holds is as of the press. The gallery's
// own model and each of those also open this tab at their version's images
// (#501's follow-up), as the Generations tab's ⋯ does.

const ROLE_NAMES = { checkpoint: 'checkpoint', lora: 'LoRA' };
// The gallery's own model named by its kind, as Send reads it (`galleryKind`):
// the LoRA family (file_identity.LORA_FAMILY) as one, a kind no one can read as "model".
const KIND_WORDS = { Checkpoint: 'checkpoint', LORA: 'LoRA', LoCon: 'LoRA', LoHa: 'LoRA', LoKr: 'LoRA', DoRA: 'LoRA',
                     'LyCORIS Full': 'LoRA', TextualInversion: 'embedding', Unknown: 'model', Other: 'model' };
// The press whose answer is wanted: one that comes after another, or after
// the tab stopped, opens nothing.
let menuAsked = 0;

async function openTileMenu(index, button) {
    if (closeMenuOf(button)) return;          // its own ⋯ again: closed, nothing asked
    const tile = tiles[index];
    if (!tile || tile.kind !== 'image' || !button || button.disabled) return;
    const asked = ++menuAsked;
    closeMenu();
    // Show All and Resources first, as the viewer offers them (#362), then
    // Save image (#130); a video goes into no img2img mode.
    const image = tile.image;
    const save = civitaiSaveUrl(image);
    const top = [{ label: 'Show All', run: () => showImageMeta(image) },
                 resourcesMenuItem(image, tile.version?.id,
                                   { leaving: () => previousPlace.remember(placeOf(tile, image)),
                                     send: () => sendLineOf(tile, image), gallery: galleryRowOf(tile) }),
                 ...(save ? [{ label: 'Save image', run: () => saveFile(save) }] : [])];
    const own = ownImagesItem(tile);
    const first = [...top, ...(isVideoUrl({ url: image.url, type: image.type }) ? []
        : IMG2IMG_SENDS.map(({ mode, label }) => ({ label, run: () => sendTile(tile, mode) }))),
                   ...(own ? [own] : [])];
    if (!tile.menu) {
        openMenu(tabScope, button, first);
        return;
    }
    // Asking: a second press asks nothing more.
    button.disabled = true;
    button.setAttribute('title', 'Looking…');
    let answer;
    try {
        answer = await apiCall({ endpoint: '/model-manager/gallery/menu',
                                 params: { image_id: tile.image.id, version_id: tile.version.id } });
    } catch (error) {
        answer = { success: false, error: error?.message || String(error) };
    }
    button.disabled = false;
    button.setAttribute('title', 'More');
    if (asked !== menuAsked || !tabScope?.live || !button.isConnected) return;
    const items = answer?.success
        ? (answer.items || []).flatMap((resource) => [resourceItem(resource, tile), resourceImagesItem(resource, tile)])
        : [{ label: 'Could not read its resources', disabled: true, title: answer?.error || 'No answer' }];
    openMenu(tabScope, button, [...first, ...items]);
}

/** One resource as the menu offers it: held, in the Model Manager; else in the Civitai Browser. */
function resourceItem(resource, tile) {
    const what = `Show ${ROLE_NAMES[resource.role] || resource.role} ${resource.name || `version ${resource.version_id}`}`;
    const title = resource.version_name || '';
    if (resource.file_path) {
        return tabItem('modelManager', { label: `${what} in Model Manager`, title,
                                         run: () => showResource('modelManager', resource, tile) });
    }
    if (!resource.model_id) {
        return { label: `${what} in Civitai Browser`, disabled: true, title: 'Civitai\'s record names no model for it' };
    }
    return tabItem('civitaiBrowser', { label: `${what} in Civitai Browser`, title,
                                       run: () => showResource('civitaiBrowser', resource, tile) });
}

/** The gallery's own model in this tab, at its version's images; none for a tile with no gallery. */
function ownImagesItem(tile) {
    if (tile.drawn || !tile.version?.id) return null;
    const type = galleryKind(tile.model, tile.version);
    const kind = KIND_WORDS[type] || TYPE_NAMES[type] || type || 'model';
    return { label: `Show ${kind} ${tile.model?.name || `version ${tile.version.id}`} in Civitai Images`,
             title: tile.version.name || '', run: () => showVersionImages(tile.version.id, tile) };
}

/** A resource in this tab, at its version's images: by version, so one Civitai names no model for is offered too. */
function resourceImagesItem(resource, tile) {
    const what = `Show ${ROLE_NAMES[resource.role] || resource.role} ${resource.name || `version ${resource.version_id}`}`;
    return { label: `${what} in Civitai Images`, title: resource.version_name || '',
             run: () => showVersionImages(resource.version_id, tile) };
}

/** This tab at one version's images, the place noted first for ↓ Back to image, as a jump from another tab does. */
function showVersionImages(versionId, tile) {
    closeViewer();
    previousPlace.remember(placeOf(tile, tile.image));
    return showSearch(`version:${versionId}`);
}

/** A resource in the Model Manager at its version and file, or in the Civitai Browser at its model and version. */
function showResource(tab, resource, tile) {
    closeViewer();
    previousPlace.remember(placeOf(tile, tile.image));
    return tab === 'modelManager'
        ? open('modelManager', 'showVersion', resource.version_id, resource.file_path)
        : open('civitaiBrowser', 'showModel', `model:${resource.model_id} version:${resource.version_id}`);
}

// ------------------------------------------------------------- the viewer
// The images the grid shows, in order - a group's first four, as on its tile -
// and on, loading the next part into the grid, past the last.

function viewerImages() {
    const list = [];
    tiles.forEach((tile, t) => {
        if (tile.kind === 'image') list.push({ t, image: tile.image, tile });
        else (tile.images || []).forEach((image) => list.push({ t, image, tile }));
    });
    // The images the grid lost while shown, after the image each followed (`kept`).
    for (const entry of kept.values()) {
        if (entry.shown) list.splice(keptAt(entry, list.map((place) => place.image?.id)), 0, entry.place);
    }
    return list;
}

const viewerSource = {
    count: () => viewerImages().length,
    media: (index) => {
        const image = viewerImages()[index]?.image;
        return { url: image ? originalMediaUrl(image.url || '') : IMAGE_PLACEHOLDER_SVG,
                 video: image ? isVideoUrl({ url: image.url, type: image.type }) : false,
                 width: Number(image?.width) || 0, height: Number(image?.height) || 0 };
    },
    videoUrl: (media, box) => viewerVideoUrl(media.url, media, box),
    buttons: (index) => {
        const place = viewerImages()[index];
        if (!place) return '';
        // A group's image is sent as its own: its model and version come with the tile it opens onto.
        const tile = place.tile.kind === 'image' ? place.tile : null;
        const blocked = tile ? cannotSend(place.image) : 'Open the group to send its images';
        // What a Civitai image's card offers in the other tabs' viewers, in its order (#267).
        const image = place.image;
        const resources = resourceButtonLabel(image, galleryRowOf(tile));
        return `${tile?.drawn ? '' : ratingRowHtml(image, 'gallery.rateInViewer', {}, { hide: 'gallery.hideInViewer' })}
            <button type="button" class="mm-btn primary mm-btn-small" data-gal-send
                        ${blocked ? `disabled title="${escapeHtml(blocked)}"` : ''}>Send to txt2img</button>
            <button type="button" class="mm-btn secondary mm-btn-small" data-copy="${escapeHtml(image.meta?.prompt || '')}">Copy Prompt</button>
            <button type="button" class="mm-btn secondary mm-btn-small" data-gal-show-all>Show All</button>
            ${image.id ? `<button type="button" class="mm-btn secondary mm-btn-small" data-open-url="https://civitai.com/images/${safeId(image.id)}">View on Civitai</button>` : ''}
            ${civitaiSaveUrl(image) ? `<button type="button" class="mm-btn secondary mm-btn-small" data-save-url="${escapeHtml(civitaiSaveUrl(image))}">Save image</button>` : ''}
            ${resources ? `<button type="button" class="mm-btn secondary mm-btn-small" data-gal-resources>${escapeHtml(resources)}</button>` : ''}
            ${tile && !tile.drawn ? '<button type="button" class="mm-btn secondary mm-btn-small" data-gal-model>Show model</button>' : ''}`;
    },
    details: (index) => {
        const place = viewerImages()[index];
        if (!place) return '';
        const tile = place.tile.kind === 'image' ? place.tile : null;
        // The model whose gallery the image is in: Gallery, apart from the
        // data's own Model, the checkpoint it was made with (#495).
        const gallery = tile?.model?.name ? [['Gallery', [tile.model.name, tile.version?.name].filter(Boolean).join(' · ')]] : [];
        return imageInfoHtml(place.image, { rows: gallery, reading: true });
    },
    // At the last image while Civitai's wait runs, the viewer says it, as the status line does.
    where: (index) => (drawWaiting() && index === viewerImages().length - 1 ? waitText() : ''),
    more: () => more,
    loadMore: async () => {
        while (loading || ratingsOut) await tabScope.sleep(50);
        await loadNext();
    },
    // Moving on from an image the grid lost lets it go, and the list closes
    // up behind it: the image asked for is found again by its id.
    moving: (from, to) => {
        const list = viewerImages();
        const entry = kept.get(list[from]?.image?.id);
        if (!entry?.shown) return to;
        const target = list[to]?.image?.id;
        entry.shown = false;
        forgetKept();
        const at = target === undefined ? -1 : viewerImages().findIndex((place) => place.image?.id === target);
        return at >= 0 ? at : to;
    },
    onClick: (event, index) => {
        const place = viewerImages()[index];
        if (!place) return false;
        const tile = place.tile.kind === 'image' ? place.tile : null;
        if (event.target.closest?.('[data-gal-send]')) {
            if (tile) sendTile(tile);
            return true;
        }
        if (event.target.closest?.('[data-gal-show-all]')) {
            showImageMeta(place.image);
            return true;
        }
        if (event.target.closest?.('[data-gal-resources]')) {
            showImageResources(place.image, tile?.version?.id,
                               { leaving: () => previousPlace.remember(placeOf(place.tile, place.image)),
                                 send: sendLineOf(tile, place.image), gallery: galleryRowOf(tile) });
            return true;
        }
        if (event.target.closest?.('[data-gal-model]')) {
            if (tile) showModel(tile);
            return true;
        }
        return false;
    },
    onClose: (index) => {
        const place = viewerImages()[index];
        // An image the grid lost: the page goes to the tile now in its place.
        const entry = place && place.t < 0 ? kept.get(place.image?.id) : null;
        const t = entry ? Math.min(keptAt(entry, tileImageIds()), tiles.length - 1) : place?.t;
        for (const one of kept.values()) one.shown = false;
        forgetKept();
        if (!place || t < 0) return;
        if (fast && placed) placed.scrollTo(t);
        else showTile(byId('gal_grid'), t);
    },
};

function viewTile(index) {
    const at = viewerImages().findIndex((place) => place.t === index);
    if (at >= 0) openViewer(viewerSource, at);
}

/** Esc closes the Group by menu, or - no viewer open - goes back up a level, while this tab is shown. */
function onKey(event) {
    if (dialogShowing()) return;
    if (event.key === 'Escape' && (closeGroupMenu() || closeToolbarMenus())) {
        event.preventDefault?.();
        event.stopPropagation?.();
        event.stopImmediatePropagation?.();
        return;
    }
    if (viewerIsOpen()) return;
    if (event.key === 'Escape' && levels.length && byId('gal_grid')?.offsetParent !== null) {
        event.preventDefault?.();
        event.stopPropagation?.();
        event.stopImmediatePropagation?.();
        goBack();
    }
}

// ------------------------------------------------------------- the switches
/** Group by something else, or nothing: the tab starts again from its top level. */
function setGroupBy(value) {
    const next = groupChain(value).length ? value : '';
    // Kept first: after a jump (showSearch) the tab is ungrouped and the
    // browser's grouping is not, and Nothing picked then has to reach it.
    writeSetting(GROUP_BY_KEY, next);
    if (next === groupBy && !levels.length) return undefined;
    groupBy = next;
    showGroupChoice();
    return toTop();
}

/** Search, or show everything again: the tab starts again from its top level. */
function setSearch(value) {
    const text = String(value || '').trim();
    if (text === search) return undefined;
    search = text;
    return toTop();
}

function setNsfwMode(mode) {
    nsfwMode = mode;
    return reload();
}

/** Library mode's Filters as with nothing ticked off or picked: what the browser keeps comes back at the next page load. */
function clearLibraryFilters() {
    for (const [key] of FILTERS) unticked[key].clear();
    pickedModels.clear();
    // Sent as saved until the lists come, and put back as they do (fromSaved).
    savedFilters.library = null;
    showFilters();
}

/**
 * The tab showing what a search finds, the search in its box (#501): in
 * Library mode, as Civitai mode has no search, ungrouped for this visit and
 * with no filter, as another tab's jump clears them. The NSFW switch, the
 * level picks and the order stay: the banner says what they hide. Asked again
 * for the same search, it is drawn again.
 */
async function showSearch(text) {
    groupBy = '';
    showGroupChoice();
    clearLibraryFilters();
    search = String(text || '').trim();
    const box = byId('gal_search');
    if (box) box.value = search;
    // Out of Civitai mode, the switch itself starts the grid from its top.
    await (civitai ? setMode('library') : toTop());
}
// What the other tabs may open this one at, through the loading module (open, #184).
export const entries = { showSearch };

// ---------------------------------------------------------------- markup
// What this tab's markup does, by name (shared/calls.mjs, #95).
work.provide('gallery.seed', (data, box) => typedSeed(box));
work.provide('gallery.newSeed', () => keepSeed(null));
work.provide('gallery.refresh', () => reload());
work.provide('gallery.more', () => moreFromCivitai());
work.provide('gallery.stopMore', () => {
    const press = dropPress();
    return press ? endPress(press, { stopped: true, success: true }) : undefined;
});
work.provide('gallery.order', ({ order: value }) => setOrder(value));
work.provide('gallery.period', ({ days }) => setPeriod(days));
work.provide('gallery.filter', ({ filter, value }, box) => setFilter(filter, value ?? '', Boolean(box?.checked)));
work.provide('gallery.filtersOff', () => filtersOff());
work.provide('gallery.applyFilters', () => applyFilters());
work.provide('gallery.saveFilters', () => saveFilters());
work.provide('gallery.filterAll', ({ filter, select }) => setFilterAll(filter, select));
work.provide('gallery.pickModel', ({ model, name }) => pickModel(Number(model), name, true));
work.provide('gallery.unpickModel', ({ model }) => pickModel(Number(model), '', false));
work.provide('gallery.search', (data, box) => setSearch(box.value));
work.provide('gallery.nsfwMode', (data, box) => setNsfwMode(box.value));
work.provide('gallery.byLevel', () => setByLevel());
work.provide('gallery.pick', ({ level }, box) => setPick(box, Number(level)));
work.provide('gallery.pickHidden', (data, box) => setPick(box, null));
work.provide('gallery.back', () => goBack());
work.provide('gallery.open', ({ tile }) => openTile(Number(tile)));
work.provide('gallery.view', ({ tile }) => viewTile(Number(tile)));
work.provide('gallery.send', ({ tile }) => sendTile(tiles[Number(tile)]));
work.provide('gallery.chooseCheckpoint', (data, box) => {
    showChooseCheckpoint(box?.checked);
});
work.provide('gallery.showModel', ({ tile }) => showModel(tiles[Number(tile)]));
work.provide('gallery.menu', ({ tile }, button) => openTileMenu(Number(tile), button));
work.provide('gallery.previousPosition', () => previousPlace.restore());
work.provide('gallery.closeAbout', () => closeAbout());
work.provide('gallery.closeAboutCivitai', () => closeAboutCivitai());
work.provide('gallery.mode', (data, box) => setMode(box?.value));
work.provide('gallery.rating', (data, box) => switchRating(box?.checked));
work.provide('gallery.rate', ({ tile, level }) => rateImage(tiles[Number(tile)]?.image, Number(level)));
work.provide('gallery.hide', ({ tile, hidden }) => markImage(tiles[Number(tile)]?.image, { hidden: Number(hidden) }));
work.provide('gallery.rateInViewer', ({ level }) => markInViewer({ level: Number(level) }));
work.provide('gallery.hideInViewer', ({ hidden }) => markInViewer({ hidden: Number(hidden) }));
// Not markup's: for code, and tests - grouping, and the next part now.
work.provide('gallery.groupBy', (value) => setGroupBy(value));
work.provide('gallery.loadMore', () => loadNext());

/**
 * Started by the loading module once Gradio has drawn the tab (#183): what is
 * declared above, then the grid and its first part.
 */
export async function start(startScope) {
    tabScope = startScope;
    work.start(startScope);
    // A menu open as it stops goes with it: it is on the page's body, not in the tab.
    tabScope.onStop(() => closeMenu(tabScope));
    // A part still drawing stops with the tab, on the server too.
    tabScope.onStop(() => drawAbort?.abort());
    // So does a press of Load more from Civitai.
    tabScope.onStop(() => dropPress());
    showMode();
    showNotes('gallery', 'gal_notes');
    showAbout();
    showGroupChoice();
    showOrder();
    showPeriod();
    startSavedFilters();
    showFilters();
    startSearchBox(byId('gal_search'), setSearch);
    // "Rate" starts off, whatever the browser kept ticked from before.
    const rate = byId('gal_rate');
    if (rate) rate.checked = false;
    placed = placedGrid({
        scope: tabScope,
        grid: () => byId('gal_grid'),
        app: () => byId('gallery_app'),
        count: () => tiles.length,
        html: setHtml,
        imageOf: (index) => tileImage(tiles[index]),
        drawn: (grid) => setupLazyMedia(grid),
    });
    try {
        const defaults = await galleryDefaults();
        nsfwMode = defaults.hideNsfw ? 'safe' : 'all';
        fast = defaults.galleryFast;
        showChooseCheckpoint(defaults.chooseCheckpoint);
    } catch (e) { /* the gallery's default: hidden; the grid Fast; the box unticked */ }
    // The grid setting saved, in the settings window or on the Settings page;
    // and the box's, which the box takes (#377): a tick lasts until the page reloads (#383).
    const followGrid = (changed) => {
        if (changed.includes(GRID_SETTING)) {
            galleryDefaults().then((defaults) => switchGrid(defaults.galleryFast)).catch(() => {});
        }
        if (changed.includes(CHOOSE_CHECKPOINT_SETTING)) {
            galleryDefaults().then((defaults) => showChooseCheckpoint(defaults.chooseCheckpoint)).catch(() => {});
        }
    };
    tabScope.listen(window, 'mm-settings-saved', (event) => followGrid(event.detail?.changed || []));
    tabScope.listen(window, 'mm-settings-page-applied', (event) => followGrid(event.detail?.changed || []));
    // A scroll lets the draw go on past a part that stopped at the time limit -
    // heard before the end's own listener, which then asks for the next part.
    // A wheel or a touch too: a page too short to scroll fires no scroll.
    const goOn = () => {
        drawWaits = false;
        loadIfNearEnd();
    };
    tabScope.listen(window, 'scroll', goOn, { passive: true });
    tabScope.listen(window, 'wheel', goOn, { passive: true });
    tabScope.listen(window, 'touchmove', goOn, { passive: true });
    watchGridEnd(tabScope, byId('gal_sentinel'), loadIfNearEnd);
    tabScope.listen(document, 'keydown', onKey, true);
    // Hidden, nothing could be measured: measure again once it is shown.
    tabScope.listen(window, 'resize', layout);
    tabScope.afterUpdate(layout);
    tabScope.afterUpdate(showGroupChoice);
    tabScope.afterUpdate(showOrder);
    tabScope.afterUpdate(showFilters);
    tabScope.afterUpdate(showAbout);
    tabScope.afterUpdate(() => showMode());
    // A place noted before the page was reloaded shows its button.
    previousPlace.update();
    await reload();
}
