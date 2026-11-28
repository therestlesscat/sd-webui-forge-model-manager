// The Generations tab's parts after a tile is taken off (#361). The tab
// loads a level a part at a time, each picked by its place in the level's
// order; a rating the NSFW switch now hides, or a Delete, takes a tile off
// and moves every later one up a place on the server. So each part says how
// many tiles the page took off since the level's first (`removed`), and a
// rating or a Delete is never out while a part is: it waits for a part on
// its way, and the next part waits for it. Back to a level puts its count
// back; a reload starts it again. And an answer finds its tile by what it is,
// not by the place it was pressed at: an answer before it may have taken a
// tile off; a level above is asked again on Back from the moment a change
// inside is pressed. The server's side: generations_expand_test.py.
import { act, call, checker, mountTab, press, startTab, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_generations.py');
const { check, waitFor, done } = checker();

const img = (id, generation, level = 1) => ({
    id, generation_id: generation, width: 832, height: 1216, meta: { prompt: `prompt ${id}` },
    infotext: `prompt ${id}`, url: `/model-manager/generations/images/${id}/file`, exists: true,
    mm_level: level, user_level: null, prompt_level: level,
});
const batch = (id, images) => ({ kind: 'generation', generation: { id, mode: 'txt2img', image_count: images.length },
                                 matching_count: images.length, images: images.map((i) => img(i, id)) });
// Three parts: batches of two and of one image.
const PARTS = { 1: [batch(9, [91, 92]), batch(8, [81]), batch(7, [71])],
                2: [batch(6, [61, 62]), batch(5, [51]), batch(4, [41])],
                3: [batch(3, [31])] };
// A level with tasks (#401) beside batches, for the answers-in-turn checks: one part.
const task = (id, generations) => ({ ...batch(generations[0], [generations[0] * 10]), kind: 'task',
                                     task: { id, checkpoints: 2, generations, images: 2 } });
// Its last batch shows four images, three of them its previews.
const MIXED = [batch(9, [91, 92]), task(1, [11, 12]), batch(8, [81]), task(2, [13, 14]),
               { ...batch(6, [61, 62, 63]), matching_count: 4 }];
let mixed = false;
let mixedMore = false;       // the mixed level in two parts, its second empty
let grouped = false;         // the mixed level inside a group: Group by Size, one group
let deleteMissing = false;   // a Delete of several answers one generation it could not delete
const GROUP = { kind: 'group', generation: MIXED[0].generation, matching_count: 9, images: [img(91, 9)],
                group: { id: 'g', value: '832×1216', latest: '2026-09-28', generations: 5 } };
// A batch by its id: the mixed level's first while it is shown - two hold a batch 6.
const anyBatch = (id) => (mixed ? [...MIXED, ...Object.values(PARTS).flat()] : [...Object.values(PARTS).flat(), ...MIXED])
    .find((t) => t.kind === 'generation' && t.generation.id === id);
const STATE = { total: 8, filtered: 8, hidden_nsfw: 0, nsfw_count: 0, nsfw_images: 'safe', stored_generations: 7 };

const browses = [];
const posts = [];
const held = {};             // a part's answer held until let go: held[page] = resolve
let rateHolds = null;        // while a list, each rating's answer waits to be let go, in turn
let deleteHolds = null;      // the same for a Delete
const holding = new Set();
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, json: async () => body });
    if (href.includes('/generations/browse')) {
        const params = new URL(href, 'http://webui').searchParams;
        browses.push(params);
        if (params.get('generation')) {
            const inside = structuredClone(anyBatch(Number(params.get('generation'))));
            return reply({ success: true, more: false, state: STATE, scope: { count: 2 },
                           tiles: inside.images.map((i) => ({ kind: 'image', generation: inside.generation,
                                                              matching_count: 1, images: [i] })) });
        }
        const page = Number(params.get('page'));
        if (mixed && grouped && params.get('group') && !params.get('in_group')) {
            return reply({ success: true, tiles: [structuredClone(GROUP)], more: false, state: STATE, scope: { count: 9 } });
        }
        if (mixed) {
            if (holding.has(page)) await new Promise((resolve) => { held[page] = resolve; });
            return reply({ success: true, tiles: page === 1 ? structuredClone(MIXED) : [], more: mixedMore && page === 1,
                           state: STATE, scope: { count: 8 } });
        }
        if (holding.has(page)) await new Promise((resolve) => { held[page] = resolve; });
        // Fresh copies, as a server sends: the page changes the tiles it holds.
        return reply({ success: true, tiles: structuredClone(PARTS[page] || []), more: page < 3, state: STATE,
                       scope: { count: 8 } });
    }
    if (href.includes('/generations/rate')) {
        const body = new URLSearchParams(String(init.body));
        posts.push(['rate', body.get('image_id') || `g${body.get('generation')}`]);
        if (rateHolds) await new Promise((resolve) => rateHolds.push(resolve));
        const level = Number(body.get('level'));
        // A task's runs (#401): the level's tiles of them now, none where hidden.
        if (body.get('generations')) {
            const drawn = MIXED.find((t) => t.kind === 'task' && t.task.generations.join(',') === body.get('generations'));
            return reply({ success: true, tiles: level <= 2 ? [structuredClone(drawn)] : [], state: STATE,
                           scope: { count: 8 } });
        }
        // A batch, as the server answers it (#239): its tile as the level now draws it, none where it is hidden.
        if (body.get('generation')) {
            const drawn = anyBatch(Number(body.get('generation')));
            return reply({ success: true, tile: level <= 2 ? structuredClone(drawn) : null, state: STATE,
                           scope: { count: 8 } });
        }
        return reply({ success: true, image: { ...img(Number(body.get('image_id')), 0, level), user_level: level },
                       visible: level <= 2 });
    }
    if (href.includes('/delete')) {
        posts.push(['delete', href]);
        if (deleteHolds) await new Promise((resolve) => deleteHolds.push(resolve));
        return reply({ success: true, images: 2, deleted_files: 2, failed: [], missing: deleteMissing ? [12] : [] });
    }
    if (href.includes('/model-manager/ui-options')) {
        return reply({ success: true, gallery_hide_nsfw: true, generations_delete_files: true });
    }
    return reply({ success: true });
};

