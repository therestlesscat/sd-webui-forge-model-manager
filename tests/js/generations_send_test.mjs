// The Generations tab sends with nothing but the shared code (#91). Send -
// Forge's VAE / Text Encoder control, the UI preset, the paste, the chips -
// lived in the Model Manager's script, and the Generations tab reached it
// through that tab: without its script loaded, nothing could be sent.
//
// Here the Generations tab is loaded alone. Its Send hands the generation to
// the tab's hidden button as its source (#302) - the server pastes its
// infotext, or sets its kept press back (#7), and says which - and shows the
// tab it was made in; the Model Manager's script never loads. What the server
// does with the source is send_text_test.py's and img2img_send_test.py's.
import { ROOT, act, call, checker, mountTab, sendLoaders, sharedModule, startTab } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_generations.py');
const { check, waitFor, done } = checker();

// ------------------------------------------- Forge's generation tabs
document.body.insertAdjacentHTML('afterbegin', `
    <div id="tabs">
        <button id="tab_txt2img-button">txt2img</button>
        <button id="tab_img2img-button">img2img</button>
        <button id="tab_generations_tab-button" class="selected" aria-selected="true">Generations</button>
    </div>
    <div id="txt2img_prompt"><textarea></textarea></div>
    <div id="txt2img_tools"><button id="paste"></button></div>
    <div id="txt2img_scheduler"><input></div>
    <div id="img2img_prompt"><textarea></textarea></div>
    <div id="img2img_tools"><button id="paste"></button></div>
    <div id="txt2img_hr-checkbox"><input type="checkbox" checked></div>`);
const pasted = { txt2img: 0, img2img: 0 };
const buttonPastes = { txt2img: 0, img2img: 0 };
for (const tab of ['txt2img', 'img2img']) {
    document.querySelector(`#${tab}_tools #paste`).addEventListener('click', () => { buttonPastes[tab] += 1; });
}
// What the server's button answers: a paste, unless a test says otherwise.
let loaderAnswer = () => ({ pasted: true });
let loaderDelay = 0;
const loaderAsked = [];
const timeline = [];
// Whether Send's progress popup was up as the loader was asked (#505, #493).
const popupAtLoader = [];
sendLoaders(document, { onAsk: (tab, request) => {
    loaderAsked.push({ tab, ...request });
    popupAtLoader.push(Boolean(document.querySelector('.mm-progress')));
    if (request.source !== undefined) pasted[tab] += 1;
    timeline.push(['answered', performance.now() + loaderDelay]);
}, answer: (tab, request) => loaderAnswer(tab, request), delay: () => loaderDelay,
   // A pasted source's text is the server's: the image's own, here.
   sourceText: () => image.infotext });
document.querySelector('#txt2img_hr-checkbox input').addEventListener('change',
    () => timeline.push(['hires off', performance.now()]));
const lastSource = () => [...loaderAsked].reverse().find((r) => r.source !== undefined)?.source;
const shown = [];
document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => shown.push(b.id)));

// ------------------------------------------------------------- the server
const INFOTEXT = 'a lighthouse at dusk\nSteps: 20, Sampler: Euler, Schedule type: Karras, Seed: 7';
const image = {
    id: 11, generation_id: 1, position: 0, seed: 7, width: 832, height: 1216,
    meta: { prompt: 'a lighthouse at dusk', steps: 20, sampler: 'Euler', 'Schedule type': 'Karras' },
    infotext: INFOTEXT, url: '/model-manager/generations/images/11/file', exists: true,
    mm_level: 1, mm_level_from_prompt: false, user_level: null, prompt_level: 1, loras: [],
};
const generation = { id: 1, mode: 'txt2img', created_at: '2026-10-02T10:00:00', image_count: 1 };
const asked = [];
// Send's plan for a generation (#302): nothing to set up, unless a section says otherwise.
const NO_PLAN = { success: true, inputs: false, preset: null, checkpoint: null, target: [], modules_missing: [] };
let planAnswer = NO_PLAN;
let tiles = [{ kind: 'generation', generation, matching_count: 1, images: [image], loras: [], level: 1, user_level: null }];
globalThis.fetch = async (url) => {
    const href = String(url);
    asked.push(href);
    const reply = (body) => ({ ok: true, json: async () => body });
    if (href.includes('/ui-options')) {
        return reply({ success: true, samplers: ['Euler', 'Euler a'], schedulers: ['Automatic', 'Karras'],
                       gallery_hide_nsfw: true, generations_hide_nsfw: true, generations_enabled: true });
    }
    if (href.includes('/generations/browse')) {
        return reply({ success: true, more: false,
                       tiles,
                       state: { total: 1, filtered: 1, hidden_nsfw: 0, nsfw_count: 0, nsfw_images: 'safe',
                                stored_generations: 1 },
                       scope: { count: 1 } });
    }
    if (href.includes('/model-manager/send/plan')) return reply(planAnswer);
    // The Resources dialog's lookup (#362): the one LoRA an image names.
    if (href.includes('/model-manager/resolve-hashes')) {
        return reply({ success: true, deferred: [], resolved: {
            aaaaaaaaaa: { version_id: 11, model_id: 10, name: 'sea_spray', model_type: 'LORA', version_name: 'v1' } } });
    }
    return reply({ success: true });
};

await startTab('generations');
const { ready } = await import(`file:///${ROOT}/javascript/shared/calls.mjs`);
document.dispatchEvent(new window.Event('DOMContentLoaded'));
await waitFor('the grid', () => document.querySelectorAll('#gen_grid .gen-tile').length === 1);

// ------------------------------------------------------------------ Send
// Where the page is asked to scroll: Send lands at the page's top, where the
// WebUI's header shows the checkpoint and modules it may have set - not at
// the scroll the Generations tab had (#263). Its tab bar is 120 px down here.
const scrolls = [];
let pageY = 5000;
Object.defineProperty(window, 'scrollY', { get: () => pageY, configurable: true });
window.scrollTo = (x, y) => { pageY = typeof x === 'object' ? x.top : y; scrolls.push(pageY); };
document.getElementById('tabs').getBoundingClientRect = () => ({ top: 120 - pageY, bottom: 160 - pageY, height: 40, width: 800 });
await act('generations.send', { tile: 0 });
await waitFor('the paste', () => pasted.txt2img > 0);
check('the Model Manager\'s script is not loaded', ready('modelManager.sendImage'), false);
check('Send hands the tab it was made in the generation and its image, as the source (#302)',
      lastSource(), { kind: 'generation', generation: 1, image: 11, renames: [] });
check('through that tab\'s hidden button, once, and not Forge\'s paste button',
      [pasted.txt2img, pasted.img2img, buttonPastes.txt2img], [1, 0, 0]);
check('and shows the tab', shown, ['tab_txt2img-button']);
await waitFor('the landing', () => scrolls.length > 1);
check('and lands at the page\'s top, the checkpoint and modules in view (#263): the tab bar, then 0',
      scrolls, [120, 0]);
check('having asked how the generation was made, on Send\'s one route',
      asked.some((href) => href.includes('/model-manager/send/plan') && href.includes('kind=generation')
                           && href.includes('generation=1')), true);

// A LoRA the prompt names by its alias - as Forge writes it, "Alias from
// file" chosen - is pasted under its file's name, as a Civitai image's Send
// does: its chip names the file, and is lit only by a tag with that name.
// Image 1031's chip named the file, and its prompt the alias. The page works
// out the rename from the chips and sends it with the source; the server
// applies it, and leaves the Lora hashes out (send_text_test.py, #302).
const ALIASED = 'a flower, <lora:training_6485327-20260725085836447:1>\n'
    + 'Steps: 20, Seed: 7, Lora hashes: "training_6485327-20260725085836447: 426e6c6522db", Version: neo';
Object.assign(image, {
    infotext: ALIASED,
    meta: { prompt: 'a flower, <lora:training_6485327-20260725085836447:1>', steps: 20,
            resources: [{ type: 'lora', name: 'training_6485327-20260725085836447', hash: '426e6c6522db', weight: 1 }] },
});
const fetchBefore = globalThis.fetch;
globalThis.fetch = async (url, ...rest) => (String(url).includes('/model-manager/image-resources')
    ? { ok: true, json: async () => ({ success: true, versions: {}, names: {},
        hashes: { '426e6c6522db': { version_id: 5, file_stem: 'Anime_Girl-Flower_ill_epoch_10', file_type: 'LORA' } } }) }
    : fetchBefore(url, ...rest));
