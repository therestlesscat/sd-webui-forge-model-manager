/**
 * Model Manager JavaScript
 * Handles API calls, grid rendering, and UI interactions.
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
const SHARED_MODULES = ['core.mjs', 'loading.mjs', 'calls.mjs', 'tabs.mjs', 'ui_options.mjs', 'notes.mjs', 'jobs.mjs',
    'filters.mjs', 'gallery.mjs', 'grid.mjs', 'media.mjs', 'nsfw.mjs', 'chips.mjs', 'wan.mjs',
    'generations.mjs', 'downloads.mjs', 'image_card.mjs', 'resources.mjs', 'send.mjs',
    'update_notice.mjs', 'feedback.mjs', 'viewer.mjs', 'settings.mjs', 'notices.mjs', 'previous_position.mjs', 'dialog.mjs', 'forge.mjs',
    'tick_list.mjs', 'pick_menu.mjs', 'image_info.mjs'];
SHARED_MODULES.forEach((name) => shared(name).catch(() => {}));

const {
    apiCall, apiCallTelling, escapeHtml, dataAttributes, safeId, sanitizeHtml, formatNumber, formatBytes,
    formatDay, setText, setHtml,
} = await shared('core.mjs');
const { ready, call } = await shared('calls.mjs');
const { showTab } = await shared('tabs.mjs');
const { tabWork, generationsEnabled, linkTo, open } = await shared('loading.mjs');
const {
    showApiKeyBanner, loadNsfwDetection, nsfwModelNoteHtml, refreshUiOptions, shownPath, uiOptions, asUploaded, cardVideos,
    ignoredTag, combineLoraKinds,
} = await shared('ui_options.mjs');
const { NSFW_LEVELS } = await shared('nsfw.mjs');
const { showNotes } = await shared('notes.mjs');
const {
    savedSearch, saveSearch, sortBaseModels, sizeBound, flashSaveSearch, syncCheckpointType, drawOptionsButton,
    drawResetButton,
} = await shared('filters.mjs');
const { tickList, titleMenuButton } = await shared('tick_list.mjs');
const { pickMenu } = await shared('pick_menu.mjs');
const {
    showGalleryLoading, dimGalleryWhileLoading, sayGalleryLoading, statusSayer, pageSeparator, pageNoteHtml,
    renderFilterBanner, nsfwSwitch, createPagedGallery, scrollToImagesTop,
} = await shared('gallery.mjs');
const {
    renderThumbs, balanceGridRows, renderModelCard, renderGridPagination, renderModelGrid: renderSharedGrid,
    newerVersionsBadge,
    createCardSize, statsRows, licenceRows,
} = await shared('grid.mjs');
const {
    isVideoUrl, cardMediaUrl, originalMediaUrl, videoPosterUrl, viewerVideoUrl, IMAGE_PLACEHOLDER_SVG, galleryImageWidth,
    setupLazyMedia,
} = await shared('media.mjs');
const {
    selectBarHtml, bulkDeleteQuestion, deleteManyGenerations, bulkDeleteReport, ratingRowHtml, keptViews,
    generationImageHtml, requestRating, requestImageDelete, requestGenerationDelete, pickRange, generationSaveHtml,
    saveMany, sentFromRows, showSentFrom,
} = await shared('generations.mjs');
const {
    paidAccessLabel, isPaid, onSiteOnly, ON_SITE_ONLY, primaryFileIndex, renderDownloadControls, showChosenFile, downloads,
} = await shared('downloads.mjs');
const { refreshWebUiModelLists } = await shared('forge.mjs');
const { connectJobs, bindJobControls, checkOngoingProcesses, askImageCount, showSyncDialog } = await shared('jobs.mjs');
const { renderImageCard: sharedImageCard, showImageMeta, imageTextHtml } = await shared('image_card.mjs');
// The viewer's panel, the same in every gallery (#495).
const { imageInfoHtml } = await shared('image_info.mjs');
const { showImageResources, resourceButtonLabel, learnResourceHashes } = await shared('resources.mjs');
const {
    sendInfotext, sendTab, sendGalleryImage, cannotSend, gallerySendLine, galleryKind, generationResourcesLine,
    generationSendRefusal,
} = await shared('send.mjs');

// The notice of a newer version beside the header's: it draws itself.
await shared('update_notice.mjs');

// Feedback in the header (#443): its menu opens itself.
await shared('feedback.mjs');

// The image viewer every gallery opens.
const {
    openViewer, closeViewer, showImage, viewerIndex, askToDelete, cardSource,
} = await shared('viewer.mjs');

// The settings window behind the gear in the header.
await shared('settings.mjs');

// Previous Position (#250): Send and Show in Civitai Browser note where the
// page was; the button before Load Models goes back there - or to the image
// sent. Kept in the browser's storage, so it survives a reload.
const { previousPosition } = await shared('previous_position.mjs');
const { ask, showProgress } = await shared('dialog.mjs');
const previousPlace = previousPosition({ id: 'mm_scroll_restore_btn', action: 'modelManager.restoreScrollPosition',
                                         row: '#model_manager_app .filter-tool-buttons', before: 'mm_load_btn',
                                         storageKey: 'mm_scroll' });

// What this tab uses that has work of its own - a listener, a request: the
// loading module starts each once for the page, before this tab (#182, #183).
export const STARTS = ['core.mjs', 'calls.mjs', 'ui_options.mjs', 'notes.mjs', 'jobs.mjs', 'media.mjs', 'downloads.mjs',
    'image_card.mjs', 'resources.mjs', 'send.mjs', 'update_notice.mjs', 'feedback.mjs', 'settings.mjs', 'forge.mjs',
    'image_info.mjs'];

// What this tab does once started, declared where it belongs below and done by
// start(scope) through the scope (shared/loading.mjs, #183): nothing runs as
// this script is imported, and all it added goes when the tab stops.
const work = tabWork();
let tabScope = null;        // this tab's, from start()
// The filter bar's lists of checkboxes (shared/tick_list.mjs), once bound.
let typeList = null;
let nsfwList = null;
let commercialList = null;
let optionsList = null;
// The dropdowns drawn as menus (shared/pick_menu.mjs, #497), once bound: Base
// model on the toolbar, Advanced filters' six, and Sort with its order, one
// menu of two sections.
const PICK_MENUS = [{ id: 'mm_base_model' }, { id: 'mm_civitai' }, { id: 'mm_checkpoint_type' },
    { id: 'mm_is_bookmarked' }, { id: 'mm_newer_version' }, { id: 'mm_allow_derivatives' },
    { id: 'mm_allow_different_license' },
    { id: 'mm_sort', sections: [{ id: 'mm_sort_by', head: 'Sort by' }, { id: 'mm_sort_order', head: 'Order' }] }];
let pickMenus = [];
/** Each menu's button drawn again from its dropdown, set by code that fires no change. */
const drawPickMenus = () => pickMenus.forEach((menu) => menu.draw());

// The download controls' ids, and the window functions they call
// (renderDownloadControls in shared/downloads.mjs).
const DOWNLOAD_CONTROLS = { prefix: 'mm', download: 'modelManager.download', selectFile: 'modelManager.selectFile' };

// State
let currentModels = [];
// The model the details panel opened, as its card said then: the model, the
// version shown, its file. Every panel action reads it, and a grid load
// never replaces it (#388): after Next page the card at its place is another
// model, and a fresh card can name a newer version than the one on screen.
// Only opening another model, or closing the panel, changes it.
let openModel = null;
// The open model's files not there, by path: "unseen" - their drive or
// folder away, kept by a sync (#389) - or "gone", deleted and not yet
// forgotten. Each details answer says it for all of them (#418), and the
// panel's line, Files list, Delete and Sync follow it.
let absentFiles = new Map();
// Whether the shown file, not there, is in a folder this WebUI loads.
let absentLoadsHere = true;
let isLoading = false;
// The grid load under way: one asked for meanwhile returns at once.
let modelsLoad = Promise.resolve();

// Version grouping state
let currentVersions = [];  // All versions for currently selected model
let selectedVersionIndex = 0;  // Currently selected version within the group
// Every version Civitai lists for the model, local or not, as last recorded -
// each with `local`. currentVersions stays the local ones: everything that
// sends, deletes or shows a gallery works on a file.
let civitaiVersions = [];
let versionsSyncedAt = null;   // when Civitai listed them; null when read from sidecars
let pillEntries = [];          // the version pills, in order: see versionPills()
let remoteVersionId = null;    // the version shown, when it is not in the library
let remoteFileIndex = null;    // its file picked for download; null = the primary
let modelDescription = '';     // the open model's, for a version with no gallery to load

// Pagination state
let currentPage = 1;
let totalPages = 1;
let totalModels = 0;
let pageSize = 0;  // the server's, from the Models per page setting
// askedBy() of the results on screen, or on their way; null with none.
let resultsBy = null;

// Card sizing (default values, updated from API)
// The cards' size as the server last gave it, applied when it changes (shared/grid.mjs).
const cardSize = createCardSize({ containerId: 'model_manager_app', logTag: 'ModelManager' });

// Track if preview_least_nsfw checkbox has been initialized from setting
let previewLeastNsfwInitialized = false;
let previewLeastNsfwUserTouched = false;
let filterDefaultsPromise = null;
// The setting behind Show NSFW Images In Model Preview, once the server has
// said it: where Reset filters puts that box (#113).
let previewSetting = null;


// Sync with Civitai (shared/jobs.mjs), connected to this tab's
// status line and grid - and disconnected when it stops.
work.run((scope) => scope.onStop(
    // A sync's end loads the grid's first page again: after any load under way (#388).
    connectJobs({ setStatus, loadModels: () => loadModelsNow(1), loadBaseModelOptions, getFilters, gridTotal: () => totalModels })));

// Image gallery state
let currentVersionId = null;
let currentModelPath = null;
// Whether the gallery is hiding images with no prompt worth reading. Filtered
// in SQL, like the NSFW one, so the counts come from the same place the images
// do rather than from whatever happens to be loaded.
let hidePromptlessImages = true;
let hidePromptlessInitialised = false;
// What each gallery switch is acting on right now: how many images it hides,
// or while it is ticked, how many it is showing - counted among the images the
// other switch lets through. The banner and the switch both state this one
// number, so they cannot disagree. It comes from the server, because the
// filtering happens there and a hidden image never reaches the page.
let nsfwImageCount = 0;
let safeImageCount = 0;
let promptlessImageCount = 0;
// The images the prompt filter alone is hiding right now - the other half of
// the banner's "hidden due to" split - and those both filters hide, counted in
// neither, so each switch's number stays put when it is flipped.
let hiddenPromptlessCount = 0;
let hiddenByBothCount = 0;
// The images you hid (#440): stored, in no switch's number, said once.
let hiddenMineCount = 0;
// Every image with an unusable prompt: the number on the prompt switch.
let promptlessImageTotal = null;
// The gallery is a list of pages, each a slice of what is stored, in gallery
// order, before the switches filter it - see model_manager/gallery.py. Load
// more adds the next. Its images and pages are imageGallery's (shared/gallery.mjs).
const imageGallery = createPagedGallery({
    containerId: 'mm_images', bannerClass: 'mm-nsfw-warning', loadMoreId: 'mm_load_more_btn',
    loadMoreAction: 'modelManager.loadMoreImages', card: (img, index) => renderImageCard(img, index),
    bannerHtml: () => imagesBannerHtml(), showing: () => galleryTab === 'civitai',
    redraw: () => renderModelImages(), afterDraw: () => refreshResourceButtons(),
});
let filteredImageCount = 0;
// Each fetch of the gallery takes a number; an answer to anything but the
// latest is dropped, so a slow page cannot land over a newer one.
let imagesRequest = 0;

// The gallery's two tabs: the version's example images from Civitai, and your
// own generations with the model. Each model opens on Civitai's. The
// generations are a page of cards, one per generation, fetched when the tab
// is first opened - see model_manager/api/generations.py.
let galleryTab = 'civitai';
let generationsCount = 0;       // for the tab's label, from the details
let generationCards = [];       // the cards drawn, every page's in turn
let generationPages = [];       // each page loaded: its number, first card, counts
let generationsState = null;    // the server's totals; null until the tab loads
let loadingGenerationPage = false;
let generationPageError = '';   // why the last page asked for did not come
let generationsRequest = 0;

// NSFW image filtering state
// The NSFW switch's mode (shared/gallery.mjs, NSFW_MODES): Safe until the setting is read, on first load.
let nsfwMode = 'safe';
let nsfwModeInitialized = false;
let totalImageCount = 0;
let hiddenImageCount = 0;
let hiddenSafeCount = 0;

// NSFW level order for "use max" mode
const NSFW_LEVEL_ORDER = NSFW_LEVELS.map(([, name]) => name);

// The checkbox asks to SHOW NSFW in the preview; the API asks for the LEAST
// NSFW image to be used as the preview. Those are opposites, and the backend
// name stays as it is because it describes which stored column is read
// (preview_url_least_nsfw or preview_url_recent). Converting in these two
// places means the inversion cannot be applied to some call sites and not
// others - which is the only way a filter like this goes wrong.
function previewLeastNsfwFromCheckbox() {
    const checkbox = document.getElementById('mm_preview_show_nsfw');
    return checkbox ? !checkbox.checked : null;
}

function setPreviewCheckboxFrom(previewLeastNsfw) {
    const checkbox = document.getElementById('mm_preview_show_nsfw');
    if (checkbox) checkbox.checked = !previewLeastNsfw;
    drawOptions();
    return Boolean(checkbox);
}

/**
 * The Options button (#497): it counts Only Show Models with SFW images, which
 * narrows the results; the preview box changes only the pictures. Drawn on a
 * tick, wherever code sets a box - a saved search, a jump from another tab,
 * the preview setting - and after every update of the page, as a net.
 */
function drawOptions() {
    drawOptionsButton('mm_options_btn', [
        { box: document.getElementById('mm_preview_show_nsfw'), counts: false },
        { box: document.getElementById('mm_sfw_only'), counts: true },
    ]);
    followFilters();
}
work.listen(document, 'change', (event) => {
    if (event.target?.closest?.('#mm_options_panel')) drawOptions();
});
work.afterUpdate(drawOptions);

// After the settings window saved: redo what this tab drew from the settings.
// The grid's page size, card size and thumbnails come with the grid, so it is
// asked for again; the gallery reads its settings each time a model opens.
const GRID_SETTINGS = ['model_manager_page_size', 'model_manager_card_size',
                       'model_manager_preview_least_nsfw'];
work.listen(window, 'mm-settings-saved', (e) => {
    const changed = e.detail?.changed || [];
    refreshUiOptions();
    if (changed.includes('model_manager_preview_least_nsfw')) {
        previewSetting = Boolean(e.detail.settings.model_manager_preview_least_nsfw.value);
        setPreviewCheckboxFrom(previewSetting);
        previewLeastNsfwInitialized = true;
        previewLeastNsfwUserTouched = false;
    }
    // Drawn again at once; the grid on the page goes only where Type now asks for other kinds (#512).
    if (changed.includes('model_manager_combine_lora_kinds')) {
        showLoraKinds(e.detail.settings.model_manager_combine_lora_kinds?.value === true);
    }
    if (currentModels.length && GRID_SETTINGS.some((key) => changed.includes(key))) {
        loadModels(changed.includes('model_manager_page_size') ? 1 : currentPage);
    }
});

// The settings window's card preview: this tab's own cards, at a size not yet
// saved. From the page already loaded when it has enough, else exactly as
// many as the preview asks for.
let cardPreviewModels = [];
async function cardPreview(count) {
    let models = currentModels;
    if (models.length < count) {
        if (cardPreviewModels.length < count) {
            const data = await apiCall({ endpoint: '/model-manager/models',
                                         params: { page: 1, page_size: count } });
            if (!data.success) throw new Error(data.error || 'the library did not answer');
            cardPreviewModels = data.models || [];
        }
        models = cardPreviewModels;
    }
    return models.slice(0, count).map((model, index) => mmCard(model, index)).join('');
}
work.provide('cardPreview.model_manager_card_size', cardPreview);

function getFilters() {
    const useMax = document.getElementById('mm_nsfw_use_max')?.checked || false;
    const checkboxes = document.querySelectorAll('#mm_nsfw_panel input[type="checkbox"][value]');
    const selectedLevels = [];

    checkboxes.forEach(cb => {
        if (cb.checked) selectedLevels.push(cb.value);
    });

    let nsfwFilter = {};
    if (useMax && selectedLevels.length > 0) {
        // Max mode: get highest selected level (NSFW_LEVEL_ORDER is pre-sorted)
        const maxLevel = NSFW_LEVEL_ORDER.filter(level => selectedLevels.includes(level)).pop();
        if (maxLevel) {
            nsfwFilter.nsfw_levels = maxLevel;
            nsfwFilter.nsfw_mode = 'max';
        }
    } else if (selectedLevels.length > 0) {
        // Contains mode: send all selected levels
        nsfwFilter.nsfw_levels = selectedLevels.join(',');
        nsfwFilter.nsfw_mode = 'contains';
    }

    console.log('[ModelManager] NSFW mode:', nsfwFilter.nsfw_mode, 'levels:', nsfwFilter.nsfw_levels);

    // Handle is_bookmarked filter
    const bookmarkedVal = document.getElementById('mm_is_bookmarked')?.value || '';
    const bookmarkedFilter = bookmarkedVal === 'true' ? { is_bookmarked: true } : {};

    // Handle the NSFW preview checkbox
    const previewLeastNsfwCheckbox = document.getElementById('mm_preview_show_nsfw');
    const shouldSendPreviewFilter = previewLeastNsfwCheckbox && (previewLeastNsfwInitialized || previewLeastNsfwUserTouched);
    const previewLeastNsfwFilter = shouldSendPreviewFilter
        ? { preview_least_nsfw: previewLeastNsfwFromCheckbox() }
        : {};

    // Handle license filters
    // Commercial use is now multi-select checkboxes - only filter if not all selected
    const commercialCheckboxes = document.querySelectorAll('#mm_commercial_panel input[type="checkbox"][value]');
    const selectedCommercial = [];
    commercialCheckboxes.forEach(cb => {
        if (cb.checked) selectedCommercial.push(cb.value);
    });
    // Some, not all, ticked: every box ticked, or none, asks nothing.
    const commercialFilter = (selectedCommercial.length > 0 && selectedCommercial.length < commercialCheckboxes.length)
        ? { commercial_use: selectedCommercial.join(',') }
        : {};

    // Allow Derivatives: both checked = no filter, one checked = filter for that value
    // Licence filters are four-valued: '' asks nothing, 'unknown' asks for
    // the models with no Civitai data, which have no licence to read.
    // Only checkpoints have one, and the control is disabled otherwise, so
    // reading it while it is disabled would send a filter the user cannot see.
    const checkpointTypeEl = document.getElementById('mm_checkpoint_type');
    const checkpointTypeFilter = (checkpointTypeEl && !checkpointTypeEl.disabled
                                  && checkpointTypeEl.value)
        ? { checkpoint_type: checkpointTypeEl.value }
        : {};

    const derivatives = document.getElementById('mm_allow_derivatives')?.value || '';
    const derivativesFilter = derivatives ? { allow_derivatives: derivatives } : {};

    const diffLicense = document.getElementById('mm_allow_different_license')?.value || '';
    const diffLicenseFilter = diffLicense ? { allow_different_license: diffLicense } : {};

    const sfwOnlyFilter = document.getElementById('mm_sfw_only')?.checked
        ? { sfw_only: true }
        : {};

    const filters = {
        search: document.getElementById('mm_search')?.value || '',
        type: typeFilterValue(),
        base_model: document.getElementById('mm_base_model')?.value || '',
        ...nsfwFilter,
        ...sfwOnlyFilter,
        has_civitai: document.getElementById('mm_civitai')?.value || '',
        ...bookmarkedFilter,
        min_versions: document.getElementById('mm_min_versions')?.value || '',
        newer_version: document.getElementById('mm_newer_version')?.value || '',
        min_size_gb: sizeBound('mm_min_size'),
        max_size_gb: sizeBound('mm_max_size'),
        ...previewLeastNsfwFilter,
        ...checkpointTypeFilter,
        ...commercialFilter,
        ...derivativesFilter,
        ...diffLicenseFilter,
        sort_by: document.getElementById('mm_sort_by')?.value || 'name',
        sort_order: document.getElementById('mm_sort_order')?.value || 'asc',
    };
    console.log('[ModelManager] Filters:', filters);
    return filters;
}

// What Type asks the server: the ticked types, the LoRA row as its six
// kinds; none while every type is asked for (#341). Checkpoint Type follows
// the same, so every row ticked is no type and no Trained or Merge.
function typeValues() {
    if (!typeList || typeList.everything()) return [];
    return typeList.values();
}

