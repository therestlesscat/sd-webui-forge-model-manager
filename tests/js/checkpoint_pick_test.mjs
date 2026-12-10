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
window.mmTiming = { frame: 10 };
const { check, waitFor, done } = checker();

// The page's updates, run by hand: the WebUI runs them 250 ms after a change.
const updates = [];
globalThis.onAfterUiUpdate = (work) => updates.push(work);
const update = () => updates.forEach((work) => work());

// The server and Forge, stood in.
const OPTIONS = { checkpoint_pick: { modules: false, usual_settings: false, switch_preset: false,
                                     checkpoint: 'sdxl-a.safetensors' } };
const asked = [];
globalThis.fetch = async (url, init = {}) => {
    const path = String(url).replace(/^https?:\/\/[^/]+/, '');
    if (path.startsWith('/model-manager/ui-options')) {
        return { ok: true, json: async () => ({ success: true, ...structuredClone(OPTIONS) }) };
    }
    if (path.startsWith('/model-manager/send/checkpoint-pick')) {
        const params = Object.fromEntries(new URL(url, 'http://localhost').searchParams);
        asked.push(params);
        return { ok: true, json: async () => ({ success: true, listed: true, checkpoint: params.checkpoint }) };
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

// Started with Send: every tab that sends starts it, and it stops with the last of them.
const send = await sharedModule('send.mjs');
check('16: started by Send, after Forge\'s call watcher it relies on',
      send.STARTS.indexOf('checkpoint_pick.mjs') > send.STARTS.indexOf('forge.mjs')
      && send.STARTS.indexOf('forge.mjs') >= 0, true);

done();
