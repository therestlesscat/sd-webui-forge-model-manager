/**
 * Send to txt2img or img2img: Forge set up for an image, then its settings
 * pasted as Forge's own PNG Info sends them (#91). A gallery image's Send
 * (sendGalleryImage) and one of your own generations' (sendInfotext) both
 * come here, from the Model Manager and the Generations tab alike - which
 * once sent only through the Model Manager's script, and so not at all
 * without it.
 *
 * Forge's VAE / Text Encoder control, its UI preset and the server's send
 * plan for a model, the sampler and scheduler an image names, its infotext
 * and the paste, and an image-to-video model's start frame. The LoRAs and
 * embeddings a send leaves under the prompt are chips.mjs's.
 *
 * Either send can go into one of img2img's modes instead (`into`, #299), the
 * picture itself with it: the ⋯ menu's Send to img2img, Sketch, Inpaint,
 * Inpaint sketch and Inpaint upload. Forge is set up as for any send, but a
 * checkpoint the library lacks is said rather than a stop - any image may be
 * worked on - and the server puts the picture in the mode's canvas.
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
const { TIMING, apiCall, escapeHtml, settingLink } = await shared('core.mjs');
const { goToTab, showTab, IMG2IMG_MODES, IMG2IMG_NAMES } = await shared('tabs.mjs');
const { originalMediaUrl, isVideoUrl, videoCopyUrl } = await shared('media.mjs');
const {
    collectResourceChips, renameLoraTags, resourceChipSources, fetchImageFiles, arrangeChips,
    showResourceChips, lookUpMissingChips, updateResourceChipStates,
} = await shared('chips.mjs');
const { videoFrames } = await shared('wan.mjs');
const { showImageResources, isAway, isCheckpoint, promptLoras } = await shared('resources.mjs');
const { refreshWebUiModelList, forgeCalls, eventsOf, stepsAfter, idle, answered } = await shared('forge.mjs');
const { ask, showProgress } = await shared('dialog.mjs');
const { ready, call } = await shared('calls.mjs');
const { showNotice } = await shared('notices.mjs');
const { noteSent } = await shared('sent_from.mjs');

// The highest Clip skip Send takes from an image (#339), which its notice links to (#320).
const CLIP_SKIP_MAX_SETTING = 'model_manager_send_clip_skip_max';
// What Send uses for a sampler or schedule type this WebUI lacks (#507), which its notice links to.
const STAND_INS_SETTING = 'model_manager_send_stand_ins';

/**
 * The ⋯ menu's sends into img2img (#299): each mode that takes a picture, by
 * Forge's number for it, in its order. Batch (5) takes folders and uploads:
 * #300's, from Select mode.
 */
export const IMG2IMG_SENDS = IMG2IMG_NAMES.slice(0, 5).map((name, mode) => ({ mode, label: `Send to ${name}` }));

/**
 * What a send relies on running, started with it by each tab that sends
 * (#182, #186): the chips kept under the prompt, the Resources dialog a
 * stopped send opens, and the watcher of Forge's calls its preset waits
 * read (forge.mjs, #321), and the notices' list of past ones (#357). Not
 * the downloads list: that runs with the tabs that download. The loading
 * module starts these.
 */
export const STARTS = ['chips.mjs', 'resources.mjs', 'forge.mjs', 'notices.mjs', 'checkpoint_pick.mjs',
                       'sent_from.mjs'];

/** Where a generation's settings go: back to the tab it was made in. */
export function sendTab(card) {
    return card?.mode === 'img2img' ? 'img2img' : 'txt2img';
}

/**
 * Send one image of your own generations - `imageId` - back to the tab it
 * was made in, `mode`, txt2img or img2img, as the Generations tab and this
 * one's generation cards both do.
 *
 * Forge is first set up as the generation was made with, from its record
 * (send.generation_plan): its checkpoint's UI preset, the checkpoint, and
 * once the controls are set exactly the modules it loaded - the same for
 * every kind of model. The infotext alone did none of it: Forge Neo ignores
 * the checkpoint and modules an infotext names by default, and an SD 1.5
 * image, naming no modules, left an Anima model's in place.
 *
 * Then the tab's loader is handed the generation as its source (#302): the
 * server sets a kept press (#7) back - every control Generate takes, hidden
 * ones too, the hires checkpoint, the refiner, with the image's own seed and
 * prompts - or pastes its infotext, corrected from the paths its record
 * kept, a replay that fails pasted too; the chips' renames applied to
 * either, from the pairs sent with it - always the image's own text (#236).
 * `own`: the version whose gallery it is sent from, for the Resources dialog
 * it opens (#479).
 *
 * @returns {Promise<boolean>} whether it could be sent
 */
export async function sendInfotext({ infotext, mode, meta = {}, generationId = null, imageId = null,
                                     useCheckpoint = null, imageModel = null, into = null,
                                     choose = false, usual = null, own = null }) {
    // Into img2img (#299), the image's own file with it: any image goes,
    // with no infotext too.
    const sending = into ? { mode: Number(into.mode), picture: { generation_image: Number(imageId) },
                             width: into.width ?? null, height: into.height ?? null } : null;
    if ((generationSendRefusal({ infotext, meta }) && !sending) || generationId === null || generationId === undefined) return false;
    meta = meta || {};
    // `usual`: the pick's usual settings, ticked in the Resources dialog (#378) - `{ name }`, the pick as it says it.
    const pick = useCheckpoint ? { checkpoint: useCheckpoint, imageModel, usual } : null;
    const askPlan = () => fetchGenerationPlan(generationId, pick, { imageId, into: Boolean(sending) });
    // Under the popup while the plan is asked (#505), closed before the
    // dialog, a question or Forge's switch (#493).
    const plan = await underPopup(PLANNING, async () => whenListed(await askPlan(), askPlan));
    // The server builds what is set (#302): with no plan, there is nothing to send.
    if (!plan) {
        showNotice('Could not send: the server did not answer.');
        return false;
    }
    // Its checkpoint is not in the library - gone since, or a sync found none
    // (#233): sent with whatever Forge has loaded, the image cannot come out
    // as it was. So Send stops, and opens Resources to download it, as a
    // Civitai image's does (#134), or to pick one of yours (#377).
    const problem = plan.checkpoint_problem
        || (plan.checkpoint_missing ? { reason: 'missing', name: plan.checkpoint_missing } : null);
    const again = { infotext, mode, meta, generationId, imageId, into, own };
    if (choose && !pick) {
        // Asked to choose (#377): the dialog opens with the list, whatever the plan said.
        const note = problem ? checkpointNote(problem) || checkpointNote({ ...problem, reason: 'missing' }) : '';
        const send = generationSendLine(again, { opened: 'choose', problem, goesOn: Boolean(problem && sending) });
        if (problem?.reason === 'not_listed') refreshWebUiModelList();
        await showImageResources({ meta }, own, { note, send, recheck: problem?.reason === 'not_listed' });
        return false;
    }
    // Into img2img a checkpoint problem is said, not a stop: said once the
    // question below (#315) has let the send go on, never for one that did not.
    const kept = problem && sending ? keptCheckpointNote(problem) : null;
    if (problem && !sending) {
        // Why, as a Civitai image's send says it (stopForCheckpoint): not in
        // the library, in a folder only the other WebUI loads, or not listed yet.
        const note = checkpointNote(problem) || checkpointNote({ ...problem, reason: 'missing' });
        const listing = problem.reason === 'not_listed';
        if (listing) refreshWebUiModelList();
        console.log('[ModelManager] Not sent:', note);
        const send = generationSendLine(again, { opened: 'stop', problem });
        if (!await showImageResources({ meta }, own, { note, send, recheck: listing })) showNotice(note);
        return false;
    }
    // A weight Forge's paste cannot read (#315): asked before anything in Forge changes.
    const mend = plan.prompt_problem ? await weightQuestion(plan.prompt_problem, sending ? 'img2img' : sendTab({ mode }))
        : false;
    if (plan.prompt_problem && !mend) return false;
    if (kept) showNotice(kept, { info: true });
    // An image read from ComfyUI's workflow sent with another checkpoint is
    // told so first (#232): its data is its own, the checkpoint is not.
    const workflow = readFrom(meta).includes('workflow');
    if (workflow && plan.instead) showNotice(insteadNotice(plan.instead, plan.pick, plan), { info: true });
    else if (promptsOnly({ infotext, meta })) showNotice(readFromNotice(meta), { info: true });
    else if (plan.instead) showNotice(insteadNotice(plan.instead, plan.pick, plan), { info: true });
    const loras = workflow ? workflowLoraNotice(meta) : '';
    if (loras) showNotice(loras, { info: true });
    const turn = takeTurn();
    await switchForgePreset(plan.preset, turn);
    const pressed = await pressCheckpoint(plan, turn);
    if (replacedBeforePaste(turn)) return false;
    const tab = sending ? 'img2img' : sendTab({ mode });
    // An earlier send's chips would stay; this one's come from its own record.
    showResourceChips(tab, []);
    const image = { meta };
    // Its LoRAs and embeddings as chips, as a Civitai image's Send shows them:
    // the server gives your images a Civitai image's `resources`. A LoRA the
    // prompt names otherwise than its file - by its alias, as Forge writes it
    // with "Alias from file" - is renamed to the file's name, as there: its
    // chip names the file, and is lit only by a tag with that name.
    // Asked whenever the prompt says anything: it may name a LoRA or an
    // embedding no resource lists (#179).
    const files = await fetchImageFiles(image);
    const resources = collectResourceChips(meta, files, null);
    const showChips = () => {
        if (!resources) return;
        resourceChipSources[tab] = { img: image, gallery: null, files, embeddings: plan.embeddings };
        showResourceChips(tab, arrangeChips(resources.chips, resourceChipSources[tab]));
        lookUpMissingChips(tab);
    };
    // Not when the loader put the source back (#34), or a picture in (#299): the answer says.
    const sourceNotice = (answer = null) => {
        if (tab === 'img2img' && !sending && answer?.source !== true) {
            showNotice('The settings are in img2img. The image this generation started from '
                       + 'is not kept: drop an image in before generating.');
        }
    };
    const source = { kind: 'generation', generation: Number(generationId),
                     image: imageId === null || imageId === undefined ? null : Number(imageId),
                     renames: resources?.renames || [],
                     // A pick (#377): the loader leaves the image's Hires fix and refiner out for another model's.
                     ...(pick ? { use_checkpoint: pick.checkpoint, image_model: pick.imageModel || null } : {}),
                     // Ticked (#378): the server works the values out again at the Send.
                     ...(pick?.usual ? { usual: true } : {}),
                     // Send with these (#315): the weights Forge cannot read, as their closest numbers.
                     ...(mend ? { mend: true } : {}) };
    // A press set back: its modules, the mode it was made in, its canvases
    // through the mode's own button - the picture sent in (#299), or the
    // press's own (#34) - and what kept what was on screen.
    const whenReplayed = async (answer) => {
        await applyModules(plan, { turn, pressed });
        // The send left several mode as it went (below): a list entered since stays.
        showGenerationTab(tab, answer.mode, { leave: false });
        if (sending) await putPicture(sending);
        else if (tab === 'img2img') sourceNotice(await pressCanvas(answer.mode, { generation: Number(generationId) }));
        const kept = [...(answer.skipped || []), ...(answer.notes || [])];
        if (kept.length) {
            showNotice(`These keep what was on screen, or their defaults: ${kept.join('; ')}.`, { info: true });
        }
    };
    // Pasted: its modules, and a word where img2img has no picture.
    const afterPaste = () => {
        sourceNotice();
        return applyModules(plan, { turn, pressed });
    };
    if (replacedBeforePaste(turn)) return false;
    if (!pasteInfotext(tab, { source, into: sending, afterPaste, whenReplayed, usual: pick?.usual, turn })) return false;
    showGenerationTab(tab, sending?.mode);
    showChips();
    return true;
}

/** A generation's plan (send.generation_plan) - with a checkpoint picked (#377) - or null if the server cannot say. */
async function fetchGenerationPlan(generationId, pick = null, { imageId = null, into = false } = {}) {
    try {
        const params = { kind: 'generation', generation: Number(generationId) };
        if (pick) Object.assign(params, { use_checkpoint: pick.checkpoint, image_model: pick.imageModel || '' });
        // What the loader is handed, for the plan to read the same text (#315).
        if (imageId !== null && imageId !== undefined) params.image = Number(imageId);
        if (into) params.into = 1;
        const answer = await apiCall({ endpoint: '/model-manager/send/plan', params });
        return answer && answer.success ? answer : null;
    } catch (error) {
        console.warn('[ModelManager] Could not ask how the generation was made:', error);
        return null;
    }
}

/**
 * A weight Forge's paste cannot read as a number (#315) - the plan's
 * `prompt_problem` - asked about before anything in Forge changes: each as
 * written and its closest number, Don't send or Send with these. True to
 * send with the closest numbers (`mend`), false to stop - Don't send, Esc or
 * a click beside it, or nothing Send can do. A refusal naming no weight is
 * said in a notice, and stops.
 */
