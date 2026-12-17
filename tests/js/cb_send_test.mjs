// Send for the Civitai Browser's images (#458), from the Resources dialog.
//
// The Browser's images are never stored: a Send of one names it `live`, and
// the server fetches its record from Civitai for the plan and again for the
// paste. The page sends the image's id and `live`, the gallery as its
// Civitai version's base model alone - no library file - and nothing of the
// image's data; shows the progress popup while a fetch runs; says a problem
// Civitai gave, before Forge changes or after; and asks again less often for
// a stopped Send, each ask a fetch. Both the plan and the loader stood in.
import { act, answerQuestions, call, checker, browserGalleryAnswer, mountTab, press, sendLoaders, sharedModule,
         startTab } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_civitai_browser.py');
// A Browser image's re-check step and its limit, near the real 3 s in 10 s:
// Windows wakes a 100 ms timer at about 109, so asks go out near 0, 110, 220
// and 330, the fourth inside 340 - and without the cap a fifth would follow.
window.mmTiming = { poll: 20, sendRecheck: 20, sendRecheckLive: 100, sendRecheckMax: 340, pasteMax: 50, frame: 5,
                    notice: 60000 };
const { check, waitFor, done } = checker();

document.body.insertAdjacentHTML('afterbegin', `
    <div id="tabs">
        <button id="tab_txt2img-button">txt2img</button>
        <button id="tab_img2img-button">img2img</button>
        <button id="tab_civitai_browser_tab-button" class="selected" aria-selected="true">Civitai Browser</button>
    </div>
    <div id="txt2img_prompt"><textarea></textarea></div>
    <div id="txt2img_neg_prompt"><textarea></textarea></div>
    <div id="txt2img_neg_prompt_row"></div>
    <div id="txt2img_tools"><button id="paste"></button></div>
    <div id="img2img_prompt"><textarea></textarea></div>
    <div id="img2img_tools"><button id="paste"></button></div>
    <span class="filter-tool-buttons" id="decoy_row"></span>`);
// The decoy stands in for the Model Manager's toolbar buttons, earlier in the
// page (#497): Previous Position's button goes in this tab's (24).

// ---------------------------------------------------------- the loader
const GONE = 'Civitai no longer has this image, so it cannot be sent.';
const FAILED = 'Could not fetch this image from Civitai (Request timed out). Press Send again to try once more.';
let loaderMode = 'pasted';                // pasted, problem, no_paste
let loaderDelay = 0;
const loaderAsked = sendLoaders(document, {
    sourceText: () => 'a lighthouse by the sea\nSteps: 20, Seed: 7',
    delay: () => loaderDelay,
    answer: () => (loaderMode === 'problem' ? { image_problem: { reason: 'gone', message: GONE }, error: GONE }
        : loaderMode === 'no_paste' ? { no_paste: true, error: 'no paste' } : { pasted: true }),
});

// ---------------------------------------------------------- the server
const GALLERY_VERSION = 70;
const IMAGE = {
    id: 1, url: 'https://example.invalid/1.jpeg', nsfwLevel: 1, browsingLevel: 1, mm_level: 1,
    mm_level_from_prompt: false, width: 832, height: 1216,
    meta: { prompt: 'a lighthouse by the sea', steps: 20, seed: 7,
            civitaiResources: [{ type: 'Checkpoint', name: 'Base XL', modelVersionId: 4001, modelId: 400 },
                               // The gallery's own named last: first in its dialogs (#479).
                               { type: 'LORA', name: 'Reed', modelVersionId: 7001, modelId: 700 },
                               { type: 'LORA', name: 'Gallery Own', modelVersionId: GALLERY_VERSION, modelId: 7 }] },
};
// One Civitai gave no generation data: nothing to send.
const BARE = { id: 2, url: 'https://example.invalid/2.jpeg', nsfwLevel: 1, browsingLevel: 1, mm_level: 1,
               mm_level_from_prompt: false, width: 512, height: 512, meta: null };
// Made on Civitai's generator: its resources listed by version alone, as a
// drawn image's come once the draw fills nothing (#481's follow-up) - but one,
// named by its maker. Its plan's answer lists them as the server filled them.
const BARE_CP = { id: 3, url: 'https://example.invalid/3.jpeg', nsfwLevel: 1, browsingLevel: 1, mm_level: 1,
                  mm_level_from_prompt: false, width: 832, height: 1216,
                  meta: { prompt: 'a lily field', steps: 20,
                          civitaiResources: [{ modelVersionId: 4005, weight: 1 }, { modelVersionId: 5001, weight: 0.7 },
                                             { modelVersionId: 6001, name: 'My Own' }] } };
const FILLED_3 = [{ modelVersionId: 4005, weight: 1, type: 'Checkpoint', name: 'Lily Base', modelId: 405, modelVersionName: 'v1' },
                  { modelVersionId: 5001, weight: 0.7, type: 'LORA', name: 'Lily Glow', modelId: 501, modelVersionName: 'v2' },
                  { modelVersionId: 6001, type: 'LORA', name: 'Theirs', modelId: 601, modelVersionName: 'v3' }];
