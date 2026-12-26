/**
 * A send puts an image's LoRAs and embeddings under the prompts as chips: a
 * click puts the resource's tag in, or takes it out. Most images list their
 * LoRAs as resources without a tag in the prompt, which meant finding each
 * one by hand. The rules come first, apart from the page, so they can be
 * tested; then which local files and Civitai versions an image's resources
 * are, from resources.mjs, which the Resources dialog uses too - and the chips
 * on the page.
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
const { apiCall, escapeHtml } = await shared('core.mjs');
const {
    resolveResourceHashes, knownHashes, imageResourceHashes, resourceDownload, downloadResource, substituteOf,
    resourceKind, resourceHash, promptLoras,
} = await shared('resources.mjs');
const { downloads } = await shared('downloads.mjs');
const { familyName, fetchUiOptions, uiOptions } = await shared('ui_options.mjs');

// A LoRA an image gives no weight gets this one.
export const DEFAULT_LORA_WEIGHT = 0.5;


const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The text a chip puts in a prompt: a LoRA's tag as the image's prompt wrote
 * it after the name, where it did (`written`, #202) - else at its weight.
 */
export function chipTag(chip) {
    if (chip.kind !== 'lora') return chip.name;
    if (chip.written === undefined || chip.written === null) return `<lora:${chip.name}:${chip.weight}>`;
    return chip.written ? `<lora:${chip.name}:${chip.written}>` : `<lora:${chip.name}>`;
}

// A LoRA's tag at any weight - one edited by hand is still that LoRA's - and
// an embedding as a word of its own, not part of a longer one.
function chipPattern(chip) {
    const name = escapeRegExp(chip.name);
    return chip.kind === 'lora' ? `<lora:${name}(?::[^>]*)?>` : `(?<![\\w-])${name}(?![\\w-])`;
}

/** Whether a prompt holds a chip's resource. */
export function promptHasChip(prompt, chip) {
    return new RegExp(chipPattern(chip), 'i').test(prompt || '');
}

/**
 * A prompt with a chip's resource taken out if it is there - every copy, and
 * the comma that separated it - or put at the end if it is not.
 */
export function toggleChip(prompt, chip) {
    const text = prompt || '';
    if (!promptHasChip(text, chip)) {
        const kept = text.replace(/[\s,]+$/, '');
        return kept ? `${kept}, ${chipTag(chip)}` : chipTag(chip);
    }
    const tag = chipPattern(chip);
    return text
        .replace(new RegExp(`\\s*,\\s*${tag}`, 'gi'), '')
        .replace(new RegExp(`${tag}\\s*,?\\s*`, 'gi'), '');
}

/** A prompt with <lora:from...> tags naming the same file as <lora:to...>. */
export function renameLoraTags(prompt, from, to) {
    if (!prompt || !from || !to || from === to) return prompt;
    return prompt.replace(new RegExp(`<lora:${escapeRegExp(from)}(?=[:>])`, 'gi'), `<lora:${to}`);
}

/**
 * What an installed chip says of the missing one of its name it took in
 * (#503), or null. `listed`: whether the image lists the installed file too.
 * Then an embedding's word is that file's, and a hash Civitai does not know
 * says nothing more; a LoRA listed by version can be another model's, which
 * is said.
 */
function sameNameNote(missing, listed) {
    if (!listed) {
        return missing.versionId
            ? `your file is another version than the image's${missing.imageVersion ? `, ${missing.imageVersion}` : ''}`
            : 'your file is not the one the image names';
    }
    return missing.kind === 'lora' && missing.versionId
        ? `the image also names another file of this name, ${missing.title}; Forge loads yours` : null;
}

/**
 * The chips for an image, and the LoRA tags its prompts use under a name
 * that is not the local file's.
 *
 * Its resources come twice: Civitai's list, by version id, and the
 * infotext's, by hash and under the name the prompt used. `files` is the
 * server's answer for both (/model-manager/image-resources); a resource with
 * no file there is shown, but cannot be put in. `gallery` is the file whose
 * gallery the image is in: an image often does not list the LoRA it was
 * posted to show. One chip per file, whichever list named it, at the weight
 * a prompt's tag gives it, else either list's.
 *
 * Returns { chips, renames }: a chip is { key, kind, name, weight, written,
 * installed, where, title, versionId, modelId, hash }, `name` being what goes
 * in the prompt - the file's stem, which Forge always knows it by. `where` is
 * the prompt the image had it in, 'positive' or 'negative', or 'both' (#294);
 * 'positive' where neither names it. `written`, on a
 * LoRA a prompt's tag names - by the file's name or one the image used for it,
 * in the prompt it goes to - is what that tag holds after the name, and
 * its weight is the tag's: a resource list can give none, or the first number
 * alone (#202). In both, they are the positive prompt's, and `inNegative` the
 * negative's { weight, written }. versionId, modelId
 * and hash are what the image names it by, for downloading one that is not
 * installed; any may be null. `sameName`, on an installed one, is what it says
 * of a missing one of its name (sameNameNote). renames: [{ from, to }].
 *
 * `missing` is what Civitai says of the ones the library lacks
 * (/model-manager/missing-resources), once it has answered: a missing one is
 * then named as its file will be once downloaded, so a download does not
 * rename it, and one the infotext knows only by hash is its version - one
 * chip with the same version from Civitai's list, not two. A hash Civitai
 * does not know, or a model it no longer has, is `notOnCivitai`.
 */
