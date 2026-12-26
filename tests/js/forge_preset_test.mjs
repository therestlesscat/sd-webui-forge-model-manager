// Send to txt2img sets Forge Neo up for the model first: its UI preset, and
// the text encoders and VAE the model needs.
//
// An image's generation data never names a Flux model's CLIP-L and T5-XXL -
// they were loaded already - and the send used to clear the modules whenever
// it named no VAE, which is every Flux, Qwen and Krea image. Now the server
// says what the model is and which modules to select (forge_modules_test.py
// covers how); the send switches the preset *before* anything of the image
// goes in, since a preset change resets the sampler, steps and modules, and
// selects the modules after the paste, which re-renders but never touches
// them. What is checked here is that order, and what is selected.
import {
    ROOT, act, checker, escape, forgeRefreshButtons, mountTab, press, sendLoaders, sharedModule, startTab, tick,
    withGalleryPages,
} from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
// The page's waits and polls, shortened: the fake server answers at once,
// and the same order of events happens ten times faster. See TIMING.
window.mmTiming = { poll: 100, presetSettle: 60, presetQuiet: 40, presetMax: 3000, estimate: 10,
                    modulesCheck: 20, modulesCheckMax: 200, modulesPatch: 800, modulesStart: 400, sendRecheck: 20, sendRecheckMax: 200,
                    loadTask: 1000, pasteMax: 1000, frame: 5, presetFrame: 10 };
// The suite in parts, run side by side (tests/run.py, VARIANTS): its waits on
// slow answers are most of its time. On its own it runs them all.
const PART = process.env.MM_PART || '';
const PARTS = ['waits', 'sends', 'checkpoint', 'rest'];
const inPart = (part) => !PART || PART === part;
const { check, waitFor, done } = checker(PART);
// A part named wrong runs no block, and would pass with no check made.
check(`MM_PART=${JSON.stringify(PART)} names a part of this suite, or is not set`, !PART || PARTS.includes(PART));

// ------------------------------------------------ a stand-in for Forge's page
const events = [];                       // what happened, in order
// What Gradio's dropdowns hold: changed only by a choice in the open list,
// never by the input's text - which a script can write, and Gradio puts back
// as soon as the field loses focus (#138).
const commits = {};
function dropdown(id, options, multi, onCommit = null) {
    const root = document.createElement('div');
    root.id = id;
    root.innerHTML = '<div class="wrap-inner"></div><input><ul class="options"></ul>';
    const input = root.querySelector('input');
    const list = root.querySelector('ul');
    // Gradio opens the list in its focus handler; a dispatched focus reaches it under a modal (#493).
    let focusEvent = false;
    input.addEventListener('focus', () => { focusEvent = true; });
    input.addEventListener('blur', () => { focusEvent = false; });
    // Hidden - in a closed accordion - it is not rendered, and takes no focus (#138).
    Object.defineProperty(input, 'offsetParent', { configurable: true, get: () => (root.dataset.hidden ? null : root) });
    const standInFocus = input.focus;
    input.focus = function focus() {
        if (root.dataset.hidden) return;
        return standInFocus.call(this);
    };
    input.addEventListener('input', () => {        // typing opens the list
        list.innerHTML = '';
        // Hidden - in a closed accordion - or under a modal dialog, the focus is
        // refused, and Gradio opens the list only on a focus event (#138, #493).
        if ((root.dataset.hidden || window.__topLayer?.length) && !focusEvent) return;
        for (const label of options) {
            const li = document.createElement('li');
            li.setAttribute('data-testid', 'dropdown-option');
            li.setAttribute('aria-label', label);
            li.textContent = label;
            li.addEventListener('mousedown', () => {          // Gradio commits on mousedown
                // Gradio's list toggles: a file already in comes out (#3).
                const inAlready = neoBox?.toggles && Array.from(root.querySelectorAll('.token'))
                    .find((t) => t.textContent.startsWith(label));
                if (inAlready) {
                    inAlready.querySelector('.token-remove').click();
                } else if (multi) {
                    const token = document.createElement('div');
                    token.className = 'token';
                    token.innerHTML = `${label}<span class="token-remove">×</span>`;
                    token.querySelector('.token-remove').addEventListener('click', () => {
                        token.remove();
                        events.push(`module-:${label}`);
                        if (id === 'setting_sd_modules') boxChanged();
                    });
                    root.querySelector('.wrap-inner').appendChild(token);
                    events.push(`module+:${label}`);
                    if (id === 'setting_sd_modules') boxChanged();
                } else if (onCommit) {
                    input.value = label;
                    onCommit(label);
                } else {
                    input.value = label;
                    events.push(`preset:${label}`);
                    popupAtPreset.push(Boolean(document.querySelector('.mm-progress')));
                    forgeAnswersPreset?.(label);
                }
                list.innerHTML = '';
            });
            list.appendChild(li);
        }
    });
    document.body.appendChild(root);
    return root;
}
// Neo's VAE / Text Encoder control as Gradio's page runs it (#3), when a
// section wants it: each change asks Forge, with the whole selection, unless
// one is open - `once`. What Gradio's page does then: a change made while one
// is open sets the pending mark, which only a good answer takes off, so one
// failing with it set leaves every later change dropped - and an answer is
// taken up a moment after it has come, less than a frame. `beside`: another
// event's call begins with each change, and stays open.
let neoBox = null;
const besideOpen = [];             // its calls of another event, open until let go
function boxChanged() {
    const box = neoBox;
    if (!box) return;
    if (box.mute) {                 // Gradio sees no change of its value: no event
        box.mute--;
        return;
    }
    const taken = () => {
        if (box.once !== false) {
            if (box.open) box.pending = true;
            if (box.pending) return;
        }
        box.open = true;
        box.opens = (box.opens || 0) + 1;
        box.mostOpen = Math.max(box.mostOpen || 0, box.opens);
        const list = selected();
        box.sent.push(list);
        globalThis.fetch('/run/predict', { method: 'POST', body: JSON.stringify({ fn_index: 900, data: [list, 'flux'] }) })
            .then((answer) => {
                if (answer.ok) box.holds = list;
                setTimeout(() => {
                    box.opens--;
                    box.open = box.opens > 0;
                    if (answer.ok) box.pending = false;
                    const hand = box.hand;          // the person's change, that moment
                    box.hand = null;
                    hand?.();
                }, 4);
            });
        if (box.beside) globalThis.fetch('/run/predict', { method: 'POST', body: JSON.stringify({ fn_index: 902 }) });
    };
    if (box.now) taken();
    else setTimeout(taken, 2);      // Gradio takes the event up a moment later
}
/**
 * Neo's checkpoint change (#3): its click, and the step chained on success,
 * which writes the control's list as it stood when the step began. Both are
 * `once`: a press, or a step, while one is open is dropped. `click`, `step`:
 * how long each takes - null never ends, until `letGo` - `clickFails`,
 * `noClick`, `noStep`: what Gradio's page or Forge drops.
 */
function checkpointOf(box, { click = 5, step = 5, clickFails = false, noClick = false, noStep = false } = {}) {
    const call = (fn, wait) => {
        eventDelay[fn] = wait;
        return globalThis.fetch('/run/predict', { method: 'POST', body: JSON.stringify({ fn_index: fn }) });
    };
    let open = 0;
    box.steps ??= 0;
    box.stepOpen ??= false;
    box.checkpoint = (times = {}, name = null) => {
        if (noClick || open) return;
        open++;
        setTimeout(async () => {
            if (clickFails) eventFails.add(960);
            const answer = await call(960, 'click' in times ? times.click : click);
            eventFails.delete(960);
            open--;
            if (!answer.ok || noStep) return;
            if (box.stepOpen) return;
            const list = selected();
            box.steps++;
            box.stepOpen = true;
            await call(961, 'step' in times ? times.step : step);
            box.stepOpen = false;
            box.holds = list;
            if (name) box.held = name;
        }, 2);
    };
}
// Forge's server side of a preset change, when a section wants one: see
// "a slow preset change" below.
let forgeAnswersPreset = null;
let forgeDelay = 0;
const MODULE_FILES = ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors', 'sdxl_vae.safetensors'];
const preset = dropdown('forge_ui_preset', ['sd', 'xl', 'flux', 'qwen'], false);
preset.querySelector('input').value = 'sd';
const modules = dropdown('setting_sd_modules', MODULE_FILES, true);
// txt2img's scheduler, left on Beta by the last generation.
const scheduler = dropdown('txt2img_scheduler', ['Automatic', 'Simple', 'Beta'], false,
                           (label) => { commits.txt2img_scheduler = label; });
scheduler.querySelector('input').value = 'Beta';
const selected = () => Array.from(modules.querySelectorAll('.token'))
    .map((t) => t.textContent.replace(/×$/, '').trim());
// A leftover from whatever was generated last.
modules.querySelector('input').dispatchEvent(new window.Event('input', { bubbles: true }));
modules.querySelector('[aria-label="sdxl_vae.safetensors"]')
    .dispatchEvent(new window.Event('mousedown', { bubbles: true }));

const promptBox = document.createElement('div');
promptBox.id = 'txt2img_prompt';
promptBox.innerHTML = '<textarea></textarea>';
const paste = document.createElement('button');
paste.id = 'paste';
paste.addEventListener('click', () => {
    events.push('paste');
    // Forge's paste button: the box's text read, its prompt left in it.
    if (pasteRewrites) promptBox.querySelector('textarea').value = promptBox.querySelector('textarea').value.split('\n')[0];
});
let pasteRewrites = false;
document.body.append(promptBox, paste);
// Send pastes through each tab's hidden button, which runs Forge's paste.
// A Civitai image's text is the server's (send.civitai_infotext, send_text_test.py):
// standing in for it, the image's prompts - or those the page renamed a LoRA in.
const sourceText = (tab, { source }) => {
    // A generation's: its own infotext (send.generation_settings).
    if (source.kind === 'generation') return 'a lighthouse at dusk\nSteps: 20';
    const meta = IMAGE.meta || {};
    const prompt = source.prompt ?? meta.prompt ?? '';
    const negative = source.negative_prompt ?? meta.negativePrompt;
    return negative ? `${prompt}\nNegative prompt: ${negative}` : prompt;
};
// What the loader answers: a paste, unless a section says otherwise.
let loaderAnswer = () => ({ pasted: true });
let loaderDelay = 0;                     // the loader's answer, so late
const popupAtAsk = [];
// Whether Send's progress popup was up as a Civitai image's plan was asked,
// a generation's, and as Forge's UI preset was switched or a checkpoint
// pressed (#505, #493).
const popupAtPlan = [];
const popupAtGenPlan = [];
const popupAtPreset = [];
const popupAtCheckpoint = [];
const loaderAsked = sendLoaders(document, { sourceText, answer: (tab, request) => loaderAnswer(tab, request),
                                            delay: () => loaderDelay,
                                            onAsk: (tab, request) => {
    // Whether Send's progress popup was up as each was asked (#493).
    popupAtAsk.push({ canvas: request.canvas, popup: Boolean(document.querySelector('.mm-progress')) });
    // A Civitai image's Send hands the loader its source, which the server pastes (#302).
    if (request.paste !== undefined || request.source !== undefined) events.push(tab === 'txt2img' ? 'paste' : 'paste:img2img');
} });
// Forge Neo's from 30 October takes a list of modules second, and refuses the change without one (#430).
const checkpointModules = [];
window.selectCheckpoint = globalThis.selectCheckpoint = (name, modules) => {
    events.push(`checkpoint:${name}`);
    popupAtCheckpoint.push(Boolean(document.querySelector('.mm-progress')));
    checkpointModules.push(modules);
    neoBox?.checkpoint?.({}, name);
};
// Each call's list since `from`: an earlier Send's cannot stand in for this one's.
const modulesSince = (from) => checkpointModules.slice(from).map((m) => [Array.isArray(m), m?.length]);
Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });   // the send saves it
Object.defineProperty(document.documentElement, 'scrollTop', { value: 0, configurable: true });

// ------------------------------------------------------------- the server
const MODEL = {
    id: 5001, model_id: 4001, name: 'A Model', display_name: 'A Model', version_name: 'v1',
    base_model: 'Flux.1 D', model_type: 'Checkpoint', file_path: 'C:/models/flux.safetensors',
    file_name: 'flux.safetensors', file_size: 1, nsfw_level: 1, has_civitai_data: true,
    local_version_count: 1, trained_words: [], tags: [],
};
const IMAGE = { id: 1, url: 'https://example.invalid/1.jpeg', browsingLevel: 1,
    meta: { prompt: 'a lighthouse at dusk', steps: 20, sampler: 'Euler', cfgScale: 3.5,
            seed: 1, Size: '1024x1024' } };
let plan = null;
const planAsked = [];
let generationPlan = null;               // a generation of your own's send plan
// What Forge's setting holds, asked after the modules are set: as a rule what
// the control shows. A section that wants Forge to disagree sets it.
let forgeHolds = () => selected();
// A Gradio call's own wait and outcome, by its event (fn_index), where a section sets one.
const eventDelay = {};
const eventFails = new Set();
let letGo = null;                        // ends a call whose delay is null
let filesDelay = 0;                      // the answer about an image's files, so late
let questionDelay = 0;                   // what Forge holds, so late
globalThis.fetch = withGalleryPages(async (url, init) => {
    const href = String(url);
    if (href.includes('/run/')) {
        let fn;
        try { fn = JSON.parse(init?.body ?? '{}').fn_index; } catch (e) { fn = undefined; }
        if (fn === 902) await new Promise((r) => { besideOpen.push(r); });
        if (fn === 900 && neoBox) {
            const box = neoBox;
            const fails = box.fails > 0 && box.fails-- > 0;
            await (box.delay === null ? new Promise((r) => { box.release = r; }) : new Promise((r) => setTimeout(r, box.delay)));
            return { ok: !fails, json: async () => ({ data: [] }) };
        }
        const wait = eventDelay[fn] ?? forgeDelay;
        await (eventDelay[fn] === null ? new Promise((r) => { letGo = r; }) : new Promise((r) => setTimeout(r, wait)));
        return { ok: !eventFails.has(fn), json: async () => ({ data: [] }) };
    }
    if (filesDelay && href.includes('/model-manager/image-resources')) await new Promise((r) => setTimeout(r, filesDelay));
    if (href.includes('/model-manager/forge-modules/current')) {
        if (questionDelay) await new Promise((r) => setTimeout(r, questionDelay));
        return { ok: true, json: async () => ({ success: true, modules: [...forgeHolds()].sort() }) };
    }
    if (href.includes('/model-manager/send/plan') && href.includes('text=1')) {
        return { ok: true, json: async () => ({ success: true, text: 'as the server built it\nSteps: 20',
                                                 scheduler: 'Simple', hires: false }) };
    }
    // A generation's plan, on Send's one route (#302).
    if (href.includes('/model-manager/send/plan') && href.includes('kind=generation')) {
        popupAtGenPlan.push(Boolean(document.querySelector('.mm-progress')));
        return { ok: true, json: async () => generationPlan };
    }
    if (href.includes('/model-manager/send/plan')) {
        planAsked.push(new URL(href, 'http://webui').searchParams);
        popupAtPlan.push(Boolean(document.querySelector('.mm-progress')));
        if (plan === 'fail') throw new Error('server down');
        return { ok: true, json: async () => plan };
    }
    if (href.includes('/model-manager/ui-options')) {
        // The family names, as ui-options hands the server's one table (#377): the chips' "made for SDXL".
        return { ok: true, json: async () => ({ success: true, samplers: ['Euler'],
            schedulers: ['Simple'], has_api_key: true, image_browsing: 'continuous',
            family_names: { sd: 'SD 1.x', sd2: 'SD 2.x', xl: 'SDXL', flux: 'Flux.1 / Chroma' } }) };
    }
    if (href.includes('/models/details')) {
        return { ok: true, json: async () => ({ success: true, model: { ...MODEL, images: [IMAGE],
            images_state: { version_id: 5001, total_count: 1, hidden_nsfw: 0, hidden_promptless: 0 } } }) };
    }
    if (href.includes('/models/versions')) {
        return { ok: true, json: async () => ({ success: true, versions: [MODEL] }) };
    }
    if (href.includes('/model-manager/models')) {
        return { ok: true, json: async () => ({ success: true, total: 1, page: 1, page_size: 20,
            models: [MODEL] }) };
    }
    return { ok: true, json: async () => ({ success: true }) };
});

await startTab('modelManager');
// The last send's work after its paste, as the tab's copy of send.mjs keeps it.
const { sendInfotext, loadTask, gallerySendLine, whenSendSettled } = await sharedModule('send.mjs');
document.dispatchEvent(new window.Event('DOMContentLoaded'));
document.getElementById('mm_load_btn').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the grid', () => document.querySelectorAll('#mm_grid .model-card').length > 0);
await act('modelManager.selectModel', { index: 0 });
await waitFor('the gallery', () => document.querySelectorAll('#mm_images .mm-image-card').length > 0);

async function send() {
    events.length = 0;
    planAsked.length = 0;
    await act('modelManager.sendImage', { index: 0 });
    await whenSendSettled();                        // the modules go in after the paste
}

