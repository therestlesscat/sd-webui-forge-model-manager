"""
Saving your images (#130): one image as its own file, from the route that
serves it (/model-manager/generations/images/{id}/file, api/generations.py).

Asked with `download=1`, the route answers the file as an attachment under
its own name - a name outside ASCII as `filename*` - and says
`Content-Encoding: identity`, so Forge's GZip middleware, first in both
WebUIs, passes it whole, with its length. Asked without it, the route answers
as it always has. The library is a stand-in naming two files on disk.
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402

webui_stub.install()

import model_manager.api.generations as generations_api  # noqa: E402

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


WORK = os.path.join(TESTS, 'work', 'generations_save')
os.makedirs(WORK, exist_ok=True)
PNG = b'\x89PNG\r\n\x1a\n' + bytes(range(256)) * 40
FILES = {12: os.path.join(WORK, '00012-1234567890.png'), 13: os.path.join(WORK, 'café night 夜.png')}
for path in FILES.values():
    with open(path, 'wb') as out:
        out.write(PNG)


class Library:
    def get_generation_image_path(self, image_id):
        return FILES.get(image_id) or (os.path.join(WORK, 'gone.png') if image_id == 14 else None)


generations_api.get_models_db = lambda: Library()

try:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from starlette.middleware.gzip import GZipMiddleware
except ImportError:
    TestClient = None

if TestClient:
    app = FastAPI()
    # As both WebUIs add it, first (modules/initialize_util.py).
    app.add_middleware(GZipMiddleware, minimum_size=1000)
    generations_api.register(app)
    client = TestClient(app)

    saved = client.get('/model-manager/generations/images/12/file', params={'download': 1},
                       headers={'Accept-Encoding': 'gzip'})
    check('download=1: the file\'s bytes', (saved.status_code, saved.content == PNG), (200, True))
    check('as an attachment under its own name', saved.headers.get('content-disposition'),
          'attachment; filename="00012-1234567890.png"')
    check('through Forge\'s GZip middleware, asked with gzip: not compressed, its length kept',
          (saved.headers.get('content-encoding'), saved.headers.get('content-length')), ('identity', str(len(PNG))))

    saved = client.get('/model-manager/generations/images/13/file', params={'download': 1})
    check('a name outside ASCII comes as filename*, the browser\'s to decode',
          saved.headers.get('content-disposition'),
          "attachment; filename*=utf-8''caf%C3%A9%20night%20%E5%A4%9C.png")

    for image_id, why in ((14, 'a file gone since it was recorded'), (99, 'an id nobody recorded')):
        check(f'{why}: 404, as before', client.get(f'/model-manager/generations/images/{image_id}/file',
                                                   params={'download': 1}).status_code, 404)

    # The route as the viewer and the tiles load it: unchanged.
    shown = client.get('/model-manager/generations/images/12/file', headers={'Accept-Encoding': 'gzip'})
    check('without download: the same bytes, no Content-Disposition, typed as the file',
          (shown.status_code, shown.content == PNG, shown.headers.get('content-disposition'),
           shown.headers.get('content-type')), (200, True, None, 'image/png'))
    check('    and compressed by Forge\'s GZip middleware as before: no identity on a plain load',
          shown.headers.get('content-encoding'), 'gzip')
else:
    check('FastAPI importable', False)

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
