// "I'm feeling lucky" in the Civitai Browser (#102).
//
// Ticked, Search becomes Draw: a page of models drawn at random from those
// Civitai's own filters allow. What a draw cannot use - the text, the sort,
// the checks made here - is greyed out and not sent, and keeps what it holds
// for when the box is unticked. Its page strip is cb_drawn_pages_test's (#275).
import { ROOT, act, checker, mountTab, startTab, tick } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_civitai_browser.py');
const { check, waitFor, done } = checker();

const asked = [];
const forgotten = [];       // each Start over the server was asked for
let drawn = null;           // what the next draw answers
let gate = null;            // held, the draw waits after its progress line
globalThis.fetch = async (url, options = {}) => {
    const href = String(url);
    if (href.includes('/random/forget')) {
        forgotten.push(options.method || 'GET');
        return { ok: true, json: async () => ({ success: true }) };
    }
    if (!href.includes('/model-manager/civitai/models')) {
        return { ok: true, json: async () => ({ success: true }) };
    }
    asked.push({ url: new URL(href, 'http://webui'), signal: options.signal });
    const stream = (lines) => {
        const queue = lines.map((l) => new TextEncoder().encode(JSON.stringify(l) + '\n'));
        return { ok: true, body: { getReader: () => ({
            read: async () => {
                if (queue.length === 1 && gate) await gate.promise;
                if (options.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
                return queue.length ? { done: false, value: queue.shift() } : { done: true };
            },
            cancel: async () => {},
        }) } };
    };
    if (href.includes('/random')) {
        return stream([{ type: 'meta', pageSize: 20 },
                       { type: 'progress', asked: 3500, found: 7, requests: 2, listing: 0 },
                       { type: 'done', models: drawn.models, draw: drawn.draw }]);
    }
    if (href.includes('/stream')) {
        return stream([{ type: 'meta', pageSize: 20 }, { type: 'done', nextCursor: null, filterStats: {} }]);
    }
    return { ok: true, json: async () => ({ success: true, models: [], nextCursor: 'next', pageSize: 20 }) };
};

await startTab('civitaiBrowser');
document.dispatchEvent(new window.Event('DOMContentLoaded'));

const $ = (id) => document.getElementById(id);
const status = () => $('cb_status').textContent;
const change = (id, on) => { $(id).checked = on; $(id).dispatchEvent(new window.Event('change', { bubbles: true })); };
const model = (n) => ({ id: n, name: `M${n}`, type: 'LORA', stats: {}, creator: {},
                        modelVersions: [{ id: n * 10, images: [], files: [] }] });
const cards = () => document.querySelectorAll('#cb_grid .model-card').length;
const pageStrip = () => document.querySelectorAll('#cb_grid .mm-page-num').length;

// ------------------------------------------------------------------ the box
const row = $('cb_save_search_btn').parentElement;
const kids = (el) => Array.from(el?.children || []).map((c) => c.id);
// The toolbar's buttons since #497: the lucky set (#281), Select alone - its
// bar on the status line under the toolbar - then Save Search, what it says
// to a screen reader, and Search.
check('the toolbar\'s buttons: the lucky set, Select, then Reset filters, Save Search and Search',
      [row?.classList.contains('filter-tool-buttons'), kids(row)],
      [true, ['cb_lucky_set', 'cb_select_label', 'cb_reset_btn', 'cb_save_search_btn', 'cb_save_search_btn_said', 'cb_search_btn']]);
check('the lucky set holds the box and Start over; Select stands alone, in no set',
      [kids($('cb_lucky_set')), $('cb_select_set'), $('cb_select_label')?.closest('.filter-buttons-set')],
      [['cb_lucky_label', 'cb_start_over_btn'], null, null]);
check('the status line is a row of its own under the toolbar, Select\'s bar at its end',
      [$('cb_status')?.parentElement?.classList.contains('filter-status-row'), kids($('cb_status')?.parentElement),
       $('cb_status')?.parentElement?.previousElementSibling?.classList.contains('filter-toolbar')],
      [true, ['cb_status', 'cb_select_bar'], true]);
check('saying what it is', $('cb_lucky_label').textContent.replace(/\s+/g, ' ').trim(), "I'm feeling lucky");
check('unticked at first, Search a search', [$('cb_lucky').checked, $('cb_search_btn').textContent], [false, 'Search']);
const startOver = () => $('cb_start_over_btn');
check('Start over is not shown while the box is unticked', startOver()?.style.display, 'none');

// Set up a search a draw has to leave alone.
$('cb_search').value = 'cats';
$('cb_sort').value = 'Newest';
$('cb_min_size').value = '2';
const loraRow = document.querySelector('#cb_type_panel input[value="LORA"]');
loraRow.checked = true;
loraRow.dispatchEvent(new window.Event('change', { bubbles: true }));
$('cb_base_model').value = 'Pony';
$('cb_period').value = 'Week';
change('cb_require_prompt', true);
change('cb_sfw_only', true);
check('the paid switch is there, to press Only before the draw (#385, #437)', Boolean($('cb_paid_only')), true);
if ($('cb_paid_only')) change('cb_paid_only', true);
check('and Only pressed', $('cb_paid_only')?.checked, true);
const parts = ['show', 'hide', 'only'];
check('the SFW banner shows while its box is in force', $('cb_sfw_only_banner').style.display, 'flex');

// ------------------------------------------------------------ ticked
tick('civitaiBrowser.feelingLucky', true);
check('Search becomes Draw', $('cb_search_btn').textContent, 'Draw');
check('Start over shows beside it, disabled while nothing has been drawn, saying why',
      [startOver()?.style.display, startOver()?.disabled, startOver()?.title],
      ['', true, 'Nothing drawn yet: there is nothing to start over from.']);
const setAside = ['cb_search', 'cb_sort', 'cb_min_size', 'cb_max_size', 'cb_require_prompt', 'cb_sfw_only'];
check('what a draw cannot use is disabled', setAside.map((id) => $(id).disabled), setAside.map(() => true));
// False where the holder is not there, so the code before fails a check rather than the suite.
const greyed = (el) => el?.classList.contains('filter-disabled') ?? false;
check('and greyed out: the text, the sort, the size, both post-processing options',
      [greyed($('cb_search').closest('.filter-search')), greyed($('cb_sort')),
       greyed($('cb_min_size').closest('.filter-captioned')), greyed($('cb_require_prompt').closest('label')),
       greyed($('cb_sfw_only_label'))], [true, true, true, true, true]);
check('saying why', $('cb_sort').title.startsWith("Not used while I'm feeling lucky"), true);
// The Sort menu (#497): its Sort section's choices disabled, saying why; its
// Period section's not; the button, still pressable, names both.
$('cb_sort_menu_btn')?.dispatchEvent(new window.Event('click', { bubbles: true }));
const sortChoices = (select) => [...document.querySelectorAll(`#cb_sort_menu_list button[data-select="${select}"]`)];
check('the Sort menu: the Sort section\'s choices disabled, saying why, Period\'s not, the button pressable',
      [sortChoices('cb_sort').length > 0 && sortChoices('cb_sort').every((b) => b.disabled
           && b.title.startsWith("Not used while I'm feeling lucky")),
       sortChoices('cb_period').length > 0 && sortChoices('cb_period').every((b) => !b.disabled),
       $('cb_sort_menu_btn')?.disabled, $('cb_sort_menu_btn')?.querySelector('.filter-menu-choice')?.textContent,
       $('cb_sort_menu_btn')?.title],
      [true, true, false, 'Newest, Week', "Sort Newest, Week\nSort: Not used while I'm feeling lucky is ticked."]);
document.body.dispatchEvent(new window.Event('click', { bubbles: true }));
check('keeping what they hold', [$('cb_search').value, $('cb_require_prompt').checked, $('cb_min_size').value],
      ['cats', true, '2']);
const used = ['cb_type_several', 'cb_base_model', 'cb_nsfw', 'cb_period', 'cb_tag_input'];
check('what Civitai filters on itself stays usable', used.map((id) => $(id).disabled), used.map(() => false));
check('Period, beside Sort, is not greyed with it', greyed($('cb_period')), false);
check('the SFW banner goes: nothing it describes is in force', $('cb_sfw_only_banner').style.display, 'none');
// A draw picks its page from every match: Hide paid and Early Access models
// is set aside like the size range, not applied after (#385).
// Each part on its own label: the pointer shows the part's tooltip, not the holder's.
check('the paid switch is set aside too: each part disabled, greyed and saying why, Only still pressed',
      [parts.map((part) => $(`cb_paid_${part}`)?.disabled), $('cb_paid_switch') && greyed($('cb_paid_switch')),
       parts.map((part) => $(`cb_paid_${part}_label`) && greyed($(`cb_paid_${part}_label`))),
       parts.map((part) => $(`cb_paid_${part}_label`)?.title.startsWith("Not used while I'm feeling lucky")),
       $('cb_paid_only')?.checked],
      [[true, true, true], true, [true, true, true], [true, true, true], true]);

// ------------------------------------------------------------- a draw
drawn = { models: [model(1), model(2)],
          draw: { asked: 250, requests: 2, listed: false, matches: 600000, rate_limited: false, stopped: false } };
let release;
gate = { promise: new Promise((resolve) => { release = resolve; }) };
asked.length = 0;
act('civitaiBrowser.search');
await waitFor('the draw to report progress', () => status().includes('3,500 ids'));
check('the status line follows the draw', status(),
      'Drawing models at random: asked Civitai about 3,500 ids, found 7 of 20...');
check('the grid says what it waits on', $('cb_grid').textContent.includes('Drawing models at random'), true);
gate = null;
release();
await waitFor('the draw to finish', () => status().startsWith('Drew'));
const sent = asked[0].url;
check('Draw asks for a draw', sent.pathname, '/model-manager/civitai/models/random');
check('with Civitai\'s own filters', [sent.searchParams.get('types'), sent.searchParams.get('base_models'),
                                      sent.searchParams.get('period')], ['LORA', 'Pony', 'Week']);
check('and nothing a draw cannot use',
      ['query', 'sort', 'require_prompt', 'sfw_only', 'min_size_gb', 'cursor', 'paid', 'hide_paid'].filter((k) => sent.searchParams.has(k)), []);
check('the models drawn fill the grid', cards(), 2);
check('with a page strip of one page: the pages drawn, not a search\'s (#275)', pageStrip(), 1);
check('the status line says what it cost', status(),
      'Drew 2 models at random from about 600,000 that match - 250 ids asked in 2 requests');

// What a draw leaves out (#191): the models shown before, and the library's.
drawn = { models: [model(6), model(7)],
          draw: { asked: 250, requests: 2, listed: false, matches: 600000, rate_limited: false, stopped: false,
                  shown_before: 40, in_library: 1060, shown_total: 42 } };
$('cb_status').textContent = '';
act('civitaiBrowser.search');
await waitFor('the draw', () => status().startsWith('Drew'));
check('the status line says what it left out', status(),
      'Drew 2 models at random from about 600,000 that match - 250 ids asked in 2 requests. '
      + 'Left out: 40 seen before, 1,060 in your library');
check('Start over can be pressed now, saying what it forgets',
      [startOver()?.disabled, startOver()?.title],
      [false, 'Forget the 42 models drawn so far, and their pages, so they can be drawn again.']);
if (startOver()) {
    act('civitaiBrowser.startOver');
    await waitFor('Start over', () => forgotten.length === 1);
    await waitFor('the status', () => status().startsWith('Forgot'));
}
check('it asks the server to forget them, by POST', forgotten, ['POST']);
check('says so', status(), 'Forgot the 42 models drawn so far, and their pages: they can be drawn again.');
check('and has nothing left to forget', startOver()?.disabled, true);

async function drawWith(draw, models = []) {
    drawn = { models, draw: { asked: 0, requests: 1, listed: false, matches: null, rate_limited: false,
                              stopped: false, ...draw } };
    $('cb_status').textContent = '';
    act('civitaiBrowser.search');
    await waitFor('the draw', () => status() && !status().startsWith('Drawing'));
    return status();
}
check('a small set, drawn from all of it',
      await drawWith({ listed: true, matches: 150 }, [model(3)]), 'Drew 1 models at random from all 150 these filters match');
check('fewer than a page: all of them',
      await drawWith({ listed: true, matches: 2 }, [model(3), model(4)]), 'All 2 models these filters match, in random order');
check('none', await drawWith({ listed: true, matches: 0 }), 'No models match these filters.');
check('every match left out',
      await drawWith({ listed: true, matches: 0, left_out_matches: 35, shown_before: 35, shown_total: 35 }),
      'All 35 models these filters match are left out: seen before, or in your library. '
      + 'Start over to draw them again.');
check('Civitai limiting requests says to wait, and press Draw again',
      (await drawWith({ asked: 3500, requests: 3, rate_limited: true }, [model(5)])).endsWith(
          'Civitai is limiting requests, so the draw stopped early; wait a moment, then press Draw again.'), true);

// ---------------------------------------------- a search supersedes a draw
gate = { promise: new Promise((resolve) => { release = resolve; }) };
asked.length = 0;
act('civitaiBrowser.search');
await waitFor('the draw to start', () => status().includes('3,500 ids'));
const pending = asked[0].signal;

// ------------------------------------------------------------ unticked
tick('civitaiBrowser.feelingLucky', false);
check('Draw is Search again', $('cb_search_btn').textContent, 'Search');
check('and Start over goes', startOver()?.style.display, 'none');
check('the text, the sort and the size come back',
      ['cb_search', 'cb_sort', 'cb_min_size', 'cb_max_size', 'cb_require_prompt'].map((id) => $(id).disabled),
      [false, false, false, false, false]);
check('with their tooltips as they were', [$('cb_search').closest('.filter-search')?.title, $('cb_sort').title], ['', '']);
check('the paid switch comes back as it was, Only still pressed, each tooltip its own again',
      [parts.map((part) => $(`cb_paid_${part}`)?.disabled), $('cb_paid_switch') && greyed($('cb_paid_switch')),
       $('cb_paid_only')?.checked, parts.map((part) => $(`cb_paid_${part}_label`)?.title.startsWith('Not used'))],
      [[false, false, false], false, true, [false, false, false]]);
check('SFW images follows Include NSFW models again: usable while it is unticked', $('cb_sfw_only').disabled, false);
change('cb_nsfw', true);
check('and greyed while it is ticked', $('cb_sfw_only').disabled, true);
change('cb_nsfw', false);

act('civitaiBrowser.search');
gate = null;
release();
await waitFor('the search', () => status().startsWith('Showing'));
check('the draw still coming was called off', pending.aborted, true);
check('Search is a search again, with the text it kept',
      [asked[1].url.pathname.includes('/random'), asked[1].url.searchParams.get('query')], [false, 'cats']);

done();
