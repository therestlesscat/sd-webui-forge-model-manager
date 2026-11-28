/**
 * The row of levels an image is rated with, the same in every tab that draws
 * it: your generations' tiles and cards (shared/generations.mjs re-exports
 * it) and, from #361, the Civitai Images tab's - which imports no module of
 * your generations' (#283).
 */

// The other shared modules, under the version this one was asked for under -
// the copy the tabs loaded. A plain import would be another URL, and another
// copy of it, with state of its own.
const shared = (name) => import(new URL(`./${name}${new URL(import.meta.url).search}`, import.meta.url).href);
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
 */
export function ratingRowHtml(of, action, data = {}) {
    const level = of.mm_level ?? of.level;
    const mine = of.user_level;
    return `<div class="mm-rate" title="NSFW level: click to rate, click your rating again to clear it">
        ${RATING_LEVELS.map(([value, name]) => `<button type="button" class="mm-rate-chip${
            level === value ? ' mm-rate-current' : ''}${mine === value ? ' mm-rate-mine' : ''}"
            data-action="${escapeHtml(action)}" data-level="${value}"${dataAttributes(data)}>${name}</button>`).join('')}
    </div>`;
}