export function collectResourceChips(meta, files, gallery = null, missing = null) {
    const byVersion = (files && files.versions) || {};
    const byHash = (files && files.hashes) || {};
    // Found by the file's name, where no id or hash found it: see
    // resourceNames(). A chip found only so says so, under the chips.
    const byName = (files && files.names) || {};
    const chips = new Map();
    const renames = [];

    const add = ({ file, type, label, weight, versionId, modelId, hash, alias, imageVersion, named = false }) => {
        let notOnCivitai = false;
        let future = null;
        let newest = null;
        // Civitai's list names its version; the infotext's hash is resolved below.
        const listed = Boolean(versionId);
        if (!file && missing) {
            const byHashAnswer = missing.hashes || {};
            if (!versionId && hash && Object.prototype.hasOwnProperty.call(byHashAnswer, hash)) {
                versionId = byHashAnswer[hash] || null;
                notOnCivitai = !versionId;
            }
            future = versionId ? (missing.versions || {})[String(versionId)] || null : null;
            if (future && future.gone) notOnCivitai = true;
            // Deleted, its model there: a press downloads the model's newest,
            // and the chip is named as that file will be, saying so (#205).
            // A model with no version left has nothing to download.
            newest = future && future.version_gone ? future.newest || null : null;
            if (future && future.version_gone && !newest) notOnCivitai = true;
            modelId = modelId || (future && future.model_id) || null;
            // The newest held here already stands in before any press (#402): the
            // chip a press makes, as fetchImageFiles builds it after one - so only
            // where a prompt can name it here (in_prompt, the library lookup's
            // rule). Not for the infotext's hash, which a press never gives a
            // stand-in: its name would become a LoRA rename.
            if (listed && newest && newest.file && newest.file.in_prompt) {
                file = { ...newest.file, substitute: newest.version_name || '' };
                newest = null;
            }
        }
        const kind = resourceKind((file && file.file_type) || type || (future && future.file_type));
        if (!kind) return;
        const name = file ? file.file_stem : (future && (future.file_stem || (newest && newest.file_stem))) || label;
        if (!name) return;
        let key = file ? `file:${name.toLowerCase()}`
            : versionId ? `version:${versionId}` : `name:${name.toLowerCase()}`;
        // One version is one chip, whichever list found its file and
        // whichever did not: after a download the infotext's hash may not
        // lead to the file yet, while Civitai's version id does.
        const version = versionId || (file && file.version_id) || null;
        const sameVersion = !chips.has(key) && version
            && [...chips.values()].find((chip) => chip.versionId === version);
        if (sameVersion) key = sameVersion.key;
        const known = chips.get(key);
        if (known) {
            if (file && !known.installed) Object.assign(known, { installed: true, name, byName: named });
            if (file && !known.architecture) known.architecture = file.architecture || null;
            if (file && !named) known.byName = false;
            if (known.weight === null && weight !== undefined && weight !== null) known.weight = weight;
            known.versionId = known.versionId || versionId || (file && file.version_id) || null;
            known.modelId = known.modelId || modelId || null;
            known.hash = known.hash || hash || null;
            known.notOnCivitai = known.notOnCivitai && notOnCivitai;
            known.newest = known.newest ?? (newest ? newest.version_name || '' : null);
            known.newestId = known.newestId ?? (newest ? newest.version_id || null : null);
            known.imageVersion = known.imageVersion || imageVersion || null;
            known.substitute = known.substitute || (file && file.substitute) || null;
            known.said = known.said || (!file && alias) || null;
        } else {
            chips.set(key, { key, kind, name, weight: weight ?? null, installed: !!file,
                             aliases: new Set(), title: label || name,
                             versionId: versionId || (file && file.version_id) || null,
                             modelId: modelId || null, hash: hash || null, byName: !!file && named,
                             notOnCivitai, architecture: (file && file.architecture) || null,
                             newest: newest ? newest.version_name || '' : null,
                             newestId: newest ? newest.version_id || null : null, imageVersion: imageVersion || null,
                             substitute: (file && file.substitute) || null,
                             said: (!file && alias) || null });
        }
        if (file && alias && alias !== name) {
            chips.get(key).aliases.add(alias);
            if (kind === 'lora') renames.push({ from: alias, to: name });
        }
    };

    if (gallery && gallery.file_stem) {
        add({ file: gallery, type: gallery.file_type, label: gallery.file_stem });
    }
    for (const r of (meta && meta.civitaiResources) || []) {
        const id = r.modelVersionId;
        add({ file: id ? byVersion[String(id)] : null, type: r.type, versionId: id, modelId: r.modelId,
              label: [r.name || r.modelName, r.modelVersionName].filter(Boolean).join(' - '),
              weight: r.weight, imageVersion: r.modelVersionName });
    }
    for (const r of (meta && meta.resources) || []) {
        const hash = String(r.hash || resourceHash(meta, r) || '').toLowerCase();
        const found = hash ? byHash[hash] : null;
        const named = !found && r.name ? byName[String(r.name).toLowerCase()] : null;
        add({ file: found || named, type: r.type, label: r.name, named: !!named,
              weight: r.weight, alias: r.name, hash: hash || null });
    }

    // A LoRA a prompt names in a tag alone (#179): by the hash Forge wrote
    // for it, if any, else by its name as Forge finds the file, at the tag's
    // weight. A tag naming what a resource lists - by its name, or a chip's
    // file or alias - is that resource, which has its chip already.
    const listed = new Set([
        ...((meta && meta.resources) || []).map((r) => String(r.name || '').toLowerCase()),
        ...[...chips.values()].flatMap((c) => [c.name, ...c.aliases]).map((n) => String(n).toLowerCase())]);
    for (const tag of promptLoras(meta)) {
        if (listed.has(tag.name.toLowerCase())) continue;
        const hash = String(resourceHash(meta, { type: 'lora', name: tag.name }) || '').toLowerCase();
        const found = hash ? byHash[hash] : null;
        const named = !found ? byName[tag.name.toLowerCase()] : null;
        add({ file: found || named, type: 'lora', label: tag.name, named: !!named,
              weight: tag.weight, alias: tag.name, hash: hash || null });
    }
    // An embedding a prompt names as a word, which no resource lists (#179):
    // of those this WebUI loads, each whose name a prompt holds, as Forge
    // finds one - the whole name, ignoring case. One the library lacks
    // cannot be told from a word, and has no chip.
    const prompts = `${(meta && meta.prompt) || ''}\n${(meta && meta.negativePrompt) || ''}`;
    for (const file of (files && files.embeddings) || []) {
        if (promptHasChip(prompts, { kind: 'embedding', name: file.file_stem })) {
            add({ file, type: file.file_type, label: file.file_stem });
        }
    }

    // A chip the infotext names by name alone - no hash, no version, no file -
    // is the same resource as another chip of its kind whose file has that
    // name, ignoring case: the file installed, or the one Civitai says the
    // other's version is. Forge's <lora:name> is the file's name, so the two
    // are one; merged, the chip keeps the weight only the infotext gave.
    // So is one with a hash or a version, beside an installed chip (#503): a
    // prompt's word or tag loads the file here, whichever version it was
    // listed as. Only once Civitai has answered: until then its file's name
    // is not known, and the infotext's for it can be another file's.
    for (const chip of [...chips.values()]) {
        const nameOnly = !chip.hash && !chip.versionId;
        const told = chip.versionId && ((missing && missing.versions) || {})[String(chip.versionId)];
        const answered = chip.versionId ? Boolean(told && (told.file_stem || (told.newest && told.newest.file_stem)))
            : chip.notOnCivitai;
        if (chip.installed || !(nameOnly || answered)) continue;
        const same = [...chips.values()].find((other) => other !== chip && other.kind === chip.kind
            && (other.installed || (nameOnly && other.versionId))
            && other.name.toLowerCase() === chip.name.toLowerCase());
        if (!same) continue;
        // A name the infotext gave it that is not the file's: the prompt's tag
        // names nothing here, and only its own download renames it (#205).
        if (!nameOnly && chip.said && chip.said.toLowerCase() !== same.name.toLowerCase()) continue;
        if (!nameOnly) {
            const listed = Boolean(same.hash && byHash[same.hash])
                || ((meta && meta.civitaiResources) || []).some((r) => r.modelVersionId === same.versionId);
            same.sameName = same.sameName || sameNameNote(chip, listed);
        }
        if (same.weight === null) same.weight = chip.weight;
        chips.delete(chip.key);
    }

    const renamed = (text) => renames.reduce((out, { from, to }) => renameLoraTags(out, from, to), text || '');
    const texts = { positive: renamed(meta && meta.prompt), negative: renamed(meta && meta.negativePrompt) };
    const tagsIn = { positive: promptLoras({ prompt: meta && meta.prompt }),
                     negative: promptLoras({ prompt: meta && meta.negativePrompt }) };
    const result = [...chips.values()].map(({ aliases, said, ...chip }) => {
        // The prompts the image had it in, by any name the image used for it -
        // a LoRA's infotext name too - and, for a LoRA, its tag in each (#202).
        const known = [chip.name, ...aliases, ...(chip.kind === 'lora' && said ? [said] : [])];
        const names = known.map((n) => String(n).toLowerCase());
        const held = ['positive', 'negative']
            .filter((side) => known.some((n) => promptHasChip(texts[side], { ...chip, name: n })));
        const tagIn = (side) => {
            const tag = chip.kind === 'lora' && tagsIn[side].find((t) => names.includes(t.name.toLowerCase()));
            return tag ? { weight: tag.weight, written: tag.written } : {};
        };
        const first = held[0] || 'positive';
        const both = held.length > 1;
        Object.assign(chip, tagIn(first), both ? { inNegative: tagIn('negative') } : {});
        chip.weight = chip.weight ?? (chip.kind === 'lora' ? DEFAULT_LORA_WEIGHT : null);
        chip.where = both ? 'both' : first;
        return chip;
    });
    return { chips: result, renames };
}