await act('generations.send', { tile: 0 });
await waitFor('the second paste', () => pasted.txt2img > 1);
check('a LoRA its prompt names by alias: its rename to the file\'s name goes with the source',
      lastSource()?.renames, [{ from: 'training_6485327-20260725085836447', to: 'Anime_Girl-Flower_ill_epoch_10' }]);
globalThis.fetch = fetchBefore;

// ------------------------------------------ what follows the paste waits for it
// The scheduler and Hires fix are the loader's, in the paste's own event
// (#302): the page leaves Hires fix as the loader left it. What follows - the
// modules - waits for the answer, never a fixed time: 100 ms was shorter than
// every paste measured on Neo (58 of 58).
Object.assign(image, { infotext: INFOTEXT, meta: { prompt: 'a lighthouse at dusk', steps: 20 } });
const { whenSendSettled } = await sharedModule('send.mjs');
await whenSendSettled();                      // the last send's own steps done
loaderDelay = 400;
timeline.length = 0;
document.querySelector('#txt2img_hr-checkbox input').checked = true;
const started = performance.now();
await act('generations.send', { tile: 0 });
await whenSendSettled();
check('the Send settles only once the loader has answered, 400 ms on, and leaves Hires fix to it',
      [performance.now() - started >= 395, timeline.some(([what]) => what === 'hires off')], [true, false]);
loaderDelay = 0;

// ---------------------------------------------- a press that was kept (#7)
// A generation recorded with what its press was sent is set back by the
// hidden button as Load to UI sets a task, for its image's own seed and
// prompts - the server decides, and says so; what kept what was on screen is said.
planAnswer = { ...NO_PLAN, inputs: true };
loaderAnswer = () => ({ replayed: true, generation: 1, skipped: ['ControlNet: 0'], notes: [] });
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
let before = loaderAsked.length;
await act('generations.send', { tile: 0 });
await waitFor('the load', () => loaderAsked.length > before);
await whenSendSettled();
check('a generation whose press was kept: one request, the generation and its image as the source',
      loaderAsked.slice(before).map(({ tab, source }) => [tab, source?.generation, source?.image]), [['txt2img', 1, 11]]);
check('and its tab is shown', shown[shown.length - 1], 'tab_txt2img-button');
check('what kept what was on screen is said, the replay\'s own words',
      document.querySelector('.mm-notice')?.textContent, 'These keep what was on screen, or their defaults: ControlNet: 0.');
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

// A replay the server cannot make - a script gone whose choice it kept - is
// pasted by the server in the same event (img2img_send_test.py): the page
// asks once, and goes on as for a paste.
loaderAnswer = () => ({ pasted: true, missing: [] });
before = loaderAsked.length;
await act('generations.send', { tile: 0 });
await whenSendSettled();
check('a replay the server turned into a paste: the page asks once, and says nothing of what kept its value',
      [loaderAsked.slice(before).length, document.querySelector('.mm-notice')], [1, null]);
loaderAnswer = () => ({ pasted: true });

// The progress popup from the press until the plan answers (#505): a
// generation's Send showed nothing while it waited. Closed before the loader
// is asked (#493). The plan held.
const popupShown = () => document.querySelector('.mm-progress');
const fetchBeforeHeld = globalThis.fetch;
let releasePlan;
const heldPlan = new Promise((resolve) => { releasePlan = resolve; });
let planHeldAsks = 0;
globalThis.fetch = async (url, ...rest) => {
    if (String(url).includes('/model-manager/send/plan')) { planHeldAsks += 1; await heldPlan; }
    return fetchBeforeHeld(url, ...rest);
};
before = loaderAsked.length;
const heldSend = act('generations.send', { tile: 0 });
await waitFor('the plan asked, held', () => planHeldAsks > 0);
await waitFor('the popup', () => popupShown(), 5);
check('505. a generation\'s Send: the progress popup while the plan is asked, in its words; nothing sent yet',
      [popupShown()?.textContent.includes('Getting the image ready to send'), loaderAsked.length - before], [true, 0]);
releasePlan();
await heldSend;
await waitFor('the send, the plan answered', () => loaderAsked.length > before);
check('    the plan answered: sent, no popup as the loader was asked, none left',
      [loaderAsked.length - before, popupAtLoader.at(-1), !!popupShown()], [1, false, false]);
globalThis.fetch = fetchBeforeHeld;

// A plan the server cannot give stops the Send, saying so (#302) - it sent
// the infotext as it was before.
planAnswer = { success: false };
before = loaderAsked.length;
await act('generations.send', { tile: 0 });
await waitFor('the notice', () => document.querySelector('.mm-notice'));
check('no plan: nothing sent, and said',
      [loaderAsked.length - before, document.querySelector('.mm-notice')?.textContent],
      [0, 'Could not send: the server did not answer.']);
check('505. and the progress popup closed with it', !!popupShown(), false);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

// Files this WebUI lacks - the hires checkpoint an infotext names - are said.
planAnswer = NO_PLAN;
loaderAnswer = () => ({ pasted: true, missing: ['gone_model [abc123]'] });
await act('generations.send', { tile: 0 });
await waitFor('the notice', () => document.querySelector('.mm-notice'));
check('a file the paste names that this WebUI lacks is said',
      document.querySelector('.mm-notice')?.textContent,
      'gone_model [abc123] is not in this WebUI: the current choice is kept for it.');
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

// A sampler, upscaler or detector this WebUI lacks is said with its kind,
// promising nothing kept: Forge's paste is left as it is (#307).
loaderAnswer = () => ({ pasted: true, unavailable: [{ name: 'DPM2 a', kind: 'sampler' }, { name: '4x-UltraSharpV2', kind: 'Hires upscaler' }],
                        missing: ['sdxl_vae.safetensors'] });
await act('generations.send', { tile: 0 });
await waitFor('the notice', () => document.querySelector('.mm-notice'));
check('names this WebUI lacks, each with its kind, then the files kept as they were - in one notice',
      [...document.querySelectorAll('.mm-notice')].map((n) => n.textContent),
      ['DPM2 a (sampler) and 4x-UltraSharpV2 (Hires upscaler) are not in this WebUI. Choose what Send uses instead. '
       + 'sdxl_vae.safetensors is not in this WebUI: the current choice is kept for it.']);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
loaderAnswer = () => ({ pasted: true, unavailable: [{ name: 'beta57', kind: 'schedule type' }] });
await act('generations.send', { tile: 0 });
await waitFor('the notice', () => document.querySelector('.mm-notice'));
check('one name alone', document.querySelector('.mm-notice')?.textContent,
      'beta57 (schedule type) is not in this WebUI. Choose what Send uses instead.');
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

// The person's stand-ins for names this WebUI lacks (#507): said once, for a
// paste and for a kept press; and only a name they can choose for says so.
const noticesOf = async (answer) => {
    loaderAnswer = () => answer;
    const asked = loaderAsked.length;
    await act('generations.send', { tile: 0 });
    await waitFor('the load', () => loaderAsked.length > asked);
    await whenSendSettled();
    const texts = [...document.querySelectorAll('.mm-notice')].map((n) => n.textContent);
    noticeLinks = [...document.querySelectorAll('.mm-notice [data-action="settings.open"]')]
        .map((l) => [l.textContent, l.dataset.focus, l.dataset.names ? JSON.parse(l.dataset.names) : null]);
    document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
    return texts;
};
let noticeLinks = [];
const STAND_INS = 'model_manager_send_stand_ins';
const DPM2A = { name: 'DPM2 a', kind: 'sampler' }, BETA57 = { name: 'beta57', kind: 'schedule type' };
const USED = [{ ...DPM2A, as: 'Euler a' }, { ...BETA57, as: 'Beta' }];
check('23. a stand-in after a paste: named with what it replaced, once',
      await noticesOf({ pasted: true, stand_ins: USED.slice(0, 1) }), ['DPM2 a (sampler) is sent as Euler a, as your settings say.']);
check('    two of them, and a name with none', await noticesOf({ pasted: true, stand_ins: USED, unavailable: [{ name: '<b>x</b>', kind: 'Hires upscaler' }] }),
      ['DPM2 a (sampler) is sent as Euler a and beta57 (schedule type) as Beta, as your settings say. '
       + '<b>x</b> (Hires upscaler) is not in this WebUI.']);
