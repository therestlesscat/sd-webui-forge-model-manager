// Reset filters, in the Model Manager's toolbar and the Civitai Browser's
// (#113): one press empties the search box and puts every filter and the sort
// back to its default - never to the saved search, which stays saved - and
// asks the server nothing: Load Models and Search do that, as after any other
// change of a filter. The results go, as after any other change; the open
// model, the ticks and the grid's tab stay. Disabled, saying so, while
// everything is at its default.
import { act, checker, mountTab, openTab, startTab, tabMarkup } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_civitai_browser.py'));
// Forge's tab bar, the Model Manager showing: the Civitai Browser's saved
// search runs once its tab shows.
document.body.insertAdjacentHTML('afterbegin', `<div id="tabs">
    <button id="tab_model_manager_tab-button" class="selected">Model Manager</button>
    <button id="tab_civitai_browser_tab-button">Civitai Browser</button></div>`);
for (const button of document.querySelectorAll('#tabs button')) {
    button.addEventListener('click', () => document.querySelectorAll('#tabs button')
        .forEach((other) => other.classList.toggle('selected', other === button)));
}
const { check, waitFor, done } = checker();
const $ = (id) => document.getElementById(id);

// Saved from before #113: nothing for Checkpoint Type or Commercial Use.
const MM_SAVED = { search: 'castle', type: 'LORA,LoCon', base_model: 'Pony', civitai: 'Yes', min_versions: '2',
                   sort_by: 'name', sort_order: 'asc', nsfw_use_max: false, nsfw_levels: ['PG'], sfw_only: true,
                   preview_least_nsfw: false };
// Saved from before the paid switch and the two library boxes (#385, #217, #228).
const CB_SAVED = { query: 'harbour', types: 'LORA,LoCon', base_models: 'Pony', sort: 'Newest', period: 'Month', nsfw: true,
                   tag: 'landscape', hide_paid: true, min_size: '1' };
let releaseSaved;
const savedHeld = new Promise((resolve) => { releaseSaved = resolve; });
// The preview box's setting: NSFW previews shown, which is not what the markup has.
let previewLeast = false;
let releaseDefaults;
const defaultsHeld = new Promise((resolve) => { releaseDefaults = resolve; });
const listed = [];      // the grid's requests, each tab's
const searched = [];
const posted = [];      // saved searches written
let tagsHeld = null;     // and the tags' answer
let requests = 0;
const mmModel = (id) => ({ id, model_id: id, version_id: id * 10, name: `Model ${id}`, display_name: `Model ${id}`,
                           file_path: `C:/m/${id}.safetensors`, model_type: 'Checkpoint', has_civitai_data: true });
const cbModel = (id) => ({ id, name: `Model ${id}`, type: 'LORA', stats: {}, creator: {}, owned_locally: false,
    modelVersions: [{ id: id * 10, name: 'v1', images: [], paid_access: null,
                      files: [{ id: id * 100, name: `m${id}.safetensors`, primary: true, hashes: {} }] }] });
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    requests += 1;
    const reply = (body) => ({ ok: true, json: async () => ({ success: true, ...body }) });
    if (href.includes('/model-manager/saved-search')) {
        if (init.method === 'POST') {
            posted.push(JSON.parse(init.body));
            return reply({});
        }
        await savedHeld;
        return reply({ filters: href.includes('tab=model_manager') ? MM_SAVED : CB_SAVED });
    }
    if (href.includes('/model-manager/filter-defaults')) {
        await defaultsHeld;
        return reply({ preview_least_nsfw: previewLeast });
    }
    if (href.includes('/model-manager/civitai/enums')) {
        return reply({ model_types: ['Checkpoint', 'LORA', 'LoCon', 'VAE'], base_models: ['SDXL 1.0', 'Pony'] });
    }
    if (href.includes('/model-manager/civitai/models')) {
        searched.push(new URL(href, 'http://webui').searchParams);
        // A model by its id - a jump's lookup, an opened card.
        if (/\/models\/\d+/.test(href)) return reply({ model: cbModel(1) });
        if (href.includes('/stream')) {
            const line = new TextEncoder().encode(JSON.stringify({ type: 'done', nextCursor: null, filterStats: {} }) + '\n');
            const lines = [line];
            return { ok: true, status: 200, body: { getReader: () => ({ cancel: async () => {},
                read: async () => (lines.length ? { done: false, value: lines.shift() } : { done: true }) }) } };
        }
        return reply({ nextCursor: 'c1', pageSize: 2, models: [cbModel(1), cbModel(2)] });
    }
    if (href.includes('/model-manager/filters')) return reply({ base_models: ['SDXL 1.0', 'Pony'] });
    if (/\/model-manager\/models(\?|$)/.test(href)) {
        listed.push(new URL(href, 'http://webui').searchParams);
        const page = Number(listed.at(-1).get('page'));
        return reply({ models: [mmModel(page * 10 + 1), mmModel(page * 10 + 2)], total: 6, page, page_size: 2,
                       tab_counts: { pinned: 6, others: 6 }, preview_least_nsfw_setting: previewLeast });
    }
    if (href.includes('/model-manager/civitai/tags')) {
        if (tagsHeld) await tagsHeld;
        return reply({ tags: ['anime', 'animal'] });
    }
    return reply({});
};
const afterUpdates = [];
globalThis.onAfterUiUpdate = (hook) => afterUpdates.push(hook);
const updated = () => afterUpdates.forEach((hook) => hook());

