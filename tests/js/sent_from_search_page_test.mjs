// The search for the images older generations were sent from (#108), in the
// page: its note's Review and its line in the settings window open a window
// that says what it does, and that some of it will be wrong, before the press;
// Find starts the server's job and shows where it is, Close leaves it running,
// Cancel stops it. Run once, the note goes and the line says when it ran. It
// follows the Generations tab. The server's side: tests/py/sent_from_test.py.
import { bootPage, checker, mountTab, press, sharedModule, tabMarkup, tabsAnswer } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_generations.py');
document.body.insertAdjacentHTML('beforeend', tabMarkup('model_manager/ui/tab_model_manager.py')
    + '<button id="tab_generations_tab-button" class="selected">Generations</button>');
const tabButton = document.getElementById('tab_generations_tab-button');
// The WebUI's own hook, run as one of its tabs is picked.
const picked = [];
globalThis.onUiTabChange = (work) => picked.push(work);
const showTab = (on) => { tabButton.classList.toggle('selected', on); picked.forEach((work) => work()); };
const { check, waitFor, done } = checker();

// The server's search, as the suite moves it along.
let search = { state: 'idle' }, needed = true, searched = null;
const run = (props) => { search = { state: 'running', waiting: false, step: 1, done: 0, total: null, images: 93092, named: 0, ...props }; };
run({ done: 3, total: 10 });          // begun in another page, before this one
const answer = () => ({ success: true, needed, searched, search });
let onStart = () => { run(); return answer(); };
let onCancel = () => answer();
const posts = [];
let asks = 0, browses = 0, heldGet = null;
globalThis.fetch = async (url, init = {}) => {
    const path = String(url).replace(/^https?:\/\/[^/]+/, '').replace(/\?.*/, '');
    const reply = (body) => ({ ok: true, status: 200, json: async () => structuredClone(body) });
    if (path === '/model-manager/ui-options') {
        return reply({ success: true, samplers: [], schedulers: [], generations_enabled: true, tabs: tabsAnswer({ generations: true, model_manager: true }) });
    }
    if (path === '/model-manager/repairs') return reply({ success: true, repairs: { sent_from_match: { count: 1, tab: 'generations', tabs: ['generations'] } } });
    if (path === '/model-manager/repairs/sent-from-match') {
        asks += 1;
        const said = answer();
        if (heldGet) { const hold = heldGet; heldGet = null; await hold; }
        return reply(said);
    }
    const pressed = path.match(/\/repairs\/sent-from-match\/(start|cancel)$/);
    if (pressed) {
        posts.push(`${init.method} ${pressed[1]}`);
        return reply(await (pressed[1] === 'start' ? onStart() : onCancel()));
    }
    if (path === '/model-manager/notes') {
        return reply({ success: true, notes: [{ id: 'sent-from-search-0-113-4', version: '0.113.4', kind: 'action', tabs: ['generations'],
            title: 'Find the images older generations were sent from', text: 't', action: { id: 'repair', label: 'Review', repair: 'sent_from_match' } }] });
    }
    if (path.includes('/generations/browse')) {
        browses += 1;
        const image = { id: 10, generation_id: 1, position: 0, seed: 1, width: 8, height: 8, meta: { prompt: 'p' }, infotext: 'p', url: '/x.png', exists: true, mm_level: 1, loras: [], checkpoint: null };
        return reply({ success: true, tiles: [{ kind: 'generation', generation: { id: 1, mode: 'txt2img', created_at: '2026-09-28T20:00:00', image_count: 1 }, matching_count: 1, images: [image], loras: [], level: 1, user_level: null }],
                       more: false, scope: { count: 1 }, state: { total: 1, filtered: 1, hidden_nsfw: 0, nsfw_count: 0 } });
    }
    return reply({ success: true, models: [], images: [], total: 0 });
};