function typeFilterValue() {
    return typeValues().join(',');
}

// The Type box's text: the one picked, two by name, or how many.
function typeBoxText(list) {
    if (list.everything()) return 'All';
    const labels = list.labels();
    return labels.length <= 2 ? labels.join(', ') : `${labels.length} types`;
}

// The LoRA kinds as one row, or a row each, as the setting says (#341): the
// ticks carried over - a row for several ticked when any kind of it was.
function showLoraKinds(combined) {
    const panel = document.getElementById('mm_type_panel');
    if (!typeList || !panel) return;
    const one = [...panel.querySelectorAll('[data-lora-row]')];
    const each = [...panel.querySelectorAll('[data-lora-kind]')];
    typeList.replaceRows(combined ? one : each, combined ? each : one);
    syncCheckpointType('mm', typeValues());
}

// Update NSFW display text
function updateNsfwDisplay() {
    const display = document.getElementById('mm_nsfw_display');
    const useMax = document.getElementById('mm_nsfw_use_max')?.checked || false;
    const checkboxes = document.querySelectorAll('#mm_nsfw_panel input[type="checkbox"][value]');
    const selected = [];

    checkboxes.forEach(cb => {
        if (cb.checked) selected.push(cb.value);
    });

    if (useMax && selected.length > 0) {
        // Find highest level
        let maxIndex = -1;
        selected.forEach(level => {
            const idx = NSFW_LEVEL_ORDER.indexOf(level);
            if (idx > maxIndex) maxIndex = idx;
        });
        display.textContent = maxIndex >= 0 ? `Max: ${NSFW_LEVEL_ORDER[maxIndex]}` : 'None';
    } else {
        display.textContent = selected.length > 0 ? selected.join(', ') : 'None';
    }
    // Its menu button's whole text, on hover (#497).
    titleMenuButton(display.closest('button'));
    followFilters();                 // the ticks under Use max level follow the press a moment after its change
}

// Update Commercial Use display text
function updateCommercialDisplay() {
    const display = document.getElementById('mm_commercial_display');
    const checkboxes = document.querySelectorAll('#mm_commercial_panel input[type="checkbox"][value]');
    const selected = [];

    checkboxes.forEach(cb => {
        if (cb.checked) selected.push(cb.value);
    });

    // Show "All" if every option is selected or none; else how many, as the
    // permissions' names (#444) do not fit the box and their codes say little.
    if (selected.length === checkboxes.length || selected.length === 0) {
        display.textContent = 'All';
    } else {
        display.textContent = `${selected.length} of ${checkboxes.length}`;
    }
    // Its menu button's whole text, on hover (#497).
    titleMenuButton(display.closest('button'));
}

// Setup Commercial Use controls
function setupCommercialControls() {
    const checkboxes = document.querySelectorAll('#mm_commercial_panel input[type="checkbox"][value]');

    checkboxes.forEach(cb => {
        cb.addEventListener('change', updateCommercialDisplay);
    });

    commercialList = tickList({
        dropdown: document.getElementById('mm_commercial_dropdown'),
        panel: document.getElementById('mm_commercial_panel'),
        tab: 'model_manager_app',
    }, tabScope);
}

// Type: one row picked, or several with Select several (#341).
function setupTypeControls() {
    const panel = document.getElementById('mm_type_panel');
    if (!panel) return;
    typeList = tickList({
        dropdown: document.getElementById('mm_type_dropdown'),
        panel,
        display: document.getElementById('mm_type_display'),
        several: document.getElementById('mm_type_several'),
        text: typeBoxText,
        changed: () => {
            syncCheckpointType('mm', typeValues());
            drawPickMenus();
        },
        tab: 'model_manager_app',
    }, tabScope);
    syncCheckpointType('mm', typeValues());
    uiOptions().then(() => showLoraKinds(combineLoraKinds().on));
}

// Handle "Use max" checkbox toggle and level selection
function setupNsfwControls() {
    const useMaxCb = document.getElementById('mm_nsfw_use_max');
    const levelCheckboxes = document.querySelectorAll('#mm_nsfw_panel input[type="checkbox"][value]');

    if (!useMaxCb) return;

    // When "Use max" changes, update display
    useMaxCb.addEventListener('change', updateNsfwDisplay);

    // When a level checkbox changes
    levelCheckboxes.forEach(cb => {
        cb.addEventListener('change', (e) => {
            const useMax = useMaxCb.checked;

            if (useMax) {
                // In max mode: clicking a level always sets it as max
                const clickedLevel = e.target.value;
                const clickedIndex = NSFW_LEVEL_ORDER.indexOf(clickedLevel);

                // Use setTimeout to override after the default toggle
                tabScope.later(() => {
                    levelCheckboxes.forEach(otherCb => {
                        const otherIndex = NSFW_LEVEL_ORDER.indexOf(otherCb.value);
                        otherCb.checked = otherIndex <= clickedIndex;
                    });
                    updateNsfwDisplay();
                }, 0);
            } else {
                updateNsfwDisplay();
            }
        });
    });

    nsfwList = tickList({
        dropdown: document.getElementById('mm_nsfw_dropdown'),
        panel: document.getElementById('mm_nsfw_panel'),
        tab: 'model_manager_app',
    }, tabScope);
    updateNsfwDisplay();
}

// Options (#497): today's checkboxes in one list. The tick list only opens
// and closes it: its boxes carry no value, so it leaves their ticks alone.
function setupOptionsControls() {
    optionsList = tickList({
        dropdown: document.getElementById('mm_options_dropdown'),
        panel: document.getElementById('mm_options_panel'),
        tab: 'model_manager_app',
    }, tabScope);
    drawOptions();
}

// Set status message
function setStatus(message, isError = false) {
    const statusEl = document.getElementById('mm_status');
    if (statusEl) {
        statusEl.textContent = message;
        statusEl.className = 'model-manager-status' + (isError ? ' error' : '');
    }
}

/**
 * The grid's page loaded, once any load under way has ended: one asked for
 * meanwhile returns at once, and the grid would keep what that one drew.
 * With no page, the one the grid is on once that load is drawn: read
 * before, it was the page the person had just left with Next.
 */
async function loadModelsNow(page = null) {
    while (isLoading) await modelsLoad;
    return loadModels(page ?? currentPage);
}

// Load models from API. True once the page asked for is drawn.
async function loadModels(page = 1) {
    if (isLoading) return false;

    isLoading = true;
    let loaded;
    let drawn = false;
    modelsLoad = new Promise((resolve) => { loaded = resolve; });
    setStatus('Loading models...');

    const loadBtn = document.getElementById('mm_load_btn');
    if (loadBtn) loadBtn.disabled = true;

    try {
        // The preview checkbox's default has to be in place before the
        // first load reads it, and the saved search's filters.
        await ensureFilterDefaults();
        await savedFiltersReady;
        // Cards draw with the settings' image size (#192): its answer first.
        await uiOptions();

        // No page_size: the server uses the Models per page setting.
        const filters = getFilters();
        resultsBy = askedBy();
        filters.page = page;
        filters.pinned = gridTab === 'pinned';
        const data = await apiCall({ endpoint: '/model-manager/models', params: filters });

        if (data.success) {
            // Apply card size from API response
            if (data.card_width && data.card_height) {
                cardSize.apply(data.card_width, data.card_height);
            }

            // Initialize preview_least_nsfw checkbox from setting on first load
            if (!previewLeastNsfwInitialized && data.preview_least_nsfw_setting !== undefined) {
                previewSetting = Boolean(data.preview_least_nsfw_setting);
                if (setPreviewCheckboxFrom(data.preview_least_nsfw_setting)) {
                    console.log(`[ModelManager] Initialized NSFW preview checkbox from setting `
                        + `preview_least_nsfw=${data.preview_least_nsfw_setting}`);
                }
                previewLeastNsfwInitialized = true;
            }

            currentModels = data.models;
            currentPage = data.page || 1;
            pageSize = data.page_size || data.models.length || 1;
            totalModels = data.total || 0;
            totalPages = Math.max(1, Math.ceil(totalModels / pageSize));

            gridTabCounts = data.tab_counts || null;
            gridLoaded = true;
            updateGridTabs();
            renderModelGrid(data.models);
            // The panel stays on what it opened; its card is marked again
            // when the new page holds it (#388).
            markOpenCard();
            updatePaginationStatus();
            drawn = true;
        } else {
            setStatus('Error: ' + (data.error || 'Unknown error'), true);
        }
    } catch (error) {
        console.error('[ModelManager] Load error:', error);
        setStatus('Error loading models: ' + error.message, true);
    } finally {
        isLoading = false;
        if (loadBtn) loadBtn.disabled = false;
        loaded();
        followFilters();             // a filter changed while it loaded
    }
    return drawn;
}

async function ensureFilterDefaults() {
    if (filterDefaultsPromise) {
        await filterDefaultsPromise;
        return;
    }

    filterDefaultsPromise = (async () => {
        try {
            const data = await apiCall({ endpoint: '/model-manager/filter-defaults' });
            if (data.success) {
                if (data.card_width && data.card_height) {
                    cardSize.apply(Number(data.card_width), Number(data.card_height));
                }

                if (data.preview_least_nsfw !== undefined) previewSetting = Boolean(data.preview_least_nsfw);
                if (!previewLeastNsfwInitialized && !previewLeastNsfwUserTouched && data.preview_least_nsfw !== undefined) {
                    if (setPreviewCheckboxFrom(data.preview_least_nsfw)) {
                        previewLeastNsfwInitialized = true;
                        console.log(`[ModelManager] Initialized NSFW preview default: `
                            + `preview_least_nsfw=${Boolean(data.preview_least_nsfw)}`);
                    }
                }
            }
        } catch (e) {
            console.warn('[ModelManager] Failed to load filter defaults:', e);
        }
    })();

    await filterDefaultsPromise;
}

// Update status with pagination info
function updatePaginationStatus() {
    const start = (currentPage - 1) * pageSize + 1;
    const end = Math.min(currentPage * pageSize, totalModels);
    setStatus(`Showing ${start}-${end} of ${totalModels} models (Page ${currentPage}/${totalPages})`);
}

// Navigate to previous page
function prevPage() {
    if (currentPage > 1 && !isLoading) {
        loadModels(currentPage - 1);
    }
}

// Navigate to next page
function nextPage() {
    if (currentPage < totalPages && !isLoading) {
        loadModels(currentPage + 1);
    }
}

// Navigate to specific page
function goToPage(page) {
    if (page >= 1 && page <= totalPages && page !== currentPage && !isLoading) {
        loadModels(page);
    }
}

// NSFW level -> the card's class, by the integer bitmask (1=PG, 2=PG-13,
// 4=R, 8=X, 16=XXX); PG has none.
function nsfwCardClass(level) {
    if (level >= 16) return 'nsfw-xxx';
    if (level >= 8) return 'nsfw-x';
    if (level >= 4) return 'nsfw-r';
    if (level >= 2) return 'nsfw-pg13';
    return '';
}

/**
 * A library model as a card: what renderModelCard() is to show. The preview
 * was chosen by the server, by the card thumbnail setting.
 */
function mmCard(model, index) {
    const src = cardMediaUrl(model.preview_url, null, cardSize.width, null, asUploaded().cards);
    const versions = model.local_version_count || 1;
    return renderModelCard({
        index,
        action: 'modelManager.selectModel',
        name: model.display_name,
        media: { src, video: isVideoUrl({ url: src }), original: originalMediaUrl(model.preview_url),
                 play: cardVideos().play, poster: videoPosterUrl(src) },
        classes: [model.has_civitai_data ? 'has-civitai' : 'no-civitai', nsfwCardClass(model.nsfw_level || 1)],
        data: { 'model-id': model.model_id || '' },
        overlays: [
            ...(model.has_civitai_data ? [] : [{ cls: 'no-data-overlay', text: 'No Civitai Data' }]),
            ...(model.is_bookmarked ? [{ cls: 'mm-bookmark-indicator', text: '★', title: 'Bookmarked' }] : []),
            pinButton(model, index, 'mm-pin-btn'),
        ],
        badges: [
            { cls: 'type-badge', text: model.model_type || 'Unknown', title: model.model_type || 'Unknown' },
            ...(model.base_model ? [{ cls: 'base-model', text: model.base_model, title: model.base_model }] : []),
            // Only when several versions are on disk.
            // "×3", not "v3", which read as version 3 (#208).
            ...(versions > 1 ? [{ cls: 'versions-badge', text: `×${versions}`,
                                  title: `${versions} versions of this model are on disk` }] : []),
            // Civitai lists a version newer than any held (#218).
            ...newerVersionsBadge(model),
        ],
        stats: [
            { text: formatFileSize(model.file_size) },
            // Civitai retired star ratings; thumbs are what it reports now.
            { html: renderThumbs(model.thumbs_up, model.thumbs_down) },
            ...(model.download_count > 0 ? [{ text: `↓ ${formatNumber(model.download_count)}`, title: 'Downloads' }] : []),
        ],
    });
}

// ---------------------------------------------------------------- grid tabs
// The grid's two tabs: the pinned models, and the rest. The page opens on
// Unpinned; the search and filters apply to both, and each tab says how many
// match them. A card pinned or unpinned stays where it is until the grid
// loads again, as pinning always has; the counts follow at once. A tab
// changes what the loaded grid shows: before Load Models it loads nothing.
let gridTab = 'others';
// Filled from the saved search, once bindElements() has asked for it.
let savedFiltersReady = Promise.resolve(false);
let gridTabCounts = null;
let gridLoaded = false;

function updateGridTabs() {
    document.querySelectorAll('#mm_grid_tabs [data-grid-tab]').forEach((tab) => {
        const which = tab.dataset.gridTab;
        tab.classList.toggle('active', which === gridTab);
        tab.setAttribute('aria-selected', String(which === gridTab));
        const count = tab.querySelector('[data-grid-count]');
        if (count) count.textContent = gridTabCounts ? `(${Number(gridTabCounts[which] ?? 0).toLocaleString()})` : '';
    });
}

work.listen(document, 'click', (event) => {
    const tab = event.target.closest?.('#mm_grid_tabs [data-grid-tab]');
    if (!tab || tab.dataset.gridTab === gridTab || isLoading) return;
    gridTab = tab.dataset.gridTab;
    updateGridTabs();
    if (gridLoaded) loadModels(1);
});

// Render model grid
function renderModelGrid(models) {
    renderSharedGrid({
        gridId: 'mm_grid',
        cards: (models || []).map((model, index) => mmCard(model, index)),
        empty: !gridLoaded ? "Click 'Load Models' to browse your models." : gridTab === 'pinned'
            ? 'No pinned models match your filters. Pin a model with the 📌 on its card to keep it in this tab.'
            : 'No models found matching your filters.',
        // The library's page count is known: the server gives the total.
        pagination: totalPages > 1 ? renderGridPagination({
            current: currentPage, last: totalPages, hasNext: currentPage < totalPages,
            goTo: 'modelManager.goToPage', prev: 'modelManager.prevPage', next: 'modelManager.nextPage',
        }) : '',
    });
}

/**
 * Which model a card is: its Civitai model, else its file - as the server
 * groups a card, and a pin is set. Only ever used to find the open model's
 * card on the page drawn; the panel itself acts on its own copy (#388).
 */
function modelKey(model) {
    if (!model) return null;
    return model.model_id ? `model:${model.model_id}` : `file:${model.file_path}`;
}

/** The records of a model: the panel's copy, if it is the one open, and its card's on the page drawn. */
function copiesOf(model) {
    const key = modelKey(model);
    const copies = new Set(currentModels.filter((m) => modelKey(m) === key));
    if (key !== null && modelKey(openModel) === key) copies.add(openModel);
    if (model) copies.add(model);
    return [...copies];
}

/**
 * Mark the open model's card, in this tab's grid alone: the Civitai Browser
 * marks its own open card the same way, and clearing every card on the page
 * cleared it (#388).
 */
function markOpenCard() {
    const key = modelKey(openModel);
    document.querySelectorAll('#mm_grid .model-card').forEach((card) => {
        const shown = currentModels[Number(card.dataset.index)];
        card.classList.toggle('selected', key !== null && modelKey(shown) === key);
    });
}

// Select a model: the card at that place in the page drawn.
async function selectModel(index) {
    const model = currentModels[index];
    if (!model) return;
    await openRecord(model);
}

/** Open a model in the details panel: the copy every panel action reads until another is opened. */
async function openRecord(model) {
    openModel = model;
    absentFiles = new Map();
    absentLoadsHere = true;

    // Reset image state
    imageGallery.images = [];
    currentVersionId = null;
    currentModelPath = model.file_path;
    imageGallery.pages = [];
    filteredImageCount = 0;
    resetGenerations();
    // Each model's gallery starts from the settings; its switches then last
    // while this model is open - as in the Civitai Browser.
    nsfwModeInitialized = false;
    hidePromptlessInitialised = false;
    // At once: the last model's gallery stayed up while this one's versions
    // and details were asked for, as if the click had done nothing.
    showGalleryLoading('mm_images');

    // Reset version state
    currentVersions = [];
    selectedVersionIndex = 0;
    civitaiVersions = [];
    versionsSyncedAt = null;
    remoteVersionId = null;
    remoteFileIndex = null;
    modelDescription = '';

    markOpenCard();

    // The model's versions: the local ones when there are several, and every
    // one Civitai lists. Neither asks Civitai.
    if (model.model_id) {
        try {
            const versionsData = await apiCall({ endpoint: '/model-manager/models/versions', params: { model_id: model.model_id } });
            if (openModel !== model) return;  // another model was opened meanwhile
            if (versionsData.success && versionsData.versions) {
                if (versionsData.versions.length > 1) {
                    currentVersions = versionsData.versions;
                    // Find current version in list (it should be there since it's the latest)
                    selectedVersionIndex = currentVersions.findIndex(v => v.file_path === model.file_path);
                    if (selectedVersionIndex < 0) selectedVersionIndex = 0;
                }
                civitaiVersions = versionsData.civitai_versions || [];
                versionsSyncedAt = versionsData.versions_synced_at || null;
                console.log(`[ModelManager] Loaded ${versionsData.versions.length} local and ${civitaiVersions.length} listed versions for model ${model.model_id}`);
            }
        } catch (error) {
            console.error('[ModelManager] Failed to load versions:', error);
        }
    }

    // Show basic details immediately (with version selector if applicable)
    renderModelDetails(model);

    // Load full details for the selected version
    await loadVersionDetails(model.file_path);
}

// Load details for a specific version
async function loadVersionDetails(filePath) {
    try {
        // Until the first answer, neither is sent: the server then goes by
        // the settings and says what it chose. Sending the defaults here
        // meant the settings were never read at all.
        const params = {
            path: filePath,
            nsfw_images: nsfwModeInitialized ? nsfwMode : undefined,
            hide_promptless_images: hidePromptlessInitialised ? hidePromptlessImages : undefined,
        };
        const request = ++imagesRequest;
        const data = await apiCall({ endpoint: '/model-manager/models/details', params });
        if (request !== imagesRequest) return;  // superseded by a newer load
        if (data.success && data.model) {
            takeAbsence(filePath, data.model);
            // Store version ID for load-more
            if (data.model.civitai_version) {
                currentVersionId = data.model.civitai_version.id;
            }

            // Update description if available
            if (data.model.civitai_model?.description) {
                modelDescription = data.model.civitai_model.description;
                updateDescription(data.model.civitai_model.description);
            }

            // The gallery's totals now, its first page after: page 1 may be
            // fetched from Civitai, and the details do not wait for it.
            imageGallery.images = [];
            imageGallery.pages = [];
            const imagesState = data.model.images_state || {};
            applyImagesState(imagesState);
            generationsCount = data.model.generations_count || 0;

            if (!hidePromptlessInitialised && imagesState.hide_promptless_images !== undefined) {
                hidePromptlessImages = imagesState.hide_promptless_images;
                hidePromptlessInitialised = true;
            }

            // The NSFW switch's mode from the setting, on first load
            if (!nsfwModeInitialized && imagesState.nsfw_images !== undefined) {
                nsfwMode = imagesState.nsfw_images;
                nsfwModeInitialized = true;
                console.log(`[ModelManager] Initialized the NSFW switch: ${nsfwMode}`);
            }

            updateImagesCountCell();
            await loadGalleryPage(1);
        } else {
            sayGalleryFailed(data.error || 'the model\'s details did not come');
        }
    } catch (error) {
        console.error('[ModelManager] Failed to load model details:', error);
        updateImagesCountCell();  // Update even on error to show "None"
        sayGalleryFailed(error.message);
    }
}

