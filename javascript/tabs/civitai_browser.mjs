/**
 * Civitai Browser JavaScript
 * Handles searching, displaying, and downloading models from Civitai.
 * Layout matches Model Manager exactly.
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

// Asked for all at once, then taken one by one below. Awaited in turn, each
// module waited a round trip of its own before the next was asked for. An
// import of a URL already asked for is the same module, so the awaits find
// them on their way. A failure still stops the tab at its await; the catch
// here only keeps it from being reported twice.
const SHARED_MODULES = ['core.mjs', 'loading.mjs', 'calls.mjs', 'tabs.mjs', 'ui_options.mjs', 'notes.mjs',
    'filters.mjs', 'gallery.mjs', 'grid.mjs', 'media.mjs', 'nsfw.mjs', 'chips.mjs', 'downloads.mjs',
    'image_card.mjs', 'resources.mjs', 'send.mjs', 'update_notice.mjs', 'feedback.mjs', 'viewer.mjs', 'settings.mjs',
    'notices.mjs', 'dialog.mjs', 'tick_list.mjs', 'pick_menu.mjs', 'previous_position.mjs', 'image_info.mjs'];
SHARED_MODULES.forEach((name) => shared(name).catch(() => {}));

const {
    apiCall, apiCallTelling, apiUrl, readEvents, escapeHtml, dataAttributes, safeId, sanitizeHtml,
    formatNumber, formatBytes: formatFileSize, formatDay: formatDate, setText, setHtml, setTitle,
} = await shared('core.mjs');
const { ready, call } = await shared('calls.mjs');
const { showTab, tabShowing } = await shared('tabs.mjs');
const { tabWork, linkTo, open } = await shared('loading.mjs');
const {
    showApiKeyBanner, loadNsfwDetection, nsfwModelNoteHtml, galleryDefaults, refreshUiOptions, uiOptions, asUploaded, cardVideos,
    ignoredTag, onSiteMarks, combineLoraKinds,
} = await shared('ui_options.mjs');
const { showNotes } = await shared('notes.mjs');
const {
    savedSearch, saveSearch, sortBaseModels, sizeBound, flashSaveSearch, syncCheckpointType, drawOptionsButton,
    drawResetButton,
} = await shared('filters.mjs');
const { tickList } = await shared('tick_list.mjs');
const { pickMenu } = await shared('pick_menu.mjs');
const {
    showGalleryLoading, dimGalleryWhileLoading, sayGalleryLoading, statusSayer, renderFilterBanner, nsfwSwitch,
    createPagedGallery, scrollToImagesTop,
} = await shared('gallery.mjs');
const {
    renderThumbs, balanceGridRows, renderModelCard, renderGridPagination, renderModelGrid: renderSharedGrid,
    newerVersionsBadge,
    createCardSize, statsRows, licenceRows,
} = await shared('grid.mjs');
const {
    isVideoUrl, cardMediaUrl, originalMediaUrl, videoPosterUrl, viewerVideoUrl, galleryImageWidth, setupLazyMedia,
} = await shared('media.mjs');
const { nsfwImageLevel, isImageSafe } = await shared('nsfw.mjs');
const {
    paidAccessLabel, isPaid, onSiteOnly, ON_SITE_ONLY, primaryFileIndex, renderDownloadControls, showChosenFile,
    downloads, onItsWay,
} = await shared('downloads.mjs');
const { renderImageCard: sharedImageCard, showImageMeta } = await shared('image_card.mjs');
// The viewer's panel, the same in every gallery (#495).
const { imageInfoHtml } = await shared('image_info.mjs');
const {
    showImageResources, resourceButtonLabel: resourcesLabel, learnResourceHashes,
} = await shared('resources.mjs');
// Send for the gallery's images (#458): their record fetched by the server.
const { gallerySendLine, sendGalleryImage, cannotSend } = await shared('send.mjs');

// The notice of a newer version beside the header's: it draws itself.
await shared('update_notice.mjs');

// Feedback in the header (#443): its menu opens itself.
await shared('feedback.mjs');

// The image viewer every gallery opens.
const { openViewer, cardSource, viewerIsOpen } = await shared('viewer.mjs');
const { dialogShowing } = await shared('dialog.mjs');

// The settings window behind the gear in the header.
await shared('settings.mjs');

// Previous Position (#250), as the Model Manager's: Send, Send as…, the
// Resources dialog's View and Show in Model Manager note where the page was;
// the button before Search goes back there - or to the image sent. Kept in
// the browser's storage, so it survives a reload. The row is named by this
// tab's root: the Model Manager's comes first in the page.
const { previousPosition } = await shared('previous_position.mjs');
const previousPlace = previousPosition({ id: 'cb_scroll_restore_btn', action: 'civitaiBrowser.restoreScrollPosition',
                                         row: '#civitai_browser_app .filter-tool-buttons', before: 'cb_search_btn',
                                         storageKey: 'cb_scroll', label: 'CivitaiBrowser' });

// What this tab uses that has work of its own - a listener, a request: the
// loading module starts each once for the page, before this tab (#182, #183).
export const STARTS = ['core.mjs', 'calls.mjs', 'ui_options.mjs', 'notes.mjs', 'media.mjs', 'downloads.mjs',
    'image_card.mjs', 'resources.mjs', 'send.mjs', 'update_notice.mjs', 'feedback.mjs', 'settings.mjs', 'image_info.mjs'];

// What this tab does once started, declared where it belongs below and done by
// start(scope) through the scope (shared/loading.mjs, #183): nothing runs as
// this script is imported, and all it added goes when the tab stops.
const work = tabWork();
let tabScope = null;        // this tab's, from start()
// Type's list of checkboxes (shared/tick_list.mjs), once bound (#341).
let typeList = null;
let optionsList = null;
// The dropdowns drawn as menus (shared/pick_menu.mjs, #497), once bound: Base
// model, Sort with its period - one menu of two sections - and Advanced
// filters' Checkpoint Type.
const PICK_MENUS = [{ id: 'cb_base_model' },
    { id: 'cb_sort_menu', sections: [{ id: 'cb_sort', head: 'Sort' }, { id: 'cb_period', head: 'Period' }] },
    { id: 'cb_checkpoint_type' }];
let pickMenus = [];
/** Each menu's button drawn again from its dropdowns, set by code that fires no change. */
const drawPickMenus = () => pickMenus.forEach((menu) => menu.draw());
/**
 * Checkpoint Type follows Type (syncCheckpointType), and its menu button
 * follows its dropdown, disabled with it, which fires no change (#497).
 */
function syncCheckpoint() {
    syncCheckpointType('cb', typeValues());
    drawPickMenus();
}

// The download controls' ids, and the window functions they call
// (renderDownloadControls in shared/downloads.mjs).
const DOWNLOAD_CONTROLS = { prefix: 'cb', download: 'civitaiBrowser.download', selectFile: 'civitaiBrowser.selectFile' };

// State
let currentModels = [];
let currentPage = 1;
let pageSize = 20;
let isLoading = false;
let selectedModel = null;
let selectedVersionIndex = 0;
let selectedFileIndex = null;  // null = whichever file Civitai marks primary
// Select (#223): whether it is on, and the ticks - by Civitai's model id, each
// the search result its card was drawn from, and where the card stood, so a
// tick outlives the page it was made on and a press goes in page order.
// Cleared by a new search, never by paging; Select off only hides them.
let selecting = false;
const picked = new Map();      // model id -> { model, page, index }
let lastPicked = -1;           // the card last ticked on this page, for shift-click
let batch = null;              // Download selected while it runs: { stop }
// A lookup by id (#456): for each card reached through a version, that
// version - what opening the card, View and Download selected take, where
// any other card takes its first, or under Only its paid one (PAID_CARD).
// Forgotten at the next search, draw or lookup.
let opensOn = new Map();       // model id -> version id
// Under Only (#437) a card stands for its model's newest Paid or Early Access
// version, whole - its first, or an older one where its first is free: kept
// on the model itself, as PAID_CARD, by the search that drew it - not in opensOn, which every search,
// page and draw empties, while a tick holds its model across pages.
const PAID_CARD = 'mm_paid_card';
// Which draw or lookup by a list the page started last (#456): a lookup, a
// minute or more without a key, cannot be stopped, and a Draw pressed
// meanwhile is the newer - the lookup's answer, and what it says while it
// waits, are dropped once it is not the newest.
let pageRequest = 0;
// In I'm feeling lucky a draw is the next page: ticks stay while the draw's
// filters do. The filters the ticks' draws were made under.
let drawnUnder = null;
// The pages drawn (#275), in the order drawn, each the models its cards are
// drawn from: the page strip goes back to them. Kept until Start over, or
// until a draw under other filters brings a page (pagesUnder: the filters they
// were drawn under) - the server leaves their models out about as long.
let drawnPages = [];
let pagesUnder = null;
/** Which drawn page the grid shows, from 1 - or 0: a search's, a lookup's, or none. */
const shownDraw = () => drawnPages.indexOf(currentModels) + 1;
// The gallery is a list of pages, as the Model Manager's is, but live: each
// the next page of Civitai's, before the switches filter it, and Load More
// adds the next (model_manager/gallery.py). Nothing is kept on the server;
// nextImagesCursor is where Civitai's next page starts. Its images and pages
// are imageGallery's (shared/gallery.mjs); imageCounts their counts added up,
// for the banner.
const imageGallery = createPagedGallery({
    containerId: 'cb_images', bannerClass: 'cb-nsfw-warning', loadMoreId: 'cb_load_more_btn',
    loadMoreAction: 'civitaiBrowser.loadMoreImages', card: (img, index) => renderImageCard(img, index),
    bannerHtml: () => imagesBannerHtml(), redraw: () => renderImages(),
    afterDraw: (images) => { updateImagesCount(); learnResourceHashes(images); },
});
let imageCounts = null;
// Each fetch of the gallery takes a number; an answer to anything but the
// latest is dropped, so a slow page cannot land over a newer one.
let imagesRequest = 0;
let nextImagesCursor = null;
let isLoadingImages = false;
// The gallery's two switches. Each model opens as the settings say, and a
// switch then lasts while that model is open - as in the Model Manager.
// The NSFW switch's mode (shared/gallery.mjs, NSFW_MODES).
let nsfwMode = 'all';
let showPromptlessImages = false;

// Card sizing (default values, updated from API)
// The cards' size as the server last gave it, applied when it changes (shared/grid.mjs).
const cardSize = createCardSize({ containerId: 'civitai_browser_app', logTag: 'CivitaiBrowser' });

// After the settings window saved: redo what this tab drew from the settings.
// The page size applies from the next search, and the gallery reads its
// settings each time a model opens.
work.listen(window, 'mm-settings-saved', (e) => {
    refreshUiOptions().then(syncSfwOnlyEnabled);
    // Drawn again at once; the results on the page go only where Type now asks for other kinds (#512).
    if ((e.detail?.changed || []).includes('model_manager_combine_lora_kinds')) {
        showLoraKinds(e.detail.settings.model_manager_combine_lora_kinds?.value === true);
    }
    if ((e.detail?.changed || []).includes('model_manager_civitai_card_size')) {
        // Saved as the server normalises it: "200x280".
        const [width, height] = String(e.detail.settings.model_manager_civitai_card_size.value || '')
            .split('x').map(Number);
        if (width > 0 && height > 0) cardSize.apply(width, height);
    }
});

// The settings window's card preview: this tab's own cards, at a size not yet
// saved. From the results already shown when there are enough, else exactly
// as many models as the preview asks Civitai for.
let cardPreviewModels = [];
async function cardPreview(count) {
    let models = currentModels;
    if (models.length < count) {
        if (cardPreviewModels.length < count) {
            const data = await apiCall({ endpoint: '/model-manager/civitai/models',
                                         params: { limit: count } });
            if (!data.success) throw new Error(data.error || 'Civitai did not answer');
            cardPreviewModels = data.models || [];
        }
        models = cardPreviewModels;
    }
    return models.slice(0, count).map((model, index) => renderCard(model, index)).join('');
}
work.provide('cardPreview.model_manager_civitai_card_size', cardPreview);

// Cursor-based pagination state
// cursors[N-1] = cursor to fetch page N
// cursors[0] = "" (first page needs no cursor)
// cursors[1] = nextCursor from page 1 (use to fetch page 2)
let cursors = [""];
let hasMorePages = true;
// askedBy() of the results on screen, or on their way; null with none.
let resultsBy = null;

// In-flight streaming search, so a new search can cancel the old one
let activeStream = null;
// While streaming, pagination controls are held back until the page is final
let isStreaming = false;


// Tag state (single tag)
let selectedTag = '';
// Which tag lookup is the latest. Suggestions are asked for on every
// keystroke, so an answer for "ani" can arrive after the one for "anime";
// only the latest may fill the list.
let tagRequest = 0;
let tagSuggestions = [];
let tagSelectedIndex = -1;
let tagInputInitialized = false;


// POST API call helper
async function apiPost(endpoint, data = {}) {
    const formData = new FormData();
    Object.entries(data).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
            formData.append(key, value);
        }
    });
    const response = await fetch(endpoint, {
        method: 'POST',
        body: formData
    });
    return response.json();
}

// Get filter values
function getFilters() {
    const types = typeValues();
    return {
        query: document.getElementById('cb_search')?.value || '',
        types: types.join(','),
        // Civitai rejects checkpointType without checkpoints; beside other
        // types it narrows the checkpoints alone (#341, measured).
        checkpoint_type: types.includes('Checkpoint')
            ? (document.getElementById('cb_checkpoint_type')?.value || '')
            : '',
        base_models: document.getElementById('cb_base_model')?.value || '',
        sort: document.getElementById('cb_sort')?.value || 'Most Downloaded',
        period: document.getElementById('cb_period')?.value || 'AllTime',
        nsfw: document.getElementById('cb_nsfw')?.checked || false,
        tag: selectedTag,
        require_prompt: document.getElementById('cb_require_prompt')?.checked || false,
        sfw_only: sfwOnlyEnabled(),
        min_size_gb: sizeBound('cb_min_size'),
        max_size_gb: sizeBound('cb_max_size'),
        hide_owned: hideOwnedEnabled(),
        hide_on_site: hideOnSiteEnabled(),
        paid: paidMode(),
    };
}

/**
 * What a filtered page passed over, for the status line: "checked 40,
 * skipped 12 without usable prompts, 30 outside the size range".
 */
