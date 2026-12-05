// Page-wide state is the shared modules' own (#93, #96). Each tab used to
// import them under a version of its own, so each ran once per tab, and what
// the page has one of - the downloads panel, the notes, the switch for Your
// generations, the update notice, the settings window - had to live on
// window to be one. Under one version (#53) a shared module runs once, so its
// state is plain module state, and window keeps only what markup calls.
// The page's map of what it has imported (globalThis.__mmModules, #465) is
// the loading mechanism's own, as calls.mjs's map of offered actions is.
//
// So every shared module has to be asked for under one URL, the server's
// version on it - by the tabs, and by the shared modules importing each
// other: a plain import between them would be a URL without it, and a second
// copy with state of its own. Every URL Node resolves under javascript/shared/
// is recorded while the page loads as the WebUI loads it: the loader, then
// the four tabs (#183).
//
// And asked for at once: a tab that awaited each before asking for the next
// waited a round trip per module. So by the time the first of them runs, the
// tab has asked for every one.
import { registerHooks } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import { ROOT, checker, mountTab, sharedModule, tabMarkup } from './harness.mjs';

const urls = new Map();         // file name -> the URLs it was asked for under
const asks = new Map();         // a versioned address under javascript/ -> how many import() calls named it
registerHooks({
    resolve(specifier, context, nextResolve) {
        const result = nextResolve(specifier, context);
        const under = result.url.indexOf('/javascript/');
        if (under >= 0 && result.url.includes('?')) {
            const address = result.url.slice(under + 1);
            asks.set(address, (asks.get(address) || 0) + 1);
        }
        const at = result.url.indexOf('/javascript/shared/');
        if (at >= 0) {
            const name = result.url.slice(at + '/javascript/shared/'.length).split('?')[0];
            if (!urls.has(name)) urls.set(name, new Set());
            urls.get(name).add(result.url.split('?')[1] ?? '');
        }
        return result;
    },
});

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
for (const tab of ['tab_civitai_browser.py', 'tab_generations.py', 'tab_queue.py']) {
    document.body.insertAdjacentHTML('beforeend', tabMarkup(`model_manager/ui/${tab}`));
}
const { check, done, waitFor } = checker();

let copies = 0;
let askedBeforeOneRan = null;
globalThis.onAfterUiUpdate = (fn) => {
    if (fn.name !== 'keepApiKeyBanners') return;     // through its scope, named as its work
    copies += 1;
    askedBeforeOneRan ??= [...urls.keys()].sort();      // ui_options.mjs runs; what had been asked for
};
globalThis.fetch = async (url) => ({ ok: true, json: async () => (String(url).includes('/asset-version')
    ? { success: true, version: '1700000123' } : { success: true, downloads: [], notes: [] }) });

// The page as the WebUI loads it: the loader alone, which asks for the version
// and boots the loading module, which loads the four tabs (#183).
await import(`file:///${ROOT}/javascript/loader.mjs`);
document.dispatchEvent(new window.Event('DOMContentLoaded'));
await waitFor('the four tabs to start', () => ['queue.start', 'generations.refresh', 'modelManager.selectModel',
                                                'civitaiBrowser.search'].every((name) => globalThis.__mmOffered?.has(name)));

// WebKit before Safari 27 resolves a second import() of a module still at its
// top-level awaits before it has finished, and the caller reads exports that do
// not exist yet: on an iPad no button of any tab worked (#465). So no module is
// asked for twice - read here, before the suite's own sharedModule() calls,
// which import outside the page's map.
check('no module under javascript/ is asked for with import() more than once',
      [...asks].filter(([, count]) => count > 1).map(([address, count]) => `${address.split('?')[0]} ${count}`), []);

const shared = readdirSync(`${ROOT}/javascript/shared`).filter((name) => name.endsWith('.mjs')).sort();
check('every shared module is loaded by the tabs', [...urls.keys()].sort(), shared);
check('each under one URL, with the server\'s version',
      Object.fromEntries(shared.map((name) => [name, [...(urls.get(name) || [])]])),
      Object.fromEntries(shared.map((name) => [name, ['v=1700000123']])));
check('so ui_options.mjs ran once, though all three tabs that use it import it', copies, 1);
check('the first tab asked for every module it needs before any of them ran', askedBeforeOneRan, shared);

const { downloads } = await sharedModule('downloads.mjs');
const settings = await sharedModule('settings.mjs');
downloads();
settings.settingsWindow();
settings.restampNotice();

const PAGE_STATE = ['mmDownloads', 'mmNotePiles', 'mmNoteRedraw', 'mmNotesDismissed', 'mmGenerationsEnabled',
                    'mmGenerationsWatched', 'mmUpdate', 'mmUpdateWatched', 'mmSettingsWindow', 'mmRestampNotice'];
check('the page\'s state is the shared modules\' own, none of it on window',
      PAGE_STATE.filter((name) => name in window), []);
check('the downloads panel is one, asked for twice', downloads(), downloads());
check('the settings window too', settings.settingsWindow(), settings.settingsWindow());

const { escapeHtml } = await sharedModule('core.mjs');
check('one escape function: the settings window keeps a 0 as 0', escapeHtml(0), '0');
check('and nothing as nothing', [escapeHtml(null), escapeHtml(undefined), escapeHtml('')], ['', '', '']);

done();
