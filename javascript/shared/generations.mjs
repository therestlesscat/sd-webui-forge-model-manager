/**
 * Your generations, as a model's gallery and the Generations tab both show
 * them: a thumbnail, rating one, deleting one or a generation, and selecting
 * some to delete (#89). The two keep different things - a card per
 * generation, tiles at three levels - and each draws its own; what they did
 * alike, each in a copy of its own, is here. Whether they are shown at all is
 * ui_options.mjs's.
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
const { escapeHtml, safeId, saveFile } = await shared('core.mjs');
const { showNotice } = await shared('notices.mjs');
const { IMAGE_PLACEHOLDER_SVG, mediaFallback } = await shared('media.mjs');
const { nsfwBadge } = await shared('nsfw.mjs');
const { linkTo, open } = await shared('loading.mjs');
const { tabItem } = await shared('menu.mjs');
// The rating row, in a module of its own since the Civitai Images tab draws it
// too (#361): it imports no module of your generations' (#283).
const { ratingRowHtml } = await shared('rating.mjs');
export { ratingRowHtml };

// --------------------------------------------- the image it was sent from
// What one of your images was sent from (#108), as the server names it: a
// Civitai image, or one of your own, in `sent_from`. The image that was sent,
// not the whole chain: that image's own says what it was sent from.

const onCivitai = (from) => `https://civitai.com/images/${safeId(from.image)}`;

/** The tab that shows the image it was sent from, or '': a Civitai image no version here shows, one of yours deleted. */
function sentFromTab(from) {
    if (from?.kind === 'civitai_image') return from.shown ? 'gallery' : '';
    return from?.name ? 'generations' : '';
}

/** Shows the image it was sent from in its own tab, through the loading module (#184). */
export function showSentFrom(image) {
    const tab = sentFromTab(image?.sent_from);
    return tab ? open(tab, 'showSearch', `image:${safeId(image.sent_from.image)}`) : false;
}

/** The viewers' "Sent from" row, after Made, with its buttons: none for an image that names none. `action` shows it (showSentFrom). */
export function sentFromRows(image, action) {
    const from = image?.sent_from;
    if (!from) return [];
    const tab = sentFromTab(from), civitai = from.kind === 'civitai_image';
    const buttons = [
        tab ? `<button type="button" class="mm-btn secondary mm-btn-small" data-action="${escapeHtml(action)}"${linkTo(tab,
            civitai ? 'Search the Civitai Images tab for it' : 'Search the Generations tab for it')}>${civitai ? 'Show in Civitai Images'
            : 'Show in Generations'}</button>` : '',
        civitai ? `<button type="button" class="mm-btn secondary mm-btn-small" data-open-url="${onCivitai(from)}">View on Civitai</button>` : '',
    ].join('');
    return [['Sent from', civitai ? `Civitai image ${safeId(from.image)}` : from.name ? `Your image ${from.name}` : 'One of your images, deleted since',
             buttons ? `<div class="mm-info-object">${buttons}</div>` : '']];
}

/**
 * The same links in a tile's ⋯ menu; `show` shows the image given in its tab.
 * None for a group, whose images can come from many, nor for a task whose
 * images shown were sent from different ones.
 */
export function sentFromItems(tile, show) {
    const images = tile?.kind === 'group' ? [] : tile?.images || [];
    const from = images[0]?.sent_from;
    if (!from || images.some((image) => image.sent_from?.kind !== from.kind || image.sent_from.image !== from.image)) return [];
    const tab = sentFromTab(from), civitai = from.kind === 'civitai_image';
    return [
        ...(tab ? [tabItem(tab, { label: `Show the image it was sent from in ${civitai ? 'Civitai Images' : 'Generations'}`,
                                  run: () => show(images[0]) })] : []),
        ...(civitai ? [{ label: 'View the image it was sent from on Civitai',
                         run: () => window.open(onCivitai(from), '_blank', 'noopener') }] : []),
    ];
}

// ------------------------------------------------------------------ saving
// Save image (#130): one of your images saved as its own file, from the route
// that serves it, as an attachment under its own name.

/** Why Save image is greyed for an image whose file is gone. */
export const FILE_GONE = 'The image file is gone: deleted or moved';

/** Where one of your images is saved from: '' for an image with no id. */
export function generationSaveUrl(image) {
    const id = safeId(image?.id);
    return id === null ? '' : `/model-manager/generations/images/${id}/file?download=1`;
}

/**
 * A viewer's Save image for one of your images - the image itself, whichever
 * of its kept views shows (keptViews) - greyed, saying why, where its file is gone.
 */
export function generationSaveHtml(image) {
    const url = generationSaveUrl(image);
    if (!url) return '';
    return image.exists === false
        ? `<button type="button" class="mm-btn secondary mm-btn-small" disabled title="${escapeHtml(FILE_GONE)}">Save image</button>`
        : `<button type="button" class="mm-btn secondary mm-btn-small" data-save-url="${escapeHtml(url)}">Save image</button>`;
}

