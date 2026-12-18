// The Resources dialog's list of your checkpoints (#377), as R4's POC drew it
// (option A): a search box, then tabs - Suggested first, open as the dialog
// opens; a tab per family you hold, by name, its preset key in its tooltip;
// All - each with its count. Suggested holds the suggestions alone; a
// family's tab every checkpoint of it, suggested or not, the image's base
// model first under its own heading; All every one, under no heading. A row
// has two lines: the model and its version, the base model at the right; then
// why it is suggested, loaded now, its family where the tab does not say it,
// and its file. An image with no suggestions opens on its family, All where
// that is not known. A family this WebUI has no UI preset for is greyed,
// saying why - one Forge's detector could not tell, saying that; a file no
// sync has read says so, and not that Civitai lacks it. The search narrows every tab at
// once, and each tab's count follows. A pick redraws no row: the list keeps
// its scroll.
//
// And the dialog the Resources button opens (#377): its Send line's box
// starts from the image's checkpoint row - unticked where it says Installed,
// ticked where it does not, ticked with the setting on, read fresh - and
// opening it asks no send plan. Unticked, its Send sends the image's own. A
// row whose download cannot run says why (#377 case 6). A checkpoint Civitai
// does not know - a merge of your own - starts it unticked where the library
// holds its hash, and the line offers no download where none is drawn.
import { call, checker, mountTab, press, sharedModule, startServices } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_generations.py');
window.mmTiming = { poll: 20, sendRecheck: 20, sendRecheckMax: 200, pasteMax: 50, frame: 5 };
const { check, waitFor, done } = checker();

// ------------------------------------------------------------- the server
const row = (name, family, model, version, baseModel, extra = {}) => ({
    name, file: `${name.split(' ')[0]}`, family, read: true, supported: true, model, version, base_model: baseModel, ...extra });
const XL1 = row('animeMix_v12.safetensors [a1]', 'xl', 'Anime Mix', 'v12', 'Illustrious');
const XL2 = row('real_v2.safetensors [b2]', 'xl', 'Real', 'v2', 'SDXL 1.0');
const XL3 = row('toon_v1.safetensors [c3]', 'xl', 'Toon', 'v1', 'Illustrious');
const SD1 = row('dream_v8.safetensors [d4]', 'sd', 'Dream', 'v8', 'SD 1.5');
const QWEN = row('qwen_image.safetensors [e5]', 'qwen', 'Qwen Image', 'v1', 'Qwen', { supported: false });
const UNREAD = row('newMerge_test.safetensors [f6]', null, null, null, null, { read: false });
let list = { success: true, checkpoints: [XL1, XL2, XL3, SD1, QWEN, UNREAD],
             suggested: [{ name: XL1.name, why: ['same model'] }], picked: null,
             same_base: { base_model: 'Illustrious', names: [XL3.name] }, loaded: SD1.name, family: 'xl' };
const installed = new Set([8001]);
const heldHashes = new Set();
let settingOn = false;
let listHeld = null;
let installedHeld = null;            // the library's answer, held (#451)
let civitaiHeld = null;              // Civitai's, held
const asked = [];
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    asked.push(href);
    const reply = (body) => ({ ok: true, status: 200, json: async () => structuredClone(body) });
    if (href.includes('/model-manager/send/checkpoints')) {
        await listHeld;
        return reply(list);
    }
    if (href.includes('/model-manager/send/plan')) return reply({ success: false });
    if (href.includes('/image-resources')) {
        await installedHeld;
        const params = new URL(href, 'http://x').searchParams;
        const ids = (params.get('version_ids') || '').split(',').filter(Boolean).map(Number);
        const hashes = (params.get('hashes') || '').split(',').filter((h) => heldHashes.has(h));
        return reply({ success: true, versions: Object.fromEntries(ids.filter((i) => installed.has(i)).map((i) => [i, { version_id: i }])),
                       hashes: Object.fromEntries(hashes.map((h) => [h, { version_id: null }])),
                       other_files: {}, names: {}, embeddings: [] });
    }
    // Civitai knows no hash here.
    if (href.includes('/resolve-hashes')) {
        const hashes = new URLSearchParams(String(init.body)).get('hashes').split(',');
        return reply({ success: true, deferred: [], resolved: Object.fromEntries(hashes.map((h) => [h, { version_id: null }])) });
    }
    if (href.includes('/missing-resources')) {
        await civitaiHeld;
        const wanted = JSON.parse(new URLSearchParams(String(init.body)).get('versions'));
        // 8005: a version Civitai deleted, its model's newest v3; 8006: deleted, no version left.
        // 900: the gallery's own checkpoint below, its base model and a file of it held (#479's follow-up).
        const answer = (id) => (id === 900 ? { model_id: 90, base_model: 'SDXL 1.0', same_file: { version_id: 900 } }
                                : id === 8005 ? { model_id: 81, version_gone: true,
                                                newest: { version_id: 8009, version_name: 'v3', file_stem: 'a_checkpoint_v3' } }
                                : id === 8006 ? { model_id: 81, version_gone: true, newest: null }
                                : { model_id: 81 });
        return reply({ success: true, versions: Object.fromEntries(wanted.map(({ version_id: id }) => [id, answer(id)])) });
    }
    if (href.includes('/ui-options')) {
        return reply({ success: true, samplers: [], schedulers: [], has_api_key: true, choose_checkpoint: settingOn,
                       family_names: { sd: 'SD 1.x', xl: 'SDXL', qwen: 'Qwen-Image' } });
    }
    return reply({ success: true });
};

