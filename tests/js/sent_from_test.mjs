// Which image a tab's prompt was sent from (#108, shared/sent_from.mjs): noted
// once a Send, or a task's Load to UI, has filled the tab; handed to a press of
// Generate or Queue while something of the text in the prompt box is still
// there; let go once a change leaves nothing of it.
//
// linkedom has no beforeinput and no selection: `edit` does what a browser
// does for one. The real keys were run in headless Edge.
import { readFileSync } from 'node:fs';
import { ROOT, checker, mountTab, sendLoaders, startTab, sharedModule } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
const { check, waitFor, done } = checker();
document.body.insertAdjacentHTML('beforeend', ['txt2img', 'img2img'].map((tab) => `
    <div id="${tab}_prompt"><textarea></textarea></div><div id="${tab}_neg_prompt"><textarea></textarea></div>`).join(''));
let plan = {}, answer = { pasted: true }, canvas = { source: true };
globalThis.fetch = async (url) => ({ ok: true, json: async () => (String(url).includes('/send/plan')
    ? { success: true, ...plan } : { success: true, versions: {}, hashes: {}, models: [] }) });
let filled = 'a lighthouse, night sky';
sendLoaders(document, { sourceText: () => filled, answer: () => answer, canvasAnswer: () => canvas,
    onAsk: (tab, request) => { if (request.source?.kind === 'task') boxOf(tab).value = filled; } });
await startTab('modelManager');
const { noteSent, sentFrom } = await sharedModule('sent_from.mjs');
const { loadTask, sendGalleryImage, sendInfotext, whenSendSettled } = await sharedModule('send.mjs');

const boxOf = (tab) => document.querySelector(`#${tab}_prompt textarea`);
const box = boxOf('txt2img');
const fire = (type, props) => box.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true }), props));
/** One change of the box as a browser makes it: `from` to `to` replaced by `text`. */
function edit(from, to, text, inputType = 'insertText') {
    Object.assign(box, { selectionStart: from, selectionEnd: to });
    fire('beforeinput', { inputType });
    box.value = box.value.slice(0, from) + text + box.value.slice(to);
    fire('input', { inputType });
}
const all = (text, how) => edit(0, box.value.length, text, how);
// Backspace: nothing is selected, and the letter before the caret goes.
const backspace = () => {
    Object.assign(box, { selectionStart: box.value.length, selectionEnd: box.value.length });
    fire('beforeinput', { inputType: 'deleteContentBackward' });
    box.value = box.value.slice(0, -1);
    fire('input', { inputType: 'deleteContentBackward' });
};
/** An extension, or a chip: the value set, and an event of the script's own. */
const script = (text) => { box.value = text; fire('input'); };
/** Undo: the browser's own, whatever is selected. */
const undo = (text, from = 0, to = 0) => {
    Object.assign(box, { selectionStart: from, selectionEnd: to });
    fire('beforeinput', { inputType: 'historyUndo' });
    box.value = text;
    fire('input', { inputType: 'historyUndo' });
};
const SENT = 'a lighthouse, night sky, <lora:foggy:0.8>';
/** Gradio's own answer: the value set, and no event. */
const silent = (text) => { box.value = text; };
const FROM = { sent_from: 'civitai_image', sent_image_id: 4101 };
/** What a press is handed, as the buttons' page code asks for it. */
const pressed = (tab = 'txt2img') => {
    const sent = { tab };
    window.dispatchEvent(Object.assign(new window.Event('mm-sent-from'), { detail: sent }));
    return sent.note;
};
const named = () => Boolean(pressed());
const sent = (text = 'a lighthouse, night sky, <lora:foggy:0.8>') => { silent(text); noteSent('txt2img', FROM); };

check('nothing sent: a press is handed nothing', pressed(), '');
sent();
check('sent: a press is handed the image, whole', JSON.parse(pressed() || 'null'), FROM);
check('    and so is the next', named(), true);
check('    img2img, where nothing was sent: nothing', pressed('img2img'), '');

