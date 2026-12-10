/**
 * What the server's ui-options say to the page, asked once for it: whether
 * there is a Civitai API key, which judges NSFW, how a gallery opens, and
 * which tabs are on - which shared/loading.mjs acts on. Asked again when the
 * settings are saved.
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
const { TIMING, settingLink } = await shared('core.mjs');

/**
 * Show a tab's "no Civitai API key" banner, once both halves exist.
 *
 * Without a key the rate limit is 0.5 requests a second rather than 6, and
 * some models will not download - so most of what this extension does
 * crawls, and some of it fails, and both tabs need to say so.
 *
 * Nothing orders the two things this needs. The answer comes from a fetch
 * a tab starts as its script runs, from a <script type="module"> in the
 * head; the markup appears when Gradio renders the tab. Applying it at fixed moments failed,
 * because whichever ran first found the other half missing. So it waits for
 * both, briefly, rather than guessing when they will be ready.
 *
 * The answer is fetched once however many tabs ask for it.
 */
const API_KEY_BANNER_TRIES = 20;        // 5 seconds, at 250ms apart

let apiKeyMissing = null;
let apiKeyRequest = null;
let uiOptionsRequest = null;
// Whether Civitai's images load as uploaded, not resized (#192) - in
// galleries, on the grids' cards - from the last answer: resized until one
// is in. Read as a card or a tile is drawn, which cannot wait for it.
let asUploadedNow = { gallery: false, cards: false };
// Whether a model card's video plays by itself (#220): playing until an
// answer says otherwise, as cards were drawn before the setting.
let cardVideosNow = { play: true };
// Whether the Civitai Browser marks on-site-only versions (#229): off until an
// answer says otherwise, as the setting is by default.
let onSiteMarksNow = { on: false };
// Whether the Type filters show every kind of LoRA as one row (#341): off
// until an answer says otherwise, as the setting is by default.
let combineLoraKindsNow = { on: false };
// How many of Civitai's images load at once (#213), from the last answer:
// the setting's default until one is in, or from a server too old to say.
const IMAGES_AT_ONCE = 64;
let imagesAtOnceNow = IMAGES_AT_ONCE;
// What each family a UI preset runs is called (#377), the server's one table
// (forge_modules.FAMILY_NAMES): none until an answer is in, and a family
// with no name shows its preset's.
let familyNamesNow = {};

function learn(data) {
    if (data) {
        asUploadedNow = { gallery: data.gallery_originals === true, cards: data.card_originals === true };
        cardVideosNow = { play: data.card_videos_play !== false };
        onSiteMarksNow = { on: data.civitai_on_site_marks === true };
        combineLoraKindsNow = { on: data.combine_lora_kinds === true };
        const atOnce = Number(data.images_at_once);
        imagesAtOnceNow = Number.isInteger(atOnce) && atOnce >= 1 ? atOnce : IMAGES_AT_ONCE;
        if (data.family_names && typeof data.family_names === 'object') familyNamesNow = data.family_names;
    }
    return data;
}

/** How Civitai's images load, as the last answer said: {gallery, cards}. */
export function asUploaded() {
    return asUploadedNow;
}

/** Whether a model card's video plays by itself, as the last answer said: {play}. */
export function cardVideos() {
    return cardVideosNow;
}

/** Whether the Civitai Browser marks on-site-only versions, as the last answer said: {on}. */
export function onSiteMarks() {
    return onSiteMarksNow;
}

/** Whether the Type filters show every kind of LoRA as one row, as the last answer said: {on}. */
export function combineLoraKinds() {
    return combineLoraKindsNow;
}

/** How many of Civitai's images may load at once, as the last answer said. */
export function imagesAtOnce() {
    return imagesAtOnceNow;
}

/** What a family is called, as the last answer said - "SDXL" for xl - else its preset's own name. */
export function familyName(preset) {
    return familyNamesNow[preset] || preset || '';
}

// The Civitai Images and Generations tabs' "Choose checkpoint" boxes (#377)
// start as this setting says at every page load, and take it when it
// changes; a tick lasts until the page reloads. They were kept in the
// browser, and a kept tick outlived the setting it was to start from (#383).
export const CHOOSE_CHECKPOINT_SETTING = 'model_manager_send_choose_checkpoint';

