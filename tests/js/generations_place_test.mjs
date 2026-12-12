// Previous Position in the Generations tab (#250). The whole WebUI is one
// page with one scroll: Send took the page to txt2img, and back in the tab
// it was at its top, hundreds of images above the one sent. The Model
// Manager had a Previous Position button for this; the tab had nothing.
//
// The tab's actions that leave it - Send, from a tile or the viewer, and
// the ⋯ menu's links - note where the page is, before they switch. The
// button shows in the toolbar, before Sync images; pressed, the page goes
// back there; a right-click clears it. A plain click on the tab bar notes
// nothing: the person scrolled to the top to reach it.
//
// Since #264 the place is the tile left, kept in the browser's storage, and
// the button brings that tile back into view rather than a height; how it is
// looked for is place_seek_test's.
import { checker, mountTab, press, sendLoaders, startTab, tabEntries, tabMarkup, tabsAnswer } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_generations.py');
// The Model Manager, for the ⋯ menu's Show model in Model Manager.
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_model_manager.py'));
const { check, waitFor, done } = checker();
// linkedom puts a node before one that is not the row's own child, and leaves
// the row named as its parent; a browser refuses (NotFoundError), and the
// button never shows. Refused here as there - nothing put in, and noted, so a
// check fails rather than the suite - since the toolbar's buttons sit in a
// group of their own and the row is that group (#444).
const refused = [];
let nodeProto = document.createElement('div');
while (nodeProto && !Object.prototype.hasOwnProperty.call(nodeProto, 'insertBefore')) nodeProto = Object.getPrototypeOf(nodeProto);
const insertBefore = nodeProto.insertBefore;
nodeProto.insertBefore = function strictInsertBefore(node, child) {
    if (child?.nodeType !== 1 || child.parentNode === this) return insertBefore.call(this, node, child);
    refused.push(`${node.id || node.nodeName} before ${child.id || child.nodeName}`);
    return node;
};

document.body.insertAdjacentHTML('afterbegin', `
    <div id="tabs">
        <button id="tab_txt2img-button">txt2img</button>
        <button id="tab_img2img-button">img2img</button>
        <button id="tab_generations_tab-button" class="selected" aria-selected="true">Generations</button>
        <button id="tab_model_manager_tab-button">Model Manager</button>
    </div>
    <div id="txt2img_prompt"><textarea></textarea></div>
    <div id="txt2img_tools"><button id="paste"></button></div>`);
const pastes = sendLoaders(document);

const INFOTEXT = 'a lighthouse at dusk\nSteps: 20, Sampler: Euler, Seed: 7';
const image = {
    id: 11, generation_id: 1, position: 0, seed: 7, width: 832, height: 1216,
    meta: { prompt: 'a lighthouse at dusk', steps: 20 }, infotext: INFOTEXT,
    url: '/model-manager/generations/images/11/file', exists: true,
    mm_level: 1, mm_level_from_prompt: false, user_level: null, prompt_level: 1, loras: [],
};
const generation = { id: 1, mode: 'txt2img', created_at: '2026-10-02T10:00:00', image_count: 1 };
const checkpoint = { name: 'a_checkpoint', path: 'C:/models/a.safetensors', version_id: 5, model_id: 9, in_library: true };
const tiles = [{ kind: 'generation', generation, matching_count: 1, images: [image], loras: [], level: 1,
                 user_level: null, checkpoint }];
globalThis.onAfterUiUpdate = () => {};
globalThis.fetch = async (url) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    if (href.includes('/ui-options')) {
        // The Classic grid: closing the viewer brings its tile into view by scrollIntoView.
        return reply({ success: true, samplers: ['Euler'], schedulers: ['Automatic'], generations_enabled: true,
                       generations_grid: 'Classic',
                       tabs: tabsAnswer({ generations: true, model_manager: true }) });
    }
    if (href.includes('/generations/browse')) {
        return reply({ success: true, more: false, tiles,
                       state: { total: 1, filtered: 1, hidden_nsfw: 0, nsfw_count: 0, stored_generations: 1 },
                       scope: { count: 1 } });
    }
    // Send's plan (#302): nothing to set up.
    if (href.includes('/model-manager/send/plan')) return reply({ success: true });
    return reply({ success: true });
};

// A place noted before the page was reloaded (#264), inside the batch at its
// second image, 12; a batch generated since lists first, above it.
localStorage.setItem('gen_scroll_position', '9000');
localStorage.setItem('gen_scroll_target', JSON.stringify(['image:12', 'generation:1']));
tiles.unshift({ ...tiles[0], generation: { ...generation, id: 2 },
                images: [{ ...image, id: 21, generation_id: 2, url: '/model-manager/generations/images/21/file' }] });
await startTab('generations');
await startTab('modelManager');
// What the Model Manager would do with the model is not this suite's.
const entries = await tabEntries('model_manager.mjs');
const shownInManager = [];
entries.showVersion = async (...args) => { shownInManager.push(args); };
entries.showFile = async (...args) => { shownInManager.push(args); };
await waitFor('the grid', () => document.querySelectorAll('#gen_grid .gen-tile').length === 2);