/**
 * What to ask the library to find by name: the image's LoRAs and embeddings,
 * each with the hash the image gives for it, which the file has to match.
 */
export function resourceNames(meta) {
    const named = ((meta && meta.resources) || [])
        .filter((r) => r.name && resourceKind(r.type))
        .map((r) => ({ name: r.name, hash: String(r.hash || resourceHash(meta, r) || '') }));
    // And the LoRAs the prompts name in a tag alone (#179).
    const listed = new Set(named.map((n) => n.name.toLowerCase()));
    for (const tag of promptLoras(meta)) {
        if (!listed.has(tag.name.toLowerCase())) {
            named.push({ name: tag.name, hash: String(resourceHash(meta, { type: 'lora', name: tag.name }) || '') });
        }
    }
    return named;
}

export function renderResource(resource) {
    const type = resource.type || 'unknown';
    const name = resource.name || 'Unknown';
    const weight = resource.weight !== undefined ? resource.weight : null;

    let typeClass = 'mm-resource-other';
    let typeLabel = type;

    if (type.toLowerCase() === 'lora') {
        typeClass = 'mm-resource-lora';
        typeLabel = 'LoRA';
    } else if (type.toLowerCase() === 'vae') {
        typeClass = 'mm-resource-vae';
        typeLabel = 'VAE';
    } else if (['embedding', 'embed', 'ti'].includes(type.toLowerCase())) {
        typeClass = 'mm-resource-embed';
        typeLabel = 'Embed';
    }

    const weightStr = weight !== null ? ` (${escapeHtml(String(weight))})` : '';

    return `<span class="mm-resource ${typeClass}" title="${escapeHtml(type)}: ${escapeHtml(name)}${weightStr}">
              <span class="mm-resource-type">${escapeHtml(typeLabel)}</span>
              <span class="mm-resource-name">${escapeHtml(name)}${weightStr}</span>
            </span>`;
}


