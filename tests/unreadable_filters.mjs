// One page load of the Civitai Images tab with a saved filter it cannot use in
// each mode (#481's follow-up 2): the server refuses a commercial use, a media
// or a model id it does not know with a 400, so a key a later version, a hand
// edit or a broken write left in the browser would keep the tab from loading.
// Checked at start, forgotten when it fails, and nothing of it sent.
//
// The tab is imported once a process, so each pair of keys is a suite of its
// own: tests/js/gallery_filters_unreadable*_test.mjs. Not a suite itself, so it
// sits outside tests/js, where the runner looks for suites.
import { checker, mountTab, press, startTab } from './js/harness.mjs';

/**
 * @param {{raw: string, what: string}} library - Library mode's saved key as the browser holds it, and what is wrong with it
 * @param {{raw: string, what: string}} civitai - Civitai mode's
 */
export async function unreadableLoad(library, civitai) {

    const { window, document } = mountTab('model_manager/ui/tab_gallery.py');
    const { check, waitFor, done } = checker();

    const LIBRARY_KEY = 'mm_gallery_filters_library';
    const CIVITAI_KEY = 'mm_gallery_filters_civitai';
    localStorage.setItem(LIBRARY_KEY, library.raw);
    localStorage.setItem(CIVITAI_KEY, civitai.raw);

    const warned = [];
    const warn = console.warn;
    console.warn = (...args) => { warned.push(args.join(' ')); };

    const stored = (id) => ({
        kind: 'image',
        image: { id, url: `https://image.civitai.com/x/original=true/${id}.jpeg`, width: 1024, height: 1536, mm_level: 1,
                 meta: { prompt: `a cat ${id}` } },
        model: { id: 40, name: 'A LoRA', model_type: 'LORA' }, version: { id: 400, name: 'v1', base_model: 'SDXL 1.0' },
    });
    const streamed = (lines) => new Response(new ReadableStream({
        start(controller) {
            const encoder = new TextEncoder();
            for (const line of lines) controller.enqueue(encoder.encode(JSON.stringify(line) + '\n'));
            controller.close();
        },
    }), { headers: { 'content-type': 'application/x-ndjson' } });

    const browses = [];
    const draws = [];
    globalThis.fetch = async (url) => {
        const href = String(url);
        const reply = (body) => ({ ok: true, status: 200, json: async () => body, headers: { get: () => 'application/json' } });
        if (href.includes('/model-manager/gallery/draw')) {
            draws.push(new URL(href, 'http://webui').searchParams);
            const draw = { seed: 4242, place: 100, count: 0, requests: 1, drawn: 0, shown: 0, hidden_level: 0,
                           hidden_promptless: 0, ended: '' };
            return streamed([{ type: 'result', result: { success: true, images: [], draw, ended: '' } }]);
        }
        if (href.includes('/model-manager/gallery/browse')) {
            const params = new URL(href, 'http://webui').searchParams;
            browses.push(params);
            // As the server's filter_picks: an unknown commercial use or media, or a model id not a number, is refused.
            const list = (key) => { try { return JSON.parse(params.get(key) || '[]'); } catch (e) { return ['?']; } };
            if (list('commercial').some((value) => !['None', 'Image', 'Rent', 'RentCivit', 'Sell', 'SellMerge', 'Unknown'].includes(value))
                || list('media').some((value) => !['image', 'video'].includes(value))
                || list('model_ids').some((value) => !Number.isInteger(value))) {
                return reply({ success: false, error: 'refused' });
            }
            return reply({ success: true, seed: 123, more: false, scope: { count: 2 }, tiles: [stored(1), stored(2)],
                           state: { total: 2, filtered: 2, hidden_nsfw: 0, nsfw_count: 0, safe_count: 2 } });
        }
        if (href.includes('/model-manager/gallery/seed')) return reply({ success: true, seed: 5151 });
        if (href.includes('/model-manager/ui-options')) {
            return reply({ success: true, samplers: [], schedulers: [], gallery_hide_nsfw: true });
        }
        return reply({ success: true });
    };

    window.innerHeight = 712;
    Object.defineProperty(document.getElementById('gal_grid'), 'clientWidth', { value: 1000 });

    await startTab('gallery');
    document.getElementById('gal_sentinel').getBoundingClientRect = () => ({ top: 1e9 });
    const $ = (id) => document.getElementById(id);
    const tileEls = () => [...document.querySelectorAll('#gal_grid .gen-set')];
    const modeBox = (value) => document.querySelector(`#gal_mode input[value="${value}"]`);

    await waitFor('Library mode\'s first browse', () => browses.length >= 1);
    await waitFor('its images', () => tileEls().length === 2);
    check(`${library.what}: nothing of it sent, the grid loads`,
          ['base_models', 'commercial', 'types', 'media', 'model_ids'].some((key) => browses[0]?.has(key)) || tileEls().length !== 2, false);
    check(`${library.what}: forgotten`, localStorage.getItem(LIBRARY_KEY), null);
    check('the Filters button names no filter', $('gal_filters')?.textContent.trim(), 'Filters');

    press(modeBox('civitai'));
    await waitFor('Civitai mode\'s first draw', () => draws.length === 1);
    check(`${civitai.what}: nothing of it sent`, ['base_models', 'media'].some((key) => draws[0]?.has(key)), false);
    check(`${civitai.what}: forgotten`, localStorage.getItem(CIVITAI_KEY), null);
    check('each said in the console', warned.filter((line) => /saved filter of the Civitai Images tab could not be read/.test(line))
          .length, 2);

    console.warn = warn;
    console.warn = warn;
    done();
}