const KEPT = {
    'words added': () => edit(box.value.length, box.value.length, ', a boat'),
    'a word retyped': () => edit(2, 12, 'windmill'),
    'every word but one changed, one after another': () => { edit(2, 12, 'windmill'); edit(12, 21, 'red dawn'); },
    'its LoRA tag taken out by a chip': () => script('a lighthouse, night sky'),
    'an extension finishing a word': () => script(`${box.value}, sto`),
    'a style added by its button': () => silent(`${box.value}, oil painting`),
    'all replaced, and undone': () => { all('x'); undo(SENT); },
    'changed, all replaced, and undone twice': () => { edit(41, 41, ' sky'); all('a door'); undo(`${SENT} sky`); undo(SENT, 0, 45); },
    'changed, all replaced, and undone once': () => { edit(2, 12, 'windmill'); all('x'); undo('a windmill, night sky, <lora:foggy:0.8>'); },
    'a word changed, all selected, and undone': () => { edit(2, 12, 'windmill'); undo(SENT, 0, 39); },
    'two words changed, all selected, and one undone': () => { edit(2, 12, 'windmill'); edit(12, 17, 'red'); undo('a windmill, night sky, <lora:foggy:0.8>', 0, 37); },
    'emptied letter by letter, and undone': () => { while (box.value) backspace(); undo(SENT); },
    'let go, and the same prompt sent again by PNG Info': () => { all('x'); silent(SENT); },
    'a style after a prompt of one word, inside another word first': () => { sent('cat'); silent('bobcat, cat, oil painting'); },
    'a style around the prompt': () => silent(`oil painting of ${SENT}, detailed`),
    'a style, the prompt\'s ends trimmed': () => { edit(41, 41, ', '); silent(`${SENT},, oil painting`); },
    'a weight put around a word by Ctrl+Up': () => script('a (lighthouse:1.1), night sky, <lora:foggy:0.8>'),
    'all replaced, and undone by a script': () => { all('x'); script('a lighthouse, night sky, <lora:foggy:0.8>'); },
    'cut, and pasted back as it was': () => { all('', 'deleteByCut'); edit(0, 0, 'a lighthouse, night sky, <lora:foggy:0.8>', 'insertFromPaste'); },
};
for (const [what, run] of Object.entries(KEPT)) { sent(); run(); check(`kept: ${what}`, named(), true); }
const GONE = {
    'all replaced by typing': () => all('a'),
    'all deleted, then another prompt': () => { all('', 'deleteContentForward'); edit(0, 0, 'a red door'); },
    'taken out letter by letter, then another prompt with the same first letter': () => { while (box.value) backspace(); edit(0, 0, 'a'); edit(1, 1, ' red door'); },
    'all but its LoRA tag replaced': () => edit(0, 23, 'a red door'),
    'all but a comma replaced': () => { sent('two pears, '); edit(0, 9, 'a red door'); },
    'cut, and pasted back changed': () => { all('', 'deleteByCut'); edit(0, 0, 'a lighthouse, red sky', 'insertFromPaste'); },
    'emptied by a script': () => script(''),
    'every word replaced, one at a time': () => { edit(0, 12, 'the windmill'); edit(14, 19, 'red'); edit(18, 21, 'dawn'); },
    'the new prompt typed after it, then the old deleted': () => { edit(41, 41, ' red door'); edit(0, 41, '', 'deleteContentBackward'); },
    'the new prompt pasted before it, then the old deleted': () => { edit(0, 0, 'red door, ', 'insertFromPaste'); edit(10, 51, '', 'deleteContentBackward'); },
    'a style before it, then the old deleted': () => { silent(`oil painting of ${SENT}`); edit(16, 57, '', 'deleteContentBackward'); },
    'a whole prompt written by an extension that says so': () => script('portrait of a knight, castle hall'),
    'an input method rewriting all it had composed': () => { Object.assign(box, { selectionStart: 41, selectionEnd: 41 }); fire('beforeinput', { inputType: 'insertCompositionText' }); box.value = 'portrait of a knight in a castle hall, banners, candles'; fire('input', { inputType: 'insertCompositionText' }); },
    'the text of before the Send, by Neo\'s own undo': () => { edit(41, 41, ' sky'); script('my own dog'); },
    'all but a weight replaced': () => { sent('(two pears:1.2)'); edit(1, 10, 'door'); },
    'another prompt written by PNG Info': () => silent('portrait of a knight'),
    'another prompt with the image\'s only word inside a longer one': () => { sent('cat'); silent('a caterpillar on a leaf, bobcat'); },
    'another prompt written by PNG Info, then a letter typed': () => { silent('portrait of a knight'); edit(20, 20, 's'); },
    'Forge\'s clear button, then another prompt': () => { silent(''); edit(0, 0, 'a red door'); },
};
for (const [what, run] of Object.entries(GONE)) { sent(); run(); check(`let go: ${what}`, named(), false); }
sent();
all('a red door');
sent(); silent('masterpiece'); check('let go for good by another picture\'s prompt', named(), false);
sent();
all('a red door');
check('let go, and the first text typed again later, a letter at a time: brought back', (() => {
    while (box.value) backspace();
    edit(0, 0, 'a lighthouse, night sky, <lora:foggy:0.8>');
    return named();
})(), true);
sent();
Object.assign(box, { selectionStart: 0, selectionEnd: box.value.length });
fire('beforeinput', { inputType: 'insertText' });            // a change the browser then did not make
script(`${box.value}, a boat`);
check('kept: a change about to replace all, dropped, and a script\'s own after it', named(), true);
sent('');
edit(0, 0, 'a red door');
check('an image with no prompt: kept as one is typed', named(), true);
edit(10, 10, ', blue');
check('    and as more of it is', named(), true);
all('a boat');
check('    and let go once that is replaced', named(), false);
sent('');
script('<lora:foggy:0.8>');
edit(16, 16, ', a cat');
check('    a chip pressed first, then a prompt typed: kept', named(), true);
sent('<lora:foggy:0.8>');
edit(16, 16, ', a cat');
check('    a prompt of one LoRA tag, then words: kept', named(), true);
sent('');
silent('portrait of a knight');
check('    another picture\'s prompt written into the empty box: let go', named(), false);
// Forge's own Send to img2img, under the gallery: txt2img's prompt written into img2img's box.
const other = boxOf('img2img');
sent();
other.value = SENT;
check('Forge\'s own Send to img2img: the image comes along', JSON.parse(pressed('img2img') || 'null'), FROM);
other.value = 'a door';
check('    and goes with another prompt there, txt2img\'s kept', [pressed('img2img'), named()], ['', true]);
all('a red door');
other.value = 'a red door';
check('    a prompt that is no image\'s brings none', pressed('img2img'), '');
other.value = '';
pressed('img2img');
sent();
document.querySelector('#txt2img_prompt').innerHTML = '<textarea></textarea>';
document.querySelector('#txt2img_prompt textarea').value = 'a lighthouse, night sky, <lora:foggy:0.8>';
check('kept: the box drawn anew by Gradio with the same text', named(), true);