// ------------------------------------------------------------ resource chips
// A send puts the image's LoRAs and embeddings under the target tab's
// negative prompt as chips; a click puts a resource's tag in, or takes it
// out. The rules are collectResourceChips() and toggleChip(), above.

// Per tab, the chips the last send left there, the row that shows them, and
// the image and model they came from - a download from the Resources dialog
// looks them up again.
const resourceChips = {};

const resourceChipRows = {};

export const resourceChipSources = {};

// Per tab, the send whose missing resources Civitai is being asked about:
// until it answers, the row shows what the library has and says it is
// looking for the rest.
const resourceChipsPending = {};

/**
 * What a chip for a resource not in the library says: that it is missing and
 * a click downloads it, or how the download is going. A download is shared
 * with the Resources dialog, by the version id the image names.
 *
 * The chip itself shows only its mark and a fill for a download's progress;
 * the words (`note`) go on the line under the chips, unless `quiet` - a chip
 * merely missing is said by its mark and the key. A download used to write
 * its progress on the chip - "missing LoRA, click to download", "queued",
 * "5%", "37%", "adding to library..." - and each change resized it, moving
 * the chips after it, and a click meant for one landed on another.
 */
function missingChipState(chip) {
    const what = chip.kind === 'lora' ? 'LoRA' : 'embedding';
    if (!chip.versionId && !chip.hash) {
        return { busy: true, unavailable: true, note: 'not in the library',
                 title: `${chip.title} is not in the library. It is named without a hash or a version, `
                     + 'so Civitai cannot be asked which it is' };
    }
    // Its download as the downloads list says, as a Download button reads
    // it (#111) - or, before a version is known, what asking Civitai found.
    // A deleted version's newest, which a press would fetch: a download of it started
    // elsewhere is followed too (#206).
    const newest = chip.newestId ? { versionId: chip.newestId, versionName: chip.newest || '' } : null;
    const job = chip.versionId ? resourceDownload(chip.versionId, { hash: chip.hash || '', newest }) : chip.lookup;
    // Downloads run with the Model Manager or the Civitai Browser (#182).
    if (!downloads() && !job) {
        return { busy: true, unavailable: true, note: 'not in the library',
                 title: `${chip.title} is not in the library` };
    }
    if (chip.notOnCivitai && !job) {
        return { busy: true, unavailable: true, note: 'not on Civitai',
                 title: `${chip.title}: Civitai does not have it` };
    }
    if (job && job.status === 'checking') {
        return { busy: true, mark: CHIP_MARKS.busy, note: 'checking Civitai...',
                 title: `Asking Civitai what ${chip.title} is` };
    }
    if (job && job.status === 'unavailable') {
        return { busy: true, unavailable: true, note: 'not on Civitai',
                 title: `${chip.title}: ${job.error || 'Civitai does not have it'}` };
    }
    // Paused: a press resumes it, and the chip says why where there is a reason (#221): its first
    // sentence, as the tooltip has all of it.
    if (job && job.status === 'paused') {
        const percent = Number(job.percent) || 0;
        const why = job.error ? `paused: ${shortReason(job.error.split(/\. |\.$/)[0])}` : `paused at ${percent}%`;
        return { busy: false, mark: job.error ? CHIP_MARKS.failed : CHIP_MARKS.download, progress: percent, resume: job.file,
                 note: `${why}, click to resume`, title: `${chip.title}: ${job.error || why}` };
    }
    if (job && ['starting', 'pending', 'downloading', 'finishing'].includes(job.status)) {
        const finishing = job.status === 'finishing';
        const percent = finishing ? 100 : Number(job.percent) || 0;
        return { busy: true, mark: finishing || !percent ? CHIP_MARKS.busy : CHIP_MARKS.download,
                 progress: percent,
                 note: finishing ? 'adding to library...'
                     : job.status === 'starting' ? 'starting' : job.status === 'pending' ? 'queued'
                     : percent ? `downloading, ${percent}%` : 'downloading',
                 title: `Downloading the missing ${what} ${chip.title}` };
    }
    // In the library, and the library not yet asked for its file - or not
    // answering: the chip waits as the Download button does, saying so.
    if (job && job.status === 'complete' && job.substituted) {
        return { busy: true, mark: CHIP_MARKS.have, note: `got ${job.versionName || 'a newer version'} instead`,
                 title: `The image's version of ${chip.title} is gone from Civitai; the newest was downloaded` };
    }
    // Started elsewhere, landed: green only once the library says it holds the image's file (#206).
    if (job && job.status === 'complete' && job.elsewhere) {
        return { busy: true, mark: CHIP_MARKS.busy, progress: 100, note: 'adding to library...',
                 title: `Downloading the missing ${what} ${chip.title}` };
    }
    if (job && job.status === 'complete') {
        return { busy: true, mark: CHIP_MARKS.have, progress: 100, note: 'downloaded',
                 title: `${chip.title} is downloaded into the library` };
    }
    if (job && (job.status === 'error' || job.status === 'cancelled')) {
        // Why, in words - it was only in the tooltip - cut short; the
        // tooltip keeps all of it.
        const why = String(job.error || job.status);
        const short = shortReason(why);
        return { busy: false, mark: CHIP_MARKS.failed, note: `download failed${short ? `: ${short}` : ''}, click to retry`,
                 title: `${chip.title}: ${why || 'the download failed'}` };
    }
    // Its version deleted, its model there (#205): a press downloads the
    // newest, and the chip says so before it.
    if (chip.newest !== null && chip.newest !== undefined) {
        const was = chip.imageVersion || 'The image\'s version';
        const newest = chip.newest ? `${chip.newest}, the newest` : 'the newest version';
        return { busy: false, note: `${was} is deleted from Civitai; a press downloads ${newest}`,
                 title: `${chip.title}: ${was} is deleted from Civitai. Click to download ${newest} instead` };
    }
    return { busy: false, quiet: true, note: `missing ${what}, click to download`,
             title: `${chip.title} is not in the library: click to download it` };
}