check('    a name holding markup is drawn as text', await noticesOf({ pasted: true, stand_ins: [{ name: '<i>n</i>', kind: 'sampler', as: '<b>E</b>' }] }),
      ['<i>n</i> (sampler) is sent as <b>E</b>, as your settings say.']);
check('28. a schedule type sent with the sampler: named with it', await noticesOf({ pasted: true, stand_ins: [{ ...USED[0], with: 'Beta' }] }),
      ['DPM2 a (sampler) is sent as Euler a with Beta, as your settings say.']);
check('24. "your settings" opens the settings window at the table, with no name to choose for', noticeLinks,
      [['your settings', STAND_INS, null]]);
await noticesOf({ pasted: true, unavailable: [DPM2A, BETA57, { name: '4x_made_up', kind: 'Hires upscaler' }, { name: 'undefined', kind: 'sampler' }] });
check('24. "Choose what Send uses instead" opens it with both missing names, a sampler and a schedule type, and no other',
      noticeLinks, [['Choose what Send uses instead', STAND_INS, [DPM2A, BETA57]]]);
const WHOLE = { name: 'er_sde_beta57', kind: 'sampler' };
check('28. a schedule type missing at a sampler\'s end: it is named, and the link opens the row of the whole name',
      [await noticesOf({ pasted: true, unavailable: [BETA57], rows: [WHOLE] }), noticeLinks],
      [['beta57 (schedule type) is not in this WebUI. Choose what Send uses instead.'], [['Choose what Send uses instead', STAND_INS, [WHOLE]]]]);
check('    `undefined` among those rows is none', [await noticesOf({ pasted: true, unavailable: [{ name: 'undefined', kind: 'sampler' }], rows: [{ name: 'undefined', kind: 'sampler' }] }), noticeLinks],
      [['undefined (sampler) is not in this WebUI.'], []]);
await noticesOf({ pasted: true, unavailable: [{ name: '"><i id="mm_injected">', kind: 'sampler' }] });
check('    a name holding markup is carried as it is written', noticeLinks,
      [['Choose what Send uses instead', STAND_INS, [{ name: '"><i id="mm_injected">', kind: 'sampler' }]]]);
check('    `undefined`, which cannot be chosen for: only that it is missing',
      [await noticesOf({ pasted: true, unavailable: [{ name: 'undefined', kind: 'sampler' }] }), noticeLinks],
      [['undefined (sampler) is not in this WebUI.'], []]);
// An image that names no sampler (#508): said, with what the tab was set to instead.
check('508. no sampler and no schedule type: both that are used instead',
      await noticesOf({ pasted: true, no_sampler: { typed: false, sampler: 'Euler', schedule_type: 'Automatic' } }),
      ['This image names no sampler or schedule type: Euler and Automatic are used instead.']);
check('     a schedule type given: the sampler used, with it',
      await noticesOf({ pasted: true, no_sampler: { typed: true, sampler: 'DPM++ 2M', schedule_type: 'Simple' } }),
      ['This image names no sampler: DPM++ 2M is used instead, with Simple.']);
check('     beside a schedule type this WebUI lacks, in one notice',
      await noticesOf({ pasted: true, no_sampler: { typed: true, sampler: '<b>E</b>', schedule_type: 'Automatic' }, unavailable: [BETA57] }),
      ['This image names no sampler: <b>E</b> is used instead, with Automatic. '
       + 'beta57 (schedule type) is not in this WebUI. Choose what Send uses instead.']);
planAnswer = { ...NO_PLAN, inputs: true };
const REPLAYED = { replayed: true, generation: 1, skipped: [], notes: [] };
check('23. after a kept press', await noticesOf({ ...REPLAYED, stand_ins: USED.slice(0, 1) }),
      ['DPM2 a (sampler) is sent as Euler a, as your settings say.']);
check('27. a kept press naming one with none chosen: its box keeps what is on screen, and the notice says so',
      [await noticesOf({ ...REPLAYED, lacking: [DPM2A] }), await noticesOf({ ...REPLAYED, lacking: [DPM2A, BETA57] })],
      [['DPM2 a (sampler) is not in this WebUI: the current choice is kept for it. Choose what Send uses instead.'],
       ['DPM2 a (sampler) and beta57 (schedule type) are not in this WebUI: the current choice is kept for each. Choose what Send uses instead.']]);
check('24.   with the same link', noticeLinks, [['Choose what Send uses instead', STAND_INS, [DPM2A, BETA57]]]);
planAnswer = NO_PLAN;

// The image's clip skip, put in the tab's Override settings by the loader
// (#318): said, the setting kept.
loaderAnswer = () => ({ pasted: true, clip_skip: { value: 1, yours: 2 } });
await act('generations.send', { tile: 0 });
await waitFor('the notice', () => document.querySelector('.mm-notice'));
check('the clip skip added is said, and that the setting stays',
      document.querySelector('.mm-notice')?.textContent,
      "Clip skip 1, the image's, for this tab's generations (Override settings); your setting stays 2.");
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
// Above the setting's highest, left out (#339).
loaderAnswer = () => ({ pasted: true, clip_skip: { value: 10, yours: 2, highest: 6 } });
await act('generations.send', { tile: 0 });
await waitFor('the notice', () => document.querySelector('.mm-notice'));
const highestLink = document.querySelector('.mm-notice [data-action="settings.open"]');
check('a clip skip above the highest: said left out, with the highest - a link to its setting (#320) - '
      + 'and the setting that applies',
      [document.querySelector('.mm-notice')?.textContent, highestLink?.textContent, highestLink?.dataset.focus],
      ["The image's Clip skip 10 is above your Highest Clip skip of 6, so your Clip Skip 2 applies.",
       'Highest Clip skip', 'model_manager_send_clip_skip_max']);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
loaderAnswer = () => ({ pasted: true });

// An image Sync images brought with no generation text (#233): Send has
// nothing to paste. It did nothing at all, the button enabled; it is
// disabled now, saying why, on the tile and in the viewer.
const bare = { ...image, id: 12, infotext: null, meta: {}, url: '/model-manager/generations/images/12/file' };
tiles = [...tiles, { kind: 'generation', generation: { ...generation, id: 2 }, matching_count: 1, images: [bare],
                     loras: [], level: 1, user_level: null }];
await act('generations.refresh');
await waitFor('the second tile', () => document.querySelectorAll('#gen_grid .gen-tile').length === 2);
const sendOf = (n) => document.querySelector(`#gen_grid [data-action="generations.send"][data-tile="${n}"]`);
const NO_TEXT = 'This image has no infotext - Sync images found none in the file - so there is nothing to send.';
check('an image with no text: its Send is disabled, saying why word for word (#410); one with text is not',
      [sendOf(1)?.disabled, sendOf(1)?.title, sendOf(0)?.disabled], [true, NO_TEXT, false]);
await act('generations.view', { tile: 1 });
await waitFor('the viewer', () => document.querySelector('[data-gen-send]'));
check('and in the viewer', document.querySelector('[data-gen-send]')?.disabled, true);
(await sharedModule('viewer.mjs')).closeViewer();

// ------------------------------------------------- into img2img's modes (#299)
// An image tile's ⋯ sends its picture into one of img2img's modes: the
// loader is asked with the mode and the image's own file, the settings as
// Send sets them - any image, with no infotext too, and a missing checkpoint
// said rather than a stop.
for (const id of ['img2img_img2img_tab', 'img2img_img2img_sketch_tab', 'img2img_inpaint_tab',
                  'img2img_inpaint_sketch_tab', 'img2img_inpaint_upload_tab']) {
    document.getElementById('tabs').insertAdjacentHTML('beforeend', `<button id="${id}-button"></button>`);
    document.getElementById(`${id}-button`).addEventListener('click', () => shown.push(`${id}-button`));
}
const gone = { ...image, id: 13, exists: false, url: '/model-manager/generations/images/13/file' };
const batch = { kind: 'generation', generation: { ...generation, id: 4 }, matching_count: 2,
                images: [{ ...image, id: 41 }, { ...image, id: 42 }], loras: [], level: 1, user_level: null };
tiles = [...tiles, { kind: 'generation', generation: { ...generation, id: 3 }, matching_count: 1, images: [gone],
                     loras: [], level: 1, user_level: null }, batch];
