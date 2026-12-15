// "Only Show Models with SFW images", from the browser's side, and the box it sits beside.
//
// "Include NSFW models" asks Civitai; "Only Show Models with SFW images" checks each
// model's first images here. The second means nothing while NSFW models are
// included, so it is greyed out then, keeps its tick for later, and is not
// sent as on. When it is on, the search streams - it checks models one at a time -
// and the status line says what it left out, and when Civitai's rate limit
// cut a page short.
import { ROOT, act, checker, mountTab, startTab, openTab } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_civitai_browser.py');
// The page first: the registry listens to it when it loads.
const { call } = await import(`file:///${ROOT}/javascript/shared/calls.mjs`);
const { check, waitFor, done } = checker();

const asked = [];
let summary = null;
let progress = null;
globalThis.fetch = async (url) => {
    const href = String(url);
    if (!href.includes('/model-manager/civitai/models')) {
        return { ok: true, json: async () => ({ success: true }) };
    }
    asked.push(new URL(href, 'http://webui'));
    if (!href.includes('/stream')) {
        return { ok: true, json: async () => ({ success: true, models: [], nextCursor: null,
            pageSize: 20, filterStats: null }) };
    }
    const lines = [{ type: 'meta', pageSize: 20 }, ...(progress ? [progress] : []),
                   { type: 'done', nextCursor: null, filterStats: summary }];
    const queue = lines.map((l) => new TextEncoder().encode(JSON.stringify(l) + '\n'));
    return { ok: true, body: { getReader: () => ({
        read: async () => (queue.length ? { done: false, value: queue.shift() } : { done: true }),
        cancel: async () => {},
    }) } };
};

await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));

const $ = (id) => document.getElementById(id);
const status = () => $('cb_status').textContent;
const labelText = (id) => $(id).closest('label').textContent.replace(/\s+/g, ' ').trim();
// A change bubbles, as in a browser: the page listens for it, not the box.
const toggle = (id, on) => { $(id).checked = on; $(id).dispatchEvent(new window.Event('change', { bubbles: true })); };

async function search() {
    asked.length = 0;
    $('cb_status').textContent = '';
    act('civitaiBrowser.search');
    await waitFor('the search to finish', () => status().startsWith('Showing'));
}

// ----------------------------------------------------------------- the boxes
check('Include NSFW says it is about models', labelText('cb_nsfw'), 'Include NSFW models');
check('the new box is beside it', labelText('cb_sfw_only'), 'Only Show Models with SFW images');
// Split by who acts on them: Civitai, in the search, or this extension,
// checking what the search returned.
// In the toolbar's Options list since #497, each under the heading of its section.
const caption = (id) => {
    let at = $(id)?.closest('label')?.previousElementSibling;
    while (at && !at.classList.contains('filter-pick-head')) at = at.previousElementSibling;
    return at?.textContent;
};
check('Include NSFW models is asked of Civitai',
      caption('cb_nsfw'), 'Asked of Civitai');
check('the two checked here are checked after the search',
      [caption('cb_sfw_only'), caption('cb_require_prompt')],
      ['Checked here, after the search', 'Checked here, after the search']);
check('in two sections of one list, not one',
      [caption('cb_nsfw') !== caption('cb_sfw_only'),
       $('cb_nsfw').closest('#cb_options_panel') === $('cb_sfw_only').closest('#cb_options_panel')
           && Boolean($('cb_nsfw').closest('#cb_options_panel'))], [true, true]);
check('each a row of the list, its sentence whole',
      [$('cb_nsfw').closest('label')?.classList.contains('cb-multiselect-item'),
       $('cb_sfw_only_label')?.classList.contains('cb-multiselect-item')],
      [true, true]);
// The toolbar: what to search for, then the filters - Options between Base
// Model and Sort.
const bar = $('cb_type_dropdown')?.closest('.filter-toolbar')?.innerHTML || '';
const places = ['cb_search', 'cb_type_dropdown', 'cb_base_model', 'cb_options_dropdown', 'cb_sort_menu_btn']
    .map((id) => bar.indexOf(`id="${id}"`));
check('on the toolbar, between Base Model and Sort',
      [places.every((at) => at >= 0), places.join() === [...places].sort((x, y) => x - y).join()], [true, true]);
const nsfwTip = $('cb_nsfw').closest('label').title;
const sfwTip = $('cb_sfw_only_label').title;
check('Include NSFW models explains that Civitai decides, and what it still lets through',
      [nsfwTip.includes('Civitai'), nsfwTip.includes('most of the models it still lists')],
      [true, true]);
check('Only Show Models with SFW images explains what it checks and what it costs',
      [sfwTip.includes('first 20'), sfwTip.includes('above PG-13'),
       sfwTip.includes('models with no images'),
       sfwTip.includes('one request per model'), sfwTip.includes('comes back short')],
      [true, true, true, true, true]);

