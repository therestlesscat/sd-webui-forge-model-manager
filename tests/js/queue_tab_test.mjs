// The Queue tab (#156-#158), against a stand-in server.
//
// While the tab shows, its status line says what the queue is doing - the
// task it is on and how far Forge is with it, the counts - and offers what
// can be done now: Start, Pause or Resume, Stop. Nothing is asked while it is
// hidden; opened, both lists are read again, and only the rows that changed
// are drawn again (#172). A row says what its task asks
// for - its CFG scale, an img2img task's tab and denoising strength - when
// it was queued, started and ended, how long a completed or failed one took
// (#432), and how many images its run made - never the images: Show images
// opens the Generations tab on them. The running task's row has a bar, as
// far along as Forge says, never falling back within the task when Forge's
// figure does (#337), at 99 until Forge has finished the run and at 100 once
// it has; the status line says the same. A click on a row opens its details,
// everything it holds, escaped; Load to UI asks the Queue tab's hidden
// button for the task, after its send plan, and says what kept its value.
// Start that finds tasks whose extensions are gone asks first: Cancel starts
// nothing, Run anyway forces it. Retry asks which seed, Delete whether the
// images go too, once for every task ticked; Cancel asks nothing, a pending
// task going to History; Run next says when the task runs, asking first, as
// Start, about extensions that are gone; Select ticks a shift-click's
// range, never a running task; Clear history asks first, saying how many;
// Show hidden lists the tasks it hid, marked, to unhide - one or ticked.
import { ROOT, act, checker, mountTab, sharedModule, startTab, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_queue.py');
const { check, waitFor, done } = checker();
// Gradio's button for the tab, selected while the tab shows.
document.body.insertAdjacentHTML('afterbegin', '<button id="tab_queue_tab-button" class="selected">Queue</button>');
const tabButton = document.getElementById('tab_queue_tab-button');
window.mmTiming = { poll: 40, loadTask: 1000 };

const task = (id, status, extra = {}) => ({
    id, mode: 'txt2img', status, prompt: `task ${id}, a lighthouse`, script: null,
    checkpoint: '_SDXL\\Asgard\\asgard_v12.safetensors', modules: ['F:\\models\\VAE\\sdxl_vae.safetensors'],
    // As the server sends every task since #400: its one checkpoint row too.
    checkpoints: [{ checkpoint: '_SDXL\\Asgard\\asgard_v12.safetensors', modules: ['F:\\models\\VAE\\sdxl_vae.safetensors'],
                    status: null, error: null }],
    width: 832, height: 1216, hires: null, scale_by: null, sampler: 'Euler a', scheduler: 'Karras', steps: 30,
    cfg: 7, img2img_tab: null, denoising: null,
    batch_size: 1, n_iter: 2, created_at: '2026-10-05T12:50:00', started_at: null, finished_at: null,
    error: null, first_seed: null, retry_of: null, retried_as: null, generations: [],
    image_count: 0, ...extra,
});
const LISTS = {
    active: [task(15, 'running', { hires: { scale: 2 }, started_at: '2026-10-05T12:51:00' }),
             task(16, 'pending', { retry_of: 4, prompt: 'a <b>bold</b> prompt' })],
    history: [
        task(14, 'completed', { started_at: '2026-10-05T12:50:00', finished_at: '2026-10-05T13:05:00', retried_as: 17,
                                script: 'X/Y/Z plot', image_count: 7 }),
        task(13, 'failed', { error: 'RuntimeError: boom', hires: { resize: [2048, 0] },
                             started_at: '2026-10-05T12:40:00', finished_at: '2026-10-05T12:40:42' }),
    ],
};
const INPUTS = {
    fixed: [{ name: 'prompt', value: 'task 14, a lighthouse' }, { name: 'negative_prompt', value: 'a <i>blur</i>' },
            { name: 'width', value: 832 }, { name: 'init_img', value: { __kind__: 'image', name: 'init.png' } }],
    script: 'X/Y/Z plot',
    scripts: [
        { title: 'Seed', controls: [{ id: 'txt2img_seed', label: 'Seed', value: -1 }] },
        { title: 'X/Y/Z plot', controls: [{ id: 'x', label: 'X type', value: 'Seed' }] },
        { title: 'ControlNet', controls: [{ id: null, label: null, value: { __kind__: 'object', name: 'Unit',
                                                                            fields: { enabled: true, weight: 0.5 } } },
                                          { id: null, label: null, value: { __kind__: 'missing', name: 'Thing' } }] },
    ],
    loose: [],
};
const HIDDEN = task(9, 'completed', { finished_at: '2026-10-05T09:00:00', hidden: 1 });
const PLAN = { success: true, mode: 'txt2img', preset: null, checkpoint: null, checkpoint_missing: null,
               target: [], modules_missing: [] };
const planAsked = [];
let STATUS = { success: true, running: true, counts: { pending: 2, running: 1, completed: 3, stopped: 0, failed: 1 },
               progress: { state: 'running', task_id: 15, job: 'task(mmq-15-1)', run: 1, runs: 1, completed: 0, failed: 0,
                           stopped: 0, notes: [], error: null } };
// What Forge says of the running task's job.
let FORGE = { active: true, queued: false, progress: 0.45, eta: 12.4, textinfo: null };
const asked = [];
const posted = [];
const bodies = [];
let startAnswers = [];
let resumeAnswers = [];
let runNextAnswers = [];
globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    asked.push(href);
    const reply = (body) => ({ ok: true, status: 200, json: async () => structuredClone(body) });
    if (init.method === 'POST' && href.includes('/model-manager/queue/')) {
        posted.push(href.replace(/^https?:\/\/[^/]+/, ''));
        const body = Object.fromEntries(new URLSearchParams(String(init.body || '')));
        bodies.push(body);
        const ids = (body.ids || '').split(',').filter(Boolean).map(Number);
        if (href.includes('/queue/start')) return reply(startAnswers.shift() || { success: true, started: true, missing: [] });
        if (href.includes('/queue/resume')) return reply(resumeAnswers.shift() || { success: true, acted: true, missing: [] });
        if (href.includes('/queue/retry')) return reply({ success: true, queued: ids.map((_, i) => 30 + i), skipped: [] });
        if (href.includes('/queue/cancel')) return reply({ success: true, cancelled: ids, skipped: [] });
        if (href.includes('/queue/unhide')) return reply({ success: true, unhidden: ids, skipped: [] });
        if (href.includes('/queue/run-next')) {
            return reply(runNextAnswers.shift() || { success: true, first: ids, after: 16, skipped: [], missing: [] });
        }
        if (href.includes('/queue/delete')) {
            return reply({ success: true, deleted: ids, skipped: [], deleted_files: body.with_data === 'true' ? 7 : 0,
                           deleted_inputs: 1, failed: [] });
        }
        if (href.includes('/history/clear')) return reply({ success: true, hidden: 21 });
        return reply({ success: true, acted: true });
    }
    if (href.includes('/internal/progress')) return reply(FORGE);
    if (href.includes('/model-manager/queue/status')) return reply(STATUS);
    // Send's one plan route (#302), for a task.
    if (href.includes('/model-manager/send/plan')) {
        planAsked.push(Object.fromEntries(new URL(href, 'http://webui').searchParams));
        return reply(PLAN);
    }
    const detail = new URL(href, 'http://webui').pathname.match(/\/model-manager\/queue\/tasks\/(\d+)$/);
    if (detail) return reply({ success: true, task: LISTS.history.find((t) => t.id === Number(detail[1])), inputs: INPUTS });
    if (href.includes('/model-manager/queue/tasks')) {
        const params = new URL(href).searchParams;
        const which = params.get('which');
        const page = Number(params.get('page'));
        // Show hidden: History with the task Clear history hid.
        const all = which === 'history' && params.get('hidden') === 'true' ? [...LISTS[which], HIDDEN] : LISTS[which];
        const pages = which === 'history' ? 2 : 1;
        return reply({ success: true, which, page, pages, page_size: 20, total: which === 'history' ? 21 : all.length,
                       tasks: page === 1 ? all : [task(1, 'completed', { finished_at: '2026-10-05T10:00:00' })] });
    }
    if (href.includes('/asset-version')) return reply({ success: true, version: '1' });
    return reply({ success: true, notes: [] });
};