const { showImageResources } = await sharedModule('resources.mjs');
const { gallerySendLine } = await sharedModule('send.mjs');
await (await sharedModule('ui_options.mjs')).uiOptions();
// No tab that downloads has started the downloads list here.
await startServices('core.mjs', 'calls.mjs', 'resources.mjs');

const modal = () => document.querySelector('.mm-resources-modal');
const box = () => modal()?.querySelector('[data-action="resources.chooseTick"]');
const sendButton = () => modal()?.querySelector('[data-action="resources.sendAgain"]');
const status = () => modal()?.querySelector('.mm-res-send-status')?.textContent || '';
// The tabs shown: a held one is there unseen (#415).
const tabs = () => [...(modal()?.querySelectorAll('.mm-pick-tab:not(.mm-pick-tab-held)') || [])].map((t) => t.textContent.trim());
const active = () => modal()?.querySelector('.mm-pick-tab.active')?.textContent.trim();
const heads = () => [...(modal()?.querySelectorAll('.mm-pick-head') || [])].map((h) => h.textContent);
const rows = () => [...(modal()?.querySelectorAll('.mm-pick-row') || [])];
const rowOf = (name) => rows().find((r) => r.querySelector('input')?.value === name);
const shownNames = () => rows().map((r) => r.querySelector('input')?.value);
const close = () => document.querySelectorAll('#mm_meta_modal').forEach((n) => n.close());
// The line at the top, said once when downloads cannot run and a row would offer one (#451).
const topLine = () => modal()?.querySelector('[data-res-downloads-off] .mm-banner > span:last-child')?.textContent.trim() || '';
const OFF_LINE = 'Downloads run while the Model Manager or the Civitai Browser is on: turn one on to download what is not in your library.';
const facts = (id) => Array.from(modal()?.querySelectorAll(`[data-res-status="${id}"] .mm-res-fact`) || [])
    .map((f) => [f.className.replace(/.*mm-res-fact-/, ''), f.textContent.replace(f.querySelector('.mm-res-mark')?.textContent || '', '').trim()]);
const settle = () => new Promise((resolve) => setTimeout(resolve, 100));
const search = (text) => {
    const input = modal()?.querySelector('.mm-pick-search');
    input.value = text;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
};
const stopped = () => ({ opened: 'stop', ready: false, why: 'Not in your library yet.', reason: 'missing', waits: {},
                         check: null, run: () => {}, pick: () => {}, list: { version_ids: '8002' } });
const image = (versionId) => ({ id: 7000 + versionId, meta: { prompt: 'a lighthouse', civitaiResources: [
    { type: 'checkpoint', modelVersionId: versionId, modelId: 81, name: 'A Checkpoint', modelVersionName: 'v1' }] } });

// ------------------------------------------------------------- the list
const sub = (name) => rowOf(name)?.querySelector('.mm-pick-sub')?.textContent;
const pickTab = (family) => press(modal().querySelector(`[data-action="resources.pickTab"][data-family="${family}"]`));
let letListGo;
listHeld = new Promise((resolve) => { letListGo = resolve; });
await showImageResources(image(8002), null, { note: 'Not in your library.', send: stopped() });
await waitFor('the list asked', () => asked.some((h) => h.includes('/send/checkpoints')));
check('24. while the list is read: the search, a tab strip and the rows\' box already there, so its coming moves nothing',
      [modal()?.querySelector('.mm-pick-search')?.disabled, Boolean(modal()?.querySelector('.mm-pick-tabs .mm-pick-tab')),
       modal()?.querySelector('.mm-pick-rows .mm-pick-wait')?.textContent],
      [true, true, 'Reading your checkpoints…']);
check('#415: the Sort box on the search\'s line, there and disabled while the list is read',
      [Boolean(modal()?.querySelector('.mm-pick-line > .mm-pick-search')),
       modal()?.querySelector('.mm-pick-line [data-action="resources.pickSort"]')?.disabled], [true, true]);
letListGo();
listHeld = null;
await waitFor('the list', () => rows().length);
check('    tabs: Suggested first and open, a family each by name, All - each with its count',
      [tabs(), active()], [['Suggested 1', 'Qwen-Image 1', 'SD 1.x 1', 'SDXL 3', 'All 6'], 'Suggested 1']);
check('    the preset key in a family tab\'s tooltip',
      modal()?.querySelector('[data-family="xl"]')?.getAttribute('title'), 'Forge\'s UI preset: xl');
check('    Suggested: the suggestions alone, under no heading, each saying why, its family and its file',
      [heads(), shownNames(), sub(XL1.name)], [[], [XL1.name], 'Same model, other version · SDXL · animeMix_v12.safetensors']);
pickTab('xl');
check('    the image\'s family: every checkpoint of it, the suggested one too, the image\'s base model first',
      [heads(), shownNames()], [['Illustrious, like the image 2', 'Other SDXL 1'], [XL1.name, XL3.name, XL2.name]]);
check('    a row: the model and its version, the base model at the right, then its file - no family in its own tab',
      [rowOf(XL2.name)?.querySelector('.mm-pick-name')?.textContent, rowOf(XL2.name)?.querySelector('.mm-pick-base')?.textContent,
       sub(XL2.name)], ['Real v2', 'SDXL 1.0', 'real_v2.safetensors']);