function describeFilterStats(stats) {
    const skipped = [];
    if (stats.libraryFilter) skipped.push(`${stats.inLibrary || 0} in your library`);
    if (stats.paidFilter) skipped.push(paidPassedOver(stats.paid || 0));
    if (stats.onSiteFilter) skipped.push(`${stats.onSite || 0} on-site only`);
    if (stats.sfwFilter) skipped.push(`${stats.unsafe || 0} with NSFW images`);
    if (stats.promptFilter !== false) skipped.push(`${stats.dropped || 0} without usable prompts`);
    if (stats.sizeFilter) skipped.push(`${stats.rejected || 0} outside the size range`);
    if (stats.failed) skipped.push(`${stats.failed} could not be checked`);
    const costly = stats.promptFilter !== false || stats.sfwFilter;
    const checked = costly ? `checked ${stats.checked}, ` : '';
    let text = ` - ${checked}skipped ${skipped.join(', ')}`;
    // Hide on-site-only models keeps what Civitai did not answer about (#228).
    if (stats.onSiteFilter && stats.onSiteUnknown) {
        text += `. Civitai did not say whether ${stats.onSiteUnknown} of the models shown can be downloaded`;
    }
    if (stats.rateLimited) {
        text += '. Civitai is limiting requests, so this page stopped early; '
            + 'wait a moment, then press Next.';
    } else if (stats.budgetReached) {
        text += '. Stopped early to avoid a long wait; press Next to keep looking.';
    }
    return text;
}

// What a filtered search is doing, before it has found anything.
function filteringMessage() {
    if (feelingLucky()) return 'Drawing models at random...';
    if (requirePromptEnabled()) return 'Checking models for usable prompts...';
    if (sfwOnlyEnabled()) return 'Checking models for SFW images...';
    const { min_size_gb: minSize, max_size_gb: maxSize } = getFilters();
    if (minSize === '' && maxSize === '') {
        if (hideOwnedEnabled() && searchPaid === 'hide') return 'Leaving out models in your library and paid ones...';
        if (hideOwnedEnabled() && searchPaid === 'only') {
            return 'Leaving out models in your library, keeping only paid and Early Access ones...';
        }
        if (hideOwnedEnabled()) return 'Leaving out models in your library...';
        if (searchPaid === 'hide') return 'Leaving out paid and Early Access models...';
        if (searchPaid === 'only') return 'Keeping only paid and Early Access models...';
        if (hideOnSiteEnabled()) return 'Leaving out on-site-only models...';
    }
    return 'Looking for models in the size range...';
}

/**
 * Is "Only Show Models with SFW images" ticked and in force?
 *
 * It means nothing while NSFW models are included, so it is greyed out then,
 * keeps its tick for when it applies again, and is not sent. A draw does
 * not use it either.
 */
function sfwOnlyEnabled() {
    const nsfw = document.getElementById('cb_nsfw')?.checked || false;
    return !nsfw && !feelingLucky() && (document.getElementById('cb_sfw_only')?.checked || false);
}

// Grey out "Only Show Models with SFW images" while NSFW models are included, saying why,
// and while it is in force, say above the results what it is doing: its
// pages come back short, and without this that reads as something broken.
// Listened for on the page, not on the checkboxes, and redrawn after Gradio
// redraws the tab: see syncSfwOnlyBanner() in model_manager.mjs.
work.listen(document, 'change', (event) => {
    if (event.target?.id === 'cb_nsfw' || event.target?.id === 'cb_sfw_only') syncSfwOnlyEnabled();
});
work.afterUpdate(syncSfwOnlyEnabled);

function syncSfwOnlyEnabled() {
    const box = document.getElementById('cb_sfw_only');
    const label = document.getElementById('cb_sfw_only_label');
    if (!box || !label) return;

    if (label.dataset.title === undefined) label.dataset.title = label.title;
    const nsfw = document.getElementById('cb_nsfw')?.checked || false;
    const applies = !nsfw && !feelingLucky();
    box.disabled = !applies;
    label.classList.toggle('filter-disabled', !applies);
    setTitle(label, applies ? label.dataset.title
        : `${feelingLucky() ? NOT_IN_A_DRAW : 'Only applies while Include NSFW models is unticked.'} `
            + label.dataset.title);

    const banner = document.getElementById('cb_sfw_only_banner');
    const text = document.getElementById('cb_sfw_only_banner_text');
    if (banner && text) {
        setText(text, label.dataset.title);
        banner.style.display = sfwOnlyEnabled() ? 'flex' : 'none';
    }
    const note = document.getElementById('cb_sfw_only_banner_model');
    setHtml(note, nsfwModelNoteHtml());
}

// Is the prompt filter currently on?
function requirePromptEnabled() {
    return document.getElementById('cb_require_prompt')?.checked || false;
}

// Is "Hide models in my library" ticked and in force (#217)? A draw leaves
// those models out always, so the box is set aside while drawing.
function hideOwnedEnabled() {
    return !feelingLucky() && (document.getElementById('cb_hide_owned')?.checked || false);
}

// Is "Hide on-site-only models" ticked and in force (#228)? A draw picks its
// page from every match, and dropping some after would leave it short, so the
// box is set aside while drawing, as the paid switch is.
function hideOnSiteEnabled() {
    return !feelingLucky() && (document.getElementById('cb_hide_on_site')?.checked || false);
}

// The paid switch (#385, #437): which part is pressed - 'show', 'hide' or
// 'only' - read from each radio by its id.
function pressedPaid() {
    const pressed = (part) => document.getElementById(`cb_paid_${part}`)?.checked || false;
    return pressed('only') ? 'only' : pressed('hide') ? 'hide' : 'show';
}

// What a search sends for it: 'hide' or 'only', '' for Show. A draw picks its
// page from every match; dropping some after would leave it short, so the
// switch is set aside while drawing.
function paidMode() {
    const part = pressedPaid();
    return feelingLucky() || part === 'show' ? '' : part;
}

// The paid switch's part the search on the page started with: its words - the
// grid's while it is empty, the first, the running line, the end line - follow
// it, not a part pressed while the page fills.
let searchPaid = '';

/**
 * The Options button (#497): it counts what narrows the results and is in
 * force - Only Show Models with SFW images while Include NSFW models is
 * unticked, the other three checks made here, and the paid switch on Hide or Only -
 * none of them while I'm feeling lucky sets them aside, and never Include
 * NSFW models, which widens the search. Drawn on a tick or a press, wherever
 * code sets a box - a saved search, a jump, lucky (syncLucky) - and after
 * every update with syncLucky.
 */
function drawOptions() {
    const lucky = feelingLucky();
    const paid = pressedPaid();
    const box = (id) => document.getElementById(id);
    drawOptionsButton('cb_options_btn', [
        { box: box('cb_nsfw'), counts: false },
        { box: box('cb_sfw_only'), counts: sfwOnlyEnabled() },
        { box: box('cb_require_prompt'), counts: !lucky },
        { box: box('cb_hide_owned'), counts: !lucky },
        { box: box('cb_hide_on_site'), counts: !lucky },
        { name: `Paid and Early Access: ${paid === 'only' ? 'Only' : 'Hide'}`, on: paid !== 'show', counts: !lucky },
    ]);
    followFilters();
}
work.listen(document, 'change', (event) => {
    if (event.target?.closest?.('#cb_options_panel')) drawOptions();
});

/** What the paid switch passed over, as the status line says it: paid models under Hide, free ones under Only. */
function paidPassedOver(count) {
    return searchPaid === 'only' ? `${count} free model${count === 1 ? '' : 's'}` : `${count} paid or Early Access`;
}

// ------------------------------------------------------- I'm feeling lucky
// Ticked, Search becomes Draw: a page of models drawn at random from those
// Civitai's own filters allow, every one equally likely (#102,
// civitai/random_draw.py). What a draw cannot use is greyed out, keeping
// what it holds for when the box is unticked: the text - Civitai's text
// search ignores the ids a draw asks for - the sort, and the checks made
// here, which cost requests per model. A draw leaves out the models the
// draws before it showed and those the library has (#191): Start over, beside
// it, forgets what was shown. The page strip goes back to the pages drawn (#275).
const NOT_IN_A_DRAW = "Not used while I'm feeling lucky is ticked.";
// The models the draws have shown under the filters drawn last, as the
// server counts them: what Start over would forget.
let shownTotal = 0;

const modelCount = (n) => `${n.toLocaleString()} model${n === 1 ? '' : 's'}`;

function feelingLucky() {
    return document.getElementById('cb_lucky')?.checked || false;
}

/** Grey out a control a draw does not use, or bring it back; `holder` carries the look and the tooltip. */
function setAside(holder, controls, aside, why = NOT_IN_A_DRAW) {
    if (!holder) return;
    if (holder.dataset.title === undefined) holder.dataset.title = holder.title || '';
    for (const control of controls) {
        if (control && control.disabled !== aside) control.disabled = aside;
    }
    holder.classList.toggle('filter-disabled', aside);
    setTitle(holder, aside ? `${why} ${holder.dataset.title}`.trim() : holder.dataset.title);
}

function syncLucky() {
    const lucky = feelingLucky();
    const byId = (id) => document.getElementById(id);
    setAside(byId('cb_search')?.closest('.filter-search'), [byId('cb_search')], lucky);
    // The Sort section of the Sort menu (#497): its dropdown carries the look
    // and the tooltip, which its choices show; Period's stay as they are.
    setAside(byId('cb_sort'), [byId('cb_sort')], lucky);
    setAside(byId('cb_min_size')?.closest('.filter-captioned'), [byId('cb_min_size'), byId('cb_max_size')], lucky);
    setAside(byId('cb_require_prompt')?.closest('label'), [byId('cb_require_prompt')], lucky);
    setAside(byId('cb_hide_owned_label'), [byId('cb_hide_owned')], lucky,
             'A draw always leaves out the models in your library.');
    setAside(byId('cb_hide_on_site_label'), [byId('cb_hide_on_site')], lucky);
    // Each part on its own label: a browser shows the tooltip of the part
    // under the pointer, not the holder's.
    byId('cb_paid_switch')?.classList.toggle('filter-disabled', lucky);
    for (const part of ['show', 'hide', 'only']) {
        setAside(byId(`cb_paid_${part}_label`), [byId(`cb_paid_${part}`)], lucky);
    }
    syncSfwOnlyEnabled();
    drawPickMenus();
    drawOptions();
    const button = byId('cb_search_btn');
    setText(button, lucky ? 'Draw' : 'Search');
    setTitle(button, lucky ? 'Draw a page of models at random from those the filters allow' : '');
    // Written only where it differs: onAfterUiUpdate runs again after any change.
    const startOver = byId('cb_start_over_btn');
    if (startOver) {
        const display = lucky ? '' : 'none';
        if (startOver.style.display !== display) startOver.style.display = display;
        if (startOver.disabled !== !shownTotal) startOver.disabled = !shownTotal;
        setTitle(startOver, shownTotal
            ? `Forget the ${modelCount(shownTotal)} drawn so far, and their pages, so they can be drawn again.`
            // Pages kept over a draw that found nothing under other filters,
            // where the server has let go of the models it left out.
            : drawnPages.length ? 'No drawn model is left out now: there is nothing to start over from.'
                : 'Nothing drawn yet: there is nothing to start over from.');
    }
}
work.afterUpdate(syncLucky);

/** Start over: the server forgets what the draws have shown, so it can be drawn again. */
async function startOver() {
    const forgot = shownTotal;
    try {
        const response = await fetch('/model-manager/civitai/models/random/forget', { method: 'POST' });
        const data = await response.json();
        if (!data.success) throw new Error(data.error || 'the server did not forget them');
        shownTotal = 0;
        // The cards stay with no strip: a search that landed while they were
        // drawn would give them its own.
        if (shownDraw()) {
            cursors = [""];
            hasMorePages = false;
        }
        drawnPages = [];
        syncLucky();
        renderGrid();
        updateStatus(`Forgot the ${modelCount(forgot)} drawn so far, and their pages: they can be drawn again.`);
    } catch (e) {
        console.error('[CivitaiBrowser] Start over error:', e);
        updateStatus(`Error: ${e.message}`);
    }
}

// Update status
function updateStatus(message) {
    const status = document.getElementById('cb_status');
    if (status) status.textContent = message;
}

// Search with the prompt or size filter, rendering models as they are found.
// Checking models costs API calls, and a narrow size range can take several
// searches, so a page can take a while to fill - showing each one as it
// qualifies beats staring at a spinner.
async function searchModelsStreaming(page, cursor) {
    // Which images are safe depends on the NSFW prompt words too.
    if (activeStream) activeStream.abort();
    const controller = new AbortController();
    activeStream = controller;

    const filters = getFilters();
    const onlyPaid = searchPaid === 'only';
    const params = new URLSearchParams();
    Object.entries({ ...filters, cursor: cursor })
        .forEach(([k, v]) => {
            // Sent either way: the endpoint assumes the prompt filter unless told.
            if (k === 'require_prompt') {
                params.append(k, v ? 'true' : 'false');
                return;
            }
            if (v !== undefined && v !== null && v !== '' && v !== false) {
                params.append(k, v);
            }
        });

    currentModels = [];
    currentPage = page;
    isStreaming = true;
    renderGrid();
    closeDetails();
    updateStatus(filteringMessage());

    let finished = false;

    try {
        const response = await fetch(
            '/model-manager/civitai/models/stream?' + params.toString(),
            { signal: controller.signal }
        );
        if (!response.ok) throw new Error('HTTP ' + response.status);

        await readEvents(response, (evt) => {
            if (evt.type === 'meta') {
                if (evt.cardWidth && evt.cardHeight) {
                    cardSize.apply(evt.cardWidth, evt.cardHeight);
                }
                pageSize = evt.pageSize || pageSize;
            } else if (evt.type === 'model') {
                if (onlyPaid) markPaidCard(evt.model);
                currentModels.push(evt.model);
                renderGrid();
                updateStatus(`Found ${currentModels.length} of ${pageSize}...`);
            } else if (evt.type === 'progress') {
                // Every model looked at was taken or passed over by one filter.
                const seen = evt.found + (evt.dropped || 0) + (evt.unsafe || 0) + (evt.failed || 0)
                    + (evt.rejected || 0) + (evt.in_library || 0) + (evt.paid || 0) + (evt.on_site || 0);
                const passed = [evt.in_library ? `${evt.in_library} in your library` : '',
                                evt.paid ? paidPassedOver(evt.paid) : '',
                                evt.on_site ? `${evt.on_site} on-site only` : '',
                                evt.unsafe ? `${evt.unsafe} with NSFW images` : '',
                                evt.dropped ? `${evt.dropped} without usable prompts` : '',
                                evt.rejected ? `${evt.rejected} outside the size range` : '',
                                evt.failed ? `${evt.failed} could not be checked` : '']
                    .filter(Boolean).join(', ');
                updateStatus(`Looked through ${seen} models, found ${evt.found} of ${pageSize}`
                    + (passed ? ` (${passed})` : ''));
            } else if (evt.type === 'done') {
                finished = true;
                if (evt.nextCursor) {
                    cursors[page] = evt.nextCursor;
                    hasMorePages = true;
                } else {
                    hasMorePages = false;
                }

                const stats = evt.filterStats || {};
                const status = `Showing ${currentModels.length} models (page ${page})`
                    + describeFilterStats(stats);
                isStreaming = false;
                renderGrid();
                askOnSite(cardVersions());
                updateStatus(status);
            } else if (evt.type === 'error') {
                throw new Error(evt.error);
            }
        });
    } catch (e) {
        if (e.name === 'AbortError') return;        // superseded by a newer search
        console.error('[CivitaiBrowser] Stream error:', e);
        updateStatus(`Error: ${e.message}`);
    } finally {
        // Superseded by a draw: the grid is that one's.
        const latest = activeStream === controller;
        if (latest) activeStream = null;
        if (!finished && latest) {
            // stream cut short - show whatever arrived rather than nothing
            isStreaming = false;
            renderGrid();
        }
    }
}

