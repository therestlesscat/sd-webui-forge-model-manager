// What holds the page still - body.mm-modal-open, overflow hidden - while
// something is open over it (#122). The image viewer, the metadata and
// Resources window, and the settings window each set the class, and each took
// it off when it closed, whatever else was still open: Show All opened from
// the viewer, then closed, left the page under the viewer free to scroll.
//
// Here: the page is held while anything holds it, and let go with the last;
// and nothing but core.mjs's holdPage() touches the class.
import { readdirSync, readFileSync } from 'node:fs';
import { ROOT, checker, mountTab, sharedModule } from './harness.mjs';

mountTab('model_manager/ui/tab_model_manager.py');
const { check, done } = checker();
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ success: true }) });

const { openViewer, closeViewer, openMetaModal } = await sharedModule('viewer.mjs');
const held = () => document.body.classList.contains('mm-modal-open');
const closeDialog = () => document.querySelector('#mm_meta_modal .mm-modal-close')
    .dispatchEvent(new window.Event('click', { bubbles: true }));
const source = {
    count: () => 1, media: () => ({ url: 'https://example.invalid/1.jpeg' }),
    buttons: () => '', details: () => '', more: () => false,
};
const dialog = (title) => `<dialog class="mm-window" id="mm_meta_modal"><div class="mm-modal">
    <div class="mm-modal-header"><h3>${title}</h3><button class="mm-modal-close">&times;</button></div></div></dialog>`;

check('nothing open, the page is free', held(), false);
openViewer(source, 0);
check('the viewer holds it', held(), true);
for (const title of ['Image Metadata', 'Resources']) {
    openMetaModal(dialog(title));
    closeDialog();
    check(`${title} opened over the viewer and closed: the viewer still holds the page`,
          [!!document.getElementById('mm_meta_modal'), held()], [false, true]);
}
closeViewer();
check('the viewer closed, the last: the page is free again', held(), false);

openMetaModal(dialog('Image Metadata'));
check('a window on its own holds it', held(), true);
closeDialog();
check('and lets it go', held(), false);

// Drawn again while open - Resources filling in as Civitai answers (#292):
// the same window, on top, the page held, focus where it was.
openMetaModal(dialog('Resources'));
const first = document.getElementById('mm_meta_modal');
first.querySelector('.mm-modal-close').focus();
openMetaModal(dialog('Resources, filled in'));
const again = document.getElementById('mm_meta_modal');
check('redrawn while open: the same window, its new content, still on top and holding the page',
      [again === first, again.querySelector('h3')?.textContent, window.__topLayer.at(-1) === first, held()],
      [true, 'Resources, filled in', true, true]);
check('and focus kept on its ×, drawn again', document.activeElement, again.querySelector('.mm-modal-close'));
check('one window on the page', document.querySelectorAll('#mm_meta_modal').length, 1);
closeDialog();
check('its × still closes it', [!!document.getElementById('mm_meta_modal'), held()], [false, false]);

// The scrollbar's room (#510). The hold hides the page's scrollbar, and the
// page got wider by it: a grid short of one more column by less than that got
// it, and lost it as the window closed. linkedom lays nothing out, so a page
// stands in: 1240.4 px wide, its scrollbar taking 15.2 of them while it shows.
const page = { wide: 1240.4, bar: 15.2, view: 2000, cuts: false, scrolls: [] };
const barNow = () => (held() ? 0 : page.bar);
Object.getPrototypeOf(window.HTMLElement.prototype).getBoundingClientRect = function rect() {
    return { left: 0, top: 0, width: this.style?.width === '100vw' ? page.wide : page.wide - barNow() };
};
window.innerWidth = 1240;
// Near its end, the page let go is laid out without its scrollbar first, a
// row shorter, and the browser cuts the scroll to it: seen in Edge, up to 90 px.
Object.defineProperty(window, 'scrollY', { configurable: true, get() {
    if (page.cuts && !held()) { page.view = 1916; page.cuts = false; }
    return page.view;
} });
// As a browser: with smooth scrolling set on the page, only an instant one is there at once.
window.scrollTo = (to, y) => {
    page.scrolls.push(to?.top ?? y);
    if (to?.behavior === 'instant') page.view = to.top;
};
const room = () => {
    const kept = document.body.style.getPropertyValue('--mm-page-bar');
    return kept ? Number(parseFloat(kept).toFixed(2)) : null;
};

const parts = document.body.children.length;
check('nothing open, no room is kept', room(), null);
openViewer(source, 0);
check('held, the page keeps its scrollbar\'s room, not rounded', room(), 15.2);
openMetaModal(dialog('Resources'));
check('a window over the viewer leaves it as it is: the scrollbar is gone by then', room(), 15.2);
closeDialog();
check('and closing it, the viewer still open', room(), 15.2);
closeViewer();
check('the last closed, no room is kept', room(), null);
check('what the room was read with is not left on the page', document.body.children.length, parts);
check('and the page, where it was, is not scrolled', [window.scrollY, page.scrolls], [2000, []]);
openMetaModal(dialog('Resources'));
page.cuts = true;
closeDialog();
check('cut short as its scrollbar comes back, the page is put back where it was', window.scrollY, 2000);
page.bar = 0;
openMetaModal(dialog('Resources'));
check('a page with no scrollbar, or one that takes no room, keeps none', Number(room()), 0);
closeDialog();

// What takes the room: the page's own rule, and each part of ours pinned to
// the window's right edge, which the page's padding does not reach.
const css = readFileSync(`${ROOT}/style.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, name, body]) => ({
    name: name.trim(),
    says: Object.fromEntries(body.split(';').map((line) => line.split(/:(.*)/s).slice(0, 2).map((part) => part.trim())).filter(([k]) => k)),
}));
const hold = rules.find((rule) => rule.name === 'body.mm-modal-open')?.says || {};
check('held, the page does not scroll, and is padded by that room, inside its own width',
      [hold.overflow, hold['padding-right'], hold['box-sizing']],
      ['hidden !important', 'var(--mm-page-bar, 0px) !important', 'border-box']);
const fixed = rules.filter(({ says }) => /^fixed\b/.test(says.position));
// The menus are placed by their left edge, the viewer covers the window: a new
// one is added here once it is known to stay put while the page is held.
check('every part placed against the window is one looked at', fixed.flatMap(({ name }) => name.split(/,\s*/)).sort(),
      ['.gen-menu', '.gen-menu-panel', '.mm-notices', '.mm-scroll-to-top', '.mm-viewer']);
check('the notices and the round button stay where they are while the page is held',
      ['.mm-notices', '.mm-scroll-to-top'].map((name) => fixed.find((rule) => rule.name === name)?.says.right),
      ['calc(16px + var(--mm-page-bar, 0px))', 'calc(30px + var(--mm-page-bar, 0px))']);

// One place sets the class: every module of the page, read for it.
const files = [...readdirSync(`${ROOT}/javascript`).filter((f) => f.endsWith('.mjs')),
               ...['shared', 'tabs', 'repairs'].flatMap((folder) => readdirSync(`${ROOT}/javascript/${folder}`)
                   .filter((f) => f.endsWith('.mjs')).map((f) => `${folder}/${f}`))];
check('the tabs and the repairs are read too', ['tabs/gallery.mjs', 'repairs/comfy_fill.mjs'].every((f) => files.includes(f)), true);
const touching = files.filter((f) => /classList\.(add|remove|toggle)\(\s*'mm-modal-open'/
    .test(readFileSync(`${ROOT}/javascript/${f}`, 'utf8')));
check('nothing but holdPage() in core.mjs sets or clears the class', touching, ['shared/core.mjs']);

done();