// The bar as a person sees it: every control's value, and every menu
// button's words and tooltip. Read before the tab's own first look at it.
function bar(root) {
    const state = {};
    for (const el of document.querySelectorAll(`${root} input, ${root} select`)) {
        if (el.closest('[hidden]') && el.tagName !== 'SELECT') continue;
        const name = el.id || `${el.closest('[id]')?.id}:${el.value}`;
        if (name === 'cb_lucky' || name === 'cb_select') continue;
        state[name] = ['checkbox', 'radio'].includes(el.type) ? el.checked : el.value;
    }
    for (const el of document.querySelectorAll(`${root} .filter-menu-button`)) {
        state[`says ${el.id || el.closest('[id]')?.id}`] = [el.querySelector('.filter-menu-choice')?.textContent, el.disabled];
    }
    return state;
}
const differs = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]));

await startTab('modelManager');
await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));
await new Promise((resolve) => setTimeout(resolve, 30));
updated();

const MM = '.model-manager-filters';
const CB = '.cb-filters';
const can = (id) => ($(id) ? !$(id).disabled : null);
// Pressed as a person can: a disabled button takes no click.
const press = (id) => { if (can(id)) $(id).dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true })); };
const fire = (el, type) => el.dispatchEvent(new window.Event(type, { bubbles: true }));
const type = (id, text) => { $(id).value = text; fire($(id), 'input'); };
const pick = (id, value) => { $(id).value = value; fire($(id), 'change'); };
const tickBox = (el, on) => { el.checked = on; fire(el, 'change'); };
const row = (panel, value) => document.querySelector(`#${panel} input[value="${value}"]`);
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const say = (id) => $(id)?.title;
const NOTHING = 'Reset filters: everything is at its default.';
const TO_DEFAULTS = 'Reset filters: empty the search box, and put every filter and the sort back to its default. A saved search stays saved.';
const mmFresh = bar(MM);
const cbFresh = bar(CB);

// ------------------------------------------------------------ as a tab starts
for (const [tab, id] of [['Model Manager', 'mm_reset_btn'], ['Civitai Browser', 'cb_reset_btn']]) {
    check(`1. ${tab}, as it starts: Reset filters is disabled, saying there is nothing to reset`,
          [can(id), say(id), $(id)?.getAttribute('aria-label')], [false, NOTHING, 'Reset filters']);
}

// ------------------------------------------------- the preview box, not yet known
// Its setting comes with the first load: until then the box is as the markup
// has it, and a tick is put back to that.
tickBox($('mm_preview_show_nsfw'), true);
check('2. Model Manager, Show NSFW Images In Model Preview ticked before any load: it can be reset', can('mm_reset_btn'));
press('mm_reset_btn');
check('2.     put back as the tab started it, with nothing left to reset', [$('mm_preview_show_nsfw').checked, can('mm_reset_btn')],
      [false, false]);

// ------------------------------------------------------------- a saved search
releaseSaved();
await waitFor('the saved search', () => $('mm_search').value === 'castle');
await settle();
check('3. Model Manager, its saved search put in the bar: it can be reset, and the button says what a press does',
      [can('mm_reset_btn'), say('mm_reset_btn')], [true, TO_DEFAULTS]);
check('3.     the saved search ticked Select several by itself', $('mm_type_several').checked, true);
check('3.     saved before Checkpoint Type and Commercial Use were kept, it leaves both as they are',
      [$('mm_checkpoint_type').value, document.querySelectorAll('#mm_commercial_panel input[checked]').length], ['', 6]);