/** What a draw is doing, on the status line: it can take a dozen requests, at 0.5 a second without an API key. */
function describeDrawProgress(evt) {
    if (evt.listing) return `Few models match: listing all of them to draw from (${evt.listing.toLocaleString()} so far)...`;
    if (!evt.asked) return 'Drawing models at random...';
    return `Drawing models at random: asked Civitai about ${evt.asked.toLocaleString()} ids, `
        + `found ${Math.min(evt.found, pageSize)} of ${pageSize}...`;
}

/** What a draw came back with, and what it cost. */
function describeDraw(count, draw) {
    if (draw.listed && !draw.matches) {
        return draw.left_out_matches
            ? `All ${modelCount(draw.left_out_matches)} these filters match are left out: seen before, or in `
              + 'your library. Start over to draw them again.'
            : 'No models match these filters.';
    }
    let text;
    if (draw.listed && count >= draw.matches) {
        text = `All ${count.toLocaleString()} models these filters match, in random order`;
    } else if (draw.listed) {
        text = `Drew ${count} models at random from all ${draw.matches.toLocaleString()} these filters match`;
    } else {
        text = `Drew ${count} models at random`
            + (draw.matches ? ` from about ${draw.matches.toLocaleString()} that match` : '')
            + ` - ${draw.asked.toLocaleString()} ids asked in ${draw.requests} `
            + `request${draw.requests === 1 ? '' : 's'}`;
    }
    const leftOut = [draw.shown_before ? `${draw.shown_before.toLocaleString()} seen before` : '',
                     draw.in_library ? `${draw.in_library.toLocaleString()} in your library` : ''].filter(Boolean);
    if (leftOut.length) text += `. Left out: ${leftOut.join(', ')}`;
    if (draw.rate_limited) {
        text += '. Civitai is limiting requests, so the draw stopped early; wait a moment, then press Draw again.';
    } else if (draw.stopped) {
        text += `. Stopped after ${draw.requests} requests; press Draw to try again.`;
    }
    return text;
}

/** Civitai's own filters, and nothing a draw cannot use. */
function drawFilters() {
    const { types, checkpoint_type, base_models, nsfw, tag, period } = getFilters();
    return { types, checkpoint_type, base_models, nsfw, tag, period };
}

/**
 * Draw a page of models at random (I'm feeling lucky), streamed: the status
 * line follows the draw, and the page comes at the end, shuffled. Another
 * Draw or a Search supersedes it.
 */
async function drawModels() {
    if (activeStream) activeStream.abort();
    const controller = new AbortController();
    activeStream = controller;

    resultsBy = askedBy();
    const filters = drawFilters();
    const under = JSON.stringify(filters);
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== '' && v !== false) params.append(k, v);
    });

    // A draw that brings no page goes back to the drawn page it was pressed on,
    // else the last one - or leaves the models of a search that landed over it.
    // Pages of other filters are not put back: changing those cleared them.
    const before = (under === pagesUnder && drawnPages[(shownDraw() || drawnPages.length) - 1]) || [];
    const goBack = () => {
        if (!currentModels.length) currentModels = before;
        // Ticks made on it are of its own filters, not of this draw's. A search
        // that called the draw off has said which are its own.
        if (!controller.signal.aborted) drawnUnder = shownDraw() ? pagesUnder : null;
        isStreaming = false;
        renderGrid();
        refreshOwnership();          // of the page put back, as showDraw's
    };
    currentModels = [];
    currentPage = 1;
    opensOn = new Map();
    pageRequest++;                   // newer than any lookup still waiting
    // Civitai has no cursor for a draw: its page strip is drawnPages'.
    cursors = [""];
    hasMorePages = false;
    isStreaming = true;
    renderGrid();
    closeDetails();
    updateStatus('Drawing models at random...');

    let finished = false;
    try {
        const response = await fetch('/model-manager/civitai/models/random?' + params.toString(),
                                     { signal: controller.signal });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        await readEvents(response, (evt) => {
            if (evt.type === 'meta') {
                if (evt.cardWidth && evt.cardHeight) cardSize.apply(evt.cardWidth, evt.cardHeight);
                pageSize = evt.pageSize || pageSize;
            } else if (evt.type === 'progress') {
                updateStatus(describeDrawProgress(evt));
            } else if (evt.type === 'done') {
                finished = true;
                const models = evt.models || [];
                if (typeof evt.draw?.shown_total === 'number') shownTotal = evt.draw.shown_total;
                if (models.length) {
                    if (under !== pagesUnder) drawnPages = [];
                    pagesUnder = under;
                    drawnPages.push(models);
                    currentModels = models;
                    isStreaming = false;
                    renderGrid();
                    askOnSite(cardVersions());
                } else {
                    goBack();
                }
                syncLucky();
                updateStatus(describeDraw(models.length, evt.draw || {}));
            } else if (evt.type === 'error') {
                throw new Error(evt.error);
            }
        });
    } catch (e) {
        if (e.name === 'AbortError') return;        // superseded by another draw or a search
        console.error('[CivitaiBrowser] Draw error:', e);
        updateStatus(`Error: ${e.message}`);
    } finally {
        // Superseded by a newer draw or a streamed search: the grid is that one's.
        const latest = activeStream === controller;
        if (latest) activeStream = null;
        if (!finished && latest) goBack();
    }
}

/** Go back to a page drawn before, or on to one after it (#275): as it was drawn, nothing asked of Civitai. */
function showDraw(number) {
    const models = drawnPages[number - 1];
    if (!models || models === currentModels) return;
    currentModels = models;
    renderGrid();
    closeDetails();
    updateStatus(`Showing ${modelCount(models.length)} (draw ${number} of ${drawnPages.length})`);
    refreshOwnership();              // what came to the library, or left it, since the page was drawn
}

// Search models using cursor-based pagination
/**
 * The model, and optionally the version, a targeted query names - or null
 * for an ordinary search.
 *
 * The Model Manager's search takes model:123 / version:456 / hash:ABC, and
 * its "Show in Civitai Browser" button sends "model:123 version:456" here -
 * the version it was showing - so the two tabs read the same syntax. The
 * model is fetched by id; the version picks which of its versions is shown.
 */
function targetedLookup(query) {
    const match = /^\s*model:\s*(\d+)(?:\s+version:\s*(\d+))?\s*$/i.exec(query || '');
    return match ? { modelId: Number(match[1]), versionId: match[2] ? Number(match[2]) : null } : null;
}

/**
 * Show one model, asked for by id rather than searched for.
 *
 * Civitai's search has no way to ask for a known model, so this goes to the
 * model endpoint instead. The result is a page of exactly one, with no
 * cursors - paging past it would be meaningless.
 */
async function showModelById(modelId, versionId = null) {
    // Which images are safe depends on the NSFW prompt words too.
    isLoading = true;
    const by = resultsBy;
    updateStatus(`Loading model ${modelId}...`);
    try {
        const data = await apiCall({ endpoint: `/model-manager/civitai/models/${modelId}` });
        if (resultsBy !== by) return;    // a draw under other filters came since: the page is its
        if (!data.success || !data.model) {
            currentModels = [];
            opensOn = new Map();
            renderGrid();
            closeDetails();
            updateStatus(data.error === 'Model not found'
                ? `Civitai has no model ${modelId}. It may have been taken down.`
                : `Could not load model ${modelId}: ${data.error || 'unknown error'}`);
            return;
        }

        currentModels = [data.model];
        currentPage = 1;
        cursors = [""];
        hasMorePages = false;
        renderGrid();
        askOnSite(cardVersions());
        // Versions get deleted on Civitai; the model is still worth showing.
        const versionIndex = versionId === null ? firstIndex(data.model)
            : (data.model.modelVersions || []).findIndex(v => v.id === versionId);
        // The version it opened on is the card's too: Download selected
        // took the newest (#456).
        opensOn = new Map(versionId !== null && versionIndex >= 0 ? [[data.model.id, versionId]] : []);
        updateStatus(versionIndex >= 0
            ? `Showing model ${modelId}`
            : `Version ${versionId} is no longer on Civitai; showing the newest`);
        openModel(0, versionIndex >= 0 ? versionIndex : firstIndex(data.model));
    } catch (e) {
        console.error('[CivitaiBrowser] Targeted lookup failed:', e);
        updateStatus(`Could not load model ${modelId}: ${e.message}`);
    } finally {
        loadEnded();
    }
}

/**
 * The model: and version: lists a search box holds (#456) - those keys alone,
 * each with one id or a comma-separated list, in any order, a key again
 * adding to its list, spaces allowed around a comma or after a colon - or
 * null. targetedLookup's two shapes are read first, and keep their own path.
 */
function listLookup(query) {
    const text = String(query || '').trim().replace(/\s*,\s*/g, ',').replace(/:\s+/g, ':');
    if (!text) return null;
    const lists = { model: [], version: [] };
    for (const word of text.split(/\s+/)) {
        const match = /^(model|version):(\d+(?:,\d+)*)$/i.exec(word);
        if (!match) return null;
        lists[match[1].toLowerCase()].push(...match[2].split(','));
    }
    return { models: lists.model, versions: lists.version };
}

/** "model 5", "versions 7, 8": the ids of one answer's list, the first ten named. */
function namedIds({ models = [], versions = [] }) {
    const part = (word, ids) => {
        if (!ids.length) return '';
        const shown = ids.slice(0, 10).join(', ');
        return `${word}${ids.length > 1 ? 's' : ''} ${shown}${ids.length > 10 ? ` and ${ids.length - 10} more` : ''}`;
    };
    return [part('model', models), part('version', versions)].filter(Boolean).join(' or ');
}

/**
 * Under Only: the model's first Paid or Early Access version in Civitai's
 * order, as the server's annotation marks them, the same paid_access_info
 * its Only asks - set on the model as its card's.
 */
function markPaidCard(model) {
    const version = (model?.modelVersions || []).find((v) => isPaid(v));
    if (version) model[PAID_CARD] = version.id;
}

/** The index of the version an Only search set its card on, or -1. */
function paidCardIndex(model) {
    const versionId = model?.[PAID_CARD];
    return versionId === undefined ? -1 : (model.modelVersions || []).findIndex((v) => v.id === versionId);
}

/**
 * The model's versions as places in modelVersions, newest published first
 * (#463): the order the server stamped (mm_version_order, newest_first), any
 * version it does not name after the rest, in Civitai's order. Without a
 * stamp - a server not restarted since the update - Civitai's order.
 */
function versionOrder(model) {
    const versions = model?.modelVersions || [];
    const places = (Array.isArray(model?.mm_version_order) ? model.mm_version_order : [])
        .map((id) => versions.findIndex((v) => v.id === id)).filter((place) => place >= 0);
    return [...new Set(places), ...versions.map((_, place) => place).filter((place) => !places.includes(place))];
}

/** The model's first version: the newest published (#463), or 0 with no version or no stamp. */
function firstIndex(model) {
    return versionOrder(model)[0] ?? 0;
}

/**
 * The version a card opens on: the paid one an Only search set it on, else
 * the one its lookup named, else its first - the newest published
 * (firstIndex). -1: named, and no longer listed.
 */
function namedVersionIndex(model) {
    const paid = paidCardIndex(model);
    if (paid >= 0) return paid;
    const versionId = opensOn.get(model?.id);
    return versionId === undefined ? firstIndex(model)
        : (model.modelVersions || []).findIndex((v) => v.id === versionId);
}

/** namedVersionIndex, a version named and no longer listed taken as the first: the newest. */
function openIndex(model) {
    const index = namedVersionIndex(model);
    return index >= 0 ? index : firstIndex(model);
}

/** The version a card stands for: the paid one under Only, the one its lookup named, where Civitai still lists it, else its first - the newest published (firstIndex). */
function cardVersion(model) {
    return (model?.modelVersions || [])[openIndex(model)];
}

/**
 * The version a card draws: under Only the paid one it stands for, else its
 * first, the newest published (firstIndex) - a version: list's card draws
 * that and opens on the one named.
 */
function drawnVersion(model) {
    const paid = paidCardIndex(model);
    return (model?.modelVersions || [])[paid >= 0 ? paid : firstIndex(model)];
}

/** A lookup that failed: no cards from before, whose versions it has already forgotten, as a single lookup's failure. */
function showNoModels() {
    currentModels = [];
    renderGrid();
    closeDetails();
}

/**
 * Show the models a list of ids names (#456), fetched whole by the server
 * (/model-manager/civitai/models/by-id): one page, no paging; one model
 * found opens, on the version named. The status line says what the server
 * waits on as it goes, then what came back and which ids found nothing.
 */
async function showModelsByIds(models, versions) {
    isLoading = true;
    opensOn = new Map();
    const request = ++pageRequest;
    const current = () => request === pageRequest;
    const status = statusSayer((text) => { if (current()) updateStatus(text); });
    updateStatus('Looking up on Civitai...');
    try {
        const data = await apiCallTelling({
            endpoint: '/model-manager/civitai/models/by-id',
            form: { models: models.join(','), versions: versions.join(',') },
            onStatus: status.say,
        });
        status.done();
        if (!current()) return;
        if (!data.success) {
            showNoModels();
            updateStatus(`Could not look these up on Civitai: ${data.error || 'unknown error'}`);
            return;
        }
        currentModels = data.models || [];
        currentPage = 1;
        cursors = [""];
        hasMorePages = false;
        opensOn = new Map(Object.entries(data.opens || {}).map(([model, version]) => [Number(model), version]));
        renderGrid();
        askOnSite(cardVersions());

        const said = [`Showing ${modelCount(currentModels.length)}.`];
        const missing = namedIds(data.missing || {});
        if (missing) said.push(`Civitai has no ${missing}.`);
        const unasked = namedIds(data.unasked || {});
        if (unasked) said.push(`Could not ask Civitai about ${unasked}; search again to try again.`);
        if (currentModels.length === 1) {
            const model = currentModels[0];
            const index = namedVersionIndex(model);
            if (index < 0) {
                said.push(`Version ${opensOn.get(model.id)} is no longer among model ${model.id}'s versions on Civitai; showing the newest.`);
            }
            openModel(0, index >= 0 ? index : firstIndex(model));
        } else {
            closeDetails();
        }
        updateStatus(said.join(' '));
    } catch (e) {
        console.error('[CivitaiBrowser] Lookup by id failed:', e);
        if (!current()) return;
        showNoModels();
        updateStatus(`Could not look these up on Civitai: ${e.message}`);
    } finally {
        status.done();
        loadEnded();
    }
}