await act('generations.refresh');
await waitFor('four tiles', () => document.querySelectorAll('#gen_grid .gen-tile').length === 4);
const menuItems = () => [...document.querySelectorAll('.gen-menu button')].map((b) => [b.textContent.trim(), b.disabled]);
const menuOf = (n) => document.querySelector(`#gen_grid [data-action="generations.menu"][data-tile="${n}"]`);
const press = async (n, label) => {
    await act('generations.menu', { tile: n });
    const item = [...document.querySelectorAll('.gen-menu button')].find((b) => b.textContent.trim() === label);
    item?.dispatchEvent(new window.Event('click', { bubbles: true }));
    return item;
};
// What a send asks: the settings button, then - img2img's canvases set apart -
// the mode's canvas button with the picture.
const settingsAsked = (from) => loaderAsked.slice(from).filter((r) => r.canvas === undefined);
const canvasAsked = (from) => loaderAsked.slice(from).filter((r) => r.canvas !== undefined)
    .map(({ canvas, picture, generation: g, task }) => ({ canvas, ...(picture ? { picture } : {}),
                                                           ...(g !== undefined ? { generation: g } : {}),
                                                           ...(task !== undefined ? { task } : {}) }));
const SEND_LABELS = ['Send to img2img', 'Send to Sketch', 'Send to Inpaint', 'Send to Inpaint sketch',
                     'Send to Inpaint upload'];
try {
// Resources first (#362), as the viewer offers it: greyed, saying why, for an
// image whose data names none. Then Save image (#130).
check('an image tile\'s menu starts with Resources and Save image, then the five sends into img2img, in Forge\'s order',
      (await act('generations.menu', { tile: 0 }), menuItems().slice(0, 7)),
      [['Resources', true], ['Save image', false], ...SEND_LABELS.map((l) => [l, false])]);
check('Resources greyed for an image whose data names none, saying so',
      document.querySelector('.gen-menu button')?.getAttribute('title'), 'This image\'s data names no resources');
document.body.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }), { key: 'Escape' }));
if (menuOf(3)) await act('generations.menu', { tile: 3 });
check('a batch of several images has none - which image would go? - its ⋯ holds Save of them all alone (#130)',
      menuItems().map(([label]) => label.replace(/\d+/, 'N')), ['Save N images']);
document.body.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }), { key: 'Escape' }));
await act('generations.menu', { tile: 2 });
check('a tile whose file is gone has them greyed, Save image too, saying so',
      [JSON.stringify(menuItems().slice(1, 7)) === JSON.stringify([['Save image', true], ...SEND_LABELS.map((l) => [l, true])]),
       document.querySelectorAll('.gen-menu button')[1]?.getAttribute('title')], [true, 'The image file is gone: deleted or moved']);
document.body.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }), { key: 'Escape' }));
// An image whose data names its LoRAs: its Resources opens the dialog on them.
const named = { ...image, id: 14, url: '/model-manager/generations/images/14/file',
                meta: { ...image.meta, resources: [{ type: 'lora', name: 'sea_spray', weight: 0.8, hash: 'aaaaaaaaaa' }] } };
const heldTiles = tiles;
tiles = [...tiles, { kind: 'generation', generation: { ...generation, id: 5 }, matching_count: 1, images: [named],
                     loras: [], level: 1, user_level: null }];
await act('generations.refresh');
await waitFor('five tiles', () => document.querySelectorAll('#gen_grid .gen-tile').length === 5);
await act('generations.menu', { tile: 4 });
const resourcesItem = document.querySelector('.gen-menu button');
check('an image whose data names its LoRAs: Resources first, labelled as in the viewer, ready',
      [/^Resources/.test(resourcesItem?.textContent.trim() || ''), resourcesItem?.disabled], [true, false]);
resourcesItem?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the Resources dialog, its LoRA looked up',
              () => document.querySelector('.mm-resources-modal')?.textContent.includes('sea_spray'));
check('pressed: the Resources dialog on that image\'s LoRA, the menu closed',
      [document.querySelector('.mm-resources-modal')?.textContent.includes('sea_spray'), !!document.querySelector('.gen-menu')],
      [true, false]);
document.querySelectorAll('#mm_meta_modal').forEach((m) => m.close?.());
document.querySelectorAll('#mm_meta_modal').forEach((m) => m.remove());
tiles = heldTiles;
await act('generations.refresh');
await waitFor('four tiles again', () => document.querySelectorAll('#gen_grid .gen-tile').length === 4);

planAnswer = NO_PLAN;
let at = loaderAsked.length;
await press(0, 'Send to Inpaint');
await waitFor('the send into Inpaint', () => canvasAsked(at).length);
await new Promise((resolve) => setTimeout(resolve, 50));
check('Send to Inpaint: img2img\'s settings button asked with the generation as its source, the mode and the picture\'s size',
      settingsAsked(at).map(({ tab, source, into }) => [tab, source?.generation, source?.image, into]),
      [['img2img', 1, 11, { mode: 2, picture: { generation_image: 11 }, width: 832, height: 1216 }]]);
check('then Inpaint\'s canvas button, with the image\'s own file - the canvases are never the settings button\'s',
      canvasAsked(at), [{ canvas: 2, picture: { generation_image: 11 } }]);
check('img2img shown, on Inpaint', shown.slice(-2), ['tab_img2img-button', 'img2img_inpaint_tab-button']);

at = loaderAsked.length;
await press(1, 'Send to Sketch');
await waitFor('the picture alone', () => canvasAsked(at).length);
await new Promise((resolve) => setTimeout(resolve, 50));
check('an image with no infotext goes too: its source - nothing for the server to paste - the mode, the picture',
      [settingsAsked(at).map(({ tab, source, into }) => [tab, source?.image, into?.mode]), canvasAsked(at)],
      [[['img2img', 12, 1]], [{ canvas: 1, picture: { generation_image: 12 } }]]);
check('and img2img shown on Sketch', shown.slice(-2), ['tab_img2img-button', 'img2img_img2img_sketch_tab-button']);

// Whether a kept press goes into img2img is the server's (send.replays): a
// txt2img generation's is pasted there, an img2img one's replayed, with this
// send's mode, then its picture into the mode's canvas.
planAnswer = { ...NO_PLAN, inputs: true };
generation.mode = 'img2img';
loaderAnswer = (tab, request) => ({ replayed: true, mode: request.into?.mode, skipped: [], notes: [] });
at = loaderAsked.length;
await press(0, 'Send to Inpaint upload');
await waitFor('the replay', () => canvasAsked(at).length);
await new Promise((resolve) => setTimeout(resolve, 50));
check('an img2img generation\'s kept press: replayed, with the mode, then the picture into Inpaint upload',
      [settingsAsked(at).map(({ tab, source, into }) => [tab, source?.generation, source?.image, into?.mode]),
       canvasAsked(at), shown[shown.length - 1]],
      [[['img2img', 1, 11, 4]], [{ canvas: 4, picture: { generation_image: 11 } }], 'img2img_inpaint_upload_tab-button']);
generation.mode = 'txt2img';
loaderAnswer = () => ({ pasted: true });

// A checkpoint the library lacks: said, the picture sent with the one loaded - no stop, no Resources.
planAnswer = { ...NO_PLAN, checkpoint_missing: 'gone_checkpoint.safetensors' };
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
at = loaderAsked.length;
await press(0, 'Send to Inpaint sketch');
await waitFor('the send with the checkpoint missing', () => canvasAsked(at).length);
check('a missing checkpoint: the send goes on, into Inpaint sketch',
      [settingsAsked(at).map(({ tab, into }) => [tab, into?.mode]), canvasAsked(at).map((r) => r.canvas)],
      [[['img2img', 3]], [3]]);
check('saying which, and opening no Resources',
      [[...document.querySelectorAll('.mm-notice')].some((n) => /sent with the checkpoint loaded instead of gone_checkpoint/
       .test(n.textContent)), !!document.querySelector('.mm-resources-modal')], [true, false]);
planAnswer = NO_PLAN;

// Send's own button asks nothing of the sort.
at = loaderAsked.length;
await act('generations.send', { tile: 0 });
await waitFor('Send', () => loaderAsked.length > at);
await new Promise((resolve) => setTimeout(resolve, 50));
check('Send\'s own button: into its own tab, no mode or picture, no canvas button',
      loaderAsked.slice(at).map(({ tab, into, canvas }) => [tab, into, canvas]), [['txt2img', undefined, undefined]]);
} catch (error) {
    check('into img2img\'s modes: the items, what they ask, what they show', String(error), null);
}

