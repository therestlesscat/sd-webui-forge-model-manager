/**
 * A checkpoint picked by hand in Forge's top bar (#489): two boxes after the
 * Checkpoint box - VAE / Text Encoder, Generation settings - each a setting of its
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
const [{ TIMING, apiCall, escapeHtml, settingLink }, { call }, { eventsOf, listenCalls },
       { uiOptions, fetchUiOptions, PICK_MODULES_SETTING, PICK_USUAL_SETTING, PICK_SWITCH_SETTING }, { showNotice },
       { MODULE_KIND_NAMES, USUAL_WORDS, currentForgePreset, currentTurn, getModulesControl, heldByForge,
         patchForgeModules, presetEvents, pressCheckpoint, pressHidden, sameFiles, selectedModuleLabels,
         switchForgePreset, turnOver }, { ask }] = await Promise.all([
    shared('core.mjs'), shared('calls.mjs'), shared('forge.mjs'), shared('ui_options.mjs'), shared('notices.mjs'),
    shared('send.mjs'), shared('dialog.mjs')]);

const BOXES_ID = 'mm_pick_boxes';
// Each box by the setting it is, and what ui-options names it.
const BOXES = [
    { key: PICK_MODULES_SETTING, option: 'modules', label: 'VAE / Text Encoder',
      title: 'Sets the VAE / Text Encoder box to the files a checkpoint you pick here needs, as Queue for N '
             + 'checkpoints picks them.' },
    { key: PICK_USUAL_SETTING, option: 'usual_settings', label: 'Generation settings',
      title: 'Sets the sampler, schedule type, steps and CFG scale to what a checkpoint you pick here is '
             + 'usually run with: from 5 or more of your generations with it, else 5 or more of Civitai\'s '
             + 'images of its version.' },
];

// What the boxes hold: the settings as the server last said them, and the
// checkpoint Forge holds - the one a pick replaces.
const ticked = { [PICK_MODULES_SETTING]: false, [PICK_USUAL_SETTING]: false };
// Switch the UI preset without asking (issue489.decision.8): the popup's box saves it.
let switchWithoutAsking = false;
let current = null;
// The names change_checkpoint presses asked for, each excusing the box's
// change that sets it (the original Forge).
const pressed = [];
let stopped = true;
// Hand picks made, so an older one stops when a newer comes.
let picks = 0;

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

/**
 * The Checkpoint box's block in the top bar: Neo's by its id; the original
 * Forge's by its label - it has no id of its own, only the one Gradio gives
 * such a block, `component-` and its number.
 */
function checkpointBlock(app) {
    const byId = app.querySelector('#setting_sd_model_checkpoint');
    if (byId) return byId;
    const top = app.querySelector('#quicksettings');
    return [...(top?.querySelectorAll('.gradio-dropdown') || [])].find((block) => (!block.id || block.id.startsWith('component-'))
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
    switchWithoutAsking = pick.switch_preset === true;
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
    // A UI preset switch: Neo's brings back that preset's last checkpoint, which the next pick replaces.
    // Read from the box once each of its steps has answered, and Gradio has written the answer in.
    if (presetEvents().includes(callMade.fn)) {
        (callMade.answered || Promise.resolve(true)).then(async (ok) => {
            if (!ok) return;
            await new Promise((resolve) => setTimeout(resolve, TIMING.presetFrame));
            const held = checkpointBlock(typeof gradioApp === 'function' ? gradioApp() : document)
                ?.querySelector('input')?.value;
            if (held) current = held;
        });
        return;
    }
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
    answered.then((ok) => (ok && !stopped ? handPick(name, replaced || '') : null)).catch((error) => {
        console.error('[ModelManager] A checkpoint picked in the top bar could not be set up:', error);
    });
}

// The tabs whose fields a pick's usual settings set (issue489.decision.6).
const USUAL_TABS = ['txt2img', 'img2img'];
// Each usual setting as a sentence names it.
const SETTING_NAMES = { sampler: 'sampler', schedule_type: 'schedule type', steps: 'number of steps', cfg: 'CFG scale',
                        distilled_cfg: 'Distilled CFG Scale', shift: 'Shift' };

/** A checkpoint's name as a notice says it: no hash, no folder, no extension. */
export function shownName(name) {
    return String(name || '').replace(/\s*\[[^\]]*\]\s*$/, '').split(/[\\/]/).pop()
        .replace(/\.(safetensors|ckpt|pt|pth|bin|gguf|sft)$/i, '');
}

