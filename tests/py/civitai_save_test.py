"""
A Civitai image's original, saved (/model-manager/images/save, api/images.py, #130).

The page asks by the image's id alone; the server finds its address - the
library's stored record, else Civitai's answer for the image - asks Civitai's
image server for the original with no encoding, follows its redirects by hand
to hosts whose address is public, and streams the bytes on as an attachment
named `civitai-<id>.<ext>` by the type Civitai sends. Every answer says
`Content-Encoding: identity`, so Forge's GZip middleware passes it whole. A
failure before the first byte is a 502, said on the console. Civitai, the
library and the name lookups are stand-ins here.
"""
import asyncio
import functools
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

from requests.structures import CaseInsensitiveDict      # noqa: E402

import model_manager.api.images as images_api            # noqa: E402
from model_manager.civitai.images import is_public_address   # noqa: E402

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


STORED = 'https://image.civitai.com/xG1nkqKTMzGDvpLrqFT7WA/ab12/width=450/5.jpeg'
ORIGINAL = 'https://image.civitai.com/xG1nkqKTMzGDvpLrqFT7WA/ab12/original=true/5.jpeg'
STORAGE = 'https://blobs-b2.civitai.com/xG1nkqKTMzGDvpLrqFT7WA/ab12/5.jpeg'
PNG = b'\x89PNG\r\n\x1a\n' + bytes(range(256)) * 20

# Where each host resolves: Civitai's storage and a host it may move to are
# public; the others are on the WebUI's own network.
ADDRESSES = {'image.civitai.com': '104.18.0.10', 'blobs-b2.civitai.com': '104.18.0.11',
             'storage.elsewhere.example': '93.184.216.34', 'inside.example': '192.168.1.5',
             'loop.example': '127.0.0.1', 'metadata.example': '169.254.169.254', 'v6loop.example': '::1'}


def resolve(host, port, proto=0):
    if host not in ADDRESSES:
        raise OSError('does not resolve')
    return [(None, None, None, '', (ADDRESSES[host], port))]


public = functools.partial(is_public_address, resolve=resolve)


class Answer:
    """Civitai's answer, as requests gives it, streaming."""
    def __init__(self, status=200, headers=None, body=b''):
        self.status_code = status
        self.headers = CaseInsensitiveDict(headers or {})
        self.body = body
        self.closed = False
        self.read = 0

    def iter_content(self, size):
        for at in range(0, len(self.body), size):
            self.read += 1
            if self.read == 2 and getattr(self, 'cut', None):
                raise self.cut
            yield self.body[at:at + size]

    def close(self):
        self.closed = True


class Civitai:
    """The image server: each address's answer, and every request kept."""
    def __init__(self, answers):
        self.answers = answers
        self.asked = []
        self.given = []

    def get(self, url, **kwargs):
        self.asked.append((url, kwargs))
        answer = self.answers.get(url)
        if isinstance(answer, Exception):
            raise answer
        answer = answer() if callable(answer) else answer
        if answer is None:
            answer = Answer(404, {'Content-Type': 'text/plain'})
        self.given.append(answer)
        return answer


class Library:
    def __init__(self, records):
        self.records = records

    def filled_records(self, ids):
        return [self.records[i] for i in ids if i in self.records]


class Client:
    """Civitai's API: the image by id, and whether it was asked."""
    made = []

    def __init__(self, image):
        self.image = image
        self.asked = []
        self.closed = False
        Client.made.append(self)

    def once(self):
        import contextlib
        return contextlib.nullcontext(self)

    def get_image(self, image_id):
        self.asked.append(image_id)
        if isinstance(self.image, Exception):
            raise self.image
        return self.image

    def close(self):
        self.closed = True


said = []
images_api.say = said.append


def save(image_id, civitai, records=None, image=None):
    lookup = functools.partial(images_api.saved_image_address, db=Library(records or {}),
                               client_factory=lambda: Client(image))
    return images_api.save_answer(image_id, get=civitai.get, lookup=lookup, public=public)


def body(response):
    async def collect():
        return b''.join([chunk async for chunk in response.body_iterator])
    return asyncio.run(collect())