// --------------------------------------------- your checkpoints (#377)
const fetchBeforeList = globalThis.fetch;
let listAnswer = null;
globalThis.fetch = async (url, ...rest) => (String(url).includes('/model-manager/send/checkpoints')
    ? (asked.push(String(url)), { ok: true, json: async () => listAnswer }) : fetchBeforeList(url, ...rest));
const MINE = { name: 'mine.safetensors [aa]', file: 'mine.safetensors', family: 'xl', read: true, supported: true,
               model: 'Mine', version: 'v1', base_model: 'SDXL 1.0' };
const dialog = () => document.querySelector('.mm-resources-modal');
const pickRow = (name) => {
    const radio = [...(dialog()?.querySelectorAll('.mm-pick-row input') || [])].find((r) => r.value === name);
    if (radio) { radio.checked = true; radio.dispatchEvent(new window.Event('change', { bubbles: true })); }
};
const dialogSend = () => dialog()?.querySelector('[data-action="resources.sendAgain"]');

// A generation that keeps its checkpoint by name alone - 93 here - stopped
// with nothing to download, its dialog's Send grey for ever.
planAnswer = { ...NO_PLAN, checkpoint_missing: 'my_merge_v3', checkpoint_problem: { reason: 'missing', name: 'my_merge_v3' } };
listAnswer = { success: true, checkpoints: [MINE], suggested: [], picked: null, loaded: null,
               same_base: { base_model: null, names: [] }, family: null };
let at = loaderAsked.length;
await act('generations.send', { tile: 0 });
await waitFor('the stop\'s list', () => dialog()?.querySelector('.mm-pick-row'));
check('18. a generation kept by name, pressed Send: the dialog, its list on All, nothing sent',
      [dialog()?.querySelector('.mm-pick-tab.active')?.textContent.trim(), loaderAsked.length - at], ['All 1', 0]);
check('    the list asked by the generation', asked.some((h) => h.includes('/send/checkpoints') && h.includes('generation=1')), true);
// Its family read: the plan's preset is the pick's (#404).
planAnswer = { ...NO_PLAN, preset: 'xl', checkpoint: MINE.name, instead: 'mine.safetensors', pick: 'model', other_model: true };
pickRow(MINE.name);
dialogSend()?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the send with the pick', () => loaderAsked.length > at);
check('    a pick sends: the plan asked with it, the loader handed it', [
      asked.some((h) => h.includes('/send/plan') && h.includes(`use_checkpoint=${encodeURIComponent(MINE.name).replace(/%20/g, '+')}`)),
      lastSource()?.use_checkpoint], [true, MINE.name]);
await waitFor('the notice', () => [...document.querySelectorAll('.mm-notice')].some((n) => n.textContent.includes('another model')));
check('32. and the notice says it is another model\'s: Hires fix and the refiner none of the image\'s',
      [...document.querySelectorAll('.mm-notice')].some((n) => n.textContent === 'Sent with mine.safetensors, a checkpoint of '
          + 'another model than this image\'s: it will not come out the same. The VAE and text encoders are its own '
          + 'family\'s, Hires fix uses the same checkpoint and modules, and the refiner is off.'), true);
check('17. unticked, the pick goes without the usual settings', 'usual' in (lastSource() || {}), false);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

// Sent again with another model's pick, the plan's answer each time other:
// the pick's family not read from its file (#404) - the notice said the VAE
// and text encoders were its family's, none being selected - and a plan
// naming what the family lacks, brings itself, or the settings name that
// Forge does not list (#411), each said for one of your generations as for a
// Civitai image. The page reads any plan's keys: these guard that a
// generation's send reaches them; the server's checks prove the fix.
const noticeTexts = () => [...document.querySelectorAll('.mm-notice')].map((n) => n.textContent);
const loaderBeforeAgain = loaderAnswer;
loaderAnswer = () => ({ pasted: true });
for (const [label, sentPlan] of [
    ['unread', { preset: null }],
    ['none', { preset: 'flux', target: [], missing: ['clip_l', 't5xxl', 'vae_ae'] }],
    ['family', { preset: 'flux', target: ['clip_l.safetensors'], missing: ['t5xxl'], bundled: ['vae_ae'],
                 not_found: ['t5_elsewhere.safetensors'] }]]) {
    planAnswer = { ...NO_PLAN, checkpoint_missing: 'my_merge_v3', checkpoint_problem: { reason: 'missing', name: 'my_merge_v3' } };
    at = loaderAsked.length;
    await act('generations.send', { tile: 0 });
    await waitFor('the stop\'s list', () => dialog()?.querySelector('.mm-pick-row'));
    pickRow(MINE.name);
    planAnswer = { ...NO_PLAN, checkpoint: MINE.name, instead: 'mine.safetensors', pick: 'model', other_model: true, ...sentPlan };
    dialogSend()?.dispatchEvent(new window.Event('click', { bubbles: true }));
    await waitFor(`the ${label} send`, () => loaderAsked.length > at);
    await waitFor(`the ${label} notices`, () => noticeTexts().some((n) => n.includes('another model')));
    if (label === 'unread') {
        check('404. a pick whose family could not be read: the notice says so, not that its family\'s were selected',
              noticeTexts().filter((n) => n.includes('another model')),
              ['Sent with mine.safetensors, a checkpoint of another model than this image\'s: it will not come out '
               + 'the same. Its family could not be read from the file, so the UI preset is left as it was and none '
               + 'of its family\'s VAE or text encoders are selected. Hires fix uses the same checkpoint and modules, '
               + 'and the refiner is off.']);
    } else if (label === 'none') {
        check('404. a pick whose family Forge has none of the modules of: the notice says none are selected',
              noticeTexts().filter((n) => n.includes('another model')),
              ['Sent with mine.safetensors, a checkpoint of another model than this image\'s: it will not come out '
               + 'the same. None of its family\'s VAE or text encoders are selected: Forge lists none of them. '
               + 'Hires fix uses the same checkpoint, and the refiner is off.']);
    } else {
        check('404. one Forge has some of the modules of: the notice names the files selected',
              noticeTexts().filter((n) => n.includes('another model')),
              ['Sent with mine.safetensors, a checkpoint of another model than this image\'s: it will not come out '
               + 'the same. Of its family\'s VAE and text encoders, clip_l.safetensors is selected. Hires fix uses '
               + 'the same checkpoint and modules, and the refiner is off.']);
        await waitFor('the modules\' notice', () => noticeTexts().some((n) => n.includes('also needs')));
        const said = noticeTexts().find((n) => n.includes('also needs')) || '';
        check('411. a generation\'s plan naming what its family lacks: named, as for a Civitai image',
              said.includes('This flux model also needs T5-XXL, which is not installed.'), true);
        check('    and what the settings name that Forge does not list, and what the checkpoint brings itself',
              [said.includes('name t5_elsewhere.safetensors for flux models, but Forge does not list it'),
               said.includes('This checkpoint brings its own Flux VAE (ae)')], [true, true]);
    }
    document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
}
loaderAnswer = loaderBeforeAgain;

// The pick's usual settings, ticked (#378): the loader is handed `usual: true`
// beside the pick, never the values, and Send's notice says what the
// server's answer applied - a paste's or a replay's.
const USUAL = { success: true, applies: true, kind: 'model', source: 'yours', uses: 6, extra: null,
                image: { sampler: 'Euler a', schedule_type: null, steps: 30, cfg: 5, distilled_cfg: null, shift: null, hires: false },
                settings: [{ key: 'sampler', value: 'Euler', count: 6, of: 6, thin: false, missing: false },
                           { key: 'steps', value: 20, count: 6, of: 6, thin: false, missing: false }] };
const fetchBeforeUsual = globalThis.fetch;
globalThis.fetch = async (url, ...rest) => (String(url).includes('/model-manager/send/usual')
    ? { ok: true, json: async () => structuredClone(USUAL) } : fetchBeforeUsual(url, ...rest));
const usualNotices = () => [...document.querySelectorAll('.mm-notice')].map((n) => n.textContent)
    .filter((t) => t.includes('usual settings'));