// Queue a generation with several checkpoints (#400): txt2img's several mode
// holds a list only while it is on, and ends when it is turned off.
export const SEVERAL_SETTING = 'model_manager_queue_several';

// Past notices (#357): while it is off, no notice is kept, and turning it
// off empties what the browser tab kept.
export const KEEP_PAST_NOTICES_SETTING = 'model_manager_keep_past_notices';

// A checkpoint picked in Forge's top bar (#489): the two boxes beside the
// Checkpoint box are these settings, and the preset popup's box the third.
export const PICK_MODULES_SETTING = 'model_manager_pick_modules';
export const PICK_USUAL_SETTING = 'model_manager_pick_usual_settings';
export const PICK_SWITCH_SETTING = 'model_manager_pick_switch_preset';

/** The server's ui-options, as they are now. A failed call answers null. */
export function fetchUiOptions() {
    return fetch('/model-manager/ui-options', { cache: 'no-store' })
        .then((r) => r.json())
        .catch(() => null);
}

/**
 * The same, asked once for the page: whether there is an API key, and which
 * judges NSFW.
 */
export function uiOptions() {
    uiOptionsRequest ||= fetchUiOptions().then(learn);
    return uiOptionsRequest;
}

export function apiKeyStatus() {
    if (apiKeyMissing !== null) return Promise.resolve(apiKeyMissing);
    if (!apiKeyRequest) {
        apiKeyRequest = uiOptions()
            .then((data) => {
                if (!data) throw new Error('ui-options did not answer');
                // Answered even when the rest of that call failed.
                apiKeyMissing = data.has_api_key === false;
                return apiKeyMissing;
            })
            .catch(() => {
                // Unreachable is not the same as unconfigured; say nothing
                // rather than blame the key for a WebUI that is not answering.
                apiKeyMissing = false;
                return false;
            });
    }
    return apiKeyRequest;
}

/** Whether the page knows there is no API key: false until ui-options has said. */
export function apiKeyIsMissing() {
    return apiKeyMissing === true;
}

const apiKeyBanners = new Set();

/**
 * Forget what the page was told by ui-options, after the settings window
 * saved: the API key banner and the NSFW note are asked again - for every
 * tab, which share this module's one copy (#53).
 */
export function refreshUiOptions() {
    uiOptionsRequest = null;
    apiKeyMissing = null;
    apiKeyRequest = null;
    nsfwDetectionAsked = null;
    apiKeyBanners.forEach((bannerId) => showApiKeyBanner(bannerId));
    return loadNsfwDetection();
}

export function showApiKeyBanner(bannerId, attempt = 0) {
    apiKeyStatus();                     // starts the one fetch, if needed
    apiKeyBanners.add(bannerId);

    const banner = document.getElementById(bannerId);
    if (apiKeyMissing === null || !banner) {
        if (attempt < API_KEY_BANNER_TRIES) {
            setTimeout(() => showApiKeyBanner(bannerId, attempt + 1), TIMING.drawRetry);
        }
        return;
    }

    banner.style.display = apiKeyMissing ? 'flex' : 'none';
}

/**
 * Put the banners back after Gradio has redrawn the page.
 *
 * Gradio re-renders a gr.HTML block wholesale, and an inline style set on
 * something inside it does not survive that - the element comes back as the
 * markup declares it, which is hidden. Setting it once during startup is
 * therefore not enough: it has to be reasserted whenever the UI is rebuilt,
 * which is what this hook is for. Run from start(), below.
 */
function keepApiKeyBanners() {
    if (apiKeyMissing === null) return;
    apiKeyBanners.forEach((bannerId) => {
        const banner = document.getElementById(bannerId);
        if (banner) banner.style.display = apiKeyMissing ? 'flex' : 'none';
    });
}

// ------------------------------------------------------------- paths shown
// A file's path as the pages show it, the same for every kind of file: under
// a folder Forge was given on the command line, from that option -
// --lora-dir\x.safetensors - else from Forge's own folder -
// models\text_encoder\y.safetensors. Only what follows \models\ was shown,
// and an embedding, not under it, showed its whole path. A path under none -
// the other WebUI's, sharing the database, in a folder this Forge was not
// given - shows whole: cut, it would read as this Forge's. The folders are
// the server's (model_dirs.shown_roots), longest first.