await startTab('queue');
document.dispatchEvent(new window.Event('DOMContentLoaded'));

const text = (id) => document.getElementById(id)?.textContent.trim();
const rows = (list) => [...document.querySelectorAll(`#queue_${list} .queue-task`)];
const row = (id) => document.querySelector(`.queue-task[data-task="${id}"]`);
const facts = (id) => [...row(id).querySelectorAll('.queue-fact')].map((f) => f.textContent.trim());

// ------------------------------------------------------------ status line
await waitFor('the status line', () => text('queue_task')?.includes('45%'));
check('the status line says what the queue is doing',
      [text('queue_state'), text('queue_task'), text('queue_counts')],
      ['Running', 'Task #15 · 45% · 12 s left', '2 pending · 3 completed · 1 failed']);
const button = (name) => document.getElementById(`queue_${name}`);
check('running: Pause and Stop are offered, Start and Resume are not',
      [button('start').disabled, button('pause').hidden, button('resume').hidden, button('stop').disabled],
      [true, false, true, false]);

// ------------------------------------------------------------------ lists
await waitFor('both lists', () => rows('active').length && rows('history').length);
// Without them every check below would crash, and hide the failures above.
if (!row(15) || !row(14)) done();
check('Active is drawn in the order the server gives it, History too',
      [rows('active').map((r) => r.dataset.task), rows('history').map((r) => r.dataset.task)],
      [['15', '16'], ['14', '13']]);
check('each list says its size', [text('queue_active_count'), text('queue_history_count')], ['(2)', '(21)']);
check("a row says what its task asks for", facts(15).slice(0, 7),
      ['asgard_v12', 'sdxl_vae', '832×1216 → hires ×2', 'Euler a · Karras', '30 steps', 'CFG 7', 'batch 1 × 2']);
check('and when it was queued and started; running, not when it ended nor how long it took',
      [facts(15).length, facts(15)[7]?.startsWith('queued '), facts(15)[8]?.startsWith('started ')], [9, true, true]);
// #432: an ended one when it started, between queued and ended, then how long it took.
check('an ended task says when it was queued, started and ended, then how long it took',
      [facts(14).slice(7).map((f) => f.split(' ')[0]), facts(14)[10]], [['queued', 'started', 'ended', 'took'],
                                                                        'took 15 min 0 s']);
check('a failed one how long it took too', facts(13).at(-1), 'took 42 s');
check("took's tip says what it measures", row(14).querySelector('.queue-fact:last-child')?.title,
      "From the task's start to its end, checkpoint loads and waits included");
check('hires fix by its resize, an ended one when it ended, a failed one its error',
      [facts(13)[2], facts(14).some((f) => f.startsWith('ended ')), row(13).querySelector('.queue-error')?.textContent],
      ['832×1216 → hires 2048×auto', true, 'RuntimeError: boom']);
check('a status, a copy, a retried task and its script are labelled',
      [row(15).querySelector('.queue-status').textContent, row(16).querySelector('.queue-copy')?.textContent,
       row(14).querySelector('.queue-requeued')?.textContent, row(14).querySelector('.queue-script')?.textContent],
      ['Running', 'a copy of #4', 'Requeued as #17', 'X/Y/Z plot']);
check('a prompt is text, never markup', [row(16).querySelector('.queue-prompt').textContent,
                                         row(16).querySelector('.queue-prompt b')], ['a <b>bold</b> prompt', null]);
check('a task that made images offers to show them, and shows none',
      [row(14).querySelector('[data-action="queue.showImages"]')?.textContent, row(14).querySelectorAll('img').length],
      ['Show images (7)', 0]);
check('one that made none does not', row(13).querySelector('[data-action="queue.showImages"]'), null);

// ---------------------------------------------------- the running task's bar
const progressBar = (id) => row(id)?.querySelector('.queue-progress');
const along = (id) => [progressBar(id)?.getAttribute('aria-valuenow'), progressBar(id)?.firstElementChild.style.width];
await waitFor('the bar', () => along(15)[0] === '45');
check('the running task has a bar along its row, as far along as Forge says', along(15), ['45', '45%']);
check('no other task has one', [progressBar(16), progressBar(14), progressBar(13)], [null, null, null]);
FORGE = { ...FORGE, progress: 0.8 };
await waitFor('the bar to follow', () => along(15)[0] === '80');
check('it follows Forge', along(15), ['80', '80%']);
// Drawn again with its list alone - Select redraws Active - while no status
// read can draw the bar after it: the tab hidden, nothing is asked.
tabButton.classList.remove('selected');
await new Promise((resolve) => setTimeout(resolve, 150));
const drawn = row(15);
await tick('queue.selecting', true, { list: 'active' });
check('drawn again with its list, it keeps how far along it is', [row(15) !== drawn, ...along(15)], [true, '80', '80%']);
await tick('queue.selecting', false, { list: 'active' });
tabButton.classList.add('selected');
// ADetailer adds jobs once it has found faces, and Forge's figure falls (#337).
FORGE = { ...FORGE, progress: 0.6 };
asked.length = 0;
await waitFor('two reads of Forge at 60%', () => asked.filter((a) => a.includes('/internal/progress')).length >= 2);
check("Forge's figure falls: the bar and the status line stay where they were",
      [...along(15), text('queue_task')], ['80', '80%', 'Task #15 · 80% · 12 s left']);
// Forge counts the run's last image done before ADetailer looks at it.
FORGE = { active: true, queued: false, progress: 1, eta: null, textinfo: null };
await waitFor('the bar at 99', () => along(15)[0] === '99');
check('Forge says 100% while it still runs the run: 99, until it has finished it',
      [...along(15), text('queue_task')], ['99', '99%', 'Task #15 · 99%']);
