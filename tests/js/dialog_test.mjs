// Drive the real sync dialog, through the real handlers, against the real
// markup the tab serves.
//
// The previous round of UI tests used a hand-written replica of the control
// being driven, and the replica accepted a .click() that Gradio ignores - so
// the test passed while the feature did nothing. This loads the shipped module
// and dispatches events at the shipped HTML instead.
import { mkdirSync, readFileSync } from 'fs';
import { parseHTML } from 'linkedom';

import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { checker, dialogStandIn, forgeRefreshButtons, sharedModule, startTab, tabMarkup } from './harness.mjs';

// The extension, found from this file rather than from a drive letter.
const ROOT = process.env.MM_ROOT
    ? process.env.MM_ROOT.replace(/\\/g, '/')
    : resolve(dirname(fileURLToPath(import.meta.url)), '..', '..').replace(/\\/g, '/');
const SCRATCH = process.env.MM_SCRATCH
    || resolve(dirname(fileURLToPath(import.meta.url)), 'work');

// Taken from the tab module itself rather than from a copy: a copy goes stale
// the moment the markup changes, and then the test passes against a page that
// no longer exists.
const tabHtml = tabMarkup('model_manager/ui/tab_model_manager.py');
mkdirSync(SCRATCH, { recursive: true });
const { window } = parseHTML(`<!doctype html><html><body>${tabHtml}</body></html>`);

// --- the globals the module expects the WebUI to provide ---------------------
globalThis.window = window;
globalThis.document = window.document;
globalThis.location = { origin: 'http://localhost:7860' };
window.location = globalThis.location;
globalThis.URL = URL;
globalThis.Event = window.Event;
globalThis.MouseEvent = window.MouseEvent ?? window.Event;
globalThis.CustomEvent = window.CustomEvent;
// The browser's <dialog>, which linkedom lacks, as every suite has it (#292).
dialogStandIn(window);
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
globalThis.gradioApp = () => window.document;
globalThis.onUiLoaded = (cb) => cb();
const uiUpdateHooks = [];
globalThis.onAfterUiUpdate = (cb) => uiUpdateHooks.push(cb);
globalThis.onUiUpdate = () => {};
globalThis.opts = {};
globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
window.scrollTo = () => {};
window.requestAnimationFrame = (cb) => setTimeout(cb, 0);
globalThis.requestAnimationFrame = window.requestAnimationFrame;
window.localStorage = {
    _d: {}, getItem(k) { return this._d[k] ?? null; },
    setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; },
};
globalThis.localStorage = window.localStorage;

// linkedom gives <select> a `value` getter with no setter; browsers have both,
// and the dialog assigns to it to keep the chosen window selected across a
// re-render. Supply the setter the DOM spec has.
const selectProto = Object.getPrototypeOf(window.document.createElement('select'));
Object.defineProperty(selectProto, 'value', {
    configurable: true,
    get() {
        const chosen = Array.from(this.options).find((o) => o.selected);
        return chosen ? chosen.value : (this.options[0] ? this.options[0].value : '');
    },
    set(v) {
        Array.from(this.options).forEach((o) => {
            if (o.value === String(v)) o.setAttribute('selected', '');
            else o.removeAttribute('selected');
        });
    },
});

// ... and `selected` on the options themselves, for the same reason.
const optionProto = Object.getPrototypeOf(window.document.createElement('option'));
Object.defineProperty(optionProto, 'selected', {
    configurable: true,
    get() { return this.hasAttribute('selected'); },
    set(on) {
        if (on) this.setAttribute('selected', '');
        else this.removeAttribute('selected');
    },
});

// linkedom's `checked` is a plain property, so `:checked` - which the dialog
// uses to read the chosen scope - never matches, and setting one radio does
// not clear its group. Back the property with the attribute and enforce the
// group, which is what a browser does.
const inputProto = Object.getPrototypeOf(window.document.createElement('input'));
Object.defineProperty(inputProto, 'checked', {
    configurable: true,
    get() { return this.hasAttribute('checked'); },
    set(on) {
        if (on) {
            if (this.type === 'radio' && this.name) {
                this.ownerDocument
                    .querySelectorAll(`input[type="radio"][name="${this.name}"]`)
                    .forEach((other) => { if (other !== this) other.removeAttribute('checked'); });
            }
            this.setAttribute('checked', '');
        } else {
            this.removeAttribute('checked');
        }
    },
});

// --- the server, as far as the dialog is concerned --------------------------
const posts = [];
let lastEstimateQuery = null;
let estimateFails = false;      // the server answers that it could not
let misplacedFails = false;
let resultsCount = 43;          // how many models a sync of the results would refresh
let heldEstimates = null;       // a list: each estimate's answer waits in it to be let go
let resultsQuery = null;        // the filters the dialog counted "these results" with

const ESTIMATE = {
    success: true,
    estimate: {
        versions: 747, all_versions: 747, models: 633, images: 67230,
        // As the server sends it: the checkpoint trained/merged check is its
        // own figure, counted in the total.
        requests: { metadata: 4, checkpoints: 10, lookups: 3, images: 745, total: 762 },
        // Both ways of refetching the images (#103): the first page each, or
        // as many as each has - and what the first would delete.
        image_options: { page: 100, first: { requests: 745, images: 67230 },
                         kept: { requests: 1187, images: 76050 },
                         deletes: { images: 8820, versions: 40 } },
    },
    // A force sync's, over the files it would read.
    force_images: { page: 100, first: { requests: 1193, images: 0 },
                    kept: { requests: 1635, images: 0 },
                    deletes: { images: 8820, versions: 40 } },
    windows: [
        { label: '1 day', days: 1, versions: 0 },
        { label: '2 days', days: 2, versions: 0 },
        { label: '7 days', days: 7, versions: 412 },
        { label: '1 month', days: 30, versions: 633 },
        { label: '3 months', days: 90, versions: 633 },
        { label: '6 months', days: 180, versions: 633 },
    ],
    unidentified: {
        total: 1193, identified: 747, unidentified: 446,
        asked_not_found: 5, never_asked: 441,
    },
};

// loadUIOptionsFromAPI() runs at module top level, so whether a key exists is
// fixed at import and cannot be toggled mid-run. The suite is run twice
// instead, once each way.
const hasApiKey = process.env.MM_HAS_KEY === '1';

// Two files in another type's folder, one of whose names is taken in its own.
const MISPLACED = [
    { path: 'C:/models/Stable-diffusion/ae.safetensors', to: 'C:/models/VAE/ae.safetensors',
      file_type: 'VAE', identified_by: 'Flux VAE', clash: null },
    { path: 'C:/models/Lora/neg.pt', to: 'C:/models/embeddings/neg.pt',
      file_type: 'TextualInversion', identified_by: '', clash: 'same' },
];