// The same kind of image, its checkpoint one the library holds.
const BARE_HELD = { id: 4, url: 'https://example.invalid/4.jpeg', nsfwLevel: 1, browsingLevel: 1, mm_level: 1,
                    mm_level_from_prompt: false, width: 832, height: 1216,
                    meta: { prompt: 'a reed bank', steps: 20, civitaiResources: [{ modelVersionId: 4006, weight: 1 }] } };
const PICK = { name: 'pick_v1.safetensors [aa]', file: 'pick_v1.safetensors', family: 'xl', read: true, supported: true,
               model: 'Pick', version: 'v1', base_model: 'SDXL 1.0' };
const PLAN_OK = { success: true, kind: 'civitai', preset: null, checkpoint: null, target: [], modules_missing: [] };
let hasKey = true;                        // ui-options' has_api_key
let planMode = 'ok';                      // ok, missing, unseen, problem, weight
let imageReason = 'failed';               // the problem's reason, where planMode is problem
let planHeld = null;
let textMode = 'ok';
const plans = [];
const texts = [];
const usualAsked = [];
const listsAsked = [];
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, json: async () => structuredClone(body) });
    if (href.includes('/model-manager/ui-options')) {
        return reply({ success: true, has_api_key: hasKey, samplers: ['Euler'], schedulers: ['Automatic'],
                       choose_checkpoint: false, usual_settings: true, family_names: { xl: 'SDXL' },
                       gallery_hide_nsfw: false, hide_promptless_images: false });
    }
    if (href.includes('/model-manager/send/plan')) {
        const params = Object.fromEntries(new URL(href, 'http://x').searchParams);
        if (params.text) {
            // Whether Send's progress popup was up as the text was fetched (#493).
            texts.push({ ...params, popup: Boolean(popup()) });
            return reply(textMode === 'problem' ? { success: false, error: GONE, image_problem: { reason: 'gone', message: GONE } }
                : { success: true, text: 'a lighthouse by the sea\nSteps: 20, Seed: 7', scheduler: 'Automatic', hires: false });
        }
        plans.push(params);
        if (planHeld) await planHeld.promise;
        if (planMode === 'problem') {
            return reply({ success: true, kind: 'civitai', image_problem: { reason: imageReason, message: FAILED } });
        }
        if (planMode === 'weight') {
            return reply({ ...PLAN_OK, prompt_problem: { weights: [{ was: '(sky:.1.1)', now: '(sky:1.1)', negative: false }],
                                                         mendable: true, error: 'could not convert' } });
        }
        if (planMode === 'missing') {
            return reply({ ...PLAN_OK, checkpoint_missing: 'Base XL', checkpoint_problem: { reason: 'missing', name: 'Base XL' } });
        }
        if (planMode === 'unseen') {
            return reply({ ...PLAN_OK, checkpoint_problem: { reason: 'unseen', name: 'base_xl.safetensors',
                                                             path: 'X:\\sd\\base_xl.safetensors' } });
        }
        return reply(params.image === '3' ? { ...PLAN_OK, resources: FILLED_3 } : PLAN_OK);
    }
    if (href.includes('/model-manager/send/checkpoints')) {
        listsAsked.push(Object.fromEntries(new URL(href, 'http://x').searchParams));
        return reply({ success: true, checkpoints: [PICK], suggested: [], picked: null, loaded: null,
                       same_base: { base_model: null, names: [] }, family: 'xl' });
    }
    if (href.includes('/model-manager/send/usual')) {
        usualAsked.push(Object.fromEntries(new URL(href, 'http://x').searchParams));
        return reply({ success: true, applies: false, kind: 'own' });
    }
    if (href.includes('/resolve-hashes')) return reply({ success: true, resolved: {}, deferred: [] });
    if (href.includes('/missing-resources')) {
        // Only what is asked, as the server answers: each dialog's lookup
        // then types its own rows.
        const asked = JSON.parse(new URLSearchParams(String(init.body || '')).get('versions') || '[]')
            .map((v) => String(v.version_id));
        // The images listed by version alone: Civitai answers after the
        // library has, so the box is started from rows its lookup has not typed.
        if (asked.some((id) => id === '4005' || id === '4006')) await new Promise((resolve) => setTimeout(resolve, 80));
        const known = {
            4001: { model_id: 400, base_model: 'SDXL 1.0', file_type: 'Checkpoint', name: 'Base XL', version_name: 'v1' },
            4005: { model_id: 405, base_model: 'SDXL 1.0', file_type: 'Checkpoint', name: 'Lily Base', version_name: 'v1' },
            4006: { model_id: 406, base_model: 'SDXL 1.0', file_type: 'Checkpoint', name: 'Reed Base', version_name: 'v1' },
            5001: { model_id: 501, base_model: 'SDXL 1.0', file_type: 'LORA', name: 'Lily Glow', version_name: 'v2',
                    file_stem: 'lily_glow_v2' },
            6001: { model_id: 601, base_model: 'SDXL 1.0', file_type: 'LORA', name: 'Theirs', version_name: 'v3',
                    file_stem: 'theirs_v3' } };
        return reply({ success: true, versions: Object.fromEntries(asked.filter((id) => known[id]).map((id) => [id, known[id]])) });
    }
    // The image's checkpoint, Base XL, held in the library: the dialog's Send unticked goes with it.
    if (href.includes('/image-resources')) {
        return reply({ success: true, hashes: {}, other_files: {}, names: {}, embeddings: [],
                       versions: { 4001: { file_path: 'C:/models/Stable-diffusion/base_xl.safetensors',
                                           file_name: 'base_xl.safetensors', model_type: 'Checkpoint' },
                                   4006: { file_path: 'C:/models/Stable-diffusion/reed_base.safetensors',
                                           file_name: 'reed_base.safetensors', model_type: 'Checkpoint' } } });
    }
    if (href.includes('/images')) return reply(browserGalleryAnswer(href, [IMAGE, BARE, BARE_CP, BARE_HELD]));
    if (href.includes('/model-manager/civitai/models')) {
        return reply({ success: true, nextCursor: null, pageSize: 20,
            models: [{ id: 7, name: 'Sea Spray', type: 'LORA', stats: {}, creator: {},
                       modelVersions: [{ id: GALLERY_VERSION, baseModel: 'SDXL 1.0', images: [IMAGE], files: [] }] }] });
    }
    return reply({ success: true });
};