// The settings window's place for its line, drawn before its script starts.
const early = document.createElement('div');
early.dataset.repairsSlot = '';
document.body.appendChild(early);
await bootPage();
document.dispatchEvent(new window.Event('DOMContentLoaded'));
const offered = () => globalThis.__mmOffered?.has('repairs.sent_from_match');
await waitFor('the search\'s script to start', offered);
check('the server names it: its window offered', offered(), true);
if (!offered()) done();
const earlyLine = () => early.querySelector('.mm-upkeep-line')?.textContent;
await waitFor('the other page\'s run', () => earlyLine()?.includes('3 of 10'));
check('a run begun in another page: on the line, in a settings window open before its script came', earlyLine(), 'Finding the images older generations were sent from: step 1 of 2, 3 of 10 Civitai images');
search = { state: 'idle' };
await waitFor('its end', () => earlyLine()?.startsWith('Older'));
early.remove();
await waitFor('the note', () => document.querySelector('#gen_notes [data-note-action="repair"]'));
const noteButton = () => document.querySelector('#gen_notes [data-note-action="repair"]');
check('the note\'s Review, in the Generations tab', [noteButton()?.textContent.trim(), noteButton()?.dataset.noteRepair], ['Review', 'sent_from_match']);
const slot = document.createElement('div');
slot.dataset.repairsSlot = '';
document.body.appendChild(slot);
window.dispatchEvent(new window.CustomEvent('mm-upkeep-drawn', { detail: { slot } }));
const line = () => { const row = slot.querySelector('[data-repair="sent_from_match"]'); return row && [row.querySelector('.mm-upkeep-line')?.textContent, row.querySelector('button')?.textContent.trim()]; };
const NEVER = ['Older generations can be searched for the image they were sent from', 'Review'];
check('its line in the settings window, never run', line(), NEVER);

// ------------------------------------------------------- the window, before
const click = (el) => el?.dispatchEvent(new window.Event('click', { bubbles: true }));
const dialog = () => document.querySelector('dialog.mm-repair');
const button = (name) => dialog()?.querySelector(`[data-repair-${name}]`);
const words = () => (dialog()?.textContent || '').replace(/\s+/g, ' ').trim();
const said = () => dialog()?.querySelector('[data-repair-status]')?.textContent;
const buttons = () => [...(dialog()?.querySelectorAll('.mm-dialog-buttons button') || [])].map((b) => `${b.textContent.trim()}${b.disabled ? ' (disabled)' : ''}`);
const open = async () => {
    const before = asks;
    (await sharedModule('calls.mjs')).call('repairs.sent_from_match');
    await waitFor('the window\'s question', () => dialog() && asks > before);
    await new Promise((resolve) => setTimeout(resolve, 5));
};
click(noteButton());
await waitFor('the window', () => button('find'));
check('before the press: what it does, that some will be wrong, that it cannot be taken back, and what it takes',
      ['Find and update looks for it', 'saves it on each generation it finds one for', 'uploaded before the generation was made', 'taken if it has 55 or more', 'LoRA tags are left out', 'The same seed gives 25', 'some of what it finds will be wrong',
       'cannot be told apart or taken back later', 'do not run it', 'your whole queue included'].filter((part) => !words().includes(part)), []);
check('    Close and Find; nothing started', [buttons(), posts], [['Close', 'Find and update'], []]);

// ------------------------------------------------------- running
(await sharedModule('calls.mjs')).call('repairs.sent_from_match');
const windows = document.querySelectorAll('dialog.mm-repair').length;
check('    opened again while it shows: one window', windows, 1);
if (windows > 1) done();
click(button('find'));
check('Find pressed: Cancel waits for the answer', [said(), buttons()], ['Reading your generations...', ['Cancel (disabled)', 'Close']]);
await waitFor('the answer', () => button('cancel') && !button('cancel').disabled);
check('Find pressed: started, once; Cancel and Close', [posts, said(), buttons()], [['POST start'], 'Reading your generations...', ['Cancel', 'Close']]);
run({ done: 120000, total: 380209 });
await waitFor('its progress', () => said()?.includes('120,000'));
check('how far it is, in the window and on the line', [said(), line()],
      ['Step 1 of 2, counting how common each word is: 120,000 of 380,209 Civitai images.', ['Finding the images older generations were sent from: step 1 of 2, 120,000 of 380,209 Civitai images', 'Review']]);
run({ step: 2, done: 5000, total: 380209 });
await waitFor('its second step', () => said()?.includes('5,000'));
check('    its second step', [said(), line()?.[0]],
      ['Step 2 of 2, comparing with your images: 5,000 of 380,209 Civitai images.', 'Finding the images older generations were sent from: step 2 of 2, 5,000 of 380,209 Civitai images']);
const cancelButton = button('cancel');
run({ done: 121000, total: 380209, waiting: true });
await waitFor('it waits', () => said()?.startsWith('Waiting'));
check('while you generate: that it waits, its buttons kept', [said(), button('cancel') === cancelButton, line()?.[0]],
      ['Waiting for your generation to finish.', true, 'Finding the images older generations were sent from: waiting for your generation']);