for (const [label, answer] of [['pasted', { pasted: true, usual: { sampler: 'Euler', steps: 20 } }],
                               ['replayed', { replayed: true, generation: 1, skipped: [], notes: [], usual: { sampler: 'Euler', steps: 20 } }]]) {
    planAnswer = { ...NO_PLAN, checkpoint_missing: 'my_merge_v3', checkpoint_problem: { reason: 'missing', name: 'my_merge_v3' } };
    at = loaderAsked.length;
    await act('generations.send', { tile: 0 });
    await waitFor('the stop\'s list', () => dialog()?.querySelector('.mm-pick-row'));
    pickRow(MINE.name);
    await waitFor('the block\'s tick', () => dialog()?.querySelector('[data-action="resources.usualTick"]'));
    const usualBox = dialog()?.querySelector('[data-action="resources.usualTick"]');
    if (usualBox) {
        usualBox.checked = true;
        usualBox.dispatchEvent(new window.Event('change', { bubbles: true }));
    }
    planAnswer = { ...NO_PLAN, checkpoint: MINE.name, instead: 'mine.safetensors', pick: 'model', other_model: true };
    loaderAnswer = () => answer;
    dialogSend()?.dispatchEvent(new window.Event('click', { bubbles: true }));
    await waitFor('the send with the usual settings', () => loaderAsked.length > at);
    if (label === 'pasted') {
        check('17. ticked, the loader is handed the pick and `usual: true`, never the values',
              [lastSource()?.use_checkpoint, lastSource()?.usual, Object.keys(lastSource() || {}).some((k) => k === 'steps')],
              [MINE.name, true, false]);
    }
    await waitFor(`the ${label} notice`, () => usualNotices().length);
    check(`19. ${label}: Send's notice names what the server applied`, usualNotices(),
          ['Sent with Mine v1\'s usual settings: Euler, 20 steps.']);
    document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
}
globalThis.fetch = fetchBeforeUsual;
loaderAnswer = () => ({ pasted: true });

// The tab's box: every Send opens the dialog, the image's own picked.
planAnswer = NO_PLAN;
listAnswer = { success: true, checkpoints: [MINE], suggested: [{ name: MINE.name, why: ['the image\'s own'] }],
               picked: MINE.name, loaded: null, same_base: { base_model: null, names: [] }, family: 'xl' };
check('28. the toolbar\'s box, unticked as the setting is', document.getElementById('gen_choose_checkpoint')?.checked, false);
const box = document.getElementById('gen_choose_checkpoint');
box.checked = true;
box.dispatchEvent(new window.Event('change', { bubbles: true }));
check('    ticked, kept nowhere in the browser: the setting starts it at the next page load (#383)',
      localStorage.getItem('mm_generations_choose_checkpoint'), null);
at = loaderAsked.length;
await act('generations.send', { tile: 0 });
await waitFor('the dialog', () => dialog()?.querySelector('.mm-pick-row input:checked'));
check('    Send opens the dialog, the image\'s own picked, nothing sent yet',
      [dialog()?.querySelector('[data-action="resources.chooseTick"]')?.checked, dialogSend()?.disabled,
       loaderAsked.length - at], [true, false, 0]);
check('505.     the progress popup over its plan gone once the dialog opened', !!document.querySelector('.mm-progress'), false);
dialogSend()?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the send', () => loaderAsked.length > at);
check('    its Send sends, and opens no dialog again', !!dialog(), false);
at = loaderAsked.length;
await act('generations.view', { tile: 0 });
await waitFor('the viewer', () => document.querySelector('[data-gen-send]'));
document.querySelector('[data-gen-send]').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the dialog, from the viewer', () => dialog()?.querySelector('.mm-pick-row input:checked'));
check('    the viewer\'s Send opens it too, the image\'s own picked; nothing sent yet',
      [dialog()?.querySelector('[data-action="resources.chooseTick"]')?.checked, loaderAsked.length - at], [true, 0]);
document.querySelectorAll('#mm_meta_modal').forEach((m) => { m.close?.(); m.remove(); });
(await sharedModule('viewer.mjs')).closeViewer();
at = loaderAsked.length;
await press(0, 'Send to Inpaint');
await waitFor('the dialog, from ⋯', () => dialog()?.querySelector('.mm-pick-row input:checked'));
check('    a ⋯ send into img2img opens it too, its button naming the mode; nothing sent yet',
      [dialogSend()?.textContent.trim(), loaderAsked.length - at], ['Send to Inpaint', 0]);
document.querySelectorAll('#mm_meta_modal').forEach((m) => { m.close?.(); m.remove(); });
box.checked = false;
box.dispatchEvent(new window.Event('change', { bubbles: true }));
check('    unticked, kept nowhere either', localStorage.getItem('mm_generations_choose_checkpoint'), null);
at = loaderAsked.length;
await act('generations.send', { tile: 0 });
await waitFor('the send, unticked', () => loaderAsked.length > at);
check('    and Send sends as before: no dialog', !!dialog(), false);

// --------------------------------------------- a prompts-only image (#408)
// Sync images read another tool's prompts into an image's data, with no
// infotext: its Send goes - the server builds its text - and, where the
// image names no checkpoint, stops on the dialog's list, its own Send
// waiting for a pick.
const notices = () => [...document.querySelectorAll('.mm-notice')].map((n) => n.textContent);
const MADE_WITH = 'Made with SwarmUI: Sync images read its prompts, its size and what its file name says; its other '
                  + 'settings are the checkpoint\'s usual ones where ticked, else as Forge has them.';
const UNTOLD = 'Sync images read this image\'s prompts, its size and what its file name says; its other settings are '
               + 'the checkpoint\'s usual ones where ticked, else as Forge has them.';
const told = { ...image, id: 51, generation_id: 6, infotext: null, url: '/model-manager/generations/images/51/file',
               meta: { prompt: 'a red fox', negativePrompt: 'blurry', 'Made with': 'SwarmUI', Size: '832x1216' } };
const untold = { ...told, id: 52, generation_id: 7, url: '/model-manager/generations/images/52/file',
                 meta: { prompt: 'a grey wolf <lora:sea_spray:0.8>', Size: '832x1216' } };
const nothing = { ...image, id: 53, generation_id: 8, infotext: null, url: '/model-manager/generations/images/53/file',
                  meta: { Size: '832x1216', Seed: 5 } };
const tilesBefore408 = tiles;
tiles = [told, untold, nothing].map((img) => ({ kind: 'generation', generation: { ...generation, id: img.generation_id },
                                                 matching_count: 1, images: [img], loras: [], level: 1, user_level: null }));
await act('generations.refresh');
await waitFor('the three tiles', () => document.querySelectorAll('#gen_grid .gen-tile').length === 3);
check('408. a prompts-only image\'s Send enabled; one with nothing - its data a size and a seed - disabled, as before',
      [sendOf(0)?.disabled, sendOf(2)?.disabled, sendOf(2)?.title], [false, true, NO_TEXT]);
await act('generations.view', { tile: 0 });
await waitFor('the viewer', () => document.querySelector('[data-gen-send]'));
check('408. and in the viewer', document.querySelector('[data-gen-send]')?.disabled, false);
(await sharedModule('viewer.mjs')).closeViewer();

planAnswer = { ...NO_PLAN, checkpoint_problem: { reason: 'not_named' } };
listAnswer = { success: true, checkpoints: [MINE], suggested: [], picked: null, loaded: null,
               same_base: { base_model: null, names: [] }, family: null };
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
at = loaderAsked.length;
await act('generations.send', { tile: 0 });
await waitFor('the stop\'s list', () => dialog()?.querySelector('.mm-pick-row'));
check('408. pressed, naming no checkpoint: Resources on the list, saying so, its own Send waiting, nothing sent',
      [dialog()?.textContent.includes('This image names no checkpoint: pick one of yours to send it with.'),
       dialogSend()?.disabled, loaderAsked.length - at], [true, true, 0]);
// Its list unticked, Send goes by whether the image's own checkpoint can be
// loaded: asked again, nothing is missing - and still none is named.
const chooseBox = () => dialog()?.querySelector('[data-action="resources.chooseTick"]');
const setChoose = (on) => {
    const box408 = chooseBox();
    if (!box408) return;
    box408.checked = on;
    box408.dispatchEvent(new window.Event('change', { bubbles: true }));
};
setChoose(false);
await call('resources.checkAgain');
await new Promise((resolve) => setTimeout(resolve, 50));
check('408. its list unticked and asked again, Send still waits: the image names no checkpoint to send with',
      [chooseBox()?.checked, dialogSend()?.disabled], [false, true]);