// A place noted before the page was reloaded: its button shows as the tab starts (24).
localStorage.setItem('cb_scroll_position', '900');
await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));
const keptAtStart = document.getElementById('cb_scroll_restore_btn')?.style.display;

const $ = (id) => document.getElementById(id);
const card = () => document.querySelector('#cb_images .mm-image-card');
const resourcesButton = () => Array.from(card()?.querySelectorAll('.mm-image-actions button') || [])
    .find((b) => b.textContent.trim().startsWith('Resources'));
const dialogs = () => Array.from(document.querySelectorAll('.mm-resources-modal'));
const dialog = () => dialogs().at(-1);
const dialogSend = () => dialog()?.querySelector('[data-action="resources.sendAgain"]');
const line = () => (dialog()?.querySelector('.mm-res-send-status')?.textContent || '').replace(/\s+/g, ' ').trim();
const notices = () => Array.from(document.querySelectorAll('.mm-notice')).map((n) => n.textContent.replace(/\s+/g, ' ').trim());
const popup = () => document.querySelector('.mm-progress');
const closeDialogs = () => document.querySelectorAll('dialog').forEach((d) => d.open && d.close());
const setChoose = (on) => {
    const box = dialog()?.querySelector('[data-action="resources.chooseTick"]');
    if (!box) return;
    box.checked = on;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
};
// A press of what may not be drawn - the old code has no Send here: a check fails, not the suite.
const tap = (element) => element && press(element);
// The weight question (#315), answered Send with this: whether the popup showed while it asked.
const popupAtQuestion = [];
answerQuestions((question, words) => {
    if (!words.includes('Forge cannot read')) return undefined;
    popupAtQuestion.push(Boolean(popup()));
    return 'send';
});
const popupOverStop = [];
const hold = () => {
    let release;
    const promise = new Promise((resolve) => { release = resolve; });
    planHeld = { promise, release };
    return () => { planHeld = null; release(); };
};
// Send pressed in the dialog, the server answering the checkpoint stops it:
// the stop's own dialog, its box unticked so its line says why.
const stopped = async () => {
    const before = dialogs().length;
    tap(dialogSend());
    await waitFor('the stop\'s dialog', () => dialogs().length > before
        || dialog()?.querySelector('[data-action="resources.chooseTick"]')?.checked);
    await waitFor('its list', () => dialog()?.querySelector('[data-action="resources.chooseTick"]'));
    popupOverStop.push(Boolean(popup()));
    setChoose(false);
    await waitFor('its line', () => line());
};
const openResources = async () => {
    closeDialogs();
    tap(resourcesButton());
    await waitFor('the dialog', () => dialog()?.querySelector('[data-action="resources.sendAgain"]'));
};

$('cb_status').textContent = '';
act('civitaiBrowser.search');
await waitFor('the grid', () => $('cb_status').textContent.startsWith('Showing'));
await act('civitaiBrowser.openModel', { index: 0 });
await waitFor('the gallery', () => resourcesButton());