const tileEls = () => [...document.querySelectorAll('#gen_grid .gen-tile')];
// The parts asked: not a level opened, nor the banner's totals read again after a change (refreshTotals), which
// asks part 1 for its counts alone and sends no count.
const parts = (from) => browses.slice(from).filter((b) => !b.get('generation') && b.get('removed') !== null)
    .map((b) => [b.get('page'), b.get('removed')]);
const let_go = (page) => { holding.delete(page); held[page]?.(); delete held[page]; };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

holding.add(2);
await startTab('generations');
document.dispatchEvent(new window.Event('DOMContentLoaded'));
await waitFor('the first part, the second asked', () => tileEls().length === 3 && parts(0).some(([p]) => p === '2'));

// ------------------------------------------------------------- a rating
try {
tick('generations.rating', true);
holding.add(3);
const chip = (index, name) => [...(tileEls()[index]?.querySelectorAll('.mm-rate-chip') || [])]
    .find((el) => el.textContent.trim() === name);
press(chip(1, 'XXX'));
await pause(120);
check('a rating pressed while a part is on its way waits for it', posts.length, 0);
let_go(2);
await waitFor('rated away, the third part asked', () => posts.length === 1 && parts(0).some(([p]) => p === '3'));
check('the parts asked after a tile is taken off say so; those before, none',
      parts(0), [['1', '0'], ['2', '0'], ['3', '1']]);

// Back to a level puts its count back: open the batch, come back, the next part says 1 still.
act('generations.open', { tile: 0 });
await waitFor('the batch', () => browses.some((b) => b.get('generation') === '9') && tileEls().length === 2);
check('a level opened starts from nothing taken off', browses.at(-1)?.get('removed'), '0');
await act('generations.back');
await waitFor('the level again', () => tileEls().length === 5);
const before = browses.length;
call('generations.loadMore');
await waitFor('the third part asked again', () => browses.length > before);
check('Back: the level\'s count put back, the next part asked with it', parts(before), [['3', '1']]);
let_go(3);
await waitFor('the third part', () => tileEls().length === 6);
// A rating inside a batch marks the level above changed: Back asks it again
// as far as it was loaded, from nothing taken off.
act('generations.open', { tile: 0 });
await waitFor('the batch again', () => tileEls().length === 2 && browses.at(-1)?.get('generation') === '9');
const ratedInside = posts.length;
press(chip(0, 'PG-13'));
await waitFor('rated inside, drawn', () => posts.length > ratedInside && chip(0, 'PG-13')?.classList.contains('mm-rate-mine'));
const again = browses.length;
await act('generations.back');
await waitFor('the level asked again', () => parts(again).length === 3);
check('Back to a level changed inside: asked again from its first part, nothing taken off',
      parts(again), [['1', '0'], ['2', '0'], ['3', '0']]);
tick('generations.rating', false);
} catch (error) {
    check('a rating: its wait, the count, Back', String(error), null);
}