// The Civitai Browser's waits for its tab to show.
check('3. Civitai Browser, its saved search not in the bar yet: nothing to reset', can('cb_reset_btn'), false);
document.querySelector('#tab_civitai_browser_tab-button').dispatchEvent(new window.Event('click', { bubbles: true }));
updated();
await waitFor('the Civitai Browser\'s saved search', () => searched.length > 0);
await settle();
check('3.     its tab shown, the saved search is in the bar: it can be reset', [$('cb_search').value, can('cb_reset_btn'), say('cb_reset_btn')],
      ['harbour', true, TO_DEFAULTS]);

// Every control changed at once, then a press.
const every = (root) => {
    for (const el of document.querySelectorAll(`${root} input, ${root} select`)) {
        if (['cb_lucky', 'cb_select', 'cb_tag_input'].includes(el.id) || (el.closest('[hidden]') && el.tagName !== 'SELECT')) continue;
        if (el.closest('#mm_type_panel, #cb_type_panel, #mm_nsfw_panel') && el.hasAttribute('value')) continue;
        if (el.tagName === 'SELECT') pick(el.id, [...el.options].find((o) => o.value !== el.value).value);
        else if (el.type === 'radio') { if (!el.checked) tickBox(el, true); }
        else if (el.type === 'checkbox') tickBox(el, !el.checked);
        else type(el.id, el.type === 'number' ? '7' : 'other');
    }
};
let before = [requests, posted.length];
for (const [tab, root, id, fresh] of [['Model Manager', MM, 'mm_reset_btn', mmFresh], ['Civitai Browser', CB, 'cb_reset_btn', cbFresh]]) {
    press(id);
    await settle();
    check(`4. ${tab}, pressed over its saved search: every control and every button's words at the defaults`,
          [differs(bar(root), fresh), can(id), say(id)], [[], false, NOTHING]);
    every(root);
    await settle();
    const changed = [differs(bar(root), fresh).length > 10, can(id)];
    press(id);
    await settle();
    check(`4. ${tab}, every filter changed, then pressed: the same`, [changed, differs(bar(root), fresh), can(id)], [[true, true], [], false]);
}
check('4.     the server asked nothing, and the saved searches not touched', [requests - before[0], posted.length - before[1]], [0, 0]);

// ------------------------------------------------------ a jump from another tab
// It loosens every filter and leaves what it looked for in the search box.
releaseDefaults();      // its load waits for them
await openTab('modelManager', 'showModel', 'model:1');
await settle();
const jumped = [$('mm_search').value, row('mm_type_panel', '').checked, can('mm_reset_btn')];
// The preview box, reset before its setting was known, is not the user's own choice.
check('5. Model Manager, a load after that reset asks for the preview its setting says', listed.at(-1)?.get('preview_least_nsfw'), 'false');
press('mm_reset_btn');
check('5. Model Manager, after a jump from another tab: a press empties the search box and has Type on Checkpoint',
      [jumped, $('mm_search').value, row('mm_type_panel', 'Checkpoint').checked, differs(bar(MM), mmFresh).filter((key) => key !== 'mm_preview_show_nsfw')],
      [['model:1', true, true], '', true, []]);
await openTab('civitaiBrowser', 'showModel', 'lighthouse');
await settle();
const jumpedCb = [$('cb_search').value, can('cb_reset_btn')];
press('cb_reset_btn');
check('5. Civitai Browser, the same', [jumpedCb, differs(bar(CB), cbFresh)], [['lighthouse', true], []]);