def stored_png(type_='image/png', length=True, encoding=None, data=PNG):
    headers = {'Content-Type': type_}
    if length:
        headers['Content-Length'] = str(len(data))
    if encoding:
        headers['Content-Encoding'] = encoding
    return Civitai({ORIGINAL: Answer(301, {'Location': STORAGE}), STORAGE: Answer(200, headers, data)})


# ------------------------------------------------- a stored image, saved
civitai = stored_png()
answer = save(5, civitai, {5: {'id': 5, 'url': STORED}})
check('a stored image: answered, and streamed on', answer.status_code, 200)
check('asked for its original, by its stored address', civitai.asked[0][0], ORIGINAL)
check('with no encoding, so the bytes come as stored; redirects not followed by requests; '
      '30 s without bytes ends it',
      [(kw.get('headers'), kw.get('allow_redirects'), kw.get('stream'), kw.get('timeout')) for _, kw in civitai.asked],
      [({'Accept-Encoding': 'identity'}, False, True, 30)] * 2)
check('the redirect to Civitai\'s storage followed', [url for url, _ in civitai.asked], [ORIGINAL, STORAGE])
check('named by the type Civitai sends: a PNG under a .jpeg address is civitai-5.png',
      answer.headers.get('content-disposition'), 'attachment; filename="civitai-5.png"')
check('typed as Civitai typed it, one of the list', answer.media_type, 'image/png')
check('its length passed on', answer.headers.get('content-length'), str(len(PNG)))
check('Content-Encoding: identity, so Forge\'s GZip middleware passes it whole',
      answer.headers.get('content-encoding'), 'identity')
check('never sniffed by the browser', answer.headers.get('x-content-type-options'), 'nosniff')
check('the bytes are Civitai\'s', body(answer), PNG)
check('and Civitai\'s answer closed once they ended', civitai.given[-1].closed, True)

for type_, name, media in (('video/mp4', 'civitai-6.mp4', 'video/mp4'), ('image/jpeg', 'civitai-6.jpg', 'image/jpeg'),
                           ('image/webp; charset=binary', 'civitai-6.webp', 'image/webp'),
                           ('image/avif', 'civitai-6.bin', 'application/octet-stream')):
    answer = save(6, stored_png(type_), {6: {'id': 6, 'url': STORED}})
    check(f'{type_}: saved as {name}, typed {media}',
          (answer.headers.get('content-disposition'), answer.media_type),
          (f'attachment; filename="{name}"', media))

answer = save(7, stored_png(encoding='gzip'), {7: {'id': 7, 'url': STORED}})
check('an answer Civitai sent encoded: no length passed on, as requests decodes it on the way',
      (answer.status_code, answer.headers.get('content-length')), (200, None))

# ------------------------------------- an image the library does not hold
Client.made.clear()
civitai = stored_png()
answer = save(8, civitai, image={'id': 8, 'url': STORED, 'meta': None})
check('not stored: its address from Civitai\'s answer for the image, one request',
      ([c.asked for c in Client.made], civitai.asked[0][0], answer.status_code), ([[8]], ORIGINAL, 200))
check('an image whose public data is empty saved all the same', body(answer), PNG)
check('the API\'s client closed', [c.closed for c in Client.made], [True])

Client.made.clear()
civitai = stored_png()
said.clear()
answer = save(9, civitai, image=None)
check('neither knows it: 404, and Civitai\'s image server is not asked',
      (answer.status_code, civitai.asked), (404, []))
check('said on the console', said, ['Could not save image 9: Civitai has no such image'])

Client.made.clear()
answer = save(9, stored_png(), image=ConnectionError('offline'))
check('Civitai\'s API not answering: a 502', answer.status_code, 502)


class Broken:
    def filled_records(self, ids):
        raise RuntimeError('no database')


def answered(lookup):
    """The answer's status and what was said - or what was raised, which a server answers as a bare 500."""
    said.clear()
    try:
        return images_api.save_answer(9, get=stored_png().get, public=public, lookup=lookup).status_code, list(said)
    except Exception as e:
        return 'raised', type(e).__name__