// What /sync/new-files counted, when the dialog asked it as it opened: 12 new
// files, which no opening should ask for now (#369).
const NEW_FILES = { success: true, files: 12, bytes: 3 * 1073741824 };
let newFilesAsked = 0;
// What the walk every sync starts with did, added to the progress at its end.
const WALKED = {};
// Polls answered before the finished one: a sync still walking, with no total.
const POLLS = [];
// The console's lines the next poll hands the log panel, and how it was asked.
const LOG = [];
const logAsked = [];

globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    if (href.includes('/model-manager/ui-options')) {
        return { ok: true, json: async () => ({
            success: true, samplers: ['Euler'], schedulers: ['Simple'],
            has_api_key: hasApiKey }) };
    }
    if (init.method === 'POST') {
        // The extension's own: Forge's refresh buttons post too (#321), and
        // one landing late was read as the sync's on a slower machine.
        if (href.includes('/model-manager/')) posts.push({ url: href, body: init.body });
        return { ok: true, json: async () => ({ success: true }) };
    }
    if (href.includes('/sync/progress')) {
        const since = new URL(href, 'http://x').searchParams.get('since');
        if (since !== null) logAsked.push(since);
        const log = since !== null ? { log: LOG.splice(0), log_next: 99 } : {};
        if (POLLS.length) {
            return { ok: true, json: async () => ({ success: true, progress: POLLS.shift(), ...log }) };
        }
        // Completed, so isSyncing clears and the dialog can be driven again.
        return { ok: true, json: async () => ({ success: true, progress: {
            total: 1, processed: 1, synced: 1, skipped: 0, errors: 0,
            not_found: 0, current_model: '', error_messages: [], is_complete: true, ...WALKED,
        }, ...log }) };
    }
    if (href.includes('/sync/new-files')) {
        newFilesAsked += 1;
        return { ok: true, json: async () => ({ ...NEW_FILES }) };
    }
    if (href.includes('/sync/misplaced')) {
        return { ok: true, json: async () => (misplacedFails ? { success: false } : { success: true, files: MISPLACED }) };
    }
    if (href.includes('/sync/estimate')) {
        lastEstimateQuery = new URL(href).searchParams;
        const answer = structuredClone(ESTIMATE);       // as it was when asked
        if (lastEstimateQuery.get('scope') === 'results') {
            resultsQuery ||= lastEstimateQuery;         // the first: the opening's, for the count
            answer.estimate.versions = resultsCount;
        }
        if (heldEstimates) await new Promise((go) => heldEstimates.push(go));
        return { ok: true, json: async () => (estimateFails ? { success: false, error: 'no' } : answer) };
    }
    if (href.includes('/model-manager/models')) {
        const params = new URL(href).searchParams;
        return { ok: true, json: async () => ({
            success: true, total: 47, page: 1, page_size: 10,
            models: Array.from({ length: 10 }, (_, i) => ({
                id: i + 1, model_id: 900 + i, version_name: 'v1', base_model: 'SDXL',
                name: `model ${i}`, file_path: `C:/models/m${i}.safetensors`,
                file_name: `m${i}.safetensors`, file_size: 1e9, nsfw_level: 1,
                has_civitai_data: true, local_version_count: 1, trained_words: [],
            })),
        }) };
    }
    return { ok: true, json: async () => ({ success: true }) };
};

// --- run --------------------------------------------------------------------
// A step waits for what its checks read, never for a fixed time (#272): 40
// sleeps of 50 ms were two thirds of the run, and 16 waited for nothing.
const { fails, check, waitFor } = checker();
// Closed as the browser would, as Esc does: the dialog container tidies up (#292).
const closeSyncDialogFromTest = () => { $('mm_sync_dialog').close(); };
const $ = (id) => window.document.getElementById(id);
const click = (id) => $(id).dispatchEvent(new window.Event('click', { bubbles: true }));
const change = (el) => el.dispatchEvent(new window.Event('change', { bubbles: true }));

/**
 * The estimate the step just taken asked for, answered and drawn. Every change
 * in the dialog, and every opening, asks again once TIMING.estimate has passed;
 * the stand-in answers at once, so the answer is drawn before the next look.
 * Called straight after the step, with nothing awaited between: the request
 * waited for is then the step's own. A value read instead - the request saying
 * keep_image_count=false - was already true of the request before it.
 */
const estimated = (what) => {
    const before = lastEstimateQuery;
    return waitFor(what, () => lastEstimateQuery !== before);
};

const scopeRadio = (value) => window.document.querySelector(`input[name="mm_sync_scope"][value="${value}"]`);
const scopeNow = () => window.document.querySelector('input[name="mm_sync_scope"]:checked')?.value;
const pickOf = (name, value) => window.document.querySelector(`input[name="${name}"][value="${value}"]`);
/** What each of a choice's own picks shows: its name and its count. */
const picksShown = (name) => Array.from(window.document.querySelectorAll(`input[name="${name}"]`))
    .map((radio) => radio.parentElement.textContent.replace(/\s+/g, ' ').trim());
/** The right side: what is picked, its line, and which of the two picks it shows. */
const pane = () => [$('mm_sync_scope_name').textContent, $('mm_sync_scope_hint').textContent.slice(0, 20),
    $('mm_sync_stale').hidden, $('mm_sync_force').hidden, $('mm_sync_dialog_start').textContent];
/** Press one of the dialog's choices of which models. */
const choose = (value) => { scopeRadio(value).checked = true; change(scopeRadio(value)); };

// Every status the page shows, in order. The grid reloads half a second after
// a sync ends and says so in the same line, and a check that read the line
// after a busy moment read that instead.
const statusSeen = [];
{
    const status = $('mm_status');
    let proto = Object.getPrototypeOf(status);
    while (proto && !Object.prototype.hasOwnProperty.call(proto, 'textContent')) proto = Object.getPrototypeOf(proto);
    const own = Object.getOwnPropertyDescriptor(proto, 'textContent');
    Object.defineProperty(status, 'textContent', {
        configurable: true,
        get() { return own.get.call(this); },
        set(value) { statusSeen.push(String(value)); own.set.call(this, value); },
    });
}
/** The last status a sync's end set: "Sync complete: ..." or "Sync cancelled: ...". */
const syncEnd = () => [...statusSeen].reverse().find((text) => /^Sync (complete|cancelled): /.test(text)) || '';

// The page's waits and polls, shortened: the fake server answers at once,
// and the same order of events happens ten times faster. See TIMING. The
// banner looks for its markup each drawRetry: at 250 ms, its check waited
// 250 ms (#272).
window.mmTiming = { poll: 100, presetSettle: 60, presetQuiet: 40, presetMax: 3000, estimate: 10, drawRetry: 10 };
// Forge's refresh buttons (#193): the checkpoint and VAE / text encoder
// lists', and the extra networks' hidden one - LoRAs, embeddings.
// Pressed one at a time, each waited for (#321): the stand-in answers as Forge does.
const refreshed = forgeRefreshButtons(document, window);

await startTab('modelManager');
const { showSyncDialog } = await import(`file:///${ROOT}/javascript/shared/jobs.mjs`);