check('    a suggested row in its family\'s tab still says why', sub(XL1.name), 'Same model, other version · animeMix_v12.safetensors');
search('toon');
check('    the search narrows every tab at once, the counts following',
      [tabs(), shownNames()], [['Suggested 0', 'Qwen-Image 0', 'SD 1.x 0', 'SDXL 1', 'All 1'], [XL3.name]]);
check('    and the box keeps what is typed', modal()?.querySelector('.mm-pick-search')?.value, 'toon');
search('');
pickTab('all');
check('    All: every checkpoint once, under no heading', [heads(), shownNames().filter((n) => n === XL1.name).length], [[], 1]);
// Never looked up, it is not known to be missing from Civitai (#377, the build's review).
check('    with each row\'s family, Forge\'s checkpoint said, a file no sync read said - not "Not on Civitai"',
      [sub(XL2.name), sub(SD1.name), sub(UNREAD.name)],
      ['SDXL · real_v2.safetensors', 'Loaded in Forge now · SD 1.x · dream_v8.safetensors', 'Not read by a sync yet']);
check('    a file Civitai does not know: its file on the first line',
      rowOf(UNREAD.name)?.querySelector('.mm-pick-name')?.textContent, 'newMerge_test.safetensors');
check('    a family with no UI preset here: greyed, saying why, not pickable',
      [rowOf(QWEN.name)?.classList.contains('mm-pick-greyed'), sub(QWEN.name), rowOf(QWEN.name)?.querySelector('input')?.disabled],
      [true, 'Qwen-Image · No UI preset for Qwen-Image in this WebUI · qwen_image.safetensors', true]);
const rowsBox = modal()?.querySelector('.mm-pick-rows');
const radio = rowOf(XL2.name)?.querySelector('input');
radio.checked = true;
press(radio);
check('    a pick redraws no row, so the list keeps its scroll; its row marked, Send saying it the short way',
      [modal()?.querySelector('.mm-pick-rows') === rowsBox, rowOf(XL2.name)?.classList.contains('picked'),
       rows().filter((r) => r.classList.contains('picked')).length, status()],
      [true, true, 1, 'Sends with Real v2. It will not come out exactly as made.']);
close();

list = { ...list, suggested: [] };
await showImageResources(image(8003), null, { send: stopped() });
await waitFor('the list', () => rows().length);
check('    an image with no suggestions: no Suggested tab, its family open, the families by name',
      [tabs(), active()], [['Qwen-Image 1', 'SD 1.x 1', 'SDXL 3', 'All 6'], 'SDXL 3']);
close();
list = { ...list, family: null };
await showImageResources(image(8003), null, { send: stopped() });
await waitFor('the list', () => rows().length);
check('    and its family not known: All open first', active(), 'All 6');
close();
list = { ...list, family: 'xl', suggested: [{ name: XL1.name, why: ['same model'] }] };
// A file a sync read whose model Forge's detector could not tell: no family, so no preset.
const UNTOLD = row('mystery_v1.safetensors [g7]', null, null, null, null, { supported: false });
list = { ...list, checkpoints: [...list.checkpoints, UNTOLD] };
await showImageResources(image(8003), null, { send: stopped() });
await waitFor('the list', () => rows().length);
pickTab('all');
check('    a checkpoint Forge could not tell: greyed, saying so - not "No UI preset for  in this WebUI"',
      [rowOf(UNTOLD.name)?.classList.contains('mm-pick-greyed'), sub(UNTOLD.name), rowOf(UNTOLD.name)?.title],
      [true, 'Not on Civitai · Forge could not tell what model this is',
       'Forge\'s model detector could not tell what model this checkpoint is, so Send could not set Forge up for it.']);
close();
list = { ...list, checkpoints: list.checkpoints.filter((c) => c !== UNTOLD) };

// ------------------------------------- the dialog the Resources button opens
const gallery = { id: 4001, base_model: 'SD 1.5', model_type: 'LORA' };
const shown = { id: 5001, file_path: 'C:/models/Lora/a_lora.safetensors', base_model: 'SD 1.5' };
asked.length = 0;
await showImageResources(image(8001), null, { send: gallerySendLine({ img: image(8001), model: gallery, version: shown }) });
check('    before the library has answered, nothing said yet', [box()?.checked, status()], [false, '']);
await waitFor('the box set', () => status());
check('25. the image\'s checkpoint row Installed: the box unticked, Send sends the image\'s own',
      [box()?.checked, sendButton()?.disabled, status(), rows().length],
      [false, false, 'Sends with the image\'s own checkpoint.', 0]);
check('36. the Send line sits at the dialog\'s foot, outside the rows that scroll (#377, R4)',
      [Boolean(modal()?.querySelector('.mm-resources-foot .mm-resources-send-wrap')),
       Boolean(modal()?.querySelector('.mm-modal-body .mm-resources-send-wrap'))], [true, false]);
check('    and opening it asked no send plan, nor the list',
      asked.filter((h) => h.includes('/send/plan') || h.includes('/send/checkpoints')), []);
check('    the setting read fresh as it opened', asked.some((h) => h.includes('/ui-options')), true);
press(sendButton());
await waitFor('the send', () => asked.some((h) => h.includes('/send/plan')));
const sentWith = new URL(asked.find((h) => h.includes('/send/plan')), 'http://x');
check('    pressed: sent as the tab\'s Send sends, with the image\'s own', sentWith.searchParams.has('use_checkpoint'), false);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
close();

