// The Civitai Images tab's Filters panel with a list that has no values
// (#444): its section says "None in the library" and offers no Select all /
// Select none, while the lists with values each offer theirs. Its own suite,
// as the filters' lists are asked once a page and gallery_menus_test's are
// all full.
import { checker, mountTab, startTab } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_gallery.py');
const { check, waitFor, done } = checker();

const LISTS = { base_models: ['SDXL 1.0'], types: [], commercial: ['None', 'Sell'], media: ['image'] };
globalThis.onAfterUiUpdate = () => {};
globalThis.fetch = async (url) => {
    const href = String(url);
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    if (href.includes('/model-manager/gallery/browse')) {
        return reply({ success: true, seed: 1, more: false, state: { total: 0, filtered: 0, hidden_nsfw: 0, nsfw_count: 0 },
                       scope: { count: 0 }, tiles: [] });
    }
    if (href.includes('/model-manager/gallery/filters')) return reply({ success: true, ...LISTS });
    if (href.includes('/model-manager/ui-options')) return reply({ success: true, gallery_hide_nsfw: false });
    return reply({ success: true });
};

await startTab('gallery');
const panel = document.getElementById('gal_filters_panel');
document.getElementById('gal_filters').dispatchEvent(new window.Event('click', { bubbles: true }));
await waitFor('the lists', () => panel.querySelector('[data-action="gallery.filter"]'));

const sections = [...panel.querySelectorAll('.gen-filter-section')].map((section) => [
    section.querySelector('.gen-group-sub-title')?.textContent.trim(),
    section.querySelector('.gen-filter-none')?.textContent.trim() ?? null,
    section.querySelector('[data-action="gallery.filterAll"]')?.textContent.trim() ?? null]);
check('444. a list with no values: "None in the library", and no Select all / Select none; the others each theirs',
      sections, [['Model', null, null], ['Base model', null, 'Select none'], ['Commercial use', null, 'Select none'],
                 ['Type', 'None in the library', null], ['Images and videos', null, 'Select none']]);

done();