// --- the API key banner -------------------------------------------------
// Without a key most of what this extension does either crawls or fails, so
// it says so rather than looking merely slow.
// The answer about the key can come before Gradio has drawn the tab. So the
// banner is taken away, and put back only once the answer is in.
const { apiKeyStatus } = await sharedModule('ui_options.mjs');
const bannerHome = $('mm_api_key_warning').parentNode;
const bannerNode = $('mm_api_key_warning');
bannerNode.remove();
await apiKeyStatus();

// The markup now arrives with nothing left to trigger on: no init, no fetch,
// no event. This is the ordering that broke it in the browser - both fixed
// call sites had already run and found the other half missing.
bannerHome.insertBefore(bannerNode, bannerHome.firstChild);
bannerNode.style.display = 'none';
if (hasApiKey) {
    // Nothing shows that the banner was looked at again: it stays hidden.
    // The page looks each drawRetry; three of them leave time for one.
    await new Promise((r) => setTimeout(r, 3 * window.mmTiming.drawRetry));
} else {
    await waitFor('the banner to be shown again', () => $('mm_api_key_warning').style.display === 'flex');
}

if (hasApiKey) {
    check('the banner stays hidden when a key is set',
        $('mm_api_key_warning').style.display, 'none');
} else {
    check('the banner is shown when there is no key',
        $('mm_api_key_warning').style.display, 'flex');

    // Gradio redraws a gr.HTML block wholesale and the inline style goes with
    // it. The banner has to come back when the UI is rebuilt, not just once.
    check('the module asked to be told about redraws', uiUpdateHooks.length > 0, true);
    $('mm_api_key_warning').style.display = 'none';        // as a redraw leaves it
    uiUpdateHooks.forEach((cb) => cb());
    check('and puts itself back afterwards',
        $('mm_api_key_warning').style.display, 'flex');
    const bannerText = $('mm_api_key_warning').textContent;
    check('it says what is missing', bannerText.includes('No Civitai API key'), true);
    const link = $('mm_api_key_warning').querySelector('.mm-banner-link');
    check('and exactly where to set it: a link opening the settings window at the key (#320)',
        [bannerText.includes('Set one in the settings, under Civitai account'), link?.tagName, link?.dataset.action,
         link?.dataset.focus],
        [true, 'BUTTON', 'settings.open', 'model_manager_civitai_api_key']);
    check('and what it costs', /0\.5 per second|image prompts/.test(bannerText), true);
}

// the three long buttons are gone, replaced by one
check('old metadata buttons are gone',
    [!!$('mm_sync_meta_btn'), !!$('mm_sync_meta_images_btn')], [false, false]);
check('dialog starts hidden', $('mm_sync_dialog').open, false);

click('mm_sync_btn');
await estimated('the estimate the opened dialog asks for');
check('the button opens the dialog', $('mm_sync_dialog').open, true);

// Never synced (#466): the files no sync has asked Civitai about, alone.
const locks = () => ['mm_sync_metadata', 'mm_sync_images'].map((id) => [$(id).checked, $(id).disabled,
    $(id).closest('.mm-dialog-option').className.includes('mm-dialog-muted')]);
// The notice over the buttons that the images may be others: seen, or its room kept empty.
const mayDiffer = () => $('mm_sync_images_note')?.className.includes('mm-sync-no-note') === false;
const NEVER_LINE = 'Reads your model folders, then each new or changed file in full. No other model is refreshed.';
check('466. it opens on Never synced, Metadata and Images both ticked, locked and greyed',
    [scopeNow(), ...locks()], ['new', [true, true, true], [true, true, true]]);
check('466.     saying what that reads, and that no other model is refreshed', $('mm_sync_estimate').textContent, NEVER_LINE);
check('466.     with no cost, which its walk alone can tell, nor a choice of how many images',
    [...['mm_cost_metadata', 'mm_cost_images_kept', 'mm_cost_images_first'].map((id) => $(id).textContent),
     pickOf('mm_sync_images_count', 'kept').disabled, pickOf('mm_sync_images_count', 'first').disabled, $('mm_sync_images_notice').hidden],
    ['', '', '', true, true, true]);
check('466.     nor the notice that the images may be others, though Images is ticked', mayDiffer(), false);
check('466. the right side is the picked choice\'s: its name, its line, no picks, and Start named for it',
    pane(), ['Never synced', 'Files Civitai has no', true, true, 'Sync new files']);
check('466. the counts are beside the choices already: none for Never synced, which its walk alone can tell',
    ['new', 'all', 'results', 'stale', 'force'].map((scope) => $(`mm_scope_${scope}`)?.textContent ?? 'none'),
    ['none', '747', '', '412', '446']);
check('466. More options is folded, nothing on, and says what Move files would move',
    [$('mm_sync_more').open, $('mm_sync_more_state').textContent], [false, "none on, 1 file in another type's folder"]);
choose('all');
check('466. another picked: the right side and Start are its own', pane(), ['All models', 'Every model Civitai ', true, true, 'Sync all models']);
check('466. until another choice is costed, the line does not go on describing the one before',
    $('mm_sync_estimate').textContent, 'Estimating...');
check('466.     and Metadata is as it always is, Images back unticked and free', locks(), [[true, true, false], [false, false, false]]);
await estimated('the estimate of all models, first');
// An answer that comes late: All models asked, Never synced picked before it.
choose('new');
await estimated('the estimate Never synced asks for, for the counts');
heldEstimates = [];
ESTIMATE.estimate.versions = ESTIMATE.estimate.all_versions = 999;
choose('all');
await estimated('the estimate to be held');
ESTIMATE.estimate.versions = ESTIMATE.estimate.all_versions = 747;
const late = heldEstimates;
await waitFor('the held answer', () => late.length === 1);
heldEstimates = null;
choose('new');
await estimated('the estimate after the held one');
late[0]();
await new Promise((r) => setTimeout(r, 30));
check('466. an older choice\'s cost, arriving late, is not written over the choice made since',
    [scopeNow(), $('mm_sync_estimate').textContent], ['new', NEVER_LINE]);
check('466.     though its counts of the library are drawn: they are no one choice\'s', $('mm_scope_all').textContent, '999');
// So with Force sync's answer, whose images have a notice of their own.
heldEstimates = [];
choose('force');
await estimated('the Force sync\'s estimate to be held');
const lateForce = heldEstimates;
await waitFor('the Force sync\'s held answer', () => lateForce.length === 1);
heldEstimates = null;
choose('new');
await estimated('the estimate after the Force sync\'s');
lateForce[0]();
await new Promise((r) => setTimeout(r, 30));
check('466.     nor does Force sync\'s bring the images\' notice back', [scopeNow(), $('mm_sync_images_notice').hidden], ['new', true]);
click('mm_sync_dialog_start');
await waitFor('Never synced to be posted', () => posts.length > 0);
const neverBody = new URLSearchParams(posts[0].body);
check('466. Start on Never synced asks for the new files alone, and to keep the images a model has',
    [new URL(posts[0].url, 'http://x').pathname, neverBody.get('scope'), neverBody.get('keep_image_count')],
    ['/model-manager/sync/metadata', 'new', 'true']);
