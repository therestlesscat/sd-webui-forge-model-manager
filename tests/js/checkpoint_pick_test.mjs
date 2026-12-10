// A checkpoint picked by hand in Forge's top bar (#489): the two boxes drawn
// after the Checkpoint box, each a setting saved when ticked; and the watch
// that tells the person's pick from the extension's own and asks the server
// what the checkpoint needs (GET /model-manager/send/checkpoint-pick).
//
// Neo: a pick is the Checkpoint box's `input` call; Send's press of the hidden
// change_checkpoint button sets the box with a `change`, never an `input`.
// The original Forge: a pick is the box's `change` call - the box found by its
// label, through Gradio's queue - when it names neither the checkpoint Forge
// held, as the page load does, nor one a change_checkpoint press asked for.
// Probed on Gradio 4.40.0 (#489, issue489.decision.9). Forge's calls are made
// here through the page's own fetch, which forge.mjs watches.
import { checker, mountTab, sharedModule } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
window.mmTiming = { frame: 10, modulesCheckMax: 300, modulesCheck: 20 };
const { check, waitFor, done } = checker();

// The page's updates, run by hand: the WebUI runs them 250 ms after a change.
const updates = [];
globalThis.onAfterUiUpdate = (work) => updates.push(work);
const update = () => updates.forEach((work) => work());

// The server and Forge, stood in.
const OPTIONS = { checkpoint_pick: { modules: false, usual_settings: false, switch_preset: false,
                                     checkpoint: 'sdxl-a.safetensors' } };
const asked = [];
// What the route answers beyond the name, and the hidden buttons, as a section sets them.
let ROUTE = {};
let USUAL_ANSWER = { set: [], not_taken: null };
let usualDelay = 0;
// What Forge says it holds, where a section makes it differ from the control.
let FORGE_HOLDS = null;
let routeDelay = 0;
const tokensAtPress = [];
const pressedUsual = [];
const tokens = () => [...document.querySelectorAll('#setting_sd_modules .token')]
    .map((token) => token.textContent.replace(/×$/, '').trim());
globalThis.fetch = async (url, init = {}) => {
    const path = String(url).replace(/^https?:\/\/[^/]+/, '');
    if (path.startsWith('/model-manager/ui-options')) {
        return { ok: true, json: async () => ({ success: true, ...structuredClone(OPTIONS) }) };
    }
    if (path.startsWith('/model-manager/send/checkpoint-pick')) {
        const params = Object.fromEntries(new URL(url, 'http://localhost').searchParams);
        asked.push(params);
        if (routeDelay) await new Promise((resolve) => setTimeout(resolve, routeDelay));
        return { ok: true, json: async () => ({ success: true, listed: true, checkpoint: params.checkpoint,
                                                ...structuredClone(ROUTE) }) };
    }
    if (path.startsWith('/model-manager/forge-modules/current')) {
        return { ok: true, json: async () => ({ success: true, modules: (typeof FORGE_HOLDS === 'function' ? FORGE_HOLDS() : FORGE_HOLDS) || tokens() }) };
    }
    // A call Forge refuses: its pick never landed.
    if (String(init.body || '').includes('broken.safetensors')) return { ok: false, status: 500, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ success: true }) };
};

const { createScope } = await sharedModule('loading.mjs');
const calls = await sharedModule('calls.mjs');
const forge = await sharedModule('forge.mjs');
const pick = await sharedModule('checkpoint_pick.mjs');
const saved = [];
let saveFails = false;
calls.provide('settings.save', async (values) => {
    saved.push(values);
    if (saveFails) return { success: false, error: 'Failed to fetch' };
    const key = Object.keys(values)[0];
    return { success: true, changed: [key], settings: { [key]: { value: values[key] } } };
});
const forgeScope = createScope('forge.mjs');
forge.start(forgeScope);
// The page's one listener, which calls what markup names in data-action: a box's tick.
calls.start(createScope('calls.mjs'));