// ------------------------------------------------------ a Flux checkpoint
plan = { success: true, preset: 'flux', manage_modules: true, source: 'file',
         select: ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors'], missing: [] };
const plansFrom505 = popupAtPlan.length;
const presetsFrom505 = popupAtPreset.length;
const asksFrom505 = popupAtAsk.length;
await send();
check('the plan is asked for by the checkpoint\'s own file',
      [planAsked[0]?.get('file_path'), planAsked[0]?.get('base_model')],
      ['C:/models/flux.safetensors', 'Flux.1 D']);
// (No checkpoint is set here: the harness has no checkpoint list to find it in.)
check('Forge\'s preset is switched before anything of the image is pasted',
      events.filter((e) => /^(preset|checkpoint|paste)/.test(e)).map((e) => e.split(':')[0])
          .filter((e) => e !== 'checkpoint'), ['preset', 'paste']);
check('to the model\'s', events[0], 'preset:flux');
// The progress popup over the plan alone (#505): a stored image's Send
// showed nothing while it waited; closed before Forge's UI preset is switched
// and the loader asked, as under it Gradio's lists cannot open (#493).
check('505. a gallery image\'s Send: the progress popup up as the plan is asked',
      popupAtPlan.slice(plansFrom505), [true]);
check('    and none as Forge\'s UI preset is switched or the loader asked',
      [popupAtPreset.slice(presetsFrom505), popupAtAsk.slice(asksFrom505).map((a) => a.popup)], [[false], [false]]);
check('and the modules it needs are selected, in place of the leftover VAE',
      selected(), ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors']);
check('nothing is missing, so nothing is said', document.querySelector('.mm-notice'), null);

// A preset already right is not switched again.
await send();
check('a preset already right is left alone', events.filter((e) => e.startsWith('preset')), []);

// The scheduler is the loader's for a Civitai image (#302): set in the
// paste's own event, the image's or Automatic (send_text_test.py). The page
// chooses none, and asks the loader with the image as its source.
const sourceAsked = () => [...loaderAsked].reverse().find((r) => r.source !== undefined)?.source;
check('a Civitai image\'s scheduler is the loader\'s: the page chooses none, and hands it the image',
      [commits.txt2img_scheduler, sourceAsked()?.kind, sourceAsked()?.image], [undefined, 'civitai', IMAGE.id]);

// Forge's paste function not found: the loader answers the server's text,
// scheduler and Hires fix, and the page presses Forge's own paste button and
// sets the rest, as it did. The loader not built: the page asks for them.
const box = () => promptBox.querySelector('textarea');
pasteRewrites = true;
for (const [label, answer] of [
    ['Forge\'s paste not found: the loader\'s text', { no_paste: true, text: 'as the server built it\nSteps: 20',
                                                        scheduler: 'Simple', hires: false }],
    ['the loader not built: the text asked of the plan\'s route', { no_loader: true }]]) {
    loaderAnswer = (tab, request) => (request.source ? answer : { pasted: true });
    delete commits.txt2img_scheduler;
    box().value = '';
    events.length = 0;
    await send();
    check(`${label}, through Forge's paste button, and the scheduler set after it`,
          [events.includes('paste'), box().value, commits.txt2img_scheduler], [true, 'as the server built it', 'Simple']);
}
// The person's stand-ins in that text (#507) are said there too, by the loader's answer.
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
loaderAnswer = (tab, request) => (request.source ? { no_paste: true, text: 'as the server built it\nSteps: 20', scheduler: 'Simple', hires: false,
                                                     stand_ins: [{ name: 'DPM2 a', kind: 'sampler', as: 'Euler a' }] } : { pasted: true });
await send();
check('23. a stand-in, through Forge\'s paste button',
      [...document.querySelectorAll('.mm-notice')].map((n) => n.textContent).filter((t) => t.includes('DPM2 a')),
      ['DPM2 a (sampler) is sent as Euler a, as your settings say.']);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
loaderAnswer = () => ({ pasted: true });
pasteRewrites = false;

// ---------------------------------------------- a module not installed
plan = { ...plan, preset: 'qwen', select: ['ae.safetensors'], missing: ['qwen25_7b'] };
await send();
check('what nothing installed is, is said, by name',
      document.querySelector('.mm-notice')?.textContent.includes('Qwen2.5-VL 7B'), true);
check('while what is installed is still selected', selected(), ['ae.safetensors']);

// -------------------------------- a file the settings name, not installed
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
plan = { ...plan, not_found: ['qwen_2.5_vl_7b_q4.gguf'] };
await send();
const notices = Array.from(document.querySelectorAll('.mm-notice')).map((n) => n.textContent);
check('a file the settings name that Forge does not list is said, by name, in the same notice',
      [notices.length, notices[0]?.includes('Qwen2.5-VL 7B'),
       notices[0]?.includes('qwen_2.5_vl_7b_q4.gguf'),
       notices[0]?.includes("The settings (\u2699 at the top right of the tab, in Send's text encoders and VAE)")],
      [1, true, true, true]);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

// ------------------------------------ a checkpoint that brings its own
// An all-in-one checkpoint carries its text encoders and VAE, and gets none
// selected - Forge uses the checkpoint's. Said, as information: an empty
// "VAE / Text Encoder" read as a send that had failed.
const notices_ = () => Array.from(document.querySelectorAll('.mm-notice'));
plan = { success: true, preset: 'flux', manage_modules: true, source: 'file', select: [], target: [],
         missing: [], bundled: ['clip_l', 't5xxl', 'vae_ae'] };
await send();
check('a checkpoint that brings its own: nothing selected, and a notice saying so, as information',
      [selected(), notices_().map((n) => [n.className, n.textContent])],
      [[], [['mm-notice mm-notice-info', 'This checkpoint brings its own CLIP-L, T5-XXL and Flux VAE (ae): '
             + 'nothing is selected in "VAE / Text Encoder", and Forge uses the checkpoint\'s.']]]);
notices_().forEach((n) => n.remove());
plan = { ...plan, bundled: ['clip_l', 't5xxl'], select: [], target: [], missing: ['vae_ae'] };
await send();
check('with a problem too, one notice says both - the problem first',
      notices_().map((n) => [n.className, n.textContent]),
      [['mm-notice', 'This flux model also needs Flux VAE (ae), which is not installed. Add it to Forge\'s VAE '
        + 'or text_encoder folder, or select it in "VAE / Text Encoder". This checkpoint brings its own CLIP-L '
        + 'and T5-XXL: nothing is selected in "VAE / Text Encoder", and Forge uses the checkpoint\'s.']]);
notices_().forEach((n) => n.remove());

// ---------------------------------------------------------- an SDXL model
plan = { success: true, preset: 'xl', manage_modules: false, select: [], missing: [], target: [] };
await send();
check('an SDXL model switches the preset too', events[0], 'preset:xl');
check('and keeps the image\'s own VAE, as before - none named, none selected', selected(), []);

// ------------------------------------------- only what differs is changed
// Send makes the control hold exactly what the image needs, changing only
// what differs: each change is a request of Forge's, and after the old
// clear-and-reselect Neo sometimes loaded a model without its VAE.
const changes = () => events.filter((e) => e.startsWith('module'));
IMAGE.meta.VAE = 'sdxl_vae';
plan = { ...plan, target: ['sdxl_vae.safetensors'] };
await send();
// The VAEs an image names are read by the server, from its stored record
// (send.named_modules, #302): the plan is asked with the image, not them.
check('the plan is asked with the image, for the server to read the VAEs it names',
      [planAsked[0]?.get('kind'), planAsked[0]?.get('image'), planAsked[0]?.getAll('module')],
      ['civitai', String(IMAGE.id), []]);
check('and the file it found is selected, in one change', [selected(), changes()],
      [['sdxl_vae.safetensors'], ['module+:sdxl_vae.safetensors']]);
await send();
check('a second image needing the same leaves the control untouched', changes(), []);

// Forge writes the modules it had selected as Module 1, Module 2 (#204); an
// image naming its VAE only so - 4,277 stored ones - is sent with it too,
// every one in order.
delete IMAGE.meta.VAE;
Object.assign(IMAGE.meta, { 'Module 2': 'clipG_ill', 'Module 1': 'sdxl_vae' });
await send();
check('an image naming its modules as Module N: the plan is asked with the image alone',
      [planAsked[0]?.get('image'), planAsked[0]?.getAll('module')], [String(IMAGE.id), []]);
plan = { ...plan, modules_not_found: ['clipG_ill'] };
await send();
check('one Forge does not list is said', notices_().map((n) => n.textContent).pop(),
      'This image was made with clipG_ill, which Forge does not list, so it is not selected.');
notices_().forEach((n) => n.remove());
delete IMAGE.meta['Module 1'];
delete IMAGE.meta['Module 2'];
plan = { ...plan, modules_not_found: [] };
IMAGE.meta.VAE = 'sdxl_vae';

// A VAE of another family the plan left out is said with its kind (#303).
plan = { ...plan, modules_unfit: [{ name: 'ae.safetensors', kind: 'vae_ae' }] };
await send();
check('a VAE this model cannot use is said, with its kind', notices_().map((n) => n.textContent).pop(),
      'This image names ae.safetensors, a Flux VAE (ae), which this model cannot use, so it is not selected.');
notices_().forEach((n) => n.remove());
plan = { ...plan, modules_unfit: [{ name: 'ae.safetensors', kind: 'vae_ae' }, { name: 'wan_2.1_vae.safetensors', kind: 'vae_wan21' }] };
await send();
check('two, each with its kind', notices_().map((n) => n.textContent).pop(),
      'This image names ae.safetensors, a Flux VAE (ae), and wan_2.1_vae.safetensors, a Qwen-Image / Wan VAE, '
      + 'which this model cannot use, so they are not selected.');
notices_().forEach((n) => n.remove());
plan = { ...plan, modules_unfit: [] };

plan = { success: true, preset: 'flux', manage_modules: true, source: 'file',
         select: ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors'],
         target: ['clip_l.safetensors', 't5xxl_fp16.safetensors', 'ae.safetensors'], missing: [] };
await send();
check('a model needing others takes out only what it does not need, and adds only what is missing',
      changes().sort(), ['module+:ae.safetensors', 'module+:clip_l.safetensors',
                         'module+:t5xxl_fp16.safetensors', 'module-:sdxl_vae.safetensors']);
plan = { ...plan, target: ['clip_l.safetensors', 't5xxl_fp16.safetensors'] };
await send();
check('and one needing one fewer takes that one out, and nothing else', changes(), ['module-:ae.safetensors']);
check('Forge holding what was sent, nothing is said', document.querySelector('.mm-notice'), null);

// Forge's setting is what it loads, whatever the control shows. When the two
// disagree after a send, that is said - only said, for now.
forgeHolds = () => ['clip_l.safetensors'];
await send();
const disagreed = document.querySelector('.mm-notice')?.textContent || '';
check('when Forge does not hold what the control shows, it is said, with what each is',
      [disagreed.startsWith('Forge did not take the VAE / Text Encoder change'),
       disagreed.includes('it holds clip_l.safetensors'),
       disagreed.includes('needs clip_l.safetensors, t5xxl_fp16.safetensors')], [true, true, true]);
forgeHolds = () => selected();
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
delete IMAGE.meta.VAE;

// ------------------------------------------- one change open at a time (#3)
// Each change of Neo's control is a request of Forge's carrying the whole
// selection, and its trigger mode is `once`: while one is open, Gradio's page
// drops the next. On a slow WebUI a Send of three changes made one request,
// and Forge kept the list after the first. So each waits for the answer to
// the one before.
const CLIP = 'clip_l.safetensors';
const T5 = 't5xxl_fp16.safetensors';
const AE = 'ae.safetensors';
const BOX_EVENT = 900;
const boxConfig = { components: [{ id: 77, props: { elem_id: 'setting_sd_modules' } }],
                    dependencies: [{ id: BOX_EVENT, targets: [[77, 'input']], backend_fn: true }] };
/** Press `label` in the control's list, as a person does. */
function choose(label) {
    const input = modules.querySelector('input');
    input.value = '';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    modules.querySelector(`[aria-label="${label}"]`).dispatchEvent(new window.Event('mousedown', { bubbles: true }));
}
/** The control showing `labels`, and Forge holding them: Neo's from here. */
function boxOf(labels, { config = boxConfig } = {}) {
    neoBox = null;
    modules.querySelectorAll('.token-remove').forEach((x) => x.click());
    labels.forEach(choose);
    neoBox = { holds: [...labels], open: false, pending: false, sent: [], delay: 60, fails: 0, release: null };
    forgeHolds = () => neoBox.holds;
    if (config) window.gradio_config = config; else delete window.gradio_config;
    document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
}
const needing = (target) => {
    plan = { success: true, preset: 'flux', manage_modules: true, source: 'file', select: target, target, missing: [] };
};
const said = () => Array.from(document.querySelectorAll('.mm-notice')).map((n) => n.textContent)
    .filter((t) => t.startsWith('Forge did not take'));
const logged = [];
const realLog = console.log;
const realWarn = console.warn;
console.log = (...args) => { logged.push(args.join(' ')); realLog(...args); };
console.warn = (...args) => { logged.push(args.join(' ')); realWarn(...args); };
const generationSend = () => sendInfotext({ infotext: 'a lighthouse at dusk\nSteps: 20', mode: 'txt2img', meta: {},
                                            generationId: 41 });
const gallerySend = () => act('modelManager.sendImage', { index: 0 });
const unfinished = () => Array.from(document.querySelectorAll('.mm-notice')).map((n) => n.textContent)
    .filter((t) => t.startsWith('An earlier Send\'s VAE / Text Encoder changes were not finished: Forge holds ')).length;
const replayedSend = () => {
    loaderAnswer = (tab, request) => (request.source?.kind === 'generation' ? { replayed: true, pasted: true } : { pasted: true });
    return generationSend();
};
let running;
let patching;
let logsFrom;

if (inPart('waits')) {
boxOf([CLIP, T5, AE]);
needing([]);
await send();
check('3 a: three files taken out, answers slow: Forge hears of every one', [neoBox.holds, neoBox.sent, said()],
      [[], [[T5, AE], [AE], []], []]);

// The box's own calls alone are waited for: another's, open all the while, is not.
boxOf([CLIP, T5, AE]);
globalThis.fetch('/run/predict', { method: 'POST', body: JSON.stringify({ fn_index: 902 }) });
neoBox.beside = true;
needing([]);
await send();
check('and with another event\'s calls open, they are not waited for',
      [neoBox.holds, neoBox.sent.length, logged.some((l) => l.includes('did not answer in time'))], [[], 3, false]);
besideOpen.splice(0).forEach((release) => release());

boxOf([CLIP]);
needing([AE]);
await send();
check('3 b: one out and one in, answers slow: Forge holds the new one', [neoBox.holds, neoBox.sent, said()],
      [[AE], [[], [AE]], []]);

boxOf([CLIP, T5]);
needing([]);
modules.querySelector('.token-remove').click();          // the person's own, CLIP out: open as Send starts
await send();
check('3 c: a change of the person\'s own still open: Send\'s is not dropped',
      [neoBox.holds, neoBox.sent, said()], [[], [[T5], []], []]);
// Whenever its answer comes: Gradio takes it up a moment after.
let ended = 0;
for (let i = 0; i < 8; i++) {
    boxOf([CLIP, T5]);
    neoBox.delay = 20 + i;
    needing([]);
    modules.querySelector('.token-remove').click();
    await send();
    if (!neoBox.holds.length) ended++;
}
check('and so at whatever moment it is answered', ended, 8);

// Again and again: one the person makes as each of Send's is answered.
const takeOut = (label) => Array.from(modules.querySelectorAll('.token'))
    .find((t) => t.textContent.startsWith(label))?.querySelector('.token-remove').click();
const handOn = (label) => () => {
    neoBox.now = true;
    takeOut(label);
    neoBox.now = false;
};
const dropped = (from) => logged.slice(from).filter((l) => l.includes('a change made no request of Forge')).length;
logsFrom = logged.length;
boxOf([CLIP, T5, AE, 'sdxl_vae.safetensors']);
needing([]);
neoBox.hand = handOn('sdxl_vae.safetensors');
await send();
check('3 c2: one made as Send\'s is answered, taking out: none is dropped', [neoBox.holds, dropped(logsFrom), said()], [[], 0, []]);
logsFrom = logged.length;
boxOf(['sdxl_vae.safetensors']);
needing([CLIP, T5, AE, 'sdxl_vae.safetensors']);
const asListOpens = () => {            // the person's change in the frame Send opens the list for its second file
    if (neoBox.sent.length !== 1) return;
    modules.querySelector('input').removeEventListener('input', asListOpens);
    handOn('sdxl_vae.safetensors')();
};
modules.querySelector('input').addEventListener('input', asListOpens);
await send();
check('and putting in', [[...neoBox.holds].sort(), dropped(logsFrom)], [[AE, CLIP, T5], 0]);

// The person's hand on the box while Send waits: what Send was to take out or
// put in is already so, and is left.
boxOf([CLIP, T5, AE]);
needing([CLIP]);
running = act('modelManager.sendImage', { index: 0 });
await waitFor('its first change', () => neoBox.sent.length === 1);
logsFrom = logged.length;
Array.from(modules.querySelectorAll('.token')).find((t) => t.textContent.startsWith(AE))?.querySelector('.token-remove').click();     // already out where nothing waits
await running;
await whenSendSettled();
check('a file the person takes out meanwhile: not the whole box cleared for it',
      [selected(), logged.slice(logsFrom).some((l) => l.includes('clearing the lot'))], [[CLIP], false]);
boxOf([CLIP]);
needing([T5, AE]);
running = act('modelManager.sendImage', { index: 0 });
await waitFor('its first change', () => neoBox.sent.length === 1);
neoBox.toggles = true;
choose(AE);
await running;
await whenSendSettled();
check('a file the person puts in meanwhile: not pressed, and so taken out, again', selected().sort(), [AE, T5]);

boxOf([CLIP, T5, AE]);
neoBox.fails = 1;
needing([AE]);
await send();
check('3 d: an answer that fails: the next change goes', [neoBox.holds, selected(), said()], [[AE], [AE], []]);
needing([]);
await send();
check('and the box still takes changes after', [neoBox.holds, said()], [[], []]);

// Never answered: no change after the limit, the control part done and said.
boxOf([CLIP, T5]);
neoBox.delay = null;
needing([]);
await send();
check('3 e: an answer that never comes: no more changes after the limit, and the notice',
      [selected(), neoBox.sent, said().length, logged.some((l) => l.includes('did not answer in time'))],
      [[T5], [[T5]], 1, true]);
neoBox.delay = 60;
neoBox.release?.();       // none where the change before it was dropped: the check above says so
await waitFor('its answer', () => !neoBox.open);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
await send();
check('once it has come, the next Send finishes', [selected(), neoBox.holds, said()], [[], [], []]);
boxOf([CLIP, T5]);
Object.assign(neoBox, { delay: null, fails: 1 });
await send();
neoBox.delay = 60;
neoBox.release?.();
await waitFor('its answer', () => !neoBox.open);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
await send();
check('and once it has failed, too', [selected(), neoBox.holds, said()], [[], [], []]);

// The limit is the whole patch's, and holds where the open call is another's press.
boxOf([CLIP, T5, AE]);
neoBox.delay = 350;
logsFrom = logged.length;
await send();
check('the limit is for the whole patch: three slow answers are more than it',
      logged.slice(logsFrom).some((l) => l.includes('did not answer in time')), true);
await waitFor('the last answer', () => !neoBox.open);
boxOf([CLIP, T5]);
neoBox.delay = null;
modules.querySelector('.token-remove').click();
await waitFor('the person\'s change', () => neoBox.open);
logsFrom = logged.length;
await send();
check('a call that hangs as Send starts: nothing is pressed, and it ends at the limit',
      [neoBox.sent.length, selected(), logged.slice(logsFrom).some((l) => l.includes('did not answer in time'))],
      [1, [T5], true]);
neoBox.release?.();

}

if (inPart('sends')) {
// Two Sends: the older stops at its next wait, whichever the newer is.
const pairs = {
                'a generation\'s replayed, then a gallery\'s': [replayedSend, gallerySend],
                'a gallery\'s, then a generation\'s': [gallerySend, generationSend],
                'a generation\'s, then a gallery\'s': [generationSend, gallerySend],
                'a gallery\'s, then a task\'s Load to UI': [gallerySend, () => loadTask(7)],
                'a task\'s Load to UI, then a gallery\'s': [() => loadTask(7), gallerySend] };
loaderAnswer = () => ({ error: 'no' });
needing([]);
await gallerySend();                     // an earlier failure: no concern of the Sends after it
await whenSendSettled();
for (const [what, [first, second]] of Object.entries(pairs)) {
    loaderAnswer = () => ({ pasted: true });
    boxOf([CLIP, T5, AE]);
    neoBox.delay = 150;
    needing([CLIP]);
    generationPlan = plan;
    running = first();
    await waitFor('the first change', () => neoBox.sent.length === 1);
    needing([CLIP, T5, AE]);
    generationPlan = plan;
    events.length = 0;
    const from = logged.length;
    const answered = second();
    await Promise.all([running, answered]);
    await whenSendSettled();
    await waitFor('both done', () => !neoBox.open);
    await new Promise((r) => setTimeout(r, 150));
    check(`3 f: two Sends, ${what}: the box ends as the second needs, the first changing no more`,
          [selected().sort(), [...neoBox.holds].sort(), events.filter((e) => e.startsWith('module-')), said(), unfinished(),
           logged.slice(from).some((l) => l.includes('left to a newer Send'))],
          [[AE, CLIP, T5], [AE, CLIP, T5], [], [], 0, true]);
}
generationPlan = null;
loaderAnswer = () => ({ pasted: true });

// The newer takes its turn before its UI preset, which may be slow to change:
// the older's files are not saved as that preset's.
boxOf([CLIP, T5, AE]);
needing([CLIP]);
running = gallerySend();
await waitFor('the first change', () => neoBox.sent.length === 1);
plan = { ...plan, preset: 'qwen', select: [CLIP, T5, AE], target: [CLIP, T5, AE] };
eventDelay[950] = 300;
let switched = 0;
forgeAnswersPreset = () => { globalThis.fetch('/run/predict', { method: 'POST', body: JSON.stringify({ fn_index: 950 }) })
    .then(() => { switched = neoBox.sent.length; }); };
await Promise.all([running, gallerySend()]);
await whenSendSettled();
check('3 l: the newer\'s preset slow to change: the older makes no change under it',
      [switched, [...neoBox.holds].sort(), unfinished()], [1, [AE, CLIP, T5], 0]);
loaderAnswer = () => ({ error: 'no' });
plan = { ...plan, preset: null };
await gallerySend();
await whenSendSettled();
await new Promise((r) => setTimeout(r, 260));
loaderAnswer = () => ({ pasted: true });
check('and a Send that fails after says nothing of the older: the newer set the box', unfinished(), 0);
forgeAnswersPreset = null;
delete eventDelay[950];
preset.querySelector('input').value = 'flux';

// And only past its own stops: one that stops leaves the older to finish.
boxOf([CLIP, T5, AE]);
needing([CLIP]);
running = gallerySend();
await waitFor('the first change', () => neoBox.sent.length === 1);
plan = { ...plan, checkpoint_problem: { own: true, reason: 'missing', name: 'gone' } };
await Promise.all([running, gallerySend()]);
await whenSendSettled();
await waitFor('the first done', () => neoBox.sent.length === 2 && !neoBox.open);
check('3 m: a second Send that stops leaves the first to finish', [selected(), neoBox.holds], [[CLIP], [CLIP]]);

// One that takes its turn and then fails sets nothing, so what the older left
// undone is said - whichever comes last, its stop or the failure.
const failing = {
    'its prompt box gone, before the older stops': async () => {
        promptBox.id = 'gone';
        await gallerySend();
        promptBox.id = 'txt2img_prompt';
    },
    'its paste refused, after': async () => {
        loaderAnswer = () => ({ error: 'no' });
        plan = { ...plan, preset: 'qwen' };                 // slow to change: the older has stopped by then
        eventDelay[950] = 300;
        forgeAnswersPreset = () => {
            globalThis.fetch('/run/predict', { method: 'POST', body: JSON.stringify({ fn_index: 950 }) });
        };
        await gallerySend();
        forgeAnswersPreset = null;
        delete eventDelay[950];
        preset.querySelector('input').value = 'flux';
    },
    'a generation\'s refused': async () => {
        generationPlan = plan;
        loaderAnswer = () => ({ error: 'no' });
        await generationSend();
        await whenSendSettled();
    },
    'an error thrown before its paste': async () => {
        const select = window.selectCheckpoint;
        plan = { ...plan, checkpoint: 'x.safetensors' };
        window.selectCheckpoint = globalThis.selectCheckpoint = () => { throw new Error('gone'); };
        await gallerySend();
        window.selectCheckpoint = globalThis.selectCheckpoint = select;
    },
    'a Load to UI\'s refused': async () => {
        loaderAnswer = () => ({ error: 'no' });
        await loadTask(7);
    },
};
for (const [what, second] of Object.entries(failing)) {
    boxOf([CLIP, T5, AE]);
    neoBox.delay = 100;
    needing([]);
    running = gallerySend();
    await waitFor('the first change', () => neoBox.sent.length === 1);
    await second();
    await running;
    await whenSendSettled();
    await waitFor('the box', () => !neoBox.open);
    await new Promise((r) => setTimeout(r, 330));           // the owed check's own time
    loaderAnswer = () => ({ pasted: true });
    check(`3 n: the newer Send failing, ${what}: the older's unfinished changes are said, once`,
          [selected().length, unfinished()], [2, 1]);
}
check('and what Forge holds and the image needs is said',
      Array.from(document.querySelectorAll('.mm-notice')).some((n) => n.textContent
          === `An earlier Send's VAE / Text Encoder changes were not finished: Forge holds ${AE}, ${T5}, where the image needs `
              + 'nothing. Check "VAE / Text Encoder" before generating.'), true);
loaderAnswer = () => ({ error: 'no' });
await gallerySend();
await whenSendSettled();
await new Promise((r) => setTimeout(r, 260));
check('and not again at the next that fails', unfinished(), 1);
loaderAnswer = () => ({ pasted: true });
boxOf([CLIP]);
needing([]);
running = gallerySend();
await waitFor('its one change', () => neoBox.sent.length === 1);
loaderAnswer = () => ({ error: 'no' });
await gallerySend();
await running;
await whenSendSettled();
await waitFor('the box', () => !neoBox.open);
await new Promise((r) => setTimeout(r, 260));
loaderAnswer = () => ({ pasted: true });
check('nor where the older had made its last change', [selected(), unfinished()], [[], 0]);
// The older past its limit as the newer fails, and three Sends whose newest
// fails first: said all the same.
boxOf([CLIP, T5]);
needing([]);
neoBox.delay = null;
running = gallerySend();
await waitFor('its first change', () => neoBox.sent.length === 1);
loaderAnswer = () => ({ error: 'no' });
await gallerySend();
await running;
await waitFor('the notice', () => unfinished() === 1);
check('3 o: the older past its limit, the newer failing: said', [selected(), unfinished(), said().length], [[T5], 1, 0]);
neoBox.delay = 60;
neoBox.release?.();
await waitFor('its answer', () => !neoBox.open);
loaderAnswer = () => ({ pasted: true });
boxOf([CLIP, T5, AE]);
needing([]);
neoBox.delay = 600;
running = gallerySend();
await waitFor('its first change', () => neoBox.sent.length === 1);
loaderAnswer = () => ({ error: 'no' });
plan = { ...plan, preset: 'qwen' };
window.gradio_config = { components: [...boxConfig.components, { id: 11, props: { elem_id: 'forge_ui_preset' } }],
                         dependencies: [...boxConfig.dependencies, { id: 950, targets: [[11, 'change']], backend_fn: true }] };
eventDelay[950] = 250;
forgeAnswersPreset = () => { globalThis.fetch('/run/predict', { method: 'POST', body: JSON.stringify({ fn_index: 950 }) }); };
const middle = gallerySend();
await new Promise((r) => setTimeout(r, 60));
forgeAnswersPreset = null;
plan = { ...plan, preset: null };
await gallerySend();
await Promise.all([running, middle]);
await waitFor('the notice', () => unfinished() >= 1);
await new Promise((r) => setTimeout(r, 260));
delete eventDelay[950];
preset.querySelector('input').value = 'flux';
loaderAnswer = () => ({ pasted: true });
check('and three Sends, the two newer failing, the newest first: said, once', unfinished(), 1);
boxOf([CLIP, T5, AE]);
needing([]);
neoBox.delay = 150;
running = gallerySend();
await waitFor('its first change', () => neoBox.sent.length === 1);
generationPlan = plan;
loaderDelay = 700;                       // its paste answered late, so it comes to the box late
let askedFrom = loaderAsked.length;
const late = generationSend();
await waitFor('its paste', () => loaderAsked.length > askedFrom);
loaderDelay = 0;
logsFrom = logged.length;
loaderAnswer = () => ({ error: 'no' });
await gallerySend();
loaderAnswer = () => ({ pasted: true });
await Promise.all([running, late]);
await whenSendSettled();
await waitFor('both of them stopped', () => logged.slice(logsFrom).filter((l) => l.includes('left to a newer Send')).length === 2);
await new Promise((r) => setTimeout(r, 330));
check('and two older ones, the second coming to the box after: said once', unfinished(), 1);
generationPlan = null;

// The owed check on its way as another Send starts, which lands: left to it.
boxOf([CLIP, T5]);
needing([]);
neoBox.delay = 100;
running = gallerySend();
await waitFor('its first change', () => neoBox.sent.length === 1);
loaderAnswer = () => ({ error: 'no' });
await gallerySend();
await running;
await waitFor('the stop', () => !neoBox.open);
await new Promise((r) => setTimeout(r, 60));
loaderAnswer = () => ({ pasted: true });
neoBox.delay = 20;
needing([CLIP, T5, AE]);
await gallerySend();
await whenSendSettled();
await new Promise((r) => setTimeout(r, 260));
check('3 p: an owed check on its way as a Send starts and lands: nothing is said', [[...neoBox.holds].sort(), unfinished()],
      [[AE, CLIP, T5], 0]);

// A checkpoint's "nothing is selected" is not said for a Send that was stopped.
boxOf([CLIP, T5]);
needing([]);
plan = { ...plan, bundled: ['clip_l'] };
running = gallerySend();
await waitFor('its first change', () => neoBox.sent.length === 1);
needing([CLIP, T5]);
await Promise.all([running, gallerySend()]);
await whenSendSettled();
const own = () => Array.from(document.querySelectorAll('.mm-notice')).some((n) => n.textContent.includes('brings its own'));
check('3 q: a stopped Send says nothing of its checkpoint\'s own files', [[...neoBox.holds].sort(), own()], [[CLIP, T5], false]);
needing([]);
plan = { ...plan, bundled: ['clip_l'] };
await send();
check('and one that is not says it', own(), true);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

// An older Send that comes to the box only after a newer has set it leaves
// nothing undone, whatever fails later.
boxOf([CLIP, T5]);
needing([]);
generationPlan = plan;
loaderDelay = 700;
askedFrom = loaderAsked.length;
const slow = generationSend();
await waitFor('its paste', () => loaderAsked.length > askedFrom);
loaderDelay = 0;
needing([CLIP]);
logsFrom = logged.length;
await gallerySend();
await whenSendSettled();
await slow;
await waitFor('the slow one at the box', () => logged.slice(logsFrom).some((l) => l.includes('left to a newer Send')));
await new Promise((r) => setTimeout(r, 60));
check('an older Send that comes to the box late makes no change', [selected(), neoBox.holds, unfinished()], [[CLIP], [CLIP], 0]);
loaderAnswer = () => ({ error: 'no' });
await gallerySend();
await whenSendSettled();
loaderAnswer = () => ({ pasted: true });
await new Promise((r) => setTimeout(r, 260));
check('and one that fails later says nothing of it', unfinished(), 0);

// One whose image's files are looked up slowly, a newer come meanwhile: not
// pasted after it.
for (const [what, older] of Object.entries({ 'a gallery\'s': () => gallerySend(), 'a generation\'s': () => sendInfotext({
    infotext: 'a lighthouse at dusk\nSteps: 20', mode: 'txt2img', meta: { prompt: 'a lighthouse' }, generationId: 41 }) })) {
    boxOf([CLIP]);
    needing([T5]);
    generationPlan = plan;
    filesDelay = 400;
    askedFrom = loaderAsked.length;
    running = older();
    await new Promise((r) => setTimeout(r, 60));
    filesDelay = 0;
    needing([AE]);
    await Promise.all([running, gallerySend()]);
    await whenSendSettled();
    check(`3 r: ${what} whose files are looked up slowly, a newer come: pasted once, the newer's`,
          [loaderAsked.slice(askedFrom).map((r) => r.source?.kind), selected(), neoBox.holds], [['civitai'], [AE], [AE]]);
}
// Several ticked in its Resources dialog: it says it was not sent, so several
// mode is not entered over the newer's image.
boxOf([CLIP]);
needing([T5]);
filesDelay = 400;
running = gallerySendLine({ img: IMAGE, model: MODEL, version: MODEL }).pickSeveral(['x', 'y'], null, {});
await new Promise((r) => setTimeout(r, 60));
filesDelay = 0;
needing([AE]);
await gallerySend();
check('and one of several checkpoints answers that it was not sent', await running, false);
await whenSendSettled();
generationPlan = null;
boxOf([CLIP]);
needing([]);
await gallerySend();
await whenSendSettled();
loaderAnswer = () => ({ error: 'no' });
await gallerySend();
await whenSendSettled();
loaderAnswer = () => ({ pasted: true });
check('and one failing with nothing left undone says nothing of it', [neoBox.holds, unfinished()], [[], 0]);

}

if (inPart('waits')) {
// A file that cannot be taken out alone: the whole control is cleared, and
// that is a change waited for as any other.
boxOf([CLIP, T5]);
const tokenOf = (label) => Array.from(modules.querySelectorAll('.token')).find((t) => t.textContent.startsWith(label));
tokenOf(CLIP).querySelector('.token-remove').remove();
const clearAll = document.createElement('div');
clearAll.className = 'token-remove remove-all';
clearAll.addEventListener('click', () => { modules.querySelectorAll('.token').forEach((t) => t.remove()); boxChanged(); });
modules.appendChild(clearAll);
needing([T5, AE]);
await send();
check('3 g: the whole box cleared, answers slow: Forge holds the new list', [neoBox.holds, neoBox.sent, said()],
      [[T5, AE], [[], [T5], [T5, AE]], []]);
clearAll.remove();

// A change that makes no request is not waited for past modulesStart.
boxOf([CLIP, T5]);
neoBox.mute = 1;
needing([]);
patching = Date.now();
await send();
check('3 h: a change that makes no request: on after modulesStart, the console saying so',
      [neoBox.holds, neoBox.sent, logged.some((l) => l.includes('a change made no request of Forge')),
       Date.now() - patching >= window.mmTiming.modulesStart], [[], [[]], true, true]);

boxOf([CLIP]);
neoBox.delay = 10;
needing([]);
patching = Date.now();
await send();
check('3 i: with nothing open, the first change is not held', [neoBox.holds, Date.now() - patching < window.mmTiming.modulesStart],
      [[], true]);

boxOf([CLIP]);
needing([CLIP]);
patching = Date.now();
await send();
check('3 j: nothing to change: no request and no wait',
      [neoBox.sent, Date.now() - patching < window.mmTiming.modulesStart], [[], true]);

// The original Forge's control has no id Gradio's config could name: the
// changes go as before, one frame apart, its own page keeping the last.
// Its list is closed once, at the end; where the changes are waited for, after each.
// Each close Send asks for: a blur() call, or the blur event it hands the box where it never had the focus (#493) -
// an event a call made is not counted again. Counting until the answer is called.
let blurs = 0;
const countCloses = () => {
    const input = modules.querySelector('input');
    const standInBlur = input.blur;
    let calling = false;
    const counted = () => { if (!calling) blurs++; };
    input.blur = function blur() {
        blurs++;
        calling = true;
        try { return standInBlur.call(this); } finally { calling = false; }
    };
    input.addEventListener('blur', counted);
    return () => {
        input.removeEventListener('blur', counted);
        input.blur = standInBlur;
    };
};
let uncount = countCloses();
boxOf([CLIP, T5, AE], { config: null });
neoBox.once = false;
needing([]);
await send();
check('3 k: no event named: the changes go without waiting for an answer, and the list is closed once',
      [neoBox.sent.map((l) => l.length), neoBox.mostOpen, blurs], [[2, 1, 0], 3, 1]);
blurs = 0;
boxOf([CLIP, T5, AE]);
needing([]);
await send();
check('and where they are waited for, the list is closed as each is', blurs, 4);
blurs = 0;
boxOf([CLIP]);
needing([CLIP, T5]);
neoBox.delay = null;
await send();
check('and where it stops', blurs >= 2, true);
neoBox.release?.();
blurs = 0;
boxOf([CLIP]);
needing([CLIP, 'gone.safetensors', T5]);
await send();
check('and after a file it does not offer', [selected(), blurs], [[CLIP, T5], 3]);
check('which is said', logged.some((l) => l.includes('"gone.safetensors" is not offered by the control')), true);
uncount();
// Forge's list opens on the focus, in a browser; here on the text alone.
let focused = 0;
const realFocus = modules.querySelector('input').focus;
modules.querySelector('input').focus = () => { focused++; };
boxOf([]);
needing([CLIP, T5]);
await send();
check('the box takes the focus for each file put in', [focused, selected()], [2, [CLIP, T5]]);
modules.querySelector('input').focus = realFocus;
// Drawn again as a file is taken out: the next is put in through the input there now.
boxOf([CLIP]);
needing([AE]);
const inputBefore = modules.querySelector('input');
let redrawn = null;
tokenOf(CLIP).querySelector('.token-remove').addEventListener('click', () => {
    redrawn = document.createElement('input');
    redrawn.addEventListener('input', () => inputBefore.dispatchEvent(new window.Event('input', { bubbles: true })));
    inputBefore.replaceWith(redrawn);
});
focused = 0;
inputBefore.focus = () => { focused++; };
await send();
check('and the input drawn again meanwhile is the one used', [focused, selected(), neoBox.holds], [0, [AE], [AE]]);
redrawn.replaceWith(inputBefore);
inputBefore.focus = realFocus;

// ------------------------------------------ a page out of step with Forge (#3)
// A page loaded fresh draws the box empty, over the list it hides as its value:
// with nothing to change no request was made, and Forge kept that list.
const outOfStep = (shown, holds, target = shown) => {
    boxOf(shown);
    neoBox.delay = 20;
    neoBox.holds = holds;
    needing(target);
    generationPlan = plan;
};
for (const [what, sendIt] of Object.entries({ 'a gallery\'s': () => gallerySend(), 'a generation\'s': () => generationSend(),
                                             'a generation\'s replayed': () => replayedSend(),
                                             'a task\'s Load to UI': () => loadTask(7) })) {
    loaderAnswer = () => ({ pasted: true });
    outOfStep([], [AE]);
    neoBox.mute = 1;                     // the box's hidden value already: no request
    await sendIt();
    await whenSendSettled();
    check(`5 a: a fresh page, nothing needed, ${what}: the file Forge holds put in and taken out, and Forge holds none`,
          [neoBox.holds, selected(), neoBox.sent, said()], [[], [], [[]], []]);
}
loaderAnswer = () => ({ pasted: true });

outOfStep([], [T5, AE]);
await send();
check('5 b: Forge holding two: one of them, and Forge holds none', [neoBox.holds, selected(), neoBox.sent, said()],
      [[], [], [[AE], []], []]);
outOfStep([], ['sub.safetensors', T5]);
await send();
check('and one the box does not offer is passed over', [neoBox.holds, selected(), neoBox.sent, said()], [[], [], [[T5], []], []]);

outOfStep([CLIP, T5], [AE]);
await send();
check('5 c: what is needed shown, Forge holding another: its last out and back',
      [neoBox.holds, selected(), neoBox.sent, said()], [[CLIP, T5], [CLIP, T5], [[CLIP], [CLIP, T5]], []]);

outOfStep([T5, CLIP], [CLIP, T5]);
let asks = 0;
forgeHolds = () => { asks++; return neoBox.holds; };
await send();
check('5 d: the same files in any order: nothing changed', [neoBox.sent, asks > 0, said()], [[], true, []]);

outOfStep([], ['sub.safetensors']);
blurs = 0;
uncount = countCloses();
await send();
uncount();
check('5 e: the box offers none of what Forge holds: nothing changed, its list closed, and the notice',
      [neoBox.sent, selected(), blurs, said().length], [[], [], 1, 1]);

outOfStep([CLIP, T5], [AE]);
const offeredAt = MODULE_FILES.indexOf(T5);
MODULE_FILES.splice(offeredAt, 1);
await send();
MODULE_FILES.splice(offeredAt, 0, T5);
check('5 f: what the box shows and no longer offers is not taken out: it could not be put back',
      [neoBox.sent, selected(), said().length], [[], [CLIP, T5], 1]);

outOfStep([CLIP], [AE]);
plan = { ...plan, modules_missing: ['gone.safetensors'] };
forgeHolds = () => { throw new Error('server down'); };
await send();
check('5 g: the question failing: nothing changed, and the rest of the Send goes on',
      [neoBox.sent, selected(), [...document.querySelectorAll('.mm-notice')].some((n) => n.textContent.includes('gone.safetensors'))],
      [[], [CLIP], true]);

outOfStep([CLIP], [AE]);
neoBox.fails = 2;
await send();
check('5 h: Forge taking neither: once only, and the notice', [neoBox.sent, selected(), said().length], [[[], [CLIP]], [CLIP], 1]);

outOfStep([CLIP], [AE]);
neoBox.delay = null;
await send();
check('5 i: no answer: no second change, and the notice', [neoBox.sent, selected(), said().length], [[[]], [], 1]);
neoBox.release?.();
await waitFor('its answer', () => !neoBox.open);

// The person's own change as Forge is asked stays.
outOfStep([], [AE]);
let byHand = () => choose(T5);
forgeHolds = () => { const hand = byHand; byHand = null; hand?.(); return neoBox.holds; };
await send();
check('5 j: a change of the person\'s own meanwhile is left as it is', [selected(), neoBox.sent], [[T5], [[T5]]]);

// One put in and taken out again, its request still open: waited for.
outOfStep([CLIP], [AE]);
byHand = () => { choose(T5); setTimeout(() => tokenOf(T5)?.querySelector('.token-remove').click(), 4); };
forgeHolds = () => { const hand = byHand; byHand = null; hand?.(); return neoBox.holds; };
neoBox.delay = 120;
await send();
check('and its request is waited for before the first change', [neoBox.sent, neoBox.holds, selected()],
      [[[CLIP, T5], [], [CLIP]], [CLIP], [CLIP]]);

// A newer Send as it goes: it takes the box from there.
outOfStep([CLIP], [AE]);
neoBox.delay = 150;
running = gallerySend();
await waitFor('its first change', () => neoBox.sent.length === 1);
needing([T5]);
await Promise.all([running, gallerySend()]);
await whenSendSettled();
check('5 k: a newer Send meanwhile: the box and Forge end as it needs', [selected(), neoBox.holds, said()], [[T5], [T5], []]);

outOfStep([CLIP], [AE]);
delete window.gradio_config;             // the original Forge: no event named
await send();
check('5 l: no event named: nothing is put in or out', [neoBox.sent, selected(), said().length], [[], [CLIP], 1]);

// A Send that changes a file asks nothing before: the check's own question alone.
boxOf([CLIP]);
needing([AE]);
asks = 0;
forgeHolds = () => { asks++; return neoBox.holds; };
await send();
check('5 m: a Send that changes a file: one question, its check\'s', [asks, neoBox.holds], [1, [AE]]);

// The person's pick of the file Send puts in, as its list opens: theirs, not taken out.
outOfStep([], [AE]);
let focuses = 0;
const listInput = modules.querySelector('input');
listInput.focus = () => { if (++focuses === 2) choose(AE); };
await send();
listInput.focus = realFocus;
check('5 n: the person picking the file Send puts in, meanwhile: left in', [selected(), neoBox.holds, neoBox.sent], [[AE], [AE], [[AE]]]);

// The person's own change as the first is answered: theirs, nothing put back over it.
outOfStep([CLIP], [AE]);
neoBox.hand = () => choose(T5);
await send();
check('and one as Send\'s first change is answered: nothing put back over it', [selected(), neoBox.sent], [[T5], [[], [T5]]]);

// A newer Send as the question is out: the older opens no list over the newer's.
outOfStep([], [AE]);
questionDelay = 150;
focuses = 0;
listInput.focus = () => { focuses++; };
logsFrom = logged.length;
running = gallerySend();
await new Promise((r) => setTimeout(r, 40));
needing([T5]);
await Promise.all([running, gallerySend()]);
await whenSendSettled();
questionDelay = 0;
listInput.focus = realFocus;
check('5 o: a newer Send as Forge is asked: the older stops, the newer\'s list its own',
      [focuses, selected(), logged.slice(logsFrom).some((l) => l.includes('left to a newer Send'))], [1, [T5], true]);
generationPlan = null;
}

if (inPart('checkpoint')) {
// ------------------------------------------- the checkpoint's own step (#3)
// Neo's checkpoint change runs a step after it that writes the same list, from
// the control as it stood when the step began: landing after Send's changes,
// it put the old list back, and nothing said so.
const CHECKPOINT_EVENTS = [{ id: 960, targets: [[78, 'click']], backend_fn: true },
                           { id: 961, targets: [], backend_fn: true, trigger_after: 960, trigger_only_on_success: true }];
const checkpointConfig = { components: [...boxConfig.components, { id: 78, props: { elem_id: 'change_checkpoint' } }],
                           dependencies: [...boxConfig.dependencies, ...CHECKPOINT_EVENTS] };
const withCheckpoint = (from, target, how) => {
    boxOf(from, { config: checkpointConfig });
    neoBox.delay = 20;
    checkpointOf(neoBox, how);
    needing(target);
    plan = { ...plan, checkpoint: 'flux1.safetensors [aa]' };
    generationPlan = plan;
};
const noRequest = (start) => logged.slice(start).some((l) => l.includes('the step after it, made no request'));
const senders = { 'a gallery\'s': () => gallerySend(), 'a generation\'s': () => generationSend(),
                  'a generation\'s replayed': () => replayedSend(), 'a task\'s Load to UI': () => loadTask(7) };
for (const [what, sendIt] of Object.entries(senders)) {
    loaderAnswer = () => ({ pasted: true });
    withCheckpoint([CLIP], [AE], { step: 250 });
    await sendIt();
    await whenSendSettled();
    await new Promise((r) => setTimeout(r, 300));
    check(`4 a: the step slow, ${what}: Forge ends with what the image needs`, [neoBox.holds, neoBox.steps, said()], [[AE], 1, []]);
}
loaderAnswer = () => ({ pasted: true });
generationPlan = null;

// A second Send while the first's step is open - its own is dropped by Gradio's
// page - waits for the first's.
withCheckpoint([CLIP], [T5], { click: 5, step: 650 });
running = gallerySend();
await waitFor('the first\'s step', () => neoBox.steps === 1);
checkpointOf(neoBox, { click: 80, step: 300 });
needing([AE]);
plan = { ...plan, checkpoint: 'flux1.safetensors [aa]' };
await Promise.all([running, gallerySend()]);
await whenSendSettled();
await new Promise((r) => setTimeout(r, 150));
check('4 b: a second Send while the first\'s step is open waits for it, and its own checkpoint is taken',
      [selected(), neoBox.holds, said(), neoBox.steps], [[AE], [AE], [], 2]);

// A Send replaced as it waits to press its checkpoint leaves it, and its paste,
// to the newer: pasted after it, the prompt would be one image's and the
// checkpoint another's.
for (const [what, older] of Object.entries({ 'a gallery\'s': () => gallerySend(), 'a generation\'s': () => generationSend(),
                                             'a task\'s Load to UI': () => loadTask(7) })) {
    withCheckpoint([CLIP], [T5], {});
    neoBox.stepOpen = true;
    eventDelay[961] = null;                  // open until both have come to it
    const waitedOn = neoBox;
    globalThis.fetch('/run/predict', { method: 'POST', body: JSON.stringify({ fn_index: 961 }) })
        .then(() => { waitedOn.stepOpen = false; });
    await new Promise((r) => setTimeout(r, 20));
    eventDelay[961] = 5;
    events.length = 0;
    const from = loaderAsked.length;
    plan = { ...plan, checkpoint: 'older.safetensors' };
    generationPlan = plan;
    running = older();
    await new Promise((r) => setTimeout(r, 60));
    plan = { ...plan, checkpoint: 'newer.safetensors', select: [AE], target: [AE] };
    const newer = gallerySend();
    await new Promise((r) => setTimeout(r, 150));
    letGo();
    await Promise.all([running, newer]);
    await whenSendSettled();
    await new Promise((r) => setTimeout(r, 100));
    check(`4 b2: ${what} waiting to press its checkpoint, a newer come: its checkpoint and paste are the newer's`,
          [events.filter((e) => e.startsWith('checkpoint:')), neoBox.holds,
           loaderAsked.slice(from).map((r) => r.source?.kind)], [['checkpoint:newer.safetensors'], [AE], ['civitai']]);
}
generationPlan = null;

// One that hangs does not keep a Send from pressing its own, saying so.
withCheckpoint([CLIP], [AE], {});
eventDelay[961] = null;
globalThis.fetch('/run/predict', { method: 'POST', body: JSON.stringify({ fn_index: 961 }) });
const hung = letGo;
eventDelay[961] = 5;
logsFrom = logged.length;
events.length = 0;
await act('modelManager.sendImage', { index: 0 });
check('4 b4: an earlier change that hangs: pressed at the limit, the console saying so',
      [events.filter((e) => e.startsWith('checkpoint:')).length, logged.slice(logsFrom).some((l) => l.includes('still open'))],
      [1, true]);
(letGo ?? hung)();
await whenSendSettled();
letGo = null;

// A card's click the person pressed, still open: it, and the step after it.
for (const own of [null, 'flux1.safetensors [aa]']) {
    withCheckpoint([CLIP], [AE], {});
    plan = { ...plan, checkpoint: own };
    neoBox.checkpoint({ click: null, step: 60 }, 'card.safetensors');
    await new Promise((r) => setTimeout(r, 20));
    const clicked = letGo;
    eventDelay[960] = 5;
    events.length = 0;
    running = send();
    await new Promise((r) => setTimeout(r, 300));
    const meanwhile = [neoBox.sent.length, events.filter((e) => e.startsWith('checkpoint:')).length];
    clicked();
    await running;
    await new Promise((r) => setTimeout(r, 80));
    check(`4 b3: a card's click open as Send starts, ${own ? 'a checkpoint of its own' : 'none of its own'}: it and its step are waited for`,
          [meanwhile, neoBox.holds, neoBox.steps, neoBox.held ?? null, said()],
          [[0, 0], [AE], own ? 2 : 1, own || 'card.safetensors', []]);
}

// The older's UI preset still switching as the newer comes: the newer waits for
// it - its answers bring the preset's own checkpoint and defaults.
const presetConfig = { components: [...checkpointConfig.components, { id: 11, props: { elem_id: 'forge_ui_preset' } }],
                       dependencies: [...checkpointConfig.dependencies, { id: 970, targets: [[11, 'change']], backend_fn: true },
                                      { id: 971, targets: [], backend_fn: true, trigger_after: 970, trigger_only_on_success: true }] };
for (const [what, newerSend, plans, gaps] of [['the same image', () => gallerySend(), {}, [0, 120, 400]], ['another', () => generationSend(), {}, [0, 120, 400]],
                                              ['a Load to UI', () => loadTask(7), {}, [120]],
                                              ['one whose plan names no preset', () => gallerySend(), { preset: null }, [0, 120]],
                                              ['a generation\'s of none', () => generationSend(), { preset: null }, [120]],
                                              ['a Load to UI of none', () => loadTask(7), { preset: null }, [120]]]) {
    for (const gap of gaps) {
        withCheckpoint([CLIP], [AE], {});
        const box = neoBox;
        window.gradio_config = presetConfig;
        preset.querySelector('input').value = 'sd';
        Object.assign(eventDelay, { 970: 300, 971: 150 });
        const post = (fn) => globalThis.fetch('/run/predict', { method: 'POST', body: JSON.stringify({ fn_index: fn }) });
        forgeAnswersPreset = () => post(970).then(() => { events.push('forge:defaults'); return post(971); })
            .then(() => { box.held = 'the preset\'s own'; });
        events.length = 0;
        const from = loaderAsked.length;
        running = gallerySend();
        await new Promise((r) => setTimeout(r, gap));
        plan = { ...plan, checkpoint: 'newer.safetensors', ...plans };
        generationPlan = plan;
        await Promise.all([running, newerSend()]);
        await whenSendSettled();
        await new Promise((r) => setTimeout(r, 60));
        check(`4 b5: ${what} sent ${gap} ms into the older's preset switch: the newer's checkpoint, its paste after the defaults`,
              [box.held, loaderAsked.length - from, events.lastIndexOf('paste') > events.lastIndexOf('forge:defaults'), box.holds],
              ['newer.safetensors', 1, true, [AE]]);
        forgeAnswersPreset = null;
        for (const fn of [970, 971]) delete eventDelay[fn];
    }
}
preset.querySelector('input').value = 'flux';
generationPlan = null;

for (const [what, how, sendIt] of [['no click', { noClick: true }, () => gallerySend()], ['no step', { noStep: true }, () => gallerySend()],
                                   ['no click, a generation\'s', { noClick: true }, () => generationSend()],
                                   ['no click, replayed', { noClick: true }, () => replayedSend()],
                                   ['no click, a Load to UI', { noClick: true }, () => loadTask(7)]]) {
    logsFrom = logged.length;
    loaderAnswer = () => ({ pasted: true });
    withCheckpoint([CLIP], [AE], how);
    await sendIt();
    await whenSendSettled();
    check(`4 c: a press Gradio drops, ${what}: on after modulesStart, the console saying so`,
          [neoBox.holds, noRequest(logsFrom)], [[AE], true]);
}
loaderAnswer = () => ({ pasted: true });
generationPlan = null;

logsFrom = logged.length;
withCheckpoint([CLIP], [AE], { clickFails: true });
patching = Date.now();
await send();
check('4 d: the checkpoint\'s click failing: on at once',
      [neoBox.holds, noRequest(logsFrom), Date.now() - patching < window.mmTiming.modulesStart], [[AE], false, true]);

withCheckpoint([CLIP], [AE], { step: null });
await send();
check('4 e: the step never answering: no change after the limit, and the notice', [neoBox.sent, selected(), said().length],
      [[], [CLIP], 1]);
letGo();
await new Promise((r) => setTimeout(r, 20));

// Not waited for: a step the config does not name, and with no checkpoint picked.
// The original Forge names the click - queued, so the watch sees it as another
// kind of call - and chains nothing after it.
withCheckpoint([CLIP], [AE], { step: 400 });
window.gradio_config = { components: checkpointConfig.components,
                         dependencies: [...boxConfig.dependencies, { id: 965, targets: [[78, 'click']], backend_fn: true }] };
logsFrom = logged.length;
patching = Date.now();
await send();
check('4 f: no step named: no wait', [Date.now() - patching < window.mmTiming.modulesStart, noRequest(logsFrom)], [true, false]);
await new Promise((r) => setTimeout(r, 420));
withCheckpoint([CLIP], [AE], {});
plan = { ...plan, checkpoint: null };
// Its click never made in this page, and a call of another event open all the while.
window.gradio_config = { components: checkpointConfig.components,
                         dependencies: [...boxConfig.dependencies, { id: 965, targets: [[78, 'click']], backend_fn: true },
                                        { id: 966, targets: [], backend_fn: true, trigger_after: 965 },
                                        { id: 902, targets: [], backend_fn: true }] };
globalThis.fetch('/run/predict', { method: 'POST', body: JSON.stringify({ fn_index: 902 }) });
patching = Date.now();
await send();
check('and with no checkpoint picked', [neoBox.holds, Date.now() - patching < window.mmTiming.modulesStart], [[AE], true]);
besideOpen.splice(0).forEach((release) => release());

// A step after a change of the preset's the person made, still open: waited for too.
withCheckpoint([CLIP], [AE], {});
plan = { ...plan, checkpoint: null };
window.gradio_config = { components: [...checkpointConfig.components, { id: 11, props: { elem_id: 'forge_ui_preset' } }],
                         dependencies: [...checkpointConfig.dependencies, { id: 970, targets: [[11, 'change']], backend_fn: true },
                                        { id: 971, targets: [], backend_fn: true, trigger_after: 970 }] };
eventDelay[971] = 300;
const byHand = neoBox;
globalThis.fetch('/run/predict', { method: 'POST', body: JSON.stringify({ fn_index: 971 }) }).then(() => { byHand.holds = [CLIP]; });
await send();
await new Promise((r) => setTimeout(r, 320));
check('4 g: the step after the preset\'s change, open as Send starts: waited for', [neoBox.holds, said()], [[AE], []]);
withCheckpoint([CLIP], [AE], {});
plan = { ...plan, checkpoint: null };
eventDelay[961] = 300;
const byCard = neoBox;
globalThis.fetch('/run/predict', { method: 'POST', body: JSON.stringify({ fn_index: 961 }) }).then(() => { byCard.holds = [CLIP]; });
await send();
await new Promise((r) => setTimeout(r, 320));
check('and the checkpoint\'s, of a card the person pressed', [neoBox.holds, said()], [[AE], []]);
for (const fn of [960, 961, 971]) delete eventDelay[fn];

// An error thrown at the press is a Send that failed: the older's check is owed.
for (const [what, sendIt] of Object.entries({ 'a generation\'s': () => generationSend(), 'a task\'s Load to UI': () => loadTask(7) })) {
    boxOf([CLIP, T5, AE]);
    neoBox.delay = 100;
    needing([]);
    running = gallerySend();
    await waitFor('the first change', () => neoBox.sent.length === 1);
    plan = { ...plan, checkpoint: 'x.safetensors' };
    generationPlan = plan;
    const select = window.selectCheckpoint;
    window.selectCheckpoint = globalThis.selectCheckpoint = () => { throw new Error('gone'); };
    const threw = await sendIt().then(() => false, () => true);
    window.selectCheckpoint = globalThis.selectCheckpoint = select;
    await running;
    await whenSendSettled();
    await new Promise((r) => setTimeout(r, 400));
    check(`4 h: ${what} throwing at its checkpoint: the older's unfinished changes are said`, [threw, unfinished()], [true, 1]);
}
generationPlan = null;
}

if (inPart('sends')) {
// Send's progress popup is a modal: while it shows, a browser gives no focus
// outside it, and Gradio's dropdowns open their list only on focus. It was up
// over the whole of a Civitai Browser image's paste, and of a send into
// img2img: every file the box had to put in was left out, and Neo's preset
// was not switched (#493). Each focus of the box or the preset notes whether
// a modal was up; the popup's own asks, whether it was.
const focusUnder = [];
const noteFocus = (root) => {
    const input = root.querySelector('input');
    const real = input.focus;
    input.focus = function focus() {
        focusUnder.push(window.__topLayer?.length || 0);
        return real.call(this);
    };
    return () => { input.focus = real; };
};
const unnote = [noteFocus(modules), noteFocus(preset)];
const { sendGalleryImage } = await sharedModule('send.mjs');
const LIVE_VERSION = { id: 5001, base_model: 'Flux.1 D' };

// A Browser Send, the preset already the image's, the box empty.
preset.querySelector('input').value = 'flux';
boxOf([]);
needing([CLIP, T5, AE]);
events.length = 0;
let asksFrom = popupAtAsk.length;
await sendGalleryImage({ img: IMAGE, model: null, version: LIVE_VERSION, live: true });
await whenSendSettled();
check('493 a: a Civitai Browser image\'s Send, the box empty: every file it needs put in, Forge holding them, nothing said',
      [selected().sort(), [...neoBox.holds].sort(), said()], [[AE, CLIP, T5], [AE, CLIP, T5], []]);
check('    the popup up while the loader was asked, its fetch inside (guard)',
      popupAtAsk.slice(asksFrom).map((a) => a.popup), [true]);
const liveFocus = focusUnder.splice(0);
check('493 c: no modal up at any focus of the box, a Browser Send',
      [liveFocus.length > 0, liveFocus.filter(Boolean).length], [true, 0]);
// The same Send where the loader cannot paste: the text fetched under the
// popup, then Forge's paste button, the scheduler and the box with none up.
pasteRewrites = true;
loaderAnswer = (tab, request) => (request.source ? { no_loader: true } : { pasted: true });
delete commits.txt2img_scheduler;
promptBox.querySelector('textarea').value = '';
boxOf([]);
needing([CLIP, T5, AE]);
await sendGalleryImage({ img: IMAGE, model: null, version: LIVE_VERSION, live: true });
await whenSendSettled();
check('493 a: and where the loader cannot paste: the scheduler chosen after Forge\'s paste button, every file put in',
      [commits.txt2img_scheduler, selected().sort(), said()], ['Simple', [AE, CLIP, T5], []]);
loaderAnswer = () => ({ pasted: true });
pasteRewrites = false;
focusUnder.length = 0;

// Into img2img from a stored gallery, the preset another's, the box empty.
const intoBox = document.createElement('div');          // img2img's prompt, which the paste needs
intoBox.id = 'img2img_prompt';
intoBox.innerHTML = '<textarea></textarea>';
document.body.append(intoBox);
preset.querySelector('input').value = 'sd';
boxOf([]);
needing([CLIP, T5, AE]);
events.length = 0;
asksFrom = popupAtAsk.length;
await sendGalleryImage({ img: IMAGE, model: MODEL, version: MODEL, into: { mode: 0 } });
await whenSendSettled();
check('493 b: into img2img, another preset, the box empty: the preset switched, every file put in, nothing said',
      [events.filter((e) => e.startsWith('preset')), selected().sort(), [...neoBox.holds].sort(), said()],
      [['preset:flux'], [AE, CLIP, T5], [AE, CLIP, T5], []]);
check('    the popup up while the loader and the picture\'s canvas were asked (guard)',
      popupAtAsk.slice(asksFrom).map((a) => [a.canvas ?? null, a.popup]), [[null, true], [0, true]]);
const intoFocus = focusUnder.splice(0);
check('493 c: no modal up at any focus of the preset or the box, into img2img',
      [intoFocus.length > 0, intoFocus.filter(Boolean).length], [true, 0]);
intoBox.remove();
unnote.forEach((put) => put());
preset.querySelector('input').value = 'sd';

// A modal the person opened - the settings window, a question - up through a
// Model Manager Send, whose own popup is closed before Forge's controls are
// touched (#505): the focus is refused, and Send hands
// Gradio's handler the event itself, so the preset is switched and the files
// go in; each list it opens is closed again.
const trail = [];
for (const root of [modules, preset]) {
    const input = root.querySelector('input');
    input.addEventListener('focus', () => trail.push(`${root.id}:focus`));
    input.addEventListener('blur', () => trail.push(`${root.id}:blur`));
}
const theirs = document.createElement('dialog');
theirs.innerHTML = '<p>Settings</p>';
document.body.append(theirs);
preset.querySelector('input').value = 'sd';
boxOf([]);
needing([CLIP, T5, AE]);
trail.length = 0;
theirs.showModal();
await send();
theirs.close();
check('493 d: a Model Manager Send under a modal the person opened: the preset switched, every file put in, nothing said',
      [events.filter((e) => e.startsWith('preset')), selected().sort(), [...neoBox.holds].sort(), said()],
      [['preset:flux'], [AE, CLIP, T5], [AE, CLIP, T5], []]);
const closedEach = (id) => {
    const seen = trail.filter((e) => e.startsWith(`${id}:`)).map((e) => e.split(':')[1]);
    return seen.includes('focus') && seen.at(-1) === 'blur'
        && seen.every((e, i) => e !== 'focus' || seen[i + 1] === 'blur');
};
check('493 d: and each list it opened under the modal closed again, the box\'s and the preset\'s',
      [closedEach('setting_sd_modules'), closedEach('forge_ui_preset')], [true, true]);
theirs.remove();
preset.querySelector('input').value = 'sd';
}

console.log = realLog;
console.warn = realWarn;
neoBox = null;
delete window.gradio_config;
modules.querySelectorAll('.token-remove').forEach((x) => x.click());
forgeHolds = () => selected();
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
if (PART && PART !== 'rest') done();

// ------------------------------------------------------- the server failing
// The server builds what is pasted (#302): with no plan, nothing is sent,
// and it is said - where the page once pasted a text of its own.
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
plan = 'fail';
await send();
check('with no plan, nothing is sent, and it is said',
      [events.includes('paste'), events.some((e) => e.startsWith('preset')),
       document.querySelector('.mm-notice')?.textContent], [false, false, 'Could not send: the server did not answer.']);
check('505. and the progress popup over its plan closed with it', Boolean(document.querySelector('.mm-progress')), false);
// A popup left up holds every later focus Send needs: what follows could not run (#493).
if (document.querySelector('.mm-progress')) done();
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

// ---------------------------------------------------------- a LoRA's gallery
// Which model the image is for is the server's to work out (send_plan.py):
// the image's own checkpoint first, if installed, then the LoRA's file. So
// the send passes the gallery's file whatever it is, and the checkpoint the
// image names - by Civitai version id, by hash, and by name.
plan = { success: true, preset: 'flux', manage_modules: true, select: [], missing: [] };
MODEL.model_type = 'LORA';
IMAGE.meta.Model = 'anima-preview2';
IMAGE.meta['Model hash'] = 'aaaa111122';
IMAGE.meta.resources = [{ type: 'model', name: 'anima-preview2', hash: '635cf338c923' },
                        { type: 'lora', name: 'a', hash: 'ffff' }];
IMAGE.meta.civitaiResources = [{ type: 'checkpoint', modelVersionId: 2764263 },
                               { type: 'Checkpoint', modelVersionId: 2089517 },
                               { type: 'LORA', modelVersionId: 5 }];
await send();
check('a gallery that is not a checkpoint\'s still sends its file, and its baseModel',
      [planAsked[0]?.get('file_path'), planAsked[0]?.get('base_model')],
      ['C:/models/flux.safetensors', 'Flux.1 D']);
check('with the checkpoint the image names: its version ids, of either spelling',
      planAsked[0]?.get('version_ids'), '2764263,2089517');
check('its hashes - the model resource\'s and the infotext\'s - and its name',
      [planAsked[0]?.get('hashes'), planAsked[0]?.get('model_name')],
      ['635cf338c923,aaaa111122', 'anima-preview2']);
// A checkpoint Civitai's own generator types "diffusionmodel", one typed "model" in
// Civitai's list, and the infotext's checkpoint typed "Checkpoint" (#480): each read
// as the Resources dialog reads it, where Send's reading took "checkpoint" alone in
// Civitai's list and "model", that case alone, in the infotext's.
const asListed = { resources: IMAGE.meta.resources, civitaiResources: IMAGE.meta.civitaiResources,
                   Model: IMAGE.meta.Model, hash: IMAGE.meta['Model hash'] };
delete IMAGE.meta.Model;
delete IMAGE.meta['Model hash'];
IMAGE.meta.resources = [{ type: 'Checkpoint', name: 'nightBloom_v2', hash: 'bbbb222233' },
                        { type: 'lora', name: 'a', hash: 'ffff' }];
IMAGE.meta.civitaiResources = [{ type: 'diffusionmodel', modelVersionId: 3301 }, { type: 'LORA', modelVersionId: 5 },
                               { type: 'model', modelVersionId: 3302 }];
await send();
check('480. a checkpoint typed "diffusionmodel" or "model" in Civitai\'s list, "Checkpoint" in the infotext\'s: '
      + 'each sent, in the list\'s order', [planAsked[0]?.get('version_ids'), planAsked[0]?.get('hashes')],
      ['3301,3302', 'bbbb222233']);
Object.assign(IMAGE.meta, { resources: asListed.resources, civitaiResources: asListed.civitaiResources,
                            Model: asListed.Model, 'Model hash': asListed.hash });

// The image's checkpoint, which a gallery that is not a checkpoint's never
// loaded (#134): selected by the name the server says Forge lists it under,
// after the preset - a preset change brings back the preset's own.
plan = { success: true, preset: 'qwen', manage_modules: true, select: [], target: [], missing: [],
         checkpoint: 'anima-preview2.safetensors [635cf338]', checkpoint_problem: null };
let modulesFrom = checkpointModules.length;
await send();
check('a LoRA\'s gallery selects the image\'s checkpoint, after the preset and before the paste',
      events.filter((e) => /^(preset|checkpoint|paste)/.test(e)),
      ['preset:qwen', 'checkpoint:anima-preview2.safetensors [635cf338]', 'paste']);
check('and hands Forge an empty list of modules with it, which Neo needs to change the checkpoint (#430)',
      modulesSince(modulesFrom), [[true, 0]]);
plan.preset = 'flux';

// One the library lacks is the one thing a send cannot go without: nothing
// is set, and the image's Resources open, saying why.
const resourcesNote = () => document.querySelector('.mm-resources-modal .mm-banner')?.textContent.replace(/^\s*!\s*/, '').trim();
const closeResources = () => document.querySelectorAll('#mm_meta_modal').forEach((m) => m.close());
plan = { ...plan, checkpoint: null, checkpoint_problem: { reason: 'missing', name: 'anima-preview2' } };
await send();
check('a checkpoint the library lacks: nothing is set or pasted',
      events.filter((e) => /^(preset|checkpoint|paste|module)/.test(e)), []);
check('and the Resources dialog says which, to download it there, or to pick one of yours (#377)',
      resourcesNote(), 'The checkpoint this image was made with, anima-preview2, is not in your library. '
      + 'Download it here, or pick one of yours below.');
// Its Send, at the bottom: its box ticked in every stop (#377), so nothing
// is sent until a pick; unticked, disabled until the server says the
// checkpoint can be loaded - asked again once downloads land.
const dialogSend = () => document.querySelector('.mm-resources-modal [data-action="resources.sendAgain"]');
check('a stop opens with the box ticked, Send waiting for a pick',
      [document.querySelector('.mm-resources-modal [data-action="resources.chooseTick"]')?.checked,
       dialogSend()?.disabled], [true, true]);
await tick('resources.chooseTick', false);
check('unticked, the dialog\'s Send waits for the checkpoint, saying why',
      [dialogSend()?.disabled, dialogSend()?.getAttribute('title')],
      [true, 'The checkpoint is not in your library yet.']);
closeResources();
plan = { ...plan, checkpoint_problem: { reason: 'elsewhere', name: 'anima.safetensors',
                                        path: 'D:/other-webui/models/Stable-diffusion/anima.safetensors' } };
await send();
check('one only in a folder this WebUI does not load: where it is, and nothing moved',
      [events.filter((e) => /^(preset|checkpoint|paste)/.test(e)), resourcesNote()],
      [[], 'The checkpoint this image was made with, anima.safetensors, is in your library at '
           + 'D:/other-webui/models/Stable-diffusion/anima.safetensors, a folder this WebUI does not load. '
           + 'Move it into this WebUI\'s models folder, or download it here; then press Send.']);
closeResources();
plan = { ...plan, checkpoint_problem: { reason: 'not_checkpoint' } };
await send();
check('what it names as a checkpoint is not one: said so, nothing sent',
      [events.includes('paste'), resourcesNote()],
      [false, 'This image does not say which checkpoint it was made with: what it names as one is not a '
              + 'checkpoint, in your library or on Civitai.']);
check('and its Send stays disabled: no download helps', dialogSend()?.disabled, true);
closeResources();
// A checkpoint Civitai files under a family no UI preset runs (#377): said
// as such - it read "names no checkpoint" - and never asked about again.
plan = { ...plan, checkpoint_problem: { reason: 'unsupported', name: 'Image Gen - v1', base_model: 'MiniMax H3' } };
await send();
const askedAtStop = planAsked.length;
await new Promise((resolve) => setTimeout(resolve, 120));
check('19. a family no UI preset runs: said so, offering your checkpoints, nothing sent',
      [events.includes('paste'), resourcesNote()],
      [false, 'The checkpoint this image was made with, Image Gen - v1, is a MiniMax H3 model, which no UI preset of '
              + 'Forge\'s is for. Send with one of yours: the image will not come out the same.']);
check('    and never asked about again: no download changes it', planAsked.length - askedAtStop, 0);
closeResources();

// While the server's answers say Forge does not list it, the line beside the
// dialog's Send says so (#211): the send hands the dialog the answer's reason,
// which the dialog's words are found by.
plan = { ...plan, checkpoint: null, checkpoint_problem: { reason: 'not_listed', name: 'anima.safetensors',
                                                          path: 'C:/models/Stable-diffusion/anima.safetensors' } };
const askedBefore = planAsked.length;
await send();
await tick('resources.chooseTick', false);
await waitFor('the dialog to ask twice', () => planAsked.length >= askedBefore + 3);
check('asked again, still not listed: the line says Send waits for Forge',
      document.querySelector('.mm-resources-modal .mm-res-send-status')?.textContent,
      'Waiting for Forge to list the checkpoint…');
closeResources();

// One Forge does not list yet: Send presses Forge's own refresh, waits for
// its answer, asks the server again, and sends once Forge lists it - the
// library was ahead of Forge, and a stop asked for a second press (#323).
// The plan the server gives changes once Forge's refresh has been pressed.
const refreshes = forgeRefreshButtons(document, window);
document.getElementById('forge_refresh_checkpoint').addEventListener('click', () => events.push('refresh'));
const onceRefreshed = (before, after) => setInterval(() => {
    plan = refreshes.includes('checkpoints') ? after : before;
}, 5);
const notListed = { ...plan, checkpoint: null, checkpoint_problem: { reason: 'not_listed', name: 'anima.safetensors',
                                                                       path: 'C:/models/Stable-diffusion/anima.safetensors' } };
const listedNow = { ...plan, checkpoint: 'anima.safetensors [635cf338]', checkpoint_problem: null };
plan = notListed;
let planNow = onceRefreshed(notListed, listedNow);
const notListedPlansFrom = popupAtPlan.length;
await send();
clearInterval(planNow);
check('505. a gallery image\'s: both asks of its plan, before Forge\'s refresh and after it, under the progress popup',
      popupAtPlan.slice(notListedPlansFrom), [true, true]);
check('an image\'s checkpoint Forge does not list yet: Forge\'s refresh pressed first, then sent with it, no dialog',
      [events.filter((e) => /^(refresh|preset|checkpoint|paste)/.test(e))[0],
       events.filter((e) => /^(checkpoint|paste)/.test(e)), document.querySelector('.mm-resources-modal')],
      ['refresh', ['checkpoint:anima.safetensors [635cf338]', 'paste'], null]);
closeResources();

// Still not listed once Forge has answered: the stop, as before - the dialog
// waits for Forge, and its Send works once Forge lists it.
refreshes.length = 0;
plan = notListed;
await send();
await waitFor('Forge\'s refresh', () => refreshes.length > 0);
check('still not listed after the refresh: nothing sent, and the dialog waits for Forge',
      [events.includes('paste'), Boolean(document.querySelector('.mm-resources-modal'))], [false, true]);
await tick('resources.chooseTick', false);
plan = listedNow;
await waitFor('the dialog\'s Send', () => dialogSend() && !dialogSend().disabled);
check('once Forge lists it, the dialog\'s Send works', dialogSend()?.hasAttribute('title'), false);
events.length = 0;
await act('resources.sendAgain', {});
await whenSendSettled();
check('pressed, the dialog closes and the image is sent, with its checkpoint',
      [document.querySelector('.mm-resources-modal'), events.filter((e) => /^(checkpoint|paste)/.test(e))],
      [null, ['checkpoint:anima.safetensors [635cf338]', 'paste']]);
plan = { ...listedNow };

// A VAE's or text encoder's gallery: its file is in the plan's target, which
// the send already holds the control to; one Forge does not list is said.
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
plan = { ...plan, checkpoint: null, checkpoint_problem: null, own_not_listed: 'ae_own.safetensors' };
await send();
check('a gallery\'s VAE Forge does not list is said, by name',
      document.querySelector('.mm-notice')?.textContent.includes('ae_own.safetensors'), true);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
delete plan.own_not_listed;

// A checkpoint's gallery loads its own file, by the name the server says
// Forge lists it under (#323). The page guessed the name from a folder named
// Stable-diffusion in the file's path - this gallery's file has none - and
// selected nothing.
MODEL.model_type = 'Checkpoint';
const ownListed = { ...listedNow, checkpoint: 'flux.safetensors [abcd1234]', checkpoint_problem: null };
plan = { ...ownListed, preset: 'qwen' };
await send();
check('a checkpoint\'s gallery selects its own file by Forge\'s name, after the preset and before the paste',
      events.filter((e) => /^(preset|checkpoint|paste)/.test(e)),
      ['preset:qwen', 'checkpoint:flux.safetensors [abcd1234]', 'paste']);

// Nor does the page guess any more: a file under Stable-diffusion, and a
// plan naming no checkpoint, selects none.
const reselect = async () => {
    await act('modelManager.selectModel', { index: 0 });
    await waitFor('the gallery', () => document.querySelector('#mm_images .mm-send-btn'));
};
MODEL.file_path = 'C:/models/Stable-diffusion/_Flux/flux.safetensors';
await reselect();
plan = { ...ownListed, checkpoint: null };
await send();
check('a file under Stable-diffusion, the plan naming no checkpoint: nothing is guessed',
      [planAsked[0]?.get('file_path'), events.filter((e) => e.startsWith('checkpoint'))],
      ['C:/models/Stable-diffusion/_Flux/flux.safetensors', []]);
MODEL.file_path = 'C:/models/flux.safetensors';
await reselect();

// Its own file Forge does not list yet: refreshed and sent, as an image's.
const ownProblem = (reason, path) => ({ ...ownListed, checkpoint: null,
                                        checkpoint_problem: { reason, name: 'flux.safetensors', path, own: true } });
const ownNotListed = ownProblem('not_listed', 'C:/models/flux.safetensors');
refreshes.length = 0;
plan = ownNotListed;
planNow = onceRefreshed(ownNotListed, ownListed);
await send();
clearInterval(planNow);
check('its own file Forge does not list yet: Forge\'s refresh pressed, the plan asked again, sent with it, no dialog',
      [events.filter((e) => /^(refresh|checkpoint|paste)/.test(e)), planAsked.length,
       document.querySelector('.mm-resources-modal')],
      [['refresh', 'checkpoint:flux.safetensors [abcd1234]', 'paste'], 2, null]);

// Still not listed, in another WebUI's folder, or gone: nothing set, said in
// a notice alone, in the gallery's words - no wait in the dialog would end.
for (const [reason, path, words] of [
    ['not_listed', 'C:/models/flux.safetensors',
     'This gallery\'s checkpoint, flux.safetensors, is in your library at C:/models/flux.safetensors, but Forge '
     + 'does not list it even after refreshing its checkpoint list, so nothing was set. Check that Forge\'s '
     + 'Checkpoint box offers it, then press Send again.'],
    ['elsewhere', 'D:/other-webui/models/Stable-diffusion/flux.safetensors',
     'This gallery\'s checkpoint, flux.safetensors, is in your library at '
     + 'D:/other-webui/models/Stable-diffusion/flux.safetensors, a folder this WebUI does not load. Move it into '
     + 'this WebUI\'s models folder, then Sync and press Send again.'],
    ['gone', 'C:/models/flux.safetensors',
     'This gallery\'s checkpoint, flux.safetensors, is no longer at C:/models/flux.safetensors. Sync with Civitai '
     + 'to bring your library up to date.']]) {
    notices_().forEach((n) => n.remove());
    refreshes.length = 0;
    plan = ownProblem(reason, path);
    await send();
    check(`its own file ${reason}: nothing set or pasted, no dialog, and the gallery's words`,
          [events.filter((e) => /^(preset|checkpoint|paste|module)/.test(e)),
           refreshes.length > 0, document.querySelector('.mm-resources-modal'), notices_().map((n) => n.textContent).pop()],
          [[], reason === 'not_listed', null, words]);
}
notices_().forEach((n) => n.remove());

// Into img2img, its own file not listed yet: refreshed first there too, then
// selected, and the picture sent into the mode.
const sendInto = (await sharedModule('send.mjs')).sendGalleryImage;
const intoPrompt = document.createElement('div');         // img2img's prompt, which the paste needs
intoPrompt.id = 'img2img_prompt';
intoPrompt.innerHTML = '<textarea></textarea>';
document.body.append(intoPrompt);
refreshes.length = 0;
plan = ownNotListed;
planNow = onceRefreshed(ownNotListed, ownListed);
events.length = 0;
const intoFrom = loaderAsked.length;
await sendInto({ img: IMAGE, model: MODEL, version: MODEL, into: { mode: 0 } });
await whenSendSettled();
clearInterval(planNow);
check('into img2img, its own file not listed yet: refreshed, then selected, and the picture sent',
      [events.filter((e) => /^(refresh|checkpoint)/.test(e)), loaderAsked.slice(intoFrom).some((r) => r.canvas === 0)],
      [['refresh', 'checkpoint:flux.safetensors [abcd1234]'], true]);
// Into img2img a missing checkpoint is said, never a stop (#299): its own
// file gone from disk, the picture goes in with the checkpoint loaded.
notices_().forEach((n) => n.remove());
plan = ownProblem('gone', 'C:/models/flux.safetensors');
events.length = 0;
const goneFrom = loaderAsked.length;
await sendInto({ img: IMAGE, model: MODEL, version: MODEL, into: { mode: 0 } });
await whenSendSettled();
check('into img2img, its own file gone: said, and the picture sent with the checkpoint loaded',
      [events.filter((e) => e.startsWith('checkpoint')), loaderAsked.slice(goneFrom).some((r) => r.canvas === 0),
       notices_().map((n) => n.textContent)[0]],
      [[], true, 'The checkpoint is no longer on disk. The picture is sent with the checkpoint loaded instead of '
                 + 'flux.safetensors.']);
notices_().forEach((n) => n.remove());
intoPrompt.remove();
MODEL.model_type = 'LORA';
document.getElementById('forge_refresh_checkpoint')?.remove();
document.getElementById('txt2img_lora_extra_refresh_internal')?.remove();
plan = { ...listedNow };

// An image that names no checkpoint - no Model, no model hash, no checkpoint
// among its resources - from a gallery that is not a checkpoint's (#455):
// its Send and Send as… are enabled, and the server's plan stops it for a
// pick (`not_named`), as one of your generations' (#408). Both were disabled
// until 0.88.6, saying the image did not say which checkpoint Send needs.
const named = IMAGE.meta;
IMAGE.meta = { prompt: 'a lighthouse at dusk', steps: 20, sampler: 'Euler', cfgScale: 3.5, seed: 1,
               civitaiResources: [{ type: 'lora', modelVersionId: 5 }] };
const sendButton = async () => {
    await act('modelManager.selectModel', { index: 0 });
    await waitFor('the gallery', () => document.querySelector('#mm_images .mm-send-btn'));
    return document.querySelector('#mm_images .mm-send-btn');
};
let button = await sendButton();
const sendAsButton = () => document.querySelector('#mm_images .mm-send-as-btn');
check('455. a LoRA\'s gallery, an image naming no checkpoint: Send and Send as… enabled, no word of a checkpoint',
      [button.disabled, button.getAttribute('title'), sendAsButton()?.disabled, sendAsButton()?.getAttribute('title')],
      [false, null, false, 'Pick the checkpoint to send with']);
const NOT_NAMED = 'This image names no checkpoint: pick one of yours to send it with.';
const chooseBox = () => document.querySelector('.mm-resources-modal [data-action="resources.chooseTick"]');
// Unticked by hand, where a dialog is there: on a page that drew none, its checks fail, not the suite.
const untick = () => {
    const box = chooseBox();
    if (!box) return;
    box.checked = false;
    press(box);
};
plan = { success: true, preset: 'flux', manage_modules: true, select: [], target: [], missing: [],
         checkpoint: null, checkpoint_problem: { reason: 'not_named' } };
await send();
check('455. pressed, the plan asked, which answers not_named: nothing set or pasted, the dialog says why, '
      + 'its box ticked, its Send waiting for a pick',
      [planAsked.length > 0, events.filter((e) => /^(preset|checkpoint|paste|module)/.test(e)), resourcesNote(),
       chooseBox()?.checked, dialogSend()?.disabled],
      [true, [], NOT_NAMED, true, true]);
// A pick in that dialog, from the list of your checkpoints: sent with it, the
// notice saying the image names none - not that the pick is another model's.
closeResources();
const fetchBeforePick = globalThis.fetch;
const MINE = { name: 'mine.safetensors [aa]', file: 'mine.safetensors', family: 'flux', read: true, supported: true,
               model: 'Mine', version: 'v1', base_model: 'Flux.1 D' };
globalThis.fetch = async (url, init) => (String(url).includes('/model-manager/send/checkpoints')
    ? { ok: true, status: 200, json: async () => ({ success: true, checkpoints: [MINE], picked: null, loaded: null,
        suggested: [], same_base: { base_model: null, names: [] }, family: 'flux' }) }
    : fetchBeforePick(url, init));
await send();
await waitFor('the list of your checkpoints', () => document.querySelector('.mm-resources-modal .mm-pick-row input'), 20);
const mineRow = document.querySelector('.mm-resources-modal .mm-pick-row input');
if (mineRow) {
    mineRow.checked = true;
    press(mineRow);
}
plan = { ...plan, checkpoint: 'mine.safetensors [aa]', checkpoint_problem: null, instead: 'mine.safetensors',
         pick: 'model', other_model: true };
notices_().forEach((n) => n.remove());
events.length = 0;
if (dialogSend()) await act('resources.sendAgain', {});
await whenSendSettled();
check('455. picked and sent: with the pick, and the notice says the image names no checkpoint',
      [events.filter((e) => /^(checkpoint|paste)/.test(e)),
       notices_().map((n) => n.textContent).find((t) => t.startsWith('Sent with'))],
      [['checkpoint:mine.safetensors [aa]', 'paste'],
       'Sent with mine.safetensors. This image names no checkpoint, so it may not come out as made. The VAE and '
       + 'text encoders are its own family\'s, Hires fix uses the same checkpoint and modules, and the refiner is off.']);
notices_().forEach((n) => n.remove());
// The same pick in a checkpoint's gallery keeps its notice: the gallery's file
// is the one a pick stands for there, and that gallery is not #455's.
MODEL.model_type = 'Checkpoint';
await sendInto({ img: IMAGE, model: MODEL, version: MODEL, useCheckpoint: 'mine.safetensors [aa]' });
await whenSendSettled();
check('455. the same pick in a checkpoint\'s gallery: its notice as before (guard)',
      (notices_().map((n) => n.textContent).find((t) => t.startsWith('Sent with')) || '')
          .startsWith('Sent with mine.safetensors, a checkpoint of another model than this image\'s'), true);
// The gallery's file goes with a pick made there, for the server to tell a
// pick of it - the image's own there - and with what send/usual is asked.
check('455. a pick in a checkpoint\'s gallery: its file sent with the source, and with send/usual\'s',
      [sourceAsked()?.gallery_file, gallerySendLine({ img: IMAGE, model: MODEL, version: MODEL })?.usualSource?.gallery_file],
      [MODEL.file_path, MODEL.file_path]);
MODEL.model_type = 'LORA';
check('     in a LoRA\'s gallery, none (guard)',
      ['gallery_file' in (gallerySendLine({ img: IMAGE, model: MODEL, version: MODEL })?.usualSource || {})], [false]);
notices_().forEach((n) => n.remove());
// Send as… opens the dialog on the list, whatever the plan says.
plan = { ...plan, checkpoint: null, checkpoint_problem: { reason: 'not_named' } };
delete plan.instead;
events.length = 0;
await act('modelManager.sendImageAs', { index: 0 });
await waitFor('the dialog, from Send as…', () => document.querySelector('.mm-resources-modal .mm-pick-row'), 20);
check('455. Send as…: the dialog on the list, the same words at its top, nothing sent',
      [resourcesNote(), chooseBox()?.checked, events.includes('paste')], [NOT_NAMED, true, false]);
closeResources();
// Its Resources button - drawn, as the image names a LoRA besides the
// gallery's own version: the dialog's Send line, its box ticked as the
// image's checkpoint row is not Installed; unticked, it says the image names
// none, not that its checkpoint is missing from the library.
press(document.querySelector('#mm_images [data-action="modelManager.showResources"]'));
await waitFor('the box set', () => chooseBox()?.checked, 20);
const sendStatus = () => document.querySelector('.mm-resources-modal .mm-res-send-status')?.textContent;
untick();
check('455. its Resources button: the Send line, ticked; unticked, the line says the image names no checkpoint',
      [dialogSend()?.disabled, sendStatus()], [true, 'This image names no checkpoint: pick one of yours.']);
closeResources();
// A Model of spaces alone names none, as the server reads it (named_ids): the same words.
const metaNamingNone = IMAGE.meta;
IMAGE.meta = { ...metaNamingNone, Model: '  ' };
await sendButton();
press(document.querySelector('#mm_images [data-action="modelManager.showResources"]'));
await waitFor('the box set, a Model of spaces', () => chooseBox()?.checked, 20);
untick();
check('455. a Model of spaces alone: the same words, not "not in your library"', sendStatus(),
      'This image names no checkpoint: pick one of yours.');
closeResources();
IMAGE.meta = metaNamingNone;
await sendButton();
// Into img2img, from ⋯: sent with the checkpoint loaded, as for any other
// checkpoint problem there, now said - a guard of the page's half: the
// server's answer, `not_named`, is forge_modules_test's.
const nnPrompt = document.createElement('div');
nnPrompt.id = 'img2img_prompt';
nnPrompt.innerHTML = '<textarea></textarea>';
document.body.append(nnPrompt);
const nnInto = loaderAsked.length;
notices_().forEach((n) => n.remove());
events.length = 0;
await sendInto({ img: IMAGE, model: MODEL, version: MODEL, into: { mode: 0 } });
await whenSendSettled();
check('455. ⋯ into img2img: the picture sent, the checkpoint loaded kept, and said',
      [events.filter((e) => e.startsWith('checkpoint')), loaderAsked.slice(nnInto).some((r) => r.canvas === 0),
       notices_().map((n) => n.textContent)[0]],
      [[], true, 'This image names no checkpoint. The picture is sent with the checkpoint loaded.']);
notices_().forEach((n) => n.remove());
events.length = 0;
const nnChose = loaderAsked.length;
await sendInto({ img: IMAGE, model: MODEL, version: MODEL, into: { mode: 0 }, choose: true });
await waitFor('the dialog, into img2img', () => document.querySelector('.mm-resources-modal .mm-pick-row'), 20);
untick();
check('455. ⋯ into img2img with Choose checkpoint ticked: the dialog says why; unticked, its Send goes on with the one loaded',
      [resourcesNote(), dialogSend()?.disabled, sendStatus(), loaderAsked.length - nnChose],
      [NOT_NAMED, false, 'Sends with the checkpoint loaded now.', 0]);
closeResources();
nnPrompt.remove();
globalThis.fetch = fetchBeforePick;
MODEL.model_type = 'Checkpoint';
button = await sendButton();
check('a checkpoint\'s gallery sends it, its checkpoint the gallery\'s',
      [button.disabled, button.hasAttribute('title')], [false, false]);

// An image Civitai gave no generation data has nothing to send, even from a
// checkpoint's gallery, whose checkpoint would load: its Send is disabled,
// saying so - and sendGalleryImage, asked anyway, says so too rather than
// throwing on the data it reads first (#266).
const NO_DATA = 'Civitai gave this image no generation data: nothing to send.';
IMAGE.meta = null;
button = await sendButton();
check('a checkpoint\'s gallery, an image with no generation data: Send disabled, saying why',
      [button.disabled, button.getAttribute('title')], [true, NO_DATA]);
const { sendGalleryImage } = await sharedModule('send.mjs');
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
let thrown = null;
planAsked.length = 0;
try {
    await sendGalleryImage({ img: IMAGE, model: MODEL, version: MODEL });
} catch (error) {
    thrown = String(error);
}
check('and sent from elsewhere anyway: no throw, the reason said, nothing asked',
      [thrown, document.querySelector('.mm-notice')?.textContent, planAsked.length], [null, NO_DATA, 0]);
MODEL.model_type = 'LORA';
button = await sendButton();
check('and in a LoRA\'s gallery the same: Send disabled, saying why (#455 left this rule alone)',
      [button.disabled, button.getAttribute('title')], [true, NO_DATA]);
IMAGE.meta = { ...IMAGE.meta, 'Model hash': 'aaaa111122' };
button = await sendButton();
check('an image naming its checkpoint by hash alone can be sent', button.disabled, false);
IMAGE.meta = named;
await sendButton();

// An upscaler's gallery: that upscaler goes in as Hires fix's, by the name
// the server says Forge lists it under - through Forge's paste, which sets the
// dropdown hidden or not: in Hires fix's closed accordion, a choice pressed in
// its list never opened, and the field was left blank (#138). The server
// writes it into the text it pastes, and turns Hires fix off for an image
// made without it, in the paste's own event (#302, send_text_test.py): the
// page hands it with the image's source, and leaves Hires fix alone.
// The infotext the last Send handed Forge's paste: your generations' still.
const pasted = () => [...loaderAsked].reverse().find((r) => r.paste !== undefined)?.paste || '';
const hires = dropdown('txt2img_hr_upscaler', ['Latent', 'Lanczos', '4x-UltraSharp'], false,
                       (label) => { commits.txt2img_hr_upscaler = label; });
hires.querySelector('input').value = 'Latent';
hires.dataset.hidden = '1';                                 // Hires fix's accordion closed
const hiresBox = document.createElement('div');
hiresBox.id = 'txt2img_hr-checkbox';
hiresBox.innerHTML = '<input type="checkbox">';
document.body.append(hiresBox);
hiresBox.querySelector('input').checked = true;            // left on from the last generation
MODEL.model_type = 'Upscaler';
plan = { success: true, preset: 'flux', manage_modules: true, select: [], target: [], missing: [],
         checkpoint: 'anima-preview2.safetensors [635cf338]', upscaler: '4x-UltraSharp' };
await send();
check('an upscaler\'s gallery hands its upscaler with the source, for Hires fix\'s, and loads the image\'s checkpoint',
      [sourceAsked()?.upscaler, events.includes('checkpoint:anima-preview2.safetensors [635cf338]')],
      ['4x-UltraSharp', true]);
check('and the hidden dropdown is not touched: its text as it was', hires.querySelector('input').value, 'Latent');
check('Hires fix is the loader\'s to turn off, in the paste\'s event: the page leaves it',
      hiresBox.querySelector('input').checked, true);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
hires.querySelector('input').value = 'Latent';
delete commits.txt2img_hr_upscaler;
plan = { ...plan, upscaler: null, upscaler_not_listed: '4x-UltraSharp.pth' };
await send();
check('one Forge does not list is said, and no upscaler goes with the source',
      [document.querySelector('.mm-notice')?.textContent.includes('4x-UltraSharp.pth'),
       sourceAsked()?.upscaler, hires.querySelector('input').value], [true, null, 'Latent']);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
// A choice pressed in a hidden dropdown's list: none opens. It gives up, and
// leaves the text as it was - it used to clear it first, and leave it blank.
// The page chooses the scheduler only where Forge's own paste button pasted
// (#302): Forge's paste function not found, the loader's text taken.
scheduler.dataset.hidden = '1';
delete commits.txt2img_scheduler;
scheduler.querySelector('input').value = 'Beta';
pasteRewrites = true;
loaderAnswer = (tab, request) => (request.source ? { no_paste: true, text: 'as the server built it\nSteps: 20',
                                                     scheduler: 'Simple', hires: false } : { pasted: true });
await send();
check('a hidden dropdown: nothing chosen, its text left as it was',
      [commits.txt2img_scheduler, scheduler.querySelector('input').value], [undefined, 'Beta']);
loaderAnswer = () => ({ pasted: true });
pasteRewrites = false;
delete scheduler.dataset.hidden;
MODEL.model_type = 'LORA';
delete plan.upscaler_not_listed;
hires.remove();
hiresBox.remove();

// Seed 0 (#310), the denoising strength and the rest of the text: the
// server's (send_text_test.py).

// ------------------------------------------- an image-to-video model
// Sent to txt2img it failed in the sampler: an I2V model starts from an
// image, and txt2img has none to give. It goes to img2img instead, with the
// image - for a video its first frame, drawn onto a canvas - and a
// denoising strength of 1, which Neo asks of video models.
const tabs = document.createElement('div');
tabs.id = 'tabs';
for (const name of ['txt2img', 'img2img']) {
    const button = document.createElement('button');
    button.id = `tab_${name}-button`;
    button.addEventListener('click', () => events.push(`tab:${name}`));
    tabs.appendChild(button);
}
const mode = document.createElement('div');
mode.id = 'mode_img2img';
mode.innerHTML = '<button id="img2img_img2img_tab-button"></button>';
mode.querySelector('button').addEventListener('click', () => events.push('mode:img2img'));
const i2iPrompt = document.createElement('div');
i2iPrompt.id = 'img2img_prompt';
i2iPrompt.innerHTML = '<textarea></textarea>';
const i2iTools = document.createElement('div');
i2iTools.id = 'img2img_tools';
i2iTools.innerHTML = '<button id="paste"></button>';
i2iTools.querySelector('button').addEventListener('click', () => events.push('paste:img2img'));
const canvasBox = document.createElement('div');
canvasBox.id = 'img2img_image';
canvasBox.innerHTML = '<input type="file">';
const given = [];
canvasBox.querySelector('input').addEventListener('change', (e) => given.push(e.target.files[0]));
document.body.append(tabs, mode, i2iPrompt, i2iTools, canvasBox);
globalThis.DataTransfer = window.DataTransfer = class {
    constructor() { this.files = []; this.items = { add: (f) => this.files.push(f) }; }
};

// A browser's video and canvas, as far as the send uses them. `decodes`
// says which URLs play; the rest error, as a GIF under an .mp4 name does.
let decodes = () => true;
const loaded = [];
const createElement = document.createElement.bind(document);
document.createElement = (tag, ...rest) => {
    if (tag === 'video') {
        const video = { videoWidth: 1080, videoHeight: 1920, duration: 81 / 16,
                        removeAttribute() {}, load() {} };
        Object.defineProperty(video, 'src', { set(url) {
            loaded.push(url);
            setTimeout(() => {
                if (!decodes(url)) return video.onerror?.();
                video.onloadedmetadata?.();
                video.onloadeddata?.();
            }, 0);
        } });
        return video;
    }
    if (tag === 'canvas') {
        return { getContext: () => ({ drawImage() {} }),
                 toBlob: (done_) => done_(new Blob(['png'], { type: 'image/png' })) };
    }
    return createElement(tag, ...rest);
};
const fetchServer = globalThis.fetch;
globalThis.fetch = withGalleryPages(async (url, ...rest) => {
    if (String(url).startsWith('https://example.invalid/')) {
        return { ok: true, blob: async () => new Blob(['jpeg'], { type: 'image/jpeg' }) };
    }
    return fetchServer(url, ...rest);
});
const infotext = () => [...loaderAsked].reverse().find((r) => r.tab === 'img2img' && r.paste !== undefined)?.paste || '';
const clearNotices = () => document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

const C = 'https://image.civitai.com/acct/8c0dc66f';
plan = { success: true, preset: 'wan', manage_modules: true, select: [], missing: [], video: 'i2v' };
IMAGE.url = `${C}/original=true/8c0dc66f.mp4`;
IMAGE.type = 'video';
IMAGE.meta = { prompt: 'waves roll in', steps: 4, sampler: 'Euler', cfgScale: 1, seed: 7, Model: 'wan_i2v' };
IMAGE.width = 1080;
IMAGE.height = 1920;
given.length = 0;
loaded.length = 0;
clearNotices();
// Where the page is asked to scroll (#263): its tab bar, 120 px down here, then the page's top.
const scrolls = [];
let pageY = 5000;
Object.defineProperty(window, 'scrollY', { get: () => pageY, configurable: true });
window.scrollTo = (x, y) => { pageY = typeof x === 'object' ? x.top : y; scrolls.push(pageY); };
tabs.getBoundingClientRect = () => ({ top: 120 - pageY, bottom: 160 - pageY, height: 40, width: 800 });
await send();
check('an I2V model\'s video is pasted into img2img, not txt2img',
      [events.includes('paste:img2img'), events.includes('paste')], [true, false]);
check('and img2img is shown, on its img2img mode',
      [events.includes('tab:img2img'), events.includes('mode:img2img')], [true, true]);
await waitFor('the landing', () => scrolls.length > 1);
check('landing at the page\'s top, where the checkpoint and modules a send set are seen (#263): the tab bar, then 0',
      scrolls, [120, 0]);
// Its text is the server's (send_text_test.py): Denoising strength 1, Wan's
// size, the frames as Batch size. The page hands what only it can read.
check('with a denoising strength of 1, and its frames from the video\'s length, as a video for Wan',
      [sourceAsked()?.denoise, sourceAsked()?.frames, sourceAsked()?.video], [1, 81, true]);
check('its first frame is loaded into img2img\'s image, as a PNG',
      [given.length, given[0]?.type, given[0]?.name], [1, 'image/png', 'civitai-1.png']);
check('drawn from the original, at full size', loaded.includes(`${C}/original=true/8c0dc66f.mp4`), true);
check('and nothing needs saying', document.querySelector('.mm-notice'), null);

IMAGE.url = `${C}/width=1080/8c0dc66f.mp4`;
loaded.length = 0;
await send();
check('whatever size the URL it came with asked for',
      loaded.includes(`${C}/original=true/8c0dc66f.mp4`), true);

decodes = (url) => !url.includes('original=true');
given.length = 0;
await send();
check('an original the browser cannot decode: the card\'s copy is used',
      [given.length, loaded.some((u) => u.includes('width=450'))], [1, true]);
check('and that it is small is said', document.querySelector('.mm-notice')?.textContent
      .includes('small preview copy'), true);
clearNotices();

decodes = () => false;
given.length = 0;
await send();
check('with no frame at all, the rest is still sent to img2img',
      [events.includes('paste:img2img'), given.length], [true, 0]);
check('and it says to drop an image in', Array.from(document.querySelectorAll('.mm-notice'))
      .some((n) => n.textContent.includes('drop an image into img2img')), true);
clearNotices();

decodes = () => true;
IMAGE.url = 'https://example.invalid/still.jpeg';
IMAGE.type = 'image';
given.length = 0;
await send();
check('a still in an I2V model\'s gallery starts from the still itself',
      [events.includes('paste:img2img'), given.length, given[0]?.type], [true, 1, 'image/jpeg']);

plan = { ...plan, video: 't2v' };
await send();
check('a text-to-video model still goes to txt2img',
      [events.includes('paste'), events.includes('paste:img2img'), events.includes('tab:txt2img')],
      [true, false, true]);
check('with no denoising strength of its own',
      promptBox.querySelector('textarea').value.includes('Denoising strength'), false);
// Forge's paste renames each LoRA "Lora hashes" lists to its own choice of
// name - the alias, with "Alias from file" - over the file names Send gives.
IMAGE.meta = { ...IMAGE.meta, 'Lora hashes': 'add_detail: 0123456789ab, other: ba9876543210' };
await send();
check('an image\'s Lora hashes are not pasted: Forge would rename its LoRAs by them',
      promptBox.querySelector('textarea').value.includes('Lora hashes'), false);
delete IMAGE.meta['Lora hashes'];

// ---------------------------------------------------------- resource chips
// A send puts the image's LoRAs and embeddings under the negative prompt as
// chips. A click puts the tag in or takes it out; the chip is lit while a
// prompt holds it. Neo's paste splits the infotext into the two prompts.
const negRow = document.createElement('div');
negRow.id = 'txt2img_neg_prompt_row';
negRow.innerHTML = '<div id="txt2img_neg_prompt"><textarea></textarea></div>';
promptBox.after(negRow);
const positiveBox = promptBox.querySelector('textarea');
const negativeBox = negRow.querySelector('textarea');
paste.addEventListener('click', () => {
    const [prompt, rest = ''] = positiveBox.value.split('\nNegative prompt: ');
    positiveBox.value = prompt;
    negativeBox.value = rest.split('\n')[0];
});
const fetchBefore = globalThis.fetch;
const resourcesAsked = [];
const library = {
    versions: { 11: { version_id: 11, file_stem: 'add_detail', file_type: 'LORA' } },
    hashes: { aaaa: { version_id: 11, file_stem: 'add_detail', file_type: 'LORA' },
              bbbb: { version_id: 14, file_stem: 'easynegative', file_type: 'TextualInversion' } },
};
// A library lookup can be held back, as on a busy server, or fail (#111).
let lookupHold = null;
let releaseLookup = null;
let lookupFails = 0;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
globalThis.fetch = withGalleryPages(async (url, ...rest) => {
    if (String(url).includes('/model-manager/image-resources')) {
        resourcesAsked.push(new URL(String(url), 'http://webui').searchParams);
        if (lookupHold) await lookupHold;
        if (lookupFails > 0) {
            lookupFails -= 1;
            return { ok: false, status: 500, json: async () => ({ success: false, error: 'server busy' }) };
        }
        // As the server answers (resources.image_files): the versions asked for, no others.
        const askedIds = new Set((resourcesAsked.at(-1).get('version_ids') || '').split(',').filter(Boolean));
        const versions = Object.fromEntries(Object.entries(library.versions).filter(([id]) => askedIds.has(id)));
        return { ok: true, json: async () => ({ success: true, ...structuredClone({ ...library, versions }) }) };
    }
    const href = String(url);
    // The downloads list asks after every download at once; a chip's follows it there.
    if (href.includes('/model-manager/civitai/download/progress')) {
        return { ok: true, json: async () => ({ success: true, downloads: structuredClone(Object.values(chipProgress)) }) };
    }
    if (href.includes('/model-manager/civitai/download')) {
        // As every download is asked for (downloads().start): a form.
        const body = rest[0]?.body;
        const form = body instanceof FormData ? body : new URLSearchParams(String(body || ''));
        chipDownloads.push(Object.fromEntries(form));
        const id = Number(form.get('version_id'));
        // A version's own answer where one is set: the newest in a deleted one's place (#205).
        // Found by its file (#374): file id * 10 + 1 of version id, named by the server.
        return { ok: true, json: async () => (structuredClone(chipAnswers[id]) || { success: true, version_id: id,
            file_id: id * 10 + 1, version_name: 'v1', substituted: false,
            progress: { version_id: id, file_id: id * 10 + 1, percent: 0, status: 'pending' } }) };
    }
    if (href.includes('/model-manager/resolve-hashes')) {
        return { ok: true, json: async () => ({ success: true, deferred: [],
            resolved: { cccc: { version_id: 98, model_id: 97 },
                        dddd: { version_id: null, model_id: null } } }) };
    }
    return fetchBefore(url, ...rest);
});
const chipDownloads = [];
const chipProgress = {};
const chipAnswers = {};

plan = { success: true, preset: 'flux', manage_modules: false, select: [], missing: [] };
IMAGE.meta = {
    prompt: 'a cat, <lora:UploaderName_v2:0.8>', negativePrompt: 'easynegative, blurry',
    steps: 20, sampler: 'Euler', cfgScale: 3.5, seed: 1, Model: 'a_checkpoint',
    civitaiResources: [{ type: 'lora', modelVersionId: 11, name: 'Detail Tweaker', weight: 0.8 },
                       { type: 'lora', modelVersionId: 99, name: 'Not Here' }],
    resources: [{ type: 'lora', name: 'UploaderName_v2', hash: 'AAAA', weight: 0.8 },
                { type: 'embed', name: 'easynegative', hash: 'bbbb' },
                { type: 'lora', name: 'hash_only', hash: 'cccc' },
                { type: 'lora', name: 'private_merge', hash: 'dddd' },
                { type: 'lora', name: 'no_hash' }],
};
await send();
const row = () => document.getElementById('mm_resource_chips_txt2img');
const chip = (name) => Array.from(row()?.querySelectorAll('[data-chip]') || [])
    .find((b) => b.querySelector('.mm-resource-chip-name')?.textContent.trim() === name);
const click = (element) => element.dispatchEvent(new window.Event('click', { bubbles: true }));

check('the image\'s resources are looked up by version id and hash',
      [resourcesAsked[0]?.get('version_ids'), resourcesAsked[0]?.get('hashes')], ['11,99', 'aaaa,bbbb,cccc,dddd']);
check('its chips sit under the negative prompt', negRow.nextElementSibling?.id, 'mm_resource_chips_txt2img');
// (No answer here on what the missing ones are: see "missing resources" below.)
await waitFor('the missing chips', () => !row()?.querySelector('.mm-resource-chips-loading'));
check('one per LoRA and embedding, the gallery\'s own LoRA first, the missing after what the library has',
      Array.from(row().querySelectorAll('.mm-resource-chip-name')).map((b) => b.textContent.trim()),
      ['flux', 'add_detail', 'easynegative', 'Not Here', 'hash_only', 'private_merge', 'no_hash']);
check('a LoRA the prompt named otherwise is pasted under the local file\'s name, weight kept',
      [positiveBox.value, positiveBox.value.includes('UploaderName')], ['a cat, <lora:add_detail:0.8>', false]);
check('what a prompt already holds is lit, the rest not',
      ['flux', 'add_detail', 'easynegative'].map((n) => chip(n).classList.contains('active')),
      [false, true, true]);
// What a missing chip is doing is said in words on a line under the chips,
// never on the chip: a download used to rewrite the chip's own text five
// times, resizing it, and the chips after it moved under the pointer. The
// chip holds its mark and its name, and nothing else, in every state.
const note = (name) => {
    const index = chip(name)?.dataset.chip;
    const line = row()?.querySelector(`.mm-resource-chips-status [data-status-chip="${index}"]`);
    return line ? line.textContent.replace(`${name}: `, '') : null;
};
const parts = (name) => Array.from(chip(name)?.children || []).map((c) => c.className);
const onlyMarkAndName = (name) => parts(name).join() === 'mm-resource-chip-mark,mm-resource-chip-name';
check('one with no file here is marked to download, and says a click does it on hover, not on a line',
      [look_('Not Here'), chip('Not Here')?.title, note('Not Here')],
      ['↓', 'Not Here is not in the library: click to download it', null]);
await waitFor('the hashes to be checked', () => note('private_merge') === 'not on Civitai');
check('one known by a hash Civitai has: downloadable too', [look_('hash_only'), note('hash_only')], ['↓', null]);
check('every chip holds its mark and its name, and nothing else',
      ['flux', 'Not Here', 'hash_only', 'private_merge', 'no_hash'].every(onlyMarkAndName), true);

// Two things each chip says, told apart: whether it can be used - in the
// library, missing but downloadable, missing for good - by colour and a mark;
// whether a prompt holds it, by being filled (.active) rather than outlined.
function look_(name) {
    return chip(name)?.querySelector('.mm-resource-chip-mark')?.textContent;
}
const look = (name) => [chip(name)?.dataset.state, chip(name)?.querySelector('.mm-resource-chip-mark')?.textContent,
                        chip(name)?.classList.contains('active')];
check('in the library and in a prompt: ✓, filled', look('add_detail'), ['have', '✓', true]);
check('in the library, in no prompt: ✓, outlined', look('flux'), ['have', '✓', false]);
check('missing but downloadable: ↓', look('Not Here').slice(0, 2), ['download', '↓']);
check('missing, and nothing to download: ⊘', [look('no_hash').slice(0, 2), look('private_merge').slice(0, 2)],
      [['unavailable', '⊘'], ['unavailable', '⊘']]);
positiveBox.value += ', <lora:no_hash:0.5>';
positiveBox.dispatchEvent(new window.Event('input', { bubbles: true }));
await waitFor('the chips to be lit again', () => chip('no_hash')?.classList.contains('active'), 20);
check('a missing one a prompt names is filled too, in its own colour', look('no_hash'), ['unavailable', '⊘', true]);
positiveBox.value = positiveBox.value.replace(', <lora:no_hash:0.5>', '');
positiveBox.dispatchEvent(new window.Event('input', { bubbles: true }));
check('and a key says what the colours and filling mean',
      Array.from(row().querySelectorAll('.mm-resource-chips-key > span')).map((s) => s.textContent),
      ['✓ in library', '↓ click to download', '⊘ not available', 'filled: in the prompt']);
check('one whose hash Civitai has never heard of says so, and offers nothing',
      [note('private_merge'), chip('private_merge').disabled], ['not on Civitai', true]);
check('nor one the image names with no hash or version at all: not in the library, it says, and why in its tooltip',
      [note('no_hash'), chip('no_hash').disabled, /without a hash or a version/.test(chip('no_hash').title)],
      ['not in the library', true, true]);

click(chip('flux'));
check('a click puts a LoRA in at the image\'s weight, else 0.5',
      [positiveBox.value, chip('flux').classList.contains('active')],
      ['a cat, <lora:add_detail:0.8>, <lora:flux:0.5>', true]);
click(chip('flux'));
check('a second takes it out', [positiveBox.value, chip('flux').classList.contains('active')],
      ['a cat, <lora:add_detail:0.8>', false]);
click(chip('easynegative'));
check('an embedding the negative prompt holds comes out of the negative prompt',
      [negativeBox.value, positiveBox.value], ['blurry', 'a cat, <lora:add_detail:0.8>']);
click(chip('easynegative'));
check('and goes back into it', negativeBox.value, 'blurry, easynegative');

positiveBox.value = 'a cat, <lora:flux:1.1>';
positiveBox.dispatchEvent(new window.Event('input', { bubbles: true }));
check('the chips follow the prompt as it is typed',
      [chip('flux').classList.contains('active'), chip('add_detail').classList.contains('active')],
      [true, false]);

// A missing chip downloads its resource when clicked - the version the image
// names, as the Resources dialog does - and adds nothing to the prompt.
const before = positiveBox.value;
chipProgress[99] = { version_id: 99, file_id: 991, percent: 40.6, status: 'downloading', synced: false };
click(chip('Not Here'));
await waitFor('the download', () => chipDownloads.length === 1);
check('a click on a missing chip downloads the version the image names',
      [chipDownloads[0].version_id, chipDownloads[0].newer_if_gone], ['99', 'true']);
await waitFor('progress', () => note('Not Here')?.includes('40%'), 200);
check('how it is going is said under the chips, and the chip takes no clicks meanwhile',
      [note('Not Here'), chip('Not Here').disabled], ['downloading, 40%', true]);
check('the chip fills as it goes, keeping its mark, its name and nothing else',
      [chip('Not Here').getAttribute('style'), look_('Not Here'), onlyMarkAndName('Not Here')],
      ['--mm-chip-progress: 40%', '↓', true]);

// The chip reads the downloads list as a Download button does (#111): a
// Download button for the same file, drawn by the list, says the same (#374).
const button99 = document.createElement('button');
button99.setAttribute('data-download-file', '991');
document.body.append(button99);
await waitFor('the button to be drawn', () => button99.textContent !== '', 200);
check('downloading: the chip and a Download button say the same',
      [note('Not Here'), button99.textContent], ['downloading, 40%', 'Downloading...']);
// Started, before its first percent: the button says Downloading..., and the
// chip said "queued", the word for one waiting its turn - seen live, beside
// the Resources dialog's Downloading....
chipProgress[99] = { version_id: 99, file_id: 991, percent: 0, status: 'downloading', synced: false };
await waitFor('no percent yet', () => note('Not Here') === 'downloading' || note('Not Here') === 'queued', 200);
check('downloading, no percent yet: the chip and the button say the same',
      [note('Not Here'), button99.textContent], ['downloading', 'Downloading...']);
chipProgress[99] = { version_id: 99, file_id: 991, percent: 100, status: 'finishing', synced: false };
await waitFor('finishing', () => note('Not Here') === 'adding to library...', 200);
check('adding to the library: the chip and the button say the same',
      [note('Not Here'), chip('Not Here').disabled, button99.textContent],
      ['adding to library...', true, 'Adding to library...']);

// In the library, and the library asked which file it is: until it answers,
// the chip says "downloaded", as the button, and takes no click. It was
// drawn yellow - "click to download it" - for as long as the lookup took,
// and a click asked for the download again.
lookupHold = new Promise((resolve) => { releaseLookup = resolve; });
const lookupsBefore = resourcesAsked.length;
library.versions[99] = { version_id: 99, file_stem: 'not_here', file_type: 'LORA' };
chipProgress[99] = { version_id: 99, file_id: 991, percent: 100, status: 'complete', synced: true };
await waitFor('the library to be asked', () => resourcesAsked.length > lookupsBefore, 200);
await pause(400);
check('in the library, the library not yet answering: the chip says downloaded, busy, as the button',
      [note('Not Here'), chip('Not Here')?.disabled, look_('Not Here'), button99.textContent],
      ['downloaded', true, '✓', 'Downloaded']);
click(chip('Not Here'));
await pause(50);
check('and a click on it asks for nothing', chipDownloads.length, 1);

// The lookup fails, after the last download: the list has stopped asking,
// and the chip waits as the button does - never yellow - until a lookup
// answers: here, the one another download landing brings.
lookupFails = 1;
releaseLookup();
lookupHold = null;
await pause(400);
check('a lookup that fails leaves it downloaded, not yellow',
      [note('Not Here'), chip('Not Here')?.disabled, lookupFails], ['downloaded', true, 0]);
window.dispatchEvent(new window.CustomEvent('mm-resource-downloads', { detail: { installed: true } }));
button99.remove();
await waitFor('the chips to be looked up again', () => !!chip('not_here'), 200);
check('once in the library it is a chip like any other, under the file\'s name',
      [chip('not_here')?.disabled, chip('not_here')?.classList.contains('missing'), !!chip('Not Here')],
      [false, false, false]);
check('and nothing was added to the prompt', positiveBox.value, before);

click(chip('hash_only'));
await waitFor('the hash to be looked up and downloaded', () => chipDownloads.length === 2);
check('a chip that knows only a hash is looked up first, then downloaded by version and model',
      [chipDownloads[1].version_id, chipDownloads[1].model_id], ['98', '97']);

// A download that fails says why on the chip - it was only in the tooltip -
// and in the console.
const warned = [];
const warn = console.warn;
console.warn = (...args) => warned.push(args.join(' '));
chipProgress[98] = { version_id: 98, file_id: 981, status: 'error', file_name: 'hash_only.safetensors',
                     error: 'File already exists: hash_only.safetensors, and Civitai lists no SHA-256 to compare it with' };
await waitFor('the failure', () => note('hash_only')?.includes('download failed'), 60);
console.warn = warn;
check('a failed download says why under the chips, cut short, and marks the chip !',
      [note('hash_only'), look_('hash_only'), onlyMarkAndName('hash_only'), chip('hash_only').disabled],
      [`download failed: ${'File already exists: hash_only.safetensors, and Civitai lists no SHA-256'.slice(0, 60)}..., click to retry`,
       '!', true, false]);
check('all of it in the tooltip', chip('hash_only')?.title.endsWith('lists no SHA-256 to compare it with'), true);
check('and in the console', warned.some((w) => w.includes('Download of hash_only.safetensors failed: File already exists')), true);

click(row().querySelector('[data-chips-clear]'));
check('Clear takes the chips away', row(), null);
check('and leaves the prompts as they were', [positiveBox.value, negativeBox.value],
      ['a cat, <lora:flux:1.1>', 'blurry, easynegative']);

// ------------------------------------------------------- missing resources
// What the library lacks is asked of Civitai after the send, which does not
// wait: until the answer, the row shows what the library has and says it is
// looking. Then the missing chips come after those, named as a download will
// name their files - so a download renames and moves nothing. A chip the
// infotext knows only by hash is its version: one chip with Civitai's list.
let releaseMissing;
let missingGate = null;
const missingAsked = [];
const missingAnswer = {
    success: true,
    versions: { 77: { file_stem: 'future_file', file_type: 'LORA', model_id: 76,
                      name: 'A Very Different Civitai Title', version_name: 'v3' } },
    hashes: { eeee: 77, ffff: null },
};
const fetchChips = globalThis.fetch;
globalThis.fetch = async (url, ...rest) => {
    if (String(url).includes('/model-manager/missing-resources')) {
        missingAsked.push(new URLSearchParams(String(rest[0]?.body || '')));
        await missingGate;
        return { ok: true, json: async () => structuredClone(missingAnswer) };
    }
    return fetchChips(url, ...rest);
};
const names = () => Array.from(row()?.querySelectorAll('.mm-resource-chip-name') || []).map((b) => b.textContent.trim());
const loading = () => row()?.querySelector('.mm-resource-chips-loading')?.textContent;
IMAGE.meta = {
    prompt: 'a cat, <lora:uploader_name:0.7>', steps: 20, Model: 'a_checkpoint',
    civitaiResources: [{ type: 'lora', modelVersionId: 11, name: 'Detail Tweaker', weight: 0.8 },
                       { type: 'lora', modelVersionId: 77, modelId: 76, name: 'A Very Different Civitai Title' }],
    resources: [{ type: 'lora', name: 'uploader_name', hash: 'eeee', weight: 0.7 },
                { type: 'lora', name: 'unknown_lora', hash: 'ffff' },
                { type: 'lora', name: 'UploaderName_v2', hash: 'AAAA', weight: 0.8 }],
};
missingGate = new Promise((resolve) => { releaseMissing = resolve; });
await send();
check('the send does not wait: the library\'s chips are there, and the row says it is looking for the rest',
      [names(), loading()], [['flux', 'add_detail'], 'Loading missing resources...']);
check('Civitai is asked about the missing ones: by version and model, and by hash',
      [JSON.parse(missingAsked.at(-1)?.get('versions') || '[]'), missingAsked.at(-1)?.get('hashes')],
      [[{ version_id: 77, model_id: 76 }], 'eeee,ffff']);
releaseMissing();
await waitFor('the answer', () => !loading());
check('then the missing come after them, named as a download will name the file, one chip per version',
      names(), ['flux', 'add_detail', 'future_file', 'unknown_lora']);
check('with Civitai\'s title on hover', chip('future_file')?.title.includes('A Very Different Civitai Title'), true);
check('and a hash Civitai does not know is said so, at once',
      [note('unknown_lora'), look_('unknown_lora')], ['not on Civitai', '⊘']);

// Downloaded: the same name, the same place.
chipProgress[77] = { version_id: 77, file_id: 771, percent: 100, status: 'complete', synced: true };
library.versions[77] = { version_id: 77, file_stem: 'future_file', file_type: 'LORA' };
// The sync after a download stores the file's hashes: the image's finds it.
library.hashes.eeee = library.versions[77];
const promptLine = () => positiveBox.value.split('\n')[0];
check('before, the prompt names it as the image did', promptLine(), 'a cat, <lora:uploader_name:0.7>');
// Typed back after the Send: the image's name for a LoRA the library has as
// add_detail. A landing renames only its own resource's tag (#205).
positiveBox.value = `${positiveBox.value}, <lora:UploaderName_v2:0.5>`;
positiveBox.dispatchEvent(new window.Event('input', { bubbles: true }));
click(chip('future_file'));
await waitFor('the download to land', () => chip('future_file') && !chip('future_file').classList.contains('missing'), 200);
check('once downloaded, the chip keeps its name and its place', names(), ['flux', 'add_detail', 'future_file', 'unknown_lora']);
// Send renames a LoRA it finds to its file; one found after, the same - or
// the prompt and its chip name one LoRA two ways.
check('and the prompt\'s tag for it is renamed to the file, weight kept, as Send would have - and no other tag (#205)',
      promptLine(), 'a cat, <lora:future_file:0.7>, <lora:UploaderName_v2:0.5>');
check('so its chip is lit', chip('future_file').classList.contains('active'), true);

// A download from the Resources dialog lands (#205): its tag is renamed only
// while the switch says Send may rename - asked afresh at the landing - and
// only its own; the newest in a deleted version's place, never.
let renameSwitch = false;
const switchAsked = [];
const fetchLanding = globalThis.fetch;
globalThis.fetch = async (url, ...rest) => {
    if (!String(url).includes('/model-manager/ui-options')) return fetchLanding(url, ...rest);
    switchAsked.push(renameSwitch);
    return { ok: true, json: async () => ({ success: true, rename_loras: renameSwitch }) };
};
const landFromDialog = async (landed) => {
    const lookups = resourcesAsked.length;
    positiveBox.value = 'a cat, <lora:uploader_name:0.7>, <lora:UploaderName_v2:0.5>';
    positiveBox.dispatchEvent(new window.Event('input', { bubbles: true }));
    window.dispatchEvent(new window.CustomEvent('mm-resource-downloads', { detail: { installed: true, landed } }));
    await waitFor('the chips looked up again', () => resourcesAsked.length > lookups, 200);
    await pause(50);
    return promptLine();
};
const offLanding = await landFromDialog({ versionId: 77, chip: false, substituted: false });
check('a dialog download, the switch off: the switch asked, nothing renamed',
      [switchAsked, offLanding], [[false], 'a cat, <lora:uploader_name:0.7>, <lora:UploaderName_v2:0.5>']);
renameSwitch = true;
check('the switch on: its own tag renamed, no other',
      await landFromDialog({ versionId: 77, chip: false, substituted: false }),
      'a cat, <lora:future_file:0.7>, <lora:UploaderName_v2:0.5>');
check('the newest in a deleted version\'s place: nothing renamed, the switch not even asked',
      [await landFromDialog({ versionId: 77, chip: false, substituted: true }), switchAsked.length],
      ['a cat, <lora:uploader_name:0.7>, <lora:UploaderName_v2:0.5>', 2]);
renameSwitch = false;
check('a chip\'s own download: its tag renamed whatever the switch says, unasked',
      [await landFromDialog({ versionId: 77, chip: true, substituted: false }), switchAsked.length],
      ['a cat, <lora:future_file:0.7>, <lora:UploaderName_v2:0.5>', 2]);
globalThis.fetch = fetchLanding;
delete library.versions[77];
delete library.hashes.eeee;

// An answer that comes after the row was cleared, or after another send, is dropped.
missingGate = new Promise((resolve) => { releaseMissing = resolve; });
IMAGE.meta.civitaiResources[1] = { type: 'lora', modelVersionId: 78, modelId: 76, name: 'Another' };
await send();
check('asked again for the next send', loading(), 'Loading missing resources...');
click(row().querySelector('[data-chips-clear]'));
releaseMissing();
await new Promise((resolve) => setTimeout(resolve, 50));
check('an answer after Clear draws nothing', row(), null);

// ------------------------------------------------ a deleted version (#205)
// A version Civitai deleted, its model there: its chip is named as the
// newest's file will be, and says before the press that a press fetches the
// newest. Once that is in the library the chip is green under its file and
// takes a click - it stayed busy, "got v3 instead", until a reload.
missingGate = null;
missingAnswer.versions[81] = { version_gone: true, model_id: 80, name: 'Style', file_type: 'LORA',
                               newest: { version_id: 83, version_name: 'v3', file_stem: 'style_v3' } };
missingAnswer.versions[91] = { version_gone: true, model_id: 90, name: 'Held', file_type: 'LORA',
                               newest: { version_id: 93, version_name: 'v2', file_stem: 'held_v2' } };
chipAnswers[81] = { success: true, version_id: 83, version_name: 'v3', substituted: true, file_id: 831,
                    progress: { version_id: 83, file_id: 831, percent: 0, status: 'pending' } };
chipAnswers[91] = { success: true, already_installed: true, version_id: 93, version_name: 'v2', substituted: true };
IMAGE.meta = {
    prompt: 'a cat, <lora:style_v1:0.8>', steps: 20, Model: 'a_checkpoint',
    civitaiResources: [{ type: 'lora', modelVersionId: 81, modelId: 80, name: 'Style', modelVersionName: 'v1', weight: 0.8 },
                       { type: 'lora', modelVersionId: 91, modelId: 90, name: 'Held', modelVersionName: 'v1', weight: 0.6 }],
};
await send();
await waitFor('the deleted versions\' chips', () => !!chip('style_v3') && !!chip('held_v2'), 200);
check('a deleted version\'s chip is named as the newest\'s file, and says before the press what a press fetches',
      [look('style_v3').slice(0, 2), note('style_v3'), chip('style_v3')?.disabled],
      [['download', '↓'], 'v1 is deleted from Civitai; a press downloads v3, the newest', false]);
// The chip as the old code names it, where the new one's is not there.
const styleChip = () => chip('style_v3') || chip('Style - v1');
const heldChip = () => chip('held_v2') || chip('Held - v1');
click(styleChip());
await waitFor('the download', () => chipDownloads.at(-1)?.version_id === '81', 200);
check('pressed, it asks for the newest in its place', chipDownloads.at(-1)?.newer_if_gone, 'true');
library.versions[83] = { version_id: 83, file_stem: 'style_v3', file_type: 'LORA' };
chipProgress[83] = { version_id: 83, file_id: 831, percent: 100, status: 'complete', synced: true };
await waitFor('the newest in the library', () => chip('style_v3') && !chip('style_v3').classList.contains('missing'), 300);
await pause(50);
check('once the newest is in the library: a green chip under its file, taking a click, not busy for good',
      [look('style_v3').slice(0, 2), chip('style_v3')?.disabled, note('style_v3') ?? null], [['have', '✓'], false, null]);
check('the library is asked for the newest beside the image\'s own version',
      resourcesAsked.at(-1)?.get('version_ids'), '81,91,83');
check('its tooltip says it is the newest in the image\'s version\'s place',
      /v3, the newest, as the image's version is deleted from Civitai/.test(chip('style_v3')?.title || ''), true);
click(styleChip());
check('a press puts its tag in at the image\'s weight; the image\'s own tag is left alone',
      promptLine(), 'a cat, <lora:style_v1:0.8>, <lora:style_v3:0.8>');
// The newest held already: nothing downloaded, green at once.
library.versions[93] = { version_id: 93, file_stem: 'held_v2', file_type: 'LORA' };
const heldDownloads = chipDownloads.length;
click(heldChip());
await waitFor('the held newest found', () => chip('held_v2') && !chip('held_v2').classList.contains('missing'), 300);
check('the newest held already: green and taking a click, with nothing downloaded',
      [look('held_v2').slice(0, 2), chip('held_v2')?.disabled, chipDownloads.length - heldDownloads, chipProgress[93] ?? null],
      [['have', '✓'], false, 1, null]);
delete library.versions[83];
delete library.versions[93];
delete chipProgress[83];
// The newest held here already, before any press (#402): the missing answer
// names its file, and the chip is the one a press makes - green, named as the
// file, the newest standing in - with no download asked. The gallery's own
// file as the newest of another deleted version is that file's one chip.
click(row().querySelector('[data-chips-clear]'));
const heldNewest = (versionId, stem, inPrompt = true) => ({ version_id: versionId, version_name: 'v3', file_stem: stem,
    file: { version_id: versionId, file_stem: stem, file_type: 'LORA', architecture: null, in_prompt: inPrompt } });
missingAnswer.versions[101] = { version_gone: true, model_id: 100, name: 'Standing', file_type: 'LORA',
                                newest: heldNewest(103, 'standing_v3') };
missingAnswer.versions[111] = { version_gone: true, model_id: 4001, name: 'A Model', file_type: 'LORA',
                                newest: { ...heldNewest(5001, 'flux'), version_name: 'v1' } };
// Held where no <lora:> loads it - the checkpoints' folder: no stand-in, as after a press.
missingAnswer.versions[131] = { version_gone: true, model_id: 130, name: 'Elsewhere', file_type: 'LORA',
                                newest: heldNewest(133, 'elsewhere_v3', false) };
// Known by the infotext's hash alone: never a stand-in, and its name is no rename.
missingAnswer.versions[121] = { version_gone: true, model_id: 120, name: 'Hash Only', file_type: 'LORA',
                                newest: heldNewest(123, 'hash_only_v3') };
Object.assign(missingAnswer.hashes, { gggg: 101, hhhh: 121 });
IMAGE.meta = {
    prompt: 'a dog, <lora:HashOnly:0.6>', steps: 20, Model: 'a_checkpoint',
    civitaiResources: [{ type: 'lora', modelVersionId: 101, modelId: 100, name: 'Standing', modelVersionName: 'v1', weight: 0.5 },
                       { type: 'lora', modelVersionId: 111, modelId: 4001, name: 'A Model', modelVersionName: 'v0', weight: 0.4 },
                       { type: 'lora', modelVersionId: 131, modelId: 130, name: 'Elsewhere', modelVersionName: 'v1' }],
    // The usual Civitai image names its LoRA in both lists: the infotext by the deleted file's hash.
    resources: [{ type: 'lora', name: 'Standing', hash: 'gggg', weight: 0.5 },
                { type: 'lora', name: 'HashOnly', hash: 'hhhh', weight: 0.6 }],
};
const standingDownloads = chipDownloads.length;
await send();
await waitFor('the stand-in chip', () => !loading() && !!chip('standing_v3') && !!chip('hash_only_v3'), 200);
check('the newest held already, before any press: a green chip under its file, taking a click, no line under it',
      [look('standing_v3').slice(0, 2), chip('standing_v3')?.disabled, note('standing_v3')], [['have', '✓'], false, null]);
check('    its tooltip says it stands in for the image\'s deleted version',
      /v3, the newest, as the image's version is deleted from Civitai/.test(chip('standing_v3')?.title || ''), true);
check('    one chip, though both lists name the deleted version: Civitai\'s by id, the infotext\'s by hash',
      names().filter((name) => name === 'standing_v3' || name === 'Standing').length, 1);
check('the gallery\'s own file, the newest of the image\'s deleted version: one chip, not two',
      names().filter((name) => name === 'flux').length, 1);
check('a newest held where no <lora:> loads it: no stand-in - a press downloads, as before',
      [look('elsewhere_v3').slice(0, 2), note('elsewhere_v3')],
      [['download', '↓'], 'v1 is deleted from Civitai; a press downloads v3, the newest']);
check('one known by the infotext\'s hash alone: no stand-in, and the prompt\'s tag is not renamed to it',
      [look('hash_only_v3').slice(0, 2), promptLine()], [['download', '↓'], 'a dog, <lora:HashOnly:0.6>']);
click(chip('standing_v3'));
check('a click puts the newest\'s tag in at the image\'s weight, and asks no download',
      [promptLine(), chipDownloads.length - standingDownloads], ['a dog, <lora:HashOnly:0.6>, <lora:standing_v3:0.5>', 0]);
for (const id of [101, 111, 121, 131]) delete missingAnswer.versions[id];
delete missingAnswer.hashes.gggg;
delete missingAnswer.hashes.hhhh;
click(row().querySelector('[data-chips-clear]'));
globalThis.fetch = fetchChips;

IMAGE.meta = { prompt: 'a lighthouse', steps: 20 };
MODEL.model_type = 'Checkpoint';
await send();
check('an image with nothing to chip shows no row', row(), null);

// ------------------------------------------------ found by the file's name
// A file Civitai does not know, or no sync has identified, has no Civitai id and no
// stored hash; the server finds it by its name instead, and the chips say
// some were matched so.
IMAGE.meta = {
    prompt: 'a cat', negativePrompt: 'blurry', steps: 20,
    resources: [{ type: 'lora', name: 'add_detail_again', hash: 'AAAA' },
                { type: 'lora', name: 'Ghibli_v6', weight: 0.8 }],
    hashes: { 'lora:Ghibli_v6': '58549cc3d3' },
};
await send();
check('the image\'s LoRAs and embeddings are asked for by name too, with their hashes',
      JSON.parse(resourcesAsked[resourcesAsked.length - 1]?.get('names') || '[]'),
      [{ name: 'add_detail_again', hash: 'AAAA' }, { name: 'Ghibli_v6', hash: '58549cc3d3' }]);
check('and the hash the image keeps apart is asked for as a hash too',
      resourcesAsked[resourcesAsked.length - 1]?.get('hashes'), 'aaaa,58549cc3d3');
check('with every chip found by id or hash, no note', Boolean(row()?.querySelector('.mm-resource-chips-note')), false);
library.names = { ghibli_v6: { version_id: null, file_stem: 'Ghibli_v6', file_type: 'LORA' } };
await send();
await waitFor('the chips again', () => Boolean(chip('Ghibli_v6')));
check('one found by its name is a file you have: no missing note', note('Ghibli_v6') ?? null, null);
check('and a small note under the chips says some were matched by name',
      row()?.querySelector('.mm-resource-chips-note')?.textContent,
      'Some LoRAs and embeddings are matched by name, not by hash.');
delete library.names;
click(row().querySelector('[data-chips-clear]'));

// ------------------------------------ a resource in both prompts (#294)
// A press took it out of the positive prompt alone: the chip stayed filled, as
// if nothing had happened, and once it was out of both it came back in the
// negative one alone. One press takes it out of both now, and the next puts
// it back into each prompt the image had it in, with its own tag there.
const typed = (box, text) => { box.value = text; box.dispatchEvent(new window.Event('input', { bubbles: true })); };
const both = (name) => [positiveBox.value, negativeBox.value, chip(name).classList.contains('active')];
IMAGE.meta = {
    prompt: 'a cat, <lora:add_detail:0.8>, easynegative', steps: 20,
    negativePrompt: 'blurry, <lora:add_detail:-0.5>, easynegative',
    resources: [{ type: 'lora', name: 'add_detail', hash: 'AAAA' }, { type: 'embed', name: 'easynegative', hash: 'bbbb' }],
};
await send();
await waitFor('the chips of both', () => Boolean(chip('add_detail')));
check('each chip\'s tooltip says it is in both prompts', ['add_detail', 'easynegative'].map((n) => /both prompts/.test(chip(n).title)),
      [true, true]);
check('a LoRA\'s gives the positive prompt\'s weight', /weight 0\.8,/.test(chip('add_detail').title), true);
// Gradio takes a box's new text from its input event alone.
const told = [];
const hear = { positive: () => told.push('positive'), negative: () => told.push('negative') };
positiveBox.addEventListener('input', hear.positive);
negativeBox.addEventListener('input', hear.negative);
click(chip('add_detail'));
check('each prompt box is told of the press', told, ['positive', 'negative']);
positiveBox.removeEventListener('input', hear.positive);
negativeBox.removeEventListener('input', hear.negative);
check('a LoRA in both prompts: one press takes it out of both, and the chip empties', both('add_detail'),
      ['a cat, easynegative', 'blurry, easynegative', false]);
click(chip('add_detail'));
check('the next puts it back into both, each with its own weight', both('add_detail'),
      ['a cat, easynegative, <lora:add_detail:0.8>', 'blurry, easynegative, <lora:add_detail:-0.5>', true]);
click(chip('easynegative'));
check('an embedding in both prompts: one press takes it out of both', both('easynegative'),
      ['a cat, <lora:add_detail:0.8>', 'blurry, <lora:add_detail:-0.5>', false]);
click(chip('easynegative'));
check('and the next puts it back into both', both('easynegative'),
      ['a cat, <lora:add_detail:0.8>, easynegative', 'blurry, <lora:add_detail:-0.5>, easynegative', true]);
typed(negativeBox, 'blurry');
click(chip('add_detail'));
click(chip('add_detail'));
check('taken out of the negative by hand, then two presses: back in both, as the image had it', both('add_detail'),
      ['a cat, easynegative, <lora:add_detail:0.8>', 'blurry, <lora:add_detail:-0.5>', true]);
// One the image had in one prompt alone goes back there (#293), whatever was typed meanwhile.
IMAGE.meta = { prompt: 'a cat', negativePrompt: 'blurry, <lora:add_detail:-0.5>', steps: 20,
               resources: [{ type: 'lora', name: 'add_detail', hash: 'AAAA' }] };
await send();
await waitFor('the chip of one', () => Boolean(chip('add_detail')));
click(chip('add_detail'));
check('a LoRA in the negative prompt alone comes out of it', both('add_detail'), ['a cat', 'blurry', false]);
click(chip('add_detail'));
check('and goes back into it with its tag, the positive prompt untouched', both('add_detail'),
      ['a cat', 'blurry, <lora:add_detail:-0.5>', true]);
typed(positiveBox, 'a cat, <lora:add_detail:1>');
click(chip('add_detail'));
check('typed into the positive prompt too: one press takes both out', both('add_detail'), ['a cat', 'blurry', false]);
click(chip('add_detail'));
check('and the next puts back the image\'s one alone', both('add_detail'), ['a cat', 'blurry, <lora:add_detail:-0.5>', true]);
click(row().querySelector('[data-chips-clear]'));

// ------------------------------------------- one of your own generations
// Sent back set up as it was made with, from its record - the checkpoint's
// preset, the checkpoint, exactly the modules it loaded - the same for every
// kind of model. Pasting the infotext alone did none of it: Neo ignores an
// infotext's checkpoint and modules by default, so an SD 1.5 image sent after
// an Anima one kept the Anima model and its encoders.
async function sendGeneration(id, meta = {}) {
    events.length = 0;
    await sendInfotext({ infotext: 'a lighthouse at dusk\nSteps: 20', mode: 'txt2img', meta, generationId: id });
    await whenSendSettled();
}
const moduleChanges = () => events.filter((e) => e.startsWith('module'));
preset.querySelector('input').value = 'flux';
generationPlan = { success: true, preset: 'flux', checkpoint: '_Flux/flux1.safetensors [aa6ba2ab9f]',
                   checkpoint_missing: null, target: ['clip_l.safetensors', 'ae.safetensors'], modules_missing: [] };
commits.txt2img_scheduler = 'Beta';
await sendGeneration(299);
check('a generation is sent with the modules it loaded, exactly', selected().sort(),
      ['ae.safetensors', 'clip_l.safetensors']);
// Its schedule type - Automatic for one its infotext names none of (#138) - is
// the loader's, in the paste's own event (#302, send_text_test.py): the page
// leaves the dropdown as the last Send left it.
check('a generation\'s schedule type is the loader\'s: the page chooses none', commits.txt2img_scheduler, 'Beta');
generationPlan = { success: true, preset: 'sd', checkpoint: '_SD_1.5/cyberrealistic.safetensors [bdfc5bafd3]',
                   checkpoint_missing: null, target: [], modules_missing: [] };
modulesFrom = checkpointModules.length;
const genPlansFrom = popupAtGenPlan.length;
const genPresetsFrom = popupAtPreset.length;
const genCheckpointsFrom = popupAtCheckpoint.length;
await sendGeneration(263);
check('505. a generation\'s Send: the progress popup up as its plan is asked, and none as Forge\'s UI preset is '
      + 'switched or its checkpoint pressed',
      [popupAtGenPlan.slice(genPlansFrom), popupAtPreset.slice(genPresetsFrom), popupAtCheckpoint.slice(genCheckpointsFrom)],
      [[true], [false], [false]]);
// A popup over Forge's controls is one a stop or a choice can leave up, holding every later
// focus Send needs: what follows would crash before this check's failure is said (#493).
if ([...popupAtPreset.slice(genPresetsFrom), ...popupAtCheckpoint.slice(genCheckpointsFrom)].some(Boolean)) done();
check('one made with another model switches the preset, then the checkpoint, before the paste',
      events.filter((e) => /^(preset|checkpoint|paste)/.test(e)),
      ['preset:sd', 'checkpoint:_SD_1.5/cyberrealistic.safetensors [bdfc5bafd3]', 'paste']);
check('and hands Forge an empty list of modules with it, which Neo needs to change the checkpoint (#430)',
      modulesSince(modulesFrom), [[true, 0]]);
check('and one that loaded no modules takes out the ones left from before', [selected(), moduleChanges().length],
      [[], 2]);
check('Forge holding what was sent, nothing is said', document.querySelector('.mm-notice'), null);

// Its checkpoint not in the library - deleted since, or one Sync images found
// in the text alone (#233): sent with whatever Forge has loaded, the image
// could not come out as it was. Send stops and opens Resources, to download
// it, as a Civitai image's does (#134).
generationPlan = { success: true, preset: null, checkpoint: null, checkpoint_missing: 'gone_model',
                   target: [], modules_missing: [] };
await sendGeneration(300, { resources: [{ type: 'Checkpoint', name: 'gone_model', weight: null, hash: '1ce84e0c8c' }] });
const stopped = document.querySelector('.mm-resources-modal');
check('a generation whose checkpoint is not in the library is not sent: Resources opens, saying why',
      [Boolean(stopped), (stopped?.querySelector('.mm-banner')?.textContent || '').includes('gone_model'),
       stopped?.querySelector('[data-action="resources.sendAgain"]')?.disabled, events.includes('paste'),
       events.some((e) => e.startsWith('checkpoint'))],
      [true, true, true, false, false]);
document.querySelectorAll('#mm_meta_modal').forEach((n) => n.close());
// In the library, but in a folder only the other WebUI loads: said so, as a
// Civitai image's send says it - not "download it".
generationPlan = { success: true, preset: null, checkpoint: null, checkpoint_missing: 'theirs.safetensors',
                   checkpoint_problem: { reason: 'elsewhere', name: 'theirs.safetensors', path: 'D:/other/theirs.safetensors' },
                   target: [], modules_missing: [] };
await sendGeneration(300, { resources: [{ type: 'Checkpoint', name: 'theirs', weight: null, hash: '1ce84e0c8c' }] });
check('a generation whose checkpoint is in a folder this WebUI does not load: not sent, and said where',
      [(document.querySelector('.mm-resources-modal .mm-banner')?.textContent || '').includes('a folder this WebUI does not load'),
       events.includes('paste')], [true, false]);
document.querySelectorAll('#mm_meta_modal').forEach((n) => n.close());
// One Forge does not list yet: refreshed and sent, as a gallery's (#323).
const genRefreshes = forgeRefreshButtons(document, window);
document.getElementById('forge_refresh_checkpoint').addEventListener('click', () => events.push('refresh'));
const genNotListed = { success: true, preset: null, checkpoint: null, checkpoint_missing: 'mine.safetensors',
                       checkpoint_problem: { reason: 'not_listed', name: 'mine.safetensors',
                                             path: 'C:/models/Stable-diffusion/mine.safetensors' },
                       target: [], modules_missing: [] };
const genListed = { success: true, preset: null, checkpoint: 'mine.safetensors [1ce84e0c8c]', checkpoint_missing: null,
                    target: [], modules_missing: [] };
generationPlan = genNotListed;
const genNotListedFrom = popupAtGenPlan.length;
const genNow = setInterval(() => {
    generationPlan = genRefreshes.includes('checkpoints') ? genListed : genNotListed;
}, 5);
await sendGeneration(300, { resources: [{ type: 'Checkpoint', name: 'mine', weight: null, hash: '1ce84e0c8c' }] });
clearInterval(genNow);
check('a generation whose checkpoint Forge does not list yet: Forge\'s refresh pressed, then sent with it, no dialog',
      [events.filter((e) => /^(refresh|checkpoint|paste)/.test(e)), document.querySelector('.mm-resources-modal')],
      [['refresh', 'checkpoint:mine.safetensors [1ce84e0c8c]', 'paste'], null]);
check('505. a generation\'s: both asks of its plan, before Forge\'s refresh and after it, under the progress popup',
      popupAtGenPlan.slice(genNotListedFrom), [true, true]);
document.getElementById('forge_refresh_checkpoint')?.remove();
document.getElementById('txt2img_lora_extra_refresh_internal')?.remove();
generationPlan = { success: true, preset: null, checkpoint: null, checkpoint_missing: null,
                   target: [], modules_missing: ['qwen_image_vae.safetensors'] };
await sendGeneration(300);
const missingNote = document.querySelector('.mm-notice')?.textContent || '';
check('a module that is gone is said, by name, and the rest still sent',
      [missingNote.includes('qwen_image_vae.safetensors'), events.includes('paste')], [true, true]);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
// The box is made to hold the plan's list, so what was selected for the
// missing kind goes, and the notice says so: it once said it was kept (#232).
async function selectFirst(labels) {
    Array.from(modules.querySelectorAll('.token .token-remove')).forEach((b) => b.click());
    for (const label of labels) {
        modules.querySelector('input').dispatchEvent(new window.Event('input', { bubbles: true }));
        modules.querySelector(`[aria-label="${label}"]`).dispatchEvent(new window.Event('mousedown', { bubbles: true }));
    }
}
await selectFirst(['ae.safetensors', 'clip_l.safetensors']);
const boxBefore = selected();
await sendGeneration(300);
check('232. a module that is gone: said not selected, as the box keeps nothing of what it held',
      [boxBefore, selected(), document.querySelector('.mm-notice')?.textContent],
      [['ae.safetensors', 'clip_l.safetensors'], [],
       'This generation was made with qwen_image_vae.safetensors, which Forge does not list any more, '
       + 'so it is not selected; the rest is sent.']);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
// A ComfyUI image whose workflow named a file Forge does not list: the
// family's pick in its place, named (#232); a Civitai image's, as before.
const insteadNotes = () => Array.from(document.querySelectorAll('.mm-notice')).map((n) => n.textContent);
generationPlan = { success: true, preset: null, checkpoint: null, checkpoint_missing: null,
                   target: ['clip_l.safetensors', 't5xxl_fp8.safetensors'], modules_missing: [],
                   modules_not_found: ['t5xxl_fp16.safetensors'], modules_instead: ['t5xxl_fp8.safetensors'] };
await sendGeneration(300);
check('232. a named file not listed: said, with the file Send selected in its kind\'s place',
      insteadNotes().includes('This image was made with t5xxl_fp16.safetensors, which Forge does not list, so it is '
                              + 'not selected. Send selected t5xxl_fp8.safetensors for what this model needs.'), true);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
generationPlan = { ...generationPlan, modules_instead: undefined };
await sendGeneration(300);
check('232. and with no stand-in: the sentence as a Civitai image\'s',
      insteadNotes().includes('This image was made with t5xxl_fp16.safetensors, which Forge does not list, so it is '
                              + 'not selected.'), true);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

// Its LoRAs and embeddings as chips, as a Civitai image's Send shows them:
// the server lists your images' resources as a Civitai image's, from the
// record - what Forge loaded, at its weight - and the infotext's hashes.
generationPlan = { success: true, preset: null, checkpoint: null, target: [], modules_missing: [] };
await sendGeneration(301, { prompt: 'a lighthouse <lora:add_detail:0.6>', resources: [
    { type: 'lora', name: 'add_detail', weight: 0.6, hash: 'aaaa' },
    { type: 'embedding', name: 'easynegative', weight: null, hash: 'bbbb' },
    { type: 'lora', name: 'gone_lora', weight: 0.8, hash: 'cccc' }] });
await waitFor('its chips', () => row() && chip('gone_lora')?.dataset.state === 'download');
check('a generation sent shows its LoRAs and embeddings as chips, found by their hashes',
      [look('add_detail').slice(0, 2), look('easynegative').slice(0, 2), look('gone_lora').slice(0, 2)],
      // gone_lora's hash is hash_only's, whose download failed above: marked so.
      [['have', '✓'], ['have', '✓'], ['download', '!']]);
await sendGeneration(302, {});
check('one that used none leaves none behind from the one before', row(), null);
generationPlan = null;

// ------------------------------------------------ the original Forge
// ------------------------------------------------- a slow preset change
// Forge answers a preset change from the server - its sampler, steps, size and
// CFG, then, chained on that, its checkpoint and modules - and each lands when
// the server is done. The send gave it a fixed 600 ms; a Krea model's took
// longer, and the preset's defaults landed on top of the image's settings.
forgeDelay = 300;
forgeAnswersPreset = () => {
    globalThis.fetch('/run/predict').then(() => {
        events.push('forge:defaults');
        return globalThis.fetch('/run/predict');
    }).then(() => events.push('forge:modules'));
};
preset.querySelector('input').value = 'sd';
plan = { success: true, preset: 'flux', manage_modules: false, select: [], missing: [] };
await send();
check('a slow preset change is waited out: its defaults and modules land before the image\'s settings',
      events.filter((e) => /^(preset|forge|paste)/.test(e)), ['preset:flux', 'forge:defaults', 'forge:modules', 'paste']);
forgeAnswersPreset = null;
forgeDelay = 0;

// Where Gradio's config names the events a preset change runs, Send waits
// for exactly those (#302): Neo's change and the call that follows it on
// success - not the LoRA lists' refresh a script step presses after them,
// which sets no field Send sets, nor a quiet spell. 400 ms of quiet was most
// of a switch's 0.94 s.
window.gradio_config = { components: [{ id: 11, props: { elem_id: 'forge_ui_preset' } }, { id: 50, props: {} }],
                         dependencies: [
    { id: 0, targets: [[11, 'change']], backend_fn: true, trigger_after: null },                // on_preset_change
    { id: 1, targets: [], backend_fn: true, trigger_after: 0, trigger_only_on_success: true },  // the preset's checkpoint and modules
    { id: 2, targets: [], backend_fn: false, trigger_after: 1 },                                // clickLoraRefresh, a script
    { id: 3, targets: [[50, 'click']], backend_fn: true, trigger_after: null }] };             // the refresh it presses
const call = (fn) => globalThis.fetch('/run/predict', { method: 'POST', body: JSON.stringify({ fn_index: fn }) });
Object.assign(eventDelay, { 0: 100, 1: 100, 3: 1500 });
forgeAnswersPreset = () => {
    call(0).then((answer) => {
        events.push('forge:defaults');
        if (!answer.ok) return null;
        return call(1).then(() => {
            events.push('forge:modules');
            call(3).then(() => events.push('forge:refreshed'));
        });
    });
};
preset.querySelector('input').value = 'sd';
await send();
check('Forge\'s own events for the preset waited for, and no more: the LoRA lists still refreshing as the image goes in',
      events.filter((e) => /^(preset|forge|paste)/.test(e)), ['preset:flux', 'forge:defaults', 'forge:modules', 'paste']);
await new Promise((r) => setTimeout(r, 1600));
// The preset's change failing: what follows on success never runs, and the
// wait ends with it rather than at its limit.
eventFails.add(0);
preset.querySelector('input').value = 'sd';
let started = Date.now();
await send();
check('a failed preset change ends the wait at once, not at its limit',
      [events.filter((e) => /^(preset|forge|paste)/.test(e)), Date.now() - started < window.mmTiming.presetMax],
      [['preset:flux', 'forge:defaults', 'paste'], true]);
eventFails.clear();
for (const fn of Object.keys(eventDelay)) delete eventDelay[fn];
forgeAnswersPreset = null;
delete window.gradio_config;

// The extension runs in the original Forge too, whose UI preset is a row of
// radio buttons (sd, xl, flux, all) rather than Neo's dropdown. The send
// typed into it as if it were a dropdown, clearing the first radio's value.
preset.remove();
const radios = document.createElement('div');
radios.id = 'forge_ui_preset';
for (const value of ['sd', 'xl', 'flux', 'all']) {
    const label = document.createElement('label');
    label.innerHTML = `<input type="radio" name="forge-ui" value="${value}"${value === 'sd' ? ' checked' : ''}>`;
    const radio = label.querySelector('input');
    // A browser checks the one clicked and unchecks the rest; the harness does not.
    radio.click = () => {
        radios.querySelectorAll('input').forEach((r) => { r.checked = r === radio; });
        events.push(`preset:${value}`);
    };
    radios.appendChild(label);
}
document.body.appendChild(radios);
const radioValues = () => Array.from(radios.querySelectorAll('input')).map((r) => r.value);
const checkedPreset = () => radios.querySelector('input:checked')?.value;

plan = { success: true, preset: 'xl', manage_modules: false, select: [], missing: [] };
await send();
check('a radio preset control is switched by pressing the preset\'s own button',
      [checkedPreset(), events[0]], ['xl', 'preset:xl']);
check('without touching any button\'s value', radioValues(), ['sd', 'xl', 'flux', 'all']);
check('and the image is still sent after it', events.includes('paste'), true);

plan = { ...plan, preset: 'qwen' };
await send();
check('a preset the original Forge does not have is left alone',
      [checkedPreset(), radioValues(), events.some((e) => e.startsWith('preset'))],
      ['xl', ['sd', 'xl', 'flux', 'all'], false]);
check('and the send goes on without it', events.includes('paste'), true);

// ------------------------------------------------ a prompt wrapped in quotes
// ------------------------------------------- named only in the prompt (#179)
// A LoRA in a <lora:...> tag and an embedding as a word, that no resource
// lists, got no chip: whether Forge would find them, nothing said. Found as
// Forge finds them now - and an embedding Forge skips for the send's model,
// made for another kind, says so: green only for what Forge loads.
library.names = { prompt_only: { version_id: 31, file_stem: 'prompt_only', file_type: 'LORA' },
                  no_weight: { version_id: 35, file_stem: 'no_weight', file_type: 'LORA' } };
library.embeddings = [
    { version_id: 32, file_stem: 'easynegative', file_type: 'TextualInversion', architecture: 'sd' },
    { version_id: 33, file_stem: 'negativeXL_D', file_type: 'TextualInversion', architecture: 'xl' },
    { version_id: 34, file_stem: 'unread_kind', file_type: 'TextualInversion', architecture: null }];
const promptOnly = async (embeddings) => {
    plan = { success: true, preset: 'xl', model_class: 'SDXL', embeddings, manage_modules: false,
             select: [], missing: [] };
    resourcesAsked.length = 0;
    IMAGE.meta = { prompt: 'a cat, <lora:prompt_only:0.6>, <lora:no_weight>, <lora:not_here:1>, <LORA:shouted:1>',
                   negativePrompt: 'easynegative, negativeXL_D, unread_kind', steps: 20 };
    await send();
    await waitFor('the chips', () => row() && !row().querySelector('.mm-resource-chips-loading'));
};
await promptOnly('xl');
const asked = resourcesAsked[0];
check('an image listing no resource still asks, with the LoRAs its prompt names alone',
      JSON.parse(asked?.get('names') || '[]').map((n) => n.name), ['prompt_only', 'no_weight', 'not_here']);
check('a tagged LoRA the library has: a chip, at the tag\'s weight',
      [look('prompt_only').slice(0, 2), /weight 0\.6/.test(chip('prompt_only')?.title || '')], [['have', '✓'], true]);
check('a tag with no weight is at 1, as Forge takes it', /weight 1\b/.test(chip('no_weight')?.title || ''), true);
check('one the library lacks: not in the library, and nothing to download',
      [look('not_here').slice(0, 2), note('not_here')], [['unavailable', '⊘'], 'not in the library']);
check('<LORA:...> is no tag to Forge, and no chip', !!chip('shouted'), false);
check('a library embedding the negative prompt names as a word: a chip, in the negative',
      [!!chip('negativeXL_D'), /negative prompt/.test(chip('negativeXL_D')?.title || '')], [true, true]);
check('with an SDXL model, an SDXL embedding is in the library, and Forge uses it',
      look('negativeXL_D').slice(0, 2), ['have', '✓']);
check('an SD 1.x one is skipped, and says so - still in and out of the prompt by a click',
      [look('easynegative').slice(0, 2), note('easynegative'), chip('easynegative')?.disabled],
      [['unavailable', '⊘'], 'made for SD 1.x; this checkpoint takes SDXL embeddings', false]);
// Which is not known is said: "not known if this model uses it" was both,
// and "this model" read as the embedding's own (#208).
check('one whose kind no sync has read: made for an unknown model', [look('unread_kind').slice(0, 2), note('unread_kind')],
      [['unavailable', '?'], 'made for an unknown model, may be skipped']);
resourcesAsked.length = 0;
IMAGE.meta = { prompt: 'a cat', negativePrompt: 'negativeXL_D', steps: 20 };
await send();
await waitFor('the chips', () => row() && !row().querySelector('.mm-resource-chips-loading'));
check('a prompt naming nothing but an embedding\'s word is asked about too, and has its chip',
      [resourcesAsked.length, !!chip('negativeXL_D')], [1, true]);
await promptOnly('sd');
check('with a model that loads SD 1.x embeddings - Flux, by Forge\'s code - the other way round',
      [look('easynegative').slice(0, 2), look('negativeXL_D').slice(0, 2)], [['have', '✓'], ['unavailable', '⊘']]);
check('and says so by the embeddings the checkpoint takes, not "this SD 1.x model" of a Flux one',
      note('negativeXL_D'), 'made for SDXL; this checkpoint takes SD 1.x embeddings');
await promptOnly(null);
check('a checkpoint whose embeddings are not known: the embedding\'s kind, and that it may be skipped',
      [look('easynegative').slice(0, 2), note('easynegative'), note('unread_kind')],
      [['unavailable', '?'], 'made for SD 1.x, may be skipped with this checkpoint', 'made for an unknown model, may be skipped']);
await promptOnly('none');
check('with one that loads none, each says it is not used', note('negativeXL_D'), 'not used with this model');
// A tag holding more than a number (#202): its chip says it, and a press out
// and back puts it in whole, where its first number alone went back.
plan = { success: true, preset: 'xl', model_class: 'SDXL', embeddings: 'xl', manage_modules: false, select: [], missing: [] };
IMAGE.meta = { prompt: 'a cat, <lora:prompt_only:1.25@0,0@0.5>', steps: 20 };
await send();
await waitFor('the chips', () => row() && !row().querySelector('.mm-resource-chips-loading'));
check('a scheduled tag\'s chip says its weight as the image wrote it',
      /weight 1\.25@0,0@0\.5/.test(chip('prompt_only')?.title || ''), true);
click(chip('prompt_only'));
const scheduledOut = positiveBox.value;
click(chip('prompt_only'));
check('a press takes it out, the next puts it back whole', [scheduledOut, positiveBox.value],
      ['a cat', 'a cat, <lora:prompt_only:1.25@0,0@0.5>']);

// The image's version of an embedding here is missing, its file of the same
// name (#503): a green chip and a yellow one were drawn for one word.
// Answered here: the stand-in for missing resources above is another part's.
const fetchSameName = globalThis.fetch;
globalThis.fetch = async (url, ...rest) => (String(url).includes('/model-manager/missing-resources')
    ? { ok: true, json: async () => ({ success: true, hashes: {},
                                       versions: { 502: { file_stem: 'negativeXL_D', file_type: 'TextualInversion', model_id: 501 } } }) }
    : fetchSameName(url, ...rest));
const otherVersion = async (embeddings) => {
    plan = { success: true, preset: 'xl', model_class: 'SDXL', embeddings, manage_modules: false, select: [], missing: [] };
    IMAGE.meta = { prompt: 'a cat', negativePrompt: 'blurry, negativeXL_D', steps: 20,
                   civitaiResources: [{ type: 'TextualInversion', modelVersionId: 502, modelId: 501,
                                        name: 'Negative XL', modelVersionName: 'v2' }] };
    await send();
    await waitFor('the chips', () => row() && !row().querySelector('.mm-resource-chips-loading'));
};
await otherVersion('xl');
const drawn = () => Array.from(row().querySelectorAll('.mm-resource-chip-name')).map((b) => b.textContent.trim());
check('one chip for the word, and green', [drawn(), look('negativeXL_D')],
      [['negativeXL_D'], ['have', '✓', true]]);
const OTHER = 'your file is another version than the image\'s, v2';
check('saying under the chips, and on hover, that it is another version',
      [note('negativeXL_D'), chip('negativeXL_D')?.title.includes(OTHER),
       row().querySelector('.mm-resource-chip-status')?.dataset.state], [OTHER, true, 'have']);
click(chip('negativeXL_D'));
const takenOut = negativeBox.value;
click(chip('negativeXL_D'));
check('a press takes the word out, the next puts it back', [takenOut, negativeBox.value], ['blurry', 'blurry, negativeXL_D']);
await otherVersion('sd');
check('one Forge skips with this checkpoint says that instead', note('negativeXL_D'),
      'made for SDXL; this checkpoint takes SD 1.x embeddings');
globalThis.fetch = fetchSameName;
delete library.names;
delete library.embeddings;

// A prompt Civitai stored in quotes is the server's to unquote (#302): send_text_test.py.

// A pick's usual settings, ticked in the Resources dialog (#378): `usual:
// true` in the source beside the pick, never the values; unticked, none.
const usualSources = [];
for (const usual of [{ name: 'Mine v1' }, null]) {
    const from = loaderAsked.length;
    await sendGalleryImage({ img: IMAGE, model: MODEL, version: MODEL, useCheckpoint: 'mine.safetensors [aa]',
                            imageModel: 9, usual });
    await waitFor('the pick\'s send', () => loaderAsked.slice(from).some((r) => r.source !== undefined));
    usualSources.push(sourceAsked());
}
check('17. a Civitai image sent with a pick, ticked: `usual: true` beside it, no values; unticked, none',
      usualSources.map((s) => [s?.use_checkpoint, s?.usual, 'steps' in (s || {})]),
      [['mine.safetensors [aa]', true, false], ['mine.safetensors [aa]', undefined, false]]);

// ------------------------------------ a weight Forge's paste cannot read (#315)
// The plan names it (send.prompt_problem, forge_modules_test.py): Send asks
// before anything in Forge changes - no preset, no checkpoint, no paste - and
// goes on only on Send with these, with `mend` in the paste's source.
const PROBLEM = { weights: [{ was: '(stormy sky:.1.1)', now: '(stormy sky:1.1)', negative: false }], mendable: true,
                  error: "could not convert string to float: '.1.1'" };
const weightDialogs = [];
const watchDialogs = new window.MutationObserver((records) => records.forEach((r) => r.addedNodes.forEach((n) => {
    if (n.matches?.('dialog.mm-question') && !n.matches('.mm-progress')) weightDialogs.push(n);
    if (n.matches?.('dialog.mm-progress')) progressOpened.push(n);
})));
const progressOpened = [];
watchDialogs.observe(document.body, { childList: true });
const openWeightDialog = () => weightDialogs.find((d) => d.isConnected && d.open);
const clickOn = (element) => element?.dispatchEvent(new window.Event('click', { bubbles: true }));
const answers = {
    skip: (d) => clickOn(d?.querySelector('[data-value="skip"]')),
    escape: () => escape(),
    beside: (d) => clickOn(d),
    send: (d) => clickOn(d?.querySelector('[data-value="send"]')),
};
const asSeen = (d) => ({
    title: d.querySelector('h3')?.textContent,
    message: [...d.querySelectorAll('.mm-question-message')].map((m) => m.textContent),
    rows: [...d.querySelectorAll('.mm-question-list li')].map((li) => li.textContent.replace(/\s+/g, ' ').trim()),
    buttons: [...d.querySelectorAll('[data-answer]')].map((b) => b.textContent),
    progressOpen: [...document.querySelectorAll('dialog.mm-progress')].some((p) => p.open),
});
async function sendRefused(answer, { problem = PROBLEM, into = null, extra = {} } = {}) {
    plan = { ...listedNow, preset: 'flux', ...extra, prompt_problem: problem };
    events.length = 0;
    notices_().forEach((n) => n.remove());
    const from = loaderAsked.length;
    const dialogsFrom = weightDialogs.length;
    const sending = sendGalleryImage({ img: IMAGE, model: MODEL, version: MODEL, ...(into ? { into } : {}) });
    await waitFor('the question, or a notice', () => openWeightDialog() || notices_().length);
    const shown = openWeightDialog();
    const seen = shown ? { ...asSeen(shown), before: events.filter((e) => /^(preset|checkpoint|paste)/.test(e)) } : null;
    if (shown) answers[answer](shown);
    await sending;
    await whenSendSettled();
    return { seen, dialogs: weightDialogs.length - dialogsFrom,
             after: events.filter((e) => /^(preset|checkpoint|paste)/.test(e)),
             sources: loaderAsked.slice(from).filter((r) => r.source !== undefined).map((r) => r.source),
             notices: notices_().map((n) => n.textContent) };
}
const refusedSkip = await sendRefused('skip');
check('315. a weight Forge cannot read: asked before the preset, the checkpoint and the paste - none of them yet',
      refusedSkip.seen?.before, []);
check('    the question names it as written and its closest number, Don\'t send first',
      [refusedSkip.seen?.title, refusedSkip.seen?.rows, refusedSkip.seen?.buttons],
      ['Forge cannot read a weight in this image\'s prompt', ['(stormy sky:.1.1) sent as (stormy sky:1.1)'],
       ['Don\'t send', 'Send with this']]);
check('    and says what goes where: the paste fails as it is; the closest number, in what goes to txt2img',
      refusedSkip.seen?.message,
      ['Forge reads the number after a colon as how much a word counts, and it cannot read this one as a number. '
       + 'Sent as it is, Forge\'s paste fails and nothing is sent.',
       'Send can put the closest number in its place, in what it sends to txt2img. The image itself is not changed.']);
check('    Don\'t send: nothing in Forge changes, nothing pasted', [refusedSkip.after, refusedSkip.sources], [[], []]);
for (const how of ['escape', 'beside']) {
    const refused = await sendRefused(how);
    check(`    ${how === 'escape' ? 'Esc' : 'a click beside it'}: the same`, [refused.after, refused.sources], [[], []]);
}
const refusedSend = await sendRefused('send');
check('    Send with these: the send goes on - the preset, the checkpoint, the paste - with mend in its source',
      [refusedSend.after.some((e) => e.startsWith('preset')), refusedSend.after.includes('paste'),
       refusedSend.sources.at(-1)?.mend], [true, true, true]);
const notMendable = await sendRefused('skip', { problem: { ...PROBLEM, mendable: false } });
check('    where the closest numbers would not help: no number offered, Don\'t send alone',
      [notMendable.seen?.rows, notMendable.seen?.buttons, notMendable.seen?.message?.[1]],
      [['(stormy sky:.1.1)'], ['Don\'t send'],
       'Forge cannot read this image\'s text even with the closest number in its place, so it cannot be sent.']);
const unnamed = await sendRefused('skip', { problem: { weights: [], mendable: false, error: 'could not convert string to float: \'..\'' } });
check('    a refusal naming no weight: no question, the notice, nothing in Forge changed',
      [unnamed.dialogs, unnamed.notices, unnamed.after],
      [0, ['Not sent: Forge\'s paste cannot read this image\'s text (could not convert string to float: \'..\'). '
           + 'Nothing in Forge was changed.'], []]);
const intoPrompt315 = document.createElement('div');
intoPrompt315.id = 'img2img_prompt';
intoPrompt315.innerHTML = '<textarea></textarea>';
document.body.append(intoPrompt315);
const progressFrom = progressOpened.length;
const into = await sendRefused('send', { into: { mode: 0 } });
// The popup over each fetch alone (#493): the plan's before the question, the loader's and the picture's after it.
check('    into img2img: the same question, img2img named, the progress popup closed while it shows and opened again after',
      [into.seen?.message?.[1]?.includes('in what it sends to img2img'), into.seen?.progressOpen,
       progressOpened.length - progressFrom, into.sources.at(-1)?.mend], [true, false, 3, true]);
const progressLeftOpen = [...document.querySelectorAll('dialog.mm-progress')].some((p) => p.open);
// Into img2img its checkpoint gone: said only once the question has let the send go on.
const GONE = 'The checkpoint is no longer on disk.';
const keptSkip = await sendRefused('skip', { into: { mode: 0 }, extra: ownProblem('gone', 'C:/models/flux.safetensors') });
const keptSend = await sendRefused('send', { into: { mode: 0 }, extra: ownProblem('gone', 'C:/models/flux.safetensors') });
check('    into img2img, its checkpoint gone too: nothing said of it on Don\'t send; said after Send with these',
      [keptSkip.notices.some((n) => n.includes(GONE)), keptSend.notices.some((n) => n.includes(GONE))], [false, true]);
check('    and once that send has ended, no progress popup is left open', progressLeftOpen, false);
intoPrompt315.remove();
const several = await sendRefused('send', { problem: { weights: [PROBLEM.weights[0],
    { was: '(blurry:.0.4)', now: '(blurry:0.4)', negative: true }], mendable: true, error: PROBLEM.error } });
check('    two weights: both named, the negative prompt\'s saying so, and Send with these',
      [several.seen?.title, several.seen?.rows, several.seen?.buttons.at(-1)],
      ['Forge cannot read 2 weights in this image\'s prompts',
       ['(stormy sky:.1.1) sent as (stormy sky:1.1)', '(blurry:.0.4) in the negative prompt, sent as (blurry:0.4)'],
       'Send with these']);
const LONG = '(a lighthouse on a cliff above the sea at dusk, painted in oils, waves:.1.6)';
const long = await sendRefused('skip', { problem: { weights: [{ was: LONG, now: LONG.replace(':.1.6)', ':1.6)'),
    negative: false }], mendable: true, error: PROBLEM.error } });
check('    a long bracket: cut to its last 60 characters, … first, so the weight shows',
      long.seen?.rows?.[0], `…${LONG.slice(-59)} sent as …${LONG.replace(':.1.6)', ':1.6)').slice(-59)}`);
const i2v = await sendRefused('skip', { extra: { video: 'i2v' } });
check('    an image-to-video model\'s image: the question names img2img, where it would go',
      i2v.seen?.message?.[1]?.includes('in what it sends to img2img'), true);
// Stopped for its checkpoint as well: the Resources dialog first, no question
// yet; the question comes once, when the dialog's own Send is pressed.
const bothFrom = weightDialogs.length;
events.length = 0;
plan = { ...notListed, prompt_problem: PROBLEM };
// Not awaited: a question in the Resources dialog's way fails a check rather than holding the suite.
const stopping = gallerySend();
await waitFor('the Resources dialog, or a question', () => document.querySelector('.mm-resources-modal') || openWeightDialog());
const earlyQuestion = openWeightDialog();
if (earlyQuestion) answers.skip(earlyQuestion);
await stopping;
check('    with its checkpoint not listed too: the Resources dialog, and no question yet',
      [Boolean(document.querySelector('.mm-resources-modal')), weightDialogs.length - bothFrom,
       events.filter((e) => /^(checkpoint|paste)/.test(e))], [true, 0, []]);
if (document.querySelector('.mm-resources-modal')) {
    await tick('resources.chooseTick', false);
    plan = { ...listedNow, prompt_problem: PROBLEM };
    await waitFor('the dialog\'s Send', () => dialogSend() && !dialogSend().disabled);
    const pressing = act('resources.sendAgain', {});
    await waitFor('the question on the dialog\'s Send', () => openWeightDialog());
    answers.skip(openWeightDialog());
    await pressing;
    await whenSendSettled();
    check('    its Send pressed: the question, once; Don\'t send, and nothing pasted',
          [weightDialogs.length - bothFrom, events.filter((e) => /^(checkpoint|paste)/.test(e))], [1, []]);
    closeResources();
} else {
    check('    its Send pressed: the question, once - not reached, no Resources dialog opened', false, true);
}
// Send as…: the Resources dialog opens first, as it always does - not awaited,
// so a question in its way fails a check rather than holding the suite.
const chooseFrom = weightDialogs.length;
plan = { ...listedNow, preset: 'flux', prompt_problem: PROBLEM };
const choosing = sendGalleryImage({ img: IMAGE, model: MODEL, version: MODEL, choose: true });
await waitFor('the Resources dialog, or a question', () => document.querySelector('.mm-resources-modal') || openWeightDialog());
const chooseQuestion = openWeightDialog();
if (chooseQuestion) answers.skip(chooseQuestion);
await choosing;
check('    Send as…: the Resources dialog opens, no question (guard)',
      [Boolean(document.querySelector('.mm-resources-modal')), weightDialogs.length - chooseFrom], [true, 0]);
closeResources();
// A plan with no weight refused sends as before: no mend in its source (guard).
plan = { ...listedNow };
const plainFrom = loaderAsked.length;
await sendGalleryImage({ img: IMAGE, model: MODEL, version: MODEL });
await whenSendSettled();
const plainSource = loaderAsked.slice(plainFrom).filter((r) => r.source !== undefined).at(-1)?.source;
check('    a plan with nothing refused: sent with no mend in its source (guard)',
      [Boolean(plainSource), 'mend' in (plainSource || {})], [true, false]);
watchDialogs.disconnect();
plan = { ...listedNow };

// Only a Civitai Browser image's Send is `live` (#458): the Model Manager's
// asks its plan and hands its loader the source as before.
check('458. the Model Manager\'s Sends: no live in a plan asked, nor in a source the loader was handed (guard)',
      [planAsked.length > 0, planAsked.some((p) => p.has('live')),
       loaderAsked.some((r) => r.source && 'live' in r.source)], [true, false, false]);

done();
