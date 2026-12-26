// The Civitai Browser's tag filter: suggestions, then a chip.
//
// Typing still brings up Civitai's matching tags. Choosing one - a click, or
// Enter on a highlighted one - turns it into a rounded chip with an x in the
// box's place, so a tag in force reads as a filter, not as text half typed.
// The x takes it out and gives the empty box back. Text typed and never
// chosen still counts, as it always did, and becomes a chip on Enter or at
// Search, so what the search is filtered by is always on show.
import { ROOT, act, checker, mountTab, startTab } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_civitai_browser.py');
const { check, waitFor, done } = checker();

const searched = [];
let holdModels = null;      // a promise a search's answer waits for (#437)
globalThis.fetch = async (url) => {
    const href = String(url);
    const params = new URL(href, 'http://webui').searchParams;
    if (href.includes('/model-manager/civitai/tags')) {
        const q = params.get('query');
        return { ok: true, json: async () => ({ success: true,
            tags: ['anime', 'animal', '<b>anim</b>'].filter((t) => t.includes(q)) }) };
    }
    if (href.includes('/model-manager/civitai/models')) {
        searched.push(params.get('tag'));
        if (holdModels) await holdModels;
        return { ok: true, json: async () => ({ success: true, models: [], nextCursor: null }) };
    }
    return { ok: true, json: async () => ({ success: true }) };
};

await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));
// The tab starts once it has found its markup (#128) - here at once, a step later.
await new Promise((resolve) => setTimeout(resolve, 0));

const $ = (id) => document.getElementById(id);
const input = $('cb_tag_input');
const chipShown = () => $('cb_tag_selected').style.display !== 'none';
const inputShown = () => input.style.display !== 'none';
const suggestions = () => Array.from(document.querySelectorAll('#cb_tag_dropdown .cb-tag-dropdown-item'))
    .map((i) => i.textContent);
const key = (k) => input.dispatchEvent(Object.assign(new window.Event('keydown'), { key: k, preventDefault() {} }));
const type = (text) => { input.value = text; input.dispatchEvent(new window.Event('input')); };
// One search, run to the end: another while it is loading would be ignored.
async function search() {
    const before = searched.length;
    $('cb_status').textContent = '';
    act('civitaiBrowser.search');
    await waitFor('the search', () => searched.length > before
        && $('cb_status').textContent.startsWith('Showing'));
    return searched[searched.length - 1];
}

check('nothing chosen: the box, and no chip', [inputShown(), chipShown()], [true, false]);
// Its name inside its box since #497, and the one-tag rule its tooltip.
check('the box is named Tag, and says Civitai takes only one tag',
      [input.closest('.filter-captioned')?.querySelector('.filter-caption')?.textContent,
       input.closest('.filter-captioned')?.getAttribute('title')],
      ['Tag', 'Civitai\'s search takes one tag at a time.']);

// ------------------------------------------------------- no wait, no stale list
// Suggestions are asked for on every keystroke, with no pause first...
const asked = [];
const realFetch = globalThis.fetch;
let holdAni = null;
globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes('/model-manager/civitai/tags')) {
        const q = new URL(href, 'http://webui').searchParams.get('query');
        asked.push(q);
        // ...so the answer for "ani" is held back until after "anime" has been answered.
        if (q === 'ani') await new Promise((r) => { holdAni = r; });
        return { ok: true, json: async () => ({ success: true, tags: [`${q}-tag`] }) };
    }
    return realFetch(url);
};
type('ani');
type('anime');
await waitFor('both lookups', () => asked.length === 2, 10);
check('each keystroke asks at once, without a wait', asked, ['ani', 'anime']);
await waitFor('the newer answer', () => suggestions().length === 1);
holdAni?.();
await new Promise((r) => setTimeout(r, 50));
check('and an older answer arriving late does not replace a newer one', suggestions(), ['anime-tag']);
key('Escape');
type('');
globalThis.fetch = realFetch;

// ------------------------------------------------ suggestions, then a chip
type('anim');
await waitFor('the suggestions', () => suggestions().length === 3);
check('typing still brings up Civitai\'s matching tags', suggestions(),
      ['anime', 'animal', '<b>anim</b>']);
key('ArrowDown');
key('Enter');
check('Enter on a highlighted one makes it a chip', $('cb_tag_chip_name').textContent, 'anime');
check('in the box\'s place', [chipShown(), inputShown()], [true, false]);
check('and the suggestions close', suggestions().length === 0
      || !$('cb_tag_dropdown').classList.contains('show'), true);