async function searchModels(page = 1) {
    // Which images are safe depends on the NSFW prompt words too.
    // Ensure page is a valid positive integer
    page = parseInt(page, 10);
    if (isNaN(page) || page < 1) {
        page = 1;
    }

    // Check if we have a cursor for this page
    const cursorIndex = page - 1;
    if (cursorIndex > 0 && !cursors[cursorIndex]) {
        console.warn('[CivitaiBrowser] No cursor for page', page, '- cannot navigate');
        return;
    }

    if (isLoading) return;
    // A draw still coming would land over this search.
    if (activeStream) activeStream.abort();
    // Cards draw with the settings' image size (#192): its answer first -
    // for every search, the saved one a page opens with included.
    await uiOptions();
    resultsBy = askedBy();

    // A targeted lookup is not a search: it names the model outright, so the
    // filters, the cursors and the prompt filter all have nothing to say.
    const targeted = targetedLookup(document.getElementById('cb_search')?.value);
    if (targeted !== null) {
        await showModelById(targeted.modelId, targeted.versionId);
        return;
    }
    // A box of model: and version: lists alone is a lookup too (#456).
    const listed = listLookup(document.getElementById('cb_search')?.value);
    if (listed !== null) {
        await showModelsByIds(listed.models, listed.versions);
        return;
    }
    opensOn = new Map();

    // A range nothing can be in would spend every search it is allowed on
    // finding that out.
    const { min_size_gb: minSize, max_size_gb: maxSize, sfw_only: sfwOnly, hide_owned: hideOwned,
            hide_on_site: hideOnSite, paid } = getFilters();
    searchPaid = paid;
    if (minSize !== '' && maxSize !== '' && minSize > maxSize) {
        updateStatus('File size: Min is larger than Max.');
        return;
    }

    // A filtered page is filled from as many models as it takes - checked one
    // by one for prompts, searched through for a size or past the library's
    // or paid models, or asked about on-site-only ones - so stream results in
    // as they are found instead of blocking on the whole page.
    if (requirePromptEnabled() || sfwOnly || minSize !== '' || maxSize !== '' || hideOwned || hideOnSite || paid) {
        isLoading = true;
        try {
            await searchModelsStreaming(page, cursors[cursorIndex] || "");
        } finally {
            loadEnded();
        }
        return;
    }

    isLoading = true;

    const filters = getFilters();
    const by = resultsBy;
    updateStatus('Searching...');

    try {
        const cursor = cursors[cursorIndex] || "";
        const params = {
            ...filters,
            cursor: cursor
        };

        const result = await apiCall({ endpoint: '/model-manager/civitai/models', params });
        if (resultsBy !== by) return;    // a draw under other filters came since: the page is its

        if (result.success) {
            // Apply card size from API response
            if (result.cardWidth && result.cardHeight) {
                cardSize.apply(result.cardWidth, result.cardHeight);
            }

            currentModels = result.models || [];
            currentPage = page;
            pageSize = result.pageSize || 20;

            // Store nextCursor for the next page
            if (result.nextCursor) {
                cursors[page] = result.nextCursor;  // cursors[page] = cursor to fetch page+1
                hasMorePages = true;
            } else {
                hasMorePages = false;
            }

            renderGrid();
            askOnSite(cardVersions());
            closeDetails();

            let status = `Showing ${currentModels.length} models (page ${currentPage})`;
            const stats = result.filterStats;
            if (stats) status += describeFilterStats(stats);
            updateStatus(status);
        } else {
            updateStatus(`Error: ${result.error}`);
        }
    } catch (e) {
        console.error('[CivitaiBrowser] Search error:', e);
        updateStatus(`Error: ${e.message}`);
    } finally {
        loadEnded();
    }
}

/**
 * The image a card shows for a version: the first of its showcase.
 *
 * With NSFW models not included, Civitai leaves only PG images in the
 * showcase, so that is safe as it comes. Nothing here depends on it staying
 * so: an image above PG-13 is passed over for the first one that is PG or
 * PG-13 - the line drawn everywhere else - and a version with none shows no
 * image rather than an unsafe one.
 */
function cardImage(version) {
    const images = version?.images || [];
    if (document.getElementById('cb_nsfw')?.checked) return images[0];
    return images.find((img) => isImageSafe(img));
}

// Render model grid
function renderGrid() {
    const strip = { goTo: 'civitaiBrowser.goToPage', prev: 'civitaiBrowser.prevPage', next: 'civitaiBrowser.nextPage' };
    const draw = shownDraw();
    let pagination = '';
    if (draw) {
        // The drawn pages, and Next on the last one draws another.
        const hasNext = draw < drawnPages.length || feelingLucky();
        if (drawnPages.length > 1 || hasNext) {
            pagination = renderGridPagination({ current: draw, last: drawnPages.length, hasNext, ...strip });
        }
    } else if (!isStreaming && (cursors.length > 1 || hasMorePages)) {
        // Civitai's page count is not known: the pages are the ones a cursor
        // leads to - so far as this search has been - and there is another
        // while Civitai hands back a cursor for it.
        pagination = renderGridPagination({ current: currentPage, last: cursors.length, hasNext: hasMorePages, ...strip });
    }
    renderSharedGrid({
        gridId: 'cb_grid',
        cards: currentModels.map((model, index) => renderCard(model, index)),
        empty: isStreaming ? filteringMessage()
            : resultsBy === null ? "Click 'Search' to browse Civitai models." : 'No models found.',
        pagination,
    });
}

/**
 * A Civitai search result as a card: what renderModelCard() is to show - the
 * version it draws (drawnVersion: the newest published, or under Only the
 * paid one). Its image is that version's, per cardImage() and so per Include
 * NSFW models, else Civitai's first version's, as a card shows when it has
 * none.
 */
function renderCard(model, index) {
    const version = drawnVersion(model);
    const image = cardImage(version) || cardImage(model.modelVersions?.[0]);
    const src = image?.url ? cardMediaUrl(image.url, image.type, cardSize.width, image.width, asUploaded().cards) : '';
    return renderModelCard({
        index,
        action: 'civitaiBrowser.openModel',
        name: model.name,
        media: { src, video: isVideoUrl({ url: src, type: image?.type }),
                 original: image?.url ? originalMediaUrl(image.url) : '',
                 play: cardVideos().play, poster: src ? videoPosterUrl(src) : '' },
        // Drawn so by the card itself: a whole redraw keeps the open
        // model's card marked.
        classes: [model.owned_locally ? 'owned' : '', model === selectedModel ? 'selected' : ''],
        overlays: [
            ...(model.owned_locally ? [{ cls: 'cb-owned-badge', text: 'Owned' }] : []),
            // Its only copy in a folder this WebUI does not load (#195).
            ...(!model.owned_locally && model.ignored_because ? [{
                cls: 'cb-ignored-badge', text: ignoredTag(model.ignored_because).label,
                title: ignoredTag(model.ignored_because).why,
            }] : []),
            // Civitai allows the version it shows only for generating on its site (#229).
            ...(onSiteOnly(version) ? [{ cls: 'cb-onsite-badge', title: ON_SITE_ONLY, text: 'On-site only' }] : []),
            // Buzz paywall on the version this card is previewing
            ...(isPaid(version) ? [{
                cls: 'cb-paid-badge', title: paidTitle(version),
                text: version.paid_access.permanent ? 'Paid' : 'Early Access',
            }] : []),
            // Selecting, a click on the card ticks it: View opens it (#280).
            ...(selecting ? [{
                cls: 'cb-view-btn', text: 'View', title: "Open this model's details",
                action: 'civitaiBrowser.viewModel', data: { index },
            }] : []),
        ],
        badges: [
            { cls: 'type-badge', text: model.type || 'Unknown', title: model.type || 'Unknown' },
            ...(version?.baseModel ? [{ cls: 'base-model', text: version.baseModel, title: version.baseModel }] : []),
            // Civitai lists a version newer than any held here (#218); on-site
            // only as this page's own marks asked it.
            ...newerVersionsBadge(model, (id) => onSiteOnly((model.modelVersions || []).find((v) => v.id === id))),
        ],
        stats: [
            // stats.rating no longer exists in the API; thumbs are what Civitai reports now.
            { html: renderThumbs(model.stats?.thumbsUpCount, model.stats?.thumbsDownCount) },
            { text: `↓ ${formatNumber(model.stats?.downloadCount || 0)}`, title: 'Downloads' },
        ],
        // Select's tick (#223), while it is on: kept by model, across pages.
        tick: selecting ? { checked: picked.has(model.id) } : null,
    });
}

function primaryFile(version) {
    return (version?.files || [])[primaryFileIndex(version)];
}

/** The file currently chosen for download - the picker's, or the primary. */
function chosenFileIndex(version) {
    const files = version?.files || [];
    if (selectedFileIndex !== null && selectedFileIndex >= 0
        && selectedFileIndex < files.length) {
        return selectedFileIndex;
    }
    return primaryFileIndex(version);
}

/** A card pressed: its details, on the version its lookup named, else its first - the newest published. */
function openCard(index) {
    return openModel(index, openIndex(currentModels[index]));
}

// Open model detail
async function openModel(index, versionIndex = 0) {
    const model = currentModels[index];
    if (!model) return;

    selectedModel = model;
    selectedVersionIndex = versionIndex;
    selectedFileIndex = null;

    // Highlight selected card
    document.querySelectorAll('#cb_grid .model-card').forEach((card, i) => {
        card.classList.toggle('selected', i === index);
    });

    renderModelDetails();
    refreshOwnership();
    askOnSite(model.modelVersions || []);
    // At once, before even the settings are asked: the last model's images
    // stayed up for a second or more, as if the click had done nothing.
    showImagesLoading();

    // The switches start as the settings say - not as the search does:
    // Include NSFW models and Only with usable prompts choose which models
    // are listed, and someone may list them and still not want every image.
    const defaults = await galleryDefaults();
    if (selectedModel !== model) return;   // another model was opened meanwhile
    nsfwMode = defaults.hideNsfw ? 'safe' : 'all';
    showPromptlessImages = !defaults.hidePromptless;
    loadImagesFromVersion();
}

// Close details
function closeDetails() {
    const details = document.getElementById('cb_details');
    const images = document.getElementById('cb_images');
    if (details) details.style.display = 'none';
    if (images) images.style.display = 'none';

    document.querySelectorAll('#cb_grid .model-card.selected').forEach(card => {
        card.classList.remove('selected');
    });

    selectedModel = null;
    selectedVersionIndex = 0;
    selectedFileIndex = null;
    imageGallery.images = [];
    imageGallery.pages = [];
    imageCounts = null;
    nextImagesCursor = null;
}

// Get current selected version
function getSelectedVersion() {
    return selectedModel?.modelVersions?.[selectedVersionIndex];
}

// Render version selector pills (like Model Manager), newest published
// first (#463); each keeps its place in modelVersions as its index.
function renderVersionSelector() {
    const versions = selectedModel?.modelVersions || [];
    if (versions.length <= 1) return '';

    const pills = versionOrder(selectedModel).map((index) => {
        const version = versions[index];
        const activeClass = index === selectedVersionIndex ? 'active' : '';
        const ownedClass = version.owned_locally ? 'owned' : '';
        const paidClass = isPaid(version) ? 'paid' : '';
        const versionName = version.name || `v${index + 1}`;
        const ignored = !version.owned_locally && version.ignored_because ? ignoredTag(version.ignored_because) : null;
        const onSite = onSiteOnly(version);
        const ownedIndicator = version.owned_locally ? ' ✓' : ignored ? ' \u2298'
            : onSite ? ' \u2601\uFE0E' : (isPaid(version) ? ' ⬥' : '');
        const paidNote = paidAccessLabel(version);
        const tooltip = `${versionName}\nBase: ${version.baseModel || 'Unknown'}`
            + `${version.owned_locally ? '\n(Owned)' : ''}`
            + `${ignored ? `\n(${ignored.label}: ${version.ignored_because} replaces its folder)` : ''}`
            + `${onSite ? `\nOn-site only: ${ON_SITE_ONLY.charAt(0).toLowerCase()}${ON_SITE_ONLY.slice(1)}` : ''}`
            + `${paidNote ? '\n' + paidNote : ''}`;

        return `<button class="mm-version-pill ${activeClass} ${ownedClass} ${paidClass}${onSite ? ' onsite' : ''}"
                       data-action="civitaiBrowser.selectVersion" data-index="${index}"
                       title="${escapeHtml(tooltip)}">${escapeHtml(versionName)}${ownedIndicator}</button>`;
    }).join('');

    return `
        <div class="detail-section mm-version-selector">
            <h4>Versions (${versions.length})</h4>
            <div class="mm-version-pills">
                ${pills}
            </div>
        </div>
    `;
}

/**
 * Whether the chosen file is held here (#189): by its Civitai id, so a
 * version's fp16 held is not its fp32. The server judges a held file whose
 * id is not known by its bytes, file by file (#460: `owned_files_judged`);
 * an older server does not, and then a version held with no id known holds,
 * as far as can be told, every file.
 */
function fileHeld(version, file) {
    const files = version?.owned_files || [];
    if (files.includes(file?.id) || (version?.owned_locally && !files.length && !version?.owned_files_judged)) {
        return { owned: true };
    }
    return { owned: false, ownedOther: Boolean(version?.owned_locally),
             ignoredBecause: version?.owned_locally ? null : version?.ignored_because || null };
}

/** View on Civitai and the Download controls, for the chosen file. */
function detailActions(model, version, fileIndex) {
    const file = (version?.files || [])[fileIndex];
    return `<button type="button" class="mm-btn secondary" data-open-url="https://civitai.com/models/${safeId(model.id)}?modelVersionId=${safeId(version?.id)}">View on Civitai</button>
                ${renderDownloadControls({ controls: DOWNLOAD_CONTROLS, modelId: model.id, version, fileIndex,
                                           ...fileHeld(version, file) })}`;
}