const scrollY = (y) => Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
const scrolls = [];
// The tiles brought into view, as `tile N`.
const shown = [];
window.HTMLElement.prototype.scrollIntoView = function(options) {
    const set = this.closest?.('#gen_grid .gen-set');
    const where = options?.block === 'center' ? ', centred' : '';
    shown.push(set ? `tile ${set.getAttribute('data-tile')}${where}` : this.id);
};
window.scrollTo = (...args) => { scrolls.push(typeof args[0] === 'object' ? args[0].top : args[1]); };
const button = () => document.getElementById('gen_scroll_restore_btn');
const showing = () => Boolean(button()) && button().style.display !== 'none';
// No button, no press: a check fails rather than the suite.
const pressBack = () => {
    scrolls.length = 0;
    shown.length = 0;
    scrollY(0);
    if (button()) press(button());
    return shown[0] ?? scrolls[0] ?? null;
};
const clear = () => button()?.dispatchEvent(new window.Event('contextmenu', { bubbles: true, cancelable: true }));

// ------------------------------------------------------------ after a reload of the page
// The place is kept in the browser's storage (#264), and the tab's start,
// which builds its grid again, keeps it.
check('a place noted before the page was reloaded shows Previous Position', showing(), true);
check('named for what it finds, the image left (#264)', button()?.textContent, '↓ Back to image');
check('pressed, the batch holding its image comes into view, below the newer one', pressBack(), 'tile 1, centred');
clear();
check("a right-click clears it from the browser's storage", localStorage.getItem('gen_scroll_position'), null);
// The rest with the one batch.
tiles.shift();
await press(document.getElementById('gen_refresh_btn'));
await waitFor('the one batch', () => document.querySelectorAll('#gen_grid .gen-tile').length === 1);
check('before anything, no Previous Position', showing(), false);

// ------------------------------------------------------------ Send from a tile
scrollY(20000);
let before = pastes.length;
await press(document.querySelector('#gen_grid [data-action="generations.send"][data-tile="0"]'));
await waitFor('the paste', () => pastes.length > before);
check('a Send from a tile 20,000 px down shows Previous Position', showing(), true);
check('in the toolbar, before Sync images',
      [button()?.closest('.gen-toolbar') !== null, button()?.nextElementSibling?.id], [true, 'gen_sync_btn']);
check('pressed, the tile sent comes back into view', pressBack(), 'tile 0, centred');
check("kept in the browser's storage, as the tile and its image",
      JSON.parse(localStorage.getItem('gen_scroll_target') || 'null'), ['image:11', 'generation:1']);

// ------------------------------------------------------------ a right-click clears it
clear();
check('a right-click clears it', showing(), false);

// ------------------------------------------------------------ the tab bar notes nothing
scrollY(3000);
document.getElementById('tab_txt2img-button').click();
document.getElementById('tab_generations_tab-button').click();
check('a plain click on the tab bar, away and back, notes nothing', showing(), false);

// ------------------------------------------------------------ Send from the viewer
// The place is noted once the viewer has closed: closing it brings the image
// it showed last into view, so the button goes back to the image sent - as
// the Model Manager's does - not to where the viewer opened.
scrollY(5000);
await press(document.querySelector('#gen_grid [data-action="generations.view"][data-tile="0"]'));
await waitFor('the viewer', () => document.querySelector('[data-gen-send]'));
const intoView = window.HTMLElement.prototype.scrollIntoView;
window.HTMLElement.prototype.scrollIntoView = function() { scrollY(6100); };
before = pastes.length;
document.querySelector('[data-gen-send]').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the paste from the viewer', () => pastes.length > before);
window.HTMLElement.prototype.scrollIntoView = intoView;
check('a Send from the viewer shows Previous Position', showing(), true);
check('pressed, the tile of the image sent comes back into view', pressBack(), 'tile 0, centred');
clear();

// ------------------------------------------------------------ the ⋯ menu's link
scrollY(7000);
await press(document.querySelector('#gen_grid [data-action="generations.menu"][data-tile="0"]'));
await waitFor('the menu', () => document.querySelector('.gen-menu'));
const item = [...document.querySelectorAll('.gen-menu [data-item]')]
    .find((b) => b.textContent === 'Show model in Model Manager');
check('the menu offers Show model in Model Manager', Boolean(item) && !item.disabled, true);
item?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the Model Manager asked', () => shownInManager.length > 0);
check('Show model in Model Manager shows Previous Position', showing(), true);
check('pressed, its tile comes back into view', pressBack(), 'tile 0, centred');