// The line at the top waits for the library's answer: drawn before it, it would go again as
// soon as the row turned out Installed (#451).
let letInstalledGo;
installedHeld = new Promise((resolve) => { letInstalledGo = resolve; });
await showImageResources(image(8002), null, { send: gallerySendLine({ img: image(8002), model: gallery, version: shown }) });
await settle();
const beforeAnswer = topLine();
letInstalledGo();
installedHeld = null;
await waitFor('the line at the top', () => topLine());
check('    downloads off: no line while the library has not answered, then the line', [beforeAnswer, topLine()], ['', OFF_LINE]);
close();
// And Civitai's answer last, for a version not asked about before (answers are kept): the
// library has answered, the row's lookup is still out.
let letCivitaiGo;
civitaiHeld = new Promise((resolve) => { letCivitaiGo = resolve; });
await showImageResources(image(8007), null, { send: gallerySendLine({ img: image(8007), model: gallery, version: shown }) });
await settle();
const beforeCivitai = topLine();
letCivitaiGo();
civitaiHeld = null;
await waitFor('the line at the top', () => topLine());
check('    and no line while Civitai has not answered, then the line', [beforeCivitai, topLine()], ['', OFF_LINE]);
close();
await showImageResources(image(8002), null, { send: gallerySendLine({ img: image(8002), model: gallery, version: shown }) });
await waitFor('the list', () => rows().length);
check('    the row not Installed: the box ticked, the list shown', [box()?.checked, rows().length > 0], [true, true]);
// Case 6: the downloads list runs with the Model Manager or the Civitai
// Browser alone, and neither runs here: the line at the top says which, once (#451).
await waitFor('the line at the top', () => topLine());
check('23. its row, downloads off: its cell empty, the line at the top says which tabs they run with',
      [modal()?.querySelector('[data-res-download="8002"]')?.textContent.trim(), topLine()], ['', OFF_LINE]);
close();
// A version Civitai deleted, downloads off: its newest's button pressed did nothing; the row says
// why, as the others do, and still names the newest (#451).
await showImageResources(image(8005), null, { send: gallerySendLine({ img: image(8005), model: gallery, version: shown }) });
await waitFor('the deleted version said', () => facts(8005).length && topLine());
check('    a deleted version, downloads off: no Download, the line at the top, the newest named on its status line',
      [modal()?.querySelector('[data-res-download="8005"]')?.textContent.trim(),
       !!modal()?.querySelector('[data-res-download="8005"] button'), topLine(),
       modal()?.querySelector('[data-res-name="8005"] .mm-res-sub')?.textContent.trim(), facts(8005)],
      ['', false, OFF_LINE, 'Checkpoint', [['info', 'deleted from Civitai · the newest is v3']]]);
close();
// One with no version left has nothing to download whatever runs: its cell stays empty, not "downloads run while".
await showImageResources(image(8006), null, { send: gallerySendLine({ img: image(8006), model: gallery, version: shown }) });
await waitFor('the deleted version said', () => facts(8006).length);
await settle();
check('    a deleted version with no newest, downloads off: nothing offered, no line at the top',
      [modal()?.querySelector('[data-res-download="8006"]')?.textContent.trim(), topLine(),
       modal()?.querySelector('[data-res-name="8006"] .mm-res-sub')?.textContent.trim(), facts(8006)],
      ['', '', 'Checkpoint', [['err', 'this version is deleted from Civitai']]]);
close();

settingOn = true;
await showImageResources(image(8001), null, { send: gallerySendLine({ img: image(8001), model: gallery, version: shown }) });
await waitFor('the list', () => rows().length);
check('    Installed, with the setting on: ticked', box()?.checked, true);
check('    and, the image\'s own row Installed, no line at the top', topLine(), '');
close();
settingOn = false;

// A merge of your own: the image names its checkpoint by a hash Civitai does
// not know, so its row is greyed, with no Download. The library holds it: the
// box started ticked, Send never enabled, and the line said to download it
// above (#377, the build's review).
const MERGE = 'abcdef1234';
heldHashes.add(MERGE);
const merge = { id: 7900, meta: { prompt: 'a lighthouse', resources: [{ type: 'model', name: 'my_merge_v3', hash: MERGE }] } };
await showImageResources(merge, null, { send: gallerySendLine({ img: merge, model: gallery, version: shown }) });
await waitFor('the box set', () => status());
check('    a checkpoint Civitai does not know, the library holding it: unticked, Send sends it',
      [box()?.checked, sendButton()?.disabled, status()], [false, false, 'Sends with the image\'s own checkpoint.']);
close();
// Another merge, not held (the page keeps what the library said it holds).
const other = { id: 7901, meta: { prompt: 'a lighthouse', resources: [{ type: 'model', name: 'my_merge_v4', hash: 'fedcba4321' }] } };
await showImageResources(other, null, { send: gallerySendLine({ img: other, model: gallery, version: shown }) });
await waitFor('the list', () => rows().length);
const tickedAtOpen = box()?.checked;
box().checked = false;
press(box());
check('    and not held: ticked; unticked, the line offers no download, as none is drawn',
      [tickedAtOpen, sendButton()?.disabled, status()], [true, true, 'The checkpoint is not in your library: pick one of yours.']);
close();

// ------------- the gallery's own checkpoint, added to the rows (#479's follow-up)
// In a checkpoint's gallery the dialog lists the gallery's checkpoint where the image names none.
// The Send line does not read that row as the image's: the list is asked, and a pick sent, as
// before - by what the image names alone. Read as the image's, a pick of another version of the
// gallery's model would go as another version of the image's model, its VAE and text encoders with it.
const river = { id: 90, name: 'River Base', civitai_type: 'Checkpoint', model_type: 'Checkpoint', base_model: 'SDXL 1.0' };
const riverShown = { id: 900, name: 'v3', file_path: 'C:/models/Stable-diffusion/river.safetensors', file_type: 'Checkpoint',
                     base_model: 'SDXL 1.0' };