// The box Gradio drew anew above: the one every later write is to.
const box2 = () => boxOf('txt2img');

// ---------------------------------------------------- the buttons' page code
// As scheduler/capture.py hands it to Gradio, its places filled as it fills them.
const python = readFileSync(`${ROOT}/model_manager/scheduler/capture.py`, 'utf8');
const written = (name, ...values) => python.match(new RegExp(`${name} = \"\"\"([\\s\\S]*?)\"\"\"`))[1].replace(/%[sd]/g, () => values.shift());
globalThis.CustomEvent ??= window.CustomEvent;
// Forge stores the run's id a moment after the click: here at the third look.
let looks = 0;
globalThis.localStorage = { getItem: () => (looks += 1) > 2 ? 'task(new)' : 'task(old)' };
const press = async (name, at, ...more) => {
    const code = (0, eval)(written(name, written('_ASK_SENT_FROM', 'txt2img', at), ...more));
    return (await code('', 'a prompt', ...Array(at).fill(''))).at(-at);
};
noteSent('txt2img', FROM);
for (const [button, ...how] of [['Generate', '_READ_RUN_ID', 1, 'txt2img'], ['Queue', '_READ_SENT_FROM', 1], ['Queue for N checkpoints', '_READ_SEVERAL', 2]]) {
    check(`${button}'s own page code is handed the image`, JSON.parse(await press(...how) || 'null'), FROM);
}
looks = 0;
box2().value = 'a lighthouse, night sky';
noteSent('txt2img', FROM);
const pressing = press('_READ_RUN_ID', 1, 'txt2img');
box2().value = 'a red door';
check('Generate asks as it is pressed: a prompt written while it waits for the run is the next press\'s',
      [JSON.parse(await pressing || 'null'), pressed()], [FROM, '']);