needed = false;
await waitFor('nothing left to look for', () => asks > 0);
await new Promise((resolve) => setTimeout(resolve, 1100));
check('    its line there while it runs, with nothing left to look for', line()?.[0]?.startsWith('Finding'), true);
needed = true;
click(button('close'));
check('Close leaves it running: the window gone, nothing more posted', [dialog(), posts.length], [null, 1]);
await open();
check('opened again: where it is', [said(), buttons()], ['Waiting for your generation to finish.', ['Cancel', 'Close']]);

// ------------------------------------------------------- cancelled
click(button('cancel'));
await waitFor('the cancel', () => posts.length === 2);
await new Promise((resolve) => setTimeout(resolve, 20));
check('Cancel pressed, the run not yet ended: said so, and not pressed twice', [posts[1], said(), buttons()], ['POST cancel', 'Cancelling...', ['Cancel (disabled)', 'Close']]);
search = { ...search, state: 'cancelled', waiting: false };
await waitFor('its end', () => said()?.startsWith('Cancelled'));
check('cancelled: nothing changed, and Find again; the note and the line as before', [said(), buttons(), Boolean(noteButton()), line()],
      ['Cancelled: nothing was changed.', ['Close', 'Find and update'], true, NEVER]);
click(button('close'));
await open();
check('    opened later: what it does, not that end again', [said(), buttons()], [undefined, ['Close', 'Find and update']]);

// ------------------------------------------------------- a press refused, unanswered, and one that fails
onStart = () => ({ success: false, error: 'database is locked.' });
click(button('find'));
await waitFor('the refusal', () => said()?.startsWith('The search was not started'));
check('refused: why, and Find again', [said(), buttons()], ['The search was not started: database is locked.', ['Close', 'Find and update']]);
onStart = () => { run({ done: 5, total: 10 }); throw new Error('Failed to fetch'); };
let letGo;
click(button('find'));
heldGet = new Promise((resolve) => { letGo = resolve; });
await waitFor('the lost answer', () => said()?.startsWith('The server did not answer'));
check('unanswered: that it may be running', said(), 'The server did not answer the press. The search may be running: this window asks the server again.');
letGo();
await waitFor('the server asked again', () => said() === 'Step 1 of 2, counting how common each word is: 5 of 10 Civitai images.');
check('    and the server asked where it is', said(), 'Step 1 of 2, counting how common each word is: 5 of 10 Civitai images.');
search = { ...search, state: 'failed', error: 'disk I/O error', named: 0 };
await waitFor('the failure', () => said()?.startsWith('The search stopped'));
check('failed as it read: why, that nothing changed, and Find again', [said(), buttons()], ['The search stopped: disk I/O error. Nothing was changed.', ['Close', 'Find and update']]);
click(button('close'));
search = { ...search, named: 1500 };
await open();
check('    failed as it wrote, opened later: how many it named', said(), 'The search stopped: disk I/O error. 1,500 of your images were named before it stopped.');

// ------------------------------------------------------- an older answer, over a press
let release;
heldGet = new Promise((resolve) => { release = resolve; });
click(button('close'));
search = { state: 'idle' };
(await sharedModule('calls.mjs')).call('repairs.sent_from_match');
onStart = () => { run({ done: 7, total: 10 }); return answer(); };
click(button('find'));
await waitFor('it runs', () => said() === 'Step 1 of 2, counting how common each word is: 7 of 10 Civitai images.');
release();
await new Promise((resolve) => setTimeout(resolve, 30));
check('an answer to a question asked before the press does not end the run shown', [said(), buttons()], ['Step 1 of 2, counting how common each word is: 7 of 10 Civitai images.', ['Cancel', 'Close']]);

// ------------------------------------------------------- done
search = { state: 'done', waiting: false, done: 380209, total: 380209, images: 93092, left_out: 12877, named: 49225, error: null };
const browsed = browses;
searched = { at: '2026-12-25T22:00:00+00:00', images: 49225 };
await waitFor('its end', () => said()?.startsWith('Looked'));
check('done: how many now name an image, and how many could not be compared; Close alone', [said(), buttons()],
      ['Looked through 380,209 Civitai images. 49,225 of your 93,092 older images now say which image they were likely sent from. 12,877 more images have no prompt, so they could not be compared.', ['Close']]);