setChoose(true);
if (dialog()) await waitFor('the list again', () => dialog()?.querySelector('.mm-pick-row'));
planAnswer = { ...NO_PLAN, checkpoint: MINE.name, instead: 'mine.safetensors', pick: 'model', other_model: true };
pickRow(MINE.name);
check('408. picked: its Send ready', dialogSend()?.disabled, false);
dialogSend()?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the send with the pick', () => loaderAsked.length > at);
check('408. sent with the pick, its source the image', [lastSource()?.use_checkpoint, lastSource()?.image], [MINE.name, 51]);
await waitFor('the notice', () => notices().some((t) => t.includes('Sync images read')));
check('408. saying what went, its tool named, in place of the another-model notice',
      [notices().includes(MADE_WITH), notices().some((t) => t.includes('another model'))], [true, false]);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

planAnswer = NO_PLAN;
at = loaderAsked.length;
await act('generations.send', { tile: 1 });
await waitFor('the send of an image naming no tool', () => loaderAsked.length > at);
await waitFor('its notice', () => notices().some((t) => t.includes('Sync images read')));
check('408. no tool named: the notice says this image\'s prompts and size', notices().includes(UNTOLD), true);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

// Its data names no resources, as the server gives it - none is recorded
// for a prompts-only image - so its Resources stays greyed; the dialog is
// reached through Send's stop (above) and Send as… (the Model Manager's).
await act('generations.menu', { tile: 1 });
check('408. its ⋯ Resources greyed: its data names none',
      [...document.querySelectorAll('.gen-menu button')].find((b) => /^Resources/.test(b.textContent.trim()))?.disabled, true);
document.body.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }), { key: 'Escape' }));

planAnswer = { ...NO_PLAN, checkpoint_problem: { reason: 'not_named' } };
at = loaderAsked.length;
await press(0, 'Send to Inpaint');
await waitFor('the send into Inpaint', () => canvasAsked(at).length);
check('408. into img2img, naming no checkpoint: the picture and its source go, no Resources',
      [settingsAsked(at).map(({ tab, source }) => [tab, source?.image]), canvasAsked(at), !!dialog()],
      [[['img2img', 51]], [{ canvas: 2, picture: { generation_image: 51 } }], false]);
check('408. saying no checkpoint was known',
      notices().includes('This image names no checkpoint. The picture is sent with the checkpoint loaded.'), true);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

// --------------------------------- an image read from ComfyUI's workflow (#232)
// Its notice says where Sync images read it from - its Read from - and one
// apart names the LoRAs its workflow applied that the prompt sent does not
// tag. Sent with another checkpoint, the another-model notice comes first.
const COMFY = { ...told, id: 61, generation_id: 16, url: '/model-manager/generations/images/61/file',
                meta: { prompt: 'a lighthouse <lora:sea_spray:0.8>', 'Made with': 'ComfyUI', 'Read from': 'workflow',
                        Size: '512x768', resources: [{ type: 'lora', name: 'river_lora', weight: null, hash: '' },
                                                     { type: 'lora', name: 'sea_spray', weight: null, hash: '' }] } };
const ENDLESS = { ...COMFY, id: 62, generation_id: 17, url: '/model-manager/generations/images/62/file',
                  meta: { prompt: 'a plain prompt', 'Made with': 'ComfyUI', 'Read from': 'text in the file, workflow',
                          Size: '512x768' } };
const NAMED = { ...COMFY, id: 63, generation_id: 18, url: '/model-manager/generations/images/63/file',
                meta: { ...ENDLESS.meta, 'Read from': 'text in the file, workflow, file name' } };
const RUN_NAMED = { ...COMFY, id: 64, generation_id: 19, url: '/model-manager/generations/images/64/file',
                    meta: { ...ENDLESS.meta, prompt: 'a run prompt', 'Read from': 'workflow, file name' } };
const TEXT = { ...told, id: 65, generation_id: 20, url: '/model-manager/generations/images/65/file',
               meta: { prompt: 'a text prompt', 'Made with': 'Endless', 'Read from': 'text in the file', Size: '64x64' } };
const TEXT_NAMED = { ...TEXT, id: 66, generation_id: 21, url: '/model-manager/generations/images/66/file',
                     meta: { ...TEXT.meta, 'Read from': 'text in the file, file name' } };
// #408's image, synced before Read from, given a LoRA its prompt does not
// tag: no LoRA notice, as it was not read from a workflow.
const untoldLora = { ...untold, meta: { ...untold.meta, resources: [{ type: 'lora', name: 'river_lora', weight: null, hash: '' }] } };
const all232 = [COMFY, ENDLESS, NAMED, RUN_NAMED, TEXT, TEXT_NAMED, untoldLora];
tiles = all232.map((img) => ({ kind: 'generation', generation: { ...generation, id: img.generation_id },
                               matching_count: 1, images: [img], loras: [], level: 1, user_level: null }));
await act('generations.refresh');
await waitFor('the ComfyUI tiles', () => document.querySelectorAll('#gen_grid .gen-tile').length === all232.length);
const sendTile = async (index) => {
    document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
    const before = loaderAsked.length;
    await act('generations.send', { tile: index });
    await waitFor('the send of tile ' + index, () => loaderAsked.length > before);
    await new Promise((resolve) => setTimeout(resolve, 30));
    return notices();
};
const LORA_NOTE = 'This image\'s workflow applied the LoRA river_lora. The prompt sent does not name it, so Forge does '
                  + 'not apply it.';
planAnswer = NO_PLAN;
let said = await sendTile(0);
check('232. a ComfyUI image: where its data came from, and the LoRA its workflow applied that its prompt does not tag',
      [said.includes('Made with ComfyUI: Sync images read its prompts and settings from the workflow saved in it.'),
       said.includes(LORA_NOTE)], [true, true]);
check('232. an Endless image: its prompts from the text, its settings from the workflow, and no LoRA notice',
      [(said = await sendTile(1)).includes('Made with ComfyUI: Sync images read its prompts from the text saved in '
                                            + 'it, and its settings from the workflow.'),
       said.some((t) => t.includes('workflow applied'))], [true, false]);
check('232. and with its file name too',
      (await sendTile(2)).includes('Made with ComfyUI: Sync images read its prompts from the text saved in it, and its '
                                   + 'settings from the workflow, and what the workflow does not give from its file name.'),
      true);
check('232. a run version with its file name',
      (await sendTile(3)).includes('Made with ComfyUI: Sync images read its prompts and settings from the workflow '
                                   + 'saved in it, and what the workflow does not give from its file name.'), true);
check('232. another tool\'s prompts (#408), read from: its prompts and size',
      (await sendTile(4)).includes('Made with Endless: Sync images read its prompts from the text saved in it, and its '
                                   + 'size from the picture.'), true);
check('232. and with its file name',
      (await sendTile(5)).includes('Made with Endless: Sync images read its prompts from the text saved in it, its size '
                                   + 'from the picture, and the settings its file name gives from that.'), true);
check('232. one synced before Read from, a LoRA its prompt does not tag: #408\'s notice as before, no LoRA notice',
      [(said = await sendTile(6)).includes(UNTOLD), said.some((t) => t.includes('workflow applied'))], [true, false]);
planAnswer = { ...NO_PLAN, checkpoint: MINE.name, instead: 'mine.safetensors', pick: 'model', other_model: true };
said = await sendTile(0);
check('232. a ComfyUI image sent with another model\'s checkpoint: that notice, the LoRA notice, not where it was read',
      [said.some((t) => t.includes('another model')), said.includes(LORA_NOTE), said.some((t) => t.includes('Sync images read'))],
      [true, true, false]);
// Its own checkpoint picked - the server answers no `instead` (#232: the
// very file a workflow named by name): where it was read from, not another model.
planAnswer = { ...NO_PLAN, checkpoint: MINE.name, other_model: false };
said = await sendTile(0);
check('232. a ComfyUI image sent with its own checkpoint picked: where it was read from, not another model',
      [said.includes('Made with ComfyUI: Sync images read its prompts and settings from the workflow saved in it.'),
       said.some((t) => t.includes('another model'))], [true, false]);
planAnswer = { ...NO_PLAN, checkpoint: MINE.name, instead: 'mine.safetensors', pick: 'model', other_model: true };
said = await sendTile(4);
check('232. #408\'s image with the same pick: its own notice, as before',
      [said.some((t) => t.includes('Sync images read')), said.some((t) => t.includes('another model'))], [true, false]);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
planAnswer = NO_PLAN;
tiles = tilesBefore408;
await act('generations.refresh');
await waitFor('the tiles before', () => document.querySelectorAll('#gen_grid .gen-tile').length === tilesBefore408.length);
globalThis.fetch = fetchBeforeList;