FORGE = { active: false, queued: false, completed: true, textinfo: 'Waiting...' };
asked.length = 0;
await waitFor('two reads of Forge done', () => asked.filter((a) => a.includes('/internal/progress')).length >= 2);
check('Forge done with the run, the queue not yet: 100, and the status line says so',
      [...along(15), text('queue_task')], ['100', '100%', 'Task #15 · 100%']);
// A read after it that says less - Forge no longer naming the job done - before the queue moves on.
FORGE = { active: false, queued: false, completed: false, textinfo: 'Waiting...' };
asked.length = 0;
await waitFor('two reads of Forge after it', () => asked.filter((a) => a.includes('/internal/progress')).length >= 2);
check('a 100 shown stays, whatever Forge says after it', [...along(15), text('queue_task')],
      ['100', '100%', 'Task #15 · 100%']);
FORGE = { active: true, queued: false, progress: 0.45, eta: 12.4, textinfo: null };

// ------------------------------------------------------ following the queue
asked.length = 0;
await new Promise((resolve) => setTimeout(resolve, 200));
check('while nothing changes, the lists are not read again',
      asked.filter((a) => a.includes('/queue/tasks')), []);
// Only what changed is drawn again (#172): a row as it was keeps its element.
const before = { 14: row(14), 13: row(13), 16: row(16) };
await act('queue.refresh');
check('read again with nothing changed, each row keeps its element',
      [row(14) === before[14], row(13) === before[13], row(16) === before[16]], [true, true, true]);
// Task 15 ends; 16 starts.
LISTS.active = [task(16, 'running')];
LISTS.history = [task(15, 'completed', { finished_at: '2026-10-05T13:10:00' }), ...LISTS.history];
STATUS = { ...STATUS, counts: { ...STATUS.counts, pending: 0, completed: 4 },
           progress: { ...STATUS.progress, task_id: 16, job: 'task(mmq-16-1)' } };
await waitFor('task 15 in History', () => rows('history')[0]?.dataset.task === '15');
check('a task that ends moves to History by itself, the next runs',
      [rows('active').map((r) => r.dataset.task), rows('history').map((r) => r.dataset.task)],
      [['16'], ['15', '14', '13']]);
await waitFor("the next task's bar", () => along(16)[0] === '45');
check('the bar goes with it, to the next task', [progressBar(15), ...along(16)], [null, '45', '45%']);
check('only the rows that changed are drawn again',
      [row(14) === before[14], row(13) === before[13], row(16) === before[16]], [true, true, false]);
// A task made a batch a call (#168): each call an equal share of the run,
// Forge's figure the call's, its time left the batch's.
STATUS = { ...STATUS, progress: { ...STATUS.progress, batch: 3, batches: 4 } };
FORGE = { active: true, queued: false, progress: 0.6, eta: 12.4, textinfo: null };
await waitFor('call 3 of 4 at 60%', () => along(16)[0] === '65');
check("during call 3 of 4, Forge at 60% of it: the line says the batch, and the bar the calls made and Forge's figure",
      [text('queue_task'), ...along(16)], ['Task #16 · batch 3 of 4 · 65% · 12 s left in this batch', '65', '65%']);
FORGE = { active: false, queued: false, completed: true, textinfo: 'Waiting...' };
STATUS = { ...STATUS, progress: { ...STATUS.progress, task_id: 17, batch: 1, batches: 4 } };
LISTS.active = [task(17, 'running'), ...LISTS.active];
await waitFor("task 17's bar", () => along(17)[0] === '25');
check('Forge done with call 1 of 4: a quarter, not 100 - only the last call ends the run', along(17), ['25', '25%']);
LISTS.active = LISTS.active.filter((t) => t.id !== 17);
// A task of two checkpoints, each run a batch a call (#168): the line names both.
const runsBefore = { run: STATUS.progress.run, runs: STATUS.progress.runs };
FORGE = { active: true, queued: false, progress: 0.8, eta: 12.4, textinfo: null };
STATUS = { ...STATUS, progress: { ...STATUS.progress, task_id: 18, run: 2, runs: 2, batch: 1, batches: 4 } };
LISTS.active = [task(18, 'running'), ...LISTS.active];
await waitFor("task 18's bar", () => along(18)[0] === '60');
check('168. call 1 of 4 of run 2 of 2, Forge at 80%: the line says the run and the batch, the bar run 1 and the call',
      [text('queue_task'), ...along(18)], ['Task #18 · run 2 of 2 · batch 1 of 4 · 60% · 12 s left in this batch', '60', '60%']);
LISTS.active = LISTS.active.filter((t) => t.id !== 18);
STATUS = { ...STATUS, progress: { ...STATUS.progress, ...runsBefore } };
STATUS = { ...STATUS, progress: { ...STATUS.progress, task_id: 16, batch: 0, batches: 0 } };
FORGE = { active: true, queued: false, progress: 0.45, eta: 12.4, textinfo: null };
LISTS.history = [LISTS.history[0], LISTS.history[2], LISTS.history[1]];
STATUS = { ...STATUS, counts: { ...STATUS.counts, stopped: 1 } };
await waitFor('History in its new order', () => rows('history').map((r) => r.dataset.task).join() === '15,13,14');
check('a row that moves keeps its element', [row(14) === before[14], row(13) === before[13]], [true, true]);
LISTS.history = [LISTS.history[0], LISTS.history[2], LISTS.history[1]];
STATUS = { ...STATUS, counts: { ...STATUS.counts, stopped: 0 } };
await waitFor('History as it was', () => rows('history').map((r) => r.dataset.task).join() === '15,14,13');

// ------------------------------------------------------- Show images
// The Generations tab is not started here: the button says why (#184). That
// it opens the tab on the task: tab_links_test.mjs.
const showImages = row(14).querySelector('[data-action="queue.showImages"]');
check('Show images, without the Generations tab: disabled, saying why',
      [showImages?.disabled, showImages?.title], [true, 'Your generations has not started yet']);

// --------------------------------------------------------------- details
act('queue.details', { task: 14 });
await waitFor('the details', () => document.querySelector('#mm_meta_modal .queue-details'));
const details = document.querySelector('#mm_meta_modal');
const cell = (key) => [...details.querySelectorAll('tr')].find((tr) => tr.querySelector('th')?.textContent === key)
    ?.querySelector('td')?.textContent;
check('a row opens its details: everything the task holds',
      [details.querySelector('h3')?.textContent, cell('Prompt'), cell('Negative prompt'), cell('width'), cell('init_img')],
      ['Task #14 · txt2img · Completed', 'task 14, a lighthouse', 'a <i>blur</i>', '832', 'image: init.png']);