async function weightQuestion(problem, tab) {
    const weights = problem?.weights || [];
    if (!weights.length) {
        showNotice(`Not sent: Forge's paste cannot read this image's text (${problem?.error || 'an unreadable value'}). `
                   + 'Nothing in Forge was changed.');
        return false;
    }
    const many = weights.length > 1;
    // Its last 60 characters, so the weight shows.
    const cut = (text) => (text.length > 60 ? `\u2026${text.slice(text.length - 59)}` : text);
    const message = [`Forge reads the number after a colon as how much a word counts, and it cannot read ${
        many ? 'these' : 'this one'} as a number. Sent as ${many ? 'they are' : 'it is'}, Forge's paste fails and `
        + 'nothing is sent.'];
    message.push(problem.mendable
        ? `Send can put the closest number in ${many ? 'their' : 'its'} place, in what it sends to ${tab}. `
          + 'The image itself is not changed.'
        : `Forge cannot read this image's text even with the closest number in ${many ? 'their' : 'its'} place, `
          + 'so it cannot be sent.');
    const answer = await ask({
        title: many ? `Forge cannot read ${weights.length} weights in this image's prompts`
            : 'Forge cannot read a weight in this image\'s prompt',
        message,
        // A weight of the negative prompt says so: the same bracket can be in both.
        list: weights.map((w) => ({ text: cut(w.was), detail: [w.negative ? 'in the negative prompt' : '',
                                                               problem.mendable ? `sent as ${cut(w.now)}` : '']
            .filter(Boolean).join(', ') })),
        // Don't send first: it takes focus, so Enter does not send.
        buttons: [{ label: 'Don\'t send', value: 'skip', type: 'secondary' },
                  ...(problem.mendable ? [{ label: many ? 'Send with these' : 'Send with this', value: 'send',
                                            type: 'primary' }] : [])],
    });
    return answer?.value === 'send';
}

/** Why a send into img2img goes on with the checkpoint loaded (#299): said, never a stop. */
function keptCheckpointNote(problem) {
    const why = CHECKPOINT_WAITS[problem?.reason] || CHECKPOINT_WAITS.missing;
    const instead = problem?.name ? ` instead of ${problem.name}` : '';
    return `${why} The picture is sent with the checkpoint loaded${instead}.`;
}

/** A picture sent in (#299), into its mode's canvas by that mode's own button; a failure said. */
async function putPicture(sending) {
    const answer = await pressCanvas(sending.mode, { picture: sending.picture });
    if (answer.error) {
        showNotice(`The settings are in img2img, but the picture could not be put in: ${answer.error}.`);
    }
    return answer;
}

// Match VAE name from metadata to dropdown option
// Metadata often has VAE without extension, dropdown has with extension
// Forge Neo's "VAE / Text Encoder" control: a Gradio multiselect backed by
// the forge_additional_modules setting. Classic Forge and A1111 instead
// expose a single-value #setting_sd_vae plus a selectVAE() global, which
// Neo does not have at all - so the old reset-to-None silently did nothing
// there and whatever was selected last stayed selected.
const NEO_MODULES_ID = 'setting_sd_modules';

const MODULES_LABEL = 'VAE / Text Encoder';

/**
 * Find the multiselect holding the VAE / Text Encoder modules.
 *
 * Neo gives it elem_id="setting_sd_modules". Classic Forge builds the same
 * gr.Dropdown with no elem_id and no elem_classes, so there it has to be
 * found by its label. Both render Gradio's div.wrap-inner, which is also
 * what Neo's own modelHelp.js keys off.
 */
export function getModulesControl() {
    const app = gradioApp();

    const byId = app.querySelector(`#${NEO_MODULES_ID}`);
    if (byId) return byId;

    for (const span of app.querySelectorAll('span')) {
        if (!span.textContent.trim().startsWith(MODULES_LABEL)) continue;
        // Climb to the ancestor that actually holds the selection.
        let node = span.parentElement;
        while (node) {
            if (node.querySelector('div.wrap-inner')) return node;
            node = node.parentElement;
        }
    }

    return null;
}

function nextFrame(ms = TIMING.frame) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The options Gradio is currently offering, as {label, element} pairs. */
function readModuleOptions(container) {
    // The open list is portalled in some Gradio builds, so fall back to a
    // document-wide lookup - only one dropdown can be open at a time.
    let nodes = container.querySelectorAll('[data-testid="dropdown-option"]');
    if (!nodes.length) {
        nodes = gradioApp().querySelectorAll('[data-testid="dropdown-option"]');
    }
    return Array.from(nodes).map((el) => ({
        label: el.getAttribute('aria-label') || el.textContent.trim(),
        element: el,
    }));
}

/**
 * Match a VAE name from image metadata to one of `labels`.
 *
 * Metadata usually carries the bare name while the control lists the file,
 * so "vae-ft-mse-840000" has to find "vae-ft-mse-840000.safetensors".
 */
function matchVAEName(vaeName, labels) {
    if (!vaeName) return null;
    if (!labels || !labels.length) return vaeName;

    if (labels.includes(vaeName)) return vaeName;

    const wanted = vaeName.toLowerCase();
    for (const label of labels) {
        const lower = label.toLowerCase();
        if (lower.startsWith(wanted) ||
            lower.replace(/\.(safetensors|sft|gguf|pt|ckpt|bin)$/i, '') === wanted) {
            console.log('[ModelManager] Matched VAE:', vaeName, '->', label);
            return label;
        }
    }

    console.log('[ModelManager] No VAE match found for:', vaeName);
    return null;
}

/**
 * Commit a choice in Gradio's open option list.
 *
 * The list is bound to mousedown, not click: element.click() dispatches a
 * click event only, so the list opens and then nothing is ever selected.
 * The token remove buttons are the other way round and do take click.
 */
function pressOption(element) {
    element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
}

/**
 * Open a Gradio dropdown's list, as its focus does. Gradio opens the list
 * only in its focus handler, and a browser refuses the focus to anything
 * outside an open modal dialog - Send's popup, the settings window, a
 * question - so a file to put in was left out, and Neo's UI preset was not
 * switched (#493). Where the focus is refused, the handler is handed the
 * event itself: a dispatched focus reaches it under a modal. Where it is
 * taken, the browser's own event comes, as ever. A control not shown - in a
 * closed accordion - refuses the focus too, and is handed nothing: its list
 * stays shut, as #138 has it.
 */
function openDropdown(input) {
    input.focus();
    if (document.activeElement !== input && input.offsetParent !== null) input.dispatchEvent(new Event('focus'));
}

/** Close it again, as its blur does: the event itself where the focus never came, and Gradio clears its text. */
function closeDropdown(input) {
    if (document.activeElement === input) input.blur();
    else input.dispatchEvent(new Event('blur'));
}

/**
 * Choose `label` in one of Gradio's dropdowns, as a person does: open its
 * list, press the option. Writing the input's text and firing its events
 * changes nothing - Gradio puts the text back once the field loses focus -
 * and Send's scheduler was set so (#138). False, and the dropdown left as it
 * was, when no list opens - a dropdown in a closed accordion is hidden, takes
 * no focus and opens none, and is handed none (openDropdown) - or it does not
 * offer `label`. A field Forge's paste knows is set through the paste
 * instead, hidden or not: Hires fix's upscaler is (send.civitai_infotext, on
 * the server).
 */