/**
 * Take the gallery's state from the server's images_state: what Civitai has
 * left, the counts the banner states, and where the loaded images start. Every
 * page carries it, so the counts are always those of the images drawn.
 */
function applyImagesState(state) {
    currentVersionId = state.version_id || null;
    totalImageCount = state.total_count || 0;
    filteredImageCount = state.filtered_count || 0;
    hiddenImageCount = state.hidden_nsfw ?? state.hidden_count ?? 0;
    hiddenSafeCount = state.hidden_safe || 0;
    hiddenPromptlessCount = state.hidden_promptless || 0;
    hiddenByBothCount = state.hidden_both || 0;
    hiddenMineCount = state.hidden_mine || 0;
    nsfwImageCount = state.nsfw_count || 0;
    safeImageCount = state.safe_count || 0;
    promptlessImageCount = state.promptless_count || 0;
    promptlessImageTotal = state.promptless_total ?? null;
}

/**
 * Fetch page `number` of the open version's gallery, through its two
 * switches, and draw it: added to the list after the pages loaded - Load
 * more - or as the first, replacing them. The server fills a page the
 * library cannot from Civitai first, so this can wait on Civitai.
 *
 * @returns {Promise<boolean>} whether the page arrived and was drawn
 */
async function loadGalleryPage(number, { append = false } = {}) {
    const versionId = currentVersionId;
    if (!versionId) {
        renderModelImages();
        return false;
    }
    const request = ++imagesRequest;
    // What it waits on, where its loading shows: Load More's under its
    // button, a first page's over the gallery - this request's alone (#132).
    const status = statusSayer((text) => {
        if (request !== imagesRequest) return;
        if (append) imageGallery.say(text);
        else sayGalleryLoading('mm_images', text);
    });
    try {
        const data = await apiCallTelling({ endpoint: '/model-manager/images/gallery-page', params: {
            version_id: versionId, page: number,
            nsfw_images: nsfwMode, hide_promptless_images: hidePromptlessImages,
        }, onStatus: status.say });
        status.done();
        if (request !== imagesRequest || versionId !== currentVersionId) return false;
        if (!data.success) {
            console.error('[ModelManager] Failed to load images:', data.error);
            if (append) imageGallery.error = `Page ${number} could not be loaded: ${data.error || 'no answer'}`;
            else sayGalleryFailed(data.error || 'no answer');
            return false;
        }
        imageGallery.error = '';
        applyImagesState(data.images_state || {});
        const { page, images } = imageGallery.take(data, { append, number });
        if (append) imageGallery.append(page, images);
        else renderModelImages();
        updateImagesCountCell();
        return true;
    } catch (error) {
        status.done();
        console.error('[ModelManager] Failed to load images:', error);
        if (append) imageGallery.error = `Page ${number} could not be loaded: ${error.message}`;
        else sayGalleryFailed(error.message);
        return false;
    }
}

/** A first page that did not come: said in the gallery - it used to be the console's alone. */
function sayGalleryFailed(why) {
    dimGalleryWhileLoading('mm_images', false);
    const container = document.getElementById('mm_images');
    container?.querySelector(':scope > .mm-loading-bar')?.remove();
    container?.querySelector(':scope > .mm-images-loading')?.remove();
    container?.insertAdjacentHTML('afterbegin',
        `<div class="mm-images-error">The images could not be loaded: ${escapeHtml(why)}</div>`);
}

/**
 * A gallery switch changed: the version's details and first page again,
 * the images meanwhile dimmed under the bar - it used to show nothing until
 * they came.
 */
async function reloadGalleryForSwitch() {
    if (!currentModelPath) return;
    dimGalleryWhileLoading('mm_images', true);
    try {
        await loadVersionDetails(currentModelPath);
        await scrollToImagesTop('mm_images');
        if (galleryTab === 'generations') await loadGenerationsPage(1);
    } finally {
        dimGalleryWhileLoading('mm_images', false);
    }
}

// The no-prompt switch. It reads "Show images without prompts", as the Civitai
// Browser's does, while the server is still asked whether to *hide* them -
// hide_promptless_images. This is the one place the two meet. It reloads,
// because the filtering is done in SQL: the hidden images are not in the page
// to be revealed.
async function toggleShowPromptless(showPromptless) {
    hidePromptlessImages = !showPromptless;
    hidePromptlessInitialised = true;
    await reloadGalleryForSwitch();
}

// The gallery's NSFW switch, its three buttons (#363): the mode pressed, for
// both of a model's galleries.
async function setNsfwMode(mode) {
    nsfwMode = mode;
    nsfwModeInitialized = true;
    await reloadGalleryForSwitch();
}

// Update the images count cell in the Information table
function updateImagesCountCell() {
    const cell = document.getElementById('mm_images_count_cell');
    if (!cell) return;

    // The images the switches let through, loaded or not.
    cell.textContent = filteredImageCount > 0 ? `${filteredImageCount}` : 'None';
}

// Switch to a different version within the same model group
async function selectVersion(versionIndex) {
    if (versionIndex < 0 || versionIndex >= currentVersions.length) return;
    if (versionIndex === selectedVersionIndex) return;

    selectedVersionIndex = versionIndex;
    const version = currentVersions[versionIndex];
    currentModelPath = version.file_path;

    // Reset image state
    imageGallery.images = [];
    currentVersionId = null;
    imageGallery.pages = [];
    filteredImageCount = 0;
    resetGenerations();

    // Update version selector UI
    updateVersionSelectorUI();

    // Update version-specific info in details panel
    updateVersionInfo(version);
    // Its line and buttons at once: the last answer named every file (#418).
    drawAbsence();

    // Load details for new version - its gallery saying so meanwhile.
    if (document.getElementById('mm_images')?.style.display !== 'none') showGalleryLoading('mm_images');
    await loadVersionDetails(version.file_path);
}

/**
 * A version's files, when it has several - an fp16 and an fp32, a .pt and a
 * .safetensors, one file in two WebUIs' folders: a row each, a column a fact,
 * the one Send uses (send_plan.send_files) marked, and a delete. Nothing to
 * pick: the galleries are the version's, and which file Send uses is decided
 * by what each is and where it is (#133).
 */
/** A file in a folder this WebUI does not load, tagged so, saying why (#195); nothing for one it loads. */
function ignoredFileTag(file) {
    if (!file?.ignored_because) return '';
    const tag = ignoredTag(file.ignored_because);
    return ` <span class="ignored-tag" title="${escapeHtml(tag.why)}">${escapeHtml(tag.label)}</span>`;
}

/** The File row's path, shortened, and its tag. */
function filePathCell(file) {
    return escapeHtml(shortenFilePath(file.file_path)) + ignoredFileTag(file);
}

function renderFilesSection(shown) {
    const files = versionFiles(shown);
    if (files.length < 2) return '';
    const model = openModel || {};
    const rows = files.map((f) => {
        const folder = shortenFilePath((f.file_path || '').replace(/[\\/][^\\/]*$/, ''));
        return `<tr>
            <td>${escapeHtml(f.file_type || model.civitai_type || 'Unknown')}</td>
            <td title="${escapeHtml(f.file_path)}">${escapeHtml(f.file_name)}${ignoredFileTag(f)}${absentFileTag(f)}</td>
            <td>${formatFileSize(f.file_size)}</td>
            <td>${formatDate(f.file_modified)}</td>
            <td title="${escapeHtml(f.file_path)}">${escapeHtml(folder)}</td>
            <td>${f.send_uses ? '<span title="Send to txt2img uses this file">✓</span>' : ''}</td>
            <td>${f.civitai_file_id ? escapeHtml(String(f.civitai_file_id)) : '—'}</td>
            <td><button class="mm-btn danger mm-btn-small mm-file-delete" data-action="modelManager.deleteFile"
                        data-index="${currentVersions.indexOf(f)}"${whyAbsent(f) ? ' disabled' : ''}
                        title="${escapeHtml(whyAbsent(f) ? ABSENT_TITLES[whyAbsent(f)]
                                                         : 'Delete this file, and its metadata files')}">🗑</button></td>
        </tr>`;
    }).join('');
    return `<div class="detail-section"><h4>Files (${files.length})</h4>
                <table class="mm-files-table">
                    <thead><tr><th>Type</th><th>Name</th><th>Size</th><th>Modified</th><th>Folder</th>
                               <th>Send</th><th>File ID</th><th></th></tr></thead>
                    <tbody>${rows}</tbody>
                </table></div>`;
}

/** What the panel says of the shown version's files: its Files list, or the rows about its one file. */
function updateFileFacts(version) {
    const pathCell = document.querySelector('#mm_details .file-path-cell');
    if (pathCell) {
        const html = filePathCell(version);
        if (pathCell.innerHTML !== html) pathCell.innerHTML = html;
    }
    document.querySelectorAll('#mm_details .mm-file-fact').forEach((row) => {
        const label = row.querySelector('td:first-child')?.textContent;
        const value = row.querySelector('td:last-child');
        if (label === 'File Size') value.textContent = formatFileSize(version.file_size);
        else if (label === 'Modified') value.textContent = formatDate(version.file_modified);
    });
    const filesSlot = document.querySelector('#mm_details .mm-files-slot');
    if (filesSlot) filesSlot.innerHTML = renderFilesSection(version);
    showFileFacts(version);
}

/**
 * One file of a version of several, deleted: its row goes and nothing else
 * changes - the version, its galleries, the card and the panel stay open.
 * Shown, its sibling is shown instead; the panel's copy and the grid's
 * card, each that named it, name the sibling, so their actions find a file
 * there.
 */
function forgetFile(file) {
    const model = openModel;
    const sibling = currentVersions.find((f) => f !== file && sameVersion(f, file));
    if (!model || !sibling) return false;
    const shown = shownVersion(model);
    currentVersions = currentVersions.filter((f) => f !== file);
    for (const copy of copiesOf(model).filter((c) => c.file_path === file.file_path)) {
        for (const key of ['file_path', 'file_name', 'file_size', 'file_modified', 'file_extension', 'file_hashes',
                           'file_type', 'identified_by', 'architecture']) copy[key] = sibling[key];
    }
    if (currentVersions.length < 2) currentVersions = [];
    const now = shown === file ? sibling : shown;
    selectedVersionIndex = currentVersions.length ? currentVersions.indexOf(now) : 0;
    if (shown === file) currentModelPath = sibling.file_path;
    // The pills point into currentVersions by place: drawn again.
    const selector = document.querySelector('#mm_details .mm-version-selector');
    if (selector) selector.outerHTML = renderVersionSelector();
    updateFileFacts(shownVersion(model));
    // The file shown now may be one not there (#418).
    drawAbsence();
    return true;
}

/** The Information table's rows about one file, drawn for a version of one. */
function showFileFacts(version) {
    const single = versionFiles(version).length < 2;
    document.querySelectorAll('#mm_details .mm-file-fact').forEach((row) => {
        const display = single ? '' : 'none';
        if (row.style.display !== display) row.style.display = display;
    });
}

// Update version selector pills UI
function updateVersionSelectorUI() {
    document.querySelectorAll('#mm_details .mm-version-pill').forEach((pill) => {
        const entry = pillEntries[Number(pill.dataset.pill)];
        pill.classList.toggle('active', !!entry && isShownPill(entry));
    });
}

/**
 * The Type row: what the file is, read from it. Where Civitai lists it as
 * something else - a VAE shared as a "Checkpoint" - that is said too, so a
 * model that moved under the Type filter explains itself. A file not read
 * yet shows Civitai's type alone, as the filter uses it.
 */
function typeText(entry, civitaiType) {
    const own = entry.file_type;
    if (!own) return escapeHtml(civitaiType || entry.model_type || 'Unknown');
    const listed = civitaiType && civitaiType !== own
        ? ` <span class="mm-type-civitai">(listed on Civitai as ${escapeHtml(civitaiType)})</span>` : '';
    return escapeHtml(own) + listed;
}

/** What decided the file's type, as the Type row's tooltip. */
function typeTitle(entry) {
    return entry.identified_by ? ` title="${escapeHtml('Read from the file: ' + entry.identified_by)}"` : '';
}

// Update version-specific info in details panel
function updateVersionInfo(version) {
    updateFileFacts(version);

    // Update the published date
    document.querySelectorAll('.detail-table tr').forEach(row => {
        const label = row.querySelector('td:first-child');
        const value = row.querySelector('td:last-child');
        if (label?.textContent === 'Published' && value && version.published_at) {
            value.textContent = formatDate(version.published_at);
        }
    });

    // The Show in Civitai Browser row beside it sends this id.
    const idCell = document.querySelector('.mm-version-id-cell');
    if (idCell && version.id) idCell.textContent = version.id;

    // One Civitai model can hold a VAE version and a text encoder version.
    const typeCell = document.querySelector('.mm-type-cell');
    if (typeCell) {
        const model = openModel || {};
        typeCell.innerHTML = typeText(version, model.civitai_type);
        if (version.identified_by) typeCell.title = 'Read from the file: ' + version.identified_by;
        else typeCell.removeAttribute('title');
    }

    // Update trigger words if different
    const triggerSection = document.querySelector('.trigger-words');
    if (triggerSection && version.trained_words && version.trained_words.length > 0) {
        triggerSection.innerHTML = version.trained_words.map(w =>
            `<span class="trigger-word" data-copy="${escapeHtml(w)}" title="Click to copy">${escapeHtml(w)}</span>`
        ).join('');
    }

    // Reset images count to loading state
    const imagesCell = document.getElementById('mm_images_count_cell');
    if (imagesCell) {
        imagesCell.textContent = 'Loading...';
    }
}

// Expand NSFW level bitmask to comma-separated labels (e.g., 5 -> "PG, R")
function expandNsfwLevel(level) {
    if (!level || typeof level !== 'number') return 'Unknown';

    const labels = NSFW_LEVELS.filter(([bit]) => level & bit).map(([, name]) => name);
    return labels.length > 0 ? labels.join(', ') : 'Unknown';
}

/** A path as the page shows it: from Forge's own folder (shownPath). */
function shortenFilePath(path) {
    return shownPath(path);
}

/** The model's files here: currentVersions, or the grid's entry when it has one. */
function localFiles() {
    return currentVersions.length ? currentVersions : [openModel || {}];
}

/** Two files of one version: the same file, or two of one Civitai version (#133). */
function sameVersion(a, b) {
    return a.file_path === b.file_path || (a.id != null && a.id === b.id);
}

/** The files of the version `file` is of: an fp16 and an fp32, a .safetensors and a .pt. */
function versionFiles(file) {
    return localFiles().filter((f) => sameVersion(f, file));
}

/** How many versions these files are: a version's files count once. */
function versionCount(files) {
    return new Set(files.map((f) => f.id ?? f.file_path)).size;
}

/**
 * The version pills: every version Civitai lists, in Civitai's order, with
 * the local ones marked; then any local version it does not list. With no
 * list recorded, the local versions alone, as before there was one. One pill
 * a version, however many files it has here.
 *
 * `local` is the index in currentVersions of the version's first file - or 0
 * for a model with one local file, which is the grid's entry itself - and
 * null for one not in the library.
 */
function versionPills() {
    const locals = localFiles();
    const entries = civitaiVersions.map((version) => {
        const local = locals.findIndex((l) => l.id != null && l.id === version.id);
        return { id: version.id, local: local >= 0 ? local : null, version };
    });
    locals.forEach((l, i) => {
        if (!entries.some((e) => e.local !== null && sameVersion(locals[e.local], l))) {
            entries.push({ id: l.id, local: i, version: null });
        }
    });
    return entries;
}

function isShownPill(entry) {
    if (remoteVersionId !== null) return entry.local === null && entry.id === remoteVersionId;
    const locals = localFiles();
    const shown = locals[currentVersions.length ? selectedVersionIndex : 0];
    return entry.local !== null && !!shown && sameVersion(locals[entry.local], shown);
}

/** "As Civitai listed them on ...": the list is only as fresh as the last sync. */
function renderVersionsNote() {
    if (!civitaiVersions.length) return '';
    const as = versionsSyncedAt
        ? `Versions as Civitai listed them on ${formatDay(versionsSyncedAt)}`
        : 'Versions as the model\'s files list them';
    return `<div class="mm-versions-note">${as}; this may not be up to date. `
        + 'Sync metadata with Civitai to get the latest.</div>';
}

// Render version selector pills
function renderVersionSelector() {
    pillEntries = versionPills();
    if (pillEntries.length <= 1) return '';

    const locals = localFiles();
    const anyRemote = pillEntries.some((e) => e.local === null);

    const pills = pillEntries.map((entry, index) => {
        const activeClass = isShownPill(entry) ? 'active' : '';
        if (entry.local === null) {
            const version = entry.version;
            const versionName = version.name || `v${index + 1}`;
            const paidNote = paidAccessLabel(version);
            // Civitai allows it only for generating on its site, as the last sync's lookup said (#229).
            const onSite = onSiteOnly(version);
            const tooltip = `${versionName}\nBase: ${version.baseModel || 'Unknown'}\nNot downloaded`
                + `${onSite ? `\nOn-site only: ${ON_SITE_ONLY.charAt(0).toLowerCase()}${ON_SITE_ONLY.slice(1)}` : ''}`
                + `${paidNote ? '\n' + paidNote : ''}`;
            const sign = onSite ? ' \u2601\uFE0E' : isPaid(version) ? ' ⬥' : '';
            return `<button class="mm-version-pill ${activeClass} ${isPaid(version) ? 'paid' : ''}${onSite ? ' onsite' : ''}" data-pill="${index}"
                           data-action="modelManager.selectPill" data-index="${index}"
                           title="${escapeHtml(tooltip)}">${escapeHtml(versionName)}${sign}</button>`;
        }
        const version = locals[entry.local];
        const versionName = version.version_name || `v${index + 1}`;
        const fileName = version.file_name ? version.file_name.replace(/\.(safetensors|sft|gguf|ckpt|pt|pth|bin)$/i, '') : '';
        const displayName = version.version_name ? versionName : fileName;
        const tooltip = [versionName, ...versionFiles(version).map((f) =>
            `${f.file_name} (${formatFileSize(f.file_size)})`)].join('\n');
        // Only worth marking when some are not downloaded.
        const owned = anyRemote ? ' owned' : '';

        return `<button class="mm-version-pill ${activeClass}${owned}" data-pill="${index}"
                       data-action="modelManager.selectPill" data-index="${index}"
                       title="${escapeHtml(tooltip)}">${escapeHtml(displayName)}${anyRemote ? ' ✓' : ''}</button>`;
    }).join('');

    const heading = anyRemote
        ? `Versions (${pillEntries.length}, ${versionCount(locals)} downloaded)`
        : `Local Versions (${pillEntries.length})`;

    return `
        <div class="detail-section mm-version-selector">
            <h4>${heading}</h4>
            <div class="mm-version-pills">
                ${pills}
            </div>
            ${renderVersionsNote()}
        </div>
    `;
}

/**
 * A pill was clicked. A local version is shown as it always was; one not in
 * the library is shown as the Civitai Browser shows it, with a Download.
 */
async function selectPill(index) {
    const entry = pillEntries[index];
    if (!entry) return;
    if (entry.local === null) {
        if (remoteVersionId === entry.id) return;
        remoteVersionId = entry.id;
        remoteFileIndex = null;
        renderRemoteVersion();
        return;
    }
    if (remoteVersionId !== null) {
        // The remote view replaced the panel and hid the gallery: draw the
        // local one again, then select the version in it.
        remoteVersionId = null;
        const model = openModel;
        if (!currentVersions.length) {
            currentModelPath = model.file_path;
            resetImageState();
            renderModelDetails(model);
            await loadVersionDetails(model.file_path);
            return;
        }
        const wanted = entry.local;
        selectedVersionIndex = currentVersions.findIndex((v) => v.file_path === model.file_path);
        renderModelDetails(model);
        if (wanted === selectedVersionIndex) {
            currentModelPath = model.file_path;
            resetImageState();
            await loadVersionDetails(model.file_path);
            return;
        }
        await selectVersion(wanted);
        return;
    }
    await selectVersion(entry.local);
}

function resetImageState() {
    imageGallery.images = [];
    currentVersionId = null;
    imageGallery.pages = [];
    filteredImageCount = 0;
}

/**
 * The pin: a card pinned comes first in the grid whenever it matches the
 * filters. On the card's corner, and beside the bookmark in its details, as
 * { cls, text, title, action, data } - an overlay of renderModelCard().
 */