// -------------------- 13. a checkpoint picked: what the page sends, and no more
await openResources();
check('the Resources dialog has a Send line here (#458)', Boolean(dialogSend()), true);
// Without one, every check below would wait out its time limit: the suite ends here.
if (!dialogSend()) done();
setChoose(true);
await waitFor('the list', () => dialog()?.querySelector('.mm-pick-row'));
const all = dialog().querySelector('[data-action="resources.pickTab"][data-family="all"]');
if (all) press(all);
const radio = Array.from(dialog().querySelectorAll('.mm-pick-row input')).find((i) => i.value === PICK.name);
if (radio) {
    radio.checked = true;
    press(radio);
}
await waitFor('Send enabled for the pick', () => dialogSend() && !dialogSend().disabled);
plans.length = 0;
tap(dialogSend());
await waitFor('the loader asked', () => loaderAsked.length === 1);
const asked = plans.at(-1) || {};
check('13. the plan asked for a Browser image: its id, live, the gallery\'s base model and the pick - no file, no data',
      [asked.image, asked.live, asked.base_model, asked.use_checkpoint, 'file_path' in asked, 'meta' in asked,
       'prompt' in asked],
      ['1', 'true', 'SDXL 1.0', PICK.name, false, false, false]);
const source = loaderAsked.at(-1)?.source || {};
check('    and the loader\'s source: the image\'s id, live, the pick - nothing of the image\'s data',
      [source.kind, source.image, source.live, source.use_checkpoint, 'meta' in source, 'prompt' in source],
      ['civitai', 1, true, PICK.name, false, false]);
check('    and the pick\'s usual settings asked for the same image, live: its own values are fetched too',
      [usualAsked.at(-1)?.image, usualAsked.at(-1)?.live, usualAsked.at(-1)?.checkpoint], ['1', 'true', PICK.name]);
// Nothing sent: every check below would wait out its time limit, so the suite ends here.
if (!loaderAsked.length) done();

// ------------------------- 14. the dialog's Send, unticked, the checkpoint held
await openResources();
setChoose(false);
await waitFor('Send ready', () => dialogSend() && !dialogSend().disabled);
tap(dialogSend());
await waitFor('the second loader ask', () => loaderAsked.length === 2);
check('14. unticked, the image\'s checkpoint held: sent with it, live, no pick',
      [loaderAsked.at(-1)?.source?.live, 'use_checkpoint' in (loaderAsked.at(-1)?.source || {})], [true, false]);

// ------------------------------------------- 15. the popup while it is fetched
await openResources();
setChoose(false);
await waitFor('Send ready', () => dialogSend() && !dialogSend().disabled);
let release = hold();
tap(dialogSend());
await waitFor('the plan asked', () => planHeld && plans.length >= 1);
await waitFor('the popup', () => popup());
check('15. the progress popup while the plan is fetched',
      popup()?.textContent.includes('Fetching the image from Civitai'), true);
loaderDelay = 150;
release();
await waitFor('the loader asked again', () => loaderAsked.length === 3);
check('    and again while the paste\'s is', Boolean(popup()), true);
await waitFor('the popup closed', () => !popup());
check('    closed once the loader answered', Boolean(popup()), false);
// The weight question (#315): asked with the popup closed, the popup back for the paste's fetch.
planMode = 'weight';
await openResources();
setChoose(false);
await waitFor('Send ready', () => dialogSend() && !dialogSend().disabled);
const loadsBeforeWeight = loaderAsked.length;
tap(dialogSend());
await waitFor('the question answered, the loader asked', () => loaderAsked.length > loadsBeforeWeight);
const popupAtWeightPaste = Boolean(popup());
await waitFor('the popup closed after the weight\'s paste', () => !popup());
check('    the weight question asked with no popup over it, the popup back for the paste, closed after',
      [popupAtQuestion, popupAtWeightPaste, Boolean(popup()), loaderAsked.at(-1)?.source?.mend],
      [[false], true, false, true]);
planMode = 'ok';
loaderDelay = 0;

// ----------------------------------- 16. a problem the plan says: nothing goes
await openResources();
setChoose(false);
await waitFor('Send ready', () => dialogSend() && !dialogSend().disabled);
planMode = 'problem';
const loaderBefore = loaderAsked.length;
tap(dialogSend());
await waitFor('the notice', () => notices().some((n) => n.includes(FAILED)));
check('16. the plan answers a problem: its words said, nothing pasted, no other dialog opened',
      [notices().some((n) => n.includes(FAILED)), loaderAsked.length - loaderBefore, Boolean(popup()), dialogs().length <= 1],
      [true, 0, false, true]);
// A stop's dialog - its checkpoint's drive away, which it asks about at each
// Check again - then Civitai failing the image's fetch.
planMode = 'unseen';
await openResources();
setChoose(false);
await waitFor('Send ready', () => dialogSend() && !dialogSend().disabled);
await stopped();
planMode = 'problem';
const asksAtCheck = plans.length;
await call('resources.checkAgain');
await waitFor('the line says it', () => line().includes('Could not fetch this image from Civitai'));
// No wait mends it: the timed re-check ends at the first answer, nothing more is fetched.
await new Promise((resolve) => setTimeout(resolve, 300));
check('    no popup over the stop\'s dialog', popupOverStop, [false]);
check('    Check again in a stop\'s dialog: the line says it, asked once, Send waits, Check again offered again',
      [line(), plans.length - asksAtCheck, dialogSend()?.disabled,
       Boolean(dialog()?.querySelector('[data-action="resources.checkAgain"]'))],
      ['Could not fetch this image from Civitai: press Check again.', 1, true, true]);