check('as text, never markup', details.querySelector('td i'), null);
const sections = [...details.querySelectorAll('.queue-section')];
check('a section per script, the selected one open',
      sections.map((d) => [d.querySelector('summary').textContent.trim(), d.hasAttribute('open')]),
      [["Generate's settings", true], ['Seed', false], ['X/Y/Z plot the script selected', true], ['ControlNet', false]]);
check('a control by its label, or its place; an object by its fields; a value not kept as such',
      [cell('X type'), cell('#0'), cell('#1')], ['Seed', 'Unit (enabled: true, weight: 0.5)', 'not kept (Thing)']);
check('with Show images, Retry, Delete and Load to UI',
      [...details.querySelectorAll('.mm-modal-footer button')].map((b) => b.textContent.trim()),
      ['Show images (7)', 'Retry...', 'Delete...', 'Load to UI']);

// ------------------------------------------------------------ Load to UI
// txt2img's hidden button for Send and Load to UI: it answers the nonce it is asked with.
document.body.insertAdjacentHTML('beforeend', `
    <div id="mm_load_txt2img_asked"><textarea></textarea></div>
    <div id="mm_load_txt2img_answer"><textarea></textarea></div>
    <button id="mm_load_txt2img"></button>`);
const loads = [];
document.getElementById('mm_load_txt2img').addEventListener('click', () => {
    const request = JSON.parse(document.querySelector('#mm_load_txt2img_asked textarea').value);
    loads.push(request.source?.kind === 'task' ? request.source.task : request.task);
    setTimeout(() => {
        document.querySelector('#mm_load_txt2img_answer textarea').value = JSON.stringify(
            { nonce: request.nonce, task: loads[loads.length - 1], skipped: ['ControlNet: 0'], notes: [] });
    }, 30);
});
asked.length = 0;
await act('queue.load', { task: 14 });
check('Load to UI asks Send\'s plan route for the task, then the hidden button with the task as its source (#302)',
      [planAsked.map(({ kind, task }) => [kind, task]), loads], [[['task', '14']], [14]]);
check('the details close', document.getElementById('mm_meta_modal'), null);
check('what kept its value is said', document.querySelector('.mm-notice')?.textContent,
      'Task #14 is loaded. These keep what was on screen, or their defaults: ControlNet: 0.');
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

// A task queued with a checkpoint this WebUI does not list (#314): loaded,
// with the checkpoint loaded now, and said - it said nothing.
PLAN.checkpoint_missing = 'sdxl_base.safetensors';
const loadsBefore = loads.length;
await (await sharedModule('send.mjs')).loadTask(14);
await waitFor('the second load', () => loads.length > loadsBefore);
await waitFor('its notices', () => document.querySelectorAll('.mm-notice').length >= 2);
check('a task whose checkpoint is not listed is loaded, and says so (#314)',
      [...document.querySelectorAll('.mm-notice')].map((n) => n.textContent).includes(
          'Task #14 was queued with sdxl_base.safetensors, which this WebUI does not list: '
          + 'it is loaded with the checkpoint loaded now.'), true);
PLAN.checkpoint_missing = null;
document.querySelectorAll('.mm-notice').forEach((n) => n.remove());

// ------------------------------------------- Retry, Delete, Clear history
/** Answer the open question with `label`, after `setup`; what it asked, and its seed choice as it opened. */
async function answer(label, setup = () => {}) {
    await waitFor(`the question for ${label}`, () => document.querySelector('.queue-dialog'));
    const dialog = document.querySelector('.queue-dialog');
    if (!dialog) return {};
    const asked = { text: dialog.textContent.replace(/\s+/g, ' ').trim(),
                    seed: [...dialog.querySelectorAll('input[type="radio"]')].find((r) => r.checked)?.value };
    setup(dialog);
    [...dialog.querySelectorAll('button')].find((b) => b.textContent === label)?.click();
    return asked;
}
const actions = (id) => [...row(id).querySelectorAll('.queue-actions button')].map((b) => b.textContent.trim());
check('an ended task offers Retry and Delete; a running one neither',
      [actions(14), actions(13), actions(16)], [['Show images (7)', 'Retry...', 'Delete...'], ['Retry...', 'Delete...'], []]);
// A paused task is the queue's to carry on (#168): no Delete, as a running one.
const activeBefore = LISTS.active;
LISTS.active = [...LISTS.active, task(30, 'paused')];
STATUS = { ...STATUS, counts: { ...STATUS.counts, paused: 1 } };
await waitFor('a paused row', () => row(30));
check('168. a Paused task offers no Delete', row(30) ? actions(30).includes('Delete...') : null, false);
LISTS.active = activeBefore;
STATUS = { ...STATUS, counts: { ...STATUS.counts, paused: 0 } };
await waitFor('the paused row gone', () => !row(30));

posted.length = 0;
bodies.length = 0;
let doing = act('queue.retry', { task: 14 });
let question = await answer('Retry', (d) => { d.querySelector('input[value="random"]').checked = true; });
await doing;
check("Retry asks which seed, the first run's ticked", [question.text.startsWith('Retry task #14?'), question.seed],
      [true, 'first']);
check('and queues a copy with the one chosen', [posted, bodies[0]],
      [['/model-manager/queue/retry'], { ids: '14', seed: 'random' }]);
await waitFor('the report', () => text('queue_report'));
check('saying how it went', text('queue_report'), 'Queued 1 copy.');

bodies.length = 0;
doing = act('queue.delete', { task: 14 });
question = await answer('Delete', (d) => { d.querySelector('[data-tick]').checked = true; });
await doing;
check('Delete asks whether the images its run made go too',
      [question.text.includes('Also delete the 7 images its run made, files included'), bodies[0]],
      [true, { ids: '14', with_data: 'true' }]);
check('and says how it went', text('queue_report'), 'Deleted 1 task, and 7 image files.');

bodies.length = 0;
doing = act('queue.delete', { task: 13 });
question = await answer('Cancel');
await doing;
check('a task that made no images is not asked about them; Cancel deletes nothing',
      [question.text.includes('Also delete'), bodies], [false, []]);

// Select, in History: a shift-click's range, a row's click, one question for all.
await tick('queue.selecting', true, { list: 'history' });
await waitFor('the ticks', () => document.querySelectorAll('#queue_history [data-queue-pick]').length === 3);
const pickBox = (id) => document.querySelector(`[data-queue-pick="${id}"]`);
const click = (element, shift = false) => {
    const event = new window.Event('click', { bubbles: true });
    Object.defineProperty(event, 'shiftKey', { value: shift });
    element.dispatchEvent(event);
};
pickBox(15).checked = true;
click(pickBox(15));
pickBox(13).checked = true;
click(pickBox(13), true);
const bar = () => document.getElementById('queue_history_select_bar').textContent.replace(/\s+/g, ' ').trim();
check('a shift-click ticks the range', [[15, 14, 13].map((id) => pickBox(id).checked), bar().startsWith('3 tasks selected')],
      [[true, true, true], true]);