check('466.     and the status says what it looks for', statusSeen.includes('Looking for files new to the library...'), true);
showSyncDialog();
check('466. a note pressed while a sync runs opens nothing, and says why',
    [$('mm_sync_dialog').open, Array.from(window.document.querySelectorAll('.mm-notice')).some((n) => n.textContent.includes('A sync is running: open Sync once it has ended.'))],
    [false, true]);
await waitFor('that sync to finish', () => $('mm_sync_btn').disabled === false);
posts.length = 0;
click('mm_sync_btn');
choose('all');
await estimated('the estimate of all models');

check('metadata is compulsory', [$('mm_sync_metadata').checked, $('mm_sync_metadata').disabled], [true, true]);
// A sync with images brings each image's prompt and settings with it: there
// is no "Image prompts" to choose, nor a cost of its own (#459).
check('459. the dialog draws no Image prompts tick, nor its cost line',
    [$('mm_sync_prompts'), $('mm_sync_prompts_row'), $('mm_cost_prompts')], [null, null, null]);
check('force sync is a scope, not a depth option',
    [$('mm_sync_rehash'), $('mm_sync_force_row')], [null, null]);

// Requests, not minutes - the count is the same on every machine, the
// duration is not. Waited for, not settled: a fixed wait read "Estimating..." once.
await waitFor('the estimate', () => $('mm_sync_estimate').textContent.includes('requests'));
check('459. the estimate counts requests exactly, with no prompts\' share to estimate, and says what a sync '
      + 'reads besides, with no count of it',
    $('mm_sync_estimate').textContent, '747 models, 762 requests to Civitai. New or changed files are read and looked up too.');
check('opening the dialog asks the server to walk no folder for a count', newFilesAsked, 0);
check('and says nothing about time',
    /\bmin\b|\bhours?\b|\bs\b|req\/s/.test($('mm_sync_estimate').textContent), false);
check('each line carries its own count, metadata with the checkpoint check in it',
    [$('mm_cost_metadata').textContent, $('mm_cost_images_first').textContent],
    ['17 requests', '745 requests']);
// What was wrong: the total counted the checkpoint check and no line did, so
// the lines on screen came to 10 less than the total beneath them.
const shown = (text) => Number((text.match(/[\d,]+/) || ['0'])[0].replace(/,/g, ''));
check('so the lines on screen add up to the total on screen',
    ['mm_cost_metadata', 'mm_cost_images_first']
        .reduce((sum, id) => sum + shown($(id).textContent), 0),
    shown($('mm_sync_estimate').textContent.split(', ')[1]));
check('windows carry their counts',
    picksShown('mm_sync_stale_days'), ['1 day 0', '2 days 0', '7 days 412', '1 month 633', '3 months 633', '6 months 633']);
check('all-models count is shown', $('mm_scope_all').textContent, '747');

// Nothing to refresh: the sync still walks, and reads what is new.
closeSyncDialogFromTest();
ESTIMATE.estimate.versions = 0;
click('mm_sync_btn');
choose('all');
await waitFor('the estimate with nothing to refresh', () => $('mm_sync_estimate').textContent.startsWith('No model '));
check('with nothing to refresh, the estimate says what the sync reads, with no count of it',
    $('mm_sync_estimate').textContent, 'No model to refresh. New or changed files are read and looked up too.');
ESTIMATE.estimate.versions = 747;
closeSyncDialogFromTest();
click('mm_sync_btn');
choose('all');
await waitFor('the estimate again', () => $('mm_sync_estimate').textContent.includes('requests'));

// Nothing has been searched yet, so there are no results to scope to.
const resultsRadioEarly = window.document.querySelector('input[name="mm_sync_scope"][value="results"]');
check('the results scope is disabled before a search', resultsRadioEarly.disabled, true);
check('and carries no count', $('mm_scope_results').textContent, '');

// Asking for images: the estimate is asked with them, and nothing of prompts (#459).
$('mm_sync_images').checked = true;
change($('mm_sync_images'));
await estimated('the estimate with images');
check('459. ticking images asks the estimate with images, and sends no include_prompts',
    [lastEstimateQuery.get('include_images'), lastEstimateQuery.has('include_prompts')], ['true', false]);

// How many images come back (#103): as many as each model has, by default -
// nothing deleted - or the first page, which deletes what was stored past it.
const countChoice = (value) => window.document.querySelector(`input[name="mm_sync_images_count"][value="${value}"]`);
const notice = () => $('mm_sync_images_notice');
check('images offer two ways, each with its cost, as many as each has chosen',
    [countChoice('kept').disabled || countChoice('first').disabled, countChoice('kept').checked,
     $('mm_cost_images_kept').textContent, $('mm_sync_images_first_label').textContent,
     $('mm_cost_images_first').textContent],
    [false, true, '1,187 requests', 'First 100 images per model', '745 requests']);
check('and the estimate is asked for that way', lastEstimateQuery.get('keep_image_count'), 'true');
check('466. the notice over the buttons says the images may not be these, and none is said to be deleted',
    [mayDiffer(), $('mm_sync_images_note')?.textContent.includes('won\'t necessarily be the ones you have now'), notice().hidden],
    [true, true, true]);
countChoice('first').checked = true;
change(countChoice('first'));
await estimated('the estimate of the first page');
check('the first page says what it deletes, and that they can still be seen',
    [notice().textContent.includes('This deletes 8,820 stored images from your library'),
     notice().textContent.includes('40 versions have more than 100 each'),
     notice().textContent.includes('Load More fetches them from Civitai again'),
     notice().textContent.includes('won\'t necessarily'), mayDiffer()],
    [true, true, true, false, true]);
check('and is asked for so', lastEstimateQuery.get('keep_image_count'), 'false');
const warned = [notice().hidden];
$('mm_sync_images').checked = false;
change($('mm_sync_images'));
warned.push(notice().hidden);
check('466.     gone at once as Images is unticked, not once the cost is in', warned, [false, true]);
await estimated('the estimate with the first page picked, without images');
check('466.     and nothing once Images is unticked, the first page still picked', [notice().hidden, mayDiffer()], [true, false]);
const { deletes } = ESTIMATE.estimate.image_options;
ESTIMATE.estimate.image_options.deletes = { images: 0, versions: 0 };
$('mm_sync_images').checked = true;
change($('mm_sync_images'));
await estimated('the estimate of a first page that deletes nothing');
check('466.     nor where the first page deletes nothing: only that the images may be others', [notice().hidden, mayDiffer()], [true, true]);
ESTIMATE.estimate.image_options.deletes = deletes;
countChoice('kept').checked = true;
change(countChoice('kept'));