// Each reason's words on the line, and Check again only where a press may
// change the answer: a failed fetch. A Send needs no API key (#459).
for (const [reason, words, again] of [['gone', 'Civitai no longer has this image.', false],
                                      ['no_data', 'Civitai gave no generation data for this image.', false]]) {
    imageReason = reason;
    await call('resources.checkAgain');
    await waitFor(`the line for ${reason}`, () => line() === words);
    check(`    ${reason}: the line says "${words}", Check again ${again ? 'offered' : 'not offered'}`,
          [line(), Boolean(dialog()?.querySelector('[data-action="resources.checkAgain"]'))], [words, again]);
}
imageReason = 'failed';

// -------------------- 17. a problem the paste says, after Forge has changed
planMode = 'ok';
loaderMode = 'problem';
await openResources();
setChoose(false);
await waitFor('Send ready', () => dialogSend() && !dialogSend().disabled);
tap(dialogSend());
const AFTER = `${GONE} Forge's UI preset and checkpoint were already switched for this image; nothing was pasted.`;
await waitFor('the loader\'s notice', () => notices().some((n) => n.includes(AFTER)));
check('17. the loader answers a problem: its words, and that Forge was already switched',
      notices().some((n) => n.includes(AFTER)), true);
loaderMode = 'no_paste';
textMode = 'problem';
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
await openResources();
setChoose(false);
await waitFor('Send ready', () => dialogSend() && !dialogSend().disabled);
tap(dialogSend());
await waitFor('the text route\'s notice', () => notices().some((n) => n.includes(AFTER)));
check('    and where Forge\'s paste is not there, the text route\'s problem: the same',
      [texts.at(-1)?.live, notices().some((n) => n.includes(AFTER))], ['true', true]);
check('    the popup up while that text was fetched (guard, #493)', texts.at(-1)?.popup, true);
loaderMode = 'pasted';
textMode = 'ok';

// -------------------------------- 25. a stopped Send asks again less often
planMode = 'missing';
await openResources();
setChoose(false);
await waitFor('Send ready', () => dialogSend() && !dialogSend().disabled);
await stopped();
const asksBefore = plans.length;
await call('resources.checkAgain');
await new Promise((resolve) => setTimeout(resolve, 600));
const asks = plans.length - asksBefore;
check('25. a stopped Browser Send asks again every 100 ms here, not 20, and none past its 340 ms: four asks at most',
      [asks >= 3, asks <= 4], [true, true]);
planMode = 'ok';

// ------------------- 19. the cards' Send and Send as…: disabled with no data
const cards = () => Array.from(document.querySelectorAll('#cb_images .mm-image-card'));
const cardButton = (index, cls) => cards()[index]?.querySelector(cls);
check('19. an image Civitai gave no data: both drawn disabled, the reason in their title',
      [cardButton(1, '.mm-send-btn')?.disabled, cardButton(1, '.mm-send-as-btn')?.disabled,
       cardButton(1, '.mm-send-btn')?.getAttribute('title'), cardButton(1, '.mm-send-as-btn')?.getAttribute('title')],
      [true, true, 'Civitai gave this image no generation data: nothing to send.',
       'Civitai gave this image no generation data: nothing to send.']);
check('    an image with data: both enabled', [cardButton(0, '.mm-send-btn')?.disabled,
                                               cardButton(0, '.mm-send-as-btn')?.disabled], [false, false]);

// --------------------- 20. Send as…: the popup, then the dialog with the list
closeDialogs();
release = hold();
plans.length = 0;
tap(cardButton(0, '.mm-send-as-btn'));
await waitFor('the plan asked', () => plans.length >= 1);
await waitFor('the popup', () => popup());
const popupForSendAs = Boolean(popup());
release();
await waitFor('the dialog, its list ticked', () => dialog()?.querySelector('[data-action="resources.chooseTick"]')?.checked);
check('20. Send as…: the popup while the plan is fetched, then the dialog with the list ticked, no popup over it',
      [popupForSendAs, dialog()?.querySelector('[data-action="resources.chooseTick"]')?.checked, Boolean(popup())],
      [true, true, false]);
check('    its plan asked for the image, live, the gallery\'s base model, no file, nothing of the data',
      [plans[0]?.image, plans[0]?.live, plans[0]?.base_model, 'file_path' in (plans[0] || {}), 'prompt' in (plans[0] || {})],
      ['1', 'true', 'SDXL 1.0', false, false]);
const drawnVersions = () => Array.from(dialog()?.querySelectorAll('[data-res-name]') || []).map((cell) => cell.dataset.resName);
check('    the gallery\'s own model first under the checkpoint (#479)', drawnVersions(), ['4001', '70', '7001']);

