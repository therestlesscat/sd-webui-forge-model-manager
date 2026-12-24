// The viewer's panel, the same in every gallery (#495): an image's prompts
// whole, its resources as chips, the gallery's rows, then every field of its
// data by the shape of its value, with Hires fix and each ADetailer unit in a
// table of their own. Five galleries drew it three ways: the Civitai ones a
// copy of the card's text, which read nine fixed settings and the first
// ADetailer unit alone; the Generations tab listed the paste parser's Hires
// defaults as if Hires fix had run.
//
// Each rule of the drawing on made-up images, and Show JSON's window.
import { checker, mountTab, sharedModule, startServices } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_model_manager.py');
const { check, done } = checker();
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ success: true }) });
await startServices('calls.mjs', 'core.mjs', 'image_info.mjs');
const { imageInfoHtml, shapeOf } = await sharedModule('image_info.mjs');

const host = document.createElement('div');
document.body.appendChild(host);
const draw = (image, options) => {
    host.innerHTML = imageInfoHtml(image, options);
    return host;
};
const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
// The fields outside the groups, by their headings: a plain field's value, a
// table's rows, or a button's count.
const headings = () => Array.from(host.querySelectorAll('.mm-info-fields > .mm-info-field > .mm-info-heading')).map(text);
const field = (name) => {
    const found = Array.from(host.querySelectorAll('.mm-info-fields > .mm-info-field'))
        .find((f) => text(f.querySelector('.mm-info-heading')) === name);
    return found ? text(found.querySelector('.mm-info-value')) : undefined;
};
const table = (title) => Array.from(host.querySelectorAll('table.mm-info-table'))
    .find((t) => t.querySelector(':scope > caption') && text(t.querySelector(':scope > caption')) === title);
const tableRows = (t) => Array.from(t?.querySelectorAll(':scope > tbody > tr') || [])
    .map((tr) => Array.from(tr.children).map((c) => [c.tagName.toLowerCase(), c.getAttribute('colspan') || '1', text(c)]));
const captions = () => Array.from(host.querySelectorAll('table.mm-info-table > caption')).map(text);

// ------------------------------------------------- plain fields, named as Forge names them
draw({ id: 7, width: 832, height: 1216, seed: 99,
       meta: { prompt: 'a lighthouse', negativePrompt: 'blurry', steps: 20, sampler: 'Euler a', cfgScale: 7, clipSkip: 2,
               seed: 99, Size: '832x1216', 'Size-1': 832, 'Size-2': 1216, Model: 'model_x', nsfw: false, quantity: 0 } });
check('the prompts whole, each in its box',
      Array.from(host.querySelectorAll('.mm-info-prompt')).map(text), ['a lighthouse', 'blurry']);
check('every plain field a row, under the name Forge gives it; yes or no, and 0, as written',
      [field('Steps'), field('Sampler'), field('CFG scale'), field('Clip skip'), field('Model'), field('nsfw'), field('quantity')],
      ['20', 'Euler a', '7', '2', 'model_x', 'false', '0']);
check('Image ID, Size and Seed once each, and none of the stored names they replace',
      [field('Image ID'), field('Size'), field('Seed'),
       headings().filter((h) => ['seed', 'Size-1', 'Size-2', 'steps', 'sampler', 'cfgScale', 'clipSkip'].includes(h))],
      ['7', '832×1216', '99', []]);

// ------------------------------------------------- Size: the asked size, else width and height
draw({ id: 8, width: 1664, height: 2432, meta: { width: 832, height: 1216 } });
check('a Civitai image with no Size: the asked size read from its width and height, which are not listed again',
      [field('Size'), headings().includes('width'), headings().includes('height')], ['1664×2432 · asked 832×1216', false, false]);
draw({ id: 9, width: 512, height: 512, meta: { width: { inputs: { value: 512 }, class_type: 'PrimitiveInt' }, height: 512 } });
check('a width that is a ComfyUI node is no size: it is listed, by its shape',
      [field('Size'), headings().includes('width'),
       host.querySelector('[data-action="imageInfo.showJson"]')?.dataset.field], ['512×512', true, 'width']);

// ------------------------------------------------- Hires fix
const DEFAULTS = { 'Hires resize-1': 0, 'Hires resize-2': '0', 'Hires sampler': 'Use same sampler',
                   'Hires schedule type': 'Use same scheduler', 'Hires checkpoint': 'Use same checkpoint',
                   'Hires prompt': '', 'Hires negative prompt': '', 'Hires VAE/TE': ['Use same choices'] };