function pinButton(model, index, cls) {
    const pinned = !!model?.is_pinned;
    // The panel's own pin, `index` null, names no place in the grid: it pins
    // the model the panel opened, whatever the grid shows now (#388).
    const panel = index === null;
    return { cls: `${cls}${pinned ? ' pinned' : ''}`, text: '📌',
             action: panel ? 'modelManager.togglePanelPin' : 'modelManager.togglePin',
             data: panel ? {} : { index: Number(index) },
             title: pinned ? 'Pinned: first whenever it matches the filters. Click to unpin.'
                           : 'Pin: show first whenever it matches the filters' };
}

/**
 * The header's buttons: the same for any version, but deleting needs a file.
 * View on Civitai opens the version shown, `versionId`, on the model's page.
 * It is a button, as its neighbours are: a link beside them, with the same
 * classes, did not look like them (data-open-url opens it, in core.mjs).
 */
function renderDetailHeader(model, { deletable = true, versionId = null } = {}) {
    const modelId = model.model_id || model.civitai_model_id;
    const civitaiUrl = modelId ? `https://civitai.com/models/${safeId(modelId)}`
        + (versionId ? `?modelVersionId=${safeId(versionId)}` : '') : '';
    const civitaiLink = civitaiUrl
        ? `<button class="mm-btn secondary mm-btn-small header-action" data-open-url="${escapeHtml(civitaiUrl)}"
                   title="Open this version on Civitai">View on Civitai</button>`
        : '';
    const isBookmarked = model.is_bookmarked || false;
    const bookmarkBtn = modelId
        ? `<button class="mm-bookmark-btn ${isBookmarked ? 'bookmarked' : ''}" data-action="modelManager.toggleBookmark"${dataAttributes({ modelId: safeId(modelId) })} title="${isBookmarked ? 'Remove bookmark' : 'Bookmark this model'}">${isBookmarked ? '★' : '☆'}</button>`
        : '';
    // The model's pin, whichever version the panel shows.
    const pin = pinButton(openModel, null, 'mm-bookmark-btn mm-pin-toggle');
    const pinBtn = openModel
        ? `<button class="${pin.cls}" data-action="${pin.action}"${dataAttributes(pin.data)} title="${escapeHtml(pin.title)}">${pin.text}</button>` : '';

    // Deleting sits with the other actions on the model, in the header. With
    // several versions, the one shown and all of them are separate choices;
    // one file of a version of several is deleted from its Files list.
    const deleteButton = (scope, label, title) =>
        `<button class="mm-btn danger mm-btn-small header-action" data-action="modelManager.deleteModel" data-scope="${scope}" title="${title}">${label}</button>`;
    const versions = versionCount(localFiles());
    const deleteButtons = !deletable ? ''
        : versions > 1
        ? deleteButton('version', 'Delete Current Model Version', 'Delete the version shown here, and its files')
          + deleteButton('all', 'Delete All Model Versions', `Delete all ${versions} versions of this model, and their files`)
        : deleteButton('all', 'Delete Model', 'Delete this model, and its files');

    return `
            <div class="detail-header">
                <h3>${escapeHtml(model.display_name)}</h3>
                ${bookmarkBtn}
                ${pinBtn}
                ${civitaiLink}
                ${modelId ? `<button class="mm-btn primary mm-btn-small header-action" data-action="modelManager.syncModel" title="Force sync this model">Sync</button>` : ''}
                ${deleteButtons}
                <button class="close-details" data-action="modelManager.closeDetails">×</button>
            </div>`;
}

/** Why a file of the open model is not there - "unseen" or "gone" - or undefined (#418). */
function whyAbsent(file) {
    return file?.file_path ? absentFiles.get(file.file_path) : undefined;
}

// The titles of Delete, Sync and a file's own delete where none of their files is there.
// The box forgets every file not there at that moment, on every drive (#389):
// said, so a drive asleep elsewhere is connected first.
const FORGET_BOX = 'To forget it, tick "Also forget files whose drive or folder is not there" in the Sync dialog, '
                   + 'with your other drives and shares connected: it forgets every file not there at that moment. '
                   + 'A sync that finds no file at all forgets nothing.';
const ABSENT_TITLES = {
    unseen: `This file's drive or folder is not there: nothing to delete. ${FORGET_BOX}`,
    gone: 'This file is no longer on disk: nothing to delete. The next sync from the dialog forgets it.',
};
const ABSENT_SYNC_TITLES = {
    unseen: `This model's drive or folder is not there: nothing to sync. ${FORGET_BOX}`,
    gone: 'This model\'s files are no longer on disk: nothing to sync. The next sync from the dialog forgets them.',
};
// A Files list row's tag, whoever's folder the file is in.
const ABSENT_TAG_TITLES = {
    unseen: (path) => `Its drive or folder is not there now: ${path}.`,
    gone: (path) => `No longer on disk: ${path}. The next sync from the dialog forgets it.`,
};

/** A file not there, tagged so in the Files list (#418). */
function absentFileTag(file) {
    const why = whyAbsent(file);
    if (!why) return '';
    const label = why === 'unseen' ? 'Drive or folder not there' : 'Not on disk';
    return ` <span class="ignored-tag mm-absent-tag" title="${escapeHtml(ABSENT_TAG_TITLES[why](file.file_path))}">${label}</span>`;
}

// The line under the panel's header for a shown file not there.
const ABSENT_LINE = {
    unseen: (path) => `The drive or folder this file was in is not there now: ${path}. `
                      + (absentLoadsHere ? 'What is shown is what the library kept. Connect the drive, and everything works again.'
                                         : 'It is in a folder this WebUI does not load - another WebUI\'s, sharing this '
                                           + 'library - and what is shown is what the library kept.'),
    gone: (path) => `This file is no longer on disk: ${path}. The next sync from the dialog forgets it.`,
};

/** A details answer: which of the open model's files are not there (#418), then the panel drawn by it. */
function takeAbsence(path, answer) {
    absentFiles = new Map(Object.entries(answer.files_absent || {}));
    if (answer.absent) absentFiles.set(path, answer.absent);
    absentLoadsHere = answer.loads_here !== false;
    drawAbsence();
}

/**
 * The panel as its files' absence says: the line for the shown file, the
 * Files list's tags, and Delete and Sync greyed, saying why, where none of
 * the files they would act on is there - pressable again where one is.
 */
function drawAbsence() {
    if (!openModel) return;
    const shown = shownVersion(openModel);
    const why = whyAbsent(shown);
    const note = document.getElementById('mm_absent_note');
    if (note) {
        if (note.hidden !== !why) note.hidden = !why;
        setText(note.querySelector('.mm-absent-text'), why ? ABSENT_LINE[why](shown.file_path) : '');
    }
    const slot = document.querySelector('#mm_details .mm-files-slot');
    const files = renderFilesSection(shown);
    if (slot && slot.innerHTML !== files) slot.innerHTML = files;
    document.querySelectorAll('#mm_details .detail-header [data-action="modelManager.deleteModel"]').forEach((button) => {
        const away = deleteTargets(button.dataset.scope).map(whyAbsent);
        greyFor(button, away.every(Boolean) ? ABSENT_TITLES[away.includes('unseen') ? 'unseen' : 'gone'] : null);
    });
    const sync = document.querySelector('#mm_details .detail-header [data-action="modelManager.syncModel"]');
    if (sync) {
        const away = localFiles().map(whyAbsent);
        greyFor(sync, away.every(Boolean) ? ABSENT_SYNC_TITLES[away.includes('unseen') ? 'unseen' : 'gone'] : null);
    }
}

/** A button greyed with `why` as its title, or pressable with the title it was drawn with. */
function greyFor(button, why) {
    if (!('usualTitle' in button.dataset)) button.dataset.usualTitle = button.title || '';
    const title = why || button.dataset.usualTitle;
    if (button.disabled !== Boolean(why)) button.disabled = Boolean(why);
    if (button.title !== title) button.title = title;
}

/** What a Delete of `scope` would delete: the version shown's files, all the model's, or one file. */
function deleteTargets(scope, file = null) {
    const shown = file || shownVersion(openModel);
    return scope === 'all' ? localFiles().slice() : scope === 'file' ? [shown] : versionFiles(shown);
}

/**
 * A version not in the library, as the Civitai Browser shows one: what it is
 * and a Download, from what was recorded at the last sync. It has no gallery
 * here - that is fetched for a file - so the one below is hidden.
 */
function renderRemoteVersion() {
    const container = document.getElementById('mm_details');
    const model = openModel;
    const version = civitaiVersions.find((v) => v.id === remoteVersionId);
    if (!container || !model || !version) return;

    const modelId = model.model_id;
    const files = version.files || [];
    const fileIndex = remoteFileIndex !== null && remoteFileIndex < files.length
        ? remoteFileIndex : primaryFileIndex(version);
    const file = files[fileIndex];
    const paidLabel = paidAccessLabel(version);

    const trainedWords = version.trainedWords && version.trainedWords.length > 0
        ? `<div class="detail-section">
             <h4>Trigger Words</h4>
             <div class="trigger-words">
               ${version.trainedWords.map(w => `<span class="trigger-word" data-copy="${escapeHtml(w)}" title="Click to copy">${escapeHtml(w)}</span>`).join('')}
             </div>
           </div>`
        : '';
    const tags = model.tags && model.tags.length > 0
        ? `<div class="detail-section">
             <h4>Tags</h4>
             <div class="tag-list">
               ${model.tags.map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
             </div>
           </div>`
        : '';
    const descriptionHtml = modelDescription
        ? `<div class="detail-section">
             <h4>Description</h4>
             <div class="mm-description">${sanitizeHtml(modelDescription)}</div>
           </div>`
        : '';

    container.innerHTML = `
        <div class="model-details-content">
            ${renderDetailHeader(model, { deletable: false, versionId: version.id })}

            ${renderVersionSelector()}

            <div class="detail-section">
                <h4>Information</h4>
                <table class="detail-table">
                    ${showInCivitaiRow()}
                    <tr><td>Model ID</td><td>${safeId(modelId)}</td></tr>
                    <tr><td>Version ID</td><td>${safeId(version.id)}</td></tr>
                    <tr><td>Version Name</td><td>${escapeHtml(version.name || 'Unknown')}</td></tr>
                    <tr><td>Type</td><td>${escapeHtml(model.civitai_type || 'Unknown')}</td></tr>
                    <tr><td>Base Model</td><td>${escapeHtml(version.baseModel || 'Unknown')}</td></tr>
                    <tr><td>Creator</td><td>${escapeHtml(model.creator || 'Unknown')}</td></tr>
                    ${paidLabel ? `<tr><td>Access</td><td class="mm-paid-cell">${escapeHtml(paidLabel)}</td></tr>` : ''}
                    <tr><td>Published</td><td>${formatDay(version.publishedAt)}</td></tr>
                    <tr><td>Updated</td><td>${formatDay(version.updatedAt)}</td></tr>
                    ${statsRows({ rating: model.rating, up: model.thumbs_up, down: model.thumbs_down,
                                  downloads: model.download_count || 0 })}
                    ${licenceOf(model)}
                    <tr><td>File</td><td id="mm_file_name">${escapeHtml(file?.name || 'Unknown')}</td></tr>
                    <tr><td>File Size</td><td id="mm_file_size">${file?.sizeKB ? formatBytes(file.sizeKB * 1024) : 'Unknown'}</td></tr>
                </table>
            </div>

            ${trainedWords}
            ${tags}
            ${descriptionHtml}

            <div class="detail-section detail-actions">
                ${renderDownloadControls({ controls: DOWNLOAD_CONTROLS, modelId, version, fileIndex, owned: false })}
            </div>
            <div class="mm-versions-note">Not downloaded, so there are no example images here yet.
                Show in Civitai Browser has them.</div>
        </div>
    `;
    container.style.display = 'block';

    const images = document.getElementById('mm_images');
    if (images) images.style.display = 'none';
}

function selectFile(fileIndex) {
    const index = parseInt(fileIndex, 10);
    const version = civitaiVersions.find((v) => v.id === remoteVersionId);
    const file = (version?.files || [])[index];
    if (!file) return;
    remoteFileIndex = index;
    showChosenFile(DOWNLOAD_CONTROLS, openModel?.model_id, version, file);
}

// The list and its panel are shared with the Civitai Browser: see
// downloads() in shared/downloads.mjs.
async function startDownload(modelId, versionId, fileId, file = {}) {
    try {
        setStatus('Starting download...');
        const result = await downloads().start(modelId, versionId, fileId, file);
        // Held here since the button was drawn: nothing is queued (#276).
        if (result.success && result.already_installed) setStatus('Already in your library');
        else if (result.success) setStatus(`Download started: ${result.progress?.file_name || 'Unknown'}`);
        else setStatus(`Download error: ${result.error}`, true);
    } catch (e) {
        console.error('[ModelManager] Download error:', e);
        setStatus(`Download error: ${e.message}`, true);
    }
}

/**
 * A version of the open model has reached the library: it is local now. If
 * it is the one shown, show it as a local version, gallery and all;
 * otherwise mark its pill.
 */
async function versionDownloaded(dl) {
    const model = openModel;
    if (!model || !model.model_id || !civitaiVersions.some((v) => v.id === dl.version_id)) return;
    let data;
    try {
        data = await apiCall({ endpoint: '/model-manager/models/versions', params: { model_id: model.model_id } });
    } catch (error) {
        console.error('[ModelManager] Failed to reload versions:', error);
        return;
    }
    if (openModel !== model || !data.success) return;  // another model was opened meanwhile

    const shown = remoteVersionId;
    const previous = shownVersion(model);
    currentVersions = (data.versions || []).length > 1 ? data.versions : [];
    civitaiVersions = data.civitai_versions || [];
    versionsSyncedAt = data.versions_synced_at || null;
    model.local_version_count = versionCount(data.versions || []);

    if (shown === dl.version_id) {
        const arrived = currentVersions.findIndex((v) => v.id === dl.version_id);
        remoteVersionId = null;
        selectedVersionIndex = -1;   // so that selectVersion does not think it is shown
        renderModelDetails(model);
        if (arrived >= 0) {
            await selectVersion(arrived);
        } else {
            currentModelPath = model.file_path;
            resetImageState();
            await loadVersionDetails(model.file_path);
        }
        return;
    }
    // Keep showing what was shown, with the pills brought up to date - and
    // the header, whose delete buttons count the local versions.
    selectedVersionIndex = Math.max(0, currentVersions.findIndex((v) => v.file_path === previous.file_path));
    const header = document.querySelector('#mm_details .detail-header');
    if (header) header.outerHTML = renderDetailHeader(model, { deletable: remoteVersionId === null,
                                                               versionId: remoteVersionId ?? model.id });
    // Drawn afresh, its buttons greyed again where their files are not there (#418).
    drawAbsence();
    const selector = document.querySelector('#mm_details .mm-version-selector');
    const fresh = renderVersionSelector();
    if (selector) selector.outerHTML = fresh;
    // A file of the version shown may have just arrived.
    const filesSlot = document.querySelector('#mm_details .mm-files-slot');
    if (filesSlot && remoteVersionId === null) {
        filesSlot.innerHTML = renderFilesSection(shownVersion(model));
        showFileFacts(shownVersion(model));
    }
}

work.run((scope) => {
    scope.onStop(downloads().addPanel('mm'));
    scope.onStop(downloads().onComplete(versionDownloaded));
});

// Render model details panel
function renderModelDetails(model, fullDetails = null) {
    const container = document.getElementById('mm_details');
    if (!container) return;

    const trainedWords = model.trained_words && model.trained_words.length > 0
        ? `<div class="detail-section">
             <h4>Trigger Words</h4>
             <div class="trigger-words">
               ${model.trained_words.map(w => `<span class="trigger-word" data-copy="${escapeHtml(w)}" title="Click to copy">${escapeHtml(w)}</span>`).join('')}
             </div>
           </div>`
        : '';

    const tags = model.tags && model.tags.length > 0
        ? `<div class="detail-section">
             <h4>Tags</h4>
             <div class="tag-list">
               ${model.tags.map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
             </div>
           </div>`
        : '';

    const modelId = model.model_id || model.civitai_model_id;

    // Get description from full details if available
    const description = fullDetails?.civitai_model?.description || '';
    const descriptionHtml = description
        ? `<div class="detail-section">
             <h4>Description</h4>
             <div class="mm-description">${sanitizeHtml(description)}</div>
           </div>`
        : '<div class="detail-section" id="mm_description_placeholder"></div>';

    // Version selector (only if multiple versions)
    const versionSelectorHtml = renderVersionSelector();

    container.innerHTML = `
        <div class="model-details-content">
            ${renderDetailHeader(model, { versionId: model.id })}

            <div class="mm-banner mm-absent-note" id="mm_absent_note" hidden>
                <span class="mm-banner-icon">!</span><span class="mm-absent-text"></span>
            </div>

            ${versionSelectorHtml}

            <div class="mm-files-slot">${renderFilesSection(shownVersion(model))}</div>

            <div class="detail-section">
                <h4>Information</h4>
                <table class="detail-table">
                    ${modelId ? showInCivitaiRow() : ''}
                    ${modelId ? `<tr><td>Model ID</td><td>${safeId(modelId) ?? 'Unknown'}</td></tr>` : ''}
                    ${model.id ? `<tr><td>Version ID</td><td class="mm-version-id-cell">${safeId(model.id) ?? 'Unknown'}</td></tr>` : ''}
                    <tr><td>Type</td><td class="mm-type-cell"${typeTitle(model)}>${typeText(model, model.civitai_type)}</td></tr>
                    <tr><td>Base Model</td><td>${escapeHtml(model.base_model || 'Unknown')}</td></tr>
                    <tr><td rowspan="3" class="nsfw-label-cell">NSFW Level</td><td>Model: ${expandNsfwLevel(model.civitai_model?.nsfw_level)}</td></tr>
                    <tr><td>Version: ${expandNsfwLevel(model.nsfw_level)}</td></tr>
                    <tr><td>Highest Image: ${expandNsfwLevel(model.max_image_nsfw)}</td></tr>
                    <tr class="mm-file-fact"><td>File Size</td><td>${formatFileSize(model.file_size)}</td></tr>
                    <tr class="mm-file-fact"><td>Modified</td><td>${formatDate(model.file_modified)}</td></tr>
                    ${model.published_at ? `<tr><td>Published</td><td>${formatDate(model.published_at)}</td></tr>` : ''}
                    ${model.creator ? `<tr><td>Creator</td><td>${escapeHtml(model.creator)}</td></tr>` : ''}
                    ${statsRows({ rating: model.rating, up: model.thumbs_up, down: model.thumbs_down,
                                  downloads: model.download_count > 0 ? model.download_count : null })}
                    ${licenceOf(model)}
                    <tr class="mm-file-fact"><td>File</td><td class="file-path-cell">${filePathCell(model)}</td></tr>
                    <tr id="mm_images_count_row"><td>Images</td><td id="mm_images_count_cell">Loading...</td></tr>
                </table>
            </div>

            ${trainedWords}
            ${tags}
            ${descriptionHtml}
        </div>
    `;
    showFileFacts(shownVersion(model));

    container.style.display = 'block';
}

// Update description section after full details load
function updateDescription(description) {
    const placeholder = document.getElementById('mm_description_placeholder');
    if (placeholder && description) {
        placeholder.outerHTML = `
            <div class="detail-section">
                <h4>Description</h4>
                <div class="mm-description collapsed" id="mm_description_content">${sanitizeHtml(description)}</div>
                <button class="mm-description-toggle" id="mm_description_toggle" data-action="modelManager.toggleDescription">
                    Show more
                </button>
            </div>
        `;
        // Check if content is short enough to not need toggle
        tabScope.later(() => {
            const content = document.getElementById('mm_description_content');
            const toggle = document.getElementById('mm_description_toggle');
            if (content && toggle) {
                // If content height is less than collapsed max-height, hide toggle
                if (content.scrollHeight <= 48) {
                    toggle.style.display = 'none';
                    content.classList.remove('collapsed');
                }
            }
        }, 0);
    }
}