// ----------------- 21. Send: a missing checkpoint stops it, a held one is sent
closeDialogs();
planMode = 'missing';
const dialogsBeforeStop = dialogs().length;
const loadsBeforeStop = loaderAsked.length;
tap(cardButton(0, '.mm-send-btn'));
await waitFor('the stop\'s dialog', () => dialogs().length > dialogsBeforeStop
    || dialog()?.querySelector('[data-action="resources.chooseTick"]')?.checked);
check('21. Send, the image\'s checkpoint missing: the stop\'s dialog saying so, with the list, nothing pasted',
      [Boolean(dialog()), (dialog()?.textContent || '').includes('is not in your library'),
       dialog()?.querySelector('[data-action="resources.chooseTick"]')?.checked, loaderAsked.length - loadsBeforeStop],
      [true, true, true, 0]);
check('    the gallery\'s own model first there too (#479)', drawnVersions(), ['4001', '70', '7001']);
closeDialogs();
planMode = 'ok';
const loadsBeforeHeld = loaderAsked.length;
tap(cardButton(0, '.mm-send-btn'));
await waitFor('the paste', () => loaderAsked.length > loadsBeforeHeld);
check('    held: sent with it, live, no dialog',
      [loaderAsked.length - loadsBeforeHeld, loaderAsked.at(-1)?.source?.live, loaderAsked.at(-1)?.source?.image,
       dialogs().filter((d) => d.isConnected && d.closest('dialog')?.open).length], [1, true, 1, 0]);

// -------------------- 22. the viewer opened from a card, its buttons the card's
const viewButton = () => cards()[0]?.querySelector('[data-view-index]');
// The viewer opens on a click on the card's image, which names no action.
viewButton()?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the viewer', () => document.querySelector('.mm-viewer'));
const viewerSend = () => document.querySelector('.mm-viewer .mm-send-btn');
check('22. the viewer: Send and Send as… among its buttons',
      [Boolean(viewerSend()), Boolean(document.querySelector('.mm-viewer .mm-send-as-btn'))], [true, true]);
const loadsBeforeViewer = loaderAsked.length;
tap(viewerSend());
await waitFor('the viewer closed', () => !document.querySelector('.mm-viewer'));
await waitFor('the viewer\'s Send pasted', () => loaderAsked.length > loadsBeforeViewer);
check('    its Send closes the viewer and sends the image, live',
      [Boolean(document.querySelector('.mm-viewer')), loaderAsked.length - loadsBeforeViewer,
       loaderAsked.at(-1)?.source?.live], [false, 1, true]);

// ------------------------- several checkpoints ticked, from a Browser image
// The dialog's several press: sent with the first, live as any Browser Send.
const browserLine = (await sharedModule('send.mjs')).gallerySendLine(
    { img: IMAGE, model: null, version: { id: GALLERY_VERSION, base_model: 'SDXL 1.0' }, live: true });
const plansBeforeSeveral = plans.length;
const loadsBeforeSeveral = loaderAsked.length;
browserLine?.pickSeveral([PICK.name, 'second_v1.safetensors [bb]'], null, {});
await waitFor('the several press\'s paste', () => loaderAsked.length > loadsBeforeSeveral);
check('    several checkpoints: the plan and the paste for the first, live',
      [plans.slice(plansBeforeSeveral).at(-1)?.live, plans.slice(plansBeforeSeveral).at(-1)?.use_checkpoint,
       loaderAsked.at(-1)?.source?.live, browserLine?.usualSource?.live], ['true', PICK.name, true, true]);

// ---------------- 23. a stored gallery's Send line names nothing live (guard)
// The Model Manager's and the Civitai Images tab's images are stored: their
// line - what its usual settings and several checkpoints are asked with, its
// own Send - goes as before, whatever a Browser line does.
const { gallerySendLine } = await sharedModule('send.mjs');
const storedLine = gallerySendLine({ img: IMAGE, model: { id: 1, base_model: 'SDXL 1.0', model_type: 'LORA' },
                                    version: { id: GALLERY_VERSION, file_path: 'C:/models/Lora/sea_spray.safetensors',
                                               base_model: 'SDXL 1.0', file_type: 'LORA' } });
check('23. a stored gallery\'s Send line: no live in its usual settings\' source, nor on the line',
      ['live' in (storedLine?.usualSource || {}), Boolean(storedLine?.live)], [false, false]);

// ----------------- no API key: an image without data says so, not the key
// Civitai gives an image's generation data with or without a key (#459): the
// disabled Send names the image, as with a key.
hasKey = false;
const options = await sharedModule('ui_options.mjs');
options.refreshUiOptions();
await options.apiKeyStatus();
closeDialogs();
const drawnBefore = cardButton(1, '.mm-send-btn');
await act('civitaiBrowser.openModel', { index: 0 });
const NO_DATA = 'Civitai gave this image no generation data: nothing to send.';
await waitFor('the cards drawn again', () => cardButton(1, '.mm-send-btn') && cardButton(1, '.mm-send-btn') !== drawnBefore);
check('no API key: an image with no data says Civitai gave it none, Send as… too - not that a key is needed',
      [cardButton(1, '.mm-send-btn')?.disabled, cardButton(1, '.mm-send-btn')?.getAttribute('title'),
       cardButton(1, '.mm-send-as-btn')?.getAttribute('title')], [true, NO_DATA, NO_DATA]);