// An embedding's kind, as file_identity names it, and as a person reads it.
// The kinds of embedding a WebUI loads (forge_host.embedding_kind), each named
// by the server's one table of family names (#377).
const EMBEDDING_KINDS = ['sd', 'sd2', 'xl'];
const kindName = (kind) => (EMBEDDING_KINDS.includes(kind) ? familyName(kind) : null);

/**
 * An embedding the library has that Forge will not use with the send's
 * model, said as a missing chip's state is - or null for one it will, or
 * where the send's model is not known (`loads` undefined). Forge loads only
 * the embeddings made for its model's kind, and skips the rest without a
 * word (#179): `loads` is the plan's answer, forge_host.embedding_kind -
 * "sd", "sd2", "xl", "none", or null for not known.
 */
function skippedState(chip, loads) {
    if (chip.kind !== 'embedding' || loads === undefined) return null;
    if (loads === 'none') {
        return { unavailable: true, note: 'not used with this model',
                 title: `${chip.title}: Forge loads no embeddings with this model` };
    }
    // Which of the two is not known is said: "not known if this model uses
    // it" was both, and "this model" read as the embedding's own (#208).
    const made = kindName(chip.architecture);
    if (!made) {
        return { unavailable: true, mark: '?', note: 'made for an unknown model, may be skipped',
                 title: `${chip.title}: what it was made for is not known, so Forge may skip it with this checkpoint` };
    }
    if (!loads) {
        return { unavailable: true, mark: '?', note: `made for ${made}, may be skipped with this checkpoint`,
                 title: `${chip.title} is made for ${made}: which embeddings this checkpoint loads is not known` };
    }
    if (chip.architecture === loads) return null;
    // By the embeddings it takes, not its family: Forge gives Flux and SD 3
    // SD 1.x ones, and they were called "this SD 1.x model".
    const takes = kindName(loads) || loads;
    return { unavailable: true, note: `made for ${made}; this checkpoint takes ${takes} embeddings`,
             title: `${chip.title} is made for ${made}: Forge skips it, this checkpoint takes ${takes} embeddings` };
}

/** An installed chip that stands for a missing one of its name too (#503): usable, and says so. */
function sameNameState(chip) {
    return chip.sameName ? { have: true, note: chip.sameName, title: `${chip.title}: ${chip.sameName}` } : null;
}

/** Redraw every tab's chips, to show a download's progress. */
export function redrawResourceChips() {
    for (const tab of Object.keys(resourceChips)) {
        if (resourceChips[tab]) showResourceChips(tab, resourceChips[tab]);
    }
}

/**
 * Download a chip's missing resource, as the Resources dialog would. A chip
 * from the infotext's list knows only a hash: that is looked up first.
 */
async function downloadChip(chip) {
    if (!chip.versionId && chip.hash) {
        chip.lookup = { status: 'starting', percent: 0 };
        redrawResourceChips();
        const answer = (await resolveResourceHashes([chip.hash]))[chip.hash];
        chip.versionId = (answer && answer.version_id) || null;
        chip.modelId = chip.modelId || (answer && answer.model_id) || null;
        chip.lookup = chip.versionId ? null
            : answer ? { status: 'unavailable', error: 'Civitai does not know this file' }
            : { status: 'error', error: 'Civitai could not be asked' };
    }
    if (!chip.versionId) {
        chip.lookup = chip.lookup || { status: 'error', error: 'the image does not say which version it is' };
        redrawResourceChips();
        return;
    }
    await downloadResource(chip.versionId, chip.modelId, '', { chip: true });
}

