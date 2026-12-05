/**
 * Beside the version in every tab's header, "v0.42.0 available", when the
 * server's check (update_check.py) found one - linking where the version
 * does, to the changelog. Asked once a page and hourly after, since the
 * server checks only every 12 hours; again when the setting changes. Gradio
 * redraws the headers, so it is put back after each update.
 */

// The other shared modules, under the version this one was asked for under -
// the copy the tabs loaded. A plain import would be another URL, and another
// copy of it, with state of its own.
// One ask a page for each module: WebKit before Safari 27 resolves a second
// import() of a module still at its top-level awaits before it has finished,
// and its exports are read before they exist (#465). A failed ask is dropped,
// so the next one goes to the browser again, as before.
const shared = (name) => {
    const url = new URL(`./${name}${new URL(import.meta.url).search}`, import.meta.url).href;
    const asked = (globalThis.__mmModules ||= new Map());
    if (!asked.has(url)) {
        asked.set(url, import(url).catch((error) => { asked.delete(url); throw error; }));
    }
    return asked.get(url);
};
const { setText, setTitle } = await shared('core.mjs');

const UPDATE_SETTING = 'model_manager_check_updates';
const UPDATE_HELP = 'To update: Extensions -> Check for updates, then Apply and restart UI.';

let update = null;          // the server's last answer

function showUpdate() {
    const found = update;
    document.querySelectorAll('.mm-header-actions').forEach((actions) => {
        const version = actions.querySelector('.mm-version');
        let notice = actions.querySelector('.mm-update');
        if (!found?.newer || !version) {
            notice?.remove();
            return;
        }
        if (!notice) {
            notice = document.createElement('a');
            notice.className = 'mm-update';
            notice.target = '_blank';
            notice.rel = 'noopener';
            version.after(notice);
        }
        const href = version.getAttribute('href') || '';
        if (notice.getAttribute('href') !== href) notice.href = href;
        // With its build, as the version beside it has this copy's.
        const latest = found.build ? `${found.latest}.${found.build}` : found.latest;
        setText(notice, `v${latest} available`);
        setTitle(notice, `Model Manager ${latest} is out; this is ${found.current}. ${UPDATE_HELP} `
            + 'Click for the changelog.');
    });
}

function askForUpdate() {
    return fetch('/model-manager/update')
        .then((response) => response.json())
        .then((data) => { update = data && data.success ? data : null; })
        .catch(() => { update = null; })
        .then(showUpdate);
}

/** Asked by the first tab that starts this module, and hourly after (#182), until the last stops (#186). */
export function start(scope) {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    askForUpdate();
    scope.every(askForUpdate, 60 * 60 * 1000);
    // Turned on, the server checks at once: ask again once it has had a moment.
    const changed = (keys) => {
        if (keys.includes(UPDATE_SETTING)) [0, 5000].forEach((wait) => scope.later(askForUpdate, wait));
    };
    scope.listen(window, 'mm-settings-saved', (event) => changed(event.detail?.changed || []));
    scope.listen(window, 'mm-settings-page-applied', (event) => changed(event.detail?.changed || []));
    scope.afterUpdate(showUpdate);
}