// Force sync is a scope, not a depth: it names which files to read. Images
// unticked first, so that Force sync's ticking it shows.
$('mm_sync_images').checked = false;
change($('mm_sync_images'));
await estimated('the estimate without images');
check('466. Images unticked: how many come back is still shown, with its cost, greyed and locked, and neither notice',
    [countChoice('kept').disabled, countChoice('first').disabled,
     countChoice('first').closest('.mm-dialog-option').className.includes('mm-dialog-muted'),
     $('mm_cost_images_first').textContent, notice().hidden, mayDiffer()], [true, true, true, '745 requests', true, false]);
const imagesBefore = $('mm_sync_images').checked;
const forceRadio = window.document.querySelector('input[name="mm_sync_scope"][value="force"]');
check('the modes carry their counts',
    picksShown('mm_sync_force_mode'), ['All 1,193', 'Identified 747', 'Unidentified 446']);

forceRadio.checked = true;
change(forceRadio);
await estimated("the force sync's estimate");
check('466. it is costed in files, not requests, and says it may find more',
    $('mm_sync_estimate').textContent, '446 files to read in full: 441 never asked about, 5 asked before. Plus any new to the library.');
check('466. its three sets are on the right side, and Start says what it is', pane(),
    ['Force sync', 'Reads each file in f', true, false, 'Force sync']);
check('and claims no duration',
    /hours|minutes/.test($('mm_sync_estimate').textContent), false);

// identifying fetches everything, so the depth is not a choice meanwhile
check('459. Force sync ticks Images, unticked before it, and locks it',
    [imagesBefore, $('mm_sync_images').checked, $('mm_sync_images').disabled], [false, true, true]);
check('but how many images come back is still a choice, costed over the files',
    [$('mm_sync_images').disabled === false, countChoice('kept').disabled, countChoice('first').disabled,
     $('mm_cost_images_kept').textContent, $('mm_cost_images_first').textContent, notice().hidden, mayDiffer()],
    [false, false, false, '1,635 requests', '1,193 requests', true, true]);
check('asked for with the mode', lastEstimateQuery.get('force_mode'), 'unidentified');

pickOf('mm_sync_force_mode', 'all').checked = true;
change(pickOf('mm_sync_force_mode', 'all'));
await estimated('the estimate of All');
check('All re-costs it as every file',
    [$('mm_sync_estimate').textContent, $('mm_scope_force').textContent],
    ['1,193 files to read in full. Plus any new to the library.', '1,193']);

pickOf('mm_sync_force_mode', 'identified').checked = true;
change(pickOf('mm_sync_force_mode', 'identified'));
await estimated('the estimate of All identified');
check('All identified costs the matched ones',
    $('mm_sync_estimate').textContent, '747 files to read in full. Plus any that are new or changed.');

// Start sends the mode to the hashing endpoint, not the metadata one. A force
// sync posts before it awaits anything, so the request is there at once.
click('mm_sync_dialog_start');
check('a force sync posts to the identifying endpoint',
    posts[posts.length - 1].url, '/model-manager/sync');
const forceBody = new URLSearchParams(posts[posts.length - 1].body);
check('with the chosen mode', forceBody.get('targets'), 'identified');
check('and how many images come back', forceBody.get('keep_image_count'), 'true');
check('and forces', forceBody.get('force'), 'true');
posts.length = 0;

// wait out the progress poll, so the run is finished and the dialog usable
await waitFor('the sync to finish', () => $('mm_sync_btn').disabled === false);
check('the sync releases when it completes', $('mm_sync_btn').disabled, false);

click('mm_sync_btn');
check('466. opened again after a Force sync of All identified, it is on Never synced, the set back to All unidentified',
    [scopeNow(), pickOf('mm_sync_force_mode', 'unidentified').checked], ['new', true]);
const allRadio = window.document.querySelector('input[name="mm_sync_scope"][value="all"]');
allRadio.checked = true;
change(allRadio);
await estimated('the estimate of all models');
// Images is usable again, as it was before.
check('leaving the scope unlocks Images', $('mm_sync_images').disabled, false);
check('459. and puts back what Images was before Force sync: unticked',
    [imagesBefore, $('mm_sync_images').checked], [false, false]);
$('mm_sync_images').checked = true;
change($('mm_sync_images'));
await estimated('the estimate with images again');
// And the other way: ticked before Force sync, ticked again after it.
forceRadio.checked = true;
change(forceRadio);
await estimated('the force sync\'s estimate, from images ticked');
allRadio.checked = true;
change(allRadio);
await estimated('the estimate of all models again');
check('459. and Images ticked before Force sync is ticked, and free, after it',
    [$('mm_sync_images').checked, $('mm_sync_images').disabled], [true, false]);
// Not synced in: its windows on the right side, each with its count (#466).
$('mm_sync_images').checked = false;
change($('mm_sync_images'));
choose('force');
choose('stale');
await estimated('the estimate of a staleness window, from Force sync');
check('466. Not synced in shows its windows, 7 days picked, and sends them; Images is back unticked and free',
    [...pane(), lastEstimateQuery.get('stale_days'), $('mm_sync_images').checked, $('mm_sync_images').disabled],
    ['Not synced in', 'Only models whose de', false, true, 'Sync older models', '7', false, false]);
pickOf('mm_sync_stale_days', '30').checked = true;
change(pickOf('mm_sync_stale_days', '30'));
await estimated('the estimate of another window');
check('another window is sent as it is picked, its count beside the choice',
    [lastEstimateQuery.get('stale_days'), $('mm_scope_stale').textContent], ['30', '633']);
$('mm_sync_images').checked = true;
change($('mm_sync_images'));
await estimated('the estimate with images, once more');

// First page of images chosen, then Never synced: its choice is out of reach,
// so it is not sent - a changed file's model would lose the images past it.
countChoice('first').checked = true;
change(countChoice('first'));
choose('new');
await estimated('the estimate of Never synced, after the first page');
check('466. First 100 images, chosen before Never synced, does not reach it', lastEstimateQuery.get('keep_image_count'), 'true');

// Closed with images and their notice in sight, then opened again: nothing of them beside Never synced.
choose('all');
$('mm_sync_images').checked = true;
change($('mm_sync_images'));
await estimated('the estimate with the first page of images');
const inSight = notice().hidden;
closeSyncDialogFromTest();
click('mm_sync_btn');
check('466. opened again, no notice of deleted images and no cost is left of the choice before',
    [inSight, notice().hidden, $('mm_cost_metadata').textContent], [false, true, '']);