/**
 * Find out which of a tab's missing chips can be downloaded at all. One the
 * image names by version id can; one it names only by hash is asked about,
 * as the Resources dialog asks - and a hash Civitai has never heard of is a
 * file that cannot be downloaded, which the chip should say before a click
 * rather than after it.
 */
async function checkMissingChips(tab) {
    const waiting = (resourceChips[tab] || [])
        .filter((c) => !c.installed && !c.versionId && c.hash && !c.notOnCivitai);
    if (!waiting.length) return;
    const settle = (answers) => {
        for (const chip of waiting) {
            if (!Object.prototype.hasOwnProperty.call(answers, chip.hash)) continue;
            const answer = answers[chip.hash];
            chip.versionId = (answer && answer.version_id) || null;
            chip.modelId = chip.modelId || (answer && answer.model_id) || null;
            chip.lookup = chip.versionId ? null
                : { status: 'unavailable', error: 'Civitai does not know this file' };
        }
        redrawResourceChips();
    };
    for (const chip of waiting) chip.lookup = { status: 'checking' };
    settle(knownHashes);
    const unasked = waiting.filter((c) => c.lookup && c.lookup.status === 'checking').map((c) => c.hash);
    if (!unasked.length) return;
    redrawResourceChips();
    const resolved = await resolveResourceHashes([...new Set(unasked)], (partial) => settle(partial));
    Object.assign(knownHashes, resolved);
    settle(resolved);
    for (const chip of waiting) {
        if (chip.lookup && chip.lookup.status === 'checking') {
            chip.lookup = { status: 'error', error: 'Civitai could not be asked' };
        }
    }
    redrawResourceChips();
}

/** A chip's place in its row, kept through a download: its version, else its key. */
const chipIdentity = (chip) => (chip.versionId ? `version:${chip.versionId}` : chip.key);

/**
 * A send's chips in the order they stay in: what the library has first, then
 * what it lacks - so the missing ones, arriving later, never move the rest -
 * fixed the first time, so a download leaves its chip where it was.
 */
export function arrangeChips(chips, source) {
    if (!source.order) {
        source.order = [...chips.filter((c) => c.installed), ...chips.filter((c) => !c.installed)]
            .map(chipIdentity);
    }
    const place = (chip) => {
        const at = source.order.indexOf(chipIdentity(chip));
        return at < 0 ? source.order.length : at;
    };
    return [...chips].sort((a, b) => place(a) - place(b));
}

/**
 * After a send, ask - without the send waiting - what the missing resources'
 * files will be called, and draw them once the answer is in: named as a
 * download names them, so a download renames and resizes nothing. Until then
 * the row shows the chips the library has, and says it is looking. A later
 * send, or Clear, drops the answer. With no answer at all the missing chips
 * are drawn as they were before, by Civitai's titles.
 */
export async function lookUpMissingChips(tab) {
    const source = resourceChipSources[tab];
    const chips = resourceChips[tab] || [];
    const lacking = chips.filter((c) => !c.installed);
    if (!source || !lacking.length) return;
    resourceChipsPending[tab] = source;
    showResourceChips(tab, chips);
    const versions = lacking.filter((c) => c.versionId)
        .map((c) => ({ version_id: c.versionId, model_id: c.modelId || null }));
    const hashes = [...new Set(lacking.filter((c) => !c.versionId && c.hash).map((c) => c.hash))];
    let answer = null;
    try {
        const response = await fetch('/model-manager/missing-resources', {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ versions: JSON.stringify(versions), hashes: hashes.join(',') }) });
        const data = await response.json();
        if (data && data.success) answer = data;
    } catch (error) {
        console.warn('[ModelManager] Could not ask what the missing resources are:', error);
    }
    if (resourceChipSources[tab] !== source || resourceChipsPending[tab] !== source) return;
    delete resourceChipsPending[tab];
    if (!resourceChips[tab]) return;                 // cleared meanwhile
    if (!answer) {
        showResourceChips(tab, arrangeChips(chips, source));
        checkMissingChips(tab);
        return;
    }
    source.missing = answer;
    const { chips: named } = collectResourceChips(source.img.meta, source.files, source.gallery, answer);
    // A chip known by hash alone now has its version: the order is fixed anew,
    // the library's chips first as they are shown.
    source.order = null;
    showResourceChips(tab, arrangeChips(named, source));
    // A hash the answer leaves out was past the server's cap, or could not be
    // asked about: asked through /resolve-hashes, a round at a time.
    checkMissingChips(tab);
}

/**
 * Look each tab's chips up again, after a download lands. The prompts get the
 * landed resource's tag renamed to its file, and no other (#205): a chip's
 * own download always, as it was pressed; a Resources dialog's only while the
 * switch says Send may rename; the newest in a deleted version's place never.
 */
export async function refreshResourceChips(landed = null) {
    const renaming = Boolean(landed) && !landed.substituted && (landed.chip || await renameSwitchOn());
    for (const [tab, source] of Object.entries(resourceChipSources)) {
        if (!resourceChips[tab] || resourceChipsPending[tab]) continue;
        source.files = await fetchImageFiles(source.img);
        const { chips, renames } = collectResourceChips(source.img.meta, source.files, source.gallery, source.missing);
        // The landed resource's chip names its file: the renames to it are its tag's.
        const own = renaming && chips.find((chip) => chip.installed && String(chip.versionId) === String(landed.versionId));
        renameInPrompts(tab, own ? renames.filter((rename) => rename.to === own.name) : []);
        showResourceChips(tab, arrangeChips(chips, source));
        checkMissingChips(tab);
    }
}

