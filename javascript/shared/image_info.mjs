/**
 * An image's information in the viewer's panel, the same in every gallery
 * (#495): its prompts whole, its resources as chips, then every field of its
 * data - each drawn by the shape of its value - with Hires fix and each
 * ADetailer unit gathered in a table of their own. Five galleries drew the
 * panel three ways: the Generations tab every plain field, the Civitai
 * galleries a copy of the card's text, which read nine fixed settings and the
 * first ADetailer unit alone.
 *
 * A field shows whatever its value holds: plain - its name over its value; a
 * list of plain values - joined; an object of plain values - a table titled
 * with its name; anything deeper - its name and Show JSON, which opens the
 * JSON in the window Show All opens in. Nothing is left out for its shape.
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
const { escapeHtml, withStandIn } = await shared('core.mjs');
const { renderResource } = await shared('chips.mjs');
// The viewer does not import this module: through chips.mjs and
// resources.mjs it would import the viewer back.
const { openMetaModal } = await shared('viewer.mjs');

// Drawn above the fields: the prompts in their boxes, `resources` as chips.
const DRAWN_ABOVE = new Set(['prompt', 'negativePrompt', 'resources']);
// The stored fields the panel draws as rows of its own - the infotext's Seed
// stored as `seed`, Size beside its two halves, a file name's Seed, the
// width and height Size is read from - which it does not list again (#409).
const OWN_ROWS = new Set(['Size', 'Size-1', 'Size-2', 'Seed', 'seed', 'width', 'height']);
// The stored data names these as a Civitai image's does; the panel names them
// as Forge's infotext does, as an image without infotext stores them.
const FORGE_NAMES = new Map([['steps', 'Steps'], ['sampler', 'Sampler'], ['cfgScale', 'CFG scale'],
                             ['clipSkip', 'Clip skip']]);
// Forge's paste parser adds these to an infotext that lacks them - both
// WebUIs alike (modules/infotext_utils.py) - so every generation's stored
// data holds them, whether Hires fix ran or not: in one library all of the
// 5,000 newest, of which 95 ran it. Left out, they draw no Hires fix table
// for an image made without it. Each value as JSON writes it.
const PARSER_DEFAULTS = new Map([
    ['Hires resize-1', ['0']], ['Hires resize-2', ['0']], ['Hires sampler', ['Use same sampler']],
    ['Hires schedule type', ['Use same scheduler']], ['Hires checkpoint', ['Use same checkpoint']],
    ['Hires prompt', ['']], ['Hires negative prompt', ['']], ['Hires VAE/TE', ['["Use same choices"]']],
]);
// ADetailer's later units end their fields' names so: `ADetailer model 2nd`,
// up to `14th` in one library's stored data.
const UNIT = /\s(\d+)(?:st|nd|rd|th)$/;

const isPlain = (value) => value === null || ['string', 'number', 'boolean'].includes(typeof value);
// A value as the panel writes it: text as it is, anything else as JSON writes
// it - `null`, `true` - where String() of a list's null wrote nothing.
const written = (value) => (typeof value === 'string' ? value : JSON.stringify(value));
const isDefault = (key, value) => (PARSER_DEFAULTS.get(key) || []).includes(
    isPlain(value) ? String(value) : JSON.stringify(value));
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
// A name as the panel writes it: escaped, and allowed to break after each _
// and :. The stylesheet breaks a name only between words, so its column takes
// its longest word, and a key with no spaces - `lora:a_style_v2_final` in
// `hashes` - made its table wider than the panel (#495's build review).
const nameHtml = (name) => escapeHtml(name).replace(/([_:])/g, '$1<wbr>');
const isPromptField = (name) => /prompt$/i.test(name);

/**
 * What a value holds: `plain`; `list`, a list of plain values; `flat`, an
 * object of plain values; `nested`, an object or a list holding another; or
 * `empty`. Text holding a JSON object or list is read as that object - a
 * ComfyUI graph stored as text, up to 19,588 characters in one library -
 * unless it reads as an empty one, which stays text: "[]" is shown as written.
 */
export function shapeOf(value) {
    let held = value;
    if (typeof value === 'string') {
        const text = value.trim();
        if (/^[[{]/.test(text) && /[\]}]$/.test(text)) {
            try {
                const parsed = JSON.parse(text);
                if (parsed && typeof parsed === 'object' && Object.keys(parsed).length) held = parsed;
            } catch {
                // Text that only looks like JSON: a prompt in brackets.
            }
        }
    }
    if (!held || typeof held !== 'object') return { kind: 'plain', value: held };
    const inner = Array.isArray(held) ? held : Object.values(held);
    if (!inner.length) return { kind: 'empty' };
    if (inner.every(isPlain)) return { kind: Array.isArray(held) ? 'list' : 'flat', value: held };
    return { kind: 'nested', value: held };
}

/**
 * The file's size, and the size asked for beside it when that is another: the
 * Width and Height set before Generate, which hires, or Forge's rounding to a
 * multiple of 8, made into the file's. The asked one alone when the file's is
 * not known. A Civitai image whose data has no Size gives it as its width and
 * height (78,041 in one library).
 */