async function chooseOption(container, label) {
    const input = container?.querySelector('input');
    if (!input) return false;
    const was = input.value;
    openDropdown(input);
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await nextFrame();
    const option = readModuleOptions(container).find((o) => o.label === label);
    if (option) {
        pressOption(option.element);
    } else {
        // Its text back: cleared to open the list, it was left blank.
        input.value = was;
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    closeDropdown(input);
    return Boolean(option);
}

/** chooseOption() in the dropdown with this id, saying so when it cannot. */
async function chooseInDropdown(elemId, label) {
    const container = gradioApp().querySelector(`#${elemId}`);
    if (!container) {
        console.warn(`[ModelManager] Dropdown not found: ${elemId}`);
        return false;
    }
    const chosen = await chooseOption(container, label);
    if (!chosen) console.warn(`[ModelManager] ${elemId} offers no "${label}"; left as it was`);
    return chosen;
}

/** Drop every module currently selected. */
function clearModules(container) {
    // One ✕ clears the lot; otherwise drop the tokens one by one. Both are
    // real click paths, so Gradio commits the change to the setting.
    const removeAll = container.querySelector('.token-remove.remove-all');
    if (removeAll) {
        removeAll.click();
        return;
    }
    container.querySelectorAll('.token .token-remove, .token > .token-remove')
        .forEach((button) => button.click());
}

/** A token's label: its text, less the ✕ that removes it. */
function tokenLabel(token) {
    return token.textContent.replace(/\s*×\s*$/, '').trim();
}

export function selectedModuleLabels(container) {
    return Array.from(container.querySelectorAll('.wrap-inner .token'))
        .map(tokenLabel)
        .filter(Boolean);
}

/**
 * Make Forge's VAE / Text Encoder control hold exactly `target`, with as few
 * changes to it as there can be: what is there and wanted stays, what is
 * extra is removed one by one, what is missing is added. Nothing different,
 * nothing touched.
 *
 * Every change to that control is a request of Forge's own, each carrying
 * the whole selection as it stands, and Gradio's page drops a change made
 * while one is open (Neo's control has trigger mode `once`): of three files
 * taken out 60 ms apart on a slow WebUI, Forge heard of the first alone, the
 * control showing none (#3). So each change waits for the answer to the one
 * before - and for one the person just made - where Gradio's config names the
 * control's event; the original Forge's keeps the last change itself. Past
 * TIMING.modulesPatch no more are made: a change made then would be dropped,
 * and the control would look right to the next Send. The whole control is
 * cleared only if one file cannot be taken out alone.
 *
 * Nothing to change, Forge is asked what it holds: a page loaded fresh draws
 * the control empty, its value and Forge still the last selection, and nothing
 * here would send the list (#3). Where the two differ one file is taken out and
 * put back, or - none needed - one Forge holds is put in and taken out: the
 * last of the two makes the request. Once; the check says what is left.
 *
 * @param {string[]} target - the labels, exactly as Forge lists them.
 * @param {number|null} turn - the Send's (takeTurn): replaced by a newer one,
 *     it makes no more changes.
 * @param {number|null} pressed - its checkpoint's press (pressCheckpoint).
 * @returns {Promise<boolean>} false when the control is absent (not Forge).
 */
export async function patchForgeModules(target, turn = null, pressed = null) {
    const container = getModulesControl();
    if (!container) return false;

    const events = eventsOf(NEO_MODULES_ID, 'input');
    const limit = Date.now() + TIMING.modulesPatch;
    // Whether to stop: why is said, once.
    const stopped = (late) => {
        if (late) console.warn('[ModelManager] VAE / Text Encoder: Forge did not answer in time; no more changes are made');
        else if (turnOver(turn)) console.log('[ModelManager] VAE / Text Encoder: left to a newer Send');
        else return false;
        return true;
    };
    // Before a change: none open, the person's own among them, and time left.
    const held = async () => stopped(!await idle(events, limit) || (events.length > 0 && Date.now() >= limit));
    // One change of the control, and Forge's answer to it: whether to stop.
    const change = async (press) => {
        const from = forgeCalls.begun.length;
        press();
        const box = events.length ? container.querySelector('input') : null;
        if (box) closeDropdown(box);     // the list closed meanwhile
        const came = await answered(events, from, limit);
        if (came === 'none') console.log('[ModelManager] VAE / Text Encoder: a change made no request of Forge');
        await nextFrame();      // Gradio marks the call finished a moment after its answer
        return stopped(came === 'late');
    };

    if (turn !== null && !turnOver(turn)) {
        owed = null;                    // whatever an older Send left, this one sets it, and checks
        settingTurn = turn;
    }
    // Neo's checkpoint step writes this list too, from the control as it stood
    // when the step began: a late one put the old list back after the last
    // change, with no notice, as the check had agreed (#3).
    // Its click is in the wait too: a card's the person pressed, still open, is followed by that step.
    const steps = [...checkpointCalls(), ...stepsAfter(eventsOf('forge_ui_preset', 'change'))];
    if (stopped(!await checkpointLanded(pressed, limit) || !await idle(steps, limit))) return true;
    if (await held()) return true;
    const current = selectedModuleLabels(container);
    const extra = current.filter((label) => !target.includes(label));
    let missing = target.filter((label) => !current.includes(label));
    let input = container.querySelector('input');
    let ours = false;                   // a change by putIn or takeOut, not the person's
    const openList = async () => {
        openDropdown(input);
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await nextFrame();
    };
    // One file put in: whether to stop.
    const putIn = async (label) => {
        await openList();
        const stop = await held();
        const inAlready = selectedModuleLabels(container).includes(label);      // by hand: a press takes it out again
        const option = readModuleOptions(container).find((o) => o.label === label);
        if (stop || inAlready || !option) {
            closeDropdown(input);
            if (!stop && !inAlready) console.warn(`[ModelManager] "${label}" is not offered by the control; left out`);
            return stop;
        }
        ours = true;
        const late = await change(() => pressOption(option.element));
        if (late) closeDropdown(input);
        return late;
    };
    const takeOut = async (label) => {
        if (await held()) return true;
        const remove = Array.from(container.querySelectorAll('.wrap-inner .token'))
            .find((t) => tokenLabel(t) === label)?.querySelector('.token-remove');
        if (!remove) return false;
        ours = true;
        return change(() => remove.click());
    };

    if (!extra.length && !missing.length) {
        const forgeHas = events.length && input ? await heldByForge().catch(() => null) : null;
        if (!Array.isArray(forgeHas) || sameFiles(forgeHas, target)) {
            console.log('[ModelManager] VAE / Text Encoder already as needed:', current);
            return true;
        }
        if (stopped(false)) return true;          // a newer Send's list stays open, its own
        await openList();
        const offered = readModuleOptions(container).map((o) => o.label);
        closeDropdown(input);
        // Nothing is taken out that cannot be put back; what the person did meanwhile stays.
        const label = (current.length ? current.slice(-1) : forgeHas).find((l) => offered.includes(l));
        if (!label || !sameFiles(selectedModuleLabels(container), current)) return true;
        const [first, second] = current.length ? [takeOut, putIn] : [putIn, takeOut];
        if (await first(label) || !ours) return true;
        // The file the person put in, or took out, as the first went: theirs.
        const now = current.length ? current.filter((l) => l !== label) : [...current, label];
        if (!sameFiles(selectedModuleLabels(container), now)) return true;
        input = container.querySelector('input');
        ours = false;
        if (await second(label) || !ours) return true;
        closeDropdown(input);
        console.log('[ModelManager] VAE / Text Encoder: Forge held', forgeHas, 'where the box shows', current, '- sent again');
        return true;
    }

    for (const label of extra) {
        if (await held()) return true;
        const token = Array.from(container.querySelectorAll('.wrap-inner .token'))
            .find((t) => tokenLabel(t) === label);
        if (!token) continue;           // the person took it out meanwhile
        const remove = token.querySelector('.token-remove');
        if (!remove) {
            console.warn(`[ModelManager] Could not take "${label}" out on its own; clearing the lot`);
            if (await change(() => clearModules(container))) return true;
            missing = [...target];
            break;
        }
        if (await change(() => remove.click())) return true;
    }

    input = container.querySelector('input');
    for (const label of missing) {
        if (!input) break;
        if (await putIn(label)) return true;
    }
    if (input) closeDropdown(input);
    console.log('[ModelManager] VAE / Text Encoder: removed', extra, 'added', missing,
                'now', selectedModuleLabels(container));
    return true;
}

/**
 * Press the plan's checkpoint, by the name Forge lists it under: where in
 * forgeCalls.begun its call begins, for patchForgeModules; null with none.
 *
 * Neo from its 30 October update takes a list of VAE / text encoders second,
 * and changes no checkpoint without one (#430): an empty list leaves its VAE /
 * Text Encoder box as it is, and Send sets the modules after. The original
 * Forge and older Neo take the name alone.
 *
 * Pressed once none is open: Gradio's page drops a click, or the step after
 * it, made while another is, and Forge kept an older Send's checkpoint under a
 * box that showed this one's. Not pressed for a Send a newer one replaced.
 */
export async function pressCheckpoint(plan, turn) {
    if (!plan.checkpoint || typeof selectCheckpoint !== 'function') return null;
    if (!await idle(checkpointCalls(), Date.now() + TIMING.modulesPatch)) {
        console.warn('[ModelManager] An earlier checkpoint change is still open; this one may not be taken');
    }
    if (turnOver(turn)) return null;
    console.log('[ModelManager] Setting checkpoint:', plan.checkpoint);
    const from = forgeCalls.begun.length;
    try {
        selectCheckpoint(plan.checkpoint, []);
    } catch (error) {
        turnFailed(turn);       // its changes will not come: an older Send's check is owed
        throw error;
    }
    return from;
}

/**
 * Whether a newer Send came while this one waited - for its UI preset, to
 * press its checkpoint, for the image's files. Pasted now, its prompt and
 * settings could land after the newer's, beside the newer's checkpoint.
 */
function replacedBeforePaste(turn) {
    if (!turnOver(turn)) return false;
    console.log('[ModelManager] Not sent: a newer Send came first');
    return true;
}

/** The events of a checkpoint's change: its click, and the step Neo chains after it - none in the original Forge. */
function checkpointCalls() {
    const click = eventsOf('change_checkpoint');
    const step = stepsAfter(click);
    return step.length ? [...click, ...step] : [];
}

/**
 * Once the checkpoint pressed and the step Neo chains after it have come back:
 * true, or false at `limit`. A press that makes no call - Gradio's page drops
 * one made while another is open - and a click that failed are not waited for.
 */
async function checkpointLanded(pressed, limit) {
    const click = eventsOf('change_checkpoint');
    const step = stepsAfter(click);
    if (pressed === null || !step.length) return true;
    let came = await answered(click, pressed, limit);
    if (came === 'came') {
        const call = forgeCalls.begun.slice(pressed).filter(({ fn }) => click.includes(fn)).pop();
        if (!call.ok) return true;
        came = await answered(step, call.ended, limit);      // its own step, not an older Send's
    }
    if (came === 'none') console.log('[ModelManager] VAE / Text Encoder: the checkpoint\'s change, or the step after it, made no request of Forge');
    return came !== 'late';
}

// Which Send is setting Forge up: each takes a turn as it starts to change
// Forge, past its own stops, and an older one's patch stops for it (#3) -
// taken later, the older would go on under the newer's UI preset, and Forge
// would save its files as that preset's own.
let forgeTurn = 0;

export function takeTurn() {
    return ++forgeTurn;
}

/** The turn as it stands, not taken: a checkpoint picked in the top bar (#489) stops once a Send takes one. */
export function currentTurn() {
    return forgeTurn;
}

export function turnOver(turn) {
    return turn !== null && turn !== forgeTurn;
}

// A Send a newer one replaced has its check left to the newer, whose changes
// come after. Should the newer fail, no one makes the rest of the older's: its
// check is owed, and made then, once: the latest such Send's of those that have
// stopped by then.
let owed = null;            // { target, turn }
let settingTurn = 0;        // the last Send that came to the control with its turn: it checks for itself
let failedTurn = 0;

function owe(target, turn) {
    if (settingTurn > turn || (owed && owed.turn > turn)) return;
    owed = { target, turn };
    payOwed();
}

function turnFailed(turn) {
    failedTurn = Math.max(failedTurn, turn);
    payOwed();
}

function payOwed() {
    if (!owed || failedTurn !== forgeTurn) return;
    const { target } = owed;
    owed = null;
    settingTurn = forgeTurn;            // said for this failure: an older Send stopping after it says nothing more
    checkForgeModules(target, forgeTurn, 'An earlier Send\'s VAE / Text Encoder changes were not finished: Forge');
}

/** The files Forge holds now, as it lists them; null where it is not there to ask. */
export async function heldByForge() {
    const answer = await (await fetch('/model-manager/forge-modules/current')).json();
    return answer && answer.modules;
}

/** Whether two lists of files are the same, in any order. */
export function sameFiles(a, b) {
    const sorted = [...b].sort();
    return a.length === b.length && [...a].sort().every((label, i) => label === sorted[i]);
}

/**
 * Ask Forge what it holds now, and say so if it is not `target`: the control
 * can show one thing while Forge's setting - what it loads - holds another.
 * Only said, for now, so that it is seen before anything is done about it.
 * Forge takes each change on a request of its own, so it is given a moment.
 * Nothing is said for a Send a newer one replaced: the list is the newer's,
 * unless that one fails (owe). `what`: how the notice begins.
 */
async function checkForgeModules(target, turn = null, what = 'Forge did not take the VAE / Text Encoder change: it') {
    const wanted = [...target].sort();
    const deadline = Date.now() + TIMING.modulesCheckMax;
    let held = null;
    for (;;) {
        try {
            held = await heldByForge();
        } catch (e) {
            return;
        }
        if (turnOver(turn)) return void owe(target, turn);
        if (!Array.isArray(held)) return;                 // not Forge: nothing to compare
        if (sameFiles(held, wanted)) return;
        if (Date.now() >= deadline) break;
        await nextFrame(TIMING.modulesCheck);
    }
    const list = (labels) => (labels.length ? labels.join(', ') : 'nothing');
    showNotice(`${what} holds ${list(held)}, `
               + `where the image needs ${list(wanted)}. Check "VAE / Text Encoder" before generating.`);
}

/**
 * Point Neo's VAE / Text Encoder control at exactly `names`.
 *
 * An image whose metadata names no VAE must end up with none selected:
 * leaving a previous pick in place is how a Qwen VAE ends up decoding an
 * SDXL latent, which produces a flat single-colour image.
 *
 * Returns false when the control is absent, i.e. this is not Forge Neo.
 */
async function applyForgeModules(names) {
    const container = getModulesControl();
    if (!container) return false;

    clearModules(container);
    await nextFrame();

    if (!names.length) {
        console.log('[ModelManager] Cleared VAE / Text Encoder (none in metadata)');
        return true;
    }

    const input = container.querySelector('input');
    if (!input) {
        console.warn('[ModelManager] VAE control has no input; left cleared');
        return true;
    }

    for (const name of names) {
        input.focus();
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await nextFrame();

        const options = readModuleOptions(container);
        const match = matchVAEName(name, options.map((o) => o.label));
        const option = match && options.find((o) => o.label === match);

        if (!option) {
            console.warn(`[ModelManager] VAE "${name}" is not offered by this install;`
                         + ' leaving it unselected rather than guessing');
            continue;
        }

        pressOption(option.element);
        await nextFrame();
    }

    input.blur();
    console.log('[ModelManager] VAE / Text Encoder now:', selectedModuleLabels(container));
    return true;
}

// ------------------------------------------------ Forge Neo UI preset + modules
// An image's generation data never names a Flux model's CLIP-L and T5-XXL, or
// a Qwen-Image model's Qwen2.5-VL - whoever made it had them loaded. So
// before sending, the server works out the model's architecture from its file
// (or Civitai's baseModel), and which of the modules it needs are installed
// (architecture.py, forge_modules.py); the send then switches Forge's UI
// preset to match, and selects them.

// What the server calls each kind of module, as a person would.
export const MODULE_KIND_NAMES = {
    clip_l: 'CLIP-L', clip_g: 'CLIP-G', t5xxl: 'T5-XXL', umt5xxl: 'UMT5-XXL',
    qwen25_7b: 'Qwen2.5-VL 7B', qwen3_06b: 'Qwen3 0.6B', qwen3_4b: 'Qwen3 4B',
    qwen3_8b: 'Qwen3 8B', qwen3vl_4b: 'Qwen3-VL 4B', qwen3vl_8b: 'Qwen3-VL 8B', qwen35_9b: 'Qwen3.5 9B',
    gemma2_2b: 'Gemma 2 2B', ministral3_3b: 'Ministral 3 3B', vae_ae: 'Flux VAE (ae)', vae_flux2: 'Flux.2 VAE',
    vae_wan21: 'Qwen-Image / Wan VAE', vae_wan22: 'Wan 2.2 VAE', vae_qwen21: 'Qwen-Image 2.1 VAE', vae_sd: 'SD VAE',
};

/** What a version's file is: read from it, else Civitai's type meanwhile. */
function fileTypeOf(entry, model) {
    return entry.file_type || entry.model_type || (model && model.civitai_type) || null;
}

/**
 * Whether a gallery is a checkpoint's - by what its file is, so a VAE Civitai
 * files as a "Checkpoint" is not. Its Send loads that checkpoint.
 */
export function galleryIsCheckpoint(model, version) {
    return !!version && fileTypeOf(version, model) === 'Checkpoint';
}

/**
 * What a gallery's own model is, as Send reads it: its file's kind, else
 * Civitai's type meanwhile; null for no version. The tabs type the gallery's
 * row in the Resources dialog by it (#479's follow-up), so a VAE Civitai
 * files as a Checkpoint is listed as the VAE Send treats it as.
 */
export function galleryKind(model, version) {
    return version ? fileTypeOf(version, model) : null;
}

/**
 * Why a Civitai image cannot be sent, or '': one Civitai gave no generation
 * data has nothing to send from any gallery - a checkpoint's let it through,
 * and its send threw (#266). Its Send is drawn disabled. One that names no
 * checkpoint is sent (#455): the server's plan stops it for a pick
 * (`not_named`), as for one of your generations (#408) - it was disabled
 * from 0.47.1, Send as… and Choose checkpoint with it.
 */
export function cannotSend(img) {
    if (!img?.meta || !Object.keys(img.meta).length) return 'Civitai gave this image no generation data: nothing to send.';
    return '';
}

// An image a sync brought with no generation text (#233), and no prompt
// another tool wrote into the file (#408), has nothing for Send to paste:
// its Send is disabled, saying so. The Generations tab's once did nothing
// at all, seen on 7880; a model's gallery left both buttons enabled until
// #410, read in the code.
const NO_TEXT = 'This image has no infotext - Sync images found none in the file - so there is nothing to send.';

/**
 * Why one of your generations' images cannot be sent back, or '' (#410): the
 * one rule every Send of a generation asks - the buttons both tabs draw and
 * the stops behind them - so a change to what can be sent is made here once.
 * It is handed the image, or the `{ infotext, meta }` a send carries - a
 * model gallery's card its first image shown, which it sends (#236). A
 * prompts-only image - another tool's
 * prompts, read by Sync images (#408) - is sent too: the server builds its
 * text from its data.
 */
export function generationSendRefusal(image) {
    return (image?.infotext || promptsOnly(image)) ? '' : NO_TEXT;
}

/** Whether an image is a prompts-only one (#408): no infotext, and a prompt in its data. */
export function promptsOnly(image) {
    return !image?.infotext && Boolean(String(image?.meta?.prompt ?? '').trim());
}

/** The places a synced image's data was read from (#232), as its Read from lists them. */
function readFrom(meta) {
    return String(meta?.['Read from'] || '').split(', ').filter(Boolean);
}

/**
 * Where a Send of an image without infotext took its prompts and settings
 * from (#232): its Read from - the text saved in the file, the workflow
 * ComfyUI saved in it, its file name. One synced before the row was kept
 * says what #408's notice said.
 */
function readFromNotice(meta) {
    const from = readFrom(meta);
    if (!from.length) return promptsOnlyNotice(meta);
    const text = from.includes('text in the file');
    const name = from.includes('file name');
    let read;
    if (from.includes('workflow')) {
        read = text
            ? 'Sync images read its prompts from the text saved in it, and its settings from the workflow'
            : 'Sync images read its prompts and settings from the workflow saved in it';
        if (name) read += ', and what the workflow does not give from its file name';
    } else {
        read = name
            ? 'Sync images read its prompts from the text saved in it, its size from the picture, and the settings '
              + 'its file name gives from that'
            : 'Sync images read its prompts from the text saved in it, and its size from the picture';
    }
    return `${meta?.['Made with'] ? `Made with ${meta['Made with']}: ` : ''}${read}.`;
}

/**
 * The LoRAs an image's workflow applied (#232), which the prompt sent does
 * not name: the prompt is sent as read, and Forge applies only the LoRAs a
 * tag in it names. Its stored LoRAs reach the page as its resources.
 */
function workflowLoraNotice(meta) {
    const tagged = new Set(promptLoras(meta).map((lora) => lora.name.toLowerCase()));
    const names = [...new Set((meta?.resources || [])
        .filter((r) => r?.type === 'lora' && r.name && !tagged.has(String(r.name).toLowerCase()))
        .map((r) => r.name))];
    if (!names.length) return '';
    return names.length === 1
        ? `This image's workflow applied the LoRA ${names[0]}. The prompt sent does not name it, so Forge does not apply it.`
        : `This image's workflow applied the LoRAs ${listNames(names)}. The prompt sent does not name them, `
          + 'so Forge does not apply them.';
}

/**
 * What a Send of a prompts-only image took from it (#408), said in place of
 * the notice for a checkpoint of another model: the image names none of its
 * own, so any pick is another model's.
 */
function promptsOnlyNotice(meta) {
    const read = meta?.['Made with']
        ? `Made with ${meta['Made with']}: Sync images read its prompts, its size and what its file name says`
        : 'Sync images read this image\'s prompts, its size and what its file name says';
    return `${read}; its other settings are the checkpoint's usual ones where ticked, else as Forge has them.`;
}

// A resource's fields the server's fill completes, as it does (prompt_filter.RESOURCE_FIELDS).
const RESOURCE_FIELDS = ['type', 'name', 'modelId', 'modelVersionName'];

/**
 * The image completed from its plan's answer, and the plan handed on: a live
 * image's answer lists its resources as the server filled them (`resources`),
 * where Civitai's generator listed some by their version alone, and the draw
 * no longer fills them (#481's follow-up). The fill's own rule: an entry
 * whose version is a number takes each field it lacks from the answer's entry
 * of the same version, where that has it; nothing it has is changed. In
 * place, in the image's own list - the chips, a pick and every later press
 * read the same object.
 */
function completedBy(img, plan) {
    const listed = img?.meta?.civitaiResources;
    if (!Array.isArray(listed) || !Array.isArray(plan?.resources)) return plan;
    const filled = new Map();
    for (const entry of plan.resources) {
        const id = Number(entry?.modelVersionId);
        if (Number.isInteger(id) && id > 0 && !filled.has(id)) filled.set(id, entry);
    }
    for (const entry of listed) {
        const id = Number(entry?.modelVersionId);
        const from = entry && Number.isInteger(id) && id > 0 ? filled.get(id) : null;
        if (!from) continue;
        for (const field of RESOURCE_FIELDS) {
            if (!entry[field] && from[field] !== null && from[field] !== undefined && from[field] !== '') entry[field] = from[field];
        }
    }
    return plan;
}

/**
 * The checkpoint an image names: the Civitai version ids of its resources
 * filed as checkpoints, the hashes its generation data gives the model, and
 * the model's name - a checkpoint in either list by the Resources dialog's
 * own test (`isCheckpoint`, #480). The server matches them against the library, and asks
 * Civitai about one it does not have.
 */
function imageCheckpoint(img) {
    const meta = (img && img.meta) || {};
    const versionIds = (meta.civitaiResources || [])
        .filter((r) => isCheckpoint(r.type) && r.modelVersionId)
        .map((r) => r.modelVersionId);
    const hashes = (meta.resources || [])
        .filter((r) => isCheckpoint(r.type) && r.hash)
        .map((r) => r.hash);
    if (meta['Model hash']) hashes.push(meta['Model hash']);
    return { versionIds, hashes: [...new Set(hashes)], name: meta.Model || '' };
}

/**
 * The checkpoint gallery a pick is made in, for the server to tell a pick of
 * its own file - the image's own there (#455) - or nothing.
 */
const galleryFileOf = (model, version) => (galleryIsCheckpoint(model, version) && version?.file_path
    ? { gallery_file: version.file_path } : {});

/**
 * Whether imageCheckpoint found anything, read as the server reads what it is
 * sent (`named_ids`, send_plan.py): a version id that is a number, a hash or a
 * name that is more than spaces. The server's `not_named` is decided so (#455).
 */
const namesCheckpoint = (named) => Boolean(named.versionIds.some((id) => /^\d+$/.test(String(id).trim()))
    || named.hashes.some((hash) => String(hash).trim()) || String(named.name).trim());

/**
 * How to set Forge up for a Civitai image, from the one route for every
 * Send's plan (#302): its UI preset, its checkpoint or why it cannot be had,
 * its VAE / text encoders. Which model that is for - the gallery's
 * checkpoint, the image's own, a LoRA's, Civitai's say - the server works out
 * (send_plan.py), from the image's stored record and the checkpoint the page
 * reads of it (imageCheckpoint). `pick`: {checkpoint, imageModel}, a
 * checkpoint picked in the Resources dialog in place of the image's (#377),
 * by Forge's name. null if the server cannot say.
 */
async function fetchSendPlan(model, version, img, pick = null, live = false) {
    // A Civitai Browser image (#458) has no library model: its record is
    // fetched by the server, and the gallery is its Civitai version alone.
    if (!model && !live) return null;
    const checkpoint = imageCheckpoint(img);
    const params = new URLSearchParams({ kind: 'civitai', image: String(img.id) });
    if (live) params.set('live', 'true');
    if (version?.file_path) params.set('file_path', version.file_path);
    const baseModel = version?.base_model || model?.base_model;
    if (baseModel) params.set('base_model', baseModel);
    if (checkpoint.versionIds.length) params.set('version_ids', checkpoint.versionIds.join(','));
    if (checkpoint.hashes.length) params.set('hashes', checkpoint.hashes.join(','));
    if (checkpoint.name) params.set('model_name', checkpoint.name);
    if (pick) {
        params.set('use_checkpoint', pick.checkpoint);
        if (pick.imageModel) params.set('image_model', String(pick.imageModel));
    }
    try {
        const response = await fetch('/model-manager/send/plan?' + params.toString());
        const plan = await response.json();
        return plan && plan.success ? plan : null;
    } catch (e) {
        console.warn('[ModelManager] Could not ask how to set Forge up:', e);
        return null;
    }
}

/**
 * The text a source's Send pastes - a Civitai image's, a generation's - with
 * its scheduler and whether it had Hires fix, asked of the server where this
 * tab's loader was not built: Forge's own paste button takes it then, and the
 * page sets the rest. A generation's renames go as JSON.
 */
async function fetchSendText(source, into = null) {
    const params = new URLSearchParams({ text: '1' });
    for (const [key, value] of Object.entries(source)) {
        if (value === null || value === undefined) continue;
        params.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
    }
    if (into) params.set('into', '1');
    try {
        const answer = await (await fetch('/model-manager/send/plan?' + params.toString())).json();
        // A Civitai Browser image Civitai could not give (#458): its words, for the caller to say.
        return answer?.success || answer?.image_problem ? answer : null;
    } catch (e) {
        return null;
    }
}

/**
 * Forge's UI preset as it stands, or null where there is none. Neo shows it
 * as a dropdown; the original Forge as radio buttons (sd, xl, flux, all).
 */
export function currentForgePreset() {
    const container = gradioApp().querySelector('#forge_ui_preset');
    if (!container) return null;
    if (container.querySelector('input[type="radio"]')) {
        return container.querySelector('input[type="radio"]:checked')?.value || null;
    }
    return container.querySelector('input')?.value || null;
}

let presetSwitch = Promise.resolve();       // the last switch asked for: the next waits for it

/**
 * Switch Forge Neo's UI preset, and wait for it to take.
 *
 * Done before anything of the image is sent: a preset change resets the
 * sampler, scheduler and steps to its defaults and restores its saved
 * modules, which would overwrite what the image asked for. Forge's own
 * scripts read the preset from this control's input, so that is what is
 * waited on, then a moment for the rest of the change to land.
 *
 * One at a time: a newer Send that found its preset already shown, the older's
 * switch still on its way, pasted before the switch's answers came, and they
 * put the preset's own checkpoint and settings over it (#3). So a Send whose
 * plan names no preset waits too. A Send replaced as it waits in line (`turn`)
 * switches nothing.
 *
 * Returns whether Forge is now on `preset`. False where this is not Forge
 * Neo, or the preset is not offered - and then the send goes on as before.
 */
export function switchForgePreset(preset, turn) {
    const switched = presetSwitch.then(() => (turnOver(turn) ? false : switchPresetNow(preset)));
    presetSwitch = switched.catch(() => {});
    return switched;
}

async function switchPresetNow(preset) {
    const container = gradioApp().querySelector('#forge_ui_preset');
    const input = container?.querySelector('input');
    if (!input || !preset) return false;
    if (currentForgePreset() === preset) return true;
    const callsBefore = forgeCalls.started;
    const doneBefore = forgeCalls.done.length;

    // The original Forge's radio buttons: press the one for the preset. The
    // dropdown path below would type into a radio's value - which it did,
    // clearing the first choice's.
    const radios = Array.from(container.querySelectorAll('input[type="radio"]'));
    if (radios.length) {
        const radio = radios.find((r) => r.value === preset);
        if (!radio) {
            console.warn(`[ModelManager] Forge offers no "${preset}" preset; left as it was`);
            return false;
        }
        radio.click();
        return await presetTaken(preset, callsBefore, doneBefore);
    }

    if (!(await chooseOption(container, preset))) {
        console.warn(`[ModelManager] Forge offers no "${preset}" preset; left as it was`);
        return false;
    }
    return await presetTaken(preset, callsBefore, doneBefore);
}

/**
 * The events a UI preset change runs on the server that set the page's
 * fields (#302), read from Gradio's own config of the page: the preset
 * control's change, and what follows it, on success or after. In Neo, its
 * change and the call that loads the preset's checkpoint and modules; in the
 * original Forge, its change alone. A step that runs a script alone - Neo's
 * LoRA list refresh - has no server call of its own, and the refresh it
 * presses sets no field Send sets. [] where the config cannot say.
 */
export function presetEvents() {
    const config = window.gradio_config;
    const preset = (config?.components || []).find((c) => c?.props?.elem_id === 'forge_ui_preset');
    if (!preset) return [];
    const events = (config.dependencies || []).map((dependency, at) => ({ ...dependency, fn: dependency.id ?? at }));
    const fired = new Set(events.filter((d) => (d.targets || []).some((target) => (Array.isArray(target)
        ? target[0] === preset.id && target[1] === 'change' : target === preset.id))).map((d) => d.fn));
    if (!fired.size) return [];
    for (let grew = true; grew;) {
        grew = false;
        for (const d of events) {
            if (d.trigger_after !== null && d.trigger_after !== undefined && fired.has(d.trigger_after) && !fired.has(d.fn)) {
                fired.add(d.fn);
                grew = true;
            }
        }
    }
    return events.filter((d) => fired.has(d.fn) && d.backend_fn).map((d) => d.fn);
}

/**
 * Wait for a preset change to show, then for Forge to finish answering it.
 *
 * Where Gradio's config names the events the change runs (presetEvents),
 * until each of them has come back - or one has failed, after which what
 * follows on success never runs. A detected end, not a quiet spell: the
 * 400 ms waited after the last call was most of a switch (step 1 of #302).
 * Where it cannot name them, as before:
 * Forge answers from the server, with no progress shown: the preset's
 * sampler, scheduler, steps, size and CFG, then - chained on that - its
 * checkpoint and modules. Each lands when the server is done. A fixed 600 ms
 * lost to a slow answer (a Krea model's, sent from the Model Manager): the
 * image's settings went in first and the preset's defaults then overwrote
 * them. So wait until every call started since the switch has come back and
 * none has started for a moment - the chained one starts as the first ends.
 * A switch that makes no call at all is given the old 600 ms.
 */
async function presetTaken(preset, callsBefore = forgeCalls.started, doneBefore = forgeCalls.done.length) {
    const start = Date.now();
    for (let i = 0; i < 30 && currentForgePreset() !== preset; i++) await nextFrame(TIMING.presetFrame);
    const wanted = presetEvents();
    while (Date.now() - start < FORGE_PRESET_MAX_MS) {
        if (wanted.length) {
            const came = forgeCalls.done.slice(doneBefore);
            const failed = came.some((call) => !call.ok && wanted.includes(call.fn));
            if (failed || wanted.every((fn) => came.some((call) => call.fn === fn))) break;
            await nextFrame(TIMING.frame);
            continue;
        }
        const called = forgeCalls.started > callsBefore;
        if (called && forgeCalls.inFlight === 0 && Date.now() - forgeCalls.last >= FORGE_PRESET_QUIET_MS) break;
        if (!called && Date.now() - start >= FORGE_PRESET_SETTLE_MS) break;
        await nextFrame(50);
    }
    await nextFrame(TIMING.presetFrame);   // Gradio writes the last answer into the page after it arrives
    console.log('[ModelManager] Forge UI preset now:', currentForgePreset(),
                `(${forgeCalls.started - callsBefore} server calls, ${Date.now() - start} ms)`);
    return currentForgePreset() === preset;
}

// How long a preset switch is waited on: TIMING in core.mjs.
const FORGE_PRESET_SETTLE_MS = TIMING.presetSettle;

const FORGE_PRESET_QUIET_MS = TIMING.presetQuiet;

const FORGE_PRESET_MAX_MS = TIMING.presetMax;

/**
 * Select the modules the plan picked, and say what it could not find - for
 * every source's plan: a Civitai image's, a generation's, a task's (#302;
 * two functions before, whose checks and words are kept). Called after the
 * paste: it re-renders much of the page but never touches the modules.
 * Every model goes this way, SD and SDXL too - theirs is the image's own
 * VAE, or none. `vaeName`: a Civitai image's VAE, selected by name where
 * Forge has no VAE / Text Encoder control; `what`: how a generation's or a
 * task's missing modules are introduced; `sends`: whether the rest is sent -
 * a task's Load to UI sends nothing. `turn`: the Send's, which a newer one
 * replaces (takeTurn); `pressed`: pressCheckpoint's answer.
 */
async function applyModules(plan, { vaeName, what = 'This generation was made with', sends = true, turn = null,
                                    pressed = null } = {}) {
    const target = plan.target || plan.select || [];
    if (await patchForgeModules(target, turn, pressed)) {
        await checkForgeModules(target, turn);
    } else if (vaeName !== undefined && !plan.manage_modules) {
        await applyVaeSelection(vaeName);      // no Forge control: the A1111 way
    }
    // A generation's or a task's: what was loaded that Forge does not list now.
    // A missing checkpoint stopped a generation's send before it came here (sendInfotext).
    if (plan.modules_missing?.length) {
        // Not kept: the box is made to hold the plan's list (patchForgeModules),
        // so what was selected for that kind is taken out (#232).
        showNotice(`${what} ${plan.modules_missing.join(', ')}, which Forge does not list any more, `
                   + `so ${plan.modules_missing.length === 1 ? 'it is' : 'they are'} not selected`
                   + `${sends ? '; the rest is sent' : ''}.`);
    }
    const problems = [];
    if (plan.missing && plan.missing.length) {
        const names = plan.missing.map((kind) => MODULE_KIND_NAMES[kind] || kind).join(', ');
        problems.push(`This ${plan.preset} model also needs ${names}, which is not installed. `
                      + 'Add it to Forge\'s VAE or text_encoder folder, or select it in "VAE / Text Encoder".');
    }
    if (plan.not_found && plan.not_found.length) {
        problems.push(`The settings (\u2699 at the top right of the tab, in Send's text encoders `
                      + `and VAE) name ${plan.not_found.join(', ')} for ${plan.preset} models, but Forge does not `
                      + 'list it: check the name, or put the file in Forge\'s VAE or text_encoder folder.');
    }
    if (plan.upscaler_not_listed) {
        problems.push(`Forge does not list the upscaler ${plan.upscaler_not_listed}, so Hires fix keeps the image's: `
                      + 'it is in a folder this WebUI does not load, or was added since Forge started - '
                      + 'Forge reads its upscalers once, at startup.');
    }
    if (plan.own_not_listed) {
        problems.push(`Forge does not list ${plan.own_not_listed} in "VAE / Text Encoder", so it is not selected: `
                      + 'it is in a folder this WebUI does not load, or was added since Forge started.');
    }
    if (plan.modules_not_found?.length) {
        const missing = plan.modules_not_found;
        problems.push(`This image was made with ${listNames(missing)}, which Forge does not list, `
                      + `so ${missing.length === 1 ? 'it is' : 'they are'} not selected.`
                      // What the family's pick selected for what the model needs (#232).
                      + (plan.modules_instead?.length
                          ? ` Send selected ${listNames(plan.modules_instead)} for what this model needs.` : ''));
    }
    // A VAE of another family, left out by the plan (#303): each with its
    // kind, which already carries a comma - so the last joins with ", and".
    if (plan.modules_unfit?.length) {
        const named = plan.modules_unfit.map((u) => `${u.name}, a ${MODULE_KIND_NAMES[u.kind] || u.kind}`);
        const list = named.length > 1 ? `${named.slice(0, -1).join(', ')}, and ${named[named.length - 1]}` : named[0];
        problems.push(`This image names ${list}, which this model cannot use, `
                      + `so ${named.length === 1 ? 'it is' : 'they are'} not selected.`);
    }
    // A checkpoint that carries its own text encoders or VAE gets none of
    // those selected - Forge uses the checkpoint's - and says so: an empty
    // "VAE / Text Encoder" read as a send that had failed.
    // Not for a Send a newer one replaced: what is selected is not its own (#3).
    let bundled = '';
    if (plan.bundled && plan.bundled.length && !turnOver(turn)) {
        const names = listNames(plan.bundled.map((kind) => MODULE_KIND_NAMES[kind] || kind));
        bundled = target.length
            ? `This checkpoint brings its own ${names}: only what it lacks is selected in "VAE / Text Encoder".`
            : `This checkpoint brings its own ${names}: nothing is selected in "VAE / Text Encoder", `
              + 'and Forge uses the checkpoint\'s.';
    }
    if (problems.length) showNotice([...problems, bundled].filter(Boolean).join(' '));
    else if (bundled) showNotice(bundled, { info: true });
}

// ----------------------------------------------------------- a queued task
/**
 * Load a queued task into its tab (#160), set up as Send sets Forge up: its
 * UI preset and checkpoint first, then every control Generate takes - by
 * the tab's hidden button (scheduler/load.py), whose outputs they are,
 * as Forge's own selectCheckpoint asks through a hidden textbox and button -
 * then its VAE / text encoders. Not an infotext: Forge ticks Hires fix when
 * a text holds its keys, and a task with it off still holds them. What
 * could not be set keeps what was on screen, and is said - a checkpoint this
 * WebUI does not list too: the task is loaded with the one loaded (#314).
 * A task of several checkpoints (#400) is set up for its first, and txt2img
 * enters several mode with them all while its setting is on; with it off,
 * the notice says so. Answers the loader's answer, or null.
 */
export async function loadTask(taskId) {
    let plan = null;
    try {
        plan = await apiCall({ endpoint: '/model-manager/send/plan', params: { kind: 'task', task: Number(taskId) } });
    } catch (error) {
        plan = { success: false, error: error.message };
    }
    if (!plan?.success) {
        showNotice(`Could not load task #${Number(taskId)}: ${plan?.error || 'no answer'}`);
        return null;
    }
    const tab = plan.mode === 'img2img' ? 'img2img' : 'txt2img';
    const turn = takeTurn();
    await switchForgePreset(plan.preset, turn);
    const pressed = await pressCheckpoint(plan, turn);
    if (replacedBeforePaste(turn)) return null;
    // An earlier send's chips would stay; a task has none.
    showResourceChips(tab, []);
    const answer = await pressLoader(tab, { source: { kind: 'task', task: Number(taskId) } });
    if (answer.error) {
        showNotice(`Could not load task #${Number(taskId)}: ${answer.error}`);
        turnFailed(turn);
        return answer;
    }
    noteSent(tab, answer.sent_from);
    await applyModules(plan, { what: `Task #${Number(taskId)} was queued with`, sends: false, turn, pressed });
    if (plan.checkpoint_missing) {
        showNotice(`Task #${Number(taskId)} was queued with ${plan.checkpoint_missing}, which this WebUI does not `
                   + 'list: it is loaded with the checkpoint loaded now.', { info: true });
    }
    showGenerationTab(tab, answer.mode);
    // A task of several checkpoints (#400): txt2img holds them all, in
    // several mode, whatever the setting, which only starts the Resources
    // dialog's box; where the mode cannot hold, the first alone is set up, and said.
    const names = (plan.checkpoints || []).filter(Boolean);
    if (tab === 'txt2img' && names.length > 1) {
        const held = ready('several.enter') && await call('several.enter',
                                                           { names, source: { task: Number(taskId) } });
        if (held !== true) {
            showNotice(`Task #${Number(taskId)} holds ${names.length} checkpoints. Load to UI set up the first.`,
                       { info: true });
        }
    }
    // Its canvases through the mode's own button (#34, #299).
    if (tab === 'img2img') await pressCanvas(answer.mode, { task: Number(taskId) });
    const kept = [...(answer.skipped || []), ...(answer.notes || [])];
    if (kept.length) {
        showNotice(`Task #${Number(taskId)} is loaded. These keep what was on screen, or their defaults: `
                   + `${kept.join('; ')}.`, { info: true });
    }
    return answer;
}

/**
 * Ask `tab`'s hidden button (scheduler/load.py) to set the tab back - from a
 * task, `{task}`; a generation's image, `{generation, image}`; or an
 * infotext, `{paste, generation}` - and wait for its answer: the one that
 * carries this request's nonce, which Gradio writes in the same event as
 * every control. The time limit only says no answer came.
 */
function pressLoader(tab, request) {
    return pressHidden(`mm_load_${tab}_asked`, `mm_load_${tab}_answer`, `mm_load_${tab}`, request);
}

/**
 * Ask img2img's canvas button of `mode` (scheduler/load.py, #299) to fill
 * that mode's canvases - with a picture sent in, `{picture}`, its layer
 * emptied; or with the canvases a press or a task kept, `{generation}` or
 * `{task}` (#34) - and wait for its answer. The canvases are never the
 * settings button's: answering "leave as is" for one broke the next picture
 * any button handed it, Forge's own Send to img2img among them.
 */
function pressCanvas(mode, request) {
    if (!(Number(mode) >= 0 && Number(mode) <= 4)) return Promise.resolve({ source: null });
    return pressHidden('mm_load_img2img_canvas_asked', 'mm_load_img2img_canvas_answer',
                       `mm_load_img2img_canvas_${Number(mode)}`, request);
}

export async function pressHidden(askedId, answerId, buttonId, request) {
    const app = gradioApp();
    const asked = app.querySelector(`#${askedId} textarea`);
    const answered = app.querySelector(`#${answerId} textarea`);
    const button = app.querySelector(`#${buttonId}`);
    if (!asked || !answered || !button) return { error: 'its hidden button is not built', no_loader: true };
    const nonce = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    asked.value = JSON.stringify({ ...request, nonce });
    asked.dispatchEvent(new Event('input', { bubbles: true }));
    button.click();
    const until = Date.now() + TIMING.loadTask;
    while (Date.now() < until) {
        try {
            const answer = JSON.parse(answered.value || '{}');
            if (answer.nonce === nonce) return answer;
        } catch (e) { /* not an answer yet */ }
        await nextFrame();
    }
    return { error: 'Forge did not answer' };
}

// Why a send waits for its checkpoint, as the dialog's Send says it.
const CHECKPOINT_WAITS = {
    missing: 'The checkpoint is not in your library yet.',
    elsewhere: 'The checkpoint is in a folder this WebUI does not load.',
    not_listed: 'Forge does not list the checkpoint yet.',
    not_checkpoint: 'The image names no checkpoint.',
    not_named: 'This image names no checkpoint.',
    gone: 'The checkpoint is no longer on disk.',
    unseen: 'The checkpoint\'s drive or folder is not there now.',
    unsupported: 'No UI preset of Forge\'s is for the checkpoint\'s family.',
    // A Civitai Browser image the server could not fetch (#458): no wait mends these.
    image_gone: 'Civitai no longer has this image.',
    image_no_data: 'Civitai gave no generation data for this image.',
    image_failed: 'Could not fetch this image from Civitai: press Check again.',
};

/** A plan's image_problem (#458) as the dialog's reasons name it, or null. */
const imageWait = (plan) => (plan?.image_problem ? { reason: `image_${plan.image_problem.reason}` } : null);

/** The words for a Send whose image the server could not fetch (#458): its own, said after Forge changed or not. */
function imageProblemNotice(problem, { afterForge = false } = {}) {
    const words = problem?.message || 'Could not fetch this image from Civitai.';
    return afterForge ? `${words} Forge's UI preset and checkpoint were already switched for this image; `
                        + 'nothing was pasted.' : words;
}

/**
 * The plan once Forge lists its checkpoint (#323): one the library has in
 * this WebUI's folders that Forge has not listed yet - one added since the
 * page loaded: Forge lists them at every page load - is listed by Forge's
 * own refresh, waited for, and the plan asked again. The library was ahead
 * of Forge, and a stop asked the person to press Send twice for it. Any
 * other plan comes back as it is.
 */
async function whenListed(plan, askAgain) {
    if (plan?.checkpoint_problem?.reason !== 'not_listed') return plan;
    await refreshWebUiModelList();
    return (await askAgain()) || plan;
}

/**
 * The reason a server's answer gives for still waiting - one the dialog has
 * words for, else `missing` - or '' once the checkpoint can be loaded. The
 * dialog says what it waits for by it (#211).
 */
function waitReason(problem) {
    if (!problem) return '';
    return CHECKPOINT_WAITS[problem.reason] ? problem.reason : 'missing';
}

// Each of the usual settings as Send's notice names it (#378).
export const USUAL_WORDS = {
    sampler: (v) => String(v), schedule_type: (v) => String(v), steps: (v) => `${v} steps`, cfg: (v) => `CFG ${v}`,
    distilled_cfg: (v) => `Distilled CFG Scale ${v}`, shift: (v) => `Shift ${v}`,
};

/**
 * What a ticked Send applied of the pick's usual settings (#378), by the
 * server's answer at the Send - a generation recorded since the dialog asked
 * can move a count - or that none went, the image's own sent.
 */
export function usualNotice(usual, applied) {
    const name = usual?.name || 'the checkpoint';
    const words = Object.entries(USUAL_WORDS).filter(([key]) => applied?.[key] !== undefined && applied?.[key] !== null)
        .map(([key, word]) => word(applied[key]));
    if (!words.length) return `${name}'s usual settings could not be applied: the image's own were sent.`;
    return `Sent with ${name}'s usual settings: ${words.join(', ')}.`;
}

/**
 * That an image names no sampler (#508), by the server's `no_sampler`: what
 * the paste set the tab to instead, and whether a schedule type was given.
 */
function noSamplerNotice({ sampler, schedule_type: scheduleType, typed }) {
    return typed ? `This image names no sampler: ${sampler} is used instead, with ${scheduleType}.`
                 : `This image names no sampler or schedule type: ${sampler} and ${scheduleType} are used instead.`;
}

/** The names the settings' table holds (#507): `undefined`, which Civitai writes for a sampler it does not know, is none. */
const mappable = ({ name, kind }) => ['sampler', 'schedule type'].includes(kind) && String(name).toLowerCase() !== 'undefined';

/**
 * What a Send used in place of a sampler or schedule type this WebUI lacks
 * (#507), by the server's `stand_ins`: the person's own choices; and the names
 * it `lacking`, each `{name, kind}`, with none chosen. `kept`: a kept press,
 * whose control keeps what is on screen, where a paste has set Forge's own
 * fallback. A sentence each, none for none, as markup: the names escaped, and
 * a link to the settings' table, with a row for each name that has none chosen
 * - the server's `rows`, where a sampler's name is whole, as the table shows
 * it: `er_sde_beta57` for a missing beta57 it ends in.
 */
export function namesNotice({ stand_ins: used = [], lacking = [], rows = null, kept = false } = {}) {
    const said = [];
    if (used?.length) {
        const sent = used.map((u, at) => `${u.name} (${u.kind}) ${at ? '' : 'is sent '}as ${u.as}${u.with ? ` with ${u.with}` : ''}`);
        said.push(`${escapeHtml(listNames(sent))}, as ${settingLink(STAND_INS_SETTING, 'your settings')} say.`);
    }
    if (lacking?.length) {
        const names = lacking.map((u) => `${u.name} (${u.kind})`);
        said.push(escapeHtml(`${listNames(names)} ${names.length === 1 ? 'is' : 'are'} not in this WebUI${
            kept ? `: the current choice is kept for ${names.length === 1 ? 'it' : 'each'}` : ''}.`));
        const choose = (rows || lacking).filter(mappable).map(({ name, kind }) => ({ name, kind }));
        if (choose.length) {
            said.push(`${settingLink(STAND_INS_SETTING, 'Choose what Send uses instead', JSON.stringify(choose))}.`);
        }
    }
    return said;
}

/**
 * Sent with a checkpoint picked in the Resources dialog (#377), said after
 * the send as #278's was: what the pick is to the image, by the server's
 * word (send.pick_kind) - the `same` file under another Civitai model, a
 * `file` of its version, another `version` of its model, another `model`.
 * The plan's `preset` - for another model's pick its family, empty only
 * when that could not be read from the file (#404), where the notice once
 * said the VAE and text encoders were its family's - and its `target`, the
 * files selected, and `missing`, the kinds Forge lists none of: with one
 * missing, the files selected are named, or none.
 */
function insteadNotice(file, kind, { preset, target = [], missing = [], same_name: sameName = false,
                                     named = true } = {}) {
    // The image's own file, held under another Civitai model (#304): the same bytes.
    if (kind === 'same') return `Sent with ${file}: the checkpoint this image was made with, held in your library under another Civitai model.`;
    if (kind === 'model') {
        // What this send selected, said here in full: with a kind Forge lacks, "its own family's"
        // claimed modules the box did not get (#404). What is missing is another notice's own.
        const selected = target || [];
        let modules = 'The VAE and text encoders are its own family\'s, Hires fix uses the same checkpoint and modules';
        if (!preset) {
            modules = 'Its family could not be read from the file, so the UI preset is left as it was and none of '
                      + 'its family\'s VAE or text encoders are selected. Hires fix uses the same checkpoint and modules';
        } else if ((missing || []).length && !selected.length) {
            modules = 'None of its family\'s VAE or text encoders are selected: Forge lists none of them. '
                      + 'Hires fix uses the same checkpoint';
        } else if ((missing || []).length) {
            modules = `Of its family's VAE and text encoders, ${listNames(selected)} ${selected.length > 1 ? 'are' : 'is'} `
                      + 'selected. Hires fix uses the same checkpoint and modules';
        }
        // An image that names no checkpoint (#455): which model it was made with is not known either.
        if (!named) {
            return `Sent with ${file}. This image names no checkpoint, so it may not come out as made. ${modules}, `
                   + 'and the refiner is off.';
        }
        // Of the name the image gives its checkpoint, its model not known (#453): not said to be another's.
        const what = sameName ? 'a checkpoint of the name this image gives its own, though not its file: it may not '
                                + 'come out the same'
                              : 'a checkpoint of another model than this image\'s: it will not come out the same';
        return `Sent with ${file}, ${what}. ${modules}, and the refiner is off.`;
    }
    const what = kind === 'version' ? 'another version of the model' : 'another file of the version';
    return `Sent with ${file}, ${what} this image was made with: it may not come out exactly the same.`;
}

/**
 * A send stopped for the image's checkpoint: said at the top of the image's
 * Resources dialog, where a missing one can be downloaded - or, for an image
 * with no resources to list, in a notice. The dialog's own Send works once
 * the server says the checkpoint can be loaded. Nothing is moved or
 * downloaded by itself; one Forge does not list yet gets Forge's refresh.
 */
/**
 * Why a send stopped for its checkpoint, as the person reads it - any
 * image's, a Civitai one's or yours; or a checkpoint's gallery's own (`own`),
 * said in a notice alone: no wait in the dialog would end, as the gallery
 * asks by the file's path (#323).
 */
function checkpointNote(problem) {
    if (problem.own) {
        const own = `This gallery's checkpoint, ${problem.name}`;
        return {
            not_listed: `${own}, is in your library at ${problem.path}, but Forge does not list it even after `
                        + 'refreshing its checkpoint list, so nothing was set. Check that Forge\'s Checkpoint box '
                        + 'offers it, then press Send again.',
            elsewhere: `${own}, is in your library at ${problem.path}, a folder this WebUI does not load. `
                       + 'Move it into this WebUI\'s models folder, then Sync and press Send again.',
            gone: `${own}, is no longer at ${problem.path}. Sync with Civitai to bring your library up to date.`,
            // Its drive or folder away (#418): no sync brings it back.
            unseen: `${own}, is on a drive or in a folder that is not there now: ${problem.path}. `
                    + 'Connect it, then press Send again.',
        }[problem.reason];
    }
    const made = `The checkpoint this image was made with, ${problem.name}`;
    if (problem.reason === 'unsupported') {
        const named = problem.name ? `, ${problem.name},` : '';
        const article = /^[aeiou]/i.test(problem.base_model || '') ? 'an' : 'a';
        return `The checkpoint this image was made with${named} is ${article} ${problem.base_model} model, which no UI preset `
               + 'of Forge\'s is for. Send with one of yours: the image will not come out the same.';
    }
    return {
        missing: `${made}, is not in your library. Download it here, or pick one of yours below.`,
        elsewhere: `${made}, is in your library at ${problem.path}, a folder this WebUI does not load. `
                   + 'Move it into this WebUI\'s models folder, or download it here; then press Send.',
        not_listed: `${made}, is in your library at ${problem.path}, but Forge does not list it yet. `
                    + 'Its checkpoint list is being refreshed; Send works once it is.',
        not_checkpoint: 'This image does not say which checkpoint it was made with: what it names as one is '
                        + 'not a checkpoint, in your library or on Civitai.',
        not_named: 'This image names no checkpoint: pick one of yours to send it with.',
        // In the library, not there (#418): nothing to download - it is there once its drive is.
        unseen: `${made}, is in your library at ${problem.path}, on a drive or in a folder that is not there now. `
                + 'Connect it, or pick one of yours below.',
        gone: `${made}, is in your library at ${problem.path}, but no longer on disk; the next sync from the dialog `
              + 'forgets it. Pick one of yours below.',
    }[problem.reason];
}

async function stopForCheckpoint(img, model, version, problem, live = false, gallery = null) {
    const note = checkpointNote(problem);
    if (!note) return;
    console.log('[ModelManager] Not sent:', note);
    const send = civitaiSendLine({ img, model, version, live, gallery }, { opened: 'stop', problem });
    const listing = problem.reason === 'not_listed';
    if (listing) refreshWebUiModelList();
    if (!await showImageResources(img, version?.id, { note, send, recheck: listing, gallery })) showNotice(note);
}

/** The dialog's Send button, as the press that opened it: "Send to txt2img", or the img2img mode's. */
function sendButtonLabel(into, tab = 'txt2img') {
    if (into) return IMG2IMG_SENDS.find((s) => s.mode === Number(into.mode))?.label || 'Send to img2img';
    return `Send to ${tab}`;
}

// A checkpoint the library has, not there (#418): the answer to ask again
// once its drive is back is "not listed" - Forge has not listed it since -
// so a check then refreshes Forge's list, once, and asks again.
async function askAfterAway(last, ask) {
    const problem = await ask();
    if (!isAway(last) || problem?.reason !== 'not_listed') return problem;
    await refreshWebUiModelList();
    return ask();
}

/**
 * Whether the dialog can ask again about the image's own checkpoint: not
 * for one Civitai files under a family no preset runs, nor for no
 * checkpoint at all - nothing it offers changes those. Asked again, an
 * image that names none (#408) has nothing missing, and its Send would go
 * on: it waits for a pick.
 */
const checkable = (problem) => Boolean(problem) && !['not_checkpoint', 'unsupported', 'not_named'].includes(problem.reason)
    && !problem.own;

/**
 * The Resources dialog's Send line for a Civitai image (#377; resources.mjs
 * draws it): opened by a `stop`, by a press that asked to `choose`, or by the
 * `resources` button - which runs no plan, its box going by the image's
 * checkpoint row. Its Send sends as this tab's Send would, with the image's
 * own checkpoint or the one picked, and never opens the dialog again.
 */
function civitaiSendLine({ img, model, version, into = null, live = false, gallery = null },
                         { opened, problem = null, goesOn = false } = {}) {
    let last = problem?.reason;
    const named = imageCheckpoint(img);
    return {
        opened, goesOn,
        // A Civitai Browser image (#458): each ask fetches it, so the dialog asks again less often.
        live,
        // Whether the image names a checkpoint at all (#455): the dialog says so where it names none.
        named: namesCheckpoint(named),
        ready: opened === 'resources' ? undefined : !problem,
        // A checkpoint's gallery sends its own file: the image's row is not the one.
        galleryOwn: galleryIsCheckpoint(model, version) && !problem,
        why: problem ? CHECKPOINT_WAITS[problem.reason] || checkpointNote(problem) || CHECKPOINT_WAITS.missing : '',
        reason: problem ? waitReason(problem) : '', waits: CHECKPOINT_WAITS,
        check: checkable(problem)
            ? async () => {
                const asked = await askAfterAway(last, async () => {
                    const plan = await fetchSendPlan(model, version, img, null, live);
                    return imageWait(plan) || (plan || { checkpoint_problem: problem }).checkpoint_problem;
                });
                last = asked?.reason;
                return waitReason(asked);
            }
            : null,
        // The gallery's row goes on with them: a Send that stops again opens the dialog with it (#479's follow-up).
        run: () => sendGalleryImage({ img, model, version, into, live, gallery }),
        pick: (name, imageModel, usual = null) => sendGalleryImage({ img, model, version, into, useCheckpoint: name,
                                                                     imageModel, usual, live, gallery }),
        // Several ticked (#400): sent with the first, then several mode with them all.
        pickSeveral: (names, imageModel, entering) => sendThenSeveral(
            () => sendGalleryImage({ img, model, version, into, useCheckpoint: names[0], imageModel, live, gallery }), names,
            entering),
        // What send/usual is asked with for a pick (#378): the image, as send/plan takes it.
        usualSource: { kind: 'civitai', image: img.id, version_ids: named.versionIds.join(','),
                       hashes: named.hashes.join(','), ...galleryFileOf(model, version), ...(live ? { live: true } : {}) },
        button: sendButtonLabel(into),
        // Where it goes: several checkpoints are ticked only for txt2img (#400).
        tab: into ? 'img2img' : 'txt2img',
        list: { version_ids: named.versionIds.join(','), hashes: named.hashes.join(','), model_name: named.name,
                gallery_file: version?.file_path || '', gallery_base_model: version?.base_model || model?.base_model || '' },
    };
}

/** The same for one of your generations: `args` as sendInfotext takes them. */
function generationSendLine(args, { opened, problem = null, goesOn = false } = {}) {
    let last = problem?.reason;
    return {
        opened, goesOn,
        ready: opened === 'resources' ? undefined : !problem,
        why: problem ? CHECKPOINT_WAITS[problem.reason] || CHECKPOINT_WAITS.missing : '',
        reason: problem ? waitReason(problem) : '', waits: CHECKPOINT_WAITS,
        check: checkable(problem)
            ? async () => {
                // The reason, not only a name missing: a checkpoint not there
                // has a name, and is no checkpoint to send with (#418).
                const asked = await askAfterAway(last, async () => {
                    const answer = await fetchGenerationPlan(args.generationId);
                    // No answer: the stop's own problem, so a drive back still refreshes Forge's list.
                    if (!answer) return problem || { reason: 'missing' };
                    if (!answer.checkpoint_missing && !answer.checkpoint_problem) return null;
                    return answer.checkpoint_problem || { reason: 'missing' };
                });
                last = asked?.reason;
                return asked ? waitReason(asked) : '';
            }
            : null,
        run: () => sendInfotext(args),
        pick: (name, imageModel, usual = null) => sendInfotext({ ...args, useCheckpoint: name, imageModel, usual }),
        pickSeveral: (names, imageModel, entering) => sendThenSeveral(
            () => sendInfotext({ ...args, useCheckpoint: names[0], imageModel }), names, entering),
        usualSource: { kind: 'generation', generation: Number(args.generationId),
                       ...(args.imageId === null || args.imageId === undefined ? {} : { image: Number(args.imageId) }) },
        button: sendButtonLabel(args.into, sendTab({ mode: args.mode })),
        tab: args.into ? 'img2img' : sendTab({ mode: args.mode }),
        list: { generation: Number(args.generationId) },
    };
}

/**
 * Several checkpoints ticked in the Resources dialog (#400): the image sent
 * with the first, as made - each run takes its own usual settings when the
 * task is queued - and, once that send has landed in txt2img, several mode
 * with them all: `entering`, where they came from, how each is named and
 * what the list was asked with. A send that stopped or failed has said why,
 * and the mode is not entered; one several mode refuses is said here.
 */
async function sendThenSeveral(send, names, { source = null, labels = null, listParams = null } = {}) {
    const before = sendSettled;
    const sent = await send();
    // No paste began: it stopped - its checkpoint, the image - and said so.
    if (sent === false || sendSettled === before) return sent;
    if (await sendSettled !== true) return sent;
    const first = labels?.[names[0]] || names[0];
    if (lastSendTab !== 'txt2img') {
        showNotice(`Sent with ${first} into ${lastSendTab}: several checkpoints are queued from txt2img alone.`,
                   { info: true });
        return sent;
    }
    const held = ready('several.enter') && await call('several.enter', { names, source, labels, listParams });
    if (held !== true) {
        showNotice(`Sent with ${first}. Queuing several checkpoints needs a reload of this page: the Queue was `
                   + 'switched off and on in it.', { info: true });
    }
    return sent;
}

/**
 * The Send line a Resources button's dialog draws (#377), for a Civitai
 * image in a gallery - or null where its Send is disabled, for an image
 * Civitai gave no data: Send as… and the line go with Send.
 */
export function gallerySendLine({ img, model, version, live = false, gallery = null }) {
    if (cannotSend(img)) return null;
    return civitaiSendLine({ img, model, version, live, gallery }, { opened: 'resources' });
}

/** The same for one of your generations' images; null for one with nothing to send. */
export function generationResourcesLine({ infotext, mode, meta, generationId, imageId = null, own = null }) {
    if (generationSendRefusal({ infotext, meta }) || generationId === null || generationId === undefined) return null;
    return generationSendLine({ infotext, mode, meta, generationId, imageId, own }, { opened: 'resources' });
}

/** "a", "a and b", "a, b and c". */
function listNames(names) {
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] || '';
}