// Toggle description expand/collapse
function toggleDescription() {
    const content = document.getElementById('mm_description_content');
    const toggle = document.getElementById('mm_description_toggle');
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

// A model's sync under way: the progress popup, while its request runs.
let syncProgress = null;

function hideSyncOverlay() {
    syncProgress?.close();
    syncProgress = null;
}

// Force sync model and all versions
async function forceSyncModel() {
    const model = openModel;
    if (!model) {
        setStatus('No model selected', true);
        return;
    }

    const modelId = model.model_id || model.civitai_model_id;
    if (!modelId) {
        setStatus('Model has no Civitai ID - cannot sync', true);
        return;
    }

    // How many images come back is asked first, each way costed, over the
    // model's files (#103): the first page deletes the images stored past it.
    let options = null;
    try {
        const costs = await apiCall({ endpoint: '/model-manager/sync/estimate', params: {
            include_images: true, model_id: modelId } });
        options = costs?.success ? costs.estimate?.image_options : null;
    } catch (error) {
        console.error('[ModelManager] Sync estimate failed:', error);
    }
    if (!options) {
        setStatus('Sync failed: could not tell what it would fetch', true);
        return;
    }
    const answer = await askImageCount(options);
    if (!answer) return;

    try {
        syncProgress = showProgress('Syncing model data...');

        const response = await fetch('/model-manager/models/force-sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: `model_id=${modelId}&keep_image_count=${answer.keep}`
        });

        const data = await response.json();

        if (data.success) {
            const synced = data.synced_count || 0;
            // A file not there is left, and named so, not counted as failed (#418).
            const away = localFiles().filter((f) => whyAbsent(f)).map((f) => f.file_path);
            const errors = data.errors || [];
            const left = errors.filter((e) => away.some((path) => e.startsWith(`${path}: `)));
            const total = (data.total_versions || 0) - left.length;
            // Which failed, and why: it said "successfully" whatever the count (#208).
            const failed = total - synced;
            const why = errors.filter((e) => !left.includes(e)).join('; ');
            // The panel draws from the card's record, which the sync made
            // stale (#388): the grid's page again - after any load already
            // under way, which would make this one return at once - then the
            // model from its fresh card, while it is still the one open.
            const reloaded = await loadModelsNow();
            // Said after the page's own count, which would replace it (#208).
            setStatus(`Synced ${synced} of ${total} files from Civitai`
                + (failed > 0 ? `; ${failed} failed${why ? `: ${why}` : ''}` : '')
                + (left.length ? `; left as they are: ${left.join('; ')}` : '')
                + (reloaded ? '' : '; the grid could not be loaded again'), !reloaded);
            // A page that no longer holds its card - another page, another
            // tab of the grid - leaves the panel the record it had.
            if (openModel === model) {
                await openRecord(currentModels.find((m) => modelKey(m) === modelKey(model)) || model);
            }
        } else {
            setStatus('Sync failed: ' + (data.error || 'Unknown error'), true);
        }
    } catch (error) {
        console.error('[ModelManager] Force sync error:', error);
        setStatus('Force sync error: ' + error.message, true);
    } finally {
        hideSyncOverlay();
    }
}

/**
 * Pin the grid's card `index`, or unpin it: a Civitai model by its id, a file
 * Civitai does not know by its path. The card stays where it is until the
 * grid loads again - moving it now would take it from under the pointer.
 */
function togglePin(index) {
    return pinModel(currentModels[index]);
}

/** The panel's pin: the model the panel opened, whatever the grid shows now (#388). */
function togglePanelPin() {
    return pinModel(openModel);
}

async function pinModel(model) {
    if (!model) return;
    const pinned = !model.is_pinned;
    const form = new URLSearchParams({ pinned: String(pinned) });
    if (model.model_id) form.set('model_id', model.model_id);
    else form.set('file_path', model.file_path);
    try {
        const response = await fetch('/model-manager/pin', {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
        const data = await response.json();
        if (!data.success) {
            setStatus('Pin failed: ' + (data.error || 'Unknown error'), true);
            return;
        }
    } catch (error) {
        setStatus('Pin error: ' + error.message, true);
        return;
    }
    // The panel's copy and the card's are two records of one model: both
    // take it, so either pin presses from the state shown (#388).
    for (const copy of copiesOf(model)) copy.is_pinned = pinned;
    if (gridTabCounts) {
        gridTabCounts.pinned += pinned ? 1 : -1;
        gridTabCounts.others += pinned ? -1 : 1;
        updateGridTabs();
    }
    const redraw = (button, fresh) => {
        if (!button) return;
        button.className = fresh.cls;
        button.title = fresh.title;
    };
    currentModels.forEach((shown, index) => {
        if (modelKey(shown) !== modelKey(model)) return;
        redraw(document.querySelector(`#mm_grid .model-card[data-index="${index}"] .mm-pin-btn`),
               pinButton(shown, index, 'mm-pin-btn'));
    });
    if (modelKey(openModel) === modelKey(model)) {
        redraw(document.querySelector('#mm_details .mm-pin-toggle'),
               pinButton(openModel, null, 'mm-bookmark-btn mm-pin-toggle'));
    }
    setStatus(pinned ? 'Pinned: it comes first whenever it matches the filters, from the next load'
                     : 'Unpinned');
}

// Toggle bookmark status for a model
async function toggleBookmark(modelId) {
    if (!modelId) {
        setStatus('Cannot bookmark: No Civitai model ID', true);
        return;
    }

    const model = openModel;
    if (!model) return;

    const currentState = model.is_bookmarked || false;
    const newState = !currentState;

    try {
        const response = await fetch('/model-manager/bookmark', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: `model_id=${modelId}&bookmarked=${newState}`
        });

        const data = await response.json();

        if (data.success) {
            // The panel's copy and its card's, if the page shows it (#388).
            for (const copy of copiesOf(model)) copy.is_bookmarked = newState;

            // Update bookmark button in details panel
            const bookmarkBtn = document.querySelector('.mm-bookmark-btn');
            if (bookmarkBtn) {
                bookmarkBtn.classList.toggle('bookmarked', newState);
                bookmarkBtn.textContent = newState ? '★' : '☆';
                bookmarkBtn.title = newState ? 'Remove bookmark' : 'Bookmark this model';
            }

            // Its card, in this tab's grid: it carried no model id until #399,
            // so the star there changed only at the next load.
            const card = document.querySelector(`#mm_grid .model-card[data-model-id="${modelId}"]`);
            if (card) {
                let indicator = card.querySelector('.mm-bookmark-indicator');
                if (newState && !indicator) {
                    const imageDiv = card.querySelector('.model-card-image');
                    if (imageDiv) {
                        indicator = document.createElement('div');
                        indicator.className = 'mm-bookmark-indicator';
                        indicator.title = 'Bookmarked';
                        indicator.textContent = '★';
                        imageDiv.appendChild(indicator);
                    }
                } else if (!newState && indicator) {
                    indicator.remove();
                }
            }

            setStatus(newState ? 'Model bookmarked' : 'Bookmark removed');
        } else {
            setStatus('Bookmark failed: ' + (data.error || 'Unknown error'), true);
        }
    } catch (error) {
        console.error('[ModelManager] Bookmark error:', error);
        setStatus('Bookmark error: ' + error.message, true);
    }
}

// Delete a model's files, and them from the library: one file of a version
// of several ('file', from its Files list), every file of the version shown
// ('version'), or every file of the model here ('all'). The version shown,
// not the grid card's - deleting used to take the card's row, which after
// picking another version in the details panel was a different file from
// the one on screen.
async function deleteModel(scope = 'version', file = null) {
    const model = openModel;
    if (!model) return;

    const shown = file || shownVersion(model);
    // Only the files there are sent; those not there are named as left (#418).
    const chosen = deleteTargets(scope, shown);
    const targets = chosen.filter((f) => !whyAbsent(f));
    const away = chosen.filter((f) => whyAbsent(f));
    if (!targets.length) {
        setStatus(ABSENT_TITLES[away.some((f) => whyAbsent(f) === 'unseen') ? 'unseen' : 'gone']);
        return;
    }
    const all = targets.length > 1;
    const versions = versionCount(localFiles());
    const name = (v) => v.version_name || v.file_name || 'this version';
    // Some left (#418): named by what is deleted, not by the scope pressed.
    const some = targets.length === 1 ? targets[0].file_name : `${targets.length} files`;
    const what = away.length ? `${targets.length === 1 ? 'the file ' : ''}${some} of "${model.display_name}"`
        : scope === 'file' ? `the file ${shown.file_name} of "${model.display_name}"`
        : scope === 'all' && versions > 1 ? `all ${versions} versions of "${model.display_name}"`
        : versions > 1 ? `version "${name(shown)}" of "${model.display_name}"`
        : `"${model.display_name}"`;

    const answer = await ask({
        className: 'mm-model-delete-dialog',
        title: `Are you sure you want to delete ${what}?`,
        // The side files by the rule a move follows (#470), named rather than listed: listing them
        // would read every model's folder as the dialog opens.
        message: `This will delete, for ${all ? 'each' : 'it'}: the model file; every file and folder beside it `
            + 'under its name - its .civitai.info, .json, .txt, previews and other tools\' records; and the folder '
            + 'its download made, once empty. The result names each file removed.',
        list: all || away.length ? targets.map((v) => ({ text: name(v), detail: v.file_name })) : null,
        note: (away.length ? `Left as they are, not there to delete: ${away.map((v) => `${v.file_name} - `
                                + (whyAbsent(v) === 'unseen' ? 'its drive or folder is not there now'
                                                             : 'it is no longer on disk')).join('; ')}. ` : '')
              + 'This action cannot be undone.',
        buttons: [{ label: 'Cancel', value: false }, { label: 'Delete', value: true, type: 'danger' }],
    });
    if (!answer?.value) return;

    setStatus(all ? `Deleting ${targets.length} files...` : 'Deleting model...');
    const failed = [];
    // What was removed, by name, from each answer (#470): the dialog names the rule, the result the files.
    const removed = [];
    // What a delete left behind, and why: a side file or a folder Windows
    // refused, the library's record (#388). Said after whichever line ends
    // the press.
    const left = [];
    // And what it left on purpose that the person should know of: a .png
    // the original Forge loads as an embedding. Information, not an error;
    // a side file another model file uses goes unsaid.
    const kept = away.map((v) => `Left ${v.file_name}: `
                          + (whyAbsent(v) === 'unseen' ? 'its drive or folder is not there now' : 'it is no longer on disk'));
    for (const version of targets) {
        try {
            const response = await fetch('/model-manager/models/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: `path=${encodeURIComponent(version.file_path)}`
            });
            const data = await response.json();
            if (!data.success) failed.push(`${name(version)}: ${data.error || 'Unknown error'}`);
            // The model file is named by the line already; a folder the download made, as a folder.
            for (const entry of data.deleted || []) {
                const text = String(entry);
                const path = text.replace(/^\[folder\]\s*/, '').replace(/[\\/]+$/, '');
                const name = path.split(/[\\/]/).pop();
                if (text.startsWith('[folder]')) removed.push({ name, path, folder: true });
                else if (name !== String(version.file_path || '').split(/[\\/]/).pop()) removed.push({ name, path });
            }
            for (const item of data.not_removed || []) left.push(`Could not remove ${item.file}: ${item.reason}`);
            left.push(...(data.notes || []));
            for (const png of data.embeddings || []) kept.push(`Kept ${png}: it holds an embedding the original Forge can load`);
        } catch (error) {
            console.error('[ModelManager] Delete error:', error);
            failed.push(`${name(version)}: ${error.message}`);
        }
    }

    // A file gone: Forge's lists, which still offered it (#193).
    if (failed.length < targets.length) refreshWebUiModelLists();

    const deletedName = versions > 1 && scope !== 'all' ? ` (${name(shown)})` : '';
    // After the line that ends the press, its own closing period or not.
    const said = [...left, ...kept];
    // Each by its name; two of one name - a version's files in two folders - by their whole path, or the
    // line would name one file twice.
    const twice = (n) => removed.filter((r) => r.name === n).length > 1;
    const removedNames = removed.map((r) => `${r.folder ? 'the folder ' : ''}${twice(r.name) ? r.path : r.name}`);
    // Eight names at most: a delete of every version names the rest by their number.
    const shownRemoved = removedNames.length > 8 ? [...removedNames.slice(0, 8), `${removedNames.length - 8} more`] : removedNames;
    const listed = shownRemoved.length > 1
        ? `${shownRemoved.slice(0, -1).join(', ')} and ${shownRemoved.at(-1)}` : shownRemoved[0];
    const named = (line) => (removed.length ? `${line.replace(/\.$/, '')}. Removed with it: ${listed}.` : line);
    const withLeft = (line) => (said.length ? `${named(line).replace(/\.$/, '')}. ${said.join('; ')}` : named(line));
    // One file of several: its row goes, and the rest stays as it is.
    if (scope === 'file' && !failed.length && forgetFile(shown)) {
        setStatus(withLeft(`Deleted: ${shown.file_name}`), !!left.length);
        return;
    }
    // The grid reloads first: its own status line would otherwise replace
    // this one, and a failure would go unsaid. After any load under way,
    // which would make this one return at once and keep the deleted card.
    if (failed.length < targets.length) {
        closeDetails();
        await loadModelsNow();
        // The last page's last model gone: the page before it, not an empty one with no way back.
        if (!currentModels.length && currentPage > 1) await loadModels(totalPages);
    }
    if (failed.length) {
        setStatus(withLeft(`Delete failed for ${failed.join('; ')}`), true);
    } else {
        setStatus(withLeft(away.length ? `Deleted ${some} of ${model.display_name}`
                           : all ? `Deleted ${targets.length} files of ${model.display_name}${deletedName}`
                           : `Deleted: ${model.display_name}${deletedName}`), !!left.length);
    }
}


// Render model images - new list layout
function renderModelImages() {
    const container = document.getElementById('mm_images');
    if (!container) return;
    if (galleryTab === 'generations') {
        renderGenerations();
        return;
    }

    // No page loaded, or nothing stored and none to fetch: nothing to list.
    if (!imageGallery.pages.length || (!totalImageCount && !imageGallery.pages[0].count)) {
        if (!totalImageCount && generationsCount > 0) {
            // No example images, but your own generations: the tabs still
            // show, or there would be no way to them.
            container.innerHTML = `
                ${imagesHeaderHtml()}
                <div class="model-images-list"><p class="mm-no-images">No example images from Civitai.</p></div>
            `;
            container.style.display = 'block';
            return;
        }
        container.style.display = 'none';
        return;
    }

    galleryWidth = galleryImageWidth(container);
    container.innerHTML = `
        ${imagesHeaderHtml()}
        ${imagesBannerHtml()}
        ${imageGallery.pagesHtml()}
    `;
    container.style.display = 'block';
    setupLazyMedia(container);
    refreshResourceButtons();
}

/**
 * One banner for both filters, over every stored image: what they are holding
 * back, which adds up with what matches them to the total, and a switch for
 * each on the right. The server splits the hidden images between the filters
 * so that none is counted twice - NSFW first, as it filters - and reports
 * what each switch would show once ticked. Built in shared/gallery.mjs, as the
 * Civitai Browser's is.
 */
function imagesBannerHtml() {
    return renderFilterBanner({
        matching: filteredImageCount,
        total: totalImageCount,
        onScreen: imageGallery.images.length,
        bannerClass: 'mm-nsfw-warning',
        labelClass: 'mm-show-all-label',
        both: hiddenByBothCount,
        mine: hiddenMineCount,
        switches: [
            nsfwSwitch({
                id: 'mm_show_nsfw_images', mode: nsfwMode, action: 'modelManager.nsfwMode', noteHtml: nsfwModelNoteHtml(),
                counts: { hidden_nsfw: hiddenImageCount, hidden_safe: hiddenSafeCount,
                          nsfw_count: nsfwImageCount, safe_count: safeImageCount },
            }),
            { id: 'mm_show_promptless_images', label: 'Show unusable prompts',
              reason: 'unusable prompt',
              showing: !hidePromptlessImages, hidden: hiddenPromptlessCount,
              count: promptlessImageCount, total: promptlessImageTotal ?? undefined,
              action: 'modelManager.showPromptless' },
        ],
    });
}

/**
 * The gallery's header: its two tabs, which are its title, and on the right
 * what the tab showing is counting - with, on your generations, a Refresh for
 * images made since the tab was drawn.
 */
function imagesHeaderHtml(countText = '') {
    const refresh = galleryTab === 'generations'
        ? `<label class="mm-rate-switch" title="Rate each image's NSFW level: a row of levels on every card">
               <input type="checkbox" id="mm_rate_generations" ${rateGenerations ? 'checked' : ''}
                      data-action="modelManager.rateGenerations"> Rate</label>
           <label class="mm-rate-switch" title="Tick generations, then save or delete them all at once. A tick is the whole generation">
               <input type="checkbox" id="mm_select_generations" ${selectingGenerations ? 'checked' : ''}
                      data-action="modelManager.selectGenerations"> Select</label>
           ${selectingGenerations ? `<span class="mm-select-bar">${selectBarHtml(pickedSummary().images, PICK_ACTIONS)}</span>` : ''}
           <button class="mm-btn secondary mm-refresh-generations" data-action="modelManager.refreshGenerations"
                   title="Show images generated since this was drawn">Refresh</button>`
        : '';
    const tab = (key, label) => `
        <button class="mm-gallery-tab ${galleryTab === key ? 'active' : ''}" role="tab"
                aria-selected="${galleryTab === key}" data-action="modelManager.showGalleryTab" data-tab="${key}">${label}</button>`;
    return `
        <div class="mm-images-header">
            <div class="mm-gallery-tabs" role="tablist">
                ${tab('civitai', 'Civitai images')}
                ${generationsEnabled() ? tab('generations', 'Your generations' + ` (${generationsCount})`) : ''}
            </div>
            <div class="mm-images-header-right">
                ${refresh}
                <span class="mm-images-count">${countText}</span>
            </div>
        </div>`;
}

/** Forget the open model's generations: another model, or version, is opening. */
function resetGenerations() {
    clearPickedGenerations();
    galleryTab = 'civitai';
    generationsCount = 0;
    generationCards = [];
    generationPages = [];
    generationsState = null;
    generationPageError = '';
    generationsRequest += 1;
}

async function showGalleryTab(tab) {
    if (tab === galleryTab) return;
    galleryTab = tab;
    if (tab === 'generations') {
        // Drawn from what is loaded, or "Loading...", then fetched again:
        // opening the tab shows what was generated since it was last open.
        renderGenerations();
        await refreshGenerations();
        return;
    }
    renderModelImages();
}

// "Your generations" turned off or on: the gallery's tab goes or comes back at
// once - off while it shows, to the Civitai images.
work.listen(window, 'mm-generations-enabled', (event) => {
    if (!document.querySelector('#mm_images .mm-images-header')) return;
    if (!event.detail.enabled && galleryTab === 'generations') {
        showGalleryTab('civitai');
        return;
    }
    if (galleryTab === 'generations') renderGenerations();
    else renderModelImages();
});

// "Rate" on your generations: a row of NSFW levels on each card and on each
// image "Show images" shows. Not remembered.
let rateGenerations = false;

function setRatingGenerations(checked) {
    rateGenerations = !!checked;
    if (rateGenerations) selectingGenerations = false;
    clearPickedGenerations();
    renderGenerations();
}

// "Select" on your generations, as in the Generations tab: a tick on each
// card - its generation whole, as its Delete - and one Delete for all. The
// ticks by generation id, the last for shift-click. Not remembered.
let selectingGenerations = false;
const pickedGenerations = new Set();
let lastPickedCard = -1;
const PICK_ACTIONS = { all: 'modelManager.selectAllGenerations', clear: 'modelManager.clearGenerationPicks',
                       delete: 'modelManager.deletePickedGenerations',
                       // Save (#130): the ticked cards' generations, every image of each, as one zip.
                       more: [{ action: 'modelManager.saveGenerations', label: 'Save' }] };

function clearPickedGenerations() {
    pickedGenerations.clear();
    lastPickedCard = -1;
}

function pickedSummary() {
    const out = { images: 0, hidden: 0, ids: [] };
    for (const card of generationCards) {
        if (!pickedGenerations.has(card.id)) continue;
        const all = card.image_count || card.matching_count || 1;
        out.images += all;
        out.hidden += Math.max(0, all - (card.matching_count || all));
        out.ids.push(card.id);
    }
    return out;
}

function updateGenerationSelectBar() {
    const bar = document.querySelector('#mm_images .mm-select-bar');
    if (!bar) return;
    bar.innerHTML = selectBarHtml(pickedSummary().images, PICK_ACTIONS);
}

function showGenerationTicks() {
    document.querySelectorAll('#mm_images [data-mm-pick]').forEach((box) => {
        box.checked = pickedGenerations.has(Number(box.dataset.mmPick));
    });
    updateGenerationSelectBar();
}

function setSelectingGenerations(checked) {
    selectingGenerations = !!checked;
    if (selectingGenerations) rateGenerations = false;
    clearPickedGenerations();
    renderGenerations();
}

work.listen(document, 'click', (event) => {
    const box = event.target.closest?.('#mm_images [data-mm-pick]');
    if (!box) return;
    const index = generationCards.findIndex((card) => card.id === Number(box.dataset.mmPick));
    if (index < 0) return;
    const range = pickRange(lastPickedCard, index, event.shiftKey);
    for (let i = range[0]; i <= range[1]; i++) {
        if (box.checked) pickedGenerations.add(generationCards[i].id);
        else pickedGenerations.delete(generationCards[i].id);
    }
    lastPickedCard = index;
    showGenerationTicks();
});

