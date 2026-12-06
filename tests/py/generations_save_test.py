"""
Saving your images (#130): one image as its own file, from the route that
serves it (/model-manager/generations/images/{id}/file, api/generations.py);
several as one zip (/model-manager/generations/save, then its token's address).

Asked with `download=1`, the route answers the file as an attachment under
its own name - a name outside ASCII as `filename*` - and says
`Content-Encoding: identity`, so Forge's GZip middleware, first in both
WebUIs, passes it whole, with its length. Asked without it, the route answers
as it always has.

Several are named in a POST - images, and generations, every image of each -
and the files on disk kept under a token for 10 minutes, tokens past theirs
dropped as a new one is kept; the token's address answers a zip - one already
streaming finishing whatever becomes of its token - stored, each file under its own name
(a second of one name, compared without case, as " (2)"), written as the
files are read: one that cannot be opened is left out, one dated before 1980
written as 1980. A pick of one file is answered with its id, to be saved
alone. The library is a stand-in naming files on disk.
"""
import io
import os
import re
import sys
import time
import zipfile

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
OTHER = os.path.join(WORK, 'other')
os.makedirs(OTHER, exist_ok=True)
GONE_PATH = os.path.join(WORK, 'gone.png')
FILES = {12: os.path.join(WORK, '00012-1234567890.png'), 13: os.path.join(WORK, 'café night 夜.png'),
         21: os.path.join(WORK, '00021-1.png'), 23: os.path.join(WORK, '00023-1.png'),
         31: os.path.join(WORK, 'A.png'), 32: os.path.join(OTHER, 'a.png'), 41: os.path.join(WORK, 'old.png'),
         42: os.path.join(WORK, 'held.png')}
for image_id, path in FILES.items():
    with open(path, 'wb') as out:
        out.write(PNG if image_id in (12, 13) else PNG + bytes([image_id]))
# A file dated 1979, before a zip can say.
os.utime(FILES[41], (time.mktime((1979, 6, 1, 12, 0, 0, 0, 0, -1)),) * 2)
# Generation 7: three images, the second's file gone; 8: two of one name in two folders; 9: 1979 and held.
GENERATIONS = {7: [21, 22, 23], 8: [31, 32], 9: [41, 42], 10: [12]}