// Whether a Resources dialog download may rename its tag: the switch, asked
// afresh at the landing, as it is then. No answer, no rename.
async function renameSwitchOn() {
    return (await fetchUiOptions())?.rename_loras === true;
}

/**
 * The prompts' tags for a LoRA named otherwise than its file, renamed to the
 * file, as Send renames one it finds - for one found after it, downloaded
 * from its chip: else the prompt names the LoRA one way and its chip another.
 */
function renameInPrompts(tab, renames) {
    for (const box of Object.values(promptBoxes(tab))) {
        if (!box) continue;
        const renamed = renames.reduce((text, { from, to }) => renameLoraTags(text, from, to), box.value);
        if (renamed === box.value) continue;
        box.value = renamed;
        box.dispatchEvent(new Event('input', { bubbles: true }));
    }
}

/** The local file of each of an image's resources, from the library alone. */
export async function fetchImageFiles(img) {
    const none = { versions: {}, hashes: {} };
    const ids = ((img.meta || {}).civitaiResources || []).map((r) => r.modelVersionId).filter(Boolean);
    // A deleted version whose newest a chip or the Resources dialog fetched in
    // this page: the newest's file is the image's version's (#205).
    const substitutes = ids.map((id) => [id, substituteOf(id)]).filter(([, sub]) => sub);
    const asked = ids.concat(substitutes.map(([, sub]) => sub.versionId).filter((id) => !ids.includes(id)));
    const named = resourceNames(img.meta);
    // The resources' own hashes, and those the image keeps apart from them.
    const hashes = [...new Set([...imageResourceHashes(img),
                                ...named.map((n) => n.hash.toLowerCase()).filter(Boolean)])];
    // A prompt alone may name a library embedding: asked whenever it says anything (#179).
    const meta = img.meta || {};
    if (!ids.length && !hashes.length && !named.length && !meta.prompt && !meta.negativePrompt) return none;
    try {
        const data = await apiCall({ endpoint: '/model-manager/image-resources',
                                     params: { version_ids: asked.join(','), hashes: hashes.join(','),
                                               names: named.length ? JSON.stringify(named) : '' } });
        if (!data || !data.success) return none;
        for (const [id, sub] of substitutes) {
            const file = (data.versions || {})[String(sub.versionId)];
            if (file && !data.versions[String(id)]) data.versions[String(id)] = { ...file, substitute: sub.versionName };
        }
        return data;
    } catch (error) {
        console.warn('[ModelManager] Could not look up the image\'s resources:', error);
        return none;
    }
}

function promptBoxes(tab) {
    return { positive: gradioApp().querySelector(`#${tab}_prompt textarea`),
             negative: gradioApp().querySelector(`#${tab}_neg_prompt textarea`) };
}

// Why a download failed or paused is shown on its chip up to this many characters.
const CHIP_REASON_LENGTH = 60;
const shortReason = (why) => (why.length > CHIP_REASON_LENGTH ? `${why.slice(0, CHIP_REASON_LENGTH)}...` : why);

// Each chip's mark, beside its colour: whether it is here, can be
// downloaded, or cannot - so it reads without telling the colours apart -
// and, while a download is under way or has failed, how it is going.
const CHIP_MARKS = { have: '✓', download: '↓', unavailable: '⊘', busy: '…', failed: '!' };