check('    an image with data, the key missing all the same: both enabled, as before (guard)',
      [cardButton(0, '.mm-send-btn')?.disabled, cardButton(0, '.mm-send-btn')?.getAttribute('title'),
       cardButton(0, '.mm-send-as-btn')?.disabled], [false, null, false]);
hasKey = true;

// ------------- 24. Previous Position, as the Model Manager's (#458, 0.91.4)
// Send notes the page's place and the image sent; the button before Search
// brings that image back into view; a right-click forgets it.
const restoreButton = () => document.getElementById('cb_scroll_restore_btn');
const showing = () => Boolean(restoreButton()) && restoreButton().style.display !== 'none';
const CARD_0 = '#cb_images .mm-image-card[data-index="0"]';
// The place is noted as the press comes, before the page leaves: the page's
// height is changed the moment the press returns, as the switch to txt2img
// would, and a place noted after it would read that.
closeDialogs();
planMode = 'ok';
const loadsBeforePlace = loaderAsked.length;
Object.defineProperty(window, 'scrollY', { value: 1700, configurable: true });
tap(cardButton(0, '.mm-send-btn'));
Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
await waitFor('the Send pasted', () => loaderAsked.length > loadsBeforePlace);
check('24. Send notes the image sent and the height before the press, and the button shows in this tab\'s row, just before Search',
      [localStorage.getItem('cb_scroll_target'), localStorage.getItem('cb_scroll_position'), showing(),
       // A boolean: a missing group read as undefined, and undefined !== null passed (#497).
       Boolean(restoreButton()?.closest('.filter-tool-buttons')?.closest('#civitai_browser_app')),
       restoreButton()?.nextElementSibling?.id],
      [CARD_0, '1700', true, true, 'cb_search_btn']);
check('    a place kept from before a reload: the button shown as the tab started', keptAtStart, 'inline-flex');
check('    the button names an action this tab provides',
      Boolean(globalThis.__mmOffered?.has(restoreButton()?.dataset.action)), true);
const scrolled = [];
const scrollBefore = window.HTMLElement.prototype.scrollIntoView;
window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() { scrolled.push(this); };
if (globalThis.__mmOffered?.has(restoreButton()?.dataset.action)) tap(restoreButton());
window.HTMLElement.prototype.scrollIntoView = scrollBefore;
check('    pressed: the image sent is brought into view',
      [scrolled.length, scrolled[0] === document.querySelector(CARD_0)], [1, true]);
restoreButton()?.dispatchEvent(new window.Event('contextmenu', { bubbles: true, cancelable: true }));
check('    right-clicked: forgotten, the button gone',
      [showing(), localStorage.getItem('cb_scroll_target'), localStorage.getItem('cb_scroll_position')],
      [false, null, null]);

// Show in Model Manager notes the place alone: no image was sent. Its button
// is drawn only for a model in the library, which this one is not: the action
// it names is called.
Object.defineProperty(window, 'scrollY', { value: 1500, configurable: true });
const leftForModelManager = call('civitaiBrowser.showInModelManager', { modelId: '400' });
Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
await leftForModelManager;
check('    Show in Model Manager: the height noted, no image',
      [localStorage.getItem('cb_scroll_position'), localStorage.getItem('cb_scroll_target'), showing()],
      ['1500', null, true]);

// -------- 26. an image whose resources are listed by version alone (#481's follow-up)
// The Resources dialog opened before any Send: its own lookup types its rows,
// and the line takes the image's checkpoint from them - the image's copy
// names none, and the dialog writes nothing into it.
const card3Button = (label) => Array.from(cards()[2]?.querySelectorAll('.mm-image-actions button') || [])
    .find((b) => b.textContent.trim().startsWith(label));