export function sizeShown(image, meta) {
    const number = (value) => (typeof value === 'number' || /^\d+$/.test(String(value ?? ''))) && Number(value) > 0;
    const given = meta.Size ?? (number(meta.width) && number(meta.height) ? `${meta.width}x${meta.height}` : undefined);
    const stored = given === undefined || given === null ? '' : String(given);
    const pair = stored.match(/^\s*(\d+)\s*[x×]\s*(\d+)\s*$/i);
    const asked = pair ? `${pair[1]}×${pair[2]}` : stored;
    if (!(image.width && image.height)) return stored;
    const file = `${image.width}×${image.height}`;
    return asked && asked !== file ? `${file} · asked ${asked}` : file;
}

// The multi-level values of the panel drawn last, by their field's key: Show
// JSON writes the one pressed. The viewer draws one panel, the current
// image's, so the panel shown is the one drawn last. Carried in the markup,
// each one's JSON was drawn into every panel, pressed or not: a 353 KB graph
// made 973 KB of panel markup (#495's plan review).
let drawn = new Map();

const count = (value) => {
    const n = Array.isArray(value) ? value.length : Object.keys(value).length;
    return `${n} ${Array.isArray(value) ? 'item' : 'field'}${n === 1 ? '' : 's'}`;
};

function jsonButton(key, value) {
    drawn.set(key, value);
    return `<div class="mm-info-object">
            <button type="button" class="mm-btn secondary mm-btn-small" data-action="imageInfo.showJson"
                data-field="${escapeHtml(key)}">Show JSON</button>
            <span class="mm-info-heading">${escapeHtml(count(value))}</span></div>`;
}

/** A single-level object's rows: a key and its value each. A list of plain values is joined instead. */
function rowsOf(value) {
    return Object.entries(value).map(([name, item]) => `<tr><th scope="row">${nameHtml(name)}</th>
            <td>${escapeHtml(written(item))}</td></tr>`).join('');
}

/** A field outside the groups, by its shape. `key` names it in the data, `name` on the page; `under` is markup drawn under its value. */
function fieldHtml(key, name, value, under = '') {
    const shape = shapeOf(value);
    const titled = (inner) => `<div class="mm-info-field"><div class="mm-info-heading">${nameHtml(name)}</div>${inner}${under}</div>`;
    if (shape.kind === 'empty') return '';
    if (shape.kind === 'plain') return titled(`<div class="mm-info-value">${escapeHtml(written(shape.value))}</div>`);
    if (shape.kind === 'list') return titled(`<div class="mm-info-value">${escapeHtml(shape.value.map(written).join(', '))}</div>`);
    if (shape.kind === 'flat') {
        return `<table class="mm-info-table"><caption>${nameHtml(name)}</caption><tbody>${rowsOf(shape.value)}</tbody></table>`;
    }
    return titled(jsonButton(key, shape.value));
}

/**
 * Hires fix's or an ADetailer unit's table: a row per field, its name beside
 * its value; a prompt in two rows across both columns, its name then its
 * text, as the main prompts are drawn whole; an object in two rows the same
 * way, its own table, its joined values or Show JSON under its name. Its
 * title takes the card's own class, so one rule colours the card's line and
 * this (javascript/AGENTS.md, "One stylesheet, one definition").
 */
function groupHtml(title, className, fields) {
    const across = (name, inner, cellClass = '') => `<tr><th colspan="2" scope="colgroup">${nameHtml(name)}</th></tr>
        <tr><td colspan="2"${cellClass ? ` class="${cellClass}"` : ''}>${inner}</td></tr>`;
    const rows = [], prompts = [], objects = [];
    for (const [key, name, value] of fields) {
        const shape = shapeOf(value);
        if (shape.kind === 'empty') continue;
        if (shape.kind === 'plain' && isPromptField(name)) {
            prompts.push(across(name, escapeHtml(written(shape.value)), 'mm-info-table-prompt'));
        } else if (shape.kind === 'plain') {
            rows.push(`<tr><th scope="row">${nameHtml(name)}</th><td>${escapeHtml(written(shape.value))}</td></tr>`);
        } else if (shape.kind === 'list') {
            objects.push(across(name, escapeHtml(shape.value.map(written).join(', '))));
        } else if (shape.kind === 'flat') {
            objects.push(across(name, `<table class="mm-info-table"><tbody>${rowsOf(shape.value)}</tbody></table>`));
        } else {
            objects.push(across(name, jsonButton(key, shape.value)));
        }
    }
    if (!rows.length && !prompts.length && !objects.length) return '';
    return `<table class="mm-info-table"><caption class="${className}">${escapeHtml(title)}</caption>
        <tbody>${rows.join('')}${prompts.join('')}${objects.join('')}</tbody></table>`;
}