// ------------------------------------------------------------ the grid starting again keeps it (#476)
// The place is the tile left, which the button looks for in whatever grid
// the tab shows: a group opened, Back, a search or Refresh keeps it, and
// only the right-click clears it.
const noteBySend = async (y) => {
    scrollY(y);
    const sent = pastes.length;
    await press(document.querySelector('#gen_grid [data-action="generations.send"][data-tile="0"]'));
    await waitFor('the paste', () => pastes.length > sent);
};
clear();
await noteBySend(4000);
await press(document.getElementById('gen_refresh_btn'));
await waitFor('the grid again', () => document.querySelectorAll('#gen_grid .gen-tile').length === 1);
check('Refresh starts the grid again, and keeps Previous Position', showing(), true);
check("and in the browser's storage, as the tile and its image",
      JSON.parse(localStorage.getItem('gen_scroll_target') || 'null'), ['image:11', 'generation:1']);
check('pressed after Refresh, Back to image finds its tile in the new grid', pressBack(), 'tile 0, centred');

const box = document.getElementById('gen_search');
box.value = 'lighthouse';
await press(box);
check('a search keeps it', showing(), true);
box.value = '';
await press(box);

// A batch of two, which opens onto its images: the Send from the level
// above sends its first, 12, which the batch lists second.
const image12 = { ...image, id: 12, position: 1, url: '/model-manager/generations/images/12/file' };
const batch = { ...tiles[0], matching_count: 2, images: [image12, image] };
tiles[0] = batch;
await press(document.getElementById('gen_refresh_btn'));
await waitFor('the batch', () => document.querySelector('#gen_grid [data-action="generations.open"][data-tile="0"]'));
await noteBySend(4500);
check('a Send from the batch notes its first image and the batch',
      JSON.parse(localStorage.getItem('gen_scroll_target') || 'null'), ['image:12', 'generation:1']);
// What the batch's level answers: a tile per image, in their order.
tiles.splice(0, tiles.length, ...[image, image12].map((i) => (
    { kind: 'image', generation, matching_count: 1, images: [i], loras: [], level: 1, user_level: null, checkpoint })));
await press(document.querySelector('#gen_grid [data-action="generations.open"][data-tile="0"]'));
check('opening a batch keeps it', showing(), true);
await waitFor('the batch opened', () => document.querySelector('[data-action="generations.back"]')
    && document.querySelectorAll('#gen_grid .gen-tile').length === 2);
check('pressed inside the batch, Back to image finds the image itself, second', pressBack(), 'tile 1, centred');
await noteBySend(2500);
check('noted inside the batch, it shows', showing(), true);
tiles.splice(0, tiles.length, batch);
await press(document.querySelector('[data-action="generations.back"]'));
check('Back keeps it', showing(), true);
check('pressed after Back, Back to image finds the batch that holds the image', pressBack(), 'tile 0, centred');

// ------------------------------------------------------------ a task's tile (#401)
// A Send from the first run's batch noted its image and batch; the task's
// next run landed after, and the two runs are one task tile now, its newest
// run's image first. The tile is each of its runs too, so the place is found.
tiles.splice(0, tiles.length, {
    kind: 'task', task: { id: 9, checkpoints: 2, generations: [2, 1], images: 2 },
    generation: { ...generation, id: 2 }, matching_count: 2, loras: [], level: 1, user_level: null,
    images: [{ ...image, id: 21, generation_id: 2, url: '/model-manager/generations/images/21/file' }, image] });
await press(document.getElementById('gen_refresh_btn'));
await waitFor('the task tile', () => document.querySelector('#gen_grid .gen-tile'));
localStorage.setItem('gen_scroll_position', '3000');
localStorage.setItem('gen_scroll_target', JSON.stringify(['image:11', 'generation:1']));
check('a place noted at a run\'s batch is found in the task tile its runs became', await pressBack(), 'tile 0, centred');
clear();

// Opened, the task's level is its runs; a Send from the second, and Back to
// image finds that run - not the first of the task's runs.
const runsOfTask = [
    { kind: 'generation', generation: { ...generation, id: 2 }, matching_count: 1, loras: [], level: 1, user_level: null,
      checkpoint, images: [{ ...image, id: 21, generation_id: 2, url: '/model-manager/generations/images/21/file' }] },
    { kind: 'generation', generation, matching_count: 1, images: [image], loras: [], level: 1, user_level: null, checkpoint },
];
tiles.splice(0, tiles.length, ...runsOfTask);      // what the task's level answers
await press(document.querySelector('#gen_grid [data-action="generations.open"][data-tile="0"]'));
await waitFor('the runs', () => document.querySelectorAll('#gen_grid .gen-tile').length === 2);
scrollY(3500);
const sentBefore = pastes.length;
await press(document.querySelector('#gen_grid [data-action="generations.send"][data-tile="1"]'));
await waitFor('the paste', () => pastes.length > sentBefore);
check('a Send from a run inside the task notes the image, its run, then the task',
      JSON.parse(localStorage.getItem('gen_scroll_target') || 'null'), ['image:11', 'generation:1', 'task:9']);
check('pressed, Back to image finds the run sent from, not the task\'s first run', await pressBack(), 'tile 1, centred');

check('nothing was put before a button outside the row it was given (a browser refuses it)', refused, []);

done();
