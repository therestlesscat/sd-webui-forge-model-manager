/**
 * The WebUI's tabs, found by the ids Gradio gives them (#87).
 *
 * They were found by their label, or by position - txt2img the first button,
 * img2img the second - and a translated label or a tab bar the person had
 * reordered found the wrong one, or none. Moving to another tab clicked its
 * button and waited a fixed 100 ms before drawing there: a hidden tab's grid
 * measures nothing. On a slow machine the search ran while the tab was still
 * hidden. showTab() waits for the tab itself to show.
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
const { TIMING } = await shared('core.mjs');

// Each tab's panel: "tab_" and the id it registers with (the WebUI's
// modules/ui.py; ours in scripts/model_manager_ui.py and
// model_manager/ui/tab_model_manager.py). Gradio 4 gives its button the
// panel's id and "-button". img2imgMode is img2img's own mode, beside Sketch
// and Inpaint; the rest of its modes, the same ids in both WebUIs.
const PANELS = {
    txt2img: 'tab_txt2img',
    img2img: 'tab_img2img',
    img2imgMode: 'img2img_img2img_tab',
    img2imgSketch: 'img2img_img2img_sketch_tab',
    img2imgInpaint: 'img2img_inpaint_tab',
    img2imgInpaintSketch: 'img2img_inpaint_sketch_tab',
    img2imgInpaintUpload: 'img2img_inpaint_upload_tab',
    img2imgBatch: 'img2img_batch_tab',
    queue: 'tab_queue_tab',
    generations: 'tab_generations_tab',
    gallery: 'tab_gallery_tab',
    modelManager: 'tab_model_manager_tab',
    civitaiBrowser: 'tab_civitai_browser_tab',
    // The WebUI's own, the same in both: the database notice opens Extensions
    // (#136); a refused page's notice opens Settings.
    extensions: 'tab_extensions',
    settings: 'tab_settings',
};

/**
 * img2img's modes in the order Forge numbers them - the mode a press sends
 * is the index (#34): img2img, Sketch, Inpaint, Inpaint sketch, Inpaint
 * upload, Batch.
 */
export const IMG2IMG_MODES = ['img2imgMode', 'img2imgSketch', 'img2imgInpaint', 'img2imgInpaintSketch',
                              'img2imgInpaintUpload', 'img2imgBatch'];

/**
 * The same modes by the names of their tabs, the same six in both WebUIs
 * (`img2img_tabs`, each one's modules/ui.py): the ⋯ menu's sends into
 * img2img (#299), and the Queue tab's row of an img2img task (#432).
 */
export const IMG2IMG_NAMES = ['img2img', 'Sketch', 'Inpaint', 'Inpaint sketch', 'Inpaint upload', 'Batch'];

function find(id) {
    return (typeof gradioApp === 'function' ? gradioApp() : document).querySelector(`#${id}`);
}

/** A tab's button, or null. */
export function tabButton(tab) {
    return find(`${PANELS[tab]}-button`);
}

/**
 * The WebUI's top-level tab showing, any tab - its panel's id: tab_txt2img,
 * tab_settings - from its selected button, as the WebUI's own
 * get_uiCurrentTab reads it; null when none is.
 */
export function shownPanel() {
    const root = typeof gradioApp === 'function' ? gradioApp() : document;
    const selected = [...root.querySelectorAll('#tabs > .tab-nav > button, #tabs > button')]
        .find((button) => button.classList.contains('selected') || button.getAttribute('aria-selected') === 'true');
    return selected?.id?.replace(/-button$/, '') || null;
}

/** A top-level tab's button, by its panel's id (shownPanel), or null. */
export function panelButton(id) {
    return id ? find(`${id}-button`) : null;
}

/** Whether a tab is the one selected. */
export function tabShowing(tab) {
    const button = tabButton(tab);
    return Boolean(button && (button.classList.contains('selected') || button.getAttribute('aria-selected') === 'true'));
}

/**
 * Show a tab, and resolve once Gradio has shown its panel - it sets the
 * panel's display as it draws, looked at each frame - so what is drawn there
 * can measure itself. At once if it shows already, or has no panel to look
 * at; after TIMING.tabShown at most, so nothing waits for ever. Answers
 * whether it shows.
 */
export function showTab(tab) {
    const button = tabButton(tab);
    if (!button) {
        console.warn(`[ModelManager] The ${tab} tab was not found`);
        return Promise.resolve(false);
    }
    const panel = find(PANELS[tab]);
    const shown = () => !panel || panel.style.display !== 'none';
    button.click();
    if (shown()) return Promise.resolve(true);
    const until = Date.now() + TIMING.tabShown;
    return new Promise((resolve) => {
        const look = () => {
            if (shown() || Date.now() >= until) resolve(shown());
            else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
    });
}

// ------------------------------------------------------------- landing (#263)
// The WebUI is one page with one scroll, and showing a tab keeps it: a jump
// from deep in a gallery opened the other tab at that depth - through the
// bottom while it loaded, as its loading bar shrank the page, and back down
// as Chrome's scroll anchoring followed the images in. A jump now says where
// it lands.

// Between the top of the view and a target landed on: its edge shows.
const LANDING_GAP = 8;
// What the person does to scroll while a jump waits on its entry.
const OWN_SCROLL = ['wheel', 'touchmove', 'keydown'];

function scrollPage(top) {
    window.scrollTo({ top: Math.max(0, Math.round(top)), behavior: 'instant' });
}

/** Where a tab begins on the page: its tab bar - the row a person reads the tab's name in. */
function tabTop(tab) {
    const button = tabButton(tab);
    const bar = button?.parentElement || button;
    return bar ? bar.getBoundingClientRect().top + window.scrollY : 0;
}

/** An element a landing names - itself or by selector - while it shows, or null. */
function shownElement(target) {
    const element = typeof target === 'string'
        ? (typeof gradioApp === 'function' ? gradioApp() : document).querySelector(target) : target;
    const box = element?.getBoundingClientRect?.();
    return box && (box.width > 0 || box.height > 0) ? element : null;
}

/**
 * Show a tab, and land where a jump means to (#263): at once at the tab's
 * top - its tab bar at the top of the view - so whatever the tab redraws or
 * shrinks lies below the view; then at `at`. `at`: nothing, the tab's top; a
 * number, that far below it; { top }, that place on the page - 0, the
 * WebUI's header; a selector or an element, its top at the top of the view,
 * LANDING_GAP below - the tab's top while it is not shown; or a function -
 * an entry - run once the tab shows, its answer any of those. A
 * wheel, a touch or a key while it waits, and it stays where the person
 * took it. Answers whether the tab shows, as showTab() does.
 */
export async function goToTab(tab, at) {
    const shows = await showTab(tab);
    // A tab that never showed is not scrolled to; its entry still runs, as
    // it ran after showTab() alone.
    if (shows) scrollPage(tabTop(tab));
    let moved = false;
    const own = () => { moved = true; };
    OWN_SCROLL.forEach((kind) => window.addEventListener(kind, own, { capture: true, passive: true }));
    try {
        const target = typeof at === 'function' ? await at() : at;
        if (!shows || moved || target === undefined || target === null) return shows;
        if (typeof target === 'number') {
            scrollPage(tabTop(tab) + target);
            return shows;
        }
        if (typeof target?.top === 'number') {
            scrollPage(target.top);
            return shows;
        }
        const element = shownElement(target);
        if (element) scrollPage(element.getBoundingClientRect().top + window.scrollY - LANDING_GAP);
        return shows;
    } finally {
        OWN_SCROLL.forEach((kind) => window.removeEventListener(kind, own, { capture: true }));
    }
}