/** Words joined as a sentence lists them: "a", "a and b", "a, b and c". */
function listed(words) {
    return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words.join('');
}

/**
 * A hand pick with a box ticked: what the server says the checkpoint needs,
 * then its VAE / text encoders and its usual settings set, each once the step
 * before has landed, and one notice saying what was set and what was not. It
 * notes Send's turn as it starts and makes no change once a Send, the
 * Resources dialog's Send or Load to UI has taken one since; it never takes
 * one, and hands Send's patch none, so it neither stops a Send nor touches
 * what a Send keeps of its own (send.mjs's owed check). A newer hand pick
 * stops an older one the same way.
 */
async function handPick(name, replaced) {
    const modules = ticked[PICK_MODULES_SETTING];
    const usual = ticked[PICK_USUAL_SETTING];
    if (!modules && !usual) return null;
    const turn = currentTurn();
    picks += 1;
    const mine = picks;
    const ended = () => stopped || turnOver(turn) || mine !== picks;
    let answer = null;
    try {
        answer = await apiCall({ endpoint: '/model-manager/send/checkpoint-pick', params: {
            checkpoint: name, replaced, modules: modules ? 1 : 0, usual: usual ? 1 : 0 } });
    } catch (error) {
        console.error('[ModelManager] A checkpoint picked in the top bar could not be asked about:', error);
    }
    if (ended()) return null;
    const label = shownName(name);
    if (!answer?.success) {
        showNotice(`${label}: what it needs could not be asked of the server${answer?.error ? ` (${answer.error})` : ''}, `
                   + 'so nothing was set.');
        return null;
    }
    if (answer.listed === false) return answer;
    const said = [];
    let trouble = false;
    const preset = await switchPreset(name, label, answer, turn, ended);
    if (preset === null) return null;
    said.push(...preset.said);
    trouble = trouble || preset.trouble;
    if (answer.modules) {
        // Kept against the checkpoint it replaced: after a Neo switch the control shows the new preset's own
        // saved list, so the files it held before are put back.
        const decided = answer.modules.keep && preset.before
            ? { keep: false, target: preset.before, missing: [], not_found: [], bundled: [] } : answer.modules;
        const done = await setModules(decided, ended, preset.pressed);
        if (done === null) return null;
        said.push(...done.said);
        trouble = trouble || done.trouble;
    }
    if (answer.usual) {
        const done = await setUsual(name, answer.usual, ended);
        if (done === null) return null;
        said.push(...done.said);
        trouble = trouble || done.trouble;
    }
    if (!said.length) return answer;
    const text = `${label}: ${said.join(' ')}`;
    // A switch made without asking says how to be asked again: the setting, linked (issue489.decision.8).
    const again = preset.auto ? ' To be asked again, turn off ' : '';
    showNotice(text + (again ? `${again}Switch the UI preset without asking.` : ''), {
        info: !trouble,
        html: again ? `${escapeHtml(text)}${again}${settingLink(PICK_SWITCH_SETTING, 'Switch the UI preset without asking')}.`
            : null,
    });
    return answer;
}

// A UI preset's name as the popup and the notice say it.
const presetName = (preset) => String(preset || '');

/**
 * The UI preset, where the checkpoint's is not the one selected
 * (issue489.decision.1): asked in a popup, or switched without asking where
 * that setting is on. Only a preset this WebUI's control offers, and never
 * under the original Forge's `all`, which shows every control. In Neo the
 * hand-picked checkpoint is pressed again after the switch, which brings
 * back that preset's own; the original Forge's switch leaves the checkpoint.
 * {said, trouble, pressed, before} - `pressed`, the checkpoint's press for
 * the modules' patch to wait for; `before`, in Neo, the VAE / Text Encoder
 * files the control held before the switch brought the new preset's own -
 * or null once ended.
 */