// Render model details panel (like Model Manager)
function renderModelDetails() {
    const container = document.getElementById('cb_details');
    if (!container || !selectedModel) return;

    const model = selectedModel;
    const versions = model.modelVersions || [];
    const version = getSelectedVersion() || versions[0];
    const versionFiles = version?.files || [];
    const fileIndex = chosenFileIndex(version);
    const file = versionFiles[fileIndex];

    // Version selector pills
    const versionSelectorHtml = renderVersionSelector();

    // Trained words / Trigger words
    const trainedWords = version?.trainedWords && version.trainedWords.length > 0
        ? `<div class="detail-section">
             <h4>Trigger Words</h4>
             <div class="trigger-words">
               ${version.trainedWords.map(w => `<span class="trigger-word" data-copy="${escapeHtml(w)}" title="Click to copy">${escapeHtml(w)}</span>`).join('')}
             </div>
           </div>`
        : '';

    // Tags
    const tags = model.tags && model.tags.length > 0
        ? `<div class="detail-section">
             <h4>Tags</h4>
             <div class="tag-list">
               ${model.tags.map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
             </div>
           </div>`
        : '';

    // Description (with collapsible)
    const description = model.description || '';
    const descriptionHtml = description
        ? `<div class="detail-section">
             <h4>Description</h4>
             <div class="mm-description collapsed" id="cb_description_content">${sanitizeHtml(description)}</div>
             <button class="mm-description-toggle" id="cb_description_toggle" data-action="civitaiBrowser.toggleDescription">
                 Show more
             </button>
           </div>`
        : '';

    // File info
    const fileSize = file?.sizeKB ? formatFileSize(file.sizeKB * 1024) : 'Unknown';
    const fileName = file?.name || 'Unknown';

    // Stats
    const stats = model.stats || {};

    const paidLabel = paidAccessLabel(version);

    // Only offer the jump for models the Model Manager lists - the other
    // WebUI's files too, which are not held here (#188).
    // Lives on the header row so it stays reachable while scrolling the
    // details panel, rather than only at the very bottom. Its Civitai images
    // beside it (#501): the Civitai Images tab shows those of the same models.
    const showInManagerBtn = (model.listed_locally ?? model.owned_locally)
        ? `<div class="mm-show-in"><button class="mm-btn secondary mm-btn-small header-action" data-action="civitaiBrowser.showInModelManager"${dataAttributes({ modelId: safeId(model.id) })}${linkTo('modelManager', 'Open this model in the Model Manager tab')}>Show in Model Manager</button>
                <button class="mm-btn secondary mm-btn-small header-action" data-action="civitaiBrowser.showInCivitaiImages"${dataAttributes({ modelId: safeId(model.id) })}${linkTo('gallery', 'Show the Civitai images stored for this model, every version, in the Civitai Images tab')}>Show in Civitai Images</button></div>`
        : '';

    container.innerHTML = `
        <div class="model-details-content">
            <div class="detail-header">
                <h3>${escapeHtml(model.name)}</h3>
                ${showInManagerBtn}
                <button class="close-details" data-action="civitaiBrowser.closeDetails">×</button>
            </div>

            ${versionSelectorHtml}

            <div class="detail-section">
                <h4>Information</h4>
                <table class="detail-table">
                    <tr><td>Model ID</td><td>${safeId(model.id) ?? 'Unknown'}</td></tr>
                    <tr><td>Version ID</td><td>${safeId(version?.id) ?? 'Unknown'}</td></tr>
                    <tr><td>Version Name</td><td>${escapeHtml(version?.name || 'Unknown')}</td></tr>
                    <tr><td>Type</td><td>${escapeHtml(model.type || 'Unknown')}</td></tr>
                    <tr><td>Base Model</td><td>${escapeHtml(version?.baseModel || 'Unknown')}</td></tr>
                    <tr><td>Creator</td><td>${escapeHtml(model.creator?.username || 'Unknown')}</td></tr>
                    ${paidLabel ? `<tr><td>Access</td><td class="cb-paid-cell" title="${escapeHtml(paidTitle(version))}">${
                        escapeHtml(paidLabel)}</td></tr>` : ''}
                    <tr><td>Published</td><td>${version?.publishedAt ? formatDate(version.publishedAt) : 'Unknown'}</td></tr>
                    <tr><td>Updated</td><td>${version?.updatedAt ? formatDate(version.updatedAt) : 'Unknown'}</td></tr>
                    ${statsRows({ rating: stats.rating, up: stats.thumbsUpCount, down: stats.thumbsDownCount,
                                  downloads: stats.downloadCount || 0 })}
                    ${stats.favoriteCount !== undefined ? `<tr><td>Favorites</td><td>${formatNumber(stats.favoriteCount)}</td></tr>` : ''}
                    <tr><td>Comments</td><td>${formatNumber(stats.commentCount || 0)}</td></tr>
                    ${licenceRows({ commercial: model.allowCommercialUse, derivatives: model.allowDerivatives,
                                    differentLicense: model.allowDifferentLicense })}
                    <tr><td>File</td><td id="cb_file_name">${escapeHtml(fileName)}</td></tr>
                    <tr><td>File Size</td><td id="cb_file_size">${fileSize}</td></tr>
                    <tr><td>Images</td><td id="cb_images_count">${imageCounts ? imageCounts.total : '...'}</td></tr>
                </table>
            </div>

            ${trainedWords}
            ${tags}
            ${descriptionHtml}

            <div class="detail-section detail-actions" id="cb_detail_actions">
                ${detailActions(model, version, fileIndex)}
            </div>
        </div>
    `;

    container.style.display = 'block';

    // Check if description needs toggle
    tabScope.later(() => {
        const content = document.getElementById('cb_description_content');
        const toggle = document.getElementById('cb_description_toggle');
        if (content && toggle) {
            if (content.scrollHeight <= 100) {
                toggle.style.display = 'none';
                content.classList.remove('collapsed');
            }
        }
    }, 0);
}

// Toggle description expand/collapse
function toggleDescription() {
    const content = document.getElementById('cb_description_content');
    const toggle = document.getElementById('cb_description_toggle');
    if (content && toggle) {
        const isCollapsed = content.classList.contains('collapsed');
        if (isCollapsed) {
            content.classList.remove('collapsed');
            toggle.textContent = 'Show less';
        } else {
            content.classList.add('collapsed');
            toggle.textContent = 'Show more';
        }
    }
}

// Select version
/**
 * Point the download at a different file of the current version.
 *
 * Updates the two rows and the button in place rather than re-rendering
 * the panel, which would scroll the reader back to the top.
 */
function selectFile(fileIndex) {
    const index = parseInt(fileIndex, 10);
    const version = getSelectedVersion();
    const file = (version?.files || [])[index];
    if (!file) return;

    selectedFileIndex = index;
    showChosenFile(DOWNLOAD_CONTROLS, selectedModel?.id, version, file);
    // Held or not is the file's (#189): Already Owned for one, Download for another.
    const actions = document.getElementById('cb_detail_actions');
    if (actions && selectedModel) actions.innerHTML = detailActions(selectedModel, version, index);
}

function selectVersion(versionIndex) {
    if (versionIndex === selectedVersionIndex) return;
    selectedVersionIndex = versionIndex;
    selectedFileIndex = null;  // a different version has different files

    // Update pills UI: this tab's alone, each by its place in modelVersions -
    // drawn newest first, a pill's place on the page is not its index (#463).
    document.querySelectorAll('#cb_details .mm-version-pill').forEach((pill) => {
        pill.classList.toggle('active', Number(pill.dataset.index) === selectedVersionIndex);
    });

    // Update version-specific info
    renderModelDetails();
    loadImagesFromVersion();
}

/**
 * Fetch page `number` of the selected version's gallery from Civitai, through
 * the two switches: page 1 from the start, any other from where the last
 * one ended.
 *
 * @returns {Promise<object|null>} the answer, or null if a newer fetch or
 *     another version has taken over since
 */
async function fetchImagesPage(number) {
    const version = getSelectedVersion();
    if (!version?.id) return null;
    const request = ++imagesRequest;
    // What it waits on, where its loading shows: page 1's over the gallery -
    // a model opened, a switch changed - Load More's under its button (#132).
    const status = statusSayer((text) => {
        if (request !== imagesRequest) return;
        if (number > 1) imageGallery.say(text);
        else sayGalleryLoading('cb_images', text);
    });
    try {
        const result = await apiCallTelling({
            endpoint: `/model-manager/civitai/versions/${version.id}/images`,
            params: {
                page: number, cursor: number > 1 ? (nextImagesCursor || '') : '',
                nsfw_images: nsfwMode,
                hide_promptless_images: !showPromptlessImages,
            },
            onStatus: status.say,
        });
        if (request !== imagesRequest || getSelectedVersion() !== version) return null;
        return result;
    } finally {
        status.done();
    }
}

/** Every loaded page's counts added up: what the banner states. */
function addUpPages() {
    const keys = ['count', 'shown', 'hidden_nsfw', 'hidden_safe', 'hidden_promptless', 'hidden_both', 'nsfw_count',
                  'safe_count', 'promptless_count', 'promptless_total', 'hidden_mine'];
    const sums = Object.fromEntries(keys.map((key) =>
        [key, imageGallery.pages.reduce((sum, page) => sum + (page[key] || 0), 0)]));
    return { total: sums.count, filtered: sums.shown, hidden_nsfw: sums.hidden_nsfw, hidden_safe: sums.hidden_safe,
             hidden_promptless: sums.hidden_promptless, hidden_both: sums.hidden_both,
             nsfw_count: sums.nsfw_count, safe_count: sums.safe_count,
             // The images you hid (#440): loaded, in no switch's number, said once.
             hidden_mine: sums.hidden_mine,
             // Only when every page says it: a page without it would make it short.
             promptless_total: imageGallery.pages.every((page) => typeof page.promptless_total === 'number')
                 ? sums.promptless_total : undefined,
             promptless_count: sums.promptless_count };
}

/** Take a page's answer: the page itself, and the banner's totals again. */
function takeImagesPage(result, { append }) {
    nextImagesCursor = result.next_cursor || null;
    const taken = imageGallery.take(result, { append });
    imageCounts = addUpPages();
    return taken;
}

// While a model's images load: a bar, from the moment it starts
// (showGalleryLoading, dimGalleryWhileLoading in gallery.mjs).
const showImagesLoading = () => showGalleryLoading('cb_images');
const dimImagesWhileLoading = (on) => dimGalleryWhileLoading('cb_images', on);

// Load images from API (with full metadata)
async function loadImagesFromVersion() {
    // Which images are safe depends on the NSFW prompt words too.
    const version = getSelectedVersion();
    imageGallery.images = [];
    imageGallery.pages = [];
    imageCounts = null;
    nextImagesCursor = null;
    imageGallery.error = '';
    if (!version?.id) {
        renderImages();
        return;
    }
    isLoadingImages = true;

    const container = document.getElementById('cb_images');
    showImagesLoading();

    try {
        const result = await fetchImagesPage(1);
        if (!result) return;
        if (result.success) {
            takeImagesPage(result, { append: false });
            renderImages();
        } else if (container) {
            container.innerHTML = `<div class="mm-images-error">Error: ${escapeHtml(result.error || '')}</div>`;
        }
    } catch (e) {
        console.error('[CivitaiBrowser] Load images error:', e);
        if (container) {
            container.innerHTML = `<div class="mm-images-error">Error loading images</div>`;
        }
    } finally {
        isLoadingImages = false;
    }
}

// Load More: the next page, added to the end of the list.
function loadMoreImages() {
    return imageGallery.more(async (number) => {
        const result = await fetchImagesPage(number);
        if (!result) return;
        if (!result.success) {
            imageGallery.error = `Page ${number} could not be loaded: ${result.error || 'no answer'}`;
            return;
        }
        const { page, images } = takeImagesPage(result, { append: true });
        imageGallery.append(page, images);
    });
}

// Update images count in the details table: every image loaded, filtered or
// not, and a "+" while Civitai has more - it does not say how many.
function updateImagesCount() {
    const countCell = document.getElementById('cb_images_count');
    if (countCell) {
        const last = imageGallery.pages[imageGallery.pages.length - 1];
        countCell.textContent = imageCounts ? `${imageCounts.total}${last?.more ? '+' : ''}` : '...';
    }
}

/**
 * The banner, built in shared/gallery.mjs as the Model Manager's is: what the
 * switches hold back over everything loaded - which adds up with what
 * matches, NSFW counted first as it filters first - and a switch for each on
 * the right. A ticked NSFW switch shows how many NSFW images it lets through,
 * among those the prompt filter lets through.
 */
function imagesBannerHtml() {
    const counts = imageCounts || {};
    return renderFilterBanner({
        matching: counts.filtered || 0,
        total: counts.total || 0,
        onScreen: imageGallery.images.length,
        word: 'loaded',
        bannerClass: 'cb-nsfw-warning',
        labelClass: 'cb-show-all-label',
        both: counts.hidden_both || 0,
        mine: counts.hidden_mine || 0,
        switches: [
            nsfwSwitch({ id: 'cb_show_all_images', mode: nsfwMode, counts,
                         action: 'civitaiBrowser.nsfwMode', noteHtml: nsfwModelNoteHtml() }),
            { id: 'cb_show_promptless_images', label: 'Show unusable prompts',
              reason: 'unusable prompt',
              showing: showPromptlessImages, hidden: counts.hidden_promptless || 0,
              count: counts.promptless_count || 0, total: counts.promptless_total,
              action: 'civitaiBrowser.showPromptless' },
        ],
    });
}

// Draw the gallery whole: when a version opens, or a switch changes.
function renderImages() {
    const container = document.getElementById('cb_images');
    if (!container) return;

    if (!imageCounts || !imageCounts.total) {
        container.innerHTML = '<div class="mm-images-empty">No images available for this version.</div>';
        container.style.display = 'block';
        updateImagesCount();
        return;
    }

    galleryWidth = galleryImageWidth(container);
    container.innerHTML = `
        <div class="mm-images-header">
            <h4>Example Images</h4>
        </div>
        ${imagesBannerHtml()}
        ${imageGallery.pagesHtml()}
    `;
    container.style.display = 'block';
    setupLazyMedia(container);
    updateImagesCount();
    learnResourceHashes(imageGallery.images);
}

/** A switch changed: the gallery again from page 1, at its first image. */
async function reloadFromFirstPage() {
    dimImagesWhileLoading(true);
    let failed = '';
    try {
        const result = await fetchImagesPage(1);
        if (result === null) return;              // a newer fetch has taken over
        if (!result.success) {
            failed = result.error || 'no answer';
        } else {
            takeImagesPage(result, { append: false });
            dimImagesWhileLoading(false);
            renderImages();
            await scrollToImagesTop('cb_images');
            return;
        }
    } catch (e) {
        console.error('[CivitaiBrowser] Load images error:', e);
        failed = e.message || String(e);
    }
    // It used to fail without a word, the switch looking ignored.
    dimImagesWhileLoading(false);
    document.getElementById('cb_images')?.insertAdjacentHTML('afterbegin',
        `<div class="mm-images-error">The images could not be loaded again: ${escapeHtml(failed)}</div>`);
}

// The NSFW switch's mode pressed (#363). The server filters, so the gallery is
// fetched again from its first page.
async function setNsfwMode(mode) {
    nsfwMode = mode;
    await reloadFromFirstPage();
}

// Show or hide this model's images without a prompt. The search's own filter
// is left as it is.
async function toggleShowPromptless(checked) {
    showPromptlessImages = checked;
    await reloadFromFirstPage();
}

// How wide the gallery draws a card's image, measured as each page is drawn.
let galleryWidth = null;

// A Civitai image's card, as both tabs draw it (shared/image_card.mjs): this
// tab's Send and Send as… - disabled for an image Civitai gave no data, as the
// Model Manager's (#458) - Show All and Resources.
const IMAGE_ACTIONS = { send: 'civitaiBrowser.sendImage', sendAs: 'civitaiBrowser.sendImageAs',
                        showAll: 'civitaiBrowser.showImageMeta', resources: 'civitaiBrowser.showResources' };
// Civitai gives an image's generation data with or without an API key
// (#459): an image it gave none says so alone.
function renderImageCard(img, index) {
    return sharedImageCard(img, index, { width: galleryWidth, actions: IMAGE_ACTIONS,
                                         sendBlocked: cannotSend(img),
                                         asUploaded: asUploaded().gallery });
}

// Show All, the same window in both tabs.
const showImageMetaAt = (index) => showImageMeta(imageGallery.images[index]);