// Selecting, a click on a card's images ticks the card rather than opening
// the viewer - caught on the way down, before the image's own click.
work.listen(document, 'click', (event) => {
    if (!selectingGenerations) return;
    const card = event.target.closest?.('#mm_images .mm-generation-card');
    if (!card || event.target.closest('[data-mm-pick]')) return;
    if (!event.target.closest('.mm-image-left, [data-view-generation-image]')) return;
    const box = card.querySelector('[data-mm-pick]');
    if (!box) return;
    event.stopPropagation();
    event.preventDefault();
    box.checked = !box.checked;
    box.dispatchEvent(Object.assign(new Event('click', { bubbles: true }), { shiftKey: event.shiftKey }));
}, true);

function selectAllGenerations() {
    generationCards.forEach((card) => pickedGenerations.add(card.id));
    showGenerationTicks();
}

function clearGenerationPicks() {
    clearPickedGenerations();
    showGenerationTicks();
}

async function deletePickedGenerations() {
    const picked = pickedSummary();
    if (!picked.images) return;
    const answer = await askToDelete(bulkDeleteQuestion(picked.images, picked.ids.length, picked.hidden),
                                     picked.images);
    if (!answer) return;
    const data = await deleteManyGenerations({ generationIds: picked.ids, withFiles: answer.withFiles });
    if (!data.success) {
        setStatus('Delete failed: ' + (data.error || 'no answer'), true);
        return;
    }
    picked.ids.forEach((id) => removeGenerationCard(id));
    clearPickedGenerations();
    await refreshGenerationTotals();
    renderGenerations();
    setStatus(bulkDeleteReport(data, answer.withFiles), (data.failed || []).length > 0);
}

/**
 * Rate a card - its image, or every image of it this gallery shows, through
 * both switches - or, with `imageId`, one image "Show images" shows. Your
 * rating again clears it. What the switches now hide leaves at once.
 */
async function rateGeneration(id, value, imageId = null) {
    const { card } = drawnGeneration(id);
    if (!card) return;
    const image = imageId !== null ? (card.all || card.images || []).find((i) => Number(i.id) === Number(imageId))
        : card.matching_count <= 1 ? card.images?.[0] : null;
    const mine = image ? image.user_level : card.user_level;
    const path = currentModelPath;
    const switches = [nsfwMode, hidePromptlessImages].join();
    const fields = { level: mine === value ? '' : value, nsfw_images: nsfwMode,
                     hide_promptless_images: hidePromptlessImages,
                     path, generation: card.id, image_id: image?.id, whole: Boolean(card.all) };
    const answer = await requestRating(fields, (message) => setStatus(message, true));
    // Another model opened since: its gallery is its own.
    if (!answer || path !== currentModelPath) return;
    // The answer carries the card as its page now draws it, and the gallery's
    // totals (#257): that card alone changes, where page 1 was asked for again
    // and took the place of every page loaded. A server not yet restarted sends
    // no card, and a switch flipped since makes it another list's.
    if (!('card' in answer) || switches !== [nsfwMode, hidePromptlessImages].join()) {
        const y = window.scrollY || document.documentElement.scrollTop || 0;
        await refreshGenerations();
        window.scrollTo?.(0, y);
        return;
    }
    swapGenerationCard(card.id, answer.card);
    takeGenerationTotals(answer.state);
}

/** Put a generation's card, as the server now draws it, in its place - or, with none, take it out. */
function swapGenerationCard(id, card) {
    const { card: before, index } = drawnGeneration(id);
    if (!before) return;
    const at = generationPages.findIndex((page) => index >= page.first && index < page.first + page.cards);
    // Its page's note: a rating hides or shows images by the NSFW switch alone,
    // and with every level shown, an image gone was deleted elsewhere.
    const page = generationPages[at];
    const gone = before.matching_count - (card?.matching_count || 0);
    if (page && gone) {
        page.shown -= gone;
        const hidden = { safe: 'hidden_nsfw', nsfw: 'hidden_safe' }[nsfwMode];
        if (hidden) page[hidden] = Math.max(0, (page[hidden] || 0) + gone);
        const note = document.querySelectorAll('#mm_images .model-images-list .mm-page-note')[at];
        if (note && galleryTab === 'generations') note.outerHTML = pageNoteHtml(page, { end: '' });
    }
    if (!card) {
        removeGenerationCard(id);
        return;
    }
    // Its images shown or hidden again while this was asked: as they are now.
    card.all = before.all ? card.all || before.all : null;
    generationCards[index] = card;
    redrawGenerationCard(id);
    refreshResourceButtons([generationResourcesImage(card)]);
}

/** Fetch the generations again, from page 1. */
function refreshGenerations() {
    return loadGenerationsPage(1);
}


/**
 * Fetch page `number` of the open model's generations, through the gallery's
 * two switches, and draw it: added after the pages loaded - Load More - or
 * as the first, replacing them.
 *
 * @returns {Promise<boolean>} whether the page arrived and was drawn
 */
async function loadGenerationsPage(number, { append = false } = {}) {
    const path = currentModelPath;
    if (!path) return false;
    const request = ++generationsRequest;
    try {
        const data = await apiCall({ endpoint: '/model-manager/generations/page', params: {
            path, page: number,
            nsfw_images: nsfwMode, hide_promptless_images: hidePromptlessImages,
        } });
        if (request !== generationsRequest || path !== currentModelPath) return false;
        if (!data.success) {
            console.error('[ModelManager] Failed to load your generations:', data.error);
            if (append) generationPageError = `Page ${number} could not be loaded: ${data.error || 'no answer'}`;
            return false;
        }
        generationPageError = '';
        generationsState = data.state || null;
        if (typeof generationsState?.stored_generations === 'number') {
            generationsCount = generationsState.stored_generations;
        }
        const cards = data.generations || [];
        const page = { ...(data.page || { number }), first: append ? generationCards.length : 0,
                       cards: cards.length };
        if (append) {
            generationCards = generationCards.concat(cards);
            generationPages.push(page);
            if (galleryTab === 'generations') appendGenerationPage(page, cards);
        } else {
            generationCards = cards;
            generationPages = [page];
            if (galleryTab === 'generations') renderGenerations();
        }
        return true;
    } catch (error) {
        console.error('[ModelManager] Failed to load your generations:', error);
        if (append) generationPageError = `Page ${number} could not be loaded: ${error.message}`;
        return false;
    }
}

async function showMoreGenerations() {
    const last = generationPages[generationPages.length - 1];
    if (loadingGenerationPage || !last || !last.more) return;
    loadingGenerationPage = true;
    refreshGenerationsChrome();
    try {
        await loadGenerationsPage(last.number + 1, { append: true });
    } finally {
        loadingGenerationPage = false;
        refreshGenerationsChrome();
    }
}

/** How many images the generation cards draw now: previews, or all of one. */
function drawnGenerationImages() {
    return generationCards.reduce((n, card) => n + (card.all || card.images || []).length, 0);
}

/** The "Your generations" tab: a banner, and its pages of cards. */
function renderGenerations() {
    const container = document.getElementById('mm_images');
    if (!container) return;
    const state = generationsState;
    container.style.display = 'block';
    if (!state) {
        container.innerHTML = `${imagesHeaderHtml()}
            <div class="mm-images-loading">Loading your generations...</div>`;
        return;
    }
    if (!state.total) {
        container.innerHTML = `${imagesHeaderHtml()}${generationsBannerHtml()}
            <div class="model-images-list"><p class="mm-no-images">No generations with this model yet. Images you generate with it from now on appear here.</p></div>`;
        return;
    }

    container.innerHTML = `
        ${imagesHeaderHtml()}
        ${generationsBannerHtml()}
        <div class="model-images-list">${generationPages.map((page) =>
            generationPageHtml(page, generationCards.slice(page.first, page.first + page.cards))).join('')}</div>
        <div class="mm-images-footer">${generationsFooterHtml()}</div>
    `;
    setupLazyMedia(container);
    refreshResourceButtons();
}

/**
 * Add a page of generations to the end of the list - Load More - and leave
 * the cards already drawn alone, as imageGallery.append() does for the Civitai
 * images; only the banner and the foot are drawn again.
 */
function appendGenerationPage(page, cards) {
    const container = document.getElementById('mm_images');
    const list = container?.querySelector('.model-images-list');
    if (!list || galleryTab !== 'generations' || !list.querySelector('.mm-page-note')) {
        renderGenerations();
        return;
    }
    list.insertAdjacentHTML('beforeend', generationPageHtml(page, cards));
    refreshGenerationsChrome();
    setupLazyMedia(list);
    refreshResourceButtons();
}

/**
 * A drawn generation, by its id: its card, and its place among those drawn.
 * The cards' buttons name a generation by id, not by place: a card taken out
 * in place would leave every later card's buttons naming the one after it.
 */
function drawnGeneration(id) {
    const index = generationCards.findIndex((card) => Number(card.id) === Number(id));
    return { card: generationCards[index], index };
}

/** Draw one generation's card again - its images shown or hidden - and nothing else. */
function redrawGenerationCard(id) {
    // The Civitai images opened since a rating was asked: your generations are drawn when their tab is.
    if (galleryTab !== 'generations') return;
    const container = document.getElementById('mm_images');
    const { card, index } = drawnGeneration(id);
    const drawn = container?.querySelector(`.mm-generation-card[data-generation="${card?.id}"]`);
    if (!drawn) {
        renderGenerations();
        return;
    }
    drawn.outerHTML = renderGenerationCard(card, index);
    refreshGenerationsChrome();
    setupLazyMedia(container);
}

/**
 * Take a generation's card out where it is - deleted, or rated out of sight -
 * and nothing else: the list used to be loaded again from page 1, and the
 * reader lost their place. After a delete, its page's note is not counted
 * again until the next load.
 */
function removeGenerationCard(id) {
    const { index } = drawnGeneration(id);
    if (index < 0) return;
    generationCards.splice(index, 1);
    for (const page of generationPages) {
        if (index >= page.first && index < page.first + page.cards) page.cards -= 1;
        else if (page.first > index) page.first -= 1;
    }
    document.querySelector(`#mm_images .mm-generation-card[data-generation="${Number(id)}"]`)?.remove();
    generationsCount = Math.max(0, generationsCount - 1);
}

/** The gallery's totals afresh - the banner's, the tab's label - leaving the cards as they are. */
async function refreshGenerationTotals() {
    const path = currentModelPath;
    try {
        const data = await apiCall({ endpoint: '/model-manager/generations/page', params: {
            path, page: 1,
            nsfw_images: nsfwMode, hide_promptless_images: hidePromptlessImages,
        } });
        if (!data.success || path !== currentModelPath) return;
        takeGenerationTotals(data.state);
    } catch (error) {
        console.error('[ModelManager] Failed to count your generations:', error);
        takeGenerationTotals(null);
    }
}

/** Draw the gallery's totals, as the server now has them: the banner, the foot, the tab's label. */
function takeGenerationTotals(state) {
    generationsState = state || generationsState;
    if (typeof state?.stored_generations === 'number') generationsCount = state.stored_generations;
    refreshGenerationsChrome();
    const label = document.querySelectorAll('#mm_images .mm-gallery-tab')[1];
    if (label) label.textContent = 'Your generations' + ` (${generationsCount})`;
}

/** Draw again what sums the generations up - banner, foot - and not the cards. */
function refreshGenerationsChrome() {
    const container = document.getElementById('mm_images');
    if (!container || galleryTab !== 'generations' || !generationsState) return;
    const banner = container.querySelector('.mm-nsfw-warning');
    if (banner) banner.outerHTML = generationsBannerHtml();
    const footer = container.querySelector('.mm-images-footer');
    if (footer) footer.innerHTML = generationsFooterHtml();
}

/** The generations' banner: the Civitai images' switches, over your images' counts. */
function generationsBannerHtml() {
    const state = generationsState;
    return renderFilterBanner({
        matching: state.filtered,
        total: state.total,
        onScreen: drawnGenerationImages(),
        bannerClass: 'mm-nsfw-warning',
        labelClass: 'mm-show-all-label',
        both: state.hidden_both || 0,
        switches: [
            nsfwSwitch({ id: 'mm_show_nsfw_images', mode: nsfwMode, counts: state,
                         action: 'modelManager.nsfwMode', noteHtml: nsfwModelNoteHtml() }),
            { id: 'mm_show_promptless_images', label: 'Show unusable prompts',
              reason: 'unusable prompt',
              showing: !hidePromptlessImages, hidden: state.hidden_promptless,
              count: state.promptless_count, total: state.promptless_total ?? undefined,
              action: 'modelManager.showPromptless' },
        ],
    });
}

/**
 * One page of generations: its separator, after the first, its cards, and
 * its note of what its images were - nothing here comes from Civitai, so the
 * last page says no more than what it held.
 */
function generationPageHtml(page, cards) {
    const html = cards.map((card, i) => renderGenerationCard(card, page.first + i)).join('');
    return (page.number > 1 ? pageSeparator(page.number) : '') + html + pageNoteHtml(page, { end: '' });
}

/** The foot: why a page did not come, and Load More while there is a next. */
function generationsFooterHtml() {
    const last = generationPages[generationPages.length - 1];
    const error = generationPageError
        ? `<div class="mm-page-note">${escapeHtml(generationPageError)}</div>` : '';
    if (!last || !last.more) return error;
    return `${error}<div class="mm-load-more">
             <button class="mm-btn secondary" id="mm_show_more_generations_btn" data-action="modelManager.showMoreGenerations"
                     ${loadingGenerationPage ? 'disabled' : ''}>
               ${loadingGenerationPage ? 'Loading...' : 'Load More Generations'}
             </button>
           </div>`;
}

// ------------------------------------------------------------- the viewer
// A card's image opens the shared viewer (shared/viewer.mjs). On the Civitai
// images, it shows the card's own buttons (cardSource); on your generations,
// the images the cards show, each with its own Send, Resources, Delete and
// rating. Beside each, the panel every gallery draws (image_info.mjs, #495).

/** The Civitai images' cards, in the order drawn. */
function civitaiCards() {
    return Array.from(document.querySelectorAll('#mm_images .model-images-list .mm-image-card:not(.mm-generation-card)'));
}

function viewCivitaiImage(index) {
    const cards = civitaiCards();
    const at = cards.findIndex((card) => Number(card.dataset.index) === index);
    if (at < 0) return;
    openViewer(cardSource({
        cards: civitaiCards,
        // The card's image, the one its Show All reads; the server's reading of its sampler.
        details: (card) => imageInfoHtml(imageGallery.images[Number(card.dataset.index)], { reading: true }),
        more: () => !!imageGallery.pages[imageGallery.pages.length - 1]?.more,
        loadMore: () => loadMoreImages(),
        videoUrl: viewerVideoUrl,
    }), at);
}

/** Your generations' images the cards show, in order: a card's four, or all once "Show images". */
function generationViewerImages() {
    return generationCards.flatMap((card) => (card.all || card.images || []).map((image) => ({ card, image })));
}

