/**
 * A checkpoint picked by hand in Forge's top bar (#489): two boxes after the
 * Checkpoint box - VAE / Text Encoder, Usual settings - each a setting of its
 * own, saved when ticked; and the watch that tells the person's pick from the
 * extension's own, and asks the server what the picked checkpoint needs
 * (GET /model-manager/send/checkpoint-pick, checkpoint_pick.py).
 *
 * A hand pick is one of Forge's calls for the Checkpoint box, seen through
 * forge.mjs's watcher. In Neo it is the box's `input` event, which Gradio
 * fires for the person's own change alone: Send, the Resources dialog's Send
 * and Load to UI press Forge's hidden change_checkpoint button, whose answer
 * sets the box with a `change`. The original Forge binds the box's `change`,
 * which every change of its value fires - a press of change_checkpoint, and
 * the page load, which sets the box to the checkpoint Forge holds. There a
 * change is a hand pick when it names neither the checkpoint Forge held, nor
 * one a change_checkpoint press asked for. A press moves the checkpoint held
 * in both. Names are compared as one checkpoint whatever their spelling: a
 * press names Forge's title, `name [hash]`, and the original Forge's answer
 * sets the box to the bare name, or the short title (sameCheckpoint). Probed on Gradio 4.40.0, the
 * version both WebUIs run (#489, issue489.decision.9).
 *
 * Started with Send (send.mjs's STARTS): every tab that sends starts it, and
 * the boxes go with the last of them.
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
const [{ apiCall, escapeHtml }, { call }, { eventsOf, listenCalls },
       { uiOptions, fetchUiOptions, PICK_MODULES_SETTING, PICK_USUAL_SETTING }] = await Promise.all([
    shared('core.mjs'), shared('calls.mjs'), shared('forge.mjs'), shared('ui_options.mjs')]);

const BOXES_ID = 'mm_pick_boxes';
// Each box by the setting it is, and what ui-options names it.
const BOXES = [
    { key: PICK_MODULES_SETTING, option: 'modules', label: 'VAE / Text Encoder',
      title: 'Sets the VAE / Text Encoder box to the files a checkpoint you pick here needs, as Queue for N '
             + 'checkpoints picks them.' },
    { key: PICK_USUAL_SETTING, option: 'usual_settings', label: 'Usual settings',
      title: 'Sets the sampler, schedule type, steps and CFG scale to what a checkpoint you pick here is '
             + 'usually run with: from 5 or more of your generations with it, else 5 or more of Civitai\'s '
             + 'images of its version.' },
];

// What the boxes hold: the settings as the server last said them, and the
// checkpoint Forge holds - the one a pick replaces.
const ticked = { [PICK_MODULES_SETTING]: false, [PICK_USUAL_SETTING]: false };
let current = null;
// The names change_checkpoint presses asked for, each excusing the box's
// change that sets it (the original Forge).
const pressed = [];
let stopped = true;

/**
 * One checkpoint's names as one: Forge's title `dir/x.safetensors [abcd1234]`,
 * its name `dir/x.safetensors` and its short title `x [abcd1234]` alike - the
 * hash, the folder and the extension left out, and case, as Windows' paths.
 */
export function checkpointKey(name) {
    return String(name || '').replace(/\s*\[[^\]]*\]\s*$/, '').split(/[\\/]/).pop()
        .replace(/\.(safetensors|ckpt|pt|pth|bin|gguf|sft)$/i, '').toLowerCase();
}

const sameCheckpoint = (a, b) => Boolean(a) && Boolean(b) && checkpointKey(a) === checkpointKey(b);

/** The Checkpoint box's block in the top bar: Neo's by its id, the original Forge's by its label. */
function checkpointBlock(app) {
    const byId = app.querySelector('#setting_sd_model_checkpoint');
    if (byId) return byId;
    const top = app.querySelector('#quicksettings');
    return [...(top?.querySelectorAll('.gradio-dropdown') || [])].find((block) => !block.id
        && block.querySelector('[data-testid="block-info"]')?.textContent.trim() === 'Checkpoint') || null;
}

/** The Checkpoint box's component in Gradio's config: Neo's by its id, the original Forge's by its label. */
function checkpointComponent() {
    const components = window.gradio_config?.components || [];
    return components.find((c) => c?.props?.elem_id === 'setting_sd_model_checkpoint')
        || components.find((c) => c?.type === 'dropdown' && !c?.props?.elem_id && c?.props?.label === 'Checkpoint'
            && (c?.props?.elem_classes || []).includes('model_selection'))
        || null;
}

/** The events of the Checkpoint box a pick runs, `input` (Neo) or `change` (the original Forge). */
function pickEvents() {
    const component = checkpointComponent();
    if (!component) return { fns: [], neo: false };
    if (component.props?.elem_id) return { fns: eventsOf('setting_sd_model_checkpoint', 'input'), neo: true };
    const fns = (window.gradio_config?.dependencies || []).map((d, at) => ({ ...d, fn: d.id ?? at }))
        .filter((d) => (d.targets || []).some((t) => (Array.isArray(t) ? t[0] === component.id && t[1] === 'change'
            : t === component.id))).map((d) => d.fn);
    return { fns, neo: false };
}