export function showResourceChips(tab, chips) {
    resourceChips[tab] = chips && chips.length ? chips : null;
    const row = resourceChipRows[tab];
    if (!resourceChips[tab]) {
        row?.remove();
        return;
    }
    const element = row || document.createElement('div');
    resourceChipRows[tab] = element;
    element.id = `mm_resource_chips_${tab}`;
    element.className = 'mm-resource-chips';
    const pending = !!resourceChipsPending[tab];
    // The kind of embedding the send's model loads, from its plan.
    const loads = resourceChipSources[tab]?.embeddings;
    const stateOf = (chip) => (chip.installed ? skippedState(chip, loads) || sameNameState(chip)
        : missingChipState(chip));
    const chipsHtml = resourceChips[tab].map((chip, index) => {
        if (pending && !chip.installed) return '';
        const notes = [chip.kind === 'lora' ? `weight ${chip.written || chip.weight}` : 'embedding',
                       { negative: 'negative prompt', both: 'both prompts' }[chip.where]].filter(Boolean);
        const missing = stateOf(chip);
        const title = missing ? missing.title : `${chip.title} (${notes.join(', ')})`
            + (chip.substitute ? `: ${chip.substitute}, the newest, as the image's version is deleted from Civitai` : '');
        // Whether it can be used is said by colour and a mark; whether a
        // prompt holds it, by filled or outlined (updateResourceChipStates).
        // One the library has that the model skips still goes in and out of
        // the prompt: it is no missing chip.
        const state = !missing || missing.have ? 'have' : missing.unavailable ? 'unavailable' : 'download';
        const classes = !missing || chip.installed ? '' : missing.unavailable ? ' missing unavailable' : ' missing';
        // A download's progress fills the chip, rather than widening it.
        const progress = missing && missing.progress !== undefined
            ? ` data-progress style="--mm-chip-progress: ${Math.max(0, Math.min(100, Number(missing.progress)))}%"` : '';
        return `<button type="button" class="mm-resource-chip${classes}" data-state="${state}"
                        data-chip="${index}" ${missing && missing.busy ? 'disabled' : ''}${progress}
                        title="${escapeHtml(title)}">`
             + `<span class="mm-resource-chip-mark" aria-hidden="true">${missing?.mark || CHIP_MARKS[state]}</span>`
             + `<span class="mm-resource-chip-name">${escapeHtml(chip.name)}</span>`
             + '</button>';
    }).join('');
    // What each missing chip is doing, in words, on a line of its own under
    // the chips: it can grow and shrink without moving one of them.
    const statuses = pending ? '' : resourceChips[tab].map((chip, index) => {
        const missing = stateOf(chip);
        if (!missing || missing.quiet) return '';
        return `<span class="mm-resource-chip-status" data-status-chip="${index}"
                      data-state="${missing.have ? 'have' : missing.unavailable ? 'unavailable' : 'download'}"><b>${escapeHtml(chip.name)}</b>: `
             + `${escapeHtml(missing.note)}</span>`;
    }).join('');
    element.innerHTML = chipsHtml
        + (pending ? '<span class="mm-resource-chips-loading">Loading missing resources...</span>' : '')
        + '<button type="button" class="mm-btn secondary mm-btn-small" data-chips-clear>Clear</button>'
        + (statuses ? `<div class="mm-resource-chips-status">${statuses}</div>` : '')
        + '<div class="mm-resource-chips-key">'
        + `<span data-state="have">${CHIP_MARKS.have} in library</span>`
        + `<span data-state="download">${CHIP_MARKS.download} click to download</span>`
        + `<span data-state="unavailable">${CHIP_MARKS.unavailable} not available</span>`
        + '<span>filled: in the prompt</span>'
        + (resourceChips[tab].some((chip) => chip.installed && chip.byName)
            ? '<span class="mm-resource-chips-note">Some LoRAs and embeddings are matched by name, not by hash.</span>'
            : '')
        + '</div>';
    if (!row) element.addEventListener('click', (event) => onResourceChipClick(tab, event));
    keepResourceChips();
}

function onResourceChipClick(tab, event) {
    if (event.target.closest('[data-chips-clear]')) {
        delete resourceChipsPending[tab];
        showResourceChips(tab, null);
        return;
    }
    const button = event.target.closest('[data-chip]');
    const chip = button && !button.disabled && resourceChips[tab]?.[Number(button.dataset.chip)];
    if (!chip) return;
    if (!chip.installed) {
        const { resume } = missingChipState(chip);
        if (resume) downloads()?.control('resume', resume);
        else downloadChip(chip);
        return;
    }
    // Out of every prompt that has it - it may have been moved by hand - else
    // into each the image had it in, with its tag there (#294).
    const { positive, negative } = promptBoxes(tab);
    const holding = [positive, negative].filter((box) => promptHasChip(box?.value, chip));
    const into = { positive: [positive], negative: [negative], both: [positive, negative] }[chip.where];
    for (const box of holding.length ? holding : into) {
        if (!box) continue;
        box.value = toggleChip(box.value, box === negative ? { ...chip, ...chip.inNegative } : chip);
        box.dispatchEvent(new Event('input', { bubbles: true }));
    }
    updateResourceChipStates(tab);
}

/** Light each chip whose resource either prompt holds. */
export function updateResourceChipStates(tab) {
    const row = resourceChipRows[tab];
    const chips = resourceChips[tab];
    if (!row || !chips) return;
    const { positive, negative } = promptBoxes(tab);
    row.querySelectorAll('[data-chip]').forEach((button) => {
        const chip = chips[Number(button.dataset.chip)];
        const held = promptHasChip(positive?.value, chip) || promptHasChip(negative?.value, chip);
        button.classList.toggle('active', !!held);
    });
}

/**
 * Keep each tab's chips under its negative prompt, and lit to match. Run
 * after every UI update: Gradio can re-render the prompt column, and a paste
 * changes the prompts without an input event.
 */
function keepResourceChips() {
    for (const tab of Object.keys(resourceChips)) {
        if (!resourceChips[tab]) continue;
        const anchor = gradioApp().querySelector(`#${tab}_neg_prompt_row`);
        const row = resourceChipRows[tab];
        if (anchor && row && anchor.nextElementSibling !== row) anchor.after(row);
        for (const box of Object.values(promptBoxes(tab))) {
            if (box && !box.dataset.mmChipsWatched) {
                box.dataset.mmChipsWatched = '1';
                box.addEventListener('input', () => updateResourceChipStates(tab));
            }
        }
        updateResourceChipStates(tab);
    }
}

/**
 * Started by Send (#182): the chips kept in place after each update, and the
 * Resources dialog's downloads (resources.mjs) followed - each step redraws
 * them, and one in the library has them look again.
 */
export function start(scope) {
    scope.afterUpdate(keepResourceChips);
    if (typeof window === 'undefined') return;
    // The family names the chips say "made for" with (#377), asked once a page.
    uiOptions();
    scope.listen(window, 'mm-resource-downloads', (event) => {
        if (event.detail?.installed) refreshResourceChips(event.detail.landed);
        else redrawResourceChips();
    });
}