/**
 * The panel for an image: `rows` the gallery's own, each a name and a value -
 * and the markup of its buttons, where it has any - drawn first; `buttons` its markup, drawn last; `reading` whether the
 * sampler and schedule type are the server's reading (`mm_sampler`,
 * `mm_scheduler`, #302), with the stand-in Send uses for one this WebUI
 * lacks (#507) - the three Civitai galleries. The server writes one
 * on a generation's image in some answers and not in others, so a generation
 * reads its own data, the same in every tab.
 */
export function imageInfoHtml(image, { rows = [], buttons = '', reading = false } = {}) {
    drawn = new Map();
    if (!image) return '';
    const meta = image.meta || {};
    const sampler = reading ? image.mm_sampler : null;
    const scheduler = sampler ? withStandIn(image.mm_scheduler, image.mm_scheduler_as) : null;
    const own = [
        ...rows,
        // To name one image when reporting what it did.
        ['Image ID', image.id ?? ''],
        ['Size', sizeShown(image, meta)],
        // A synced image's own seed can be missing where its stored one is
        // not: a seed of 0 was lost so before 0.80.9 (#409).
        ['Seed', image.seed ?? meta.seed ?? meta.Seed ?? ''],
        ...(sampler ? [['Sampler', withStandIn(sampler, image.mm_sampler_as)]] : []),
        ...(scheduler ? [['Schedule type', scheduler]] : []),
    ].filter(([, value]) => value !== '' && value !== undefined && value !== null);
    const fields = [], hires = [], units = new Map();
    for (const [key, value] of Object.entries(meta)) {
        if (DRAWN_ABOVE.has(key) || value === null || value === undefined || value === '') continue;
        // A width that is a ComfyUI node, not a number, is no part of Size.
        if (OWN_ROWS.has(key) && isPlain(value)) continue;
        // Its data's own, under either spelling: 4 Civitai images in one library have both.
        if (sampler && (key === 'sampler' || key === 'Sampler')) continue;
        if (scheduler && (key === 'scheduler' || key === 'Schedule type')) continue;
        if (key.startsWith('Hires ')) {
            if (!isDefault(key, value)) hires.push([key, capital(key.slice(6)), value]);
        } else if (key.startsWith('ADetailer ')) {
            // A field with no ending is the first unit's: `ADetailer version`.
            const ending = key.match(UNIT);
            const unit = ending ? Number(ending[1]) : 1;
            const name = ending ? key.slice(10, ending.index) : key.slice(10);
            if (!units.has(unit)) units.set(unit, { label: ending ? key.slice(ending.index + 1) : '', fields: [] });
            units.get(unit).fields.push([key, capital(name), value]);
        } else {
            fields.push(fieldHtml(key, FORGE_NAMES.get(key) || key, value));
        }
    }
    const resources = Array.isArray(meta.resources) ? meta.resources : [];
    return `
        ${meta.prompt ? `<div class="mm-info-heading">Prompt</div>
            <div class="mm-info-prompt">${escapeHtml(meta.prompt)}</div>` : ''}
        ${meta.negativePrompt ? `<div class="mm-info-heading">Negative prompt</div>
            <div class="mm-info-prompt">${escapeHtml(meta.negativePrompt)}</div>` : ''}
        ${resources.length ? `<div class="mm-info-heading">Resources</div>
            <div class="mm-info-resources">${resources.map((resource) => renderResource(resource)).join('')}</div>` : ''}
        <div class="mm-info-fields">
            ${own.map(([name, value, under]) => fieldHtml(name, name, value, under)).join('')}
            ${fields.join('')}
        </div>
        ${groupHtml('Hires fix', 'mm-image-hires', hires)}
        ${[...units.entries()].sort(([a], [b]) => a - b)
            .map(([, unit]) => groupHtml(unit.label ? `ADetailer ${unit.label}` : 'ADetailer', 'mm-image-adetailer', unit.fields))
            .join('')}
        ${buttons}`;
}

/** The window Show JSON opens: the one Show All opens in, titled with the field's name. */
function jsonWindowHtml(key, json) {
    return `<dialog class="mm-window" id="mm_meta_modal">
        <div class="mm-modal">
            <div class="mm-modal-header">
                <h3>${escapeHtml(key)}</h3>
                <button type="button" class="mm-modal-close">&times;</button>
            </div>
            <div class="mm-modal-body"><pre class="mm-info-json">${escapeHtml(json)}</pre></div>
            <div class="mm-modal-footer">
                <button type="button" class="mm-btn secondary" data-copy="${escapeHtml(json)}">Copy JSON</button>
            </div>
        </div>
    </dialog>`;
}

/**
 * Show JSON's action, started by each tab that draws the panel (STARTS): left
 * out of one, its Show JSON would do nothing on a page where that tab alone
 * is on, and every page suite passed so (#495's plan review). The window is
 * a dialog in the dialog container, so the viewer under it leaves Esc to it.
 */
export function start(scope) {
    scope.provide('imageInfo.showJson', ({ field }) => {
        if (!drawn.has(field)) return;
        openMetaModal(jsonWindowHtml(field, JSON.stringify(drawn.get(field), null, 2)));
    });
}