/** The browser's download of what a save's token holds (#130): the zip the server writes. */
function savedZipUrl(token) {
    return `/model-manager/generations/save/${encodeURIComponent(String(token))}`;
}

// One save of several out at a time: a second press while the first is
// asked does nothing (#130).
let savingMany = false;

/**
 * Save several of your images as one zip (#130): what was ticked - images,
 * and generations, every image of each, as Delete takes them; a task's tile
 * as the generations it showed, with its task's id to name the zip - sent
 * to the server, which finds the files and keeps them under a token; the
 * browser's own download then asks for the token's zip. A pick that comes
 * to one file is saved as that file. `hidden` is how many of them the
 * filters hide, `generations` how many generations were picked, for the
 * notice; `button` is greyed while the server is asked. Returns whether a
 * save started.
 */
export async function saveMany({ imageIds = [], generationIds = [], taskId = null, hidden = 0, generations = 0 } = {},
                               button = null) {
    if (savingMany) return false;
    savingMany = true;
    if (button) button.disabled = true;
    try {
        let data;
        try {
            const response = await fetch('/model-manager/generations/save', {
                method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({ image_ids: imageIds.join(','), generation_ids: generationIds.join(','),
                                            task_id: safeId(taskId) === null ? '' : String(safeId(taskId)) }) });
            data = await response.json();
        } catch {
            // No answer, or one that is no JSON - an error page: nothing of it is worth showing.
            data = null;
        }
        if (!data?.success) {
            const why = String(data?.error || 'the server did not answer').replace(/\.$/, '');
            showNotice(`Nothing was saved: ${why.charAt(0).toLowerCase()}${why.slice(1)}.`);
            return false;
        }
        if (data.single) saveFile(generationSaveUrl({ id: data.single }));
        else saveFile(savedZipUrl(data.token));
        showNotice(savedManyText({ ...data, hidden, generations }), { info: true });
        return true;
    } finally {
        savingMany = false;
        if (button) button.disabled = false;
    }
}

/**
 * What a save of several says, from what the server found: "Saving 37 images
 * of 12 generations as generations-2026-12-05-1432.zip", how many the filters
 * hide, and how many files are gone and left out. The hidden count is the
 * page's, of what was picked: said only while every picked file is saved, as
 * the page cannot tell whether a file gone was one of them.
 */
export function savedManyText({ files = 0, gone = 0, name = '', single = null, hidden = 0, generations = 0 }) {
    const of = generations > 1 ? ` of ${plural(generations, 'generation')}` : '';
    const saving = single ? 'Saving 1 image' : `Saving ${plural(files, 'image')}${of} as ${name}`;
    const hid = hidden && !gone && !single ? ` (${hidden} of them hidden by the filters)` : '';
    const left = gone ? `; ${gone} of the ${files + gone} image files ${gone === 1 ? 'is' : 'are'} gone (deleted or moved)`
        + ` and ${gone === 1 ? 'is' : 'are'} left out` : '';
    return `${saving}${hid}${left}.`;
}

// ------------------------------------------------------ selecting to delete
// "Select", beside "Rate", where your generations are shown (the Generations
// tab, a model's Your generations): a tick on each batch and image, and one
// Delete for all of them - asked once. A batch's tick is the whole
// generation, as its own Delete: every image, those the NSFW filter hides
// too, which the question counts.

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The bar Select shows: how many are picked, Select all, Clear, Delete - and
 * before Delete, any more a list asks for (`actions.more`, each an action
 * and its label): the Queue tab's Cancel, Retry. `actions` names what each
 * button does (shared/calls.mjs); `noun` what is counted, `all` what Select
 * all says.
 */
export function selectBarHtml(count, actions, { noun = 'image', all = 'Select all loaded' } = {}) {
    const none = count ? '' : 'disabled';
    return `<span class="mm-select-count">${plural(count, noun)} selected</span>
        <button type="button" class="mm-btn secondary mm-btn-small" data-action="${escapeHtml(actions.all)}">${escapeHtml(all)}</button>
        <button type="button" class="mm-btn secondary mm-btn-small" data-action="${escapeHtml(actions.clear)}"
                ${none}>Clear</button>
        ${(actions.more || []).map((more) => `<button type="button" class="mm-btn secondary mm-btn-small"
                data-action="${escapeHtml(more.action)}" ${none}>${escapeHtml(more.label)}</button>`).join('')}
        <button type="button" class="mm-btn danger mm-btn-small" data-action="${escapeHtml(actions.delete)}"
                ${none}>Delete...</button>`;
}

/**
 * What the one Delete asks: "Delete 37 images of 12 generations? (3 of them
 * hidden by the filters)". The Model Manager's count holds what the prompt
 * filter hides too, which "the NSFW filter" left out (#208).
 */
export function bulkDeleteQuestion(images, generations, hidden = 0) {
    return `Delete ${plural(images, 'image')} of ${plural(generations, 'generation')}?`
        + (hidden ? ` (${hidden} of them hidden by the filters)` : '');
}