const riverRow = { versionId: 900, modelId: 90, name: 'River Base', versionName: 'v3', type: 'Checkpoint' };
const loraOnly = { id: 7950, meta: { prompt: 'a river', civitaiResources: [
    { type: 'lora', modelVersionId: 8101, modelId: 82, name: 'A Style', modelVersionName: 'v1' }] } };
asked.length = 0;
await showImageResources(loraOnly, 900, { send: gallerySendLine({ img: loraOnly, model: river, version: riverShown }),
                                          gallery: riverRow });
await waitFor('the box set', () => status());
check('8. a checkpoint\'s gallery, the image naming no checkpoint: its checkpoint listed, the Send line as before',
      [[...(modal()?.querySelectorAll('[data-res-name]') || [])].map((c) => c.dataset.resName), box()?.checked, status()],
      [['900', '8101'], false, 'Sends with the image\'s own checkpoint.']);
box().checked = true;
press(box());
await waitFor('the list', () => rows().length);
const listAsked = new URL(asked.filter((h) => h.includes('/send/checkpoints')).at(-1), 'http://x').searchParams;
check('    Choose ticked: the list asked with no version, model, base model or file of the image\'s',
      ['version_ids', 'model_id', 'base_model', 'same_file'].map((key) => listAsked.get(key) || ''), ['', '', '', '']);
pickTab('all');
const riverPick = rows().map((r) => r.querySelector('input')).find((input) => input?.value === XL2.name);
riverPick.checked = true;
riverPick.dispatchEvent(new window.Event('change', { bubbles: true }));
press(sendButton());
await waitFor('the pick sent', () => asked.some((h) => h.includes('/send/plan') && h.includes('use_checkpoint')));
const pickPlan = new URL(asked.find((h) => h.includes('/send/plan') && h.includes('use_checkpoint')), 'http://x').searchParams;
check('    a pick sent with no image model: as another model\'s, as before',
      [pickPlan.get('use_checkpoint'), pickPlan.has('image_model'), pickPlan.get('version_ids') || ''], [XL2.name, false, '']);
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());
close();

// ------------------------------------- a list drawn from what it is handed
// The list draws from a holder it is handed, in any element that names it
// (data-pick-list), not from the open dialog (#400: several mode's Change
// window draws one). Its search, a tab and a pick act on it alone; the
// dialog's list, open beside it, is left as it was.
list = { ...list, suggested: [{ name: XL1.name, why: ['same model'] }] };
await showImageResources(image(8002), null, { send: stopped() });
await waitFor('the dialog\'s list', () => rows().length);
const dialogBefore = [active(), shownNames(), status(), modal()?.querySelector('.mm-pick-search')?.value];
const { addPickList, pickListHtml } = await sharedModule('resources.mjs');
// Its own answer: another checkpoint loaded in Forge than the dialog's says.
const held = { pickList: { data: { ...list, loaded: XL2.name }, search: '', tab: 'all', loading: false, error: '' },
               chosen: XL3.name };
const picks = [];
const takeBack = addPickList('other', { holder: () => held, picked: (name) => picks.push(name) });
document.body.insertAdjacentHTML('beforeend', `<div id="other_window">${pickListHtml(held, 'other')}</div>`);
const otherList = document.querySelector('#other_window [data-pick-list="other"]');
const otherNames = () => [...otherList.querySelectorAll('.mm-pick-row')].map((r) => r.querySelector('input')?.value);
// Pressed only where drawn: a break that draws another list fails these checks, not the suite.
const pressIn = (selector) => {
    const element = otherList.querySelector(selector);
    if (element) press(element);
    return Boolean(element);
};
const radioGroups = (root) => [...new Set([...root.querySelectorAll('.mm-pick-row input')].map((i) => i.name))];
check('#400: another list, drawn from its holder: its tab, every row, its own pick and its own loaded checkpoint',
      [otherList.querySelector('.mm-pick-tab.active')?.textContent.trim(), otherNames().length,
       [...otherList.querySelectorAll('.mm-pick-row.picked')].map((r) => r.querySelector('input')?.value),
       [...otherList.querySelectorAll('.mm-pick-loaded')].map((l) => l.closest('.mm-pick-row')?.querySelector('input')?.value)],
      ['All 6', 6, [XL3.name], [XL2.name]]);
check('    its radios a group of their own: a pick in one list unticks nothing in the other',
      [radioGroups(otherList), radioGroups(modal())], [['mm_pick_other'], ['mm_pick_dialog']]);
const otherSearch = otherList.querySelector('.mm-pick-search');
otherSearch.value = 'dream';
otherSearch.dispatchEvent(new window.Event('input', { bubbles: true }));
check('    its search narrows its rows alone, kept in its holder', [otherNames(), held.pickList.search], [[SD1.name], 'dream']);
otherSearch.value = '';
otherSearch.dispatchEvent(new window.Event('input', { bubbles: true }));
pressIn('[data-action="resources.pickTab"][data-family="xl"]');
check('    a family tab shows its family, in its holder', [held.pickList.tab, otherNames()], ['xl', [XL1.name, XL3.name, XL2.name]]);
pressIn(`input[value="${XL2.name}"]`);
check('    a pick goes to what it was handed', picks, [XL2.name]);
// The dialog's tab pressed as it is: its Send line drawn again from what it holds now.
press(modal().querySelector('.mm-pick-tab.active'));
check('    and the dialog\'s list, open beside it, is as it was: its tab, rows, Send line - Send still off - and search',
      [active(), shownNames(), status(), modal()?.querySelector('.mm-pick-search')?.value, sendButton()?.disabled],
      [...dialogBefore, true]);
