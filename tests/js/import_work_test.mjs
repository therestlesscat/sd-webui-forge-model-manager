// The shared modules start nothing when they are imported (#182). Each that
// has work - a listener, a hook, a request, a timer, an action offered -
// does it in its start(), which a tab calls for what it uses: a tab that does
// not use a module's work never starts it. They used to start it at import,
// so one tab's work ran wherever any tab did: the Queue alone asked for the
// sync's progress, through the notes, and for the downloads list, through Send.
//
// Each module is imported with every kind of work recorded, then started, then
// started again. The Queue alone, through its tab: queue_alone_test.mjs.
//
// So are the tabs' own scripts (#183), in javascript/tabs/: importing one does
// nothing. The loading module (shared/loading.mjs) starts it, with a scope
// that takes back all it added when the tab stops: tab_stop_test.mjs.
import { existsSync, readdirSync } from 'fs';
import { ROOT, checker, mountTab, sharedModule } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_queue.py');
const { check, waitFor, done } = checker();

// ------------------------------------------------------- every kind of work
const work = [];
let current = '';
const tag = (what) => work.push([current, what]);
const path = (url) => String(url).replace(/^https?:\/\/[^/]+/, '').replace(/\?.*/, '');
for (const [name, target] of [['document', document], ['window', window]]) {
    const real = target.addEventListener.bind(target);
    target.addEventListener = (type, fn, options) => {
        tag(`${name} listener: ${type}`);
        return real(type, fn, options);
    };
}
globalThis.onAfterUiUpdate = () => tag('onAfterUiUpdate');
globalThis.setInterval = (fn, ms) => { tag(`setInterval ${ms}`); return 0; };
const realTimeout = setTimeout;
globalThis.setTimeout = (fn, ms, ...rest) => { tag(`setTimeout ${ms}`); return realTimeout(fn, ms, ...rest); };
globalThis.MutationObserver = class { constructor() { tag('MutationObserver'); } observe() {} disconnect() {} };
globalThis.__mmOffered = new (class extends Map {
    set(key, value) { tag(`provide ${key}`); return super.set(key, value); }
})();
globalThis.fetch = async (url) => {
    tag(`fetch ${path(url)}`);
    const body = path(url) === '/model-manager/ui-options'
        ? { success: true, samplers: ['Euler a', 'DPM++ 2M'], schedulers: ['Automatic', 'Karras'] }
        : { success: true, downloads: [], notes: [] };
    return { ok: true, status: 200, json: async () => body };
};
// One turn of the event loop before each module's work is read, so what it
// does late is counted as its own (#272). Late work here is a chain of
// promises - a request's answer, an await - and setImmediate runs once every
// chain has settled; a timer is recorded when it is set, not when it fires.
// A 20 ms sleep took 31 ms on Windows' clock, 58 times a run.
const settle = () => new Promise((resolve) => setImmediate(resolve));

// ------------------------------------------------------ nothing at import
const names = readdirSync(`${ROOT}/javascript/shared`).filter((f) => f.endsWith('.mjs')).sort();
const modules = {};
const atImport = {};
for (const name of names) {
    current = name;
    modules[name] = await sharedModule(name);
    await settle();
    atImport[name] = work.filter(([module]) => module === name).map(([, what]) => what);
}
check('no shared module does anything as it is imported',
      Object.fromEntries(Object.entries(atImport).filter(([, done]) => done.length)), {});