// A card's image, or a video's ⤢, opens the viewer on the card - its file
// large, its buttons below, the panel every gallery draws beside it
// (shared/viewer.mjs, image_info.mjs, #495) - from data on it, not an inline
// handler, as every image here opens.
const browserCards = () => Array.from(document.querySelectorAll('#cb_images .model-images-list .mm-image-card'));
work.listen(document, 'click', (event) => {
    const target = event.target.closest?.('#cb_images [data-view-index]');
    if (!target) return;
    event.preventDefault();
    const index = Number(target.getAttribute('data-view-index'));
    const at = browserCards().findIndex((card) => Number(card.dataset.index) === index);
    if (at < 0) return;
    openViewer(cardSource({
        cards: browserCards,
        // The card's image, the one its Show All reads; the server's reading of its sampler.
        details: (card) => imageInfoHtml(imageGallery.images[Number(card.dataset.index)], { reading: true }),
        more: () => !!imageGallery.pages[imageGallery.pages.length - 1]?.more,
        loadMore: () => loadMoreImages(),
        videoUrl: viewerVideoUrl,
    }), at);
});



// ------------------------------------------------------------ resources
// The Model Manager's Resources, for these images too: the same dialog, the
// same lookups, the same Download into the library (resources.mjs) - so a
// LoRA an image used can be had without the model it is an example of.

/** The version this gallery shows: first among the others in its images' Resources (#479). */
const galleryVersionId = () => getSelectedVersion()?.id ?? null;

/**
 * The gallery as Send takes it (#458): the Civitai version's id and base
 * model alone. The Browser holds no library file for it, so nothing of the
 * gallery's own is set up - its file, type and model are the Model
 * Manager's to hand - and the image's own data decides.
 */
function sendGallery() {
    const version = getSelectedVersion();
    return version ? { id: version.id, base_model: version.baseModel || null } : null;
}

/** What an image's Resources button says, or '' for none. */
function resourceButtonLabel(img) {
    const meta = img.meta || {};
    if (!(meta.civitaiResources || []).length && !(meta.resources || []).length) return '';
    return resourcesLabel(img);
}

/** Relabel the gallery's Resources buttons from what is known now. */
function updateResourceButtons() {
    document.querySelectorAll('#cb_images [data-resources-index]').forEach((button) => {
        const img = imageGallery.images[Number(button.dataset.resourcesIndex)];
        const label = img ? resourceButtonLabel(img) : '';
        if (label) button.textContent = label;
        else button.remove();
    });
}
work.listen(window, 'mm-resource-hashes', updateResourceButtons);

/**
 * Send to txt2img, or Send as… (`choose`), for one of the gallery's images
 * (#458): `live`, its record fetched by the server, the gallery as its
 * Civitai version alone - the Model Manager's Send, as Send's shared code
 * runs it.
 */
function sendImage(index, { choose = false } = {}) {
    const img = imageGallery.images[index];
    if (!img) return undefined;
    previousPlace.remember(`#cb_images .mm-image-card[data-index="${Number(index)}"]`);
    return sendGalleryImage({ img, model: null, version: sendGallery(), live: true, choose });
}

function showResources(index) {
    const img = imageGallery.images[index];
    // With Send's line, as every gallery's (#458): its image never stored, `live`.
    if (img) {
        showImageResources(img, galleryVersionId(), {
            send: gallerySendLine({ img, model: null, version: sendGallery(), live: true }),
            leaving: () => previousPlace.remember(`#cb_images .mm-image-card[data-index="${Number(index)}"]`),
        });
    }
}

// Start download. The list and its panel are shared with the Model
// Manager: see downloads() in shared/downloads.mjs.
async function startDownload(modelId, versionId, fileId, file = {}) {
    try {
        updateStatus('Starting download...');
        const result = await downloads().start(modelId, versionId, fileId, file);
        if (result.success && result.already_installed) {
            // Arrived since the button was drawn - in the other WebUI, say:
            // nothing is queued (#276), and the button learns it is held.
            updateStatus('Already in your library');
            refreshOwnership();
        } else if (result.success) {
            updateStatus(`Download started: ${result.progress?.file_name || 'Unknown'}`);
        } else {
            updateStatus(`Download error: ${result.error}`);
        }
    } catch (e) {
        console.error('[CivitaiBrowser] Download error:', e);
        updateStatus(`Download error: ${e.message}`);
    }
}

work.run((scope) => {
    scope.onStop(downloads().addPanel('cb'));
    scope.onStop(downloads().onComplete(() => refreshOwnership()));
});

// What the library holds, asked again (#190). A search's answer is kept, and
// the library changes under it - a delete here or by hand, a download here
// or in the other WebUI - so the page asks when its tab shows, a model is
// opened and a download is done: one request for the models on the page.
// Not a search again, which would close the details panel being read; and
// redrawn only where an answer changed. A download used to mark its version
// owned by the page's own guess, and nothing ever unmarked one.
let ownershipAsked = 0;
async function refreshOwnership() {
    const models = currentModels.filter((m) => m?.id);
    if (!models.length) return;
    const asked = ++ownershipAsked;
    const versionIds = models.flatMap((m) => (m.modelVersions || []).map((v) => v.id)).filter(Boolean);
    let answer;
    try {
        answer = await askOwned({ model_ids: models.map((m) => m.id).join(','), version_ids: versionIds.join(',') },
                                shownFiles(models));
    } catch (e) {
        console.error('[CivitaiBrowser] Ownership error:', e);
        return;
    }
    if (asked !== ownershipAsked || !answer?.success || !answer.models) return;
    let changed = false;
    const set = (target, key, value) => {
        if (JSON.stringify(target[key]) === JSON.stringify(value)) return;
        target[key] = value;
        changed = true;
    };
    for (const model of currentModels) {
        const mine = answer.models[model?.id];
        if (!mine) continue;
        set(model, 'owned_locally', mine.owned);
        set(model, 'listed_locally', mine.listed);
        if ('ignored' in mine) set(model, 'ignored_because', mine.ignored);
        const ownedVersions = [];
        for (const version of model.modelVersions || []) {
            const theirs = answer.versions?.[version.id];
            if (!theirs) continue;
            set(version, 'owned_locally', theirs.owned);
            set(version, 'owned_files', theirs.files || []);
            if ('judged' in theirs) set(version, 'owned_files_judged', theirs.judged);
            if ('ignored' in theirs) set(version, 'ignored_because', theirs.ignored);
            if (theirs.owned) ownedVersions.push(version.id);
        }
        set(model, 'owned_versions', ownedVersions);
    }
    if (!changed) return;
    renderGrid();
    if (selectedModel) renderModelDetails();
}

// Each version's files as the page shows them, with the hashes the server
// compares a held file with no Civitai id by (#460): {version id: [[file id,
// SHA-256, BLAKE3], ...]}. Civitai names the kinds in capitals.
const hashOf = (file, kind) => {
    const hashes = file?.hashes || {};
    const key = Object.keys(hashes).find((k) => k.toLowerCase() === kind);
    return key && hashes[key] ? String(hashes[key]) : null;
};
function shownFiles(models) {
    const shown = {};
    for (const model of models) {
        for (const version of model.modelVersions || []) {
            if (!version?.id || !Array.isArray(version.files)) continue;
            shown[version.id] = version.files.map((f) => [f?.id ?? null, hashOf(f, 'sha256'), hashOf(f, 'blake3')]);
        }
    }
    return shown;
}