// The select bar is shared with the tabs of your generations: their Save (#130) is theirs, never the Queue's.
check("History's bar keeps its own buttons, and no Save",
      [...document.querySelectorAll('#queue_history_select_bar button')].map((b) => b.textContent.trim()),
      ['Select all on this page', 'Clear', 'Retry...', 'Unhide', 'Delete...']);
asked.length = 0;
await new Promise((resolve) => setTimeout(resolve, 150));
check("a tick does not open the task's details",
      [document.getElementById('mm_meta_modal'), asked.filter((a) => /queue\/tasks\/\d+$/.test(a))], [null, []]);
click(row(14).querySelector('.queue-prompt'));
await new Promise((resolve) => setTimeout(resolve, 150));
// (In a browser Select takes the click on the way down, before the row's action; this DOM has no
// way down, and the action runs too - opening nothing while selecting, as checked here.)
check("selecting, a row's click ticks it rather than opening it",
      [pickBox(14).checked, document.getElementById('mm_meta_modal')], [false, null]);
bodies.length = 0;
const retryTicked = document.querySelector('#queue_history_select_bar [data-action="queue.historyRetrySelected"]');
check("History's bar offers Retry for the ticked", Boolean(retryTicked), true);
if (retryTicked) {
    doing = act('queue.historyRetrySelected');
    question = await answer('Retry');
    await doing;
}
check('Retry asks once for every task ticked', [question.text?.startsWith('Retry 2 tasks?'), bodies[0]],
      [true, { ids: '15,13', seed: 'first' }]);
check('and the ticks go', [...document.querySelectorAll('#queue_history [data-queue-pick]')].some((b) => b.checked), false);
await act('queue.historySelectAll');
check('Select all ticks the page', bar().startsWith('3 tasks selected'), true);
await act('queue.historySelectClear');
check('Clear unticks it', bar().startsWith('0 tasks selected'), true);
// A ticked task the list loses - deleted, hidden elsewhere - is no longer ticked.
await act('queue.historySelectAll');
LISTS.history = LISTS.history.filter((t) => t.id !== 13);
STATUS = { ...STATUS, counts: { ...STATUS.counts, failed: 0 } };
await waitFor('task 13 gone', () => !row(13));
check('a ticked task that leaves the list is no longer ticked', bar().startsWith('2 tasks selected'), true);
await act('queue.historySelectClear');
await tick('queue.selecting', false, { list: 'history' });
await waitFor('no ticks', () => !document.querySelector('#queue_history [data-queue-pick]'));
await tick('queue.selecting', true, { list: 'active' });
await waitFor('Active redrawn', () => rows('active').length);
check('a running task cannot be ticked', document.querySelector('#queue_active [data-queue-pick]'), null);
await tick('queue.selecting', false, { list: 'active' });

// ----------------------------------------------------------------- Cancel
LISTS.active = [task(16, 'running'), task(18, 'pending'), task(19, 'pending')];
LISTS.history = [task(20, 'cancelled', { finished_at: '2026-10-05T13:20:00' }), ...LISTS.history];
STATUS = { ...STATUS, counts: { ...STATUS.counts, pending: 2, cancelled: 1 } };
await waitFor('the pending tasks', () => row(18) && row(20));
const cancelOf = (id) => row(id)?.querySelector('[data-action="queue.cancel"]');
check('a pending task offers Cancel; a running or ended one does not',
      [Boolean(cancelOf(18)), Boolean(cancelOf(16)), Boolean(cancelOf(20))], [true, false, false]);
check('a cancelled task says so, is counted, and can be retried',
      [row(20).querySelector('.queue-status').textContent, text('queue_counts').endsWith('· 1 cancelled'),
       Boolean(row(20).querySelector('[data-action="queue.retry"]'))], ['Cancelled', true, true]);
bodies.length = 0;
posted.length = 0;
if (cancelOf(18)) await act('queue.cancel', { task: 18 });
check('Cancel asks nothing: the task goes to History at once',
      [posted, bodies], [['/model-manager/queue/cancel'], [{ ids: '18' }]]);
check('and says how it went', text('queue_report'), 'Cancelled 1 task.');

// ---------------------------------------------------------------- Run next
const runNextOf = (id) => row(id)?.querySelector('[data-action="queue.runNext"]');
check('a pending task offers Run next; a running or ended one does not',
      [Boolean(runNextOf(18)), Boolean(runNextOf(16)), Boolean(runNextOf(20))], [true, false, false]);
bodies.length = 0;
posted.length = 0;
if (runNextOf(18)) await act('queue.runNext', { task: 18 });
check('Run next asks the queue, with the task', [posted, bodies], [['/model-manager/queue/run-next'], [{ ids: '18' }]]);
check('and says when it runs', text('queue_report'), 'Task #18 runs next, after task #16.');
runNextAnswers = [{ success: true, first: [], after: null, skipped: [], missing: [{ task: 19, prompt: 'uses a plot',
                                                                                    missing: ['X/Y/Z plot'] }] },
                 { success: true, first: [19], after: null, skipped: [], missing: [] }];
bodies.length = 0;
doing = runNextOf(19) ? act('queue.runNext', { task: 19 }) : null;
question = await answer('Run anyway');
await doing;
check("a task whose extensions are gone asks first, as Start does; Run anyway forces it",
      [question.text?.includes('X/Y/Z plot'), bodies], [true, [{ ids: '19' }, { ids: '19', force: 'true' }]]);
check('with nothing running, it runs now', text('queue_report'), 'Task #19 runs now.');
runNextAnswers = [{ success: true, first: [], after: null, skipped: [], missing: [], stopping: true }];
if (runNextOf(19)) await act('queue.runNext', { task: 19 });
check('not while the queue is stopping, and says so', text('queue_report'),
      'The queue is stopping: press Run next once it has stopped.');
// The queue switched off meanwhile: its switch named as a link to it (#320).
runNextAnswers = [{ success: true, first: [], after: null, skipped: [], missing: [], off: true }];
if (runNextOf(19)) await act('queue.runNext', { task: 19 });
const offLink = document.getElementById('queue_report')?.querySelector('[data-action="settings.open"]');
check('the queue off: said, its switch a link opening the settings at it',
      [text('queue_report'), offLink?.tagName, offLink?.dataset.focus],
      ['The queue is off: Queue Tab, in the settings.', 'BUTTON', 'model_manager_queue_enabled']);

LISTS.active = [task(16, 'running'), task(18, 'pending', { ahead: true }), task(19, 'pending')];
STATUS = { ...STATUS, counts: { ...STATUS.counts, pending: 3 } };
await waitFor('task 18 next in line', () => runNextOf(18)?.disabled);
check('a task already next in line has Run next disabled, saying why; the others not',
      [runNextOf(18)?.disabled, runNextOf(18)?.title, runNextOf(19)?.disabled], [true, 'Already next in line', false]);
STATUS = { ...STATUS, counts: { ...STATUS.counts, pending: 2 } };