draw({ id: 10, meta: { steps: 20, ...DEFAULTS } });
check('only the paste parser\'s defaults: no Hires fix table, no Hires row', [captions(), headings().filter((h) => /Hires/.test(h))], [[], []]);
draw({ id: 11, meta: { ...DEFAULTS, 'Denoising strength': 0.4, 'Hires upscaler': '4x-UltraSharp', 'Hires upscale': 2, 'Hires steps': 15,
                       'Hires prompt': 'sharp, crisp', 'Hires negative prompt': 'blurry hands' } });
check('Hires fix ran: one table, the prefix taken off each name, the defaults left out, its prompt across both columns',
      tableRows(table('Hires fix')),
      [[['th', '1', 'Upscaler'], ['td', '1', '4x-UltraSharp']], [['th', '1', 'Upscale'], ['td', '1', '2']],
       [['th', '1', 'Steps'], ['td', '1', '15']], [['th', '2', 'Prompt']], [['td', '2', 'sharp, crisp']],
       [['th', '2', 'Negative prompt']], [['td', '2', 'blurry hands']]]);
check('its title in the card\'s class, so one rule colours both',
      table('Hires fix')?.querySelector('caption')?.className, 'mm-image-hires');
check('the denoising strength a field of its own, as Forge writes it', field('Denoising strength'), '0.4');

// ------------------------------------------------- ADetailer, a table per unit
draw({ id: 12, meta: {
    'ADetailer model 10th': 'z.pt', 'ADetailer model 2nd': 'hand.pt', 'ADetailer model': 'face.pt',
    'ADetailer conf': 0.3, 'ADetailer dilate/erode': 4, 'ADetailer version': '24.9.0',
    'ADetailer prompt 2nd': 'detailed hands, five fingers', 'ADetailer confidence 2nd': 0.35 } });
check('a table per unit, in order by number: 2nd before 10th', captions(), ['ADetailer', 'ADetailer 2nd', 'ADetailer 10th']);
check('the first unit\'s: Civitai\'s spellings as written, and a field with no ending',
      tableRows(table('ADetailer')).map((r) => r.map(([, , t]) => t)),
      [['Model', 'face.pt'], ['Conf', '0.3'], ['Dilate/erode', '4'], ['Version', '24.9.0']]);
check('a later unit\'s prompt in two rows across both columns, after its fields',
      tableRows(table('ADetailer 2nd')),
      [[['th', '1', 'Model'], ['td', '1', 'hand.pt']], [['th', '1', 'Confidence'], ['td', '1', '0.35']],
       [['th', '2', 'Prompt']], [['td', '2', 'detailed hands, five fingers']]]);
check('in the card\'s ADetailer class', table('ADetailer 10th')?.querySelector('caption')?.className, 'mm-image-adetailer');

// ------------------------------------------------- every other field by its shape
draw({ id: 13, meta: {
    'VAE/TE': ['ae.safetensors', 'clip_l.safetensors'], mixed: [null, 'a', true],
    'ControlNet 0': { Module: 'canny', Weight: 0.8, Enabled: true },
    extra: { remixOfId: 5, remixOf: { imageId: 5 } },
    comfy: JSON.stringify({ prompt: { 3: { class_type: 'KSampler', inputs: { steps: 20 } } } }),
    civitaiResources: [{ type: 'checkpoint', modelVersionId: 1001 }],
    flatText: '{"a": 1, "b": "two"}', bracketed: '[]', braced: '{}', looksLikeJson: '[masterpiece], {best}',
    '': {}, emptyList: [],
    'ADetailer model': 'face.pt', 'ADetailer prompt': { detailed_face_v1: '0.8' },
    'ADetailer prompt 2nd': { pos: { a: 1 } }, 'ADetailer list': ['one', 'two'] } });
check('a list of plain values: one field, joined; a value that is not text as JSON writes it',
      [field('VAE/TE'), field('mixed')], ['ae.safetensors, clip_l.safetensors', 'null, a, true']);
check('a single-level object: a table titled with its name, a row per key, its title plain',
      [tableRows(table('ControlNet 0')).map((r) => r.map(([, , t]) => t)), table('ControlNet 0')?.querySelector('caption')?.className],
      [[['Module', 'canny'], ['Weight', '0.8'], ['Enabled', 'true']], '']);
const buttons = () => Array.from(host.querySelectorAll('[data-action="imageInfo.showJson"]'))
    .map((b) => [b.dataset.field, text(b.closest('.mm-info-object')?.querySelector('.mm-info-heading'))]);
check('a multi-level object, and text holding one: its name, Show JSON, and how much it holds',
      buttons().filter(([f]) => ['extra', 'comfy', 'civitaiResources'].includes(f)),
      [['extra', '2 fields'], ['comfy', '1 field'], ['civitaiResources', '1 item']]);
check('the button carries the field\'s name and none of its JSON',
      Array.from(host.querySelectorAll('[data-action="imageInfo.showJson"]')).map((b) => Object.keys(b.dataset).sort()),
      Array(4).fill(['action', 'field']));