// ---------------------------------------------------------------- the Sends
const IMAGE = { id: 4101, url: 'https://example.invalid/1.jpeg', meta: { prompt: 'a lighthouse, night sky' } };
const OTHER = { sent_from: 'civitai_image', sent_image_id: 4102 };
plan = { checkpoint: null, preset: null };
const send = async (into = null) => {
    await sendGalleryImage({ img: IMAGE, model: { id: 3 }, version: { id: 7 }, into });
    return whenSendSettled();
};
noteSent('txt2img', null);
answer = { pasted: true, sent_from: FROM };
await send();
check('a Send that pasted: noted as the loader names it', JSON.parse(pressed() || 'null'), FROM);
answer = { error: 'no', sent_from: OTHER };
await send();
check('a Send that failed: the one before it kept', JSON.parse(pressed() || 'null'), FROM);
answer = { pasted: true, sent_from: OTHER };
await send();
check('a second image, the same prompt: the second', JSON.parse(pressed() || 'null'), OTHER);
// Forge's paste not found: its own button pastes, and the image is the loader's all the same.
document.body.insertAdjacentHTML('beforeend', '<div id="txt2img_tools"><button id="paste"></button></div>');
document.querySelector('#txt2img_tools #paste').addEventListener('click', () => { box2().value = box2().value.split('\n')[0]; });
answer = { no_paste: true, text: 'a lighthouse, night sky\nSteps: 20', sent_from: FROM };
await send();
check('pasted by Forge\'s own button: noted', JSON.parse(pressed() || 'null'), FROM);
const OURS = { sent_from: 'generation_image', sent_image_id: 11 };
answer = { replayed: true, sent_from: OURS };
await sendInfotext({ infotext: 'a lighthouse\nSteps: 20', mode: 'txt2img', meta: {}, generationId: 1, imageId: 11 });
await whenSendSettled();
check('one of your images, its kept press set back: noted', JSON.parse(pressed() || 'null'), OURS);
plan = { mode: 'txt2img', checkpoints: [] };
answer = { task: 5, sent_from: FROM };
await loadTask(5);
check('a task loaded: its image', JSON.parse(pressed() || 'null'), FROM);
answer = { task: 6, sent_from: null };
await loadTask(6);
check('a task that names none, the same prompt: none', pressed(), '');
plan = { checkpoint: null, preset: null };
const picture = { mode: 1 };
answer = { mode: 1, sent_from: FROM };
canvas = { error: 'Civitai did not answer' };
noteSent('img2img', null);
await send(picture);
check('into img2img, nothing to paste and no picture in: not noted', pressed('img2img'), '');
canvas = { source: true };
await send(picture);
check('    the picture in: noted, for img2img alone', [JSON.parse(pressed('img2img') || 'null'), pressed()], [FROM, '']);
done();