/**
 * A video's frames as Wan makes them, for an image-to-video model: Civitai
 * keeps neither its length nor its frame rate, so they are read from the
 * video itself. A copy is read rather than the upload - the upload can be a
 * GIF under an .mp4 name (sizedMediaUrl), whose length a video element
 * cannot read. null when it cannot be read: left to the preset, and said.
 */
async function videoFramesOf(img) {
    return videoFrames(await videoDuration(videoCopyUrl(img)));
}

/**
 * The image an image-to-video model starts from, as a file for img2img, or
 * null. Civitai does not keep the one the uploader used, so for a video it is
 * the first frame - after the video's encoding, and any upscaling since, but
 * the nearest there is. The original first; if the browser cannot decode it
 * (an animated upload is kept as a GIF under an .mp4 name) the card's copy,
 * which is small. For a still, the still.
 */
async function startFrame(img, isVideo) {
    const name = `civitai-${img.id || 'image'}`;
    if (!isVideo) {
        try {
            const response = await fetch(originalMediaUrl(img.url));
            const blob = response.ok ? await response.blob() : null;
            return blob ? { file: new File([blob], name, { type: blob.type }), small: false } : null;
        } catch (error) {
            console.warn('[ModelManager] Could not fetch the image:', error);
            return null;
        }
    }
    let blob = await firstFrame(originalMediaUrl(img.url));
    const small = !blob;
    if (!blob) blob = await firstFrame(videoCopyUrl(img));
    return blob ? { file: new File([blob], `${name}.png`, { type: 'image/png' }), small } : null;
}