await waitFor('the Generations tab asked again', () => browses > browsed);
check('    the Generations tab, showing, is asked again once', browses - browsed, 1);
const day = new Date(searched.at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
check('    the note gone; the line says when, and offers it again', [noteButton(), line()],
      [null, [`Searched ${day} for the images older generations were sent from: 49,225 images named`, 'Look again']]);
const before = asks;
await new Promise((resolve) => setTimeout(resolve, 1300));
check('    and it stops asking', asks - before, 0);
click(button('close'));
press(slot.querySelector('button'));
await waitFor('the window again', () => button('find'));
check('Look again: the window as before the press, its warning with it', [said(), words().includes('some of what it finds will be wrong'), buttons()], [undefined, true, ['Close', 'Find and update']]);
const quiet = browses;
onStart = () => { search = { state: 'done', waiting: false, done: 10, total: 10, images: 43867, named: 0, error: null }; needed = false; searched = { ...searched, images: 0 }; return answer(); };
click(button('find'));
await waitFor('its end', () => said()?.includes('No match'));
check('    a run that names none: the grid left alone', browses, quiet);
check('nothing found: said so', said(), 'Looked through 10 Civitai images. No match was found for your 43,867 older images.');
check('    nothing left to look for: no line', line(), null);
click(button('close'));
await open();
check('    nor Find in the window', [said(), buttons()], ['There is no older generation left to look for an image of.', ['Close']]);

needed = true;
click(button('close'));
await open();
showTab(false);
const hidden = browses;
onStart = () => { search = { state: 'done', waiting: false, done: 10, total: 10, images: 43867, left_out: 1, named: 1, error: null }; return answer(); };
click(button('find'));
await waitFor('its end', () => said()?.includes(' 1 of'));
check('one found: said of one', said(), 'Looked through 10 Civitai images. 1 of your 43,867 older images now says which image it was likely sent from. 1 more image has no prompt, so it could not be compared.');
check('    the Generations tab hidden: not asked while it is', browses, hidden);
showTab(true);
await waitFor('the tab asked as it shows', () => browses > hidden);
check('    asked as it shows, once', browses - hidden, 1);
showTab(true);
await new Promise((resolve) => setTimeout(resolve, 20));
check('        and not at the next time', browses - hidden, 1);
// A viewer open over the grid: its images are the grid's, so the grid waits.
click(button('close'));
click(document.querySelector('#gen_grid .gen-tile img'));
await waitFor('the viewer', () => document.querySelector('.mm-viewer'));
window.dispatchEvent(new window.CustomEvent('mm-sent-from-found'));
await new Promise((resolve) => setTimeout(resolve, 400));
check('    a viewer open: not asked yet, the viewer left', [browses - hidden, Boolean(document.querySelector('.mm-viewer'))], [1, true]);
document.dispatchEvent(Object.assign(new window.Event('keydown'), { key: 'Escape' }));
await waitFor('the tab asked as the viewer closes', () => browses - hidden > 1);
check('        asked as it closes', browses - hidden, 2);

// ------------------------------------------------------- an answer read before the run, come after the press's
search = { state: 'idle' };
click(button('close'));
let letFirst, letSecond, letStart;
heldGet = new Promise((resolve) => { letFirst = resolve; });
(await sharedModule('calls.mjs')).call('repairs.sent_from_match');
onStart = () => new Promise((resolve) => { letStart = () => { run({ done: 8, total: 10 }); resolve(answer()); }; });
click(button('find'));
heldGet = new Promise((resolve) => { letSecond = resolve; });
letFirst();
await new Promise((resolve) => setTimeout(resolve, 20));
letStart?.();
await waitFor('the run', () => said() === 'Step 1 of 2, counting how common each word is: 8 of 10 Civitai images.');
letSecond();
await new Promise((resolve) => setTimeout(resolve, 20));
check('    the run shown goes on', [said(), buttons()], ['Step 1 of 2, counting how common each word is: 8 of 10 Civitai images.', ['Cancel', 'Close']]);

// ------------------------------------------------------- the tab stopped
if (!line()) window.dispatchEvent(new window.CustomEvent('mm-upkeep-drawn', { detail: { slot } }));
check('its line there', Boolean(line()), true);
const loading = await sharedModule('loading.mjs');
loading.stopTab('modelManager');
check('the Model Manager stopped: still offered', offered(), true);
loading.stopTab('generations');
check('the Generations tab stopped: not offered, its window closed, its line gone', [offered(), dialog(), line()], [false, null, null]);
done();
