// Load more from Civitai (#502), the page's half: a button at the end of the
// Civitai Images tab's grid, where the search names models or versions that
// have more images on Civitai.
//
// It is there only once every stored tile is drawn. A press sends the search
// and the level, never the versions; each batch's tiles join the grid's end
// as they come, one the grid has already drawn once; a grid of groups loads
// again when the press ends. The line under the button says which version is
// being asked, and at the end what came, what is not shown, and why it ended.
// Stop, a new search, Back and Civitai mode drop a press, and what it still
// says draws nothing. The server is a stand-in whose lines the suite sends
// one by one, so what shows between them is seen.
import { act, call, checker, choose, gridLayout, mountTab, startServices, startTab, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_gallery.py');
const { check, waitFor, done } = checker();
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const image = (id, extra = {}) => ({ id, url: `https://image.civitai.com/x/original=true/${id}.jpeg`, width: 1024, height: 1536,
                                     mm_level: 1, meta: { prompt: `a cat ${id}` }, ...extra });
const tile = (id) => ({ kind: 'image', image: image(id), model: { id: 12, name: 'Aurora', model_type: 'LORA' },
                        version: { id: 400, name: 'v1', base_model: 'SDXL 1.0' } });
const group = (key, count, ids) => ({ kind: 'group', matching_count: count, images: ids.map((id) => image(id)),
                                      group: { key, value: key.slice(1), by: 'day', count } });
const totals = (total, filtered = total) => ({ total, filtered, hidden_nsfw: total - filtered, nsfw_count: 0, safe_count: total });

// ------------------------------------------------------------- the server
// What a search's grid answers, by the search: its parts, or its groups.
const LEVELS = {
    '': { parts: [[1, 2]], on: 0 },
    'model:12': { parts: [[11, 12], [13]], on: 2 },
    'model:13': { parts: [[21, 22]], on: 1 },
    'model:14': { parts: [[31]], on: 3 },
    'model:15': { parts: [[]], on: 1 },
    'model:16': { parts: [[41, 42]], on: 0 },
};
let groups = [group('v2026-01-01', 2, [51, 52])];
const browses = [];
const rates = [];
const presses = [];
let tileless = false;         // a rating answered as a server from before it said the tile
let deaf = false;             // a stream that goes on though its press was dropped
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => structuredClone(body), headers: { get: () => 'application/json' } });
    if (href.includes('/model-manager/gallery/more')) {
        // A press the suite answers line by line; dropped, its stream fails as the browser fails it.
        let controller;
        const body = new ReadableStream({ start(c) { controller = c; } });
        const send = (line) => { try { controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`)); } catch (e) { /* dropped */ } };
        const asked = { form: new URLSearchParams(String(init.body)), signal: init.signal, send,
                        end: (result) => { send({ type: 'result', result }); try { controller.close(); } catch (e) { /* dropped */ } } };
        if (!deaf) init.signal?.addEventListener('abort', () => controller.error(new window.DOMException('dropped', 'AbortError')));
        presses.push(asked);
        return new Response(body, { headers: { 'content-type': 'application/x-ndjson' } });
    }
    if (href.includes('/model-manager/gallery/rate')) {
        const form = new URLSearchParams(String(init.body || ''));
        rates.push(form);
        if (tileless) return reply({ success: true, level: 2 });
        return reply({ success: true, level: 2, tile: tile(Number(form.get('image'))), state: totals(5), scope: { count: 5 } });
    }
    if (href.includes('/model-manager/gallery/browse')) {
        const params = new URL(href, 'http://webui').searchParams;
        browses.push(params);
        const level = LEVELS[params.get('search')] || LEVELS[''];
        const opened = ['in_group', 'in_subgroup'].filter((key) => params.get(key)).length;
        if ((params.get('group') || '').split('>').filter(Boolean).length > opened) {
            return reply({ success: true, seed: 1, more: false, on_civitai: level.on, tiles: groups, state: totals(2),
                           scope: { count: 2, groups: groups.length } });
        }
        const page = Number(params.get('page'));
        return reply({ success: true, seed: 1, more: page < level.parts.length, on_civitai: level.on,
                       tiles: (level.parts[page - 1] || []).map(tile), state: totals(level.parts.flat().length),
                       scope: { count: level.parts.flat().length } });
    }
    if (href.includes('/model-manager/gallery/draw')) {
        return reply({ success: true, images: [], draw: { seed: 5, place: 1, requests: 1, drawn: 0, shown: 0, ended: 'limit' }, ended: '' });
    }
    if (href.includes('/model-manager/ui-options')) return reply({ success: true, samplers: [], schedulers: [], gallery_grid: 'Smooth' });
    return reply({ success: true });
};

// The end of the grid never in sight: a part loads when asked.
Object.defineProperty($('gal_sentinel'), 'offsetParent', { value: null, configurable: true });
// The default grid, Smooth, which places its tiles itself; grid_classic_test runs this suite on Classic.
gridLayout(window);
const scrolled = [];
window.scrollTo = (x, y) => scrolled.push(y);
await startServices('calls.mjs');
const started = await startTab('gallery');
await waitFor('the first grid', () => document.querySelectorAll('#gal_grid .gen-tile').length === 2);

// ------------------------------------------------------------- what shows
const ids = () => [...document.querySelectorAll('#gal_grid .gen-set')].map((el) =>
    Number((el.querySelector('img')?.getAttribute('data-src') || '').match(/\/(\d+)\.jpeg/)?.[1]));
const button = () => $('gal_more_btn');
const foot = () => !$('gal_more') || $('gal_more').hidden ? 'hidden'
    : [button().hidden ? 'no button' : button().disabled ? 'loading' : 'button', ...($('gal_more_stop').hidden ? [] : ['stop'])].join(' ');
const said = () => $('gal_more_said')?.textContent;
const banner = () => $('gal_banner')?.textContent || '';
/** A search's grid, drawn again whole - with its every part - and its foot. */
async function search(text, parts = LEVELS[text].parts.length) {
    const before = browses.length;
    if ($('gal_search').value === text) act('gallery.refresh');
    else { $('gal_search').value = text; choose('gallery.search', text); }
    for (let part = 1; part <= parts; part++) {
        await waitFor(`part ${part} of ${text}`, () => browses.length >= before + part && $('gal_status').textContent !== 'Loading...');
        await sleep(20);
        if (part < parts) call('gallery.loadMore');
    }
}
/** The button pressed: the press as the server has it. */
async function pressMore() {
    const before = presses.length;
    act('gallery.more');
    await waitFor('the press', () => presses.length > before, 20);
    // None came: the checks after it fail, rather than the suite.
    return presses[before] || { form: new URLSearchParams(), signal: {}, send() {}, end() {} };
}
const batch = (came, shown, tiles, total, on) => ({ type: 'images', came, shown, state: totals(total), on_civitai: on,
                                                    ...(tiles ? { tiles: tiles.map(tile), scope: { count: total } } : {}) });
const ended = (extra = {}) => ({ success: true, ended: '', wait: null, error: '', failed: [], came: 0, shown: 0, on_civitai: 0, ...extra });

// Without the button - the code before it - each wait would run out: the suite ends here.
check('502. no search: no button', foot(), 'hidden');
if (!button()) {
    check('502. the button is in the page', false);
    done();
}

// ------------------------------------------------------------- when it is there
await search('model:12', 1);
check('502. stored images left to draw: no button yet', [ids(), foot()], [[11, 12], 'hidden']);
call('gallery.loadMore');
await waitFor('the second part', () => ids().length === 3);
check('502. at the end of the grid, two versions with more: the button, no Stop, nothing said',
      [foot(), button().textContent.trim(), said()], ['button', 'Load more from Civitai', '']);
check('502. its tooltip says of how many versions, and which setting counts',
      /each of the 2 versions searched that have more: as many as Civitai images per page says/.test(button().title), true);
await search('model:16');
check('502. versions at their end: no button', foot(), 'hidden');

// ------------------------------------------------------------- a press
await search('model:12');
scrolled.length = 0;
let now = await pressMore();
check('502. a press sends the search and the level, and no version',
      Object.fromEntries(now.form), { nsfw_images: 'safe', group: '', in_group: '', in_subgroup: '', search: 'model:12' });
check('502. while it runs: Loading, Stop, and the version asked', [foot(), button().textContent.trim(), said()],
      ['loading stop', 'Loading...', 'Version 1 of 2: Asking Civitai for images...']);
now.send({ type: 'version', number: 1, of: 2 });
now.send({ type: 'status', text: 'Asking Civitai what 40 resources of the images are' });
await waitFor('the client\'s own line', () => /40 resources/.test(said()));
check('502. what the client says it waits on keeps the version before it', said(),
      'Version 1 of 2: Asking Civitai what 40 resources of the images are');
call('gallery.more');
await sleep(20);
check('502. pressed again while it runs: one request', presses.length, 1);
now.send(batch(3, 2, [101, 12], 5, 1));
await waitFor('its tiles', () => ids().length === 4);
check('502. its images join the end at once, one the grid has already drawn once', ids(), [11, 12, 13, 101]);
check('502. the banner follows', /5 images found by the search · 5 match the filters \(4 shown\)/.test(banner()), true);
tick('gallery.rating', true);
act('gallery.rate', { tile: 0, level: 2 });
await waitFor('the rating, asked while the press runs', () => rates.length === 1, 20);
check('502. a rating does not wait for the press', [rates[0]?.get('image'), foot()], ['11', 'loading stop']);
tick('gallery.rating', false);
now.send({ type: 'version', number: 2, of: 2 });
await waitFor('the second version', () => /^Version 2 of 2/.test(said()));
check('502. at the last version there is nothing left to stop', foot(), 'loading');
// 101 is in the second version's gallery too, counted and drawn with the first's; so is 12, in the grid from the start.
now.send(batch(5, 3, [101, 12, 102], 6, 0));
now.end(ended({ came: 5, shown: 3 }));
await waitFor('the end', () => /came from Civitai/.test(said()));
check('502. the second version\'s join after them', ids(), [11, 12, 13, 101, 102]);
check('502. at the end: what was added, what was there, what is not shown and why; none left, the button goes',
      [foot(), said()], ['no button', '5 images came from Civitai: 2 added at the end of the grid, 1 was in it already, '
          + '2 not shown here. The NSFW switch or the level picks, Filters, the search or your Hide leaves them out. Civitai has no more.']);
check('502. nothing moved the page', scrolled, []);

// The order, the level picks and Filters go with it, as browse is asked with them.
const click = (el) => el?.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
const inOrder = async (order) => { click($('gal_order')); act('gallery.order', { order }); await sleep(50); };
await inOrder('newest');
await search('model:13');
act('gallery.byLevel');
await sleep(50);
call('gallery.pickModel', { model: '77', name: 'Another' });
await sleep(50);
await search('model:13');
now = await pressMore();
const asked = Object.fromEntries(now.form);
check('502. with the order, the level picks, the mode and Filters as the grid is asked',
      [asked.order, asked.levels, asked.mine_hidden, asked.nsfw_images, asked.model_ids], ['newest', '1,2', '', 'safe', '[77]']);
check('502. one version: no Stop, and no number', [foot(), said()], ['loading', 'Asking Civitai for images...']);
now.end(ended({ on_civitai: 1 }));
act('gallery.byLevel');
call('gallery.unpickModel', { model: '77' });
await inOrder('shuffled');

// ------------------------------------------------------------- how it ends
async function ending(label, text, lines, answer, want, shown = 'button') {
    await search(text);
    const one = await pressMore();
    for (const line of lines) one.send(line);
    one.end(answer);
    await waitFor(label, () => foot() !== 'loading' && foot() !== 'loading stop');
    check(`502. ${label}`, [said(), foot()], [want, shown]);
}
const WHY = ' The NSFW switch or the level picks, Filters, the search or your Hide leaves them out.';
await ending('all shown', 'model:13', [batch(2, 2, [201, 202], 4, 1)], ended({ on_civitai: 1 }),
             '2 images came from Civitai: 2 added at the end of the grid.');
await ending('none shown', 'model:13', [batch(1, 0, [], 3, 1)], ended({ on_civitai: 1 }),
             `1 image came from Civitai: 1 not shown here.${WHY}`);
await ending('all in the grid already', 'model:13', [batch(2, 2, [21, 22], 2, 1)], ended({ on_civitai: 1 }),
             '2 images came from Civitai: 2 were in the grid already.');
await ending('one in the grid already', 'model:13', [batch(1, 1, [21], 2, 1)], ended({ on_civitai: 1 }),
             '1 image came from Civitai: 1 was in the grid already.');
await ending('only images already stored', 'model:13', [batch(0, 0, [], 2, 1)], ended({ on_civitai: 1 }),
             'Civitai sent only images already stored: press again to go on.');
await ending('nothing left', 'model:13', [batch(0, 0, [], 2, 0)], ended(), 'Civitai has no more.', 'no button');
await ending('nothing was left to ask', 'model:13', [], ended(), 'Civitai has no more.', 'no button');
await ending('the rate limit, with its wait', 'model:13', [batch(1, 1, [203], 3, 1)], ended({ ended: 'rate', wait: 36, on_civitai: 1 }),
             '1 image came from Civitai: 1 added at the end of the grid. Civitai asks to wait 36 s: press again after that.');
await ending('the rate limit, with none', 'model:13', [], ended({ ended: 'rate', on_civitai: 1 }),
             'Civitai is limiting requests and gave no wait time: press again in a minute.');
await ending('a refused key', 'model:13', [], ended({ ended: 'refused', error: 'Civitai refused the API key', on_civitai: 1 }),
             'Could not load more: Civitai refused the API key.');
await ending('versions passed over', 'model:14', [batch(1, 1, [204], 2, 2)],
             ended({ failed: ['Server error: 500', 'Server error: 500'], on_civitai: 2 }),
             '1 image came from Civitai: 1 added at the end of the grid. 2 versions could not be loaded: Server error: 500.');
await ending('a press that fails whole', 'model:13', [], { success: false, error: 'database is locked' },
             'Could not load more: database is locked.');

// ------------------------------------------------------------- Stop, and what drops a press
await search('model:14');
now = await pressMore();
now.send({ type: 'version', number: 1, of: 3 });
now.send(batch(1, 1, [301], 2, 2));
now.send({ type: 'version', number: 2, of: 3 });
await waitFor('the second of three', () => /^Version 2 of 3/.test(said()));
act('gallery.stopMore');
check('502. Stop: the request dropped, and said; the button there to press again', [now.signal.aborted, said(), foot()],
      [true, 'Stopped after 1 of 3 versions. The one being asked may still be stored: Refresh shows it. '
          + '1 image came from Civitai: 1 added at the end of the grid.', 'button']);

/** A press dropped by `leave`, its line read before: late, it draws nothing. */
async function dropped(label, leave, settled) {
    await search('model:14');
    const one = await pressMore();
    one.send({ type: 'version', number: 1, of: 3 });
    await sleep(20);
    leave();
    one.send({ type: 'status', text: 'Civitai is limiting requests.' });
    one.send(batch(1, 1, [399], 9, 9));
    await waitFor(label, settled);
    await sleep(30);
    check(`502. ${label}: the request is dropped, its late line draws nothing, its words go`,
          [one.signal.aborted, ids().includes(399), said()], [true, false, '']);
}
await dropped('a new search', () => choose('gallery.search', 'model:13'), () => ids().join() === '21,22');
$('gal_search').value = 'model:13';
deaf = true;
await dropped('Refresh', () => act('gallery.refresh'), () => ids().join() === '31');
deaf = false;
const mode = (value) => { const box = document.querySelector(`#gal_mode input[value="${value}"]`); box.checked = true;
                          box.dispatchEvent(new window.Event('change', { bubbles: true })); };
await dropped('Civitai mode', () => mode('civitai'), () => $('gallery_app').classList.contains('gal-civitai'));
check('502. in Civitai mode there is no button', foot(), 'hidden');
mode('library');
await sleep(50);

// ------------------------------------------------------------- groups
await search('model:14');
call('gallery.groupBy', 'day');
await waitFor('the groups', () => document.querySelector('#gal_grid .gen-grouping'));
check('502. on a grid of groups: the button', foot(), 'button');
Object.defineProperty(window, 'scrollY', { value: 640, configurable: true });
scrolled.length = 0;
now = await pressMore();
let before = browses.length;
now.send({ type: 'version', number: 1, of: 2 });
now.send(batch(2, 1, null, 3, 2));
now.send({ type: 'version', number: 2, of: 2 });
now.send(batch(4, 3, null, 5, 1));
await sleep(40);
check('502. the groups wait for the press to end', browses.length - before, 0);
groups = [...groups, group('v2026-01-05', 1, [53])];
LEVELS['model:14'].on = 1;
now.end(ended({ came: 4, shown: 3, on_civitai: 1 }));
await waitFor('the groups again', () => document.querySelectorAll('#gal_grid .gen-grouping').length === 2);
await sleep(30);
check('502. then they load again, once, where the page was, with the new group; the line stays',
      [browses.length - before, scrolled.at(-1), foot(), said()],
      [1, 640, 'button', `4 images came from Civitai: 3 are in the groups, 1 not shown here.${WHY}`]);

// A press that brings nothing to them leaves them as they are.
now = await pressMore();
before = browses.length;
now.send(batch(0, 0, null, 5, 1));
now.end(ended({ on_civitai: 1 }));
await waitFor('its end', () => foot() === 'button');
await sleep(30);
check('502. nothing came: the groups are not loaded again', browses.length - before, 0);
// One came; and a group opened while a press runs is left by Back to groups asked again.
now = await pressMore();
now.send(batch(1, 1, null, 6, 1));
now.end(ended({ came: 1, shown: 1, on_civitai: 1 }));
await waitFor('its line', () => /1 is in the groups/.test(said()));
check('502. one came: it is said of one', said(), '1 image came from Civitai: 1 is in the groups.');
await waitFor('the groups after it', () => foot() === 'button');
now = await pressMore();
now.send(batch(1, 1, null, 7, 1));
await sleep(20);
act('gallery.open', { tile: 0 });
await waitFor('the group opened during a press', () => ids().join() === '31');
before = browses.length;
act('gallery.back');
await waitFor('its groups again', () => document.querySelector('#gal_grid .gen-grouping'));
await sleep(30);
check('502. a group opened while a press ran: Back asks the groups again', [now.signal.aborted, browses.length - before], [true, 1]);

// Inside a group: Back brings the groups back as they were - or asks them again after a press.
act('gallery.open', { tile: 0 });
await waitFor('the group', () => ids().join() === '31');
check('502. inside a group: the button', foot(), 'button');
before = browses.length;
act('gallery.back');
await waitFor('Back', () => document.querySelector('#gal_grid .gen-grouping'));
check('502. Back with nothing pressed: the groups as they were, with the button', [browses.length - before, foot()], [0, 'button']);
act('gallery.open', { tile: 0 });
await waitFor('the group again', () => ids().join() === '31');
now = await pressMore();
now.send(batch(2, 1, [401], 6, 1));
now.end(ended({ came: 2, shown: 1, on_civitai: 1 }));
await waitFor('its end', () => /came from Civitai/.test(said()));
check('502. the way to the group says its images as they now are', /6 images/.test($('gal_path').textContent), true);
check('502. what is not shown in a group may be in another', [ids(), said()], [[31, 401], '2 images came from Civitai: 1 added at the end of the '
      + `grid, 1 not shown here.${WHY.slice(0, -1)}, or they belong to another group.`]);
before = browses.length;
act('gallery.back');
await waitFor('Back after a press', () => browses.length > before && document.querySelector('#gal_grid .gen-grouping'));
check('502. Back after a press: the groups are asked again, the line gone', [browses.length - before, said()], [1, '']);
act('gallery.open', { tile: 0 });
await waitFor('the group a third time', () => ids().join() === '31');
now = await pressMore();
act('gallery.back');
now.send(batch(1, 1, [499], 9, 9));
await waitFor('Back during a press', () => document.querySelector('#gal_grid .gen-grouping'));
await sleep(30);
check('502. Back during a press drops it', [now.signal.aborted, ids().includes(499), said()], [true, false, '']);
call('gallery.groupBy', 'day>size');
await waitFor('the groups of two', () => document.querySelector('#gal_grid .gen-grouping'));
act('gallery.open', { tile: 0 });
await waitFor('the groups inside', () => browses.at(-1).get('in_group') && document.querySelector('#gal_grid .gen-grouping'));
act('gallery.open', { tile: 0 });
await waitFor('the images inside', () => ids().join() === '31');
now = await pressMore();
check('502. two groupings deep: both groups opened go with it', ['group', 'in_group', 'in_subgroup'].map((key) => now.form.get(key)),
      ['day>size', 'v2026-01-01', 'v2026-01-01']);
call('gallery.groupBy', '');
await sleep(50);

// ------------------------------------------------------------- the viewer, and an empty grid
await search('model:13');
act('gallery.view', { tile: 1 });
const viewer = () => document.querySelector('.mm-viewer');
await waitFor('the viewer', viewer);
const next = () => viewer()?.querySelector('.mm-viewer-next');
const picture = viewer()?.querySelector('.mm-viewer-image');
check('502. the viewer on the last image: nothing after it', next()?.disabled, true);
now = await pressMore();
now.send(batch(1, 1, [501], 3, 1));
await waitFor('the image', () => ids().length === 3);
check('502. an image joins the grid: Next goes on, the picture not drawn again',
      [next()?.disabled, viewer()?.querySelector('.mm-viewer-image') === picture], [false, true]);
now.end(ended({ came: 1, shown: 1, on_civitai: 1 }));
click(viewer()?.querySelector('.mm-viewer-close'));

await search('model:15');
check('502. nothing stored, but more on Civitai: so said, with the button', [$('gal_status').textContent, foot()],
      ['No image matches the search.', 'button']);
now = await pressMore();
now.send(batch(2, 0, [], 2, 1));
await waitFor('a batch all hidden', () => /^Every image/.test($('gal_status').textContent));
check('502. images came and none shows: the words are the filter\'s', $('gal_status').textContent, 'Every image is hidden by the NSFW filter.');
now.send(batch(3, 1, [601], 3, 1));
await waitFor('its first image', () => ids().length === 1);
check('502. an image that shows takes the words away', $('gal_status').textContent, '');

// A rating answered with no tile - a server not restarted - loads the level again, and drops the press.
tileless = true;
tick('gallery.rating', true);
act('gallery.rate', { tile: 0, level: 2 });
await waitFor('the level again', () => now.signal.aborted);
now.send(batch(4, 2, [602], 4, 1));
await waitFor('its grid', () => foot() === 'button');
check('502. a level loaded again under a press: the press dropped, its words with it', [ids().includes(602), said()], [false, '']);
now = await pressMore();

// The tab switched off: the press goes with it.
started?.stop?.();
check('502. the tab stopped: the press is dropped', now.signal.aborted, true);
done();