check('text holding a single-level object: its table', tableRows(table('flatText')).map((r) => r.map(([, , t]) => t)),
      [['a', '1'], ['b', 'two']]);
check('text reading as an empty list or object, or only looking like JSON: shown as written',
      [field('bracketed'), field('braced'), field('looksLikeJson')], ['[]', '{}', '[masterpiece], {best}']);
check('an empty object or list: nothing', [headings().includes(''), headings().includes('emptyList'), !!table('')],
      [false, false, false]);
check('an object in a group: rows across its table - its name, then its own table, its joined values or the button',
      tableRows(table('ADetailer')).map((r) => r.map(([tag, span, t]) => `${tag}${span}:${t}`).join(' ')),
      ['th1:Model td1:face.pt', 'th2:Prompt', 'td2:detailed_face_v1 0.8', 'th2:List', 'td2:one, two']);
check('and a deeper one there behind the button, named by its key',
      [buttons().find(([f]) => f === 'ADetailer prompt 2nd'), !!table('ADetailer 2nd')?.querySelector('[data-action]')],
      [['ADetailer prompt 2nd', '1 field'], true]);
check('the shapes as the rules read them', [shapeOf({ x: [1, 2] }).kind, shapeOf([{ a: 1 }]).kind, shapeOf({ a: null }).kind,
                                            shapeOf('[1, 2]').kind, shapeOf('[]').kind, shapeOf(0).kind],
      ['nested', 'nested', 'flat', 'list', 'plain', 'plain']);

draw({ id: 21, meta: { hashes: { 'lora:a_long_style_name': 'abc', model: 'def' } } });
check('a key with no spaces may break after its _ and :, so its table fits the panel; its text as written',
      [table('hashes')?.querySelector('th')?.innerHTML, tableRows(table('hashes'))[0]?.map(([, , t]) => t)],
      ['lora:<wbr>a_<wbr>long_<wbr>style_<wbr>name', ['lora:a_long_style_name', 'abc']]);

// ------------------------------------------------- resources, the gallery's rows and buttons
draw({ id: 14, meta: { steps: 20, resources: [{ type: 'lora', name: 'Ink sketch', weight: 0.7 }] } },
     { rows: [['Made', 'Dec 12, 2026 · txt2img'], ['Checkpoint', 'model.safetensors']],
       buttons: '<div class="mm-info-buttons"><button type="button">Copy infotext</button></div>' });
check('the resources as chips, the list itself not a field',
      [text(host.querySelector('.mm-info-resources .mm-resource-lora')), headings().includes('resources')],
      ['LoRA Ink sketch (0.7)', false]);
check('the gallery\'s rows first, then Image ID', headings().slice(0, 3), ['Made', 'Checkpoint', 'Image ID']);
check('its buttons last', host.lastElementChild?.className, 'mm-info-buttons');

// ------------------------------------------------- the server's reading, only where asked
const READ = { id: 15, mm_sampler: 'DPM++ 2M', mm_scheduler: 'Karras',
               meta: { sampler: 'DPM++ 2M Karras', Sampler: 'DPM++ 2M Karras', 'Schedule type': 'Karras', scheduler: 'karras' } };
draw(READ, { reading: true });
check('asked for: Sampler and Schedule type from the reading, the data\'s not listed again',
      [field('Sampler'), field('Schedule type'), headings().filter((h) => h === 'Sampler' || h === 'scheduler').length],
      ['DPM++ 2M', 'Karras', 1]);
draw({ ...READ, mm_scheduler: null }, { reading: true });
check('a reading that names no schedule type: the data\'s kept', [field('Sampler'), field('Schedule type'), field('scheduler')],
      ['DPM++ 2M', 'Karras', 'karras']);
draw(READ);
check('not asked for, as for a generation: the data as it is', [field('Sampler'), field('Schedule type')], ['DPM++ 2M Karras', 'Karras']);

const MAPPED = { ...READ, mm_sampler: 'DPM2 a', mm_sampler_as: 'Euler a', mm_scheduler: 'beta57', mm_scheduler_as: 'Beta',
                 meta: { sampler: 'DPM2 a', 'Schedule type': 'beta57' } };
draw(MAPPED, { reading: true });
check('26. a Civitai gallery\'s panel shows the stand-ins Send will use (#507)', [field('Sampler'), field('Schedule type')],
      ['DPM2 a \u2192 Euler a', 'beta57 \u2192 Beta']);