class Library:
    def get_generation_image_path(self, image_id):
        if image_id == 51:
            return FILES[12].upper()
        return FILES.get(image_id) or (GONE_PATH if image_id in (14, 22) else None)

    def get_generation(self, generation_id):
        ids = GENERATIONS.get(generation_id)
        return None if ids is None else {'images': [{'id': i, 'path': self.get_generation_image_path(i)} for i in ids]}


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

    # ------------------------------------------------- several, as one zip
    # A route that raises is answered 500 here, as the server answers it, so a
    # break fails each check by name rather than ending the suite (tests/AGENTS.md,
    # "A break must fail a check, not crash the suite").
    safe = TestClient(app, raise_server_exceptions=False)

    def post(**form):
        reply = safe.post('/model-manager/generations/save', data=form)
        try:
            return reply.json()
        except ValueError:
            return {'status': reply.status_code}

    def zip_of(token, **headers):
        reply = safe.get(f'/model-manager/generations/save/{token}', headers=headers)
        try:
            return reply, zipfile.ZipFile(io.BytesIO(reply.content))
        except zipfile.BadZipFile:
            return reply, None

    def names_in(archive):
        return archive.namelist() if archive else None

    answer = post(image_ids='12', generation_ids='7,8')
    check('an image and two generations: every file of each, the gone one counted, a token',
          (answer.get('success'), answer.get('files'), answer.get('gone'), bool(answer.get('token'))), (True, 5, 1, True))
    check('a selection\'s zip named by the server\'s clock, to the minute',
          bool(re.fullmatch(r'generations-\d{4}-\d{2}-\d{2}-\d{4}\.zip', answer.get('name') or '')), True)
    check('an image of a picked generation counted once', post(image_ids='21', generation_ids='7').get('files'), 2)
    check('one batch: generation-<id>.zip', post(generation_ids='8').get('name'), 'generation-8.zip')
    check('a task\'s tile: task-<id>.zip, the task named only for that', post(generation_ids='7,8', task_id='5').get('name'),
          'task-5.zip')
    check('a task id that is no number: no task named, and no error',
          (post(generation_ids='7,8', task_id='\u00b2').get('success'), post(generation_ids='7,8', task_id='\u00b2').get('name')
           == 'task-2.zip'), (True, False))
    check('one file two records name - two generations saved over one file: in once, saved alone',
          post(image_ids='12,51'), {'success': True, 'single': 12, 'files': 1, 'gone': 0})
    check('an image id with no record, one deleted since the page was drawn: counted as gone',
          post(image_ids='12,13,99').get('gone'), 1)
    check('a pick that comes to one file: its id, no token, as the page saves it alone', post(image_ids='22,23'),
          {'success': True, 'single': 23, 'files': 1, 'gone': 1})
    check('none on disk: refused, saying how many', post(image_ids='22,14'),
          {'success': False, 'gone': 2, 'error': 'None of these 2 image files is on disk'})
    check('the one picked not on disk: refused, in a sentence of its own', post(image_ids='22').get('error'),
          'The image file is not on disk: deleted or moved')
    check('nothing picked: refused', post().get('success'), False)

    zipped, archive = zip_of(answer.get('token'), **{'Accept-Encoding': 'gzip'})
    check('the token\'s address: the zip, as an attachment under its name, its files stored',
          (zipped.status_code, zipped.headers.get('content-disposition'),
           [i.compress_type for i in archive.infolist()] == [zipfile.ZIP_STORED] * 5 if archive else None),
          (200, f'attachment; filename="{answer.get("name")}"', True))
    check('through Forge\'s GZip middleware: not compressed', zipped.headers.get('content-encoding'), 'identity')
    check('each file under its own name; a second of one name, compared without case, as " (2)"',
          names_in(archive), ['00012-1234567890.png', '00021-1.png', '00023-1.png', 'A.png', 'a (2).png'])
    check('each entry the file\'s bytes, and the zip reads clean',
          ([archive.read(n) for n in archive.namelist()] == [open(FILES[i], 'rb').read() for i in (12, 21, 23, 31, 32)],
           archive.testzip()) if archive else None, (True, None))
    again, _ = zip_of(answer.get('token'))
    check('the token answers again within its 10 minutes, as a resumed download asks', again.content, zipped.content)
    _, archive = zip_of(post(image_ids='12,13').get('token'))
    check('a name outside ASCII kept', names_in(archive), ['00012-1234567890.png', 'caf\u00e9 night \u591c.png'])
    check('what Windows refuses in a name made _, so no entry fails to extract',
          generations_api.zip_entry_names(['x/c:d*e?f"g<h>i|j.png']), ['c_d_e_f_g_h_i_j.png'])
    # A backslash is a folder's separator to Windows, so never in a name there; elsewhere it is a character.
    check('    and a backslash made _ too, so no entry makes folders on a Windows extractor',
          generations_api._ZIP_NAME_REFUSED.sub('_', 'a\\..\\b.png'), 'a_.._b.png')

    # 1979, and a file another program holds so nothing may read it
    # (tests/AGENTS.md, "A stand-in for a failure fails as the system does").
    held = None
    if os.name == 'nt':
        import _winapi
        held = _winapi.CreateFile(FILES[42], 0x80000000, 0, 0, 3, 0x80, 0)
    try:
        _, archive = zip_of(post(generation_ids='9,10').get('token'))
        check('a file dated 1979 written as 1980; a file nothing may read left out; the zip reads clean',
              (archive.getinfo('old.png').date_time[:3], archive.namelist(), archive.testzip()) if archive else None,
              ((1980, 1, 1), ['old.png', '00012-1234567890.png'], None) if held else
              ((1980, 1, 1), ['old.png', 'held.png', '00012-1234567890.png'], None))
    finally:
        if held:
            _winapi.CloseHandle(held)

    # Tokens: ten minutes by the monotonic clock, fifty, unknown.
    check('an unknown token: 404', safe.get('/model-manager/generations/save/no-such-token').status_code, 404)
    now = time.monotonic()
    young = generations_api.keep_save([(12, FILES[12])], 'young.zip', now=now - 540)
    old = generations_api.keep_save([(12, FILES[12])], 'old.zip', now=now - 610)
    check('a token kept 9 minutes ago answers; one kept 10 minutes and 10 s ago, 404',
          (safe.get(f'/model-manager/generations/save/{young}').status_code,
           safe.get(f'/model-manager/generations/save/{old}').status_code), (200, 404))
    generations_api._save_tokens.clear()
    expired = generations_api.keep_save([(12, FILES[12])], 'expired.zip', now=now - 700)
    many = [generations_api.keep_save([(12, FILES[12])], f'{n}.zip', now=now) for n in range(60)]
    check('a new token drops those past their 10 minutes, and no number of others: 60 kept, all answering',
          (expired in generations_api._save_tokens, len(generations_api._save_tokens),
           all(generations_api.kept_save(t) for t in many)), (False, 60, True))

    # A zip already streaming holds its own list: its token dropped meanwhile, it finishes whole.
    import asyncio
    token = generations_api.keep_save([(12, FILES[12]), (13, FILES[13])], 'two.zip')
    kept = generations_api.kept_save(token)

    async def stream_dropping_token():
        stream, parts = generations_api.stream_zip(kept['files'], kept['name']), []
        parts.append(await stream.__anext__())
        generations_api._save_tokens.clear()
        async for part in stream:
            parts.append(part)
        return b''.join(parts)

    try:
        names = zipfile.ZipFile(io.BytesIO(asyncio.run(stream_dropping_token()))).namelist()
    except Exception as error:
        names = f'{type(error).__name__}: {error}'
    check('a zip streaming when its token is dropped: it finishes, every file in it',
          names, ['00012-1234567890.png', 'caf\u00e9 night \u591c.png'])

else:
    check('FastAPI importable', False)

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