// Asked with the files shown, in a POST's body: a page's lists run to tens of
// KB, past what an address may hold. An older server has the GET alone, and
// refuses the POST (405): asked again with the ids, as before.
async function askOwned(params, shown) {
    const response = await fetch(apiUrl('/model-manager/civitai/owned'), {
        method: 'POST', body: new URLSearchParams({ ...params, shown: JSON.stringify(shown) }).toString(),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    if (response.status === 405) return apiCall({ endpoint: '/model-manager/civitai/owned', params });
    return response.json();
}

// Whether a version is one Civitai allows only for generating on its site
// (#229): asked of the server, which asks Civitai's lookup by hash, only with
// the setting on - each answer is large. Written on the versions asked about,
// the page's own copies: an answer that comes after a new search or draw
// marks copies no longer shown, and draws nothing. Not asked again when the
// tab shows or after a download, as Owned is: each ask costs the whole
// answer again.
const versionSha256 = (version) => {
    const files = version?.files || [];
    const sha = (file) => file?.hashes?.SHA256;
    return sha(files[primaryFileIndex(version)]) || files.map(sha).find(Boolean) || null;
};
const cardVersions = () => currentModels.map((model) => drawnVersion(model)).filter(Boolean);

/**
 * A paid version's tooltip, on the card's badge and the Access row alike: its
 * label, with Early Access's end. Its price came only from Civitai's website,
 * which the extension no longer asks (#474).
 */
const paidTitle = (version) => `${paidAccessLabel(version)}.`;

async function askOnSite(versions) {
    if (!onSiteMarks().on) return;
    const wanted = versions.filter((v) => v?.id && !('on_site_only' in v) && versionSha256(v));
    if (!wanted.length) return;
    let answer;
    try {
        answer = await apiCall({ endpoint: '/model-manager/civitai/usage', params: {
            versions: wanted.map((v) => `${v.id}:${versionSha256(v)}`).join(',') } });
    } catch (e) {
        console.error('[CivitaiBrowser] On-site check error:', e);
        return;
    }
    if (!answer?.success) return;
    let marked = false;
    for (const version of wanted) {
        const said = answer.versions?.[version.id];
        if (typeof said !== 'boolean') continue;
        version.on_site_only = said;
        marked = marked || said;
    }
    const shown = currentModels.some((model) => (model?.modelVersions || []).some((v) => wanted.includes(v)));
    if (!marked || !shown) return;
    renderGrid();
    if (selectedModel) renderModelDetails();
}

// Asked again as the tab comes into view: the WebUI runs its after-update
// callbacks once it shows (#128).
let browserShowing = false;
work.afterUpdate(() => {
    const showing = tabShowing('civitaiBrowser');
    if (showing && !browserShowing) refreshOwnership();
    browserShowing = showing;
});

// ------------------------------------------------------------------ Select
// Tick models on any page of a search, then Download selected (#223): each
// goes through the Download a press on it uses, one after another, and the
// server says what became of it - queued, already in the library (#276),
// paid with no API key, or no file. The page decides nothing about what may
// be downloaded. The bar is this tab's own, drawn with the classes the other
// tabs' bars use: what is worth one definition is its look.

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The bar Select shows: how many are ticked, Select all, Clear, and Download selected - or Stop while it runs. */
function selectBarHtml() {
    const count = picked.size;
    const busy = batch !== null;
    const press = busy
        ? `<button type="button" class="mm-btn danger" data-action="civitaiBrowser.stopSelected"
                   ${batch.stop ? 'disabled title="Stopping after the model being asked for"' : 'title="Stop after the model being asked for: the rest stay ticked"'}>${batch.stop ? 'Stopping...' : 'Stop'}</button>`
        : `<button type="button" class="mm-btn primary" data-action="civitaiBrowser.downloadSelected"
                   ${count ? 'title="Download each ticked card\'s version"' : 'disabled title="Tick models first"'}>Download selected</button>`;
    return `<span class="mm-select-count">${plural(count, 'model')} selected</span>
        <button type="button" class="mm-btn secondary" data-action="civitaiBrowser.selectAll">Select all on this page</button>
        <button type="button" class="mm-btn secondary" data-action="civitaiBrowser.selectClear"
                ${count && !busy ? '' : 'disabled'}>Clear</button>
        ${press}`;
}

function updateSelectBar() {
    const bar = document.getElementById('cb_select_bar');
    if (!bar) return;
    bar.hidden = !selecting;
    const html = selecting ? selectBarHtml() : '';
    if (bar.innerHTML !== html) bar.innerHTML = html;
}

/** The ticks drawn as they are, without drawing the grid again. */
function showTicks() {
    document.querySelectorAll('#cb_grid [data-card-pick]').forEach((box) => {
        box.checked = picked.has(currentModels[Number(box.dataset.cardPick)]?.id);
    });
    updateSelectBar();
}

function clearPicks() {
    picked.clear();
    lastPicked = -1;
    showTicks();
}

/** Select's switch: off hides the ticks, and on shows the same ones again. */
function setSelecting(on) {
    selecting = Boolean(on);
    const box = document.getElementById('cb_select');
    if (box) box.checked = selecting;
    renderGrid();
    updateSelectBar();
}

/** Tick a card or untick it - with Shift, every card from the last one ticked, as this one now is. */
function pickCard(index, on, shift) {
    const [from, to] = shift && lastPicked >= 0
        ? [Math.min(lastPicked, index), Math.max(lastPicked, index)] : [index, index];
    for (let i = from; i <= to; i++) {
        const model = currentModels[i];
        if (!model?.id) continue;
        if (on) picked.set(model.id, { model, page: shownDraw() || currentPage, index: i });
        else picked.delete(model.id);
    }
    lastPicked = index;
    showTicks();
}

function selectAllOnPage() {
    currentModels.forEach((model, index) => {
        if (model?.id) picked.set(model.id, { model, page: shownDraw() || currentPage, index });
    });
    showTicks();
}

// Selecting, a click on a card ticks it rather than opening it - caught on
// the way down, before the card's own action, as your generations and the
// Queue do. A click on the box has ticked it by then; only the card's action
// is stopped.
work.listen(document, 'click', (event) => {
    if (!selecting) return;
    // View opens the model (#280): its click goes on to its own action.
    if (event.target.closest?.('.cb-view-btn')) return;
    const card = event.target.closest?.('#cb_grid .model-card');
    const index = Number(card?.dataset.index);
    const model = card && currentModels[index];
    if (!model?.id) return;
    event.stopPropagation();
    const box = event.target.closest('[data-card-pick]');
    if (box) {
        pickCard(index, box.checked, event.shiftKey);
        return;
    }
    event.preventDefault();
    pickCard(index, !picked.has(model.id), event.shiftKey);
}, true);

/** What a press of Download selected came to, in one line: only what did not join the queue. */
function batchReport(counts, failure, left) {
    const skipped = [
        counts.held && `${counts.held} already in your library`,
        counts.coming && `${counts.coming} already downloading`,
        counts.noFile && `${plural(counts.noFile, 'model')} with no file to download`,
    ].filter(Boolean);
    return [
        skipped.length ? `Not queued: ${skipped.join(', ')}.` : '',
        counts.failed ? `${counts.failed} failed: ${failure} - still ticked, press Download selected again.` : '',
        left ? `Stopped: ${plural(left, 'model')} not asked for, still ticked.` : '',
    ].filter(Boolean).join(' ');
}

/**
 * Download selected: each tick, in page order, through the Download a press
 * uses, one after another. Each joins the queue at once, and Civitai is asked
 * at its turn (#223) - paid and refused by Civitai, or no file, is an Error row there,
 * with Retry. A tick the server answers for is cleared; one whose request
 * failed stays, to press again.
 */
async function downloadSelected() {
    if (batch || !picked.size) return;
    const order = [...picked.values()].sort((a, b) => a.page - b.page || a.index - b.index);
    batch = { stop: false };
    updateSelectBar();
    updateStatus('');
    const counts = { held: 0, coming: 0, noFile: 0, failed: 0 };
    let failure = '';
    let asked = 0;
    try {
        for (const { model } of order) {
            if (batch.stop) break;
            asked++;
            const version = cardVersion(model);
            const file = (version?.files || [])[primaryFileIndex(version)];
            let result;
            if (!version?.id) {
                result = { success: false, no_file: true };
            } else if (file?.id && onItsWay(file.id)) {
                result = { success: false, coming: true };
            } else {
                try {
                    result = await downloads().start(model.id, version.id, file?.id,
                                                     { fileName: file?.name, sizeKb: file?.sizeKB });
                } catch (e) {
                    result = { success: false, error: e.message };
                }
            }
            if (result.success) {
                if (result.already_installed) counts.held++;
            } else if (result.no_file) {
                counts.noFile++;
            } else if (result.coming || result.error === 'Already downloading') {
                counts.coming++;
            } else {
                counts.failed++;
                failure = result.error || `the server answered ${result.status}`;
                continue;
            }
            picked.delete(model.id);
            showTicks();
        }
    } finally {
        const left = batch.stop ? order.length - asked : 0;
        batch = null;
        showTicks();
        updateStatus(batchReport(counts, failure, left));
        // What arrived since the cards were drawn shows as Owned.
        if (counts.held) refreshOwnership();
    }
}

// ===== Tag Autocomplete (Single Tag) =====

// Search tags from API
async function searchTags(query) {
    const request = ++tagRequest;
    if (query.length < 3) {
        tagSuggestions = [];
        renderTagDropdown();
        return;
    }

    try {
        const result = await apiCall({ endpoint: '/model-manager/civitai/tags', params: { query, limit: 20 } });
        if (request !== tagRequest) return;     // a newer lookup has been asked for
        if (result.success) {
            tagSuggestions = result.tags || [];
            tagSelectedIndex = -1;
            renderTagDropdown();
        }
    } catch (e) {
        if (request !== tagRequest) return;
        console.error('[CivitaiBrowser] Tag search error:', e);
        tagSuggestions = [];
        renderTagDropdown();
    }
}

// Render tag dropdown
function renderTagDropdown() {
    const dropdown = document.getElementById('cb_tag_dropdown');
    if (!dropdown) return;

    if (tagSuggestions.length === 0) {
        dropdown.classList.remove('show');
        return;
    }

    dropdown.innerHTML = tagSuggestions.map((tag, index) => {
        const selectedClass = index === tagSelectedIndex ? 'selected' : '';
        return `<div class="cb-tag-dropdown-item ${selectedClass}" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</div>`;
    }).join('');

    dropdown.classList.add('show');
}

/**
 * Choose a tag, or clear it with ''.
 *
 * A chosen tag is shown as a chip with an x, in place of the box, so it reads
 * as a filter in force rather than as text half typed. Clearing it brings the
 * empty box back, focused, for the next one - but not where a saved search or
 * Reset filters clears it. Civitai searches by one tag, so there is only ever
 * one chip.
 */
function selectTag(tagName, { focus = true } = {}) {
    selectedTag = (tagName || '').trim();
    tagRequest++;                    // a lookup still on its way would open its list under the box
    tagSuggestions = [];
    renderTagDropdown();

    const input = document.getElementById('cb_tag_input');
    const chipBox = document.getElementById('cb_tag_selected');
    const chipName = document.getElementById('cb_tag_chip_name');
    if (input) input.value = '';
    if (chipName) chipName.textContent = selectedTag;
    if (chipBox) chipBox.style.display = selectedTag ? 'flex' : 'none';
    if (input) {
        input.style.display = selectedTag ? 'none' : '';
        if (!selectedTag && focus) input.focus?.();
    }
    followFilters();
}

// Text typed but never chosen still counts at Search, as it always has, and
// becomes a chip then, so what the search is filtered by is always on show.
function commitTypedTag() {
    const input = document.getElementById('cb_tag_input');
    if (input && input.style.display !== 'none' && input.value.trim()) {
        selectTag(input.value);
    }
}

// Civitai's own type/base-model lists, fetched once per page load. Until
// they arrive (or if the request fails) the static options in the page
// stand in, so the tab still works offline.
let enumsLoaded = false;
let enumsRequest = null;

function makeOption(value, label) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    return option;
}

/**
 * Refill a <select> with `values`, keeping whatever was selected.
 * The "All" entry from the static markup is kept as the first option.
 *
 * Options are built as nodes rather than markup: a model type is whatever
 * Civitai says it is, and escapeHtml() does not escape quotes, so pasting
 * one into a value="" attribute would be a way out of it.
 */
function fillSelect(selectId, values, labelFor) {
    const select = document.getElementById(selectId);
    if (!select || !values.length) return false;

    const previous = select.value;
    const allOption = select.querySelector('option[value=""]');

    select.innerHTML = '';
    select.appendChild(allOption || makeOption('', 'All'));
    for (const value of values) {
        select.appendChild(makeOption(value, labelFor ? labelFor(value) : value));
    }

    // Keep the user's choice if Civitai still offers it.
    select.value = previous;
    if (select.selectedIndex === -1) select.value = '';
    return true;
}

// What Type asks Civitai for: the ticked types, the LoRA row as Civitai's
// kinds of LoRA; none while every type is asked for (#341).
function typeValues() {
    if (!typeList || typeList.everything()) return [];
    return typeList.values();
}

// The Type box's text: the one picked, two by name, or how many.
function typeBoxText(list) {
    if (list.everything()) return 'All';
    const labels = list.labels();
    return labels.length <= 2 ? labels.join(', ') : `${labels.length} types`;
}

// Civitai's kinds of LoRA, which Combine LoRA kinds shows as one row.
const CIVITAI_LORA_KINDS = ['LORA', 'LoCon', 'DoRA'];

/** Civitai's types as Type's rows, in its order: value, label, and whether it is a kind of LoRA. */
function typeRows(values) {
    return values.map((value) => ({
        value, label: TYPE_LABELS[value] || value, lora: CIVITAI_LORA_KINDS.includes(value),
    }));
}

// One of Type's rows, built as nodes for the reason fillSelect gives.
function typeRowElement(value, label, mark) {
    const row = document.createElement('label');
    row.className = 'cb-multiselect-item';
    row.dataset.typeRow = '';
    if (mark) row.dataset[mark] = '';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = value;
    row.appendChild(box);
    row.appendChild(document.createTextNode(' ' + label));
    return row;
}

/**
 * Type's rows again from Civitai's list, the ticks carried over: the LoRA
 * row first among Civitai's kinds of LoRA, and shown in their place while
 * the setting combines them.
 */
function fillTypeRows(values) {
    const panel = document.getElementById('cb_type_panel');
    if (!panel || !typeList || !values.length) return false;
    const before = typeList.values();
    panel.querySelectorAll('[data-type-row]').forEach((row) => row.remove());
    const end = panel.querySelector('.cb-multiselect-divider');
    const rows = typeRows(values);
    const kinds = rows.filter((row) => row.lora).map((row) => row.value);
    for (const row of rows) {
        if (row.value === kinds[0]) panel.insertBefore(typeRowElement(kinds.join(','), 'LoRA, every kind', 'loraRow'), end);
        panel.insertBefore(typeRowElement(row.value, row.label, row.lora ? 'loraKind' : null), end);
    }
    showLoraKinds(combineLoraKinds().on);
    typeList.set(before);
    syncCheckpoint();
    return true;
}

// Civitai's kinds of LoRA as one row, or a row each, as the setting says (#341).
function showLoraKinds(combined) {
    const panel = document.getElementById('cb_type_panel');
    if (!typeList || !panel) return;
    const one = [...panel.querySelectorAll('[data-lora-row]')];
    const each = [...panel.querySelectorAll('[data-lora-kind]')];
    typeList.replaceRows(combined ? one : each, combined ? each : one);
    syncCheckpoint();
}

// Civitai's raw enum names, where they are not what the UI should say.
const TYPE_LABELS = {
    TextualInversion: 'Embedding',
    LORA: 'LoRA',
    Controlnet: 'ControlNet',
};

// Asked for once per page load and reused. The retry below is for the
// dropdowns not existing yet, not for a failed request, so it must not
// fire a fresh call every time it ticks.
function fetchEnums() {
    if (!enumsRequest) {
        enumsRequest = apiCall({ endpoint: '/model-manager/civitai/enums' })
            .catch(error => {
                console.warn('[CivitaiBrowser] Could not reach the enums endpoint, '
                             + 'keeping the static options', error);
                return null;
            });
    }
    return enumsRequest;
}

async function loadEnums() {
    if (enumsLoaded) return true;

    const result = await fetchEnums();
    if (!result || !result.success) {
        return false;  // the options already in the page stand in
    }

    // Both selects have to exist - Gradio builds the tab lazily.
    const typesFilled = fillTypeRows(result.model_types || []);
    const baseFilled = fillSelect('cb_base_model', sortBaseModels(result.base_models || []));
    // A base model Civitai no longer offers falls back to All: its button says so.
    drawPickMenus();
    if (!typesFilled || !baseFilled) return false;

    enumsLoaded = true;
    console.log(`[CivitaiBrowser] Loaded ${result.model_types.length} model types, `
                + `${result.base_models.length} base models from Civitai`);
    return true;
}

function initTagInput() {
    const input = document.getElementById('cb_tag_input');
    const dropdown = document.getElementById('cb_tag_dropdown');

    if (!input || tagInputInitialized) return;
    tagInputInitialized = true;

    console.log('[CivitaiBrowser] Tag input initialized');

    // Suggestions on every keystroke. There was a one-second wait before
    // asking, which made the box feel dead; searchTags() drops any answer
    // that a later keystroke has overtaken.
    input.addEventListener('input', (e) => {
        const query = e.target.value.trim();
        selectedTag = query; // Update selected tag as user types
        searchTags(query);
    });

    // Keyboard navigation
    input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (tagSuggestions.length > 0) {
                tagSelectedIndex = Math.min(tagSelectedIndex + 1, tagSuggestions.length - 1);
                renderTagDropdown();
            }
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (tagSuggestions.length > 0) {
                tagSelectedIndex = Math.max(tagSelectedIndex - 1, 0);
                renderTagDropdown();
            }
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (tagSelectedIndex >= 0 && tagSuggestions[tagSelectedIndex]) {
                selectTag(tagSuggestions[tagSelectedIndex]);
            } else if (input.value.trim()) {
                // Nothing highlighted: what was typed is the tag.
                selectTag(input.value);
            } else {
                tagSuggestions = [];
                renderTagDropdown();
            }
        }
        // Escape is the page's listener's (init): it closes the suggestions,
        // or else the open model. Emptied here first, it found none showing
        // and closed both (#127).
    });

    document.getElementById('cb_tag_chip_remove')?.addEventListener('click', () => selectTag(''));

    // Click on dropdown item
    if (dropdown) {
        dropdown.addEventListener('click', (e) => {
            const item = e.target.closest('.cb-tag-dropdown-item');
            if (item) {
                selectTag(item.dataset.tag);
            }
        });
    }

    // Close dropdown when clicking outside
    tabScope.listen(document, 'click', (e) => {
        if (!e.target.closest('.cb-tag-container')) {
            tagSuggestions = [];
            renderTagDropdown();
        }
    });
}

// Initialize (with guard against multiple initializations)
let isInitialized = false;
function init() {
    // Same warning as the Model Manager tab; the shared helper waits for the
    // answer and the markup in whichever order they turn up.
    showApiKeyBanner('cb_api_key_warning');
    showNotes('civitai_browser', 'cb_notes');
    // A place noted before the page was reloaded shows its button.
    previousPlace.update();

    if (isInitialized) {
        console.log('[CivitaiBrowser] Already initialized, skipping');
        return;
    }
    isInitialized = true;
    console.log('[CivitaiBrowser] Initializing...');

    const searchInput = document.getElementById('cb_search');
    if (searchInput) {
        searchInput.addEventListener('keypress', (e) => {
            // The Search button's own steps (#437): the ticks, the page strip,
            // a typed tag, the saved search and the draws, as a press does.
            if (e.key === 'Enter') search();
        });
    }

    // Type: one row picked, or several with Select several (#341). Trained
    // or Merge follows it, usable while Checkpoint is ticked.
    const typePanel = document.getElementById('cb_type_panel');
    if (typePanel) {
        typeList = tickList({
            dropdown: document.getElementById('cb_type_dropdown'),
            panel: typePanel,
            display: document.getElementById('cb_type_display'),
            several: document.getElementById('cb_type_several'),
            text: typeBoxText,
            changed: () => syncCheckpoint(),
            tab: 'civitai_browser_app',
        }, tabScope);
        uiOptions().then(() => showLoraKinds(combineLoraKinds().on));
    }
    syncCheckpoint();
    pickMenus = PICK_MENUS.map((menu) => pickMenu({ ...menu, tab: 'civitai_browser_app' }, tabScope));
    // Options (#497): the tick list only opens and closes it - its boxes carry
    // no value and the paid switch is radios, so it leaves their state alone.
    optionsList = tickList({
        dropdown: document.getElementById('cb_options_dropdown'),
        panel: document.getElementById('cb_options_panel'),
        tab: 'civitai_browser_app',
    }, tabScope);

    syncSfwOnlyEnabled();
    loadNsfwDetection().then(syncSfwOnlyEnabled);
    syncLucky();

    const saveBtn = document.getElementById('cb_save_search_btn');
    if (saveBtn) {
        saveBtn.addEventListener('click', (e) => {
            e.preventDefault();
            saveCbSearch();
        });
        saveBtn.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            clearCbSearch();
        });
    }
    // How the bar starts, for Reset filters: before the saved search fills it.
    startSearch = currentSearch();
    startState = barState();
    drawReset();
    prepareSavedSearch();

    initTagInput();
    loadEnums();

    // Civitai's lists, asked again until they come.
    const initRetry = tabScope.every(() => {
        if (!tagInputInitialized) {
            initTagInput();
        }
        if (!enumsLoaded) {
            loadEnums();
        }
        if (tagInputInitialized && enumsLoaded) {
            clearInterval(initRetry);
        }
    }, 500);

    // Stop retrying after 10 seconds
    tabScope.later(() => clearInterval(initRetry), 10000);

    // Esc closes the tag suggestions, then the open model - this tab's, while
    // it is the one showing and nothing is open over it. A dialog or a viewer
    // closes itself (shared/dialog.mjs, viewer.mjs); this used to close the first modal on
    // the page whatever tab it was, and the open model with any Escape.
    tabScope.listen(document, 'keydown', (e) => {
        if (e.key !== 'Escape' || dialogShowing() || viewerIsOpen()) return;
        if (document.getElementById('cb_grid')?.offsetParent === null) return;
        if (tagSuggestions.length) {
            e.preventDefault?.();
            e.stopPropagation?.();
            e.stopImmediatePropagation?.();
            tagSuggestions = [];
            renderTagDropdown();
            return;
        }
        if (document.getElementById('cb_details')?.style.display !== 'none') {
            e.preventDefault?.();
            e.stopPropagation?.();
            e.stopImmediatePropagation?.();
        }
        closeDetails();
    }, true);

    console.log('[CivitaiBrowser] Ready');
}