/**
 * Delete these generations whole and these images, in one request; the
 * server's answer ({success, images, deleted_files, failed}), or
 * {success: false, error}.
 */
export async function deleteManyGenerations({ generationIds = [], imageIds = [], withFiles = false }) {
    try {
        const response = await fetch('/model-manager/generations/delete-many', {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ generation_ids: generationIds.join(','), image_ids: imageIds.join(','),
                                        delete_files: String(Boolean(withFiles)) }) });
        return await response.json();
    } catch (error) {
        return { success: false, error: error.message };
    }
}

/** What a finished Delete says. */
export function bulkDeleteReport(data, withFiles) {
    const failed = (data.failed || []).length;
    return `Deleted ${plural(data.images || 0, 'image')}`
        + (withFiles ? ` and ${plural(data.deleted_files || 0, 'file')}` : '; the image files are still on disk')
        + (failed ? `; ${failed} file${failed === 1 ? '' : 's'} could not be deleted` : '');
}

/**
 * The viewer's other views of one of your images (#34): the source its
 * img2img press started from, and that source with the layer painted over
 * it - when its generation kept them. The first is the image itself. Both
 * tabs that show your generations offer it.
 */
export function keptViews(image) {
    const kept = image?.inputs;
    if (!kept?.source) return [];
    const at = (url) => new URL(url, window.location.origin).href;
    const views = [{ label: 'Result' }, { label: 'Source', url: at(kept.source) }];
    if (kept.layer) {
        views.push({ label: kept.layer_kind === 'strokes' ? 'Source with its strokes' : 'Source with its mask',
                     url: at(kept.source), layer: at(kept.layer), kind: kept.layer_kind });
    }
    return views;
}

// ------------------------------------------------------------ one of them
/**
 * One of your images, as a thumbnail: a placeholder where its file is gone,
 * and its badge - as a Civitai image's card has it (nsfwBadge): from R up, or
 * "X · prompt" where its prompt raised it. It badged only the prompt's.
 * `viewable` marks it for the viewer - the Model Manager's cards open it from
 * the image itself.
 */
export function generationImageHtml(img, { viewable = false } = {}) {
    const url = new URL(img.url || '', window.location.origin).href;
    // Its thumbnail where it has one (#5), the full file if that fails to load.
    const thumb = img.thumb ? new URL(img.thumb, window.location.origin).href : '';
    const level = nsfwBadge(img);
    const badge = level ? `<span class="mm-nsfw-badge">${escapeHtml(level)}</span>` : '';
    const image = img.exists
        ? `<img data-src="${escapeHtml(thumb || url)}" class="mm-lazy-media" src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" alt="Generated image" loading="lazy"
                ${mediaFallback(thumb ? url : '', IMAGE_PLACEHOLDER_SVG)}${viewable ? `
                data-view-generation-image="${Number(img.id)}" title="Click to view"` : ''}>`
        : `<img src="${IMAGE_PLACEHOLDER_SVG}" alt="Image unavailable"
                title="Image unavailable: its file is no longer where it was saved">`;
    return `<div class="mm-generation-tile">${image}${badge}</div>`;
}

/**
 * Rate one of your images, or a generation or a group of them: `fields` are
 * what the server takes (image_id, or the generation and its scope; level;
 * the switches the answer is counted under). The server's answer, or null -
 * and why said through `say`.
 */
export async function requestRating(fields, say) {
    try {
        const body = new URLSearchParams();
        for (const [key, value] of Object.entries(fields)) {
            if (value !== undefined && value !== null) body.set(key, String(value));
        }
        const response = await fetch('/model-manager/generations/rate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(),
        });
        const answer = await response.json();
        if (!answer.success) {
            say(`Could not rate: ${answer.error || 'no answer'}`);
            return null;
        }
        return answer;
    } catch (error) {
        say(`Could not rate: ${error.message}`);
        return null;
    }
}

/** Delete one of your images, with its file or not: the server's answer, or null, said through `say`. */
export function requestImageDelete(imageId, withFiles, say) {
    return requestDelete(`/model-manager/generations/images/${Number(imageId)}/delete`, withFiles, say);
}

/** Delete one generation - its record, and its images' files if asked. */
export function requestGenerationDelete(generationId, withFiles, say) {
    return requestDelete(`/model-manager/generations/${Number(generationId)}/delete`, withFiles, say);
}

async function requestDelete(endpoint, withFiles, say) {
    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ delete_files: String(withFiles) }).toString(),
        });
        const data = await response.json();
        if (!data.success) {
            say(`Delete failed: ${data.error || 'unknown error'}`);
            return null;
        }
        return data;
    } catch (error) {
        say(`Delete failed: ${error.message}`);
        return null;
    }
}

/** What a tick picks: from the last one ticked to this, with Shift; this alone without. */
export function pickRange(last, index, shift) {
    return shift && last >= 0 ? [Math.min(last, index), Math.max(last, index)] : [index, index];
}