// The dialog's controls act on the dialog's list, not the last one offered.
const heldBefore = JSON.stringify([held.pickList.tab, held.pickList.search]);
press(modal().querySelector('[data-action="resources.pickTab"][data-family="all"]'));
search('real');
check('    the dialog\'s tab and search act on the dialog\'s list alone',
      [active(), shownNames(), JSON.stringify([held.pickList.tab, held.pickList.search])],
      ['All 1', [XL2.name], heldBefore]);
search('');
takeBack();
const pressedAfter = pressIn('[data-action="resources.pickTab"][data-family="all"]');
check('    taken back, its controls do nothing', [pressedAfter, held.pickList.tab], [true, 'xl']);
// Offered with nothing to draw from, its controls do nothing either.
addPickList('other', { holder: () => null, picked: (name) => picks.push(name) });
const pickedWithNone = pressIn(`input[value="${XL1.name}"]`);
check('    offered with no holder, a pick does nothing', [pickedWithNone, picks], [true, [XL2.name]]);
document.querySelector('#other_window')?.remove();
close();

// The dialog's rows drawn again - a search, a tab - leave its Send area as a
// later redraw of it would draw it: a recheck of the checkpoint then
// rewrites nothing, and the search box keeps its place and what is typed.
async function keptThroughRecheck(change) {
    let checks = 0;
    await showImageResources(image(8002), null, { send: { ...stopped(), check: async () => { checks += 1; return 'missing'; } } });
    await waitFor('the dialog\'s list', () => rows().length);
    change();
    const input = modal()?.querySelector('.mm-pick-search');
    call('resources.checkAgain');
    await waitFor('two rechecks', () => checks >= 2);
    const kept = [modal()?.querySelector('.mm-pick-search') === input, modal()?.querySelector('.mm-pick-search')?.value];
    close();
    await new Promise((resolve) => setTimeout(resolve, 30));
    return kept;
}
check('    after a search, a recheck leaves the Send area, its search box and what is typed',
      await keptThroughRecheck(() => search('toon')), [true, 'toon']);
check('    and after a tab', await keptThroughRecheck(() => press(modal().querySelector('[data-action="resources.pickTab"][data-family="xl"]'))),
      [true, '']);

// The rows in the order of the names they show, whatever Forge's order - Neo's changes
// at every start: case aside, a number read as one. Suggested keeps its own order.
const B12 = row('basis_v12.safetensors [g7]', 'xl', 'Basis', 'v12', 'SDXL 1.0');
const B2 = row('basis_v2.safetensors [h8]', 'xl', 'Basis', 'v2', 'SDXL 1.0');
const LOWER = row('alpha_lite.safetensors [i9]', 'xl', 'alpha lite', 'v1', 'SDXL 1.0');
const savedList = list;
list = { success: true, checkpoints: [XL3, B12, SD1, B2, LOWER], picked: null, same_base: null, loaded: null, family: 'xl',
         suggested: [{ name: XL3.name, why: ['same model'] }, { name: B12.name, why: ['same base model'] }] };
await showImageResources(image(8003), null, { send: stopped() });
await waitFor('the list', () => rows().length);
check('    Suggested keeps its order, closest first', shownNames(), [XL3.name, B12.name]);
pickTab('all');
check('    All: by the name each row shows, case aside, v2 before v12', shownNames(),
      [LOWER.name, B2.name, B12.name, SD1.name, XL3.name]);
pickTab('xl');
check('    a family\'s tab the same', shownNames(), [LOWER.name, B2.name, B12.name, XL3.name]);
close();
list = savedList;

// The Sort box (#415): Name, A to Z, as the rows were; File name; Base model - a row with no
// value last, a tie by the name shown. It orders All and a family's tab, the image's base model
// first there, each part on its own; Suggested keeps its order. Kept in the browser, for both
// windows that draw the list; one the box does not offer shows Name, and stays kept.
// What the server sends for the other orders (#415, send.your_checkpoints): each order differs
// from the names', with a tie and a row with no value in each.
const sorting = (size, added, published, downloads, likes, pinned, generated, civitaiImages) =>
    ({ size, added, published, downloads, likes, pinned, generated, civitai_images: civitaiImages });
// A real 0 is a value, before none: the rows with 0 sort after an empty one by name, so the two cannot pass for one.
const S_A = row('zeta.safetensors [s1]', 'xl', 'Alpha', 'v1', 'SDXL 1.0',
                sorting(300, '2026-01-03T10:00:00', '2024-02-01T00:00:00.000Z', 50, null, false, 2, null));
const S_B = row('alpha.safetensors [s2]', 'xl', 'Beta', 'v1', 'Pony',
                sorting(100, '2026-01-05T10:00:00', null, 500, 0, true, 0, 3));
const S_C = row('mid.safetensors [s3]', 'xl', null, null, null,
                sorting(700, '2026-01-01T10:00:00', null, null, null, false, 9, null));