/**
 * A video's first frame as a PNG, or null. Drawn from a video element onto a
 * canvas: Civitai's image server allows it (CORS), and if it ever stops, the
 * canvas refuses to export - an error, never a blank frame. Only enough of
 * the file is fetched to decode one frame.
 */
function firstFrame(url, timeoutMs = 20000) {
    return new Promise((resolve) => {
        const video = document.createElement('video');
        let settled = false;
        const finish = (blob) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            video.removeAttribute('src');
            video.load();
            resolve(blob || null);
        };
        const timer = setTimeout(() => finish(null), timeoutMs);
        video.crossOrigin = 'anonymous';
        video.muted = true;
        video.preload = 'auto';
        video.onloadeddata = () => {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = video.videoWidth;
                canvas.height = video.videoHeight;
                canvas.getContext('2d').drawImage(video, 0, 0);
                canvas.toBlob(finish, 'image/png');
            } catch (error) {
                console.warn('[ModelManager] Could not read the video\'s first frame:', error);
                finish(null);
            }
        };
        video.onerror = () => finish(null);
        video.src = url;
    });
}

/** Load a file into img2img's image, as its Upload button would. */
function giveImg2imgImage(file) {
    const input = gradioApp().querySelector('#img2img_image input[type="file"]');
    if (!input || typeof DataTransfer === 'undefined') return false;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
}