const generationViewerSource = {
    count: () => generationViewerImages().length,
    media: (index) => {
        const { image } = generationViewerImages()[index] || {};
        return { url: image?.exists ? new URL(image.url, window.location.origin).href : IMAGE_PLACEHOLDER_SVG,
                 video: false };
    },
    buttons: (index) => {
        const { card, image } = generationViewerImages()[index] || {};
        if (!image) return '';
        const label = resourceButtonLabel({ meta: image.meta || {} });
        // An image with nothing to send says why on both (#410): they were enabled, with nothing to send.
        const why = generationSendRefusal(image);
        return `${ratingRowHtml(image, 'modelManager.rateInViewer')}
            <button type="button" class="mm-btn primary mm-btn-small" data-gen-send${why
                ? ` disabled title="${escapeHtml(why)}"` : ''}>Send to ${sendTab(card)}</button>
            <button type="button" class="mm-btn secondary mm-btn-small" data-gen-send-as
                    title="${escapeHtml(why || 'Pick the checkpoint to send with')}"${why ? ' disabled' : ''}>Send as…</button>
            ${label ? `<button type="button" class="mm-btn secondary mm-btn-small" data-gen-resources>${label}</button>` : ''}
            ${generationSaveHtml(image)}
            <button type="button" class="mm-btn danger mm-btn-small" data-gen-delete>Delete</button>`;
    },
    views: (index) => keptViews((generationViewerImages()[index] || {}).image),
    details: (index) => {
        const { card, image } = generationViewerImages()[index] || {};
        if (!image) return '';
        const when = card.created_at
            ? new Date(card.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
        const url = new URL(image.url, window.location.origin).href;
        // The Generations tab's panel for the same image: its own data, no
        // server reading, which the server writes on some answers' images
        // and not on others - one generation read two ways.
        return imageInfoHtml(image, {
            rows: [['Made', [when, card.mode].filter(Boolean).join(' · ')],
                   ...sentFromRows(image, 'modelManager.showSentFrom')],
            buttons: `<div class="mm-dialog-buttons mm-info-buttons">
                ${image.infotext ? `<button type="button" class="mm-btn secondary mm-btn-small"
                    data-copy="${escapeHtml(image.infotext)}">Copy infotext</button>` : ''}
                ${image.exists ? `<button type="button" class="mm-btn secondary mm-btn-small"
                    data-open-url="${escapeHtml(url)}">Open full size</button>` : ''}
            </div>`,
        });
    },
    where: (index) => {
        const { card, image } = generationViewerImages()[index] || {};
        if (!card) return '';
        const shown = (card.all || card.images || []);
        const count = card.matching_count || shown.length;
        const at = shown.indexOf(image) + 1;
        if (count <= 1) return '';
        return shown.length < count ? `${at} of the ${shown.length} shown · ${count} in this generation`
            : `${at} of ${count} in this generation`;
    },
    more: () => !!generationPages[generationPages.length - 1]?.more,
    loadMore: () => showMoreGenerations(),
    onClick: (event, index) => {
        const { card, image } = generationViewerImages()[index] || {};
        if (!image) return false;
        // Send, or Send as… (#377): the Resources dialog, your checkpoints to pick from.
        const sendAs = event.target.closest?.('[data-gen-send-as]');
        if (sendAs || event.target.closest?.('[data-gen-send]')) {
            if (generationSendRefusal(image)) return true;
            previousPlace.remember(`#mm_images [data-view-generation-image="${Number(image.id)}"]`);
            closeViewer();
            sendInfotext({ infotext: image.infotext, mode: card.mode, meta: image.meta, generationId: card.id,
                           imageId: image.id, choose: Boolean(sendAs), own: currentVersionId });
            return true;
        }
        if (event.target.closest?.('[data-gen-resources]')) {
            showImageResources(image, currentVersionId, { leaving: () => previousPlace.remember(
                `#mm_images [data-view-generation-image="${Number(image.id)}"]`),
                send: generationResourcesLine({ infotext: image.infotext, mode: card.mode, meta: image.meta,
                                                generationId: card.id, imageId: image.id, own: currentVersionId }) });
            return true;
        }
        if (event.target.closest?.('[data-gen-delete]')) {
            deleteGenerationImage(card, image);
            return true;
        }
        return false;
    },
};

function viewGenerationImage(imageId) {
    const at = generationViewerImages().findIndex(({ image }) => Number(image.id) === imageId);
    if (at >= 0) openViewer(generationViewerSource, at);
}

/** Rate the image the viewer shows; one the switches now hide leaves, and the next shows in its place. */
async function rateInViewer(value) {
    const index = viewerIndex();
    const { card, image } = generationViewerImages()[index] || {};
    if (!image) return;
    await rateGeneration(card.id, value, image.id);
    if (viewerIndex() === index) showImage(index);
}

/** Delete one image of a generation, from the viewer: asked first, and whether its file goes too. */
async function deleteGenerationImage(card, image) {
    const index = viewerIndex();
    const answer = await askToDelete('Delete this image?', 1);
    if (!answer) return;
    if (!await requestImageDelete(image.id, answer.withFiles, (message) => setStatus(message, true))) return;
    // A rating answered meanwhile put another card in this one's place (#257).
    card = drawnGeneration(card.id).card || card;
    for (const key of ['images', 'all']) {
        if (card[key]) card[key] = card[key].filter((i) => Number(i.id) !== Number(image.id));
    }
    card.matching_count = Math.max(0, (card.matching_count || 1) - 1);
    card.image_count = Math.max(0, (card.image_count || 1) - 1);
    if (!(card.all || card.images || []).length) removeGenerationCard(card.id);
    else redrawGenerationCard(card.id);
    await refreshGenerationTotals();
    if (viewerIndex() === index) showImage(index);
}

// A card's image, or a video's ⤢, opens the viewer: from data on it, not an
// inline handler, as every image here opens.
work.listen(document, 'click', (event) => {
    const civitai = event.target.closest?.('#mm_images [data-view-index]');
    if (civitai) {
        event.preventDefault();
        viewCivitaiImage(Number(civitai.getAttribute('data-view-index')));
        return;
    }
    const own = event.target.closest?.('#mm_images [data-view-generation-image]');
    // Selecting, a click ticks the card instead (the listener beside Select).
    if (own && !selectingGenerations) {
        event.preventDefault();
        viewGenerationImage(Number(own.getAttribute('data-view-generation-image')));
    }
});

/** A card for one generation: its images on the left, its settings on the right. */
function renderGenerationCard(card, index) {
    const images = card.all || card.images || [];
    const first = (card.images || [])[0] || {};
    const prompt = first.meta?.prompt || '';
    // The card's Send sends this image, the one its text shows (#236): nothing to send, and both say why (#410).
    const sendWhy = generationSendRefusal(first);
    const when = card.created_at
        ? new Date(card.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
        : '';
    const count = card.image_count || images.length;
    const imagesText = card.matching_count < count
        ? `${card.matching_count} of ${count} images here`
        : `${count} ${count === 1 ? 'image' : 'images'}`;
    const preview = (card.images || []);
    const moreThanShown = card.matching_count > preview.length;
    const resourcesLabel = resourceButtonLabel(generationResourcesImage(card));
    return `
        <div class="mm-image-card mm-generation-card" data-generation="${Number(card.id)}">
            <div class="mm-image-left">
                ${selectingGenerations ? `<label class="mm-select-tick" title="Select">
                    <input type="checkbox" data-mm-pick="${Number(card.id)}" ${pickedGenerations.has(card.id) ? 'checked' : ''}></label>` : ''}
                <div class="mm-generation-preview mm-generation-preview-${Math.min(preview.length, 4)}">
                    ${preview.map((img) => generationImageHtml(img, { viewable: true })).join('')}
                </div>
                ${rateGenerations ? ratingRowHtml(card.matching_count <= 1 ? first : card,
                                                  'modelManager.rateGeneration', { generation: Number(card.id) }) : ''}
            </div>
            <div class="mm-image-right">
                <div class="mm-generation-when">${escapeHtml([when, card.mode, imagesText].filter(Boolean).join(' · '))}</div>
                ${imageTextHtml(first)}
                <div class="mm-image-actions">
                    <button class="mm-btn primary mm-send-btn" data-action="modelManager.sendGeneration" data-generation="${Number(card.id)}"${
                        sendWhy ? ` disabled title="${escapeHtml(sendWhy)}"` : ''}>
                        Send to ${sendTab(card)}
                    </button>
                    <button class="mm-btn secondary mm-send-as-btn" data-action="modelManager.sendGenerationAs"
                            data-generation="${Number(card.id)}" title="${escapeHtml(sendWhy || 'Pick the checkpoint to send with')}"${
                                sendWhy ? ' disabled' : ''}>Send as…</button>
                    <button class="mm-btn secondary" data-copy="${escapeHtml(prompt)}">Copy Prompt</button>
                    ${resourcesLabel ? `<button class="mm-btn secondary" data-resources-generation="${Number(card.id)}"
                        data-action="modelManager.showGenerationResources" data-generation="${Number(card.id)}">${resourcesLabel}</button>` : ''}
                    ${moreThanShown || card.all ? `<button class="mm-btn secondary" data-action="modelManager.showAllGeneration" data-generation="${Number(card.id)}">
                        ${card.all ? 'Hide images' : 'Show images'} (${card.matching_count})</button>` : ''}
                    <button class="mm-btn danger" data-action="modelManager.deleteGeneration" data-generation="${Number(card.id)}">Delete</button>
                </div>
                ${card.all ? `<div class="mm-generation-all">${card.all.map((img) => rateGenerations
                    ? `<div class="mm-generation-rated">${generationImageHtml(img, { viewable: true })}${ratingRowHtml(img,
                        'modelManager.rateGeneration', { generation: Number(card.id), image: Number(img.id) })}</div>`
                    : generationImageHtml(img, { viewable: true })).join('')}</div>` : ''}
            </div>
        </div>`;
}

/**
 * Send a generation back to the tab it was made in: Forge set up as it was
 * made with (sendInfotext), then the infotext of the first image the card
 * shows - the one its prompt and Copy Prompt are of, which the switches and
 * the gallery's files decide (#236) - pasted as Forge's PNG Info sends one,
 * and the scheduler and hires fix as every send sets them. An img2img
 * generation's source image is not kept, so img2img gets its settings and a
 * word to add an image.
 */
async function sendGeneration(id, { choose = false } = {}) {
    const { card } = drawnGeneration(id);
    const first = card?.images?.[0];
    if (generationSendRefusal(first)) {
        console.error('[ModelManager] No infotext to send for generation', card?.id);
        return;
    }
    previousPlace.remember(`#mm_images .mm-generation-card[data-generation="${Number(card.id)}"]`);
    if (await sendInfotext({ infotext: first.infotext, mode: card.mode, meta: first.meta, generationId: card.id,
                             imageId: first.id, choose, own: currentVersionId })) {
        console.log(`[ModelManager] Sent generation ${card.id} to ${sendTab(card)}`);
    }
}

/** Show every image of a generation this gallery has, in the card; or hide them again. */
async function showAllGeneration(id) {
    const { card } = drawnGeneration(id);
    if (!card) return;
    if (card.all) {
        card.all = null;
        redrawGenerationCard(id);
        return;
    }
    try {
        const data = await apiCall({ endpoint: `/model-manager/generations/${card.id}/images`, params: {
            path: currentModelPath,
            nsfw_images: nsfwMode, hide_promptless_images: hidePromptlessImages,
        } });
        if (data.success) {
            card.all = data.images || [];
            redrawGenerationCard(id);
        }
    } catch (error) {
        console.error('[ModelManager] Failed to load a generation\'s images:', error);
    }
}

/**
 * Delete a generation's record, asking first - and whether its image files go
 * too - as every gallery of your own images asks (#107).
 */
async function deleteGeneration(id) {
    const { card } = drawnGeneration(id);
    if (!card) return;
    const n = card.image_count || 1;
    const answer = await askToDelete(`Delete this generation of ${n} image${n === 1 ? '' : 's'}?`, n);
    if (!answer) return;
    const { withFiles } = answer;
    const data = await requestGenerationDelete(card.id, withFiles, (message) => setStatus(message, true));
    if (!data) return;
    const failed = data.failed || [];
    setStatus(withFiles
        ? `Deleted the generation and ${data.deleted_files} image file${data.deleted_files === 1 ? '' : 's'}`
          + (failed.length ? `; ${failed.length} could not be deleted` : '')
        : 'Deleted the generation\'s record; its image files are still on disk', failed.length > 0);
    removeGenerationCard(card.id);
    await refreshGenerationTotals();
}


// How wide the gallery draws a card's image, measured as each list is drawn.
let galleryWidth = null;

// A Civitai image's card, as both tabs draw it (shared/image_card.mjs): this
// tab's Send - disabled for an image Civitai gave no data - Show All and
// Resources, and the version its gallery is of.
const IMAGE_ACTIONS = { send: 'modelManager.sendImage', sendAs: 'modelManager.sendImageAs',
                        showAll: 'modelManager.showImageMeta', resources: 'modelManager.showResources' };
function renderImageCard(img, index) {
    const sendBlocked = cannotSend(img);
    return sharedImageCard(img, index, { width: galleryWidth, actions: IMAGE_ACTIONS,
                                         sendBlocked, asUploaded: asUploaded().gallery, gallery: galleryRow() });
}

/**
 * The open model's version as the Resources dialog's row (#479's follow-up),
 * listed where a gallery image's data does not name it: the file Send sets
 * up for the gallery's images. The library row's `id` is the version's, its
 * `model_id` the model's. None for a version with no Civitai id, nor one with
 * no file, whose file Send cannot load.
 */
function galleryRow() {
    const model = openModel;
    const version = model ? sentFile(shownVersion(model)) : null;
    if (!currentVersionId || !version?.file_path) return null;
    return { versionId: Number(currentVersionId), modelId: version.model_id ?? model.model_id ?? null,
             name: model.display_name || '', versionName: version.version_name || '', type: galleryKind(model, version) };
}

// Show All, the same window in both tabs.
const showImageMetaAt = (imageIndex) => showImageMeta(imageGallery.images[imageIndex]);


/** Relabel the gallery's Resources buttons from what is known now - your generations' too. */
function updateResourceButtons() {
    document.querySelectorAll('#mm_images [data-resources-index]').forEach((button) => {
        const img = imageGallery.images[Number(button.dataset.resourcesIndex)];
        const label = img ? resourceButtonLabel(img, galleryRow()) : '';
        if (label) button.textContent = label;
        else button.remove();
    });
    document.querySelectorAll('#mm_images [data-resources-generation]').forEach((button) => {
        const { card } = drawnGeneration(Number(button.dataset.resourcesGeneration));
        const label = card ? resourceButtonLabel(generationResourcesImage(card)) : '';
        if (label) button.textContent = label;
        else button.remove();
    });
}
// New hash answers (resources.mjs): the Civitai Browser relabels its own.
work.listen(window, 'mm-resource-hashes', updateResourceButtons);

/**
 * Learn what the server already knows about the gallery's hashes - its
 * images', and your generations' - and relabel the buttons with it
 * (learnResourceHashes in resources.mjs).
 */
function refreshResourceButtons(images = [...imageGallery.images, ...generationCards.map(generationResourcesImage)]) {
    return learnResourceHashes(images);
}

// Show the resources behind an image, resolved and merged
function showResources(imageIndex) {
    const img = imageGallery.images[imageIndex];
    const model = openModel;
    const send = img ? gallerySendLine({ img, model, version: model ? sentFile(shownVersion(model)) : null,
                                         gallery: galleryRow() }) : null;
    return showImageResources(img, currentVersionId, { leaving: () => previousPlace.remember(
        `#mm_images .mm-image-card[data-index="${Number(imageIndex)}"]`), send, gallery: galleryRow() });
}

/**
 * One of your generations' resources, in the same dialog: its LoRAs and
 * embeddings, as its images list them (api/generations.image_resources).
 */
function showGenerationResources(id) {
    const { card } = drawnGeneration(id);
    if (!card) return undefined;
    // Its Send line sends what its card's Send does (#377): the first image the card shows (#236), by the
    // generation's id, which the image the dialog lists drops.
    const first = card.images?.[0];
    const send = generationResourcesLine({ infotext: first?.infotext, mode: card.mode, meta: first?.meta,
                                          generationId: card.id, imageId: first?.id, own: currentVersionId });
    return showImageResources(generationResourcesImage(card), currentVersionId, { leaving: () => previousPlace.remember(
        `#mm_images .mm-generation-card[data-generation="${Number(card.id)}"]`), send });
}

/**
 * A generation card's resources as one image's: every LoRA and embedding of
 * the images it holds, each once - a batch's iterations can each load their
 * own.
 */
function generationResourcesImage(card) {
    const seen = new Set();
    const resources = [];
    for (const img of card.all || card.images || []) {
        for (const r of (img.meta || {}).resources || []) {
            const key = `${(r.hash || '').toLowerCase()}|${r.type}:${r.name}`;
            if (seen.has(key)) continue;
            seen.add(key);
            resources.push(r);
        }
    }
    return { meta: { resources } };
}

// Load the next page, filled from Civitai first if the library cannot fill it.
const loadMoreImages = () => imageGallery.more((number) => loadGalleryPage(number, { append: true }));

/**
 * The version whose gallery is showing: the one picked in the details panel,
 * or the grid's own row where the model has one version.
 */
function shownVersion(model) {
    return (currentVersions.length && currentVersions[selectedVersionIndex]) || model;
}

/**
 * The file of `shown`'s version Send uses - the one its Files list marks
 * (send_plan.send_files) - or `shown` for a version of one file, or of none
 * Send uses: the galleries are the version's, whichever file is shown.
 */
function sentFile(shown) {
    const files = versionFiles(shown);
    return (files.length > 1 && files.find((f) => f.send_uses)) || shown;
}

async function sendToTxt2img(imageIndex, { choose = false } = {}) {
    const img = imageGallery.images[imageIndex];
    if (!img || !img.meta) {
        console.error('[ModelManager] No image data at index', imageIndex);
        return;
    }

    // Save current scroll position before navigating away
    previousPlace.remember(`#mm_images .mm-image-card[data-index="${Number(imageIndex)}"]`);

    const model = openModel;
    await sendGalleryImage({ img, model, version: model ? sentFile(shownVersion(model)) : null, choose,
                             gallery: galleryRow() });
}

// Close details panel
// Jump straight to one model, e.g. from the Civitai Browser: this tab first,
// once it shows - the grid measures itself, and a hidden tab measures nothing.
// Every filter is relaxed first - an active NSFW, type or SFW-only filter
// would otherwise hide the very model the caller asked to show. SFW only was
// once left on, and a generation's model with one explicit image was "not
// found", its file in the library.
async function showModel(query) {
    await showTab('modelManager');
    const setValue = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.value = value;
    };
    const setChecked = (selector, checked) => {
        document.querySelectorAll(selector).forEach(cb => { cb.checked = checked; });
    };

    typeList?.set([]);
    syncCheckpointType('mm', []);
    setValue('mm_civitai', '');
    setValue('mm_base_model', '');
    setValue('mm_is_bookmarked', '');
    setValue('mm_min_versions', '');
    setValue('mm_newer_version', '');
    setValue('mm_min_size', '');
    setValue('mm_max_size', '');

    setChecked('#mm_nsfw_panel input[type="checkbox"][value]', true);
    const useMax = document.getElementById('mm_nsfw_use_max');
    if (useMax) useMax.checked = true;
    updateNsfwDisplay();

    setChecked('#mm_commercial_panel input[type="checkbox"][value]', true);
    updateCommercialDisplay();

    const sfwOnly = document.getElementById('mm_sfw_only');
    if (sfwOnly) sfwOnly.checked = false;
    syncSfwOnlyBanner();
    drawOptions();

    setValue('mm_checkpoint_type', '');
    setValue('mm_allow_derivatives', '');
    setValue('mm_allow_different_license', '');
    drawPickMenus();

    setValue('mm_search', query);

    await loadModelsNow(1);
    // The model asked for is in whichever tab holds it: a pinned one is not
    // in Unpinned.
    if (!currentModels.length && gridTabCounts) {
        const other = gridTab === 'pinned' ? 'others' : 'pinned';
        if (gridTabCounts[other] > 0) {
            gridTab = other;
            updateGridTabs();
            await loadModelsNow(1);
        }
    }

    // A targeted lookup normally returns exactly one model - open it
    if (currentModels.length === 1) {
        await selectModel(0);
        // Where the jump lands (#263): the model's details.
        return '#mm_details';
    }
    // Not where a filter changed meanwhile and cleared what it found.
    if (currentModels.length === 0 && gridLoaded) {
        // A file looked up by its path is named by its file name.
        const what = query.startsWith('path:') ? query.slice(5).split(/[\\/]/).pop() : query;
        setStatus(`Nothing found for "${what}". It may not be downloaded, or the database needs a refresh.`, true);
    }
    return undefined;
}

/**
 * Show one model file here, from another tab: this tab, the file's model,
 * and the version that file is - not the one the model's row happens to name.
 * The Generations tab's "Show model in Model Manager" asks with the
 * checkpoint a generation's record names.
 */
async function showFile(path) {
    if (!path) return undefined;
    const landing = await showModel(`path:${path}`);
    const wanted = currentVersions.findIndex((v) => (v.file_path || '').toLowerCase() === path.toLowerCase());
    if (wanted >= 0) await selectVersion(wanted);
    return landing;
}

/**
 * Show one version here, from another tab, by its id - this tab, its model,
 * and that version: the file `path` names, of a version with several, else
 * its first. What the Generations tab asks for: a path was passed about
 * before, and printed back as "path:F:\..." when nothing was found.
 */
async function showVersion(versionId, path) {
    const id = Number(versionId);
    if (!id) return undefined;
    const landing = await showModel(`version:${id}`);
    const files = currentVersions.filter((v) => Number(v.id) === id);
    const file = files.find((v) => path && (v.file_path || '').toLowerCase() === path.toLowerCase()) || files[0];
    if (file) await selectVersion(currentVersions.indexOf(file));
    return landing;
}

/**
 * What the other tabs may open this one at, through the loading module
 * (open, #184): a model, a file, a version - and the sync's dialog, which a
 * note's Sync opens from any tab.
 */
export const entries = { showModel, showFile, showVersion, showSyncDialog: (options) => showSyncDialog(options) };

/**
 * The Information table's first row. The button works out which version to
 * send when pressed - the one shown then - rather than carrying an id that a
 * switch of version would leave behind. Beside it, the whole model's Civitai
 * images (#501), whichever version is shown.
 */
function showInCivitaiRow() {
    return `<tr class="mm-show-in-cb-row"><td colspan="2"><div class="mm-show-in">`
        + `<button class="mm-btn secondary mm-btn-small" data-action="modelManager.showInCivitaiBrowser"`
        + `${linkTo('civitaiBrowser', 'Open this version in the Civitai Browser tab')}>Show in Civitai Browser</button>`
        + `<button class="mm-btn secondary mm-btn-small" data-action="modelManager.showInCivitaiImages"`
        + `${linkTo('gallery', 'Show the Civitai images stored for this model, every version, in the Civitai Images tab')}>`
        + `Show in Civitai Images</button></div></td></tr>`;
}

/** The query that shows the version on screen in the Civitai Browser. */
function civitaiBrowserQuery() {
    const model = openModel;
    const modelId = safeId(model?.model_id);
    if (!modelId) return null;
    const versionId = safeId(remoteVersionId !== null ? remoteVersionId : shownVersion(model).id);
    return versionId ? `model:${modelId} version:${versionId}` : `model:${modelId}`;
}

function showInCivitaiBrowser() {
    openInCivitaiBrowser(civitaiBrowserQuery());
}

/** "model:<id> version:<id>" in the Civitai Browser tab, through the loading module (#184). */
async function openInCivitaiBrowser(query) {
    if (!query) return;
    previousPlace.remember();
    await open('civitaiBrowser', 'showModel', query);
}

/** The open model's images in the Civitai Images tab, through the loading module (#184). */
async function showInCivitaiImages() {
    const modelId = safeId(openModel?.model_id);
    if (!modelId) return;
    previousPlace.remember();
    await open('gallery', 'showSearch', `model:${modelId}`);
}

function closeDetails() {
    const detailsContainer = document.getElementById('mm_details');
    const imagesContainer = document.getElementById('mm_images');

    if (detailsContainer) detailsContainer.style.display = 'none';
    if (imagesContainer) imagesContainer.style.display = 'none';

    openModel = null;
    markOpenCard();
}

// Utility functions

function formatFileSize(bytes) {
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let size = bytes;
    let unitIndex = 0;
    while (size >= 1024 && unitIndex < units.length - 1) {
        size /= 1024;
        unitIndex++;
    }
    return `${size.toFixed(1)} ${units[unitIndex]}`;
}


function formatDate(dateStr) {
    if (!dateStr) return 'Unknown';
    try {
        const date = new Date(dateStr);
        return date.toLocaleDateString();
    } catch {
        return dateStr;
    }
}

// The model's licence rows: Civitai's, as the library stores them (#490).
function licenceOf(model) {
    const civitai = model.civitai_model;
    return civitai ? licenceRows({ commercial: civitai.allow_commercial_use, derivatives: civitai.allow_derivatives,
                                   differentLicense: civitai.allow_different_license }) : '';
}


// Save Search: one set of filters, in the database (savedSearch in
// filters.mjs) - it was in this browser's storage, and is moved from there the
// first time. It fills the filters when the tab opens; Load Models, which
// waits for it, loads them.
const LEGACY_SAVED_FILTERS = 'mm_saved_filters';

/** The filters as the bar shows them, as Save Search keeps them. */
function currentSearchFilters() {
    const filters = {
        search: document.getElementById('mm_search')?.value || '',
        type: typeFilterValue(),
        base_model: document.getElementById('mm_base_model')?.value || '',
        civitai: document.getElementById('mm_civitai')?.value || '',
        is_bookmarked: document.getElementById('mm_is_bookmarked')?.value || '',
        min_versions: document.getElementById('mm_min_versions')?.value || '',
        newer_version: document.getElementById('mm_newer_version')?.value || '',
        min_size: document.getElementById('mm_min_size')?.value || '',
        max_size: document.getElementById('mm_max_size')?.value || '',
        sort_by: document.getElementById('mm_sort_by')?.value || 'name',
        sort_order: document.getElementById('mm_sort_order')?.value || 'asc',
        allow_derivatives: document.getElementById('mm_allow_derivatives')?.value || '',
        allow_different_license: document.getElementById('mm_allow_different_license')?.value || '',
        nsfw_use_max: document.getElementById('mm_nsfw_use_max')?.checked || false,
        preview_least_nsfw: previewLeastNsfwFromCheckbox(),
        sfw_only: document.getElementById('mm_sfw_only')?.checked || false,
        checkpoint_type: document.getElementById('mm_checkpoint_type')?.value || '',
        commercial_use: [],
        nsfw_levels: []
    };

    // Get NSFW level checkboxes
    const nsfwCheckboxes = document.querySelectorAll('#mm_nsfw_panel input[type="checkbox"][value]');
    nsfwCheckboxes.forEach(cb => {
        if (cb.checked) filters.nsfw_levels.push(cb.value);
    });
    document.querySelectorAll('#mm_commercial_panel input[type="checkbox"][value]').forEach(cb => {
        if (cb.checked) filters.commercial_use.push(cb.value);
    });
    return filters;
}

// ------------------------------------------------------- Reset filters (#113)
// The bar at its defaults, read from it as the tab binds it and before a
// saved search fills it, so the markup alone says what they are.
let startFilters = null;
let startState = '';        // barState() then

/** The bar to compare with its defaults: the preview box apart, as its setting comes later. */
function barState() {
    return JSON.stringify({ ...currentSearchFilters(), preview_least_nsfw: null,
                            several: document.getElementById('mm_type_several')?.checked || false });
}

function drawReset() {
    if (!startFilters) return;
    // The preview box's default is its setting, once known.
    drawResetButton('mm_reset_btn', barState() !== startState || previewLeastNsfwFromCheckbox() !== (previewSetting ?? true));
}

/**
 * The search box, every filter and the sort back to their defaults. A saved
 * search stays saved. Nothing is loaded: as after any other change of a
 * filter, Load Models does that.
 */
function resetFilters() {
    if (!startFilters) return;
    const several = document.getElementById('mm_type_several');
    if (several) several.checked = false;
    applySearchFilters({ ...startFilters, preview_least_nsfw: null });
    // The preview box goes by its setting: as it is known, or as the first load brings it.
    previewLeastNsfwInitialized = previewSetting !== null;
    previewLeastNsfwUserTouched = false;
    setPreviewCheckboxFrom(previewSetting ?? true);
}

// ------------------------------------------------ results follow their filters
// Any change of a filter clears the results (#512): Next asked for page 8 of
// a list with 3, as each page is asked for by the filters as they then are.

/** The filters as they are, to compare - the preview box apart, which only says which pictures the cards show. */
function askedBy() {
    return JSON.stringify({ ...currentSearchFilters(), preview_least_nsfw: null });
}

/** After any change of a filter: results of other filters go - at the end of a load, where one runs. */
function followFilters() {
    drawReset();
    if (resultsBy === null || isLoading || askedBy() === resultsBy) return;
    // As the tab starts: no cards or counts, and Pinned loads nothing.
    resultsBy = null;
    currentModels = [];
    currentPage = 1;
    totalModels = 0;
    gridTabCounts = null;
    gridLoaded = false;
    updateGridTabs();
    renderModelGrid([]);
    setStatus('The filters changed. Press Load Models to see the new results.');
}
// After what the press itself changes: a click on the highest NSFW level unticks it for a moment.
for (const type of ['change', 'input']) {
    work.listen(document, type, (event) => {
        if (event.target?.closest?.('.model-manager-filters')) tabScope.later(followFilters, 0);
    });
}

async function saveSearchFilters() {
    const filters = currentSearchFilters();
    if (!await saveSearch('model_manager', filters)) {
        setStatus('Could not save the search: the server did not keep it.', true);
        return;
    }
    console.log('[ModelManager] Saved search filters:', filters);
    flashSaveSearch('mm_save_search_btn', '✓ Saved');
}

// The Base Model filter lists what this library holds, asked of the server.
// It used to be written into the markup, and named only the base models
// installed when it was written: a Wan 2.1 or Anima model could not be
// filtered to at all.
async function loadBaseModelOptions() {
    try {
        const data = await apiCall({ endpoint: '/model-manager/filters' });
        if (data && data.success) fillBaseModels(data.base_models || []);
    } catch (error) {
        console.warn('[ModelManager] Could not load the base models:', error);
    }
}

function fillBaseModels(values) {
    const select = document.getElementById('mm_base_model');
    if (!select) return;
    const chosen = select.value;
    const option = (value, label) => {
        const element = document.createElement('option');
        element.value = value;
        element.textContent = label;
        return element;
    };
    select.replaceChildren(option('', 'All'),
                           ...sortBaseModels(values.filter(Boolean)).map((v) => option(v, v)));
    selectBaseModel(chosen);
}

/**
 * Select a base model, listing it if the filter does not. A saved search is
 * restored without waiting for the list, and may name a base model no longer
 * in the library; either way a missing option would quietly make it "All".
 */
function selectBaseModel(value) {
    const select = document.getElementById('mm_base_model');
    if (!select) return;
    if (value && ![...select.options].some((o) => o.value === value)) {
        const element = document.createElement('option');
        element.value = value;
        element.textContent = value;
        select.appendChild(element);
    }
    select.value = value || '';
}

/**
 * While "Only Show Models with SFW images" is ticked and a trained model
 * judges prompts, say so above the results. The word list needs no note.
 */
// Listened for on the page, not on the checkbox: the tab's markup may not be
// there yet when init() runs, and Gradio replaces it when it redraws - a
// listener on the element was lost, and ticking the box showed no banner.
// For the same redraw, which resets inline styles, it is shown again after.
work.listen(document, 'change', (event) => {
    if (event.target?.id === 'mm_sfw_only') syncSfwOnlyBanner();
});
work.afterUpdate(syncSfwOnlyBanner);

function syncSfwOnlyBanner() {
    const banner = document.getElementById('mm_sfw_only_banner');
    const note = document.getElementById('mm_sfw_only_banner_model');
    if (!banner || !note) return;
    const text = nsfwModelNoteHtml();
    setHtml(note, text);
    banner.style.display = text && document.getElementById('mm_sfw_only')?.checked ? 'flex' : 'none';
}

/**
 * Fill the filters from the saved search, if there is one. One kept in this
 * browser, from before it was in the database, is moved there first.
 */
async function loadSearchFilters() {
    let filters = await savedSearch('model_manager');
    let legacy = null;
    try {
        legacy = localStorage.getItem(LEGACY_SAVED_FILTERS);
    } catch (e) { /* storage blocked: nothing to move */ }
    if (!filters && legacy) {
        try {
            filters = JSON.parse(legacy);
        } catch (e) {
            filters = null;
        }
        if (filters && await saveSearch('model_manager', filters)) {
            console.log('[ModelManager] Moved the saved search from this browser to the database');
        }
    }
    if (legacy) {
        try {
            localStorage.removeItem(LEGACY_SAVED_FILTERS);
        } catch (e) { /* as above */ }
    }
    if (!filters) return false;
    return applySearchFilters(filters);
}

/** Fill the filter bar from a saved search. */
function applySearchFilters(filters) {
    try {

        if (Object.prototype.hasOwnProperty.call(filters, 'search')) document.getElementById('mm_search').value = filters.search;
        // Comma-joined since #341: a search saved with several types ticks Select several.
        if (Object.prototype.hasOwnProperty.call(filters, 'type')) {
            typeList?.set(String(filters.type || '').split(','), { more: 'several' });
            syncCheckpointType('mm', typeValues());
        }
        if (Object.prototype.hasOwnProperty.call(filters, 'base_model')) selectBaseModel(filters.base_model);
        if (Object.prototype.hasOwnProperty.call(filters, 'civitai')) document.getElementById('mm_civitai').value = filters.civitai;
        if (Object.prototype.hasOwnProperty.call(filters, 'is_bookmarked')) document.getElementById('mm_is_bookmarked').value = filters.is_bookmarked;
        if (Object.prototype.hasOwnProperty.call(filters, 'min_versions')) document.getElementById('mm_min_versions').value = filters.min_versions;
        if (Object.prototype.hasOwnProperty.call(filters, 'newer_version')) document.getElementById('mm_newer_version').value = filters.newer_version;
        for (const [key, id] of [['min_size', 'mm_min_size'], ['max_size', 'mm_max_size']]) {
            if (Object.prototype.hasOwnProperty.call(filters, key)) document.getElementById(id).value = filters[key];
        }
        if (Object.prototype.hasOwnProperty.call(filters, 'sort_by')) document.getElementById('mm_sort_by').value = filters.sort_by;
        if (Object.prototype.hasOwnProperty.call(filters, 'sort_order')) document.getElementById('mm_sort_order').value = filters.sort_order;
        if (Object.prototype.hasOwnProperty.call(filters, 'allow_derivatives')) document.getElementById('mm_allow_derivatives').value = filters.allow_derivatives;
        if (Object.prototype.hasOwnProperty.call(filters, 'allow_different_license')) document.getElementById('mm_allow_different_license').value = filters.allow_different_license;
        // Both kept since #113: a search saved before leaves them as they are.
        if (Object.prototype.hasOwnProperty.call(filters, 'checkpoint_type')) document.getElementById('mm_checkpoint_type').value = filters.checkpoint_type;
        if (Object.prototype.hasOwnProperty.call(filters, 'commercial_use')) {
            document.querySelectorAll('#mm_commercial_panel input[type="checkbox"][value]').forEach(cb => {
                cb.checked = filters.commercial_use?.includes(cb.value) || false;
            });
            updateCommercialDisplay();
        }
        drawPickMenus();

        const sfwOnly = document.getElementById('mm_sfw_only');
        if (sfwOnly && Object.prototype.hasOwnProperty.call(filters, 'sfw_only')) {
            sfwOnly.checked = Boolean(filters.sfw_only);
            syncSfwOnlyBanner();
        }
        drawOptions();

        // Set NSFW checkboxes
        const useMaxCb = document.getElementById('mm_nsfw_use_max');
        if (useMaxCb) useMaxCb.checked = filters.nsfw_use_max || false;

        // Saved searches store the API's flag, not the checkbox's, so ones
        // saved before the checkbox was reworded still restore correctly.
        if (Object.prototype.hasOwnProperty.call(filters, 'preview_least_nsfw') && filters.preview_least_nsfw !== null) {
            if (setPreviewCheckboxFrom(filters.preview_least_nsfw)) {
                previewLeastNsfwInitialized = true;
            }
        }

        const nsfwCheckboxes = document.querySelectorAll('#mm_nsfw_panel input[type="checkbox"][value]');
        nsfwCheckboxes.forEach(cb => {
            cb.checked = filters.nsfw_levels?.includes(cb.value) || false;
        });

        // Update NSFW display
        updateNsfwDisplay();

        console.log('[ModelManager] Loaded saved filters:', filters);
        return true;
    } catch (e) {
        console.error('[ModelManager] Error loading saved filters:', e);
        return false;
    }
}

async function clearSearchFilters() {
    if (!await saveSearch('model_manager', null)) {
        setStatus('Could not clear the saved search: the server did not answer.', true);
        return;
    }
    console.log('[ModelManager] Cleared saved filters');
    flashSaveSearch('mm_save_search_btn', '✗ Cleared');
}

// Initialize with retry logic for Gradio-rendered content
function init() {
    console.log('[ModelManager] Initializing...');
    bindElements();
    loadNsfwDetection().then(syncSfwOnlyBanner);

}

function bindElements() {
    const loadBtn = document.getElementById('mm_load_btn');
    const searchInput = document.getElementById('mm_search');
    const previewLeastNsfwCheckbox = document.getElementById('mm_preview_show_nsfw');

    if (!loadBtn) {
        console.log('[ModelManager] Button not found yet, retrying...');
        tabScope.later(bindElements, 500);
        return;
    }

    console.log('[ModelManager] Found elements, binding events');

    // Setup NSFW controls
    setupNsfwControls();

    // Setup Commercial Use controls
    setupCommercialControls();

    // Remove any existing listeners by cloning
    const newLoadBtn = loadBtn.cloneNode(true);
    loadBtn.parentNode.replaceChild(newLoadBtn, loadBtn);

    newLoadBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        console.log('[ModelManager] Load button clicked');
        loadModels(1);  // Reset to page 1 when filters change
    });

    // Both tabs carry this; the shared helper waits for the answer
    // and the markup, in whichever order they turn up.
    showApiKeyBanner('mm_api_key_warning');
    showNotes('model_manager', 'mm_notes');

    // Trained/Merge only applies to checkpoints, so it follows the Type
    // control rather than sitting there looking usable.
    setupTypeControls();
    pickMenus = PICK_MENUS.map((menu) => pickMenu({ ...menu, tab: 'model_manager_app' }, tabScope));
    setupOptionsControls();

    // Sync: its buttons and dialog (shared/jobs.mjs).
    bindJobControls();

    // Bind save search button
    const saveSearchBtn = document.getElementById('mm_save_search_btn');
    if (saveSearchBtn) {
        saveSearchBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            saveSearchFilters();
        });
        saveSearchBtn.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            clearSearchFilters();
        });
    }

    if (searchInput) {
        searchInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                loadModels(1);  // Reset to page 1 when searching
            }
        });
    }

    if (previewLeastNsfwCheckbox) {
        previewLeastNsfwCheckbox.addEventListener('change', () => {
            previewLeastNsfwUserTouched = true;
        });
    }

    console.log('[ModelManager] Ready - click handlers bound');

    // How the bar starts, for Reset filters: before the saved search fills it.
    startFilters = currentSearchFilters();
    startState = barState();
    drawReset();

    // Load saved filters if available - Load Models waits for them.
    savedFiltersReady = loadSearchFilters().catch(() => false);
    loadBaseModelOptions();

    // A place saved before - this page's, or before a reload - shows its button.
    previousPlace.update();

    // Check for ongoing processes
    checkOngoingProcesses();
}



