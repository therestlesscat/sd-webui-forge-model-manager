// The Civitai Images tab's Uploaded menu (#485): the period picked is kept in
// the browser, and a new page reads it back - its button says it, and the
// first draw keeps to it. The period kept is All time, kept as "0": a value
// read as no number at all would be taken for none kept.
//
// One page load: the tab is imported once a process, so the period kept from
// an earlier page is in the browser before the tab starts. A value no list
// holds is read as the last ~30 days: gallery_civitai_test.mjs.
import { checker, mountTab, press, startTab } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_gallery.py');
const { check, waitFor, done } = checker();

localStorage.setItem('mm_gallery_civitai_period', '0');

const draws = [];
globalThis.fetch = async (url) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body, headers: { get: () => 'application/json' } });
    if (href.includes('/model-manager/gallery/draw')) {
        draws.push(new URL(href, 'http://webui').searchParams);
        const line = { type: 'result', result: { success: true, images: [], ended: '',
            draw: { seed: 4242, place: 100, count: 12, requests: 1, drawn: 0, shown: 0, hidden_level: 0,
                    hidden_promptless: 0, ended: 'limit' } } };
        return new Response(JSON.stringify(line) + '\n', { headers: { 'content-type': 'application/x-ndjson' } });
    }
    if (href.includes('/model-manager/gallery/browse')) {
        return reply({ success: true, seed: 123, more: false, scope: { count: 0 }, tiles: [],
                       state: { total: 0, filtered: 0, hidden_nsfw: 0, nsfw_count: 0, safe_count: 0 } });
    }
    if (href.includes('/model-manager/ui-options')) {
        return reply({ success: true, samplers: [], schedulers: [], gallery_hide_nsfw: true });
    }
    return reply({ success: true });
};
window.innerHeight = 712;
Object.defineProperty(document.getElementById('gal_grid'), 'clientWidth', { value: 1000 });

await startTab('gallery');
const text = () => document.getElementById('gal_period')?.querySelector('.gen-group-text')?.textContent;
check('a new page: the button says the period kept, All time', text(), 'Uploaded (All time)');
press(document.querySelector('#gal_mode input[value="civitai"]'));
await waitFor('the first draw', () => draws.length >= 1);
check('    and the first draw keeps to it: no days sent', draws[0]?.has('days'), false);
done();