check('the chip has its x', $('cb_tag_chip_remove')?.getAttribute('aria-label'), 'Remove tag');
check('the search is filtered by it', await search(), 'anime');

$('cb_tag_chip_remove').dispatchEvent(new window.Event('click', { bubbles: true }));
check('the x takes it out and gives the empty box back',
      [chipShown(), inputShown(), input.value], [false, true, '']);
check('and the search is no longer filtered by a tag', await search(), null);

// A click on a suggestion does the same; and a tag's name is text, not markup.
type('anim');
await waitFor('the suggestions', () => suggestions().length === 3);
document.querySelectorAll('#cb_tag_dropdown .cb-tag-dropdown-item')[2]
    .dispatchEvent(new window.Event('click', { bubbles: true }));
check('clicking a suggestion makes it a chip, shown as text',
      [$('cb_tag_chip_name').textContent, $('cb_tag_chip_name').querySelector('b')],
      ['<b>anim</b>', null]);
$('cb_tag_chip_remove').dispatchEvent(new window.Event('click', { bubbles: true }));

// ----------------------------------------------------------- typed, not chosen
type('cats');
key('Enter');
check('Enter with nothing highlighted makes a chip of what was typed',
      [$('cb_tag_chip_name').textContent, chipShown()], ['cats', true]);
$('cb_tag_chip_remove').dispatchEvent(new window.Event('click', { bubbles: true }));

type('dogs');
check('text typed and never chosen still filters the search', await search(), 'dogs');
check('and is shown as a chip once it does', [$('cb_tag_chip_name').textContent, chipShown()],
      ['dogs', true]);
$('cb_tag_chip_remove').dispatchEvent(new window.Event('click', { bubbles: true }));

// ------------------------------------------------- Enter in the search box (#437)
// Enter does what Search does first: a tag typed and never chosen becomes
// a chip too, as well as filtering the search.
type('birds');
{
    const before = searched.length;
    $('cb_status').textContent = '';
    $('cb_search').dispatchEvent(Object.assign(new window.Event('keypress', { bubbles: true }), { key: 'Enter' }));
    await waitFor('the search by Enter', () => searched.length > before && $('cb_status').textContent.startsWith('Showing'));
    check('437. a tag typed, then Enter in the search box: the tag sent, and shown as a chip',
          [searched[searched.length - 1], $('cb_tag_chip_name').textContent, chipShown()], ['birds', 'birds', true]);
}
$('cb_tag_chip_remove').dispatchEvent(new window.Event('click', { bubbles: true }));

// A search still loading: a press then changes nothing, a tag typed included.
{
    let releaseModels;
    holdModels = new Promise((resolve) => { releaseModels = resolve; });
    const before = searched.length;
    $('cb_status').textContent = '';
    act('civitaiBrowser.search');
    await waitFor('a search to start loading', () => searched.length > before);
    type('trees');
    act('civitaiBrowser.search');
    await new Promise((resolve) => setTimeout(resolve, 30));
    check('437. a tag typed while a search loads, Search pressed: no chip, the text as typed, nothing searched',
          [chipShown(), input.value, searched.length - before], [false, 'trees', 1]);
    holdModels = null;
    releaseModels();
    // The tag typed is a filter changed (#512): what that search found is of other filters.
    await waitFor('the held search to end', () => $('cb_status').textContent.startsWith('The filters changed'));
    input.value = '';
}

// ------------------------------------------------- Esc: suggestions, then the model
// One Esc closes one thing (#127). The box's own listener emptied the list
// first, so the page's found none showing and closed the model with them.
// The key bubbles, as a real one does, to the page's listener.
const escape = () => input.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }),
    { key: 'Escape', preventDefault() {} }));
const detailsShown = () => $('cb_details').style.display !== 'none';
// Showing, not only drawn: a closed list keeps its last items.
const listShown = () => $('cb_tag_dropdown').classList.contains('show');
$('cb_details').style.display = 'block';
type('anim');
await waitFor('the suggestions', () => listShown() && suggestions().length === 3);
escape();
check('with suggestions showing, Esc in the box closes them', listShown(), false);
check('and leaves the open model open', detailsShown(), true);
escape();
check('the next Esc closes the model', detailsShown(), false);

done();