draw({ ...MAPPED, mm_scheduler: null, meta: { sampler: 'DPM2 a' } }, { reading: true });
check('28. no schedule type in the image, one picked beside its sampler: a row for it', field('Schedule type'), 'none \u2192 Beta');
draw({ ...MAPPED, mm_scheduler: null, mm_scheduler_as: undefined, meta: { sampler: 'DPM2 a' } }, { reading: true });
check('    and none with none picked (guard)', field('Schedule type') === undefined, true);
draw(MAPPED);
check('26. your own generation\'s, what it was made with alone (guard)', [field('Sampler'), field('Schedule type')], ['DPM2 a', 'beta57']);

// ------------------------------------------------- markup in the data is text
draw({ id: 16, meta: { '<b>k</b>': '<img src=x onerror=alert(1)>', obj: { '<i>a</i>': '<script>x</script>' },
                       nested: { '<u>n</u>': { a: 1 } } } });
check('a name or a value holding markup, plain or in a table, is drawn as text',
      [host.querySelectorAll('img, script, b, i, u').length, field('<b>k</b>'), tableRows(table('obj'))[0]?.map(([, , t]) => t)],
      [0, '<img src=x onerror=alert(1)>', ['<i>a</i>', '<script>x</script>']]);

draw({ id: 20, meta: { 'Hires <b>up</b>': '<img src=x onerror=alert(1)>', 'Hires prompt': '<script>p()</script>',
                       'ADetailer <i>m</i>': '<u>v</u>', 'ADetailer <b>neg</b> prompt': '<i>x</i>',
                       'ADetailer prompt': { '<b>lora</b>': '<i>1</i>' },
                       'say "hi" <b>': { a: { b: 1 } } } });
check('in the Hires fix and ADetailer tables too: a name, a value, a prompt and an object\'s keys as text',
      [host.querySelectorAll('img, script, b, i, u').length,
       tableRows(table('Hires fix')).map((r) => r.map(([, , t]) => t)),
       tableRows(table('ADetailer')).map((r) => r.map(([, , t]) => t))],
      [0, [['<b>up</b>', '<img src=x onerror=alert(1)>'], ['Prompt'], ['<script>p()</script>']],
       [['<i>m</i>', '<u>v</u>'], ['<b>neg</b> prompt'], ['<i>x</i>'], ['Prompt'], ['<b>lora</b> <i>1</i>']]]);
check('a key holding a quote and markup stays the button\'s whole field name',
      host.querySelector('[data-action="imageInfo.showJson"]')?.dataset.field, 'say "hi" <b>');

// ------------------------------------------------- Show JSON
const windowOpen = () => document.getElementById('mm_meta_modal');
// A press of a button a break took away presses nothing, and the checks after it say so.
const press = (el) => el?.dispatchEvent(new window.Event('click', { bubbles: true }));
draw({ id: 17, meta: { extra: { only: 'the first panel' }, gone: { a: { b: 1 } } } });
const stale = host.querySelector('[data-field="gone"]')?.cloneNode(true);
draw({ id: 18, meta: { extra: { only: 'the second panel', deep: { x: [1, 2] } }, comfy: { prompt: { 3: { class_type: 'KSampler' } } } } });
press(host.querySelector('[data-field="comfy"]'));
check('of two, the field pressed', [document.getElementById('mm_meta_modal')?.querySelector('h3')?.textContent,
                                    JSON.parse(document.getElementById('mm_meta_modal')?.querySelector('.mm-info-json')?.textContent || 'null')],
      ['comfy', { prompt: { 3: { class_type: 'KSampler' } } }]);
document.getElementById('mm_meta_modal')?.querySelector('.mm-modal-close')?.dispatchEvent(new window.Event('click', { bubbles: true }));
press(host.querySelector('[data-field="extra"]'));
check('Show JSON opens the window, titled with the field\'s name, its JSON from the panel drawn last',
      [!!windowOpen()?.open, text(windowOpen()?.querySelector('h3')), JSON.parse(windowOpen()?.querySelector('.mm-info-json')?.textContent || 'null')],
      [true, 'extra', { only: 'the second panel', deep: { x: [1, 2] } }]);
check('with Copy JSON copying the same', JSON.parse(windowOpen()?.querySelector('[data-copy]')?.getAttribute('data-copy') || 'null')?.only,
      'the second panel');
windowOpen()?.querySelector('.mm-modal-close')?.dispatchEvent(new window.Event('click', { bubbles: true }));
if (stale) host.appendChild(stale);
press(stale);
check('a field no panel drawn last has opens nothing', windowOpen(), null);
draw({ id: 19, meta: { '<b>x</b>': { a: { '<i>y</i>': 1 } } } });
press(host.querySelector('[data-action="imageInfo.showJson"]'));
check('the window\'s title and JSON hold markup as text',
      [windowOpen()?.querySelectorAll('b, i').length, text(windowOpen()?.querySelector('h3'))], [0, '<b>x</b>']);

done();