// ------------------------------------------- the banner while it is on
// Its pages come back short, which without a word reads as something broken.
const banner = () => $('cb_sfw_only_banner');
const bannerShown = () => banner().style.display !== 'none';
check('with it unticked there is no banner', bannerShown(), false);
// Gradio redraws a tab by replacing its markup: a listener on the old box was
// lost with it, and ticking the new one showed no banner.
$('cb_sfw_only').outerHTML = $('cb_sfw_only').outerHTML;
toggle('cb_sfw_only', true);
check('ticking it puts up a banner - the box redrawn by Gradio, as it is', bannerShown(), true);
// The status line, where the short page is reported, is in the row with
// Search since #217: the banner sits under the filter bar, over the models.
check('under the filter bar and its status line, over the models',
      [banner().previousElementSibling?.classList.contains('cb-filters'), banner().nextElementSibling === $('cb_grid')],
      [true, true]);
check('saying what the tooltip says, word for word',
      $('cb_sfw_only_banner_text').textContent, sfwTip);
const settingNote = $('cb_sfw_only_banner_setting')?.textContent.replace(/\s+/g, ' ') || '';
// This suite's server answers without nsfw_detection, which is the word list:
// the banner then says nothing of a trained model (nsfw_note_test.mjs has the
// other side, in the Model Manager).
await new Promise((r) => setTimeout(r, 50));
check('with the word list judging, the banner says nothing of a trained model',
      $('cb_sfw_only_banner_model')?.textContent, '');
check('and where to find the setting that fills every page, and that it is not recommended',
      [settingNote.includes('Fill each page with models when hiding NSFW models in the settings, under What is hidden'),
       settingNote.includes('not recommended')],
      [true, true]);
check('the setting a link that opens the settings window at it (#320)',
      ['action', 'focus'].map((key) => $('cb_sfw_only_banner_setting')?.querySelector('.mm-banner-link')?.dataset[key]),
      ['settings.open', 'model_manager_civitai_sfw_fill_page']);
toggle('cb_sfw_only', false);
check('unticking it takes the banner down', bannerShown(), false);

// ------------------------------------------------------- greyed out, and why
check('with NSFW models excluded it can be used', $('cb_sfw_only').disabled, false);
toggle('cb_sfw_only', true);
toggle('cb_nsfw', true);
check('including NSFW models greys it out',
      [$('cb_sfw_only').disabled, $('cb_sfw_only_label').classList.contains('filter-disabled')],
      [true, true]);
check('saying why, ahead of what it does',
      $('cb_sfw_only_label').title.startsWith('Only applies while Include NSFW models is unticked. '),
      true);
check('it keeps its tick for when it applies again', $('cb_sfw_only').checked, true);
check('but while greyed out it is not in force, so there is no banner', bannerShown(), false);

await search();
check('while greyed out it is sent as off, and the search does not stream',
      [asked[0]?.pathname, asked[0]?.searchParams.get('sfw_only')],
      ['/model-manager/civitai/models', 'false']);

toggle('cb_nsfw', false);
check('unticking NSFW models brings it back as it was',
      [$('cb_sfw_only').disabled, $('cb_sfw_only_label').title], [false, sfwTip]);
check('banner and all', bannerShown(), true);

// --------------------------------------------------------------- searching
progress = { type: 'progress', checked: 8, dropped: 0, unsafe: 6, failed: 1, rejected: 0, found: 1 };
summary = { checked: 30, dropped: 0, unsafe: 24, failed: 0, rejected: 0,
            promptFilter: false, sfwFilter: true, sizeFilter: false,
            budgetReached: true, rateLimited: false };
asked.length = 0;
$('cb_status').textContent = '';
act('civitaiBrowser.search');
await waitFor('the stream', () => asked.length === 1);
check('with it on, the search streams and says so',
      [asked[0].pathname, asked[0].searchParams.get('sfw_only'),
       asked[0].searchParams.get('require_prompt')],
      ['/model-manager/civitai/models/stream', 'true', 'false']);
await waitFor('the summary', () => status().startsWith('Showing'));
check('the summary says how many had NSFW images', status(),
      'Showing 0 models (page 1) - checked 30, skipped 24 with NSFW images. '
      + 'Stopped early to avoid a long wait; press Next to keep looking.');

summary = { ...summary, rateLimited: true };
await search();
check('when Civitai cut the page short, it says that instead', status(),
      'Showing 0 models (page 1) - checked 30, skipped 24 with NSFW images. '
      + 'Civitai is limiting requests, so this page stopped early; wait a moment, then press Next.');

// ------------------------------------------------ jumping from the Model Manager
toggle('cb_nsfw', false);
await openTab('civitaiBrowser', 'showModel', 'model:12345');
check('a jump from the Model Manager includes NSFW models, and greys the box out with it',
      [$('cb_nsfw').checked, $('cb_sfw_only').disabled, bannerShown()], [true, true, false]);

done();