const S_D = row('beta.safetensors [s4]', 'xl', 'Gamma', 'v1', 'Illustrious',
                sorting(200, '2026-01-02T10:00:00', '2025-06-01T00:00:00.000Z', 50, 40, true, 4, 10));
const S_F = row('aaa.safetensors [s5]', 'xl', 'Omega', 'v1', 'Illustrious',
                sorting(500, '2026-01-04T10:00:00', '2025-09-01T12:00:00', 1, 0, false, 0, 1));
const S_E = row('delta.safetensors [s6]', 'sd', 'Delta', 'v1', 'SD 1.5',
                sorting(400, null, '2025-01-01T00:00:00.000Z', 12345, 1, false, 1, 0));
list = { success: true, checkpoints: [S_C, S_A, S_E, S_F, S_B, S_D], picked: null, loaded: null, family: 'xl',
         generations: true,
         same_base: { base_model: 'Illustrious', names: [S_D.name, S_F.name] },
         // Closest first, and not in file order: sorted by file, Suggested would read Gamma, then Alpha.
         suggested: [{ name: S_A.name, why: ['same model'] }, { name: S_D.name, why: ['same base model'] }] };
const sortBox = () => modal()?.querySelector('.mm-pick-line [data-action="resources.pickSort"]');
/** The Sort box set, as a person picks an order: its change. Pressed only where drawn. */
function sortTo(value) {
    const box = sortBox();
    if (!box) return false;
    box.value = value;
    press(box);
    return true;
}
const names = (...picked) => picked.map((r) => r.name);
await showImageResources(image(8003), null, { send: stopped() });
await waitFor('the list', () => rows().length);
const ORDERS = ['Name, A to Z', 'File name, A to Z', 'Base model, A to Z', 'Newest added first', 'Largest first',
                'Newest on Civitai first', 'Most downloaded on Civitai', 'Most liked on Civitai', 'Pinned first',
                'Most generated by you', 'Most Civitai images stored'];
const offered = () => [...(sortBox()?.querySelectorAll('option') || [])].map((o) => o.textContent);
check('the Sort box: every order, Name first and chosen, as nothing was kept, usable once the list is read',
      [offered(), sortBox()?.value, sortBox()?.disabled], [ORDERS, 'name', false]);
pickTab('all');
check('    Name, A to Z: All as before, by the name each row shows', shownNames(), names(S_A, S_B, S_E, S_D, S_C, S_F));
search('v1');
sortTo('file');
check('    another order: kept in the browser; the search and the tab as they were, the rows in its order',
      [localStorage.getItem('mm-pick-sort'), modal()?.querySelector('.mm-pick-search')?.value, active(), shownNames()],
      ['file', 'v1', 'All 5', names(S_F, S_B, S_D, S_E, S_A)]);
search('');
check('    File name, A to Z: All by file', shownNames(), names(S_F, S_B, S_D, S_E, S_C, S_A));
pickTab('xl');
check('    a family\'s tab: the image\'s base model first, each part by file',
      [heads(), shownNames()], [['Illustrious, like the image 2', 'Other SDXL 3'], names(S_F, S_D, S_B, S_C, S_A)]);
pickTab('suggested');
check('    Suggested keeps its order, closest first', shownNames(), names(S_A, S_D));
pickTab('all');
sortTo('base');
check('    Base model, A to Z: then by name, a row with no base model last', shownNames(), names(S_D, S_F, S_B, S_E, S_A, S_C));
pickTab('xl');
check('    and in a family\'s tab, each part by base model, then by name',
      [heads(), shownNames()], [['Illustrious, like the image 2', 'Other SDXL 3'], names(S_D, S_F, S_B, S_A, S_C)]);