/** The gallery's own file, described as the server describes one. */
function galleryFile(model, version) {
    if (!version || !version.file_path) return null;
    const name = version.file_path.split(/[\\/]/).pop();
    return { file_stem: name.replace(/\.[^.]+$/, ''), file_type: fileTypeOf(version, model) };
}

// Where a send lands: the page's top, the WebUI's header - the checkpoint
// and the VAE / Text Encoder a send may have just set, to be seen (#263).
const SENT_TO = { top: 0 };

/**
 * Show txt2img, or img2img on the mode its record was made in - by their ids
 * (shared/tabs.mjs). Its plain img2img mode when the record does not say:
 * a pasted infotext names none. The mode was always the plain one, while the
 * number Forge reads as the mode said the record's (#34). Every send comes
 * through here, and a plain one ends txt2img's several mode (#400): its
 * Generate is the person's again. Load to UI of a task of several, and a
 * Send from the Resources dialog's ticks, enter it again after. `leave`
 * false: the same send has left it already, and shows the tab again later.
 */
function showGenerationTab(tab, mode = null, { leave = true } = {}) {
    if (leave && ready('several.leave')) call('several.leave');
    if (tab === 'img2img') {
        const going = goToTab('img2img', SENT_TO);
        showTab(IMG2IMG_MODES[Number(mode)] || 'img2imgMode');
        return going;
    }
    return goToTab('txt2img', SENT_TO);
}