check('the library unreadable: a 502, said on the console, not a bare 500',
      answered(functools.partial(images_api.saved_image_address, db=Broken())),
      (502, ['Could not save image 9: could not read the library\'s record of the image: no database']))


def no_client():
    raise RuntimeError('no settings')


check('Civitai\'s client not made: a 502, said on the console',
      answered(functools.partial(images_api.saved_image_address, db=Library({}), client_factory=no_client)),
      (502, ['Could not save image 9: could not ask Civitai for the image: no settings']))
check('a stored image asks the API nothing', (save(5, stored_png(), {5: {'id': 5, 'url': STORED}}).status_code,
                                              len(Client.made)), (200, 1))

# ------------------------------------------------------- refused hosts
for bad in ('https://evil.example/x/width=450/5.jpeg', 'http://image.civitai.com/x/width=450/5.jpeg',
            'https://image.civitai.com.evil.example/5.jpeg', 'https://user@image.civitai.com/5.jpeg'):
    civitai = stored_png()
    answer = save(10, civitai, {10: {'id': 10, 'url': bad}})
    check(f'a stored address that is not Civitai\'s image server ({bad}): refused, nothing asked',
          (answer.status_code, civitai.asked), (502, []))

for target, why in (('https://inside.example/5.jpeg', 'private'), ('https://loop.example/5.jpeg', 'loopback'),
                    ('https://metadata.example/5.jpeg', 'link-local'), ('https://v6loop.example/5.jpeg', 'IPv6 loopback'),
                    ('https://nowhere.example/5.jpeg', 'not resolving'), ('http://blobs-b2.civitai.com/5.jpeg', 'over http'),
                    ('/elsewhere/5.jpeg', 'relative, on image.civitai.com')):
    civitai = Civitai({ORIGINAL: Answer(301, {'Location': target}), target: Answer(200, {'Content-Type': 'image/png'}, PNG)})
    answer = save(11, civitai, {11: {'id': 11, 'url': STORED}})
    if why.startswith('relative'):
        # urljoin reads it against image.civitai.com, whose address is public: followed.
        check(f'a redirect {why}: followed', [url for url, _ in civitai.asked],
              [ORIGINAL, 'https://image.civitai.com/elsewhere/5.jpeg'])
        continue
    check(f'a redirect to a host {why}: refused, and that host never asked',
          (answer.status_code, [url for url, _ in civitai.asked]), (502, [ORIGINAL]))
    check(f'and the redirect\'s answer closed ({why})', civitai.given[0].closed, True)

civitai = Civitai({ORIGINAL: Answer(301, {'Location': 'https://storage.elsewhere.example/5.jpeg'}),
                   'https://storage.elsewhere.example/5.jpeg': Answer(200, {'Content-Type': 'image/png'}, PNG)})
answer = save(12, civitai, {12: {'id': 12, 'url': STORED}})
check('Civitai\'s storage moved to another public host: followed', (answer.status_code, body(answer)), (200, PNG))

hops = {ORIGINAL: Answer(301, {'Location': 'https://blobs-b2.civitai.com/1'})}
for n in range(1, 5):
    hops[f'https://blobs-b2.civitai.com/{n}'] = Answer(302, {'Location': f'https://blobs-b2.civitai.com/{n + 1}'})
civitai = Civitai(hops)
answer = save(13, civitai, {13: {'id': 13, 'url': STORED}})
check('three redirects followed, the fourth refused and the host it names never asked',
      (answer.status_code, [url for url, _ in civitai.asked]),
      (502, [ORIGINAL, 'https://blobs-b2.civitai.com/1', 'https://blobs-b2.civitai.com/2',
             'https://blobs-b2.civitai.com/3']))

# --------------------------------------------------- Civitai failing
for label, answers in (('a 404', {ORIGINAL: Answer(404, {'Content-Type': 'text/plain'})}),
                       ('no answer', {ORIGINAL: ConnectionError('offline')}),
                       ('an HTML page with 200', {ORIGINAL: Answer(200, {'Content-Type': 'text/html'}, b'<html>')})):
    civitai = Civitai(answers)
    said.clear()
    answer = save(14, civitai, {14: {'id': 14, 'url': STORED}})
    check(f'Civitai answering {label}: a 502 before any byte', answer.status_code, 502)
    check(f'its reason said on the console ({label})', len(said) == 1 and said[0].startswith('Could not save image 14: '))
    check(f'and Civitai\'s answer closed ({label})', all(given.closed for given in civitai.given))