async function switchPreset(name, label, answer, turn, ended) {
    const selected = currentForgePreset();
    const want = answer.preset;
    if (!want || !answer.offered || !selected || selected === want || selected === 'all') {
        return { said: [], trouble: false, pressed: null };
    }
    const neo = pickEvents().neo;
    let auto = switchWithoutAsking;
    if (!auto) {
        const slider = { distilled: 'Distilled CFG Scale', shift: 'Shift' }[answer.extra];
        const reply = await ask({
            title: `Switch the UI preset to ${presetName(want)}?`,
            message: [`${label} is a checkpoint of the ${presetName(want)} preset, and the UI preset is ${presetName(selected)}. `
                      + (slider ? `Its ${slider} is set only under the ${presetName(want)} preset.`
                          : `Its settings are picked for the ${presetName(want)} preset.`),
                      `Switching also sets the ${presetName(want)} preset's own values for its other fields - size, `
                      + 'Hires fix\'s steps and CFG, and the rest - '
                      + (neo ? `then selects ${label} again.` : `and keeps ${label} selected.`)],
            tick: { label: 'Always switch without asking', checked: false },
            buttons: [{ label: `Keep ${presetName(selected)}`, value: 'keep', type: 'secondary' },
                      { label: `Switch to ${presetName(want)}`, value: 'switch', type: 'primary' }],
        });
        if (ended()) return null;
        if (reply?.value !== 'switch') return { said: [], trouble: false, pressed: null };
        // Saved as the window saves it, which tells the page (mm-settings-saved), and this module follows.
        if (reply.ticked) await call('settings.save', { [PICK_SWITCH_SETTING]: true });
        if (ended()) return null;
    }
    const control = neo ? getModulesControl() : null;
    const before = control ? selectedModuleLabels(control) : null;
    // The turn noted as the pick began: a Send that took one since has queued its own switch, and this one is not made.
    const switched = await switchForgePreset(want, turn);
    if (ended()) return null;
    if (!switched) {
        return { said: [`The UI preset could not be switched to ${presetName(want)}, and stays ${presetName(selected)}.`],
                 trouble: true, pressed: null };
    }
    const pressed = neo ? await pressCheckpoint({ checkpoint: name }, null) : null;
    if (ended()) return null;
    const said = auto ? [`UI preset switched to ${presetName(want)} without asking, as you chose.`] : [];
    return { said, trouble: false, pressed, auto, before };
}

/**
 * The VAE / Text Encoder control as the server decided (module_answer): kept,
 * or patched to its labels and then read back from Forge. {said, trouble}, or
 * null once a Send has taken the turn.
 */
async function setModules(decided, ended, pressed = null) {
    if (decided.unknown) {
        return { said: ['Its family could not be read, so the VAE / Text Encoder box stays as it was.'], trouble: true };
    }
    if (decided.keep) return { said: [], trouble: false };
    const target = decided.target || [];
    // Read again once Forge has been read back, before anything is said.
    const found = await patchForgeModules(target, null, pressed);
    const said = [];
    let trouble = false;
    if (found === false) {
        said.push('Forge\'s VAE / Text Encoder box was not found, so it stays as it was.');
        trouble = true;
    } else {
        // Forge takes each change on a request of its own: given a moment.
        const until = Date.now() + TIMING.modulesCheckMax;
        let held = null;
        for (;;) {
            held = await heldByForge().catch(() => null);
            if (!Array.isArray(held) || sameFiles(held, target) || Date.now() >= until) break;
            await new Promise((resolve) => setTimeout(resolve, TIMING.modulesCheck));
        }
        if (ended()) return null;
        const files = (labels) => (labels.length ? labels.join(', ') : 'nothing');
        if (Array.isArray(held) && !sameFiles(held, target)) {
            said.push(`The VAE / Text Encoder box was set to ${files(target)}, but Forge holds ${files(held)}: `
                      + 'check "VAE / Text Encoder" before generating.');
            trouble = true;
        } else {
            said.push(target.length ? `VAE / Text Encoder set to ${target.join(', ')}.`
                : `VAE / Text Encoder emptied${(decided.bundled || []).length ? ': the file holds its own' : ''}.`);
        }
    }
    const missing = (decided.missing || []).map((kind) => MODULE_KIND_NAMES[kind] || kind);
    if (missing.length) {
        said.push(`This WebUI has no ${listed(missing)} for it.`);
        trouble = true;
    }
    if ((decided.not_found || []).length) {
        said.push(`The settings name ${listed(decided.not_found)} for it, which Forge does not list.`);
        trouble = true;
    }
    return { said, trouble };
}