/** One of Forge's calls, as Gradio makes it: straight to /run/predict, or posted to the queue. */
function forgeCall(fn, data, queued = false) {
    return globalThis.fetch(queued ? 'http://localhost/queue/join' : 'http://localhost/run/predict',
                            { method: 'POST', body: JSON.stringify({ fn_index: fn, data }) });
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

/** Forge's top bar, its Checkpoint box Neo's (by id) or the original Forge's (by its label alone). */
function topBar(neo) {
    document.body.innerHTML = `<div id="quicksettings">
        <div class="gradio-dropdown" id="forge_ui_preset"><span data-testid="block-info">UI Preset</span></div>
        <div class="gradio-dropdown"${neo ? ' id="setting_sd_model_checkpoint"' : ''}>
            <span data-testid="block-info">Checkpoint</span></div>
        <div class="gradio-dropdown" id="setting_sd_modules"><span data-testid="block-info">VAE / Text Encoder</span></div>
    </div>`;
    const box = neo
        ? { id: 1, type: 'dropdown', props: { elem_id: 'setting_sd_model_checkpoint', label: 'Checkpoint' } }
        : { id: 1, type: 'dropdown', props: { label: 'Checkpoint', elem_classes: ['model_selection'] } };
    window.gradio_config = {
        components: [box, { id: 2, type: 'button', props: { elem_id: 'change_checkpoint' } },
                     // The refiner's box is labelled Checkpoint too, with an id of its own.
                     { id: 3, type: 'dropdown', props: { elem_id: 'txt2img_checkpoint', label: 'Checkpoint' } }],
        dependencies: [{ id: 10, targets: [[1, neo ? 'input' : 'change']] }, { id: 11, targets: [[2, 'click']] },
                       { id: 12, targets: [[3, 'change']] }],
    };
}

async function begin(neo, options = {}) {
    topBar(neo);
    Object.assign(OPTIONS.checkpoint_pick, { modules: false, usual_settings: false, ...options });
    const scope = createScope('checkpoint_pick.mjs');
    updates.length = 0;
    pick.start(scope);
    // ui-options is asked once a page; the Settings page's Apply asks it afresh, as each section needs.
    window.dispatchEvent(new window.CustomEvent('mm-settings-page-applied', {
        detail: { changed: ['model_manager_pick_modules', 'model_manager_pick_usual_settings'] } }));
    await settle();
    asked.length = 0;
    return scope;
}

const boxes = () => document.getElementById('mm_pick_boxes');
const ticks = () => [...(boxes()?.querySelectorAll('input[data-key]') || [])].map((i) => [i.dataset.key, i.checked]);

// ------------------------------------------------ 16. the boxes, in Neo's top bar
let scope = await begin(true, { usual_settings: true });
check('16: Neo: the boxes drawn right after the Checkpoint box',
      boxes()?.previousElementSibling?.id, 'setting_sd_model_checkpoint');
check('16: each a setting, ticked as the server says', ticks(),
      [['model_manager_pick_modules', false], ['model_manager_pick_usual_settings', true]]);
boxes().remove();
update();
check('16: drawn again once Gradio has redrawn the top bar without them', Boolean(boxes()), true);
// Not drawn again, the boxes' checks below fail rather than the suite stopping here.
const input = boxes()?.querySelector('input[data-key="model_manager_pick_modules"]');
if (input) {
    input.checked = true;
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
}
await settle();
check('16: a tick saves its setting', saved, [{ model_manager_pick_modules: true }]);
window.dispatchEvent(new window.CustomEvent('mm-settings-saved', {
    detail: { changed: ['model_manager_pick_usual_settings'],
              settings: { model_manager_pick_usual_settings: { value: false } } } }));
check('16: a save in the settings window is followed', ticks(),
      [['model_manager_pick_modules', true], ['model_manager_pick_usual_settings', false]]);
saveFails = true;
const usualBox = boxes()?.querySelector('input[data-key="model_manager_pick_usual_settings"]');
if (usualBox) {
    usualBox.checked = true;
    usualBox.dispatchEvent(new window.Event('change', { bubbles: true }));
}
await settle();
saveFails = false;
check('16: a tick whose save failed is put back', ticks(),
      [['model_manager_pick_modules', true], ['model_manager_pick_usual_settings', false]]);
const block = document.getElementById('setting_sd_model_checkpoint');
let moved = 0;
const realAfter = block.after.bind(block);
block.after = (...nodes) => { moved += 1; return realAfter(...nodes); };
update();
update();
check('16: an update with the boxes in their place writes nothing', moved, 0);
// A listener of Forge's calls that throws stops no other.
const quiet = console.error;
console.error = () => {};
const unlisten = forge.listenCalls(() => { throw new Error('a broken listener'); });

// ------------------------------------------------ 9. Neo's events
let escaped = null;
try {
    await forgeCall(10, ['flux-unet.safetensors']);
} catch (error) {
    escaped = error.message;
}
check('9: a listener of Forge\'s calls that throws reaches no caller of fetch', escaped, null);
await waitFor('the hand pick asked about', () => asked.length === 1);
check('9: Neo: the box\'s input call asks the server, naming the checkpoint it replaced and the boxes ticked',
      asked, [{ checkpoint: 'flux-unet.safetensors', replaced: 'sdxl-a.safetensors', modules: '1', usual: '0' }]);
unlisten();
console.error = quiet;
asked.length = 0;
await forgeCall(10, ['broken.safetensors']);
await settle();
check('9: a pick Forge refused asks nothing', asked, []);
// Send's press names Forge's title, `name [hash]`.
await forgeCall(11, ['sdxl-b.safetensors [1234abcd]']);
await forgeCall(12, ['refiner.safetensors']);
await settle();
check('9: a change_checkpoint call - Send\'s press - and the refiner\'s box ask nothing', asked, []);
await forgeCall(10, ['sdxl-c.safetensors']);
await waitFor('the next hand pick asked about', () => asked.length === 1);
check('9: a pick after Send\'s press replaces the checkpoint that press selected',
      asked[0]?.replaced, 'sdxl-b.safetensors [1234abcd]');
scope.stop();
check('16: stopped with the last tab that sends: the boxes go', Boolean(boxes()), false);

// ------------------------------------------------ 8. both boxes unticked
scope = await begin(true);
await forgeCall(10, ['flux-unet.safetensors']);
await settle();
check('8: both boxes unticked: a hand pick asks the server nothing', asked, []);
scope.stop();

// ------------------------------------------------ 10. the original Forge
scope = await begin(false, { modules: true });
check('16: the original Forge: the boxes drawn after the Checkpoint box found by its label',
      boxes()?.previousElementSibling?.querySelector('[data-testid="block-info"]')?.textContent.trim(), 'Checkpoint');
await forgeCall(10, ['sdxl-a.safetensors'], true);
await settle();
check('10: the page load\'s change, to the checkpoint Forge holds, asks nothing', asked, []);
// A press names Forge's title; the original Forge's answer sets the box to the bare name.
await forgeCall(11, ['flux-unet.safetensors [abcd1234]'], true);
await forgeCall(10, ['flux-unet.safetensors'], true);
await settle();
check('10: the change that follows a press of the extension\'s, its title answered as the bare name, asks nothing',
      asked, []);
await forgeCall(11, ['flux-unet.safetensors [abcd1234]'], true);
await settle();
check('10: a press of the checkpoint already selected, which changes nothing, asks nothing', asked, []);
await forgeCall(10, ['sdxl-b.safetensors'], true);
await waitFor('the original Forge\'s hand pick asked about', () => asked.length === 1);
check('10: then a hand pick still asks the server', asked,
      [{ checkpoint: 'sdxl-b.safetensors', replaced: 'flux-unet.safetensors', modules: '1', usual: '0' }]);
asked.length = 0;
await forgeCall(10, ['flux-unet.safetensors'], true);
await waitFor('a pick of the checkpoint pressed earlier asked about', () => asked.length === 1);
check('10: and a hand pick of the checkpoint that press named is a pick, the press excusing nothing',
      asked[0]?.checkpoint, 'flux-unet.safetensors');
asked.length = 0;
// Two presses before the first one's change lands - a newer Send taking an
// older one's turn: each change is excused by its own press.
await forgeCall(11, ['sdxl-f.safetensors [11112222]'], true);
await forgeCall(11, ['sdxl-g.safetensors [33334444]'], true);
await forgeCall(10, ['sdxl-f.safetensors'], true);
await forgeCall(10, ['sdxl-g.safetensors'], true);
await settle();
check('10: two presses, then their two changes: neither is a pick', asked, []);
// The short title, with the short-name option on: the same checkpoint.
await forgeCall(11, ['sdxl-e [beefcafe]'], true);
await forgeCall(10, ['sdxl-e.safetensors'], true);
await settle();
check('10: a press answered as the short title is excused too', asked, []);
// Another event's call naming a checkpoint is no press.
await forgeCall(12, ['sdxl-d.safetensors'], true);
await forgeCall(10, ['sdxl-d.safetensors'], true);
await waitFor('a pick named by another event before asked about', () => asked.length === 1);
check('10: a checkpoint another control named before is still a pick', asked[0]?.checkpoint, 'sdxl-d.safetensors');
scope.stop();

check('one checkpoint\'s names as one: its title, name and short title',
      ['dir/x.safetensors [abcd1234]', 'dir\\x.safetensors', 'x [abcd1234]', 'X.SAFETENSORS'].map(pick.checkpointKey),
      ['x', 'x', 'x', 'x']);

// ------------------------------------------------ the pick's settings set (#489's commit 3)
const MODULE_FILES = ['ae.safetensors', 'clip_l.safetensors', 't5xxl_fp16.safetensors', 'sdxl_vae.safetensors'];

/** Neo's VAE / Text Encoder control as Gradio draws it: a list opened by typing, an option taken on mousedown. */
function modulesControl(start) {
    const root = document.createElement('div');
    root.id = 'setting_sd_modules';
    root.innerHTML = '<div class="wrap-inner"></div><input><ul class="options"></ul>';
    const input = root.querySelector('input');
    const list = root.querySelector('ul');
    const add = (label) => {
        const token = document.createElement('div');
        token.className = 'token';
        token.innerHTML = `${label}<span class="token-remove">×</span>`;
        token.querySelector('.token-remove').addEventListener('click', () => token.remove());
        root.querySelector('.wrap-inner').appendChild(token);
    };
    input.addEventListener('input', () => {
        list.innerHTML = '';
        for (const label of MODULE_FILES) {
            const li = document.createElement('li');
            li.setAttribute('data-testid', 'dropdown-option');
            li.setAttribute('aria-label', label);
            li.textContent = label;
            li.addEventListener('mousedown', () => { add(label); list.innerHTML = ''; });
            list.appendChild(li);
        }
    });
    start.forEach(add);
    document.body.appendChild(root);
}

/** Each tab's usual settings button (scheduler/load.py): its request kept, its answer after `usualDelay`. */
function usualButtons() {
    for (const tab of ['txt2img', 'img2img']) {
        document.body.insertAdjacentHTML('beforeend', `<div id="mm_usual_${tab}_asked"><textarea></textarea></div>
            <div id="mm_usual_${tab}_answer"><textarea></textarea></div><button id="mm_usual_${tab}"></button>`);
        document.getElementById(`mm_usual_${tab}`).addEventListener('click', () => {
            const request = JSON.parse(document.querySelector(`#mm_usual_${tab}_asked textarea`).value);
            pressedUsual.push({ tab, checkpoint: request.checkpoint });
            tokensAtPress.push(tokens());
            const reply = typeof USUAL_ANSWER === 'function' ? USUAL_ANSWER(tab) : USUAL_ANSWER;
            setTimeout(() => {
                document.querySelector(`#mm_usual_${tab}_answer textarea`).value =
                    JSON.stringify({ nonce: request.nonce, ...reply });
            }, usualDelay);
        });
    }
}

const notices = () => [...document.querySelectorAll('.mm-notice')].map((n) => n.textContent.replace(/×$/, '').trim());
const lastNotice = () => notices().at(-1);

/** A hand pick in Neo, both boxes ticked, the route answering `route` and the buttons `buttons`. */
async function pickWith(route, buttons, { start = ['sdxl_vae.safetensors'] } = {}) {
    ROUTE = route;
    USUAL_ANSWER = buttons;
    scope = await begin(true, { modules: true, usual_settings: true });
    // The top bar's stand-in block, replaced by a control that takes a pick.
    document.getElementById('setting_sd_modules')?.remove();
    modulesControl(start);
    usualButtons();
    pressedUsual.length = 0;
    tokensAtPress.length = 0;
    document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
    await forgeCall(10, ['flux-unet.safetensors [abcd1234]']);
    await waitFor('the pick\'s notice', () => notices().length > 0);
    scope.stop();
}
const lastInfo = () => [...document.querySelectorAll('.mm-notice')].at(-1)?.classList.contains('mm-notice-info');

const USUAL_ALL = { values: { sampler: 'Euler', schedule_type: 'Simple', steps: 25, cfg: 1, distilled_cfg: 3.5 },
                    source: 'yours', uses: 37, extra: 'distilled', unset: [] };
const MODULES = { keep: false, target: ['ae.safetensors', 'clip_l.safetensors'], missing: ['t5xxl'], not_found: [],
                  bundled: [] };
await pickWith({ modules: MODULES, usual: USUAL_ALL },
               { set: ['sampler', 'schedule_type', 'steps', 'cfg', 'distilled_cfg'], not_taken: null });
check('the control gets the files the server picked, the one before taken out', tokens(),
      ['ae.safetensors', 'clip_l.safetensors']);
check('the buttons pressed once the control was set', tokensAtPress,
      [['ae.safetensors', 'clip_l.safetensors'], ['ae.safetensors', 'clip_l.safetensors']]);
check('17: a notice of trouble - a kind this WebUI lacks - is not an info one', lastInfo(), false);
check('both tabs\' usual settings buttons pressed, naming the checkpoint', pressedUsual,
      [{ tab: 'txt2img', checkpoint: 'flux-unet.safetensors [abcd1234]' },
       { tab: 'img2img', checkpoint: 'flux-unet.safetensors [abcd1234]' }]);
check('17: one notice: what was set, from what, and the kind this WebUI lacks', notices(),
      ['flux-unet: VAE / Text Encoder set to ae.safetensors, clip_l.safetensors. This WebUI has no T5-XXL for it. '
       + 'Its usual settings, from 37 of your generations with it: Euler, Simple, 25 steps, CFG 1, '
       + 'Distilled CFG Scale 3.5.']);

await pickWith({ modules: { keep: true }, usual: { ...USUAL_ALL, source: 'civitai', uses: 112,
                                                   values: { sampler: 'Euler' }, unset: ['schedule_type', 'steps'] } },
               { set: ['sampler'], not_taken: null });
check('the control kept where the server says so', tokens(), ['sdxl_vae.safetensors']);
check('17: some settings only: those set, the rest said to stay', lastNotice(),
      'flux-unet: Its usual settings, from 112 of Civitai\'s images of its version: Euler. Its schedule type and '
      + 'number of steps are recorded by too few of them, and stay as they were.');
check('17: all set as said: an info notice', lastInfo(), true);

await pickWith({ usual: { ...USUAL_ALL, values: {}, uses: 3 } }, { set: [], not_taken: null });
check('17: no usual settings: said, and no button pressed', [lastNotice(), pressedUsual],
      ['flux-unet: It has no usual settings: fewer than 5 uses record them. Your settings stay as they are.', []]);

await pickWith({ usual: USUAL_ALL }, { set: ['sampler', 'schedule_type', 'steps', 'cfg'], not_taken: 'distilled_cfg' });
check('17: a fifth setting the preset selected does not take: said, not set', lastNotice(),
      'flux-unet: Its usual settings, from 37 of your generations with it: Euler, Simple, 25 steps, CFG 1. '
      + 'Its usual Distilled CFG Scale, 3.5, was not set: the UI preset selected does not take one.');

await pickWith({ modules: { ...MODULES, target: [], missing: [], bundled: ['clip_l', 't5xxl', 'vae_ae'] } },
               { set: [], not_taken: null }, { start: ['ae.safetensors', 'clip_l.safetensors'] });
check('an all-in-one file: the control emptied, and said why', [tokens(), lastNotice()],
      [[], 'flux-unet: VAE / Text Encoder emptied: the file holds its own.']);

FORGE_HOLDS = ['sdxl_vae.safetensors'];
await pickWith({ modules: { ...MODULES, missing: [] }, usual: USUAL_ALL }, { set: ['sampler'], not_taken: null });
FORGE_HOLDS = null;
check('Forge reading back another list than the control\'s: said', lastNotice(),
      'flux-unet: The VAE / Text Encoder box was set to ae.safetensors, clip_l.safetensors, but Forge holds '
      + 'sdxl_vae.safetensors: check "VAE / Text Encoder" before generating. Its usual settings, from 37 of your '
      + 'generations with it: Euler.');
await pickWith({ success: false, error: 'no library' }, { set: [], not_taken: null });
check('the server\'s answer failing: said, nothing set', [lastNotice(), pressedUsual],
      ['flux-unet: what it needs could not be asked of the server (no library), so nothing was set.', []]);

await pickWith({ usual: { ...USUAL_ALL, values: { cfg: 1 }, unset: ['steps'],
                          not_listed: [{ key: 'sampler', value: 'Restart' }] } }, { set: ['cfg'], not_taken: null });
check('17: one setting too few record, and a sampler this WebUI does not list, each said apart', lastNotice(),
      'flux-unet: Its usual settings, from 37 of your generations with it: CFG 1. Its number of steps is recorded by '
      + 'too few of them, and stays as it was. Its usual sampler, Restart, is one this WebUI does not list, and stays as '
      + 'it was.');
await pickWith({ modules: { ...MODULES, missing: [], not_found: ['ae-custom.safetensors'] } }, { set: [], not_taken: null });
check('17: a file the settings name that Forge does not list: said', lastNotice(),
      'flux-unet: VAE / Text Encoder set to ae.safetensors, clip_l.safetensors. The settings name '
      + 'ae-custom.safetensors for it, which Forge does not list.');
await pickWith({ modules: { keep: true, unknown: true } }, { set: [], not_taken: null });
check('17: a file whose family could not be read: said, the control as it was', [lastNotice(), tokens()],
      ['flux-unet: Its family could not be read, so the VAE / Text Encoder box stays as it was.',
       ['sdxl_vae.safetensors']]);
await pickWith({ usual: USUAL_ALL },
               (tab) => (tab === 'txt2img' ? { error: 'Forge did not answer' } : { set: ['sampler'], not_taken: null }));
check('a tab that failed while the other set its fields: the other\'s said', lastNotice(),
      'flux-unet: Its usual settings, from 37 of your generations with it: Euler.');
await pickWith({ usual: USUAL_ALL },
               (tab) => (tab === 'img2img' ? { error: 'Forge did not answer' } : { set: ['sampler'], not_taken: null }));
check('and the other way round: the tab that set its fields said', lastNotice(),
      'flux-unet: Its usual settings, from 37 of your generations with it: Euler.');
let looks = 0;
FORGE_HOLDS = () => (looks++ < 2 ? ['sdxl_vae.safetensors'] : tokens());
await pickWith({ modules: { ...MODULES, missing: [] } }, { set: [], not_taken: null });
FORGE_HOLDS = null;
check('Forge read back until it has taken the change, within its time', lastNotice(),
      'flux-unet: VAE / Text Encoder set to ae.safetensors, clip_l.safetensors.');

/** A hand pick in Neo whose run is cut by `cut` once `when` holds: what it did after. */
async function cutPick(route, when, cut, name = 'flux-unet.safetensors') {
    ROUTE = route;
    USUAL_ANSWER = { set: ['sampler'], not_taken: null };
    scope = await begin(true, { modules: true, usual_settings: true });
    document.getElementById('setting_sd_modules')?.remove();
    modulesControl(['sdxl_vae.safetensors']);
    usualButtons();
    pressedUsual.length = 0;
    document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
    await forgeCall(10, [name]);
    await waitFor('the moment to cut', when);
    await cut();
    await new Promise((resolve) => setTimeout(resolve, 400));
    const did = { tokens: tokens(), pressed: pressedUsual.length, notices: notices() };
    scope.stop();
    return did;
}
const sendShared = await sharedModule('send.mjs');
// Optional: the code before #489's commit 3 has none, and its checks fail by name, not by a crash.
const sendTurn = async () => { sendShared.takeTurn?.(); };
routeDelay = 150;
check('15: a Send taking the turn while the server answers: nothing changed, nothing said',
      await cutPick({ modules: MODULES, usual: USUAL_ALL }, () => asked.length > 0, sendTurn),
      { tokens: ['sdxl_vae.safetensors'], pressed: 0, notices: [] });
routeDelay = 0;
FORGE_HOLDS = ['sdxl_vae.safetensors'];
check('15: a Send taking the turn while Forge is read back: no button pressed, nothing said',
      await cutPick({ modules: { ...MODULES, missing: [] }, usual: USUAL_ALL },
                    () => tokens().includes('ae.safetensors'), sendTurn),
      { tokens: ['ae.safetensors', 'clip_l.safetensors'], pressed: 0, notices: [] });
FORGE_HOLDS = null;
usualDelay = 150;
check('15: a Send taking the turn after the last button: nothing said',
      await cutPick({ usual: USUAL_ALL }, () => pressedUsual.length === 2, sendTurn),
      { tokens: ['sdxl_vae.safetensors'], pressed: 2, notices: [] });
// The notices column keeps what it has shown and draws it again: names no section before used.
const named = (name) => notices().filter((n) => n.startsWith(`${name}:`)).length;
await cutPick({ usual: USUAL_ALL }, () => pressedUsual.length === 1, async () => {
    await forgeCall(10, ['newer-y.safetensors']);
    await waitFor('the newer pick\'s notice', () => named('newer-y') > 0);
}, 'older-x.safetensors');
check('a newer hand pick stops an older one: the newer says what it set, the older nothing',
      [named('older-x'), named('newer-y')], [0, 1]);
usualDelay = 0;

ROUTE = { modules: { keep: true } };
scope = await begin(true, { modules: true });
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
await forgeCall(10, ['flux-unet.safetensors']);
await waitFor('the pick asked about', () => asked.length === 1);
await settle();
check('nothing set - the control kept, the usual settings not asked for: no notice', notices(), []);
scope.stop();

// 15. A Send taking the turn while the pick waits for a button: no further change, no notice.
const send = await sharedModule('send.mjs');
ROUTE = { usual: USUAL_ALL };
USUAL_ANSWER = { set: ['sampler'], not_taken: null };
usualDelay = 150;
scope = await begin(true, { usual_settings: true });
usualButtons();
pressedUsual.length = 0;
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
await forgeCall(10, ['flux-unet.safetensors']);
await waitFor('the first button pressed', () => pressedUsual.length === 1);
// Optional: the code before #489's commit 3 has none, and its checks fail by name, not by a crash.
send.takeTurn?.();
await new Promise((resolve) => setTimeout(resolve, 400));
check('15: a Send taking the turn meanwhile: the pick presses no further button, and says nothing',
      [pressedUsual.length, notices()], [1, []]);
scope.stop();
usualDelay = 0;

// Started with Send: every tab that sends starts it, and it stops with the last of them.
check('16: started by Send, after Forge\'s call watcher it relies on',
      send.STARTS.indexOf('checkpoint_pick.mjs') > send.STARTS.indexOf('forge.mjs')
      && send.STARTS.indexOf('forge.mjs') >= 0, true);

done();
