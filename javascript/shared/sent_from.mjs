/**
 * Which image a tab's prompt was sent from (#108), for the presses that follow.
 *
 * A Send notes it once the tab is filled (noteSent); a press asks for it by
 * the page's `mm-sent-from` event. It is kept while any of the text the Send put in the
 * prompt box is still there, and let go with the last of it, however it went:
 * all at once, or a word at a time. Which part that is, is followed through
 * each change of the box (`kept`). What is only a LoRA tag, a weight, a space
 * or a comma is no text. The very text back - undone, pasted, sent by PNG Info
 * - is that image's again.
 */

const TABS = ['txt2img', 'img2img'];
const WORD = /[\p{L}\p{N}]/u;
// A tag, or a weight before its bracket, as so many spaces: every place stays where it was.
const bare = (text) => text.replace(/<\w+:[^>]+>|:\s*[\d.]+(?=\s*[)\]])/g, (part) => ' '.repeat(part.length));
const says = (text) => WORD.test(text) && WORD.test(bare(text));

// Per tab: the image, and whether the prompt is still its; the text the Send
// put in, and whether it had words; the box's text when last seen; the parts of that which are the
// Send's, [from, to) each; and the text and parts just before it was let go.
const blank = () => ({ from: null, live: false, sent: '', worded: false, text: '', kept: [], before: null });
const notes = Object.fromEntries(TABS.map((tab) => [tab, blank()]));
// What the change about to be made takes out of the box, where its event says.
let taken = null;

const boxOf = (tab) => gradioApp().querySelector(`#${tab}_prompt textarea`);
const tabOf = (box) => TABS.find((tab) => box?.closest?.(`#${tab}_prompt`));

/** A Send filled `tab` from this image, or a task that names none did: null. */
export function noteSent(tab, from) {
    const text = boxOf(tab)?.value ?? '';
    notes[tab] = { ...blank(), from: from || null, live: Boolean(from), sent: text, worded: says(text), text, kept: [[0, text.length]] };
}

const holds = (text, kept) => {
    const words = bare(text);
    return kept.some(([from, to]) => WORD.test(words.slice(from, to)));
};

/** The one part two texts differ in: where it starts, how much went, how much came. */
function difference(was, now) {
    const most = Math.min(was.length, now.length);
    let head = 0, tail = 0;
    while (head < most && was[head] === now[head]) head++;
    while (tail < most - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
    return { at: head, out: was.length - head - tail };
}

/** Where `text` holds `part` whole, no word of it running on into another, or -1. */
function placeOf(text, part) {
    const runsOn = (a, b) => WORD.test(a || '') && WORD.test(b || '');
    for (let at = part ? text.indexOf(part) : -1; at >= 0; at = text.indexOf(part, at + 1)) {
        if (!runsOn(text[at - 1], part[0]) && !runsOn(part.at(-1), text[at + part.length])) return at;
    }
    return -1;
}

/** The box now holds `now`, which may be the very text of before. */
function comesBack(note, now) {
    note.text = now;
    if (!note.from) return;
    if (note.worded && now === note.sent) Object.assign(note, { live: true, kept: [[0, now.length]], before: null });
    else if (now === note.before?.text) Object.assign(note, { live: true, kept: note.before.kept, before: null });
}

/** A change of the box: `out` letters at `at` gone, others in their place. */
function changed(note, now, { at, out }) {
    if (!note.live) return comesBack(note, now);
    const was = note.text, before = note.kept, shift = now.length - was.length;
    note.text = now;
    note.kept = before.flatMap(([from, to]) => [[from, Math.min(to, at)], [Math.max(from, at + out) + shift, to + shift]])
        .filter(([from, to]) => to > from);
    // An image with no prompt has nothing to lose until one is typed, which is then its own.
    const had = note.worded || says(was);
    if (had && !holds(now, note.kept)) {
        // Taken letter by letter, the text before is one letter, which the next prompt may start with.
        Object.assign(note, { live: false, kept: [], before: out > 1 ? { text: was, kept: before } : null });
        comesBack(note, now);
    } else if (!note.worded) note.kept.push([at, at + out + shift]);
}

/**
 * A text written with no event: Gradio's own answers - Forge's paste, PNG
 * Info, its clear button, Styles. Seen at the next key or press. Styles adds
 * around the text, its ends trimmed; any other is a new one - or the other
 * tab's, sent on by the buttons under Forge's gallery, whose image comes along.
 */
function seeSilentWrite(tab, box) {
    const note = notes[tab], now = box.value;
    if (now === note.text) return;
    const other = notes[TABS.find((name) => name !== tab)];
    if (other.live && now === other.text && says(now)) {
        notes[tab] = { ...other, kept: [...other.kept] };
        return;
    }
    const inner = note.text.trim(), at = placeOf(now, inner);
    if (!note.live || at < 0) {
        Object.assign(note, { live: false, kept: [], before: null });
        comesBack(note, now);
        return;
    }
    const shift = at - note.text.indexOf(inner);
    note.kept = note.kept.map(([from, to]) => [Math.max(from + shift, at), Math.min(to + shift, at + inner.length)])
        .filter(([from, to]) => to > from);
    note.text = now;
}

function beforeInput(event) {
    const tab = tabOf(event.target);
    if (!tab) return;
    seeSilentWrite(tab, event.target);
    const { selectionStart: from, selectionEnd: to } = event.target;
    // Undo takes out what it once put in, whatever is selected; and nothing
    // selected, a deletion does not say how far it goes.
    const known = to > from ? !/^history/.test(event.inputType) : /^insert/.test(event.inputType);
    taken = known ? { at: from, out: to - from } : null;
}

function afterInput(event) {
    const tab = tabOf(event.target);
    if (!tab) return;
    const note = notes[tab], was = note.text, now = event.target.value;
    // A script's own event has no inputType, and follows no beforeinput. What
    // was announced is checked against what came: an input method can differ.
    let change = event.inputType ? taken : null;
    taken = null;
    if (change && !(now.length >= was.length - change.out && now.startsWith(was.slice(0, change.at))
                    && now.endsWith(was.slice(change.at + change.out)))) change = null;
    changed(note, now, change || difference(was, now));
}

/** The image a press in `tab` was sent from, or null. */
export function sentFrom(tab) {
    const box = notes[tab] && boxOf(tab);
    if (!box) return null;
    seeSilentWrite(tab, box);
    return notes[tab].live ? notes[tab].from : null;
}

export function start(scope) {
    // On the document's way down: Gradio may draw the prompt's box anew, and
    // an extension's listener on it writes the box again in the same event.
    scope.listen(document, 'beforeinput', beforeInput, true);
    scope.listen(document, 'input', afterInput, true);
    scope.listen(window, 'mm-sent-from', ({ detail }) => {
        const from = sentFrom(detail.tab);
        detail.note = from ? JSON.stringify(from) : '';
    });
}