const showAllText = async () => {
    tap(card3Button('Show All'));
    await waitFor('Show All', () => document.getElementById('mm_meta_modal'));
    const text = document.getElementById('mm_meta_modal')?.textContent || '';
    document.querySelector('#mm_meta_modal .mm-modal-close')?.click();
    return text;
};
try {
closeDialogs();
tap(card3Button('Resources'));
await waitFor('its dialog', () => dialog()?.querySelector('[data-action="resources.sendAgain"]'));
// Its checkpoint, not in the library, is named by the dialog's own rows once
// its lookup answers: the line never says the image names none.
await waitFor('the list asked once the lookup typed the rows', () => listsAsked.some((asked) => asked.version_ids === '4005'));
await waitFor('the list', () => dialog()?.querySelector('.mm-pick-row'));
const tickedByItself = dialog()?.querySelector('[data-action="resources.chooseTick"]')?.checked;
setChoose(false);
await waitFor('the unticked line', () => line() && line() !== 'Pick a checkpoint to send with.');
check('26. the dialog before any Send, its checkpoint by version alone and not held: ticked, and unticked not said to name none',
      [tickedByItself, line() === 'This image names no checkpoint: pick one of yours.'], [true, false]);
setChoose(true);
check('    its checkpoint list asked with the checkpoint its rows found', listsAsked.at(-1)?.version_ids, '4005');
const allTab = dialog().querySelector('[data-action="resources.pickTab"][data-family="all"]');
if (allTab) press(allTab);
const pickRadio = Array.from(dialog().querySelectorAll('.mm-pick-row input')).find((i) => i.value === PICK.name);
if (pickRadio) {
    pickRadio.checked = true;
    press(pickRadio);
}
await waitFor('the pick\'s usual settings', () => usualAsked.at(-1)?.checkpoint === PICK.name);
check('    the pick\'s usual settings asked with it too', usualAsked.at(-1)?.version_ids, '4005');
closeDialogs();
check('    the dialog writes nothing into the image', /Lily Glow|Lily Base/.test(await showAllText()), false);

// Its checkpoint held: once the lookup has typed the row, the box starts
// again from it - unticked, sent with the image's own checkpoint.
const card4Resources = () => Array.from(cards()[3]?.querySelectorAll('.mm-image-actions button') || [])
    .find((b) => b.textContent.trim().startsWith('Resources'));
closeDialogs();
tap(card4Resources());
await waitFor('its dialog', () => dialog()?.querySelector('[data-action="resources.sendAgain"]'));
await waitFor('the line, once the lookup typed the row', () => line() === 'Sends with the image\'s own checkpoint.');
check('    its checkpoint held, by version alone: unticked by itself, sent with it',
      [line(), dialog()?.querySelector('[data-action="resources.chooseTick"]')?.checked, dialogSend()?.disabled],
      ['Sends with the image\'s own checkpoint.', false, false]);
setChoose(true);
await waitFor('its list', () => listsAsked.some((asked) => asked.version_ids === '4006'));
check('    and its list, ticked, asked with that checkpoint', listsAsked.at(-1)?.version_ids, '4006');
closeDialogs();

// Send: the plan's answer completes the image before anything reads it.
const plansBefore3 = plans.length;
const loadsBefore3 = loaderAsked.length;
tap(card3Button('Send'));
await waitFor('its paste', () => loaderAsked.length > loadsBefore3);
check('    its Send asks with no checkpoint id - the page\'s copy names none, the dialog having written nothing',
      'version_ids' in (plans[plansBefore3] || {}), false);
await waitFor('its chips, the missing LoRA among them', () => /lily_glow_v2/.test(
    document.getElementById('mm_resource_chips_txt2img')?.textContent || ''));
check('    a LoRA listed by version alone, which the library lacks, has its chip',
      /lily_glow_v2/.test(document.getElementById('mm_resource_chips_txt2img')?.textContent || ''), true);
const after = await showAllText();
check('    the image completed in place, each entry only where it lacked: its maker\'s name kept',
      [/Lily Glow/.test(after), /My Own/.test(after), /Theirs/.test(after)], [true, true, false]);

// Send as…: the pick goes with the checkpoint's id, read from the completed image.
const loadsBeforePick = loaderAsked.length;
tap(card3Button('Send as'));
await waitFor('the dialog, its list ticked', () => dialog()?.querySelector('[data-action="resources.chooseTick"]')?.checked);
await waitFor('the list', () => dialog()?.querySelector('.mm-pick-row'));
const allTab2 = dialog().querySelector('[data-action="resources.pickTab"][data-family="all"]');
if (allTab2) press(allTab2);
const pick2 = Array.from(dialog().querySelectorAll('.mm-pick-row input')).find((i) => i.value === PICK.name);
if (pick2) {
    pick2.checked = true;
    press(pick2);
}
await waitFor('Send enabled for the pick', () => dialogSend() && !dialogSend().disabled);
tap(dialogSend());
await waitFor('the pick\'s paste', () => loaderAsked.length > loadsBeforePick);
check('    a pick sends the image\'s checkpoint id', loaderAsked.at(-1)?.source?.version_ids, '4005');
} catch (error) {
    check('26. an image whose resources are listed by version alone', String(error), null);
}

// The Resources dialog's View, leaving for another model: the image whose dialog it was.
localStorage.removeItem('cb_scroll_target');
await openResources();
const view = dialog()?.querySelector('[data-action="resources.view"]');
tap(view);
await waitFor('View noted the place', () => localStorage.getItem('cb_scroll_target'));
check('    the Resources dialog\'s View: the image whose dialog it was',
      [Boolean(view), localStorage.getItem('cb_scroll_target')], [true, CARD_0]);

done();