/** A video's length in seconds, from its metadata alone; null if unreadable. */
function videoDuration(url, timeoutMs = 10000) {
    return new Promise((resolve) => {
        const video = document.createElement('video');
        const finish = (seconds) => {
            clearTimeout(timer);
            video.removeAttribute('src');
            video.load();
            resolve(seconds);
        };
        const timer = setTimeout(() => finish(null), timeoutMs);
        video.preload = 'metadata';
        video.muted = true;
        video.onloadedmetadata = () => finish(Number.isFinite(video.duration) ? video.duration : null);
        video.onerror = () => finish(null);
        video.src = url;
    });
}

/**
 * Apply a VAE choice on whichever UI this is.
 *
 * `vaeName` of null means the image named none, which must clear the
 * selection rather than leave the last one in place.
 */
async function applyVaeSelection(vaeName) {
    if (await applyForgeModules(vaeName ? [vaeName] : [])) return;

    // Classic Forge / A1111.
    if (typeof selectVAE === 'function') {
        selectVAE(vaeName || 'None');
        console.log('[ModelManager] Set VAE via selectVAE:', vaeName || 'None');
        return;
    }

    console.warn('[ModelManager] No VAE control found; leaving it alone');
}


// Send image generation params to txt2img using paste button
// The last send's work after the paste - scheduler, modules, hires - which
// runs on after a gallery's Send returns. Resolved once all of it is done.
let sendSettled = Promise.resolve();
// The tab the last paste went into: several mode is txt2img's alone (#400).
let lastSendTab = null;

/** Wait for the last send to finish setting Forge up: true once it landed, else false. */
export function whenSendSettled() {
    return sendSettled;
}

/**
 * Put a source's settings into a generation tab as Forge's own paste reads
 * them - run by the tab's hidden button (scheduler/load.py), in one event
 * with what Neo's paste gets wrong set right: the hires checkpoint and VAE /
 * text encoders, the refiner, from a generation's own record
 * (#7). Then what the paste leaves undone: the scheduler, which Forge does
 * not set from it, and hires fix, turned off when the infotext has none.
 * afterPaste runs at that point too, and may return a promise to wait for.
 * sendSettled waits for all of it.
 *
 * Each step waits for the one before to answer, never for a time: a fixed
 * 100 ms was shorter than every paste measured, 58 of 58 on Neo, so the
 * scheduler and modules were set before the paste had landed. Without the
 * hidden button, or Forge's paste function, the tab's own paste button is
 * pressed, and the page waits until the paste has rewritten the prompt -
 * the whole infotext there becomes its prompt alone. A time limit only says
 * nothing answered: the steps after it do not run.
 *
 * A Civitai image's Send, and a generation's, hand the loader their
 * `source` instead of a text (#302): the server builds the text - from the
 * image's stored record, or the generation's own with the chips' renames -
 * pastes it, and sets the scheduler and Hires fix in the same event; or
 * sets a generation's kept press back (#7), and then `whenReplayed` runs in
 * place of what follows a paste. Without the loader, Forge's paste button
 * takes the server's text.
 *
 * sendSettled answers whether the send landed: false where it said it could
 * not send. `progress`: the popup over the loader's press, the text's fetch
 * and the picture's, each alone - closed before the scheduler and afterPaste,
 * which need focus (#493).
 *
 * @returns {boolean} whether the paste could be made at all
 */