// ------------------------------------------------------------- Select's Delete
// Two tiles deleted at once count two; asked while a part is out, the Delete waits for it.
try {
holding.add(2);
const fresh = browses.length;
act('generations.refresh');
await waitFor('the first part again, the second asked', () => tileEls().length === 3
    && parts(fresh).some(([p]) => p === '2'));
holding.add(3);
tick('generations.selecting', true);
const picks = () => [...document.querySelectorAll('#gen_grid [data-gen-pick]')];
for (const i of [1, 2]) {
    const box = picks()[i];
    box.checked = true;
    box.dispatchEvent(new window.Event('click', { bubbles: true }));
}
const bar = document.getElementById('gen_select_bar');
press([...bar.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Delete...'));
await waitFor('the question', () => document.querySelector('dialog.mm-question[open]'));
const deletesBefore = posts.filter(([kind]) => kind === 'delete').length;
document.querySelector('dialog.mm-question[open] [data-value="true"]')
    .dispatchEvent(new window.Event('click', { bubbles: true }));
await pause(120);
check('Delete pressed while a part is on its way waits for it',
      posts.filter(([kind]) => kind === 'delete').length, deletesBefore);
let_go(2);
await waitFor('deleted, the third part asked', () => posts.filter(([kind]) => kind === 'delete').length > deletesBefore
    && parts(fresh).some(([p]) => p === '3'));
check('two tiles deleted at once: the next part says two',
      parts(fresh), [['1', '0'], ['2', '0'], ['3', '2']]);
let_go(3);
} catch (error) {
    check('Select\'s Delete: its wait and its count', String(error), null);
}

// ------------------------------------------------------------- answers in turn
try {
const fresh = browses.length;
tick('generations.selecting', false);
act('generations.refresh');
await waitFor('the level again, whole', () => parts(fresh).length === 3 && tileEls().length === 7);
tick('generations.rating', true);
const chip = (index, name) => [...(tileEls()[index]?.querySelectorAll('.mm-rate-chip') || [])]
    .find((el) => el.textContent.trim() === name);
const shown = () => tileEls().map((el) => el.getAttribute('data-generation'));
const before = shown();
rateHolds = [];
press(chip(1, 'XXX'));
press(chip(3, 'XXX'));
await waitFor('both asked', () => rateHolds.length === 2);
rateHolds.shift()();
await waitFor('the first answered', () => tileEls().length === 6);
rateHolds.shift()();
await waitFor('the second answered', () => tileEls().length === 5);
check('two ratings out at once - an image\'s, then a batch\'s: each answer takes its own tile off, the others stay',
      shown(), before.filter((id, i) => i !== 1 && i !== 3));
// Back pressed while a rating inside a batch is still out: the level above is asked again all the same.
act('generations.open', { tile: 0 });
await waitFor('the batch', () => tileEls().length === 2 && browses.at(-1)?.get('generation') === '9');
press(chip(0, 'PG-13'));
await waitFor('asked inside', () => rateHolds.length === 1);
const back = browses.length;
// The end in sight only until a part is asked: the answer's own look for the
// next part loads one, and the level is loaded as far as it had been - three
// parts - by Back's reload, not by the end coming near.
const sentinel = document.getElementById('gen_sentinel');
const keptRect = sentinel.getBoundingClientRect;
sentinel.getBoundingClientRect = () => ({ top: parts(back).length ? 1e9 : 0 });
const backing = act('generations.back');
await pause(120);
check('while the rating is out, Back waits for it: Loading..., no part asked',
      [document.getElementById('gen_status')?.textContent, browses.length], ['Loading...', back]);
rateHolds.shift()();
rateHolds = null;
await backing;
await waitFor('the level after the answer', () => parts(back).length >= 3);
sentinel.getBoundingClientRect = keptRect;
check('Back while a rating inside is out: the level above asked again, as far as it had been loaded',
      parts(back), [['1', '0'], ['2', '0'], ['3', '0']]);
tick('generations.rating', false);

// Each kind of tile, its answer after one that took a tile before it off:
// on a level of batches, tasks and images, two at a time, let go in turn.
mixed = true;
const level = async () => {
    const asked = browses.length;
    act('generations.refresh');
    await waitFor('the level', () => browses.length > asked && tileEls().length === 5);
};
const twoAtOnce = async (holds, first, second, press2) => {
    const was = shown();
    press2(first);
    await waitFor('the first asked', () => holds().length === 1);
    press2(second);
    await waitFor('the second asked', () => holds().length === 2);
    holds().shift()();
    await waitFor('the first answered', () => tileEls().length === 4);
    holds().shift()();
    await waitFor('the second answered', () => tileEls().length === 3);
    return [was, shown()];
};
tick('generations.rating', true);
rateHolds = [];
await level();
let [was, now] = await twoAtOnce(() => rateHolds, 0, 2, (i) => press(chip(i, 'XXX')));
check('a batch, then an image after it, rated away: each its own tile', now, was.filter((id, i) => i !== 0 && i !== 2));
await level();
[was, now] = await twoAtOnce(() => rateHolds, 1, 3, (i) => press(chip(i, 'XXX')));
check('a task, then a task after it, rated away: each its own tile', now, was.filter((id, i) => i !== 1 && i !== 3));
rateHolds = null;
tick('generations.rating', false);
const deleteOf = async (i) => {
    press(tileEls()[i].querySelector('[data-action="generations.delete"]'));
    await waitFor('its question', () => document.querySelector('dialog.mm-question[open]'));
    // Delete, the files left on disk: the stand-in deletes nothing either way.
    const question = document.querySelector('dialog.mm-question[open]');
    const files = question.querySelector('[data-tick]');
    if (files) files.checked = false;
    question.querySelector('[data-value="true"]').dispatchEvent(new window.Event('click', { bubbles: true }));
    await waitFor('the question closed', () => !document.querySelector('dialog.mm-question[open]'));
};
deleteHolds = [];
await level();
[was, now] = await twoAtOnce(() => deleteHolds, 0, 2, deleteOf);
check('a batch, then an image after it, deleted: each its own tile', now, was.filter((id, i) => i !== 0 && i !== 2));
await level();
[was, now] = await twoAtOnce(() => deleteHolds, 2, 4, deleteOf);
check('an image, then a batch after it, deleted: each its own tile', now, was.filter((id, i) => i !== 2 && i !== 4));
await level();
[was, now] = await twoAtOnce(() => deleteHolds, 1, 3, deleteOf);
check('a task, then a task after it, deleted: each its own tile', now, was.filter((id, i) => i !== 1 && i !== 3));
deleteHolds = null;
mixed = false;
} catch (error) {
    check('answers in turn, and Back while one is out', String(error), null);
}

// ------------------------------------------------------------- every kind, held
// On the level of batches, tasks and images: each kind's Delete waits for a
// part on its way; answers let go the other way round still find their own
// tiles; Back while any change inside is out asks the level above again, and
// a Delete cancelled at its question marks nothing; a level left by opening
// a tile while a change made there is out is asked again on Back; a batch's
// previews all rated away while it still shows images asks its level again,
// not counted as a tile taken off; Select's Delete takes off what it sent.
try {
mixed = true;
const chipAt = (index, name) => [...(tileEls()[index]?.querySelectorAll('.mm-rate-chip') || [])]
    .find((el) => el.textContent.trim() === name);
const generationsShown = () => tileEls().map((el) => el.getAttribute('data-generation'));
const imagesShown = () => tileEls().map((el) => el.innerHTML.match(/images\/(\d+)\//)?.[1]);
const question = async (answer) => {
    await waitFor('its question', () => document.querySelector('dialog.mm-question[open]'));
    const open = document.querySelector('dialog.mm-question[open]');
    const files = open.querySelector('[data-tick]');
    if (files) files.checked = false;
    open.querySelector(`[data-value="${answer}"]`).dispatchEvent(new window.Event('click', { bubbles: true }));
    await waitFor('the question closed', () => !document.querySelector('dialog.mm-question[open]'));
};
const deleteAt = async (i, answer = 'true') => {
    press(tileEls()[i].querySelector('[data-action="generations.delete"]'));
    await question(answer);
};
const fresh = async () => {
    const asked = browses.length;
    act('generations.refresh');
    await waitFor('the level', () => browses.length > asked && tileEls().length === 5);
};

// Each kind's Delete, pressed while a part is on its way, waits for it.
mixedMore = true;
for (const [what, i] of [['a batch', 0], ['a task', 1], ['an image', 2]]) {
    holding.add(2);
    const asked = browses.length;
    act('generations.refresh');
    await waitFor('the level, its second part asked', () => tileEls().length === 5
        && browses.slice(asked).some((b) => b.get('page') === '2'));
    const before = posts.length;
    await deleteAt(i);
    await pause(120);
    check(`${what}'s Delete pressed while a part is on its way waits for it`, posts.length, before);
    let_go(2);
    await waitFor('deleted', () => posts.length > before);
}
mixedMore = false;

// Answers let go the other way round: one rated away, one kept.
tick('generations.rating', true);
await fresh();
let was = generationsShown();
rateHolds = [];
press(chipAt(1, 'PG-13'));
press(chipAt(3, 'XXX'));
await waitFor('both asked', () => rateHolds.length === 2);
rateHolds.pop()();
await waitFor('the second answered', () => tileEls().length === 4);
rateHolds.pop()();
await pause(120);
check('two tasks, answered the other way round: the second taken off, the first kept in its place',
      generationsShown(), was.filter((id, i) => i !== 3));
act('generations.open', { tile: 3 });
await waitFor('a batch\'s images', () => tileEls().length === 3 && browses.at(-1)?.get('generation') === '6');
was = imagesShown();
press(chipAt(1, 'PG-13'));
press(chipAt(2, 'XXX'));
await waitFor('both asked', () => rateHolds.length === 2);
rateHolds.pop()();
await waitFor('the second answered', () => tileEls().length === 2);
rateHolds.pop()();
await pause(120);
check('two images, answered the other way round: the second taken off, the first kept',
      imagesShown(), was.filter((id, i) => i !== 2));
rateHolds = null;
await act('generations.back');
await waitFor('the level again', () => tileEls().length === 5);

// Back while each kind of change inside a group is out: the groups asked again.
grouped = true;
call('generations.groupBy', 'size');
await waitFor('the group', () => tileEls().length === 1 && browses.at(-1)?.get('group') === 'size');
const into = async () => {
    act('generations.open', { tile: 0 });
    await waitFor('inside the group', () => tileEls().length === 5 && browses.at(-1)?.get('in_group'));
};
const backDuring = async (what, start, holds) => {
    await into();
    await start();
    await waitFor('asked', () => holds().length === 1);
    const asked = browses.length;
    const backing = act('generations.back');
    await pause(60);
    holds().shift()();
    await backing;
    // A part of the groups, not the banner's totals read again after a Delete (refreshTotals), which sends no count.
    const partsAsked = () => browses.slice(asked).filter((b) => b.get('removed') !== null);
    await waitFor('the groups again', () => tileEls().length === 1 && partsAsked().length > 0);
    check(`Back while ${what} inside is out: the groups asked again`,
          [partsAsked()[0]?.get('group'), partsAsked()[0]?.get('in_group')], ['size', null]);
};
rateHolds = [];
// Pressed, not awaited: a press resolves once its rating is answered, and that is held.
await backDuring('a batch\'s rating', () => { press(chipAt(0, 'XXX')); }, () => rateHolds);
await backDuring('a task\'s rating', () => { press(chipAt(1, 'XXX')); }, () => rateHolds);
rateHolds = null;
tick('generations.rating', false);
deleteHolds = [];
await backDuring('a batch\'s Delete', () => deleteAt(0), () => deleteHolds);
await backDuring('a task\'s Delete', () => deleteAt(1), () => deleteHolds);
await backDuring('Select\'s Delete', async () => {
    tick('generations.selecting', true);
    const box = document.querySelectorAll('#gen_grid [data-gen-pick]')[0];
    box.checked = true;
    box.dispatchEvent(new window.Event('click', { bubbles: true }));
    press([...document.getElementById('gen_select_bar').querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Delete...'));
    await question('true');
}, () => deleteHolds);
tick('generations.selecting', false);
deleteHolds = null;
await into();
await deleteAt(0, 'false');
const cancelled = browses.length;
await act('generations.back');
await pause(60);
check('a batch\'s Delete cancelled at its question changes nothing: Back draws the groups as they were, asking nothing',
      [tileEls().length, browses.length], [1, cancelled]);
await into();
await deleteAt(2, 'false');
const cancelledImage = browses.length;
await act('generations.back');
await pause(60);
check('an image\'s Delete cancelled: the same', [tileEls().length, browses.length], [1, cancelledImage]);

// A tile opened while a rating made on its level is out: that level is asked again on Back.
await into();
tick('generations.rating', true);
rateHolds = [];
press(chipAt(4, 'XXX'));
await waitFor('asked', () => rateHolds.length === 1);
act('generations.open', { tile: 0 });
await pause(60);
rateHolds.shift()();
rateHolds = null;
await waitFor('the batch', () => browses.some((b) => b.get('generation') === '9') && tileEls().length === 2);
const left = browses.length;
await act('generations.back');
await waitFor('its level again', () => browses.length > left);
check('a tile opened while a rating on its level was out: Back asks that level again',
      [browses[left]?.get('group'), browses[left]?.get('in_group'), browses[left]?.get('generation')], ['size', 'g', null]);
tick('generations.rating', false);
await act('generations.back');
grouped = false;
call('generations.groupBy', '');
await waitFor('ungrouped', () => tileEls().length === 5 && browses.at(-1)?.get('group') === null);

// A batch's previews all rated away in the viewer while it still shows an image: asked again, not counted.
press(tileEls()[2].querySelector('[data-action="generations.view"]'));
await waitFor('the viewer', () => document.querySelector('.mm-viewer'));
const viewerChip = (name) => [...document.querySelectorAll('.mm-viewer .mm-rate-chip')]
    .find((el) => el.textContent.trim() === name);
for (let n = 0; n < 2; n++) document.querySelector('.mm-viewer .mm-viewer-next')?.dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the batch\'s first preview', () => document.querySelector('.mm-viewer .mm-image-id, .mm-viewer')?.innerHTML.includes('images/61/'));
const beforeRatings = browses.length;
for (const id of ['61', '62', '63']) {
    await waitFor(`image ${id} shown`, () => document.querySelector('.mm-viewer')?.innerHTML.includes(`images/${id}/`));
    press(viewerChip('XXX'));
    await waitFor(`image ${id} rated`, () => posts.some(([kind, what]) => kind === 'rate' && what === id));
}
await waitFor('the level asked again', () => browses.slice(beforeRatings).some((b) => b.get('page') === '1' && b.get('removed') !== null));
check('its previews all rated away, an image still shown: its level asked again from nothing taken off',
      browses.slice(beforeRatings).filter((b) => b.get('removed') !== null).map((b) => [b.get('page'), b.get('removed')])[0],
      ['1', '0']);
document.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }), { key: 'Escape' }));
await waitFor('the viewer closed', () => !document.querySelector('.mm-viewer'));
// And deleted from the viewer, the same.
await fresh();
press(tileEls()[2].querySelector('[data-action="generations.view"]'));
await waitFor('the viewer', () => document.querySelector('.mm-viewer'));
for (let n = 0; n < 2; n++) document.querySelector('.mm-viewer .mm-viewer-next')?.dispatchEvent(new window.Event('click', { bubbles: true }));
const beforeDeletes = browses.length;
for (const id of ['61', '62', '63']) {
    await waitFor(`image ${id} shown`, () => document.querySelector('.mm-viewer')?.innerHTML.includes(`images/${id}/`));
    document.querySelector('.mm-viewer [data-gen-delete]').dispatchEvent(new window.Event('click', { bubbles: true }));
    await question('true');
    await waitFor(`image ${id} deleted`, () => posts.some(([kind, what]) => kind === 'delete' && what.includes(`/images/${id}/`)));
}
await waitFor('the level asked again', () => browses.slice(beforeDeletes).some((b) => b.get('page') === '1' && b.get('removed') !== null));
check('its previews all deleted, an image still shown: its level asked again from nothing taken off',
      browses.slice(beforeDeletes).filter((b) => b.get('removed') !== null).map((b) => [b.get('page'), b.get('removed')])[0],
      ['1', '0']);
document.dispatchEvent(Object.assign(new window.Event('keydown', { bubbles: true }), { key: 'Escape' }));
await waitFor('the viewer closed', () => !document.querySelector('.mm-viewer'));

// Select's Delete takes off what it sent; one the server kept asks the level again.
await fresh();
tick('generations.selecting', true);
const tickAt = (i) => {
    const box = tileEls()[i].querySelector('[data-gen-pick]');
    box.checked = true;
    box.dispatchEvent(new window.Event('click', { bubbles: true }));
};
was = generationsShown();
tickAt(0);
deleteHolds = [];
press([...document.getElementById('gen_select_bar').querySelectorAll('button')].find((b) => b.textContent.trim() === 'Delete...'));
await question('true');
await waitFor('asked', () => deleteHolds.length === 1);
tickAt(2);
deleteHolds.shift()();
deleteHolds = null;
await waitFor('deleted', () => tileEls().length === 4);
check('Select\'s Delete: a tick made while it is answered is not taken off', generationsShown(), was.filter((id, i) => i !== 0));
deleteMissing = true;
const askedAgain = browses.length;
tickAt(0);
press([...document.getElementById('gen_select_bar').querySelectorAll('button')].find((b) => b.textContent.trim() === 'Delete...'));
await question('true');
await waitFor('the level asked again', () => browses.slice(askedAgain).some((b) => b.get('page') === '1'));
check('one the server could not delete: the level asked again, and said',
      /could not be deleted/.test(document.getElementById('gen_status')?.textContent || ''), true);
deleteMissing = false;
tick('generations.selecting', false);
mixed = false;
} catch (error) {
    check('every kind, held', String(error), null);
}

done();
