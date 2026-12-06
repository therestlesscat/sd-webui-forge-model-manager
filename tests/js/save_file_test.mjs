// The page's Save action (#130): a button with `data-save-url` hands the
// browser that address as its own download - an <a download> made, pressed
// and taken away again, inside the dialog open on top when there is one - a
// modal dialog leaves the page behind it inert - else in the page; the
// viewer is no <dialog>, and leaves the page live. The server's answer names
// the file. Only an address of this page's own origin under /model-manager/
// is saved, read with the page's own address - never through safeUrl, which
// reads a relative address against Civitai - and a second press of the same
// address within 2 s is the first one's.
import { checker, mountTab, saves, sharedModule, startServices } from './harness.mjs';

const { window, document } = mountTab('model_manager/ui/tab_gallery.py');
const { check, done } = checker();
await startServices('core.mjs');
const { saveFile } = await sharedModule('core.mjs');

const press = (url, where = document.body) => {
    where.insertAdjacentHTML('beforeend', '<button type="button" class="mm-btn secondary">Save image</button>');
    const button = where.lastElementChild;
    button.setAttribute('data-save-url', url);
    button.dispatchEvent(new window.Event('click', { bubbles: true }));
    button.remove();
};
const since = (from) => saves.slice(from);
// What any other listener of the page hears: the anchor's own click must reach none.
const heard = [];
document.addEventListener('click', (event) => heard.push(event.target.tagName));

let from = saves.length;
press('/model-manager/images/save?image_id=12');
check('pressed: the browser asks this server\'s address, its answer naming the file',
      since(from).map(({ href, name }) => [href, name]),
      [['http://localhost:7860/model-manager/images/save?image_id=12', '']]);
check('the anchor taken away once pressed, and no listener of the page hearing its click',
      [since(from)[0]?.anchor.isConnected, heard.includes('A')], [false, false]);

from = saves.length;
press('/model-manager/images/save?image_id=12');
check('a second press of the same address at once: the first one\'s, nothing more', since(from), []);
press('/model-manager/images/save?image_id=13');
check('another address at once: its own', since(from).map(({ href }) => href),
      ['http://localhost:7860/model-manager/images/save?image_id=13']);

from = saves.length;
for (const bad of ['https://evil.example/model-manager/images/save?image_id=14',
                   'http://localhost:7861/model-manager/images/save?image_id=14',
                   '/sdapi/v1/options', '/file=C:/secret.png', 'javascript:alert(1)',
                   '//evil.example/model-manager/images/save', '']) {
    press(bad);
    check(`not this page's own /model-manager/ (${bad || 'empty'}): nothing saved`, since(from), []);
}
check('and saveFile says it started nothing', saveFile('https://evil.example/x'), false);

// Inside the dialog open on top, as the viewer opens one.
document.body.insertAdjacentHTML('beforeend', '<dialog id="lower"></dialog><dialog id="upper"></dialog>');
document.getElementById('lower').showModal();
document.getElementById('upper').showModal();
from = saves.length;
press('/model-manager/images/save?image_id=15');
check('a dialog open: the anchor goes inside the one on top, and is taken away',
      since(from).map(({ dialog, anchor }) => [dialog, anchor.isConnected]), [['upper', false]]);
document.getElementById('upper').close();
document.getElementById('lower').close();
from = saves.length;
press('/model-manager/images/save?image_id=16');
check('no dialog open: in the page', since(from).map(({ inDialog }) => inDialog), [false]);

done();