/**
 * The usual settings set through each tab's hidden button (scheduler/load.py,
 * which works them out again from the name), and said as the route answered
 * them (usual_answer). {said, trouble}, or null once a Send has taken the turn.
 */
async function setUsual(name, usual, ended) {
    const values = usual.values || {};
    if (!Object.keys(values).length) {
        return { said: ['It has no usual settings: fewer than 5 uses record them. Your settings stay as they are.'],
                 trouble: false };
    }
    // The answer to say: a tab's that set its fields, else the first that came.
    let answer = null;
    for (const tab of USUAL_TABS) {
        if (ended()) return null;
        const got = await pressHidden(`mm_usual_${tab}_asked`, `mm_usual_${tab}_answer`, `mm_usual_${tab}`,
                                      { checkpoint: name });
        if (got?.no_loader) continue;
        if (!answer || (answer.error && !got?.error)) answer = got;
    }
    if (ended()) return null;
    if (!answer || answer.error) {
        return { said: [`Its usual settings could not be set${answer?.error ? `: ${answer.error}` : ''}.`], trouble: true };
    }
    const set = (answer.set || []).filter((key) => values[key] !== undefined);
    // A stand-in, with the name it replaces (#507): the button sets it itself, with no Send's notice after it.
    const replaced = usual.in_place_of || {};
    const words = set.map((key) => (USUAL_WORDS[key] || String)(values[key])
        + (replaced[key] ? ` (in place of ${replaced[key]})` : ''));
    const said = [];
    if (words.length) {
        const from = usual.source === 'yours' ? `${usual.uses} of your generations with it`
            : `${usual.uses} of Civitai's images of its version`;
        said.push(`Its usual settings, from ${from}: ${words.join(', ')}.`);
    }
    const unset = (usual.unset || []).map((key) => SETTING_NAMES[key] || key);
    if (unset.length) {
        said.push(`Its ${listed(unset)} ${unset.length > 1 ? 'are' : 'is'} recorded by too few of them, `
                  + `and stay${unset.length > 1 ? '' : 's'} as ${unset.length > 1 ? 'they were' : 'it was'}.`);
    }
    (usual.not_listed || []).forEach(({ key, value }) => {
        said.push(`Its usual ${SETTING_NAMES[key] || key}, ${value}, is one this WebUI does not list, `
                  + 'and stays as it was.');
    });
    if (answer.not_taken && values[answer.not_taken] !== undefined) {
        said.push(`Its usual ${SETTING_NAMES[answer.not_taken] || answer.not_taken}, ${values[answer.not_taken]}, `
                  + 'was not set: the UI preset selected does not take one.');
    }
    return { said, trouble: false };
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
        if (typeof settings[PICK_SWITCH_SETTING]?.value === 'boolean') {
            switchWithoutAsking = settings[PICK_SWITCH_SETTING].value;
        }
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
        const keys = [...BOXES.map((box) => box.key), PICK_SWITCH_SETTING];
        if (!keys.some((key) => (event.detail?.changed || []).includes(key))) return;
        fetchUiOptions().then((data) => { if (data) follow(data); });
    });
    scope.onStop(() => {
        stopped = true;
        (typeof gradioApp === 'function' ? gradioApp() : document).querySelector(`#${BOXES_ID}`)?.remove();
    });
}