// What a tab with no saved search asks on Load Models, after a press: its
// defaults, and the preview as its setting has it.
const load = async () => {
    const at = listed.length;
    $('mm_load_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
    await waitFor('the grid', () => listed.length > at);
    await settle();
    return Object.fromEntries([...listed.at(-1)].filter(([, value]) => value !== ''));
};
const FRESH = { type: 'Checkpoint', nsfw_levels: 'Unknown', nsfw_mode: 'max', preview_least_nsfw: 'false',
                sort_by: 'downloaded_at', sort_order: 'desc', page: '1', pinned: 'false' };
check('6. Load Models then asks what a tab with no saved search asks', await load(), FRESH);
check('6.     the preview box as its setting says, and still nothing to reset',
      [$('mm_preview_show_nsfw').checked, can('mm_reset_btn')], [true, false]);
tickBox($('mm_preview_show_nsfw'), false);
const unticked = can('mm_reset_btn');
press('mm_reset_btn');
check('7. the preview box unticked: a reset puts it back to its setting, not to the markup',
      [unticked, $('mm_preview_show_nsfw').checked, can('mm_reset_btn')], [true, true, false]);
previewLeast = true;
window.dispatchEvent(new window.CustomEvent('mm-settings-saved', { detail: { changed: ['model_manager_preview_least_nsfw'],
    settings: { model_manager_preview_least_nsfw: { value: true } } } }));
await settle();
const followed = [$('mm_preview_show_nsfw').checked, can('mm_reset_btn')];
tickBox($('mm_preview_show_nsfw'), true);
press('mm_reset_btn');
check('7.     and to the setting as saved since', [...followed, $('mm_preview_show_nsfw').checked], [false, false, false]);

// ------------------------------------------------------------ each filter alone
// Changed as a person changes it, each alone makes the button pressable, and a
// press puts it back. `undo` changes it back by hand: nothing left to reset.
const mmNow = bar(MM);
const cbNow = bar(CB);
const EACH = [
    ['mm', 'the search box', () => type('mm_search', 'x'), () => type('mm_search', '')],
    ['mm', 'Type', () => tickBox(row('mm_type_panel', 'LORA'), true), () => tickBox(row('mm_type_panel', 'Checkpoint'), true)],
    ['mm', 'Select several in Type', () => tickBox($('mm_type_several'), true), () => tickBox($('mm_type_several'), false)],
    ['mm', 'Base model', () => pick('mm_base_model', 'Pony'), () => pick('mm_base_model', '')],
    ['mm', 'NSFW', () => tickBox(row('mm_nsfw_panel', 'R'), false), () => tickBox(row('mm_nsfw_panel', 'Unknown'), true)],
    ['mm', 'Use max level', () => tickBox($('mm_nsfw_use_max'), false), () => tickBox($('mm_nsfw_use_max'), true)],
    ['mm', 'Only Show Models with SFW images', () => tickBox($('mm_sfw_only'), true), () => tickBox($('mm_sfw_only'), false)],
    ['mm', 'Sort', () => pick('mm_sort_by', 'name'), () => pick('mm_sort_by', 'downloaded_at')],
    ['mm', 'Sort\'s order', () => pick('mm_sort_order', 'asc'), () => pick('mm_sort_order', 'desc')],
    ['mm', 'Has Civitai Data', () => pick('mm_civitai', 'No'), () => pick('mm_civitai', '')],
    ['mm', 'Checkpoint Type', () => pick('mm_checkpoint_type', 'Merge'), () => pick('mm_checkpoint_type', '')],
    ['mm', 'Bookmarked', () => pick('mm_is_bookmarked', 'true'), () => pick('mm_is_bookmarked', '')],
    ['mm', 'Newer Version', () => pick('mm_newer_version', 'available'), () => pick('mm_newer_version', '')],
    ['mm', 'Min versions', () => type('mm_min_versions', '3'), () => type('mm_min_versions', '')],
    ['mm', 'File size, Min', () => type('mm_min_size', '1'), () => type('mm_min_size', '')],
    ['mm', 'File size, Max', () => type('mm_max_size', '1'), () => type('mm_max_size', '')],
    ['mm', 'Commercial Use', () => tickBox(row('mm_commercial_panel', 'Sell'), false), () => tickBox(row('mm_commercial_panel', 'Sell'), true)],
    ['mm', 'Share merges', () => pick('mm_allow_derivatives', 'true'), () => pick('mm_allow_derivatives', '')],
    ['mm', 'Different license', () => pick('mm_allow_different_license', 'false'), () => pick('mm_allow_different_license', '')],
    ['cb', 'the search box', () => type('cb_search', 'x'), () => type('cb_search', '')],
    ['cb', 'Type', () => tickBox(row('cb_type_panel', 'LORA'), true), () => tickBox(row('cb_type_panel', 'Checkpoint'), true)],
    ['cb', 'Select several in Type', () => tickBox($('cb_type_several'), true), () => tickBox($('cb_type_several'), false)],
    ['cb', 'Base model', () => pick('cb_base_model', 'Pony'), () => pick('cb_base_model', '')],
    ['cb', 'Include NSFW models', () => tickBox($('cb_nsfw'), true), () => tickBox($('cb_nsfw'), false)],
    ['cb', 'Only Show Models with SFW images', () => tickBox($('cb_sfw_only'), true), () => tickBox($('cb_sfw_only'), false)],
    ['cb', 'Only with usable prompts', () => tickBox($('cb_require_prompt'), true), () => tickBox($('cb_require_prompt'), false)],
    ['cb', 'Hide models in my library', () => tickBox($('cb_hide_owned'), true), () => tickBox($('cb_hide_owned'), false)],
    ['cb', 'Hide on-site-only models', () => tickBox($('cb_hide_on_site'), true), () => tickBox($('cb_hide_on_site'), false)],
    ['cb', 'Paid and Early Access', () => tickBox($('cb_paid_only'), true), () => tickBox($('cb_paid_show'), true)],
    ['cb', 'Sort', () => pick('cb_sort', 'Newest'), () => pick('cb_sort', 'Most Downloaded')],
    ['cb', 'Period', () => pick('cb_period', 'Day'), () => pick('cb_period', 'AllTime')],
    ['cb', 'Checkpoint Type', () => pick('cb_checkpoint_type', 'Merge'), () => pick('cb_checkpoint_type', '')],
    ['cb', 'File size, Min', () => type('cb_min_size', '1'), () => type('cb_min_size', '')],
    ['cb', 'File size, Max', () => type('cb_max_size', '1'), () => type('cb_max_size', '')],
    ['cb', 'a tag typed and not chosen', () => type('cb_tag_input', 'anime'), () => type('cb_tag_input', '')],
];
before = [listed.length, searched.length, posted.length];
for (const [tab, name, change, undo] of EACH) {
    const [root, was, id] = tab === 'mm' ? [MM, mmNow, 'mm_reset_btn'] : [CB, cbNow, 'cb_reset_btn'];
    const label = `8. ${tab === 'mm' ? 'Model Manager' : 'Civitai Browser'}, ${name}`;
    change();
    await settle();
    check(`${label} changed: it can be reset`, can(id));
    undo();
    await settle();
    check(`${label} changed back by hand: nothing to reset`, [can(id), differs(bar(root), was)], [false, []]);
    change();
    await settle();
    press(id);
    await settle();
    check(`${label} changed, then reset: as it was`, [can(id), differs(bar(root), was)], [false, []]);
}
// Set by code that says nothing of it: seen at the page's next update.
for (const [tab, box, id] of [['Model Manager', 'mm_sfw_only', 'mm_reset_btn'], ['Civitai Browser', 'cb_hide_owned', 'cb_reset_btn']]) {
    $(box).checked = true;
    updated();
    const seen = can(id);
    press(id);
    check(`8. ${tab}, a box set by code with no change event: it can be reset after the page's next update`, [seen, $(box).checked], [true, false]);
}
check('8. and none of that loaded, searched or saved anything', [listed.length, searched.length, posted.length], before);

// ----------------------------------------------------- the Civitai Browser
// A tag chosen is a chip in the box's place: the box comes back, and the page's
// focus stays where it was, though the x on the chip puts it in the box.
let focused = 0;
$('cb_tag_input').focus = () => { focused += 1; };
type('cb_tag_input', 'anime');
const enter = new window.Event('keydown', { bubbles: true, cancelable: true });
enter.key = 'Enter';
$('cb_tag_input').dispatchEvent(enter);
const chip = [$('cb_tag_chip_name').textContent, $('cb_tag_selected').style.display, can('cb_reset_btn')];
press('cb_reset_btn');
check('9. a chosen tag\'s chip goes at a reset, the empty box back, the focus not taken',
      [chip, $('cb_tag_selected').style.display, $('cb_tag_input').style.display, $('cb_tag_input').value, focused],
      [['anime', 'flex', true], 'none', '', '', 0]);
type('cb_tag_input', 'anime');
$('cb_tag_input').dispatchEvent(enter);
$('cb_tag_chip_remove').dispatchEvent(new window.Event('click', { bubbles: true }));
check('9.     taken off by its x, the box has the focus, as before, and nothing is left to reset',
      [focused, can('cb_reset_btn')], [1, false]);

// I'm feeling lucky and Select are not filters: they stay. What lucky sets
// aside is reset too, though greyed out.
type('cb_search', 'castle');
pick('cb_sort', 'Newest');
tickBox($('cb_lucky'), true);
tickBox($('cb_select'), true);
const aside = [$('cb_search').disabled, $('cb_sort').disabled];
press('cb_reset_btn');
check('10. I\'m feeling lucky and Select stay ticked; the search text and Sort it greys out are reset behind it',
      [aside, $('cb_lucky').checked, $('cb_select').checked, $('cb_search').value, $('cb_sort').value, $('cb_search_btn').textContent],
      [[true, true], true, true, '', 'Most Downloaded', 'Draw']);
tickBox($('cb_lucky'), false);
tickBox($('cb_select'), false);
tickBox($('cb_nsfw'), true);
tickBox($('cb_sfw_only'), true);
press('cb_reset_btn');
check('11. Only Show Models with SFW images can be ticked again once Include NSFW models is reset',
      [$('cb_sfw_only').disabled, $('cb_sfw_only').checked, differs(bar(CB), cbNow)], [false, false, []]);
$('cb_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the search', () => searched.length > 0);
await settle();
check('11.     and Search asks what a tab with no saved search asks', Object.fromEntries([...searched.at(-1)].filter(([, value]) => value && value !== 'false')),
      { types: 'Checkpoint', sort: 'Most Downloaded', period: 'AllTime' });

// Suggestions still on their way when the box is emptied do not open under it.
let releaseTags;
tagsHeld = new Promise((resolve) => { releaseTags = resolve; });
type('cb_tag_input', 'anim');
press('cb_reset_btn');
releaseTags();
tagsHeld = null;
await settle();
check('12. a tag half typed, then a press before its suggestions come: no list opens under the empty box',
      [$('cb_tag_input').value, $('cb_tag_dropdown').classList.contains('show'), can('cb_reset_btn')], ['', false, false]);
type('cb_tag_input', 'anim');
await settle();
check('12.     typed and waited for, they do open', $('cb_tag_dropdown').classList.contains('show'), true);
press('cb_reset_btn');

// ------------------------------------------- the results go, and what is theirs alone
const cards = (grid) => document.querySelectorAll(`#${grid} .model-card`).length;
const strip = (grid) => document.querySelectorAll(`#${grid} .mm-page-num`).length > 0;
// What the page draws pressed, or nothing where it draws none: a check then fails, not the suite.
const go = (name, data) => { try { act(name, data); } catch (e) { /* not drawn */ } };
type('mm_search', 'x');
document.querySelector('#mm_grid_tabs [data-grid-tab="pinned"]').dispatchEvent(new window.Event('click', { bubbles: true }));
await load();
go('modelManager.selectModel', { index: 0 });
await waitFor('its details', () => $('mm_details').style.display !== 'none');
before = listed.length;
let page = () => [cards('mm_grid') > 0, strip('mm_grid'), $('mm_details').style.display !== 'none',
                  document.querySelector('#mm_grid_tabs [data-grid-tab="pinned"]').classList.contains('active')];
const mmBefore = page();
press('mm_reset_btn');
await settle();
check('13. Model Manager, results of Pinned with a model open: a press clears the results, and leaves the model and the tab',
      [mmBefore, page(), listed.length - before, $('mm_search').value], [[true, true, true, true], [false, false, true, true], 0, '']);
type('cb_search', 'x');
$('cb_search_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the search\'s cards', () => cards('cb_grid') === 2);
await settle();
tickBox($('cb_select'), true);
document.querySelector('#cb_grid .model-card')?.dispatchEvent(new window.Event('click', { bubbles: true }));
await settle();
go('civitaiBrowser.viewModel', { index: 1 });
await waitFor('its details', () => $('cb_details').style.display !== 'none');
page = () => [cards('cb_grid') > 0, strip('cb_grid'), /^1 model/.test($('cb_select_bar').textContent.trim()), $('cb_details').style.display !== 'none'];
const cbBefore = page();
before = searched.length;
press('cb_reset_btn');
await settle();
check('13. Civitai Browser, the same with a model ticked: the results go, the tick and the open model stay',
      [cbBefore, page(), searched.length - before, $('cb_search').value], [[true, true, true, true], [false, false, true, true], 0, '']);
tickBox($('cb_select'), false);

// ----------------------------------------------------------------- Save Search
pick('mm_checkpoint_type', 'Merge');
tickBox(row('mm_commercial_panel', 'Sell'), false);
const at = posted.length;
$('mm_save_search_btn').dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
await waitFor('the save', () => posted.length > at);
await settle();
const kept = posted.at(-1)?.filters;
check('14. Model Manager, Save Search keeps Checkpoint Type and Commercial Use', [kept?.checkpoint_type, kept?.commercial_use],
      ['Merge', ['None', 'Image', 'RentCivit', 'Rent', 'SellMerge']]);
check('14.     and saved, the bar can still be reset: it goes to the defaults', can('mm_reset_btn'), true);
done();