let pathRoots = [];         // [label, folder]; none until the server says

// Which WebUI this is, as the pages name it - the server's, once it has said.
let webuiName = 'this WebUI';

/**
 * What a file in a folder this WebUI does not load is tagged (#195), given
 * the option that replaced its folder, as the server names it
 * (model_dirs.ignored_because): the tag, why, and what a Download of
 * another copy says.
 */
export function ignoredTag(option) {
    return {
        label: `Ignored by ${webuiName}`,
        why: `${webuiName} does not load this folder: ${option} replaces it`,
        download: `You have a copy in a folder ${webuiName} ignores: ${option} replaces it. `
            + `This downloads one ${webuiName} loads.`,
    };
}

export function shownPath(path) {
    if (!path) return '';
    const lower = path.toLowerCase();
    for (const [label, folder] of pathRoots) {
        const base = String(folder || '').replace(/[\\/]+$/, '');
        if (!base || lower.slice(0, base.length) !== base.toLowerCase()) continue;
        if (path.length === base.length) return label || path;
        const separator = path.charAt(base.length);
        if (separator !== '\\' && separator !== '/') continue;
        const rest = path.slice(base.length + 1);
        return label ? label + separator + rest : rest;
    }
    return path;
}

/**
 * Asked once, by the first tab that starts this module (#182): the page's
 * ui-options, and the banners kept after each update. Which tabs are on, and
 * their switches followed as they are saved: shared/loading.mjs (#183).
 */
export function start(scope) {
    scope.afterUpdate(keepApiKeyBanners);
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    uiOptions().then((data) => {
        if (data && Array.isArray(data.path_roots)) pathRoots = data.path_roots;
        if (data?.webui_short_name) webuiName = data.webui_short_name;
    });
}

// ---------------------------------------------------- which judges prompts
// The settings' NSFW detection: a trained model, or the word
// list alone. The model is sometimes wrong in ways nobody can point at, so
// wherever it decides what is hidden, the page says so and where to switch.
// The word list says nothing: it does exactly what it says.

// Markup: the setting it names is a link to it in the settings window
// (#320), so every page puts it in as markup (setHtml, a banner's noteHtml).
export const NSFW_MODEL_NOTE = 'NSFW is judged by a trained model, which can be wrong. For a simple word list, '
    + `set ${settingLink('model_manager_nsfw_detection', 'How to catch explicit images rated PG')} to Word list.`;

let nsfwDetection = null;
let nsfwDetectionAsked = null;

/** Ask the server which judges prompts; once per page. */
export function loadNsfwDetection() {
    nsfwDetectionAsked ||= uiOptions()
        .then((data) => { nsfwDetection = data?.nsfw_detection === 'model' ? 'model' : 'words'; });
    return nsfwDetectionAsked;
}

/**
 * How a model's gallery opens, as the settings say now: asked each time a
 * model is opened, not once per page, so a change on the Settings page applies
 * to the next model without a reload. Hidden, both, if the server cannot say.
 *
 * @returns {Promise<{hideNsfw: boolean, hidePromptless: boolean}>}
 */
export async function galleryDefaults() {
    const data = await fetchUiOptions();
    return { hideNsfw: data?.gallery_hide_nsfw !== false,
             hidePromptless: data?.hide_promptless_images !== false,
             // The Generations tab's own; a model's Your generations follows hideNsfw.
             generationsHideNsfw: data?.generations_hide_nsfw !== false,
             // How each tab places its grid (#240): Fast unless Classic is chosen.
             generationsFast: data?.generations_grid !== 'Classic',
             galleryFast: data?.gallery_grid !== 'Classic',
             // Where the tabs' "Choose the checkpoint at every Send" boxes start (#377).
             chooseCheckpoint: data?.choose_checkpoint === true };
}

/** The note, as markup, while the trained model is in force; '' otherwise, or before the answer. */
export function nsfwModelNoteHtml() {
    return nsfwDetection === 'model' ? NSFW_MODEL_NOTE : '';
}