function boxesHtml() {
    return `<span class="mm-pick-boxes-head">On a checkpoint picked here, set</span>${BOXES.map((box) => `
        <label title="${escapeHtml(box.title)}"><input type="checkbox" data-action="checkpointPick.tick"
            data-key="${escapeHtml(box.key)}"${ticked[box.key] ? ' checked' : ''}> ${escapeHtml(box.label)}</label>`)
        .join('')}`;
}

/** The boxes after the Checkpoint box, drawn where Gradio has drawn the box and they are not there. */
function draw() {
    if (stopped) return;
    const app = typeof gradioApp === 'function' ? gradioApp() : document;
    const block = checkpointBlock(app);
    if (!block) return;
    let boxes = app.querySelector(`#${BOXES_ID}`);
    if (!boxes) {
        boxes = document.createElement('div');
        boxes.id = BOXES_ID;
        boxes.className = 'mm-pick-boxes';
        boxes.innerHTML = boxesHtml();
    }
    if (block.nextElementSibling !== boxes) block.after(boxes);
    boxes.querySelectorAll('input[data-key]').forEach((input) => {
        const want = Boolean(ticked[input.dataset.key]);
        if (input.checked !== want) input.checked = want;
    });
}

function follow(data) {
    const pick = data?.checkpoint_pick;
    if (!pick) return;
    BOXES.forEach((box) => { ticked[box.key] = pick[box.option] === true; });
    if (current === null && typeof pick.checkpoint === 'string') current = pick.checkpoint;
    draw();
}

/** A box ticked or unticked: its setting saved, and put back where the save failed. */
async function tick(data, input) {
    const key = data?.key;
    if (!(key in ticked)) return;
    const want = Boolean(input?.checked);
    ticked[key] = want;
    const answer = await call('settings.save', { [key]: want });
    const saved = answer?.settings?.[key]?.value;
    if (typeof saved === 'boolean') {
        ticked[key] = saved;
    } else if (!answer?.success) {
        ticked[key] = !want;
    }
    draw();
}

/** Each of Forge's calls: a hand pick asks the server; any other call of the box moves what it holds. */
function heard(callMade, events) {
    const { fns, neo } = events();
    if (!fns.includes(callMade.fn)) {
        if (!eventsOf('change_checkpoint').includes(callMade.fn) || typeof callMade.data?.[0] !== 'string') return;
        const name = callMade.data[0];
        // A press of the checkpoint the box holds changes nothing, and no
        // change follows it to be excused.
        if (sameCheckpoint(name, current)) return;
        // Only the original Forge's box answers a press with a call to excuse.
        if (!neo) pressed.push(name);
        // The checkpoint held from now on: in Neo the box's change that
        // follows is no call the page watches.
        (callMade.answered || Promise.resolve(true)).then((ok) => { if (ok) current = name; });
        return;
    }
    const name = typeof callMade.data?.[0] === 'string' ? callMade.data[0] : null;
    if (!name) return;
    const replaced = current;
    current = name;
    if (!neo) {
        // The original Forge: the page load's change names the checkpoint
        // Forge held; a press's, the name it asked for.
        const at = pressed.findIndex((one) => sameCheckpoint(one, name));
        if (at >= 0) {
            pressed.splice(at, 1);
            return;
        }
        if (sameCheckpoint(name, replaced)) return;
    } else if (sameCheckpoint(name, replaced)) {
        return;
    }
    const answered = callMade.answered || Promise.resolve(true);
    answered.then((ok) => {
        if (ok && !stopped) handPick(name, replaced || '');
    });
}

/** A hand pick with a box ticked: what the server says the checkpoint needs. */
async function handPick(name, replaced) {
    const modules = ticked[PICK_MODULES_SETTING];
    const usual = ticked[PICK_USUAL_SETTING];
    if (!modules && !usual) return null;
    let answer = null;
    try {
        answer = await apiCall({ endpoint: '/model-manager/send/checkpoint-pick', params: {
            checkpoint: name, replaced, modules: modules ? 1 : 0, usual: usual ? 1 : 0 } });
    } catch (error) {
        console.error('[ModelManager] A checkpoint picked in the top bar could not be asked about:', error);
    }
    return stopped ? null : answer;
}

export function start(scope) {
    stopped = false;
    current = null;
    pressed.length = 0;
    // The events are looked up at each call: Gradio's config is there once
    // the page is, and the WebUI's Reload UI builds another.
    scope.onStop(listenCalls((callMade) => heard(callMade, pickEvents)));
    scope.provide('checkpointPick.tick', tick);
    scope.afterUpdate(function drawPickBoxes() { draw(); });
    uiOptions().then(follow).catch(() => {});
    // Every save says it, changed or not.
    scope.listen(window, 'mm-settings-saved', (event) => {
        const settings = event.detail?.settings || {};
        let changed = false;
        BOXES.forEach((box) => {
            const value = settings[box.key]?.value;
            if (typeof value === 'boolean' && value !== ticked[box.key]) {
                ticked[box.key] = value;
                changed = true;
            }
        });
        if (changed) draw();
    });
    // The Settings page says only which changed: asked afresh.
    scope.listen(window, 'mm-settings-page-applied', (event) => {
        if (!BOXES.some((box) => (event.detail?.changed || []).includes(box.key))) return;
        fetchUiOptions().then((data) => { if (data) follow(data); });
    });
    scope.onStop(() => {
        stopped = true;
        (typeof gradioApp === 'function' ? gradioApp() : document).querySelector(`#${BOXES_ID}`)?.remove();
    });
}
