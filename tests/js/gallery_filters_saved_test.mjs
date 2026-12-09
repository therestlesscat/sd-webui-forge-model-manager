// The Civitai Images tab's saved filter (#481's follow-up 2): each mode's
// Filters kept in the browser by the icon beside Filters, and put back at the
// next page load.
//
// One page load: the tab is imported once a process, so both modes' saved
// filters are in the browser before the tab starts, each holding a value its
// list no longer has. The first browse and the first draw send them as saved,
// before any list is asked; once Filters opens, a value no longer listed is
// dropped, and the grid is asked again where that changed what is sent. Save
// writes the mode's ticked values - in Civitai mode the panel's, applied in the
// same press - and nothing filtered or picked forgets it. A storage that
// refuses says so, the filter still applied.
import { readFileSync } from 'node:fs';
import { ROOT, act, checker, mountTab, press, startTab } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_gallery.py');
const { check, waitFor, done } = checker();

const LIBRARY_KEY = 'mm_gallery_filters_library';
const CIVITAI_KEY = 'mm_gallery_filters_civitai';
localStorage.setItem(LIBRARY_KEY, JSON.stringify({ v: 1, base_models: ['SDXL 1.0', 'Gone XL'], types: ['Gone type'],
                                                   models: [[40, 'A LoRA']] }));
localStorage.setItem(CIVITAI_KEY, JSON.stringify({ v: 1, base_models: ['Illustrious', 'Gone Civ'], media: ['video'] }));

const stored = (id) => ({
    kind: 'image',
    image: { id, url: `https://image.civitai.com/x/original=true/${id}.jpeg`, width: 1024, height: 1536, mm_level: 1,
             meta: { prompt: `a cat ${id}` } },
    model: { id: 40, name: 'A LoRA', model_type: 'LORA' }, version: { id: 400, name: 'v1', base_model: 'SDXL 1.0' },
});
const drawn = (id) => ({ id, url: `https://image.civitai.com/x/original=true/${id}.jpeg`, width: 832, height: 1216,
                         baseModel: 'Illustrious', type: 'image', mm_level: 1, meta: { prompt: `a harbour ${id}` } });
const streamed = (lines) => new Response(new ReadableStream({
    start(controller) {
        const encoder = new TextEncoder();
        for (const line of lines) controller.enqueue(encoder.encode(JSON.stringify(line) + '\n'));
        controller.close();
    },
}), { headers: { 'content-type': 'application/x-ndjson' } });

const browses = [];
const draws = [];
const filtersAsked = [];
const enumsAsked = [];
let browseEmpty = false;      // the browse answering nothing at all: a filter that matches no image
let drawEmpty = false;        // a part that finds no image
let nextId = 1000;
globalThis.fetch = async (url) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body, headers: { get: () => 'application/json' } });
    if (href.includes('/model-manager/gallery/draw')) {
        const params = new URL(href, 'http://webui').searchParams;
        draws.push(params);
        if (draws.length > 20) return streamed([{ type: 'result', result: { success: false, error: 'too many', draw: {} } }]);
        const count = Number(params.get('count'));
        const images = drawEmpty ? [] : Array.from({ length: count }, () => drawn(nextId++));
        const draw = { seed: 4242, place: Number(params.get('place')) + 100, count, requests: 1, drawn: images.length,
                       shown: images.length, hidden_level: 0, hidden_promptless: 0, ended: '' };
        return streamed([{ type: 'images', images, draw }, { type: 'result', result: { success: true, images: [], draw, ended: '' } }]);
    }
    if (href.includes('/model-manager/gallery/browse')) {
        browses.push(new URL(href, 'http://webui').searchParams);
        if (browseEmpty) {
            return reply({ success: true, seed: 123, more: false, scope: { count: 0 }, tiles: [],
                           state: { total: 0, filtered: 0, hidden_nsfw: 0, nsfw_count: 0, safe_count: 0 } });
        }
        return reply({ success: true, seed: 123, more: false, scope: { count: 2 }, tiles: [stored(1), stored(2)],
                       state: { total: 2, filtered: 2, hidden_nsfw: 0, nsfw_count: 0, safe_count: 2 } });
    }
    if (href.includes('/model-manager/gallery/seed')) return reply({ success: true, seed: 5151 });
    if (href.includes('/model-manager/civitai/enums')) {
        enumsAsked.push(href);
        return reply({ success: true, model_types: [], base_models: ['SDXL 1.0', 'Illustrious', 'Flux.1 D'] });
    }
    if (href.includes('/model-manager/gallery/filters')) {
        filtersAsked.push(href);
        return reply({ success: true, base_models: ['SDXL 1.0', 'Pony'], commercial: ['None', 'Image'],
                       types: ['LORA', 'Checkpoint'], media: ['image', 'video'] });
    }
    if (href.includes('/model-manager/ui-options')) {
        return reply({ success: true, samplers: [], schedulers: [], gallery_hide_nsfw: true });
    }
    return reply({ success: true });
};