await tick('queue.selecting', true, { list: 'active' });
await waitFor('Active ticks', () => document.querySelectorAll('#queue_active [data-queue-pick]').length === 2);
await act('queue.activeSelectAll');
const runTicked = document.querySelector('#queue_active_select_bar [data-action="queue.activeRunNextSelected"]');
check("Active's bar offers Run next for the ticked", Boolean(runTicked), true);
bodies.length = 0;
if (runTicked) await act('queue.activeRunNextSelected');
check('one Run next for every task ticked, and the report says them all',
      [bodies, text('queue_report')], [[{ ids: '18,19' }], 'Tasks #18, #19 run next, after task #16.']);
await act('queue.activeSelectAll');
const cancelTicked = document.querySelector('#queue_active_select_bar [data-action="queue.activeCancelSelected"]');
check("Active's bar offers Cancel for the ticked", Boolean(cancelTicked), true);
bodies.length = 0;
if (cancelTicked) await act('queue.activeCancelSelected');
check('one Cancel for every task ticked, never the running one', bodies, [{ ids: '18,19' }]);
await tick('queue.selecting', false, { list: 'active' });
LISTS.active = [task(16, 'running')];
LISTS.history = LISTS.history.filter((t) => t.id !== 20);
STATUS = { ...STATUS, counts: { ...STATUS.counts, pending: 0, cancelled: 0 } };
await waitFor('the lists as they were', () => !row(18) && !row(20));

// ------------------------------------------------------------ Show hidden
const hiddenBox = document.getElementById('queue_history_hidden');
check('with nothing hidden, Show hidden is offered greyed out',
      [hiddenBox.disabled, text('queue_hidden_label')], [true, 'Show hidden']);
STATUS = { ...STATUS, counts: { ...STATUS.counts, hidden: 1 } };
await waitFor('the hidden count', () => !hiddenBox.disabled);
check('it says how many are hidden', text('queue_hidden_label'), 'Show hidden (1)');
asked.length = 0;
await tick('queue.showHidden', true);
await waitFor('the hidden task', () => row(9));
check('ticked, History asks for them too', asked.some((a) => a.includes('which=history') && a.includes('hidden=true')), true);
check('a hidden task is marked, and offers Unhide with the rest',
      [row(9)?.querySelector('.queue-hidden-mark')?.textContent, actions(9)], ['Hidden', ['Unhide', 'Retry...', 'Delete...']]);
check('the others are not marked', row(14)?.querySelector('.queue-hidden-mark'), null);
bodies.length = 0;
posted.length = 0;
if (row(9)) await act('queue.unhide', { task: 9 });
check('Unhide asks nothing', [posted, bodies], [['/model-manager/queue/unhide'], [{ ids: '9' }]]);
check('and says how it went', text('queue_report'), 'Unhid 1 task.');
await tick('queue.selecting', true, { list: 'history' });
await waitFor('History ticks', () => document.querySelectorAll('#queue_history [data-queue-pick]').length === 3);
await act('queue.historySelectAll');
const unhideTicked = document.querySelector('#queue_history_select_bar [data-action="queue.historyUnhideSelected"]');
check("History's bar offers Unhide for the ticked", Boolean(unhideTicked), true);
bodies.length = 0;
if (unhideTicked) await act('queue.historyUnhideSelected');
check('one Unhide for every task ticked', bodies, [{ ids: '15,14,9' }]);
await tick('queue.selecting', false, { list: 'history' });
await tick('queue.showHidden', false);
await waitFor('the hidden task gone', () => !row(9));
STATUS = { ...STATUS, counts: { ...STATUS.counts, hidden: 0 } };

// How many: the ended tasks the status counts - 4 completed - hidden ones left out, not the list's size.
bodies.length = 0;
posted.length = 0;
doing = act('queue.clearHistory');
question = await answer('Clear history');
await doing;
check('Clear history asks first, saying how many, that nothing is deleted',
      [question.text.startsWith('Clear 4 tasks from History?'), question.text.includes('hidden, not deleted'), posted],
      [true, true, ['/model-manager/queue/history/clear']]);
check('and says how it went', text('queue_report'), 'Hid 21 tasks from History.');

// ----------------------------------------------------------------- paging
check('History has its page strip', !!document.querySelector('#queue_history .mm-pagination'), true);
await act('queue.historyPage', { page: 2 });
await waitFor('History page 2', () => rows('history').map((r) => r.dataset.task).join() === '1');
check('a page of History is asked for by number', asked.some((a) => a.includes('which=history&page=2')), true);
check('Active stays on its page', rows('active').map((r) => r.dataset.task), ['16']);

// --------------------------------------------------------------- controls
startAnswers = [{ success: true, started: false,
                  missing: [{ task: 16, prompt: 'a <b>bold</b> prompt', missing: ['Some Extension'] }] }];
posted.length = 0;
act('queue.start');
await waitFor('the question', () => document.querySelector('.queue-dialog'));
const dialog = document.querySelector('.queue-dialog');
if (!dialog) done();
check('Start asks before running tasks whose extensions are gone',
      [dialog.querySelector('.mm-question-list li span')?.textContent.startsWith('#16 '),
       dialog.querySelector('.mm-question-list .mm-question-detail')?.textContent],
      [true, 'Some Extension']);