check('466. nor is the window picked before: Not synced in is back at 7 days', pickOf('mm_sync_stale_days', '7').checked, true);
// Images ticked, then locked by Force sync as the dialog closed: forgotten with the rest.
choose('all');
$('mm_sync_images').checked = true;
change($('mm_sync_images'));
choose('force');
closeSyncDialogFromTest();
click('mm_sync_btn');
choose('all');
check('466. Images ticked before a Force sync of an earlier opening does not come back', $('mm_sync_images').checked, false);
// Force sync says the files its own answer counts: no other may have come yet.
Object.assign(ESTIMATE.unidentified, { unidentified: 447, never_asked: 442, total: 1194 });
choose('force');
await waitFor('Force sync\'s own count', () => $('mm_sync_estimate').textContent.startsWith('447 files'));
Object.assign(ESTIMATE.unidentified, { unidentified: 446, never_asked: 441, total: 1193 });
estimateFails = true;
choose('all');
await waitFor('the cost to be given up', () => $('mm_sync_estimate').textContent !== 'Estimating...');
check('466. a cost that could not be worked out is said, and the sync can still be started',
    [$('mm_sync_estimate').textContent, $('mm_sync_dialog_start').disabled],
    ['Could not work out what this costs. The sync can still be started.', false]);
estimateFails = false;

// run a search, then reopen: the scope is offered, and already counted
closeSyncDialogFromTest();
click('mm_load_btn');
// Load Models is disabled until its answer is drawn.
await waitFor('the search to load', () => !$('mm_load_btn').disabled);
click('mm_sync_btn');
await estimated('the estimate the reopened dialog asks for');

const resultsRadio = window.document.querySelector('input[name="mm_sync_scope"][value="results"]');
check('a search enables the results scope', resultsRadio.disabled, false);
await waitFor('the results\' count', () => $('mm_scope_results').textContent !== '');
check('466. and counts it without being picked: the models a sync of them would refresh',
    [$('mm_scope_results').textContent, scopeNow()], ['43', 'new']);
check('466. the window picked before is back at 7 days', pickOf('mm_sync_stale_days', '7').checked, true);

resultsRadio.checked = true;
change(resultsRadio);
$('mm_sync_images').checked = true;
change($('mm_sync_images'));
await estimated('the estimate of the results');
// The page sends the filters it counted the results with, and the server
// finds the files: no list of paths (#355).
const filtersOf = (query) => [...query].filter(([key]) => key !== 'scope');
check('the estimate is asked for these results', lastEstimateQuery.get('scope'), 'results');
check('by the filters they were counted with',
    filtersOf(resultsQuery).every(([key, value]) => lastEstimateQuery.get(key) === value), true);
check('which are the grid\'s', resultsQuery.get('type'), 'Checkpoint');
check('and names no file', lastEstimateQuery.has('paths'), false);

// Start sends exactly what was chosen
click('mm_sync_dialog_start');
// Start for these results posts once their paths are read, a moment after
// the click - and only then disables Sync, which the wait below looks at.
await waitFor('the sync to be posted', () => posts.length > 0);
check('dialog closes on start', $('mm_sync_dialog').open, false);
check('one request was posted', posts.length, 1);
const body = new URLSearchParams(posts[0].body);
const posted = new URL(posts[0].url, 'http://x');
check('posted to the metadata sync', posted.pathname, '/model-manager/sync/metadata');
check('for these results', body.get('scope'), 'results');
check('with their filters in the address, as the grid is asked',
    [...posted.searchParams], filtersOf(resultsQuery));
check('and no file named', body.has('paths'), false);
check('with images', body.get('include_images'), 'true');
check('459. and no include_prompts: the images bring their prompts', body.has('include_prompts'), false);
check('as many images as each has', body.get('keep_image_count'), 'true');
check('and no window, since the scope is results', body.get('stale_days'), '0');
check('466. nor a download window, which is gone', body.has('downloaded_days'), false);
check('nor anything the walk does besides',
      [body.get('reread_headers'), body.get('move_misplaced'), body.get('forget_unseen')],
      ['false', 'false', 'false']);

// --- the Files section: what the walk every sync starts with does besides -----
await waitFor('the metadata sync to finish', () => $('mm_sync_btn').disabled === false);
posts.length = 0;
click('mm_sync_btn');
await estimated('the estimate the dialog asks for');
check('the boxes start unticked, the move one usable once its list has come',
      [$('mm_sync_reread').checked, $('mm_sync_move').checked, $('mm_sync_move').disabled,
       $('mm_sync_forget').checked], [false, false, false, false]);
check('the box counts the files it can move',
      $('mm_sync_move_label').textContent, 'Move files into their type\'s folder (1)');
$('mm_sync_reread').checked = true;
$('mm_sync_move').checked = true;
change($('mm_sync_move'));
$('mm_sync_forget').checked = true;
change($('mm_sync_forget'));
check('466. More options says how many of its options are on', $('mm_sync_more_state').textContent, "3 on, 1 file in another type's folder");
// How the sync will end, set before it starts: its first poll closes it, one
// poll after Start, and set after the checks below it raced that poll (#272).
WALKED.added = 2;
WALKED.removed = 1;
WALKED.found_twice = 3;
// Rows kept: their drive or folder could not be seen (#389).
WALKED.kept_unseen = 2;
WALKED.moved = 1;
click('mm_sync_dialog_start');
await waitFor('the sync to be posted', () => posts.length > 0);
const walkBody = new URLSearchParams(posts[0]?.body || '');
check('Start sends the boxes, to the metadata sync',
      [new URL(posts[0]?.url || '', 'http://x').pathname,
       walkBody.get('reread_headers'), walkBody.get('move_misplaced'), walkBody.get('forget_unseen')],
      ['/model-manager/sync/metadata', 'true', 'true', 'true']);
check('every sync so far changed no file, whatever was ticked: Forge\'s lists not refreshed', refreshed, []);
await waitFor('that sync to finish', () => $('mm_sync_btn').disabled === false);
await waitFor('Forge\'s two refreshes, one after the other', () => refreshed.length >= 2);
check('one that added, forgot or moved files refreshes Forge\'s lists, once', refreshed, ['checkpoints', 'extra networks']);
refreshed.length = 0;
check('the status says what the walk did to the library',
      syncEnd().includes(", 2 new on disk, 1 gone from disk, 3 found again by another path, 2 kept: their folder is not there, 1 moved into their type's folder, 0 errors"),
      true);
for (const key of Object.keys(WALKED)) delete WALKED[key];

posts.length = 0;
click('mm_sync_btn');
await estimated('the estimate the dialog asks for');
check('the next time the dialog opens, they are unticked again',
      [$('mm_sync_reread').checked, $('mm_sync_move').checked, $('mm_sync_forget').checked], [false, false, false]);
forceRadio.checked = true;
change(forceRadio);
$('mm_sync_reread').checked = true;
$('mm_sync_forget').checked = true;
click('mm_sync_dialog_start');
const forceWalk = new URLSearchParams(posts[0]?.body || '');
check('a force sync sends them too',
      [posts[0]?.url, forceWalk.get('reread_headers'), forceWalk.get('move_misplaced'), forceWalk.get('forget_unseen')],
      ['/model-manager/sync', 'true', 'false', 'true']);
await waitFor('the force sync to finish', () => $('mm_sync_btn').disabled === false);
check('no opening of the dialog asked for a count of new files', newFilesAsked, 0);