window.innerHeight = 712;
Object.defineProperty(document.getElementById('gal_grid'), 'clientWidth', { value: 1000 });

await startTab('gallery');
// The grid's end out of sight: a part is drawn when asked, not on and on.
document.getElementById('gal_sentinel').getBoundingClientRect = () => ({ top: 1e9 });
const $ = (id) => document.getElementById(id);
const tileEls = () => [...document.querySelectorAll('#gal_grid .gen-set')];
const modeBox = (value) => document.querySelector(`#gal_mode input[value="${value}"]`);
const asked = (params, key) => JSON.parse(params?.get(key) || 'null');
const filtersText = () => $('gal_filters')?.textContent.trim();
const panel = () => $('gal_filters_panel');
const openFilters = () => $('gal_filters').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
const closeFilters = () => document.body.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const saved = (key) => JSON.parse(localStorage.getItem(key) || 'null');
const said = () => $('gal_filters_said')?.textContent;

await waitFor('Library mode\'s first browse', () => browses.length === 1 && tileEls().length === 2);

// ------------------------------------------------------------- Library mode
check('the first browse sends the saved filter as saved, its picked model too',
      [asked(browses[0], 'base_models'), asked(browses[0], 'types'), asked(browses[0], 'model_ids')],
      [['SDXL 1.0', 'Gone XL'], ['Gone type'], [40]]);
check('no list asked at load', filtersAsked.length, 0);
check('the Filters button names the saved filter before the lists come', filtersText(), 'Filters (Model, Base model, Type)');

openFilters();
await waitFor('the lists come', () => filtersAsked.length === 1 && !!panel()?.querySelector('.gen-filter-row'));
await waitFor('asked again, as what is sent changed', () => browses.length === 2);
check('a saved value no longer listed is dropped; every saved type gone, Type is unfiltered',
      [asked(browses[1], 'base_models'), browses[1]?.has('types'), asked(browses[1], 'model_ids')],
      [['SDXL 1.0'], false, [40]]);
check('the Filters button says what is now on', filtersText(), 'Filters (Model, Base model)');
check('the panel shows the saved ticks', [...panel().querySelectorAll('input[data-filter="base_models"]')]
      .map((box) => [box.dataset.value, box.checked]), [['SDXL 1.0', true], ['Pony', false]]);
check('Type, every saved value gone, shows every box ticked', [...panel().querySelectorAll('input[data-filter="types"]')]
      .map((box) => box.checked), [true, true]);
check('the model picked is shown in the panel with its name',
      !!panel().querySelector('[data-action="gallery.unpickModel"][data-model="40"]'), true);

// A filter matching nothing: the empty grid says the filters are why.
browseEmpty = true;
act('gallery.refresh');
await waitFor('the empty browse', () => browses.length === 3 && /^No image/.test($('gal_status')?.textContent || ''));
check('an empty grid under a filter names the filters', $('gal_status')?.textContent,
      'No image matches the filters: open Filters to change them.');
browseEmpty = false;
act('gallery.refresh');
await waitFor('the images again', () => browses.length === 4 && tileEls().length === 2);