check('their prompt as text', dialog.querySelector('.mm-question-list b'), null);
[...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click();
await new Promise((resolve) => setTimeout(resolve, 100));
check('Cancel starts nothing', posted, ['/model-manager/queue/start']);

startAnswers = [{ success: true, started: false, missing: [{ task: 16, prompt: 'x', missing: ['Some Extension'] }] },
                { success: true, started: true, missing: [] }];
posted.length = 0;
act('queue.start');
await waitFor('the question again', () => document.querySelector('.queue-dialog'));
[...document.querySelectorAll('.queue-dialog button')].find((b) => b.textContent === 'Run anyway').click();
await waitFor('the forced start', () => posted.length === 2);
check('Run anyway forces it', posted, ['/model-manager/queue/start', '/model-manager/queue/start?force=true']);

// Resume with a paused task whose script is gone since a restart asks as Start does (#168).
resumeAnswers = [{ success: true, acted: false, missing: [{ task: 18, prompt: 'paused', missing: ['Gone Extension'] }] }];
posted.length = 0;
act('queue.resume');
await waitFor('the question on Resume, to cancel', () => document.querySelector('.queue-dialog'));
[...document.querySelectorAll('.queue-dialog button')].find((b) => b.textContent === 'Cancel')?.click();
await new Promise((resolve) => setTimeout(resolve, 100));
check('168. Cancel on Resume\'s question resumes nothing', posted, ['/model-manager/queue/resume']);

resumeAnswers = [{ success: true, acted: false, missing: [{ task: 18, prompt: 'paused', missing: ['Gone Extension'] }] },
                 { success: true, acted: true, missing: [] }];
posted.length = 0;
act('queue.resume');
await waitFor('the question on Resume', () => document.querySelector('.queue-dialog'));
check('168. Resume answered missing: the window Start opens, naming the task and its extension',
      [document.querySelector('.queue-dialog .mm-question-list li span')?.textContent.startsWith('#18 '),
       document.querySelector('.queue-dialog .mm-question-list .mm-question-detail')?.textContent],
      [true, 'Gone Extension']);
[...document.querySelectorAll('.queue-dialog button')].find((b) => b.textContent === 'Run anyway')?.click();
await waitFor('the forced resume', () => posted.length === 2);
check('168. Run anyway resumes it, forced', posted, ['/model-manager/queue/resume', '/model-manager/queue/resume?force=true']);

posted.length = 0;
await act('queue.pause');
await act('queue.resume');
await act('queue.stop');
check("168. Pause's and Resume's titles say what they do now", [button('pause').title, button('resume').title],
      ["Stop after the batch being made, and start no other task. Resume makes the rest of the task, with the seeds it "
       + "would have had. A task with a script, or on img2img's Batch tab, finishes first.",
       'Carry on the paused tasks, then go on with the pending ones']);
check('Pause, Resume and Stop ask the queue', posted,
      ['/model-manager/queue/pause', '/model-manager/queue/resume', '/model-manager/queue/stop']);

// ------------------------------------------------------- what it is doing
const pause = () => [button('pause').hidden, button('pause').disabled, button('pause').textContent.trim()];
STATUS = { ...STATUS, progress: { ...STATUS.progress, state: 'pausing' } };
await waitFor('pausing', () => text('queue_state') === 'Pausing…');
check('pausing, the task still runs: Pause says so, disabled; Resume is not offered yet',
      [...pause(), button('resume').hidden], [false, true, 'Pausing…', true]);
// A task Run next runs under a paused queue reads Pausing… too, its run not
// marked: Pause still pauses it between its batches (#168).
STATUS = { ...STATUS, progress: { ...STATUS.progress, state: 'pausing', run_pausing: false } };
await waitFor('a task Run next runs while paused', () => button('pause').textContent.trim() === 'Pause');
check('168. a task Run next runs under a paused queue: Pause offered, to pause it', [...pause(), button('resume').hidden],
      [false, false, 'Pause', true]);
await waitFor('run while paused', () => text('queue_task')?.includes('% · run while paused'));
check('168. the queue reads Paused, the line saying the task runs while paused',
      [text('queue_state'), text('queue_task')?.includes('% · run while paused')], ['Paused', true]);
STATUS = { ...STATUS, progress: { ...STATUS.progress, run_pausing: true } };
await waitFor('pressed', () => button('pause').textContent.trim() === 'Pausing…');
check('168. pressed: Pausing…, disabled', pause(), [false, true, 'Pausing…']);
// When the task will pause, and why not sooner (Part 7).
const pausingLine = async (progress, ending) => {
    STATUS = { ...STATUS, progress: { ...STATUS.progress, whole: null, runs: 0, run: 0, ...progress } };
    await waitFor(ending, () => text('queue_task')?.endsWith(ending));
    return text('queue_task')?.endsWith(ending) && text('queue_state') === 'Pausing…';
};
check('168. Pausing…, a task that stops between batches, then one that runs whole for each reason',
      [await pausingLine({}, ' · pauses when this batch ends'),
       await pausingLine({ whole: 'script' }, ' · pauses when this task ends: its script runs as one'),
       await pausingLine({ whole: 'batch tab' }, " · pauses when this task ends: img2img's Batch runs as one"),
       await pausingLine({ whole: 'one batch' }, ' · pauses when this task ends: it is one batch'),
       await pausingLine({ whole: 'no seed' }, ' · pauses when this task ends: it has no Seed box to carry the seeds on'),
       await pausingLine({ whole: 'drawn prompt' },
                         ' · pauses when this task ends: its prompt draws from variants or wildcards'),
       await pausingLine({ whole: 'one batch', run: 1, runs: 2 }, ' · pauses when this run ends: it is one batch')],
      [true, true, true, true, true, true, true]);
STATUS = { ...STATUS, progress: { ...STATUS.progress, whole: null, runs: 0, run: 0 } };
STATUS = { ...STATUS, progress: { ...STATUS.progress, state: 'paused', notes: ['ControlNet: 0: could not be restored; its default was used'] } };
await waitFor('paused', () => text('queue_state') === 'Paused');
check('paused: Resume is offered, Pause is not', [button('pause').hidden, button('resume').hidden], [true, false]);
check('inputs a task ran at their defaults are said', text('queue_message'),
      'Task #16: ControlNet: 0: could not be restored; its default was used');
// Paused in the middle (#168): the line names the task and its place; each
// Paused row its own, with its bar; the counts say how many.
const pausedActiveBefore = LISTS.active;
const pausedStatusBefore = STATUS;
const pausedTask = (id, rows, nIter) => task(id, 'paused', { n_iter: nIter, checkpoints: rows });
LISTS.active = [pausedTask(21, [{ checkpoint: 'a.safetensors', modules: [], status: null, error: null, done: 2 }], 4),
                ...pausedActiveBefore.filter((t) => t.status !== 'running')];
STATUS = { ...STATUS, counts: { ...STATUS.counts, paused: 1 },
           progress: { ...STATUS.progress, task_id: null, job: null, notes: [] } };
await waitFor('the paused row', () => row(21)?.querySelector('.queue-paused-at'));
await waitFor('the paused line', () => text('queue_task') === 'Task #21 · paused after 2 of 4 batches');
check('168. one task paused in the middle: the line names it and its place; its row says Paused, its place and bar; '
      + 'the counts say 1 paused',
      [text('queue_task'), row(21)?.querySelector('.queue-status')?.textContent.trim(),
       row(21)?.querySelector('.queue-paused-at')?.textContent.trim(), ...along(21),
       text('queue_counts').includes(' · 1 paused')],
      ['Task #21 · paused after 2 of 4 batches', 'Paused', 'paused after 2 of 4 batches', '50', '50%', true]);
LISTS.active = [LISTS.active[0],
                pausedTask(22, [{ checkpoint: 'a.safetensors', modules: [], status: 'completed', error: null, done: null },
                                { checkpoint: 'b.safetensors', modules: [], status: null, error: null, done: 1 }], 2),
                // Paused by a version before 0.96.5: no place, so nothing to say of it.
                pausedTask(23, [{ checkpoint: 'a.safetensors', modules: [], status: null, error: null, done: null }], 4),
                ...LISTS.active.slice(1)];
STATUS = { ...STATUS, counts: { ...STATUS.counts, paused: 3 } };
await waitFor('two paused', () => text('queue_task')?.startsWith('2 tasks'));
check('168. two tasks paused: the line counts them; each row its own place and bar - a task of two checkpoints '
      + 'paused in run 2 names the run; one with no place says nothing of it',
      [text('queue_task'), row(21)?.querySelector('.queue-paused-at')?.textContent.trim(), ...along(21),
       row(22)?.querySelector('.queue-paused-at')?.textContent.trim(), ...along(22),
       Boolean(row(23)), row(23)?.querySelector('.queue-paused-at') ?? null],
      ['2 tasks paused in the middle · Resume carries them on, oldest first', 'paused after 2 of 4 batches', '50', '50%',
       'paused after 1 of 2 batches of run 2 of 2', '75', '75%', true, null]);
LISTS.active = [pausedTask(24, [{ checkpoint: 'a.safetensors', modules: [], status: 'completed', error: null, done: null },
                                { checkpoint: 'b.safetensors', modules: [], status: null, error: null, done: 0 }], 4),
                ...pausedActiveBefore.filter((t) => t.status !== 'running')];
STATUS = { ...STATUS, counts: { ...STATUS.counts, paused: 1 } };
await waitFor('paused between runs', () => text('queue_task') === 'Task #24 · paused before run 2 of 2');
check('168. paused as run 1 ended: the line and the row say before which run, its bar at run 1\'s end',
      [text('queue_task'), row(24)?.querySelector('.queue-paused-at')?.textContent.trim(), ...along(24)],
      ['Task #24 · paused before run 2 of 2', 'paused before run 2 of 2', '50', '50%']);
LISTS.active = pausedActiveBefore;
STATUS = pausedStatusBefore;
await waitFor('the paused rows gone', () => !row(21) && !row(22) && !row(24));
STATUS = { ...STATUS, progress: { ...STATUS.progress, state: 'running' } };
await waitFor('running again', () => text('queue_state') === 'Running');
check('resumed: Pause is back as it was', [...pause(), button('resume').hidden], [false, false, 'Pause', true]);
const runningStatus = STATUS;
STATUS = { ...STATUS, progress: { ...STATUS.progress, task_id: null, job: null, holding: true } };
await waitFor('the queue holding', () => text('queue_task') === 'Waiting for your own generation to end');
check("waiting for the person's own generation, the status line says so",
      text('queue_task'), 'Waiting for your own generation to end');
STATUS = runningStatus;
await waitFor('the task again', () => text('queue_task')?.startsWith('Task #'));
STATUS = { success: true, running: false, counts: { pending: 0, running: 0, completed: 4, stopped: 0, failed: 1 },
           progress: { state: 'stopped', task_id: null, job: null, notes: [], error: null } };
await waitFor('stopped', () => text('queue_state') === 'Stopped');
check('stopped with nothing pending: nothing to start or stop',
      [button('start').disabled, button('pause').hidden, button('resume').hidden, button('stop').disabled, text('queue_task')],
      [true, true, true, true, '']);

// A poll that finds nothing changed writes nothing.
const changes = [];
const observer = new window.MutationObserver((records) => changes.push(...records));
observer.observe(document.querySelector('.queue-bar'), { childList: true, subtree: true, attributes: true, characterData: true });
await new Promise((resolve) => setTimeout(resolve, 200));
observer.disconnect();
check('a poll that finds nothing changed writes nothing', changes.length, 0);

// ------------------------------------------------------------- what a row says (#432)
// Took only where it measures the run: a stopped task's end may be the next
// start's time, and a cancelled one never started. img2img's tab by Forge's
// number - its own tab the row's head already - and its denoising strength.
const saved = LISTS.history;
LISTS.history = [
    // A txt2img task the server would send neither for: the row reads them for img2img alone.
    task(40, 'completed', { started_at: '2026-10-05T12:00:00', finished_at: '2026-10-05T12:00:00',
                            img2img_tab: 2, denoising: 0.4 }),
    task(41, 'completed', { started_at: '2026-10-05T12:00:00', finished_at: '2026-10-05T13:03:20' }),
    task(42, 'stopped', { started_at: '2026-10-05T12:00:00', finished_at: '2026-10-07T09:00:00' }),
    task(43, 'cancelled', { finished_at: '2026-10-05T12:10:00' }),
    task(44, 'completed', { mode: 'img2img', img2img_tab: 2, denoising: 0.75 }),
    task(45, 'completed', { mode: 'img2img', img2img_tab: 0, denoising: 0.5 }),
    task(49, 'completed', { mode: 'img2img', img2img_tab: 5, denoising: 0.3 }),
    task(46, 'completed', { cfg: 7.500000000000001 }),
    // A server from before 0.82.0 sends no CFG.
    task(47, 'completed', { cfg: undefined }),
    task(48, 'completed', { started_at: '2026-10-05T12:00:00', finished_at: '2026-10-05T11:00:00' }),
];
await act('queue.historyPage', { page: 1 });
await waitFor('the rows of what a row says', () => row(40) && row(48));
if (!row(40) || !row(48)) done();
const took = (id) => facts(id).filter((f) => f.startsWith('took '));
check('took: under a second, past an hour', [took(40), took(41)], [['took under 1 s'], ['took 1 h 3 min']]);
check('a stopped task says when it started and ended, not how long it took',
      [facts(42).some((f) => f.startsWith('started ')), facts(42).some((f) => f.startsWith('ended ')), took(42)],
      [true, true, []]);
check('a cancelled task never started: no start, no took',
      [facts(43).some((f) => f.startsWith('started ')), took(43)], [false, []]);
check('an end before its start says nothing of how long', took(48), []);
check("an img2img task names its tab and its denoising strength, after its size",
      facts(44).slice(2, 5), ['832×1216', 'Inpaint', 'denoising 0.75']);
check("img2img's own tab is the row's head: no tab fact, the denoising strength still",
      [facts(45).includes('img2img'), facts(45).includes('denoising 0.5')], [false, true]);
check('a txt2img task has neither', facts(40).some((f) => f.startsWith('denoising') || f === 'Inpaint'), false);
check("Forge's last mode by its name", facts(49).includes('Batch'), true);
check('CFG is said to two decimals at most', facts(46).includes('CFG 7.5'), true);
check('a row a server sends no CFG with says none', facts(47).some((f) => f.startsWith('CFG')), false);
LISTS.history = saved;
await act('queue.historyPage', { page: 2 });
await waitFor('History page 2 as it was', () => rows('history').map((r) => r.dataset.task).join() === '1');

// ------------------------------------------------------------- the tab hidden
tabButton.classList.remove('selected');
await new Promise((resolve) => setTimeout(resolve, 100));
asked.length = 0;
await new Promise((resolve) => setTimeout(resolve, 200));
check('nothing is asked while the tab is hidden', asked, []);
LISTS.active = [];
tabButton.classList.add('selected');
await waitFor('the lists read again', () => asked.some((a) => a.includes('which=active')));
await waitFor('Active redrawn', () => !rows('active').length);
check('opened, the lists are read again', text('queue_active'),
      'No task is waiting. Press Queue beside Generate, in txt2img or img2img, to add one.');

done();
