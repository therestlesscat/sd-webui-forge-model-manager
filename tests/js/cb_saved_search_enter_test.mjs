// The Civitai Browser's saved search, beside the reader's own search by
// Enter (#437): the saved search starts as the tab first shows and waits
// for Civitai's lists before it fills the bar; Enter pressed in that wait is
// the reader's search, as the Search button is, and the saved one stands
// aside. Until 0.89.4 Enter searched without setting it aside, and the saved
// search then put its own words in the box and searched them over the
// reader's. A page of its own: the lists are held from its first request.
import { checker, mountTab, startTab } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_civitai_browser.py');
const { check, waitFor, done } = checker();
const afterUpdate = [];
globalThis.onAfterUiUpdate = (callback) => afterUpdate.push(callback);
const updated = () => afterUpdate.forEach((callback) => callback());

// Forge's tab bar, the Model Manager showing. Clicked, a tab's button is
// replaced by a selected one, as Gradio's Tabs do, before the click goes on.
document.body.insertAdjacentHTML('afterbegin', `
    <div id="tabs">
        <button id="tab_model_manager_tab-button" class="selected" aria-selected="true">Model Manager</button>
        <button id="tab_civitai_browser_tab-button">Civitai Browser</button>
    </div>`);
function selectOnClick(button) {
    button.addEventListener('click', () => {
        for (const other of document.querySelectorAll('#tabs button')) {
            other.classList.remove('selected');
            other.setAttribute('aria-selected', 'false');
        }
        const selected = button.cloneNode(true);
        selected.classList.add('selected');
        selected.setAttribute('aria-selected', 'true');
        button.replaceWith(selected);
        selectOnClick(selected);
    });
}
document.querySelectorAll('#tabs button').forEach(selectOnClick);
const browserTab = () => Array.from(document.querySelectorAll('#tabs button')).find((b) => b.textContent === 'Civitai Browser');
const clickTab = () => {
    browserTab().dispatchEvent(new window.Event('click', { bubbles: true }));
    updated();
};

// The tab not drawn yet: Gradio draws it after the scripts have run.
const app = document.getElementById('civitai_browser_app');
const appPlace = app.parentNode;
app.remove();

const SAVED = {
    query: 'lighthouse', types: '', checkpoint_type: '', base_models: '', sort: 'Newest',
    period: 'Month', nsfw: false, tag: '', require_prompt: false, sfw_only: false, min_size: '', max_size: '',
};
const searches = [];
const asked = [];
let releaseLists;
const listsHeld = new Promise((resolve) => { releaseLists = resolve; });
globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes('/civitai/enums')) asked.push('enums');
    const reply = (body) => ({ ok: true, json: async () => body });
    if (href.includes('/model-manager/saved-search')) return reply({ success: true, filters: SAVED });
    if (href.includes('/model-manager/civitai/enums')) {
        await listsHeld;
        return reply({ success: true, model_types: ['Checkpoint', 'LORA'], base_models: ['SDXL 1.0'] });
    }
    if (href.includes('/model-manager/civitai/models')) {
        searches.push(new URL(href, 'http://webui').searchParams.get('query'));
        return reply({ success: true, nextCursor: null, pageSize: 20, models: [] });
    }
    return reply({ success: true });
};

startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));
await new Promise((resolve) => setTimeout(resolve, 300));
appPlace.append(app);
updated();
await waitFor('Civitai\'s lists asked, and held', () => asked.includes('enums'));

const $ = (id) => document.getElementById(id);
// The tab shows: the saved search starts, and waits for Civitai's lists
// before it fills the bar. The reader types and presses Enter meanwhile.
clickTab();
await new Promise((resolve) => setTimeout(resolve, 50));
$('cb_search').value = 'harbour';
$('cb_search').dispatchEvent(Object.assign(new window.Event('keypress', { bubbles: true }), { key: 'Enter' }));
await waitFor('the reader\'s search', () => searches.length > 0);
releaseLists();
await new Promise((resolve) => setTimeout(resolve, 150));
check('437. Enter while the saved search waits for Civitai\'s lists: the reader\'s words stay, and only they are searched',
      [$('cb_search').value, searches], ['harbour', ['harbour']]);

done();