function pasteInfotext(tab, { source, afterPaste, into = null, whenReplayed = null, usual = null, turn,
                              progress = null }) {
    const promptTextarea = gradioApp().querySelector(`#${tab}_prompt textarea`);
    if (!promptTextarea) {
        console.error(`[ModelManager] Could not find ${tab} prompt textarea`);
        turnFailed(turn);
        return false;
    }
    lastSendTab = tab;
    // Set by the loader, in the paste's own event - or, where Forge's paste
    // button pastes instead, taken from the server's text and set after it.
    let scheduler = null;
    let hasHiresFix = false;

    sendSettled = (async () => {
        const answer = await underPopup(progress, () => pressLoader(tab, { source, ...(into ? { into } : {}) }));
        // A Civitai Browser image Civitai could not give for the paste (#458):
        // the page has already switched Forge for it, and says so.
        if (answer.image_problem) {
            showNotice(imageProblemNotice(answer.image_problem, { afterForge: true }));
            return false;
        }
        if (answer.no_paste || answer.no_loader) {
            // A source's text, scheduler and Hires fix: in the loader's
            // answer when only Forge's paste was missing, else asked.
            const pasting = answer.text !== undefined ? answer
                : await underPopup(progress, () => fetchSendText(source, into));
            if (pasting?.image_problem) {
                showNotice(imageProblemNotice(pasting.image_problem, { afterForge: true }));
                return false;
            }
            if (!pasting?.text) {
                showNotice('Could not send: the server did not answer.');
                return false;
            }
            ({ scheduler, hires: hasHiresFix } = pasting);
            if (!await pasteWithButton(tab, promptTextarea, pasting.text)) return false;
            noteSent(tab, answer.sent_from);
            if (usual) showNotice(usualNotice(usual, pasting.usual), { info: true });
            const used = namesNotice({ stand_ins: pasting.stand_ins });
            if (used.length) showNotice(null, { info: true, html: used.join(' ') });
            if (into) {
                showNotice('The settings are in img2img, but the picture could not be put in: '
                           + 'drop it in before generating.');
            }
        } else if (answer.error) {
            showNotice(`Could not send: ${answer.error}.`);
            return false;
        } else if (answer.replayed && whenReplayed) {
            noteSent(tab, answer.sent_from);
            if (usual) showNotice(usualNotice(usual, answer.usual), { info: true });
            const names = namesNotice({ ...answer, kept: true });
            if (names.length) showNotice(null, { info: true, html: names.join(' ') });
            await whenReplayed(answer);
            return true;
        } else {
            const put = into ? await underPopup(progress, () => putPicture(into)) : null;
            // Nothing pasted and no picture in: nothing of the image is in the tab.
            if (answer.pasted || (put && !put.error)) noteSent(tab, answer.sent_from);
            // What the paste button's own click does after it: the prompts' token counts.
            const recount = window[`recalculate_prompts_${tab}`];
            if (typeof recount === 'function') recount();
            // What the image names that this WebUI lacks (#307) - a sampler,
            // an upscaler, a detector - is said, and left as Forge's paste set
            // it; the files the loader kept the current choice for, after.
            const said = [];   // markup: the names escaped, a setting a link to it (#320)
            if (usual) said.push(escapeHtml(usualNotice(usual, answer.usual)));
            if (answer.no_sampler) said.push(escapeHtml(noSamplerNotice(answer.no_sampler)));
            said.push(...namesNotice({ stand_ins: answer.stand_ins, lacking: answer.unavailable, rows: answer.rows }));
            if (answer.missing?.length) {
                said.push(escapeHtml(`${listNames(answer.missing)} ${answer.missing.length === 1 ? 'is' : 'are'} not in `
                                     + 'this WebUI: the current choice is kept for it.'));
            }
            // The image's clip skip, put in the tab's Override settings by
            // the loader (#318): for its generations alone, the setting kept.
            // Above the setting's highest, left out (#339).
            if (answer.clip_skip?.highest != null) {
                const { value, yours, highest } = answer.clip_skip;
                said.push(`${escapeHtml(`The image's Clip skip ${value} is above your `)}${
                    settingLink(CLIP_SKIP_MAX_SETTING, 'Highest Clip skip')}${escapeHtml(` of ${highest}, so `
                    + `${yours == null ? 'your Clip Skip applies' : `your Clip Skip ${yours} applies`}.`)}`);
            } else if (answer.clip_skip) {
                const { value, yours } = answer.clip_skip;
                said.push(escapeHtml(`Clip skip ${value}, the image's, for this tab's generations (Override settings)`
                                     + `${yours == null ? '' : `; your setting stays ${yours}`}.`));
            }
            if (said.length) showNotice(null, { info: true, html: said.join(' ') });
        }
        // A source's scheduler and Hires fix were set by the loader, in the
        // paste's own event (#302) - unless Forge's paste button pasted it.
        const loaded = !(answer.no_paste || answer.no_loader);
        if (!loaded) await chooseInDropdown(`${tab}_scheduler`, scheduler || 'Automatic');
        const pending = afterPaste ? afterPaste() : null;

        // Reset hires fix if the infotext has no hires data. InputAccordion
        // uses a hidden checkbox - its value is set and events dispatched.
        if (!loaded && !hasHiresFix && tab === 'txt2img') {
            const hiresContainer = gradioApp().querySelector('#txt2img_hr-checkbox');
            const hiresCheckbox = hiresContainer?.querySelector('input[type="checkbox"]');
            if (hiresCheckbox && hiresCheckbox.checked) {
                hiresCheckbox.checked = false;
                hiresCheckbox.dispatchEvent(new Event('input', { bubbles: true }));
                hiresCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
                if (typeof inputAccordionChecked === 'function') {
                    inputAccordionChecked('txt2img_hr', false);
                }
                console.log('[ModelManager] Disabled hires fix (not in metadata)');
            }
        }
        await Promise.resolve(pending).catch(() => {});
        return true;
    })().catch((error) => {
        console.error('[ModelManager] Send failed after the paste:', error);
        return false;
    }).then((landed) => {
        if (!landed) turnFailed(turn);
        return landed;
    });
    return true;
}

/**
 * Forge's own paste, by its button, where the hidden one cannot run it:
 * whether it rewrote the prompt before the time limit. Both tabs' paste
 * buttons are id="paste"; each sits in its own tab's tools row.
 */
async function pasteWithButton(tab, promptTextarea, text) {
    let pasteButton = gradioApp().querySelector(`#${tab}_tools #paste`);
    if (!pasteButton && tab === 'txt2img') {
        pasteButton = gradioApp().querySelector('#paste')
            || gradioApp().querySelector('#txt2img_paste');   // SD.Next and others
    }
    if (!pasteButton) {
        console.error('[ModelManager] Could not find paste button');
        showNotice('Could not send: this tab has no paste button.');
        return false;
    }
    promptTextarea.value = text;
    promptTextarea.dispatchEvent(new Event('input', { bubbles: true }));
    pasteButton.click();
    const until = Date.now() + TIMING.pasteMax;
    while (Date.now() < until) {
        if (promptTextarea.value !== text) return true;
        await nextFrame();
    }
    showNotice('Forge did not paste the settings in time: the scheduler and the rest were not set.');
    return false;
}

/**
 * Send a gallery image to txt2img - img2img for an image-to-video model -
 * with Forge set up for it: its UI preset, checkpoint, modules, scheduler and
 * hires fix, its LoRAs and embeddings as chips. `model` is the library's
 * model the gallery is of, `version` the one it shows. `useCheckpoint`: a
 * checkpoint picked in the Resources dialog in place of the image's (#377),
 * by Forge's name, with `imageModel`, the model the dialog learnt the
 * image's checkpoint is of. `choose`: the tab's box is ticked, or Send as…
 * was pressed - the dialog opens with the list, whatever the plan says. The
 * tab reads its own box: this never does, as the dialog's own Send comes
 * back here. `live`: a Civitai Browser image (#458), never stored - the
 * server fetches it from Civitai for the plan and again for the paste, each
 * under the progress popup, and `model` is null: the gallery is `version`,
 * its Civitai version's id and base model alone. `gallery`: the gallery's
 * own model as a row, as the tab built it, for the dialog a stop or Send as…
 * opens (resources.mjs withGalleryRow): this module reads neither tab's shapes.
 */
export async function sendGalleryImage({ img, model, version, useCheckpoint = null, imageModel = null, into = null,
                                         choose = false, usual = null, live = false, gallery = null }) {
    // Into img2img (#299), its original with it: any image goes, whatever
    // its data lacks, under the progress popup while the server fetches it.
    const sending = into ? { mode: Number(into.mode), picture: { url: originalMediaUrl(img.url || '') },
                             width: img.width ?? null, height: img.height ?? null } : null;
    const pick = useCheckpoint ? { checkpoint: useCheckpoint, imageModel, usual } : null;
    const args = { img, model, version, into, live, gallery };
    // A stored image's - and any asked to choose, whose picture is fetched
    // only at the dialog's Send: the popup covers its plan alone (#505), as
    // the dialog waits on it. A Browser image's plan is fetched from Civitai,
    // Send as… too.
    if (!live && (!sending || (choose && !pick))) {
        return sendGalleryImageTo({ ...args, pick, choose, sending, planProgress: PLANNING });
    }
    // Opened over each fetch alone (underPopup), never over Forge's controls (#493).
    const progress = { open: () => showProgress('Fetching the image from Civitai\u2026') };
    await sendGalleryImageTo({ ...args, pick, choose, sending, progress });
    await sendSettled;
}

// Every Send waits on its plan before a dialog, a question or Forge is
// touched; a stored image's or a generation's showed nothing meanwhile, and
// read as a dead button (#505).
const PLANNING = { open: () => showProgress('Getting the image ready to send\u2026') };

/**
 * One fetch under the progress popup, closed as it answers: what `fetching`
 * answers. The popup is a modal, and nothing outside it takes focus while it
 * shows - Gradio opens a dropdown's list only on focus, so under it the VAE /
 * Text Encoder box offered nothing to put in, and Neo's UI preset could not
 * be switched (#493). So it covers a fetch, never a change of Forge's
 * controls; the loader's press, whose fetch is inside it, is a click, which a
 * modal does not stop. Without `progress`, no popup.
 */
async function underPopup(progress, fetching) {
    const shown = progress?.open();
    try {
        return await fetching();
    } finally {
        shown?.close();
    }
}

async function sendGalleryImageTo({ img, model, version, into = null, pick = null, choose = false, sending = null,
                                    progress = null, planProgress = progress, live = false, gallery = null }) {
    // An image Civitai gave no data has its Send disabled; pressed regardless
    // - the viewer's copy of a card drawn before - it is said, and nothing is
    // asked. Before anything reads the image's data: one with none threw on
    // it here (#266).
    const blocked = sending ? '' : cannotSend(img);
    if (blocked) {
        showNotice(blocked);
        return;
    }
    // Into img2img an image with no data goes too (#299): the server makes
    // its size the picture's. Its data is read here for the chips alone.
    const meta = img.meta || {};

    let turn = null;
    let pasted = false;
    try {
        // Forge's UI preset first: changing it resets what the image is about
        // to set. The chips' resources are asked meanwhile.
        const filesAsked = fetchImageFiles(img);
        // Each answer completes the image before anything reads it (#481's follow-up).
        const askPlan = async () => completedBy(img, await fetchSendPlan(model, version, img, pick, live));
        // Under the popup, every Send's (#458, #505): closed before the
        // dialog, a question or Forge's switch (#493). `planProgress` covers
        // the plan alone; `progress`, a Browser image's or one sent into
        // img2img, covers the paste's fetches too.
        const plan = await underPopup(planProgress, async () => whenListed(await askPlan(), askPlan));
        // The server builds what is pasted (#302): with no plan, there is
        // nothing to send - where the page once built a text of its own.
        if (!plan) {
            showNotice('Could not send: the server did not answer.');
            return;
        }
        // A Browser image Civitai could not give at this press (#458):
        // said, no dialog, nothing in Forge changed.
        if (plan.image_problem) {
            console.log('[ModelManager] Not sent:', plan.image_problem.message);
            showNotice(imageProblemNotice(plan.image_problem));
            return;
        }

        // The checkpoint, the one thing a send cannot go without: the
        // gallery's own file when it is a checkpoint's, else the image's.
        // One Forge cannot load stops it (#134) - the gallery's own with a
        // notice alone (#323).
        const problem = plan.checkpoint_problem;
        if (choose && !pick) {
            // Asked to choose (#377): the dialog opens with the list, whatever the plan said.
            const note = problem ? checkpointNote(problem) || '' : '';
            const send = civitaiSendLine({ img, model, version, into, live, gallery },
                                         { opened: 'choose', problem, goesOn: Boolean(problem && sending && !problem.own) });
            if (problem?.reason === 'not_listed' && !problem.own) refreshWebUiModelList();
            await showImageResources(img, version?.id, { note, send, recheck: problem?.reason === 'not_listed', gallery });
            return;
        }
        // Into img2img a checkpoint problem is said, not a stop: said once the
        // question below (#315) has let the send go on, never for one that did not.
        const kept = problem && sending ? keptCheckpointNote(problem) : null;
        if (!kept && problem?.own) {
            const note = checkpointNote(problem);
            console.log('[ModelManager] Not sent:', note);
            showNotice(note);
            return;
        } else if (!kept && problem) {
            await stopForCheckpoint(img, model, version, problem, live, gallery);
            return;
        }
        // A weight Forge's paste cannot read (#315): asked before anything in Forge changes.
        let mend = false;
        if (plan.prompt_problem) {
            mend = await weightQuestion(plan.prompt_problem, sending || plan.video === 'i2v' ? 'img2img' : 'txt2img');
            if (!mend) return;
        }
        if (kept) showNotice(kept, { info: true });
        if (plan.instead) {
            // A checkpoint's gallery's pick keeps its notice: the gallery's file is the one it stands for.
            const named = namesCheckpoint(imageCheckpoint(img)) || galleryIsCheckpoint(model, version);
            showNotice(insteadNotice(plan.instead, plan.pick, { ...plan, named }), { info: true });
        }

        // An image-to-video model starts from an image, which txt2img has
        // no way to give it - it failed in the sampler - so it goes to
        // img2img, with the image. Fetched meanwhile: the preset takes time.
        const isVideo = isVideoUrl({ url: img.url, type: img.type });
        const tab = sending || plan.video === 'i2v' ? 'img2img' : 'txt2img';
        const framing = tab === 'img2img' && !sending ? startFrame(img, isVideo) : null;

        turn = takeTurn();
        await switchForgePreset(plan.preset, turn);

        // After the preset, which brings back a checkpoint of its own: the
        // gallery's or the image's, by the name Forge lists it under.
        const pressed = await pressCheckpoint(plan, turn);
        if (replacedBeforePaste(turn)) return false;

        // A video model makes a still unless it is told how many frames:
        // Neo reads Batch size as Frames on the Wan preset. The server makes
        // the size Wan's; the frames are read here, where the video plays.
        const video = Boolean(plan.video) && !sending;
        let frames = null;
        if (video && isVideo) {
            frames = await videoFramesOf(img);
            if (!frames) showNotice('Could not read this video\'s length: Frames are left as the Wan preset has them.');
        }

        // What the server builds the text from (send.civitai_settings). The
        // image's LoRAs and embeddings, for the chips; a LoRA its prompt
        // names under another name than the file here is renamed to it - the
        // chips' rule, so the renamed prompts go with the source.
        const files = await filesAsked;
        const resources = collectResourceChips(meta, files, galleryFile(model, version));
        const source = { kind: 'civitai', image: img.id, video, frames,
                         upscaler: tab === 'txt2img' ? plan.upscaler || null : null,
                         denoise: tab === 'img2img' && !sending ? 1 : null, ...(mend ? { mend: true } : {}),
                         ...(live ? { live: true } : {}) };
        if (pick) {
            // A pick (#377): the loader leaves the image's Hires fix and refiner out for another model's.
            const named = imageCheckpoint(img);
            Object.assign(source, { use_checkpoint: pick.checkpoint, image_model: pick.imageModel || null,
                                    version_ids: named.versionIds.join(','), hashes: named.hashes.join(','),
                                    ...galleryFileOf(model, version), ...(pick.usual ? { usual: true } : {}) });
        }
        if (resources.renames.length) {
            const rename = (text) => resources.renames
                .reduce((out, { from, to }) => renameLoraTags(out, from, to), text);
            source.prompt = rename(meta.prompt);
            source.negative_prompt = rename(meta.negativePrompt);
        }

        if (replacedBeforePaste(turn)) return false;
        // A Browser image is fetched again for its text (#458), under the popup.
        pasted = pasteInfotext(tab, {
            source,
            into: sending,
            progress,
            usual: pick?.usual,
            turn,
            afterPaste: async () => {
                updateResourceChipStates(tab);
                // After the paste: it re-renders much of the page, and it never
                // touches the modules itself - Neo reads "Module 1"/"Module 2"
                // from an infotext, not the "VAE:" line we write. A model whose
                // text encoders and VAE are separate gets the ones it needs; an
                // SD or SDXL one, the image's own VAE.
                return applyModules(plan, { vaeName: plan.named_vae, turn, pressed });
            },
        });
        if (!pasted) return;

        showGenerationTab(tab, sending?.mode);
        // With the kind of embedding the model loads: a chip says which it skips (#179).
        resourceChipSources[tab] = { img, gallery: galleryFile(model, version), files,
                                     embeddings: plan.embeddings };
        showResourceChips(tab, arrangeChips(resources.chips, resourceChipSources[tab]));
        lookUpMissingChips(tab);

        // The start frame goes in once img2img is showing: its canvas sizes
        // the image to itself, and a hidden one has no size.
        if (framing) {
            const frame = await framing;
            if (!frame || !giveImg2imgImage(frame.file)) {
                showNotice('This image-to-video model needs a start image, and this one\'s could '
                           + 'not be loaded: drop an image into img2img before generating.');
            } else if (frame.small) {
                showNotice('The video could not be decoded at full size, so its start frame comes '
                           + 'from Civitai\'s small preview copy: consider a larger image.');
            }
        }

        console.log(`[ModelManager] Sent to ${tab}:`, { image: img.id, checkpoint: plan.checkpoint || null, source });

    } catch (error) {
        console.error('[ModelManager] Error sending to txt2img:', error);
        if (turn !== null && !pasted) turnFailed(turn);
    }
}