// --- while the walk runs ----------------------------------------------------
// Every sync walks the library before it has a total: the bar said "0/0".
POLLS.push({ total: 0, processed: 0, synced: 0, skipped: 0, errors: 0, not_found: 0,
             current_model: 'Reading your model folders: 120/1576', error_messages: [], is_complete: false });
// Start reads the dialog as it is: nothing the opening asks for has to come.
click('mm_sync_btn');
click('mm_sync_dialog_start');
await waitFor('the walk to be shown', () => $('mm_sync_text').textContent.startsWith('Reading'));
check('while the sync has no total, the bar says what the walk is doing, and no "0/0"',
      $('mm_sync_text').textContent, 'Reading your model folders: 120/1576');
await waitFor('that sync to finish too', () => $('mm_sync_btn').disabled === false);
posts.length = 0;

// --- the log, in place of the grid -----------------------------------------
// Every line the extension writes to the console while the sync runs.
LOG.push({ n: 1, time: '20:01:02', text: 'Reading your model folders: 1576/1576' },
         { n: 2, time: '20:01:09', text: 'Found Crystal ball via SHA256: 05194B21F56532AC...' },
         { n: 3, time: '20:01:12', text: 'Error calculating hashes for broken.safetensors: no such file' },
         { n: 4, time: '20:01:13', text: 'Warning: the full model was not fetched' });
const RUNNING = { total: 10, processed: 3, synced: 2, skipped: 0, errors: 0, not_found: 1,
                  current_model: 'next.safetensors', error_messages: [], is_complete: false };
POLLS.push({ ...RUNNING }, { ...RUNNING, cancelling: true, processed: 4 },
           { ...RUNNING, cancelling: true, processed: 4 });
// How the sync will end, set before it starts: the closing poll can come as
// soon as the queue above runs out.
WALKED.cancelled = true;
logAsked.length = 0;
click('mm_sync_btn');
click('mm_sync_dialog_start');
await waitFor('the log\'s lines', () => $('mm_sync_log_lines').childElementCount === 4);
check('a sync opens its log in place of the grid and its tabs',
      [$('mm_sync_log').hidden, $('model_manager_app').classList.contains('mm-log-open')], [false, true]);
const logRows = () => Array.from($('mm_sync_log_lines').children);
check('each line with its time, the prefix gone',
      logRows().map((row) => [row.querySelector('.mm-sync-log-time').textContent, row.querySelector('.mm-sync-log-text').textContent]),
      [['20:01:02', 'Reading your model folders: 1576/1576'],
       ['20:01:09', 'Found Crystal ball via SHA256: 05194B21F56532AC...'],
       ['20:01:12', 'Error calculating hashes for broken.safetensors: no such file'],
       ['20:01:13', 'Warning: the full model was not fetched']]);
check('an error in red, a warning in amber, the rest as they are',
      logRows().map((row) => row.className),
      ['mm-sync-log-line', 'mm-sync-log-line', 'mm-sync-log-line mm-sync-log-error', 'mm-sync-log-line mm-sync-log-warn']);

// While it runs, Cancel is at the right end of the sync's progress line, shown
// with it (#497): the line's display is the script's, Cancel's its own.
const shownUp = (el) => {
    for (let at = el; at && at.id !== 'model_manager_app'; at = at.parentElement) {
        if (at.hidden || at.style?.display === 'none') return false;
    }
    return Boolean(el);
};
check('497. a sync running: Cancel on its progress line, it and the line shown',
      [Boolean($('mm_sync_cancel_btn').closest('#mm_sync_progress')), shownUp($('mm_sync_cancel_btn'))], [true, true]);

// Cancel: said on the button, the status line and the bar, until it is done.
// The button changes, and the request goes, before Cancel awaits anything.
click('mm_sync_cancel_btn');
check('Cancel, once pressed, says it is cancelling and cannot be pressed again',
      [$('mm_sync_cancel_btn').textContent, $('mm_sync_cancel_btn').disabled], ['Cancelling...', true]);
check('and asks the server', posts.some((post) => post.url === '/model-manager/sync/cancel'), true);
await waitFor('the poll to say it is cancelling', () => $('mm_sync_text').textContent.startsWith('Cancelling'));
check('the log was asked from where the sync began, then from where each poll ended',
      logAsked.slice(0, 2), ['-1', '99']);
check('the bar says what it is waiting for', $('mm_sync_text').textContent,
      'Cancelling: 4/10 done - finishing what is in progress');
// Recorded, not read: the grid reloads half a second after an earlier sync
// ended and rewrites the line, and with the waits shortened it can land here
// (#272). The last cancelling status has to be the poll's, with its count.
check('and so does the status line',
      [...statusSeen].reverse().find((text) => text.startsWith('Cancelling the sync')),
      'Cancelling the sync: no new file starts, the ones in progress finish first - 2 synced so far');
await waitFor('that sync to stop', () => $('mm_sync_btn').disabled === false);
check('it ends as cancelled, not complete', syncEnd().slice(0, 16), 'Sync cancelled: ');
delete WALKED.cancelled;
check('the log stays once the sync has ended', $('mm_sync_log').hidden, false);

click('mm_sync_log_hide');
check('Hide brings the grid back, and a Log button to return to it',
      [$('mm_sync_log').hidden, $('model_manager_app').classList.contains('mm-log-open'), $('mm_sync_log_btn').style.display],
      [true, false, '']);
// Beside Sync, on the toolbar (#497): Log and every element around it shown,
// once the sync has ended and its progress line is hidden.
check('497.     Log beside Sync, it and every element around it shown after the sync',
      [$('mm_sync_log_btn').previousElementSibling?.id, shownUp($('mm_sync_log_btn')), $('mm_sync_progress').style.display],
      ['mm_sync_btn', true, 'none']);
click('mm_sync_log_btn');
check('Log shows it again', [$('mm_sync_log').hidden, $('mm_sync_log_btn').style.display], [false, 'none']);

posts.length = 0;
click('mm_sync_btn');
click('mm_sync_dialog_start');
await waitFor('the new sync to start its log', () => $('mm_sync_log_lines').childElementCount === 0);
check('a new sync starts a log of its own', $('mm_sync_log_lines').childElementCount, 0);
check('and a Cancel that can be pressed', [$('mm_sync_cancel_btn').textContent, $('mm_sync_cancel_btn').disabled],
      ['Cancel', false]);
await waitFor('the new sync to finish', () => $('mm_sync_btn').disabled === false);
click('mm_sync_log_hide');
posts.length = 0;

// --- Moving files into their type's folder (#54) ------------------------------
// Said before it is ticked, never ticked for anyone. Scan Disk's dialog did
// this until every sync came to walk the library (0.48).
check('there is no Scan Disk: no button, no dialog', [$('mm_refresh_btn'), $('mm_scan_dialog')], [null, null]);
posts.length = 0;
click('mm_sync_btn');
await estimated('the estimate the dialog asks for');
check('the box says how many files it can move - not the one whose name is taken in its folder',
      $('mm_sync_move_label').textContent, 'Move files into their type\'s folder (1)');
