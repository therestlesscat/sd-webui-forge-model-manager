/**
 * The row of levels an image is rated with, the same in every tab that draws
 * it: your generations' tiles and cards (shared/generations.mjs re-exports
 * it) and, from #361, the Civitai Images tab's - which imports no module of
 * your generations' (#283).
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
const { escapeHtml, dataAttributes } = await shared('core.mjs');
const { RATING_LEVELS } = await shared('nsfw.mjs');

/**
 * A row of the levels one can rate an image of one's own, the one it has
 * marked: outlined when it is its prompt's, filled when it is a person's
 * rating. `of` is an image - its mm_level and user_level - or something
 * holding several, with the level and user_level they share, if they do.
 * `action` is what a click does (shared/calls.mjs), with the level as
 * data-level beside `data`. Both tabs that show your generations draw it,
 * and the Civitai Images tab (#361).
 *
 * `hide`, the Civitai Images tab's alone (#440), is what a click on Hide
 * does - an eye after XXX, filled while `of.mm_hidden` - with `data`, and
 * data-hidden the value it asks for. Without it the row is as it was.
 */
export function ratingRowHtml(of, action, data = {}, { hide = null } = {}) {
    const level = of.mm_level ?? of.level;
    const mine = of.user_level;
    return `<div class="mm-rate${hide ? ' mm-rate-with-hide' : ''}" title="NSFW level: click to rate, click your rating again to clear it">
        ${RATING_LEVELS.map(([value, name]) => `<button type="button" class="mm-rate-chip${
            level === value ? ' mm-rate-current' : ''}${mine === value ? ' mm-rate-mine' : ''}"
            data-action="${escapeHtml(action)}" data-level="${value}"${dataAttributes(data)}>${name}</button>`).join('')}${
        hide ? hideButtonHtml(of, hide, data) : ''}
    </div>`;
}

// An eye, struck through: Hide (#440). Drawn in the button's colour.
export const EYE = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor"
     stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/>
    <circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/></svg>`;

/** Hide, or - on an image hidden - its way back, filled as a rating of your own is. */
function hideButtonHtml(of, action, data) {
    const hidden = Boolean(of.mm_hidden);
    const title = hidden
        ? 'Hidden by you: click to show it again'
        : 'Hide this image: it leaves this tab, and the banner counts it as hidden by you';
    return `<button type="button" class="mm-rate-chip mm-rate-hide${hidden ? ' mm-rate-mine' : ''}"
            data-action="${escapeHtml(action)}" data-hidden="${hidden ? 0 : 1}"${dataAttributes(data)}
            title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}" aria-pressed="${hidden}">${EYE}</button>`;
}