// ------------------------------------------------- a task of several checkpoints (#401)
// A task's tile holds images of several runs, its newest run made in txt2img
// and an older one in img2img: the viewer sends each image with its own run,
// into the tab that run was made in.
tiles = [{ kind: 'task', task: { id: 9, checkpoints: 2, generations: [2, 3], images: 2 },
           generation: { ...generation, id: 2 }, matching_count: 2, loras: [], level: 1, user_level: null,
           images: [{ ...image, id: 21, generation_id: 2, created_at: generation.created_at, mode: 'txt2img' },
                    { ...image, id: 31, generation_id: 3, created_at: '2026-10-02T09:00:00', mode: 'img2img' }] }];
await act('generations.refresh');
await waitFor('the task tile', () => document.querySelector('#gen_grid .gen-task'));
// A task's tile opens; its images are reached in the viewer, as from the tile beside it.
await call('generations.view', { tile: 0, image: 1 });
await waitFor('the viewer on the img2img run', () => document.querySelector('[data-gen-send]'));
check('the viewer offers the img2img run\'s image to img2img',
      document.querySelector('[data-gen-send]')?.parentElement?.textContent.includes('Send to img2img'), true);
at = loaderAsked.length;
const shownBefore = shown.length;
document.querySelector('[data-gen-send]').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the send of the img2img run', () => loaderAsked.length > at && lastSource()?.image === 31);
check('and sends it with its own run, through img2img\'s button, showing img2img',
      [lastSource()?.generation, loaderAsked.at(-1)?.tab, shown.slice(shownBefore)[0]], [3, 'img2img', 'tab_img2img-button']);

// ------------------------------------ a weight Forge's paste cannot read (#315)
// A generation's plan names it for the text its loader would paste: the plan
// is asked with the image, `whole` and `into` the loader is handed. Send asks
// before anything in Forge changes, and goes on only on Send with these.
const { sendInfotext } = await sharedModule('send.mjs');
const questions = () => [...document.querySelectorAll('dialog.mm-question')].filter((d) => d.open && !d.matches('.mm-progress'));
const clickOn = (element) => element?.dispatchEvent(new window.Event('click', { bubbles: true }));
const REFUSED = { weights: [{ was: '(sky:.1.1)', now: '(sky:1.1)', negative: false }], mendable: true,
                  error: "could not convert string to float: '.1.1'" };
const SEND_ARGS = { infotext: '(sky:.1.1) a lighthouse\nSteps: 20, Seed: 7', mode: 'txt2img',
                    meta: { prompt: '(sky:.1.1) a lighthouse', steps: 20 }, generationId: 1, imageId: 11 };
// The plan names a checkpoint, pressed through Forge's selectCheckpoint (stood
// in): pressed before the question would be Forge changed before it was asked.
const pressedCheckpoints = [];
async function sendRefused(press, args = {}, extraPlan = {}) {
    planAnswer = { ...NO_PLAN, checkpoint: 'other.safetensors [ab]', ...extraPlan, prompt_problem: REFUSED };
    document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
    const heldSelect = globalThis.selectCheckpoint;
    globalThis.selectCheckpoint = window.selectCheckpoint = (name) => pressedCheckpoints.push(name);
    pressedCheckpoints.length = 0;
    const from = loaderAsked.length, askedFrom = asked.length;
    const sending = sendInfotext({ ...SEND_ARGS, ...args });
    await waitFor('the question', () => questions().length);
    const question = questions()[0];
    const seen = { title: question?.querySelector('h3')?.textContent, loaderAsks: loaderAsked.length - from,
                   pressed: [...pressedCheckpoints],
                   tab: [...(question?.querySelectorAll('.mm-question-message') || [])].at(-1)?.textContent };
    clickOn(question?.querySelector(`[data-value="${press}"]`));
    const sent = await sending;
    await whenSendSettled();
    globalThis.selectCheckpoint = window.selectCheckpoint = heldSelect;
    const plans = asked.slice(askedFrom).filter((h) => h.includes('/send/plan'));
    return { seen, sent, pressed: [...pressedCheckpoints],
             notices: [...document.querySelectorAll('.mm-notice')].map((n) => n.textContent),
             sources: loaderAsked.slice(from).filter((r) => r.source !== undefined).map((r) => r.source),
             plan: plans.length ? Object.fromEntries(new URL(plans[0], 'http://x').searchParams) : null };
}
const skipped = await sendRefused('skip');
check('315. a generation\'s Send asks before anything is pasted; Don\'t send: nothing sent, the send says it stopped',
      [skipped.seen.title, skipped.seen.loaderAsks, skipped.sources, skipped.sent],
      ['Forge cannot read a weight in this image\'s prompt', 0, [], false]);
check('    no checkpoint pressed while it asks, nor after Don\'t send', [skipped.seen.pressed, skipped.pressed], [[], []]);
check('    its plan asked with the image the loader is handed, and no whole or into',
      [skipped.plan?.image, skipped.plan?.whole, skipped.plan?.into], ['11', undefined, undefined]);
const sentWith = await sendRefused('send');
check('    Send with these: sent, with mend in its source', [sentWith.sent, sentWith.sources.at(-1)?.mend], [true, true]);
const intoSent = await sendRefused('skip', { into: { mode: 0 } });
check('    into img2img: its plan asked with into, and the question names img2img',
      [intoSent.plan?.into, intoSent.seen.tab?.includes('in what it sends to img2img')], ['1', true]);
// Into img2img its checkpoint missing is said, not a stop - only once the question has let the send go on.
const MISSING = { checkpoint: null, checkpoint_problem: { reason: 'missing', name: 'gone.safetensors' } };
const keptSkip = await sendRefused('skip', { into: { mode: 0 } }, MISSING);
const keptSend = await sendRefused('send', { into: { mode: 0 } }, MISSING);
check('    into img2img, its checkpoint missing too: nothing said of it on Don\'t send; said after Send with these',
      [keptSkip.notices.some((n) => n.includes('gone.safetensors')), keptSend.notices.some((n) => n.includes('gone.safetensors'))],
      [false, true]);
planAnswer = NO_PLAN;

// ---------------- the tab's own Send: no error for a send that says why (#315)
// A send that did not go has said why, or was the person's choice: the tab
// adds no "Could not send generated image" error to a stop or Don't send.
tiles = tilesBefore408;
await act('generations.refresh');
await waitFor('the tiles before', () => document.querySelectorAll('#gen_grid .gen-tile').length === tilesBefore408.length);
const heldError = console.error;
const errorsLogged = [];
async function tabSend(plan, answer = null) {
    planAnswer = plan;
    errorsLogged.length = 0;
    const from = loaderAsked.length;
    console.error = (...args) => errorsLogged.push(args.join(' '));
    try {
        const sending = act('generations.send', { tile: 0 });
        if (answer) {
            await waitFor('the question', () => questions().length);
            clickOn(questions()[0]?.querySelector(`[data-value="${answer}"]`));
        } else {
            await waitFor('the stop\'s dialog', () => dialog());
        }
        await sending;
        await whenSendSettled();
    } finally {
        console.error = heldError;
        // Any other error said meanwhile is still shown.
        errorsLogged.filter((e) => !e.includes('Could not send generated image')).forEach((e) => console.error(e));
        document.querySelectorAll('#mm_meta_modal').forEach((m) => { m.close?.(); m.remove(); });
    }
    return { falseError: errorsLogged.some((e) => e.includes('Could not send generated image')),
             sources: loaderAsked.slice(from).filter((r) => r.source !== undefined).map((r) => r.source) };
}
const stopped = await tabSend({ ...NO_PLAN, checkpoint_missing: 'my_merge_v3',
                                checkpoint_problem: { reason: 'missing', name: 'my_merge_v3' } });
check('    the tab\'s Send stopped for its checkpoint: no "Could not send" error', stopped.falseError, false);
const declined = await tabSend({ ...NO_PLAN, prompt_problem: REFUSED }, 'skip');
check('    the tab\'s Send, Don\'t send: no "Could not send" error, nothing sent', [declined.falseError, declined.sources],
      [false, []]);
const mended = await tabSend({ ...NO_PLAN, prompt_problem: REFUSED }, 'send');
check('    the tab\'s Send, Send with these: sent once, with mend (guard)',
      [mended.sources.length, mended.sources[0]?.mend], [1, true]);
planAnswer = NO_PLAN;

done();