// The icon: a disk, the tick in its place once saved - the stylesheet's to swap them.
{
    const css = readFileSync(`${ROOT}/style.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = (selector) => css.split('}').map((part) => part.split('{'))
        .find(([selectors]) => selectors.split(',').map((one) => one.trim()).includes(selector))?.[1] || '';
    check('the stylesheet hides the tick, and once saved the disk, and shows the tick',
          [/display:\s*none/.test(rule('#gallery_app .gal-filters-save .gal-save-tick')),
           /display:\s*none/.test(rule('#gallery_app .gal-filters-save.gal-saved .gal-save-disk')),
           /display:\s*inline/.test(rule('#gallery_app .gal-filters-save.gal-saved .gal-save-tick'))], [true, true, true]);
    // Its colour once saved in dark mode too: the die's .dark grey comes later in the file at the same weight.
    check('the saved tick takes the theme\'s colour in light and dark',
          /--primary-500/.test(rule('#gallery_app .gal-filters-save.gal-saved[type="button"]'))
          && rule('#gallery_app .gal-filters-save.gal-saved[type="button"]')
             === rule('.dark #gallery_app .gal-filters-save.gal-saved[type="button"]'), true);
    check('what Save says is out of sight, for a screen reader', /clip:\s*rect\(0 0 0 0\)/.test(rule('#gallery_app .gal-said')), true);
}
// What a break leaves without a Save to press fails a check, not the suite.
try {
// Save: the ticked values and the model picked. Its press closes the panel, as any click outside it does.
openFilters();
await waitFor('the panel open', () => !panel().hidden && !!panel().querySelector('.gen-filter-row'));
act('gallery.saveFilters');
check('Save in Library mode closes the panel', panel().hidden, true);
openFilters();
await waitFor('the panel open again', () => !panel().hidden && !!panel().querySelector('.gen-filter-row'));
check('Save in Library mode keeps its ticked values and its model', saved(LIBRARY_KEY),
      { v: 1, base_models: ['SDXL 1.0'], models: [[40, 'A LoRA']] });
check('Save says so, and the icon shows its tick', [said(), $('gal_filters_save')?.classList.contains('gal-saved')],
      ['Filters saved', true]);
await waitFor('the tick gone after a moment', () => !$('gal_filters_save')?.classList.contains('gal-saved'));
check('Save in Library mode leaves Civitai mode\'s saved filter as it was', saved(CIVITAI_KEY),
      { v: 1, base_models: ['Illustrious', 'Gone Civ'], media: ['video'] });
// Every box ticked, but a model still picked: the filter is kept.
act('gallery.filtersOff');
await waitFor('browsed without the base model', () => browses.length === 5);
act('gallery.saveFilters');
check('every box ticked with a model picked: the model kept', saved(LIBRARY_KEY), { v: 1, models: [[40, 'A LoRA']] });
act('gallery.unpickModel', { model: '40' });
await waitFor('browsed without the model', () => browses.length === 6);
act('gallery.saveFilters');
check('nothing filtered and nothing picked: Library mode\'s saved filter forgotten', localStorage.getItem(LIBRARY_KEY), null);
closeFilters();

// ------------------------------------------------------------- Civitai mode
press(modeBox('civitai'));
await waitFor('Civitai mode\'s first draw', () => draws.length === 1 && tileEls().length > 0);
check('the first draw sends the saved filter as saved, before Civitai\'s list is asked',
      [asked(draws[0], 'base_models'), asked(draws[0], 'media'), enumsAsked.length],
      [['Illustrious', 'Gone Civ'], ['video'], 0]);
check('Apply off: the saved filter is what is drawn', $('gal_filters_apply')?.disabled, true);
openFilters();
await waitFor('Civitai\'s list comes', () => enumsAsked.length === 1 && !!panel()?.querySelector('.gen-filter-row'));
await waitFor('drawn again, as what is sent changed', () => draws.length === 2);
check('the value no longer listed dropped; images or videos kept',
      [asked(draws[1], 'base_models'), asked(draws[1], 'media')], [['Illustrious'], ['video']]);
check('Apply still off: the panel shows what is drawn', $('gal_filters_apply')?.disabled, true);

// Save with a tick waiting: applied and saved in one press, one draw.
const flux = panel().querySelector('input[data-filter="base_models"][data-value="Flux.1 D"]');
flux.checked = true;
flux.dispatchEvent(new window.Event('change', { bubbles: true }));
check('a tick waits for Apply', [$('gal_filters_apply')?.disabled, draws.length], [false, 2]);
act('gallery.saveFilters');
await waitFor('Save\'s draw', () => draws.length === 3);
check('Save in Civitai mode draws the ticks shown, once', asked(draws[2], 'base_models'), ['Flux.1 D', 'Illustrious']);
check('and saves them', saved(CIVITAI_KEY), { v: 1, base_models: ['Flux.1 D', 'Illustrious'], media: ['video'] });
check('Apply off again after Save', $('gal_filters_apply')?.disabled, true);
await sleep(100);
check('one draw for Save, none more', draws.length, 3);

// A storage that refuses: said, and the filter still applied.
await waitFor('Save\'s tick gone', () => !$('gal_filters_save')?.classList.contains('gal-saved'));
const refuse = localStorage.setItem;
localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
$('gal_filters_said').textContent = '';
act('gallery.saveFilters');
check('a storage that refuses: "Could not save the filters", no tick',
      [said(), $('gal_filters_save')?.classList.contains('gal-saved')], ['Could not save the filters', false]);
check('the filter still applied', filtersText(), 'Filters (Base model, Images and videos)');
await sleep(100);
check('Save with nothing waiting draws nothing', draws.length, 3);
localStorage.setItem = refuse;
check('the saved filter as it was before the refusal', saved(CIVITAI_KEY),
      { v: 1, base_models: ['Flux.1 D', 'Illustrious'], media: ['video'] });

// A draw that finds nothing under a filter says the filters may be why.
drawEmpty = true;
act('gallery.refresh');
await waitFor('the empty draw', () => draws.length === 4 && /^No image/.test($('gal_status')?.textContent || ''));
check('Civitai mode\'s empty text names the filters while one is applied', $('gal_status')?.textContent,
      'No image found in this part: scroll down to draw more, press the die beside the seed for other images, change the '
      + 'filters, or pick a longer period under Uploaded.');
drawEmpty = false;

} catch (error) {
    check('Save, in each mode', String(error), null);
}

done();