check('its box can be ticked, and is not', [$('mm_sync_move').disabled, $('mm_sync_move').checked], [false, false]);
check('unticked, it says nothing more: no paragraph, no list',
      [$('mm_sync_move_note').hidden, $('mm_sync_misplaced').hidden], [true, true]);
$('mm_sync_move').checked = true;
change($('mm_sync_move'));
check('ticked, it says what moving does, and that one will stay',
      [$('mm_sync_move_note').hidden, $('mm_sync_move_note').textContent.startsWith('2 files are in a folder for another type'),
       $('mm_sync_move_note').textContent.includes('1 will stay where it is')], [false, true, true]);
check('and lists them, each with where it goes and why',
      [$('mm_sync_misplaced').hidden,
       Array.from($('mm_sync_misplaced_list').querySelectorAll('li')).map((li) => li.textContent.replace(/\s+/g, ' ').trim())],
      [false, ['C:/models/Stable-diffusion/ae.safetensors → C:/models/VAE/ae.safetensors (VAE: Flux VAE)',
               'C:/models/Lora/neg.pt → C:/models/embeddings/neg.pt (TextualInversion) - stays: the same file is already there']]);
$('mm_sync_move').checked = false;
change($('mm_sync_move'));
check('unticked again, both go', [$('mm_sync_move_note').hidden, $('mm_sync_misplaced').hidden], [true, true]);
click('mm_sync_dialog_cancel');
showSyncDialog({ rereadHeaders: true });
await estimated("the estimate the note's dialog asks for");
check('a note\'s button ticks "Read every file\'s header again", never the move',
      [$('mm_sync_dialog').open, $('mm_sync_reread').checked, $('mm_sync_move').checked], [true, true, false]);
check('466.     on Never synced, whose walk reads them all the same, the option in sight and counted',
      [scopeNow(), $('mm_sync_more').open, $('mm_sync_more_state').textContent.slice(0, 4)], ['new', true, '1 on']);
click('mm_sync_dialog_cancel');
MISPLACED.length = 0;
click('mm_sync_btn');
await estimated('the estimate the dialog asks for');
check('with nothing to move, the box says none, cannot be ticked, and says nothing more',
      [$('mm_sync_move_label').textContent, $('mm_sync_move').disabled, $('mm_sync_move_note').hidden,
       $('mm_sync_misplaced').hidden],
      ['Move files into their type\'s folder (0)', true, true, true]);
click('mm_sync_dialog_cancel');
MISPLACED.push({ path: 'C:/models/Lora/taken.pt', to: 'C:/models/embeddings/taken.pt',
                 file_type: 'TextualInversion', identified_by: '', clash: 'different' });
click('mm_sync_btn');
await estimated('the estimate the dialog asks for');
check('nor when every file\'s name is taken in its folder',
      [$('mm_sync_move_label').textContent, $('mm_sync_move').disabled], ['Move files into their type\'s folder (0)', true]);
MISPLACED.length = 0;
click('mm_sync_dialog_cancel');

// What could not be worked out is said, in sight (#466).
misplacedFails = true;
click('mm_sync_btn');
await waitFor('the fold to say it could not look', () => $('mm_sync_more_state').textContent.includes('could not'));
check('466. files in another type\'s folder not looked for: the fold says so, closed as it is',
      [$('mm_sync_more_state').textContent, $('mm_sync_more').open], ["none on, could not look for files in another type's folder", false]);
misplacedFails = false;
click('mm_sync_dialog_cancel');

// The results' count is the opening's own: an answer to an earlier opening is dropped.
ESTIMATE.estimate.versions = 747;
heldEstimates = [];
click('mm_sync_btn');
const stale = heldEstimates;
await waitFor('the first opening\'s count to be asked', () => stale.length > 0);
check('466. opened again, the results have no count until this search is counted', $('mm_scope_results').textContent, '');
heldEstimates = null;
click('mm_sync_dialog_cancel');
resultsCount = 12;
click('mm_sync_btn');
await waitFor('the second opening\'s count', () => $('mm_scope_results').textContent === '12');
for (const go of stale) go();
await new Promise((r) => setTimeout(r, 30));
check('466.     and an earlier opening\'s answer, arriving late, does not replace it', $('mm_scope_results').textContent, '12');

// The deletion warning is brought into sight, the side it is on scrolling.
let seen = 0;
$('mm_sync_images_notice').scrollIntoView = () => { seen += 1; };
choose('all');
$('mm_sync_images').checked = true;
change($('mm_sync_images'));
await estimated('the estimate with images, the first page not chosen');
// Each choice, with Images as it is ticked here: the same notice, but on Never synced.
const saidFor = [];
for (const scope of ['new', 'all', 'results', 'stale', 'force']) { choose(scope); saidFor.push(mayDiffer()); }
check('466. with Images ticked, every choice but Never synced says that the images may be others', saidFor, [false, true, true, true, true]);
choose('all');
await estimated('the estimate of all models, once more');
const before = seen;
countChoice('first').checked = true;
change(countChoice('first'));
await estimated('the estimate of the first page, again');
check('466. what First 100 images deletes is brought into sight, and nothing is for the other', [before, seen], [0, 1]);
change($('mm_sync_forget'));
await estimated('the estimate after a box under More options');
await new Promise((r) => setTimeout(r, 10));
check('466.     once, not again at each change after it', seen, 1);
// A cost that cannot be worked out: no figure of the choice before, and the deletion still said.
estimateFails = true;
choose('stale');
await waitFor('that cost to be given up', () => $('mm_sync_estimate').textContent.startsWith('Could not'));
const left = () => ['mm_cost_metadata', 'mm_cost_images_kept', 'mm_cost_images_first'].map((id) => $(id).textContent);
check('466. a cost that could not be worked out leaves no figure of the choice before, and still says what First 100 deletes',
    [left(), $('mm_sync_images_notice').hidden, $('mm_sync_images_notice').textContent],
    [['', '', ''], false, 'This deletes the images stored past the first page of each version. How many could not be worked out.']);
const stillWarned = [notice().hidden];
countChoice('kept').checked = true;
change(countChoice('kept'));
stillWarned.push(notice().hidden);
check('466.     gone at once as the other way is picked, not once the cost is in', stillWarned, [false, true]);
await waitFor('it to be given up again', () => $('mm_sync_estimate').textContent.startsWith('Could not'));
check('466.     and nothing where none is deleted', $('mm_sync_images_notice').hidden, true);
estimateFails = false;
click('mm_sync_dialog_cancel');
check('and nothing was posted', posts.length, 0);

console.log(fails.length ? fails.map((f) => 'FAIL ' + f).join('\n') : 'All dialog checks passed.');
process.exit(fails.length ? 1 : 0);