// The orders the server's values decide: the most first, a tie by the name shown, a row with no value last.
// In All, then in the SDXL tab - the image's base model part (Gamma, Omega) first, each part on its own.
for (const [id, label, order, inTab] of [
    ['added', 'Newest added first: by when each came', names(S_B, S_F, S_A, S_D, S_C, S_E), names(S_F, S_D, S_B, S_A, S_C)],
    ['size', 'Largest first', names(S_C, S_F, S_E, S_A, S_D, S_B), names(S_F, S_D, S_C, S_A, S_B)],
    ['published', 'Newest on Civitai first, the two Civitai does not date last', names(S_F, S_D, S_E, S_A, S_B, S_C),
     names(S_F, S_D, S_A, S_B, S_C)],
    ['downloads', 'Most downloaded on Civitai, a tie by name', names(S_E, S_B, S_A, S_D, S_F, S_C), names(S_D, S_F, S_B, S_A, S_C)],
    ['likes', 'Most liked on Civitai: a real 0 before none', names(S_D, S_E, S_B, S_F, S_A, S_C), names(S_D, S_F, S_B, S_A, S_C)],
    ['pinned', 'Pinned first, then by name', names(S_B, S_D, S_A, S_E, S_C, S_F), names(S_D, S_F, S_B, S_A, S_C)],
    ['generated', 'Most generated by you', names(S_C, S_D, S_A, S_E, S_B, S_F), names(S_D, S_F, S_C, S_A, S_B)],
    ['civitai_images', 'Most Civitai images stored: a real 0 before none', names(S_D, S_B, S_F, S_E, S_A, S_C),
     names(S_D, S_F, S_B, S_A, S_C)]]) {
    pickTab('all');
    sortTo(id);
    check(`    ${label}`, shownNames(), order);
    pickTab('xl');
    check('        and in a family\'s tab', shownNames(), inTab);
}
// What a row says of the order chosen, under its base model: the value it is sorted by, in every
// tab; none for the orders the row already shows, nor for a row with no value; a real 0 said.
const valueOf = (r) => {
    const span = rowOf(r.name)?.querySelector('.mm-pick-value');
    return span ? [span.textContent, span.getAttribute('title')] : null;
};
pickTab('all');
for (const [id, label, says] of [
    ['name', 'Name: nothing - the name is on the row', [[S_A, null], [S_C, null]]],
    ['file', 'File name: nothing - the file is on the row', [[S_A, null]]],
    ['base', 'Base model: nothing - it is on the row', [[S_A, null]]],
    ['added', 'Newest added first: when it came; none without', [[S_B, ['Added Jan 5, 2026', null]], [S_E, null]]],
    ['size', 'Largest first: its size', [[S_C, ['700 B', null]]]],
    ['published', 'Newest on Civitai first: the date; none for a row Civitai does not date',
     [[S_F, ['Published Sep 1, 2025', null]], [S_B, null]]],
    ['downloads', 'Most downloaded: shortened, the exact count in its tooltip',
     [[S_E, ['12.3K downloads', '12,345 downloads']], [S_D, ['50 downloads', '50 downloads']], [S_F, ['1 download', '1 download']],
      [S_C, null]]],
    ['likes', 'Most liked: a real 0 said, one in the singular, none for no value',
     [[S_B, ['0 likes', '0 likes']], [S_E, ['1 like', '1 like']], [S_A, null]]],
    ['pinned', 'Pinned first: Pinned on the pinned alone', [[S_B, ['Pinned', null]], [S_A, null]]],
    ['generated', 'Most generated by you: images, its tooltip of your images; one in the singular',
     [[S_C, ['9 images', '9 of your images']], [S_E, ['1 image', '1 of your images']]]],
    ['civitai_images', 'Most Civitai images stored: images, its tooltip Civitai images; none without',
     [[S_D, ['10 images', '10 Civitai images']], [S_F, ['1 image', '1 Civitai image']], [S_A, null]]]]) {
    sortTo(id);
    check(`    shown: ${label}`, says.map(([r]) => valueOf(r)), says.map(([, v]) => v));
}
check('    the value comes after the grey line, and only on a row that has one', [
    rowOf(S_D.name)?.querySelector('.mm-pick-sub + .mm-pick-value') !== null, Boolean(rowOf(S_A.name)?.querySelector('.mm-pick-value'))],
    [true, false]);
pickTab('suggested');
check('    and in Suggested too, though its order is its own', valueOf(S_D), ['10 images', '10 Civitai images']);
pickTab('all');
sortTo('name');
check('    back to Name: no row says a value', modal()?.querySelectorAll('.mm-pick-value').length, 0);
sortTo('size');
pickTab('xl');
check('    Largest first in a family\'s tab: each part on its own', shownNames(), names(S_F, S_D, S_C, S_A, S_B));
pickTab('suggested');
check('    and Suggested still closest first', shownNames(), names(S_A, S_D));
sortTo('generated');
close();
// Your generations off: the server counts none of your images, and says so.
list = { ...list, generations: false, checkpoints: list.checkpoints.map((c) => ({ ...c, generated: null })) };
await showImageResources(image(8003), null, { send: stopped() });
await waitFor('the list', () => rows().length);
pickTab('all');
check('    Your generations off: Most generated by you not offered; kept, it shows Name, and stays kept',
      [offered(), sortBox()?.value, shownNames(), localStorage.getItem('mm-pick-sort')],
      [ORDERS.filter((o) => o !== 'Most generated by you'), 'name', names(S_A, S_B, S_E, S_D, S_C, S_F), 'generated']);
close();
list = { ...list, generations: true };
localStorage.setItem('mm-pick-sort', 'base');
await showImageResources(image(8003), null, { send: stopped() });
await waitFor('the list', () => rows().length);
pickTab('all');
check('    kept: a dialog opened again opens on it', [sortBox()?.value, shownNames()],
      ['base', names(S_D, S_F, S_B, S_E, S_A, S_C)]);
close();
localStorage.setItem('mm-pick-sort', 'an-order-not-offered');
await showImageResources(image(8003), null, { send: stopped() });
await waitFor('the list', () => rows().length);
pickTab('all');
check('    an order the box does not offer: Name shown, and still kept for when it is',
      [sortBox()?.value, shownNames(), localStorage.getItem('mm-pick-sort')],
      ['name', names(S_A, S_B, S_E, S_D, S_C, S_F), 'an-order-not-offered']);
close();
// A browser that keeps nothing - its storage full, or refused: the order chosen still holds in this page.
const setItem = localStorage.setItem;
localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
await showImageResources(image(8003), null, { send: stopped() });
await waitFor('the list', () => rows().length);
pickTab('all');
sortTo('file');
check('    the browser keeping nothing: the order chosen still orders the rows, and the box says it',
      [sortBox()?.value, shownNames()], ['file', names(S_F, S_B, S_D, S_E, S_C, S_A)]);
close();
await showImageResources(image(8003), null, { send: stopped() });
await waitFor('the list', () => rows().length);
pickTab('all');
check('    and in this page, the next dialog opens on it', [sortBox()?.value, shownNames()],
      ['file', names(S_F, S_B, S_D, S_E, S_C, S_A)]);
close();
localStorage.setItem = setItem;
localStorage.removeItem('mm-pick-sort');
list = savedList;

done();