# ------------------------------------------------- the browser stopping
answer = Answer(200, {'Content-Type': 'image/png'}, PNG)


async def read_once_then_stop():
    stream = images_api.stream_body(answer, 15)
    await stream.__anext__()
    await stream.aclose()


asyncio.run(read_once_then_stop())
check('read once, then closed as the browser closes it: Civitai\'s answer closed, no more read',
      (answer.closed, answer.read), (True, 1))

# Civitai failing once the bytes have started: said, and the download ends cut short.
# Bigger than a chunk (64 KB), so the failure comes after the first bytes went out.
answer = Answer(200, {'Content-Type': 'image/png'}, PNG * 20)
answer.cut = ConnectionError('connection reset')
said.clear()


async def read_all():
    try:
        return [chunk async for chunk in images_api.stream_body(answer, 16)]
    except ConnectionError as e:
        return str(e)


got = asyncio.run(read_all())
check('Civitai failing partway: the error goes on, ending the download cut short',
      got if isinstance(got, str) else f'{len(got)} chunks, no error', 'connection reset')
check('    said on the console, and Civitai\'s answer closed',
      (said, answer.closed), (['Saving image 16 stopped partway: connection reset'], True))

# ------------------------------------------- the names a host resolves to
check('a public address is public', public('https://blobs-b2.civitai.com/x'), True)
for host in ('inside.example', 'loop.example', 'metadata.example', 'v6loop.example', 'nowhere.example'):
    check(f'{host}: not public', public(f'https://{host}/x'), False)
for carried, kind in (('64:ff9b::a00:1', 'NAT64 of 10.0.0.1'), ('2002:7f00:1::', '6to4 of 127.0.0.1'),
                      ('2002:a00:1::', '6to4 of 10.0.0.1'), ('::ffff:192.168.1.5', 'mapped 192.168.1.5'),
                      ('224.0.0.1', 'multicast'), ('ff02::1', 'IPv6 multicast'), ('100.64.0.1', 'shared (CGNAT)')):
    check(f'{kind}: not public', is_public_address('https://wrapped.example/x', resolve=lambda h, p, proto=0, a=carried: [
        (None, None, None, '', (a, p))]), False)
check('NAT64 of a public address: public', is_public_address('https://wrapped.example/x', resolve=lambda h, p, proto=0: [
    (None, None, None, '', ('64:ff9b::5db8:d822', p))]), True)
check('a host resolving to a public and a private address: not public',
      is_public_address('https://both.example/x', resolve=lambda h, p, proto=0: [
          (None, None, None, '', ('93.184.216.34', p)), (None, None, None, '', ('10.0.0.2', p))]), False)

# ------------------------------------------ through Forge's GZip middleware
try:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from starlette.middleware.gzip import GZipMiddleware
except ImportError:
    TestClient = None
if TestClient:
    real = images_api.save_answer
    images_api.save_answer = lambda image_id: real(
        image_id, get=stored_png().get, lookup=lambda i: STORED, public=public)
    app = FastAPI()
    # As both WebUIs add it, first (modules/initialize_util.py).
    app.add_middleware(GZipMiddleware, minimum_size=1000)
    images_api.register(app)
    reply = TestClient(app).get('/model-manager/images/save', params={'image_id': 5},
                                headers={'Accept-Encoding': 'gzip'})
    check('through Forge\'s GZip middleware, asked with gzip: not compressed, its length kept',
          (reply.status_code, reply.headers.get('content-encoding'), reply.headers.get('content-length'),
           reply.content == PNG), (200, 'identity', str(len(PNG)), True))
    images_api.save_answer = real

print('\n'.join('FAIL ' + f for f in fails) or 'All checks passed.')
sys.exit(1 if fails else 0)