// ------------------------------------------------- start() does the work
// In this order: image_card and send start what they rely on running - the
// Resources dialog's actions, the chips, the samplers - before those are
// started on their own.
const STARTED = {
    'core.mjs': ['document listener: click'],
    'calls.mjs': ['document listener: change', 'document listener: click'],
    'media.mjs': ['document listener: error', 'document listener: load', 'provide media.cardVideo'],
    // The tabs' switches are the loading module's (#183): it follows them.
    'ui_options.mjs': ['fetch /model-manager/ui-options', 'onAfterUiUpdate'],
    'jobs.mjs': ['document listener: visibilitychange'],
    'notes.mjs': ['document listener: click', 'onAfterUiUpdate', 'window listener: mm-repair-done', 'window listener: mm-repairs-changed'],
    // With the notices, which it starts (STARTS): Keep past notices followed
    // as either window saves it (#357).
    'settings.mjs': ['document listener: click', 'fetch /model-manager/settings/nsfw-levels',
                     'provide settings.open', 'provide settings.save',
                     'window listener: mm-settings-page-applied', 'window listener: mm-settings-saved'],
    'update_notice.mjs': ['fetch /model-manager/update', 'onAfterUiUpdate', 'setInterval 3600000',
                          'window listener: mm-settings-page-applied', 'window listener: mm-settings-saved'],
    // Feedback in the header (#443): its action (its stop closing its menu: feedback_test.mjs).
    'feedback.mjs': ['provide feedback.open'],
    // The viewer's panel (#495): Show JSON's action.
    'image_info.mjs': ['provide imageInfo.showJson'],
    'image_card.mjs': ['document listener: input', 'provide resources.checkAgain', 'provide resources.chooseTick',
                       'provide resources.download', 'provide resources.downloadAll', 'provide resources.library', 'provide resources.pickAll', 'provide resources.pickRow', 'provide resources.pickSort',
                       'provide resources.pickTab',
                       'provide resources.sendAgain', 'provide resources.severalTick', 'provide resources.untickAll',
                       'provide resources.usualTick',
                       'provide resources.view'],
    // A checkpoint picked in the top bar (#489): its boxes, drawn after each update, and their settings followed.
    'checkpoint_pick.mjs': ['onAfterUiUpdate', 'provide checkpointPick.tick', 'window listener: mm-settings-page-applied',
                            'window listener: mm-settings-saved'],
    // Which image a tab was sent from (#108): the prompt box's changes, and a press asking.
    'sent_from.mjs': ['document listener: beforeinput', 'document listener: input', 'window listener: mm-sent-from'],
    'send.mjs': ['onAfterUiUpdate', 'window listener: mm-resource-downloads'],
    'downloads.mjs': ['fetch /model-manager/civitai/download/progress', 'onAfterUiUpdate',
                      'provide downloads.cancel', 'provide downloads.control', 'provide downloads.dismiss',
                      'provide downloads.dismissFinished'],
    // Started already, with the settings above (#357).
    'notices.mjs': [],
    'chips.mjs': [],
    'resources.mjs': [],
    // Its work wraps the page's fetch, which nothing here counts: forge_refresh_test.mjs.
    'forge.mjs': [],
    // Several mode (#400): Generate's click and Ctrl+Enter caught on their way
    // down, the strip drawn again after each update.
    'several.mjs': ['document listener: click', 'document listener: keydown', 'onAfterUiUpdate',
                    'provide several.change', 'provide several.enter', 'provide several.leave'],
};
// Each started as a tab starts it, through the loading module (#186): with a
// scope of its own, once for the page however many tabs use it.
const { useServices } = modules['loading.mjs'];
const started = {};
const again = {};
for (const name of Object.keys(STARTED)) {
    current = `${name} started`;
    await useServices([name], 'a tab');
    await settle();
    started[name] = work.filter(([module]) => module === current).map(([, what]) => what).sort();
    current = `${name} again`;
    await useServices([name], 'another tab');
    await settle();
    again[name] = work.filter(([module]) => module === current).map(([, what]) => what);
}
check('each start() does its own work - and image_card and send start what they rely on', started, STARTED);
check('used by another tab, nothing more', Object.fromEntries(Object.entries(again).filter(([, done]) => done.length)), {});
check('every module with work has a start(), or STARTS: what it relies on',
      names.filter((name) => STARTED[name] && typeof modules[name].start !== 'function'
                             && !Array.isArray(modules[name].STARTS)), []);
check('and no other module has one',
      names.filter((name) => !STARTED[name] && typeof modules[name].start === 'function'), []);

// ------------------------------------------------ the tabs, imported
const TAB_FILES = ['civitai_browser.mjs', 'gallery.mjs', 'generations.mjs', 'model_manager.mjs', 'queue.mjs'];
const tabsFolder = `${ROOT}/javascript/tabs`;
const tabFiles = existsSync(tabsFolder) ? readdirSync(tabsFolder).filter((f) => f.endsWith('.mjs')).sort() : [];
check('the five tabs\' scripts are in javascript/tabs', tabFiles, TAB_FILES);
const tabImport = {};
const tabModules = {};
for (const name of tabFiles) {
    current = `tabs/${name}`;
    tabModules[name] = await import(`file:///${tabsFolder}/${name}`);
    await settle();
    tabImport[name] = work.filter(([module]) => module === current).map(([, what]) => what);
}
check('no tab\'s script does anything as it is imported',
      Object.fromEntries(Object.entries(tabImport).filter(([, done]) => done.length)), {});
check('each offers start(scope), and what it uses that has a start()',
      tabFiles.filter((name) => typeof tabModules[name].start !== 'function' || !Array.isArray(tabModules[name].STARTS)),
      []);

done();