// ------------------------------------------------------------- Save Search
// One saved search, in the database (savedSearch in filters.mjs): its filters
// fill the bar, and it runs the first time this tab is shown - not when the
// page loads, when every tab loads at once, which would ask Civitai whether
// or not the tab is ever looked at. A search of the reader's own, or one the
// Model Manager's "Show in Civitai Browser" brings, comes first and it stands
// aside.
let savedSearchDone = false;
let savedSearchStarted = false;
let savedFilters = null;            // asked as the tab starts; put in the bar when it first shows

/** The filters as the bar shows them, as Save Search keeps them - the boxes, not what is sent. */
function currentSearch() {
    const value = (id) => document.getElementById(id)?.value || '';
    const ticked = (id) => document.getElementById(id)?.checked || false;
    return {
        query: value('cb_search'), types: typeValues().join(','), checkpoint_type: value('cb_checkpoint_type'),
        base_models: value('cb_base_model'), sort: value('cb_sort'), period: value('cb_period'),
        nsfw: ticked('cb_nsfw'), tag: selectedTag, require_prompt: ticked('cb_require_prompt'),
        sfw_only: ticked('cb_sfw_only'), min_size: value('cb_min_size'), max_size: value('cb_max_size'),
        hide_owned: ticked('cb_hide_owned'), hide_on_site: ticked('cb_hide_on_site'), paid: pressedPaid(),
    };
}

/**
 * The paid switch's part a saved search opens on (#437): its `paid`, a part
 * the switch does not have as Show; or, saved before the switch, the Hide
 * box's tick (`hide_paid`) as Hide or Show; or null, saved before both, to
 * leave the switch as it is.
 */
function savedPaidPart(filters) {
    const has = (key) => Object.prototype.hasOwnProperty.call(filters, key);
    if (has('paid')) return ['hide', 'only'].includes(filters.paid) ? filters.paid : 'show';
    if (has('hide_paid')) return filters.hide_paid ? 'hide' : 'show';
    return null;
}

function applySearch(filters) {
    const set = (id, key) => {
        const element = document.getElementById(id);
        if (element && Object.prototype.hasOwnProperty.call(filters, key)) element.value = filters[key] ?? '';
    };
    const tick = (id, key) => {
        const element = document.getElementById(id);
        if (element && Object.prototype.hasOwnProperty.call(filters, key)) element.checked = Boolean(filters[key]);
    };
    set('cb_search', 'query');
    // Comma-joined since #341: a search saved with several types ticks Select several.
    if (Object.prototype.hasOwnProperty.call(filters, 'types')) {
        typeList?.set(String(filters.types || '').split(','), { more: 'several' });
    }
    set('cb_checkpoint_type', 'checkpoint_type');
    set('cb_base_model', 'base_models');
    set('cb_sort', 'sort');
    set('cb_period', 'period');
    tick('cb_nsfw', 'nsfw');
    tick('cb_require_prompt', 'require_prompt');
    tick('cb_sfw_only', 'sfw_only');
    tick('cb_hide_owned', 'hide_owned');
    tick('cb_hide_on_site', 'hide_on_site');
    const paid = savedPaidPart(filters);
    if (paid) {
        const radio = document.getElementById(`cb_paid_${paid}`);
        if (radio) radio.checked = true;
    }
    set('cb_min_size', 'min_size');
    set('cb_max_size', 'max_size');
    if (Object.prototype.hasOwnProperty.call(filters, 'tag')) selectTag(filters.tag || '', { focus: false });
    syncCheckpoint();
    syncSfwOnlyEnabled();
    drawOptions();
}

// ------------------------------------------------------- Reset filters (#113)
// The bar at its defaults, read from it as the tab binds it and before the
// saved search fills it, so the markup alone says what they are.
let startSearch = null;
let startState = '';        // barState() then

/** The bar to compare with its defaults: what Save Search keeps, and Select several. */
function barState() {
    return JSON.stringify({ ...currentSearch(), several: document.getElementById('cb_type_several')?.checked || false });
}

function drawReset() {
    if (startSearch) drawResetButton('cb_reset_btn', barState() !== startState);
}

/**
 * The search box, every filter and the sort back to their defaults. A saved
 * search stays saved, and I'm feeling lucky and Select stay as they are.
 * Nothing is asked of Civitai: as after any other change of a filter, Search
 * does that.
 */
function resetFilters() {
    if (!startSearch) return;
    const several = document.getElementById('cb_type_several');
    if (several) several.checked = false;
    applySearch(startSearch);
}

// ------------------------------------------------ results follow their filters
// Any change of a filter clears the results (#512): each page is asked for
// by the filters as they then are, so Next asked Civitai for the new ones
// from the old search's place in its list.

/** The filters as they are, to compare - the types sorted, as Civitai's own list puts them in another order once it is in. */
const askedBy = () => JSON.stringify({ ...currentSearch(), types: typeValues().sort().join(',') });

/** After any change of a filter: results of other filters go - at the end of a load, where one runs. */
function followFilters() {
    drawReset();
    if (resultsBy === null || askedBy() === resultsBy) return;
    activeStream?.abort();           // a page being checked, a draw: of the filters before
    if (isLoading) return;
    activeStream = null;             // a draw called off puts no page back
    isStreaming = false;
    resultsBy = null;
    currentModels = [];
    renderGrid();
    updateStatus(`The filters changed. Press ${feelingLucky() ? 'Draw' : 'Search'} to see the new results.`);
}
for (const type of ['change', 'input']) {
    work.listen(document, type, (event) => {
        if (event.target?.closest?.('.cb-filters')) followFilters();
    });
}

/** A search, a page or a lookup over: its results stay only where no filter changed meanwhile. */
function loadEnded() {
    isLoading = false;
    followFilters();
}

async function saveCbSearch() {
    commitTypedTag();
    if (!await saveSearch('civitai_browser', currentSearch())) {
        updateStatus('Could not save the search: the server did not keep it.');
        return;
    }
    flashSaveSearch('cb_save_search_btn', '✓ Saved');
}

async function clearCbSearch() {
    if (!await saveSearch('civitai_browser', null)) {
        updateStatus('Could not clear the saved search: the server did not answer.');
        return;
    }
    flashSaveSearch('cb_save_search_btn', '✗ Cleared');
}

/**
 * The saved search, asked as the tab starts, and run the first time the tab
 * shows - however it came to: a click, the keyboard, a script. It ran from a
 * click on the tab's button, which a listener on the document never saw:
 * Gradio replaces the button clicked before the click reaches the document
 * (#128). The WebUI runs its after-update callbacks once the tab shows.
 */
async function prepareSavedSearch() {
    savedFilters = await savedSearch('civitai_browser');
    if (!savedFilters) return;
    tabScope.afterUpdate(runIfShown);
    runIfShown();
}

function runIfShown() {
    if (savedSearchStarted || savedSearchDone || !tabShowing('civitaiBrowser')) return;
    savedSearchStarted = true;
    runSavedSearch();
}

/**
 * Fill the bar from the saved search - once Civitai's lists are in, or a
 * type or base model not in the page's first list would not take - and run
 * it, unless the reader's own search came first.
 */
async function runSavedSearch() {
    await loadEnums();
    if (savedSearchDone) return;
    savedSearchDone = true;
    applySearch(savedFilters);
    search();
}

// Expose functions to window for inline handlers
function search() {
    savedSearchDone = true;          // the reader's own search: the saved one stands aside
    initTagInput();
    loadEnums();
    if (feelingLucky()) {
        commitTypedTag();
        // A draw is lucky mode's next page (#223): the ticks stay, unless its
        // filters differ from the draws they were made in - a Search's
        // included, so none carries over from one to the other.
        const under = JSON.stringify(drawFilters());
        if (under !== drawnUnder) {
            clearPicks();
            drawnUnder = under;
        }
        lastPicked = -1;             // a shift-click's range is one draw's
        drawModels();
        return;
    }
    // A search, a page or a lookup still loading: searchModels would search
    // nothing, so the press changes nothing either - the ticks and the page
    // strip's cursors stay (#437). After the draw branch: a Draw over a
    // lookup by a list still goes (#456).
    if (isLoading) return;
    commitTypedTag();
    clearPicks();                    // every search starts with no ticks
    drawnUnder = null;
    // A search starts at page 1 with only the pages it has been to: a
    // filtered page's cursor holds what the filters found then, not now.
    cursors = [""];
    // Until the search lands and says so: one that fails or is refused leaves
    // the cards there, and a Next under them would lead nowhere.
    hasMorePages = false;
    searchModels(1);
}
function prevPage() {
    lastPicked = -1;                 // a shift-click's range is one page's
    const draw = shownDraw();
    if (draw) return showDraw(draw - 1);
    if (currentPage > 1) {
        searchModels(currentPage - 1);
    }
}
function nextPage() {
    lastPicked = -1;
    const draw = shownDraw();
    if (draw) {
        if (draw < drawnPages.length) showDraw(draw + 1);
        else if (feelingLucky()) search();
        return;
    }
    // Can go next if there are more pages AND we have a cursor for it
    if (hasMorePages && cursors[currentPage]) {
        searchModels(currentPage + 1);
    }
}
function goToPage(page) {
    lastPicked = -1;
    if (shownDraw()) return showDraw(page);
    // Can navigate to any page we have a cursor for
    if (page >= 1 && page <= cursors.length && page !== currentPage) {
        searchModels(page);
    }
}
// Show a model here, asked for from another tab: this tab first, once it
// shows - the grid measures itself, and a hidden tab measures nothing - and
// a search of its own, so the saved search stands aside. The mirror of the
// Model Manager's modelManager.showModel.
async function showModel(query) {
    savedSearchDone = true;
    clearPicks();
    drawnUnder = null;
    await showTab('civitaiBrowser');
    const search = document.getElementById('cb_search');
    if (search) search.value = query;

    // A targeted lookup ignores them, but leaving them set would be confusing
    // the moment the next search is run.
    const nsfw = document.getElementById('cb_nsfw');
    if (nsfw) nsfw.checked = true;
    syncSfwOnlyEnabled();
    const requirePrompt = document.getElementById('cb_require_prompt');
    if (requirePrompt) requirePrompt.checked = false;
    // The query goes in the search box, which a draw greys out.
    const lucky = document.getElementById('cb_lucky');
    if (lucky) lucky.checked = false;
    syncLucky();
    if (shownDraw()) renderGrid();   // its Next draws no more, should the lookup be dropped (#462)

    await searchModels(1);
    // Where the jump lands (#263): the model's details - or, none found,
    // the tab's top, where the status line says so.
    return currentModels.length === 1 ? '#cb_details' : undefined;
}
// What the other tabs may open this one at, through the loading module (open, #184).
export const entries = { showModel };

// Open this model over in the Model Manager tab, through the loading module (#184).
function showInModelManager(modelId) {
    previousPlace.remember();
    return open('modelManager', 'showModel', 'model:' + modelId);
}

// Its stored images in the Civitai Images tab (#501), through the loading module (#184).
function showInCivitaiImages(modelId) {
    previousPlace.remember();
    return open('gallery', 'showSearch', 'model:' + modelId);
}


// ---------------------------------------------------------------- markup
// What this tab's markup does, by name: a card, a button or a field says it
// in data-action, and carries what it needs in data-* (shared/calls.mjs, #95).
work.provide('civitaiBrowser.search', () => search());
work.provide('civitaiBrowser.toggleTypeDropdown', () => typeList?.toggle());
work.provide('civitaiBrowser.toggleOptions', () => optionsList?.toggle());
work.provide('civitaiBrowser.resetFilters', () => resetFilters());
work.provide('civitaiBrowser.feelingLucky', () => {
    syncLucky();
    if (shownDraw()) renderGrid();   // Next on the last drawn page draws, while it is ticked
});
work.provide('civitaiBrowser.startOver', () => startOver());
// Selecting, a click on a card ticks it instead (the listener beside Select).
work.provide('civitaiBrowser.openModel', ({ index }) => (selecting ? undefined : openCard(Number(index))));
// View, on a card while selecting (#280): opens it all the same.
work.provide('civitaiBrowser.viewModel', ({ index }) => openCard(Number(index)));
work.provide('civitaiBrowser.goToPage', ({ page }) => goToPage(Number(page)));
work.provide('civitaiBrowser.prevPage', () => prevPage());
work.provide('civitaiBrowser.nextPage', () => nextPage());
work.provide('civitaiBrowser.nsfwMode', (data, box) => setNsfwMode(box.value));
work.provide('civitaiBrowser.showPromptless', (data, box) => toggleShowPromptless(box.checked));
work.provide('civitaiBrowser.loadMoreImages', () => loadMoreImages());
work.provide('civitaiBrowser.download', ({ modelId, versionId, fileId, fileName, sizeKb, tryPaid }) =>
    startDownload(safeId(modelId), safeId(versionId), safeId(fileId),
                  { fileName, sizeKb, tryPaid: tryPaid === 'true' }));
work.provide('civitaiBrowser.selectFile', (data, picker) => selectFile(picker.value));
work.provide('civitaiBrowser.showImageMeta', ({ index }) => showImageMetaAt(Number(index)));
work.provide('civitaiBrowser.showResources', ({ index }) => showResources(Number(index)));
work.provide('civitaiBrowser.sendImage', ({ index }) => sendImage(Number(index)));
work.provide('civitaiBrowser.sendImageAs', ({ index }) => sendImage(Number(index), { choose: true }));
work.provide('civitaiBrowser.selectVersion', ({ index }) => selectVersion(Number(index)));
work.provide('civitaiBrowser.toggleDescription', () => toggleDescription());
work.provide('civitaiBrowser.showInModelManager', ({ modelId }) => showInModelManager(safeId(modelId)));
work.provide('civitaiBrowser.showInCivitaiImages', ({ modelId }) => showInCivitaiImages(safeId(modelId)));
work.provide('civitaiBrowser.restoreScrollPosition', () => previousPlace.restore());
work.provide('civitaiBrowser.closeDetails', () => closeDetails());
work.provide('civitaiBrowser.selecting', (data, box) => setSelecting(box.checked));
work.provide('civitaiBrowser.selectAll', () => selectAllOnPage());
work.provide('civitaiBrowser.selectClear', () => clearPicks());
work.provide('civitaiBrowser.downloadSelected', () => downloadSelected());
work.provide('civitaiBrowser.stopSelected', () => {
    if (batch) batch.stop = true;
    updateSelectBar();
});

/**
 * Started by the loading module once Gradio has drawn the tab (#183) - after
 * the scripts have run. Started before it, Save Search, Enter in the search
 * box and the Type box's change were bound to nothing, and a saved search was
 * put in a bar that was not there: in one load of three on Neo (#128).
 */
export function start(scope) {
    tabScope = scope;
    work.start(scope);
    init();
}