// Setup scroll-to-top button
function setupScrollToTop() {
    // Create button if it doesn't exist
    let scrollBtn = document.querySelector('.mm-scroll-to-top');
    if (!scrollBtn) {
        scrollBtn = document.createElement('button');
        scrollBtn.className = 'mm-scroll-to-top';
        scrollBtn.innerHTML = '↑';
        scrollBtn.title = 'Scroll to top';
        scrollBtn.addEventListener('click', () => {
            window.scrollTo({
                top: 0,
                behavior: 'smooth'
            });
        });
        document.body.appendChild(scrollBtn);
    }

    // Show/hide button based on scroll position
    const SCROLL_THRESHOLD = 300;  // Show after scrolling 300px

    function updateButtonVisibility() {
        if (window.scrollY > SCROLL_THRESHOLD) {
            scrollBtn.classList.add('visible');
        } else {
            scrollBtn.classList.remove('visible');
        }
    }

    // Initial check
    updateButtonVisibility();

    // Listen to scroll events (throttled)
    let scrollTimeout = null;
    tabScope.listen(window, 'scroll', () => {
        if (scrollTimeout) return;
        scrollTimeout = tabScope.later(() => {
            updateButtonVisibility();
            scrollTimeout = null;
        }, 100);
    }, { passive: true });
}

// ---------------------------------------------------------------- markup
// What this tab's markup does, by name: a card, a button or a field says it
// in data-action, and carries what it needs in data-* (shared/calls.mjs, #95).
work.provide('modelManager.toggleNsfwDropdown', () => nsfwList?.toggle());
work.provide('modelManager.toggleCommercialDropdown', () => commercialList?.toggle());
work.provide('modelManager.toggleTypeDropdown', () => typeList?.toggle());
work.provide('modelManager.toggleOptions', () => optionsList?.toggle());
work.provide('modelManager.resetFilters', () => resetFilters());
work.provide('modelManager.selectModel', ({ index }) => selectModel(Number(index)));
work.provide('modelManager.goToPage', ({ page }) => goToPage(Number(page)));
work.provide('modelManager.prevPage', () => prevPage());
work.provide('modelManager.nextPage', () => nextPage());
work.provide('modelManager.togglePin', ({ index }) => togglePin(Number(index)));
work.provide('modelManager.togglePanelPin', () => togglePanelPin());
work.provide('modelManager.nsfwMode', (data, box) => setNsfwMode(box.value));
work.provide('modelManager.showPromptless', (data, box) => toggleShowPromptless(box.checked));
work.provide('modelManager.loadMoreImages', () => loadMoreImages());
work.provide('modelManager.selectAllGenerations', () => selectAllGenerations());
work.provide('modelManager.clearGenerationPicks', () => clearGenerationPicks());
work.provide('modelManager.deletePickedGenerations', () => deletePickedGenerations());
work.provide('modelManager.saveGenerations', (data, button) => {
    const picked = pickedSummary();
    return picked.images ? saveMany({ generationIds: picked.ids, hidden: picked.hidden, generations: picked.ids.length }, button)
        : Promise.resolve(false);
});
work.provide('modelManager.rateInViewer', ({ level }) => rateInViewer(Number(level)));
work.provide('modelManager.rateGeneration', ({ generation, level, image }) =>
    rateGeneration(Number(generation), Number(level), image ? Number(image) : null));
work.provide('modelManager.download', ({ modelId, versionId, fileId, fileName, sizeKb, tryPaid }) =>
    startDownload(safeId(modelId), safeId(versionId), safeId(fileId),
                  { fileName, sizeKb, tryPaid: tryPaid === 'true' }));
work.provide('modelManager.selectFile', (data, picker) => selectFile(picker.value));
work.provide('modelManager.sendImage', ({ index }) => sendToTxt2img(Number(index)));
work.provide('modelManager.sendImageAs', ({ index }) => sendToTxt2img(Number(index), { choose: true }));
work.provide('modelManager.showImageMeta', ({ index }) => showImageMetaAt(Number(index)));
work.provide('modelManager.showResources', ({ index }) => showResources(Number(index)));
work.provide('modelManager.selectPill', ({ index }) => selectPill(Number(index)));
work.provide('modelManager.deleteFile', ({ index }) => {
    const file = currentVersions[Number(index)];
    return file ? deleteModel('file', file) : undefined;
});
work.provide('modelManager.toggleBookmark', ({ modelId }) => toggleBookmark(safeId(modelId)));
work.provide('modelManager.deleteModel', ({ scope }) => deleteModel(scope));
work.provide('modelManager.syncModel', () => forceSyncModel());
work.provide('modelManager.closeDetails', () => closeDetails());
work.provide('modelManager.toggleDescription', () => toggleDescription());
work.provide('modelManager.rateGenerations', (data, box) => setRatingGenerations(box.checked));
work.provide('modelManager.selectGenerations', (data, box) => setSelectingGenerations(box.checked));
work.provide('modelManager.refreshGenerations', () => refreshGenerations());
work.provide('modelManager.showGalleryTab', ({ tab }) => showGalleryTab(tab));
work.provide('modelManager.showMoreGenerations', () => showMoreGenerations());
work.provide('modelManager.sendGeneration', ({ generation }) => sendGeneration(Number(generation)));
work.provide('modelManager.sendGenerationAs', ({ generation }) => sendGeneration(Number(generation), { choose: true }));
work.provide('modelManager.showGenerationResources', ({ generation }) => showGenerationResources(Number(generation)));
work.provide('modelManager.showAllGeneration', ({ generation }) => showAllGeneration(Number(generation)));
work.provide('modelManager.deleteGeneration', ({ generation }) => deleteGeneration(Number(generation)));
work.provide('modelManager.showInCivitaiBrowser', () => showInCivitaiBrowser());
work.provide('modelManager.showInCivitaiImages', () => showInCivitaiImages());
work.provide('modelManager.restoreScrollPosition', () => previousPlace.restore());
// The image one of your images was sent from (#108), in the tab that shows it.
work.provide('modelManager.showSentFrom', () => {
    const { image } = generationViewerImages()[viewerIndex()] || {};
    if (!image) return false;
    previousPlace.remember(`#mm_images [data-view-generation-image="${Number(image.id)}"]`);
    closeViewer();
    return showSentFrom(image);
});

/**
 * Started by the loading module once Gradio has drawn the tab (#183): what is
 * declared above, then the tab's own controls, and the button that scrolls
 * back up. What it puts on the page's body - that button, a model's sync
 * overlay - goes when it stops.
 */
export function start(scope) {
    tabScope = scope;
    work.start(scope);
    tabScope.onStop(() => {
        hideSyncOverlay();
        document.querySelector('.mm-scroll-to-top')?.remove();
    });
    init();
    setupScrollToTop();
}
