"""
Room on the disk a download is written to (#221): asked before its first byte,
counting what the downloads running there still need. One that does not fit is
paused with nothing fetched, where it was fetched until the disk was full.

The disk is a stand-in: a number of bytes, less the files under its folder and
what "another program" took; a write past it fails as a full disk's does, with
what fitted written. Nothing here reaches Civitai.
"""
import hashlib
import os
import shutil
import sys
import threading
import types

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS):
    if _p not in sys.path:
        sys.path.insert(0, _p)
sys.stdout.reconfigure(errors='backslashreplace')

import webui_stub                                       # noqa: E402

WORK = os.path.join(TESTS, 'work', 'download_room')
shutil.rmtree(WORK, ignore_errors=True)
MODELS = os.path.join(WORK, 'models')
os.makedirs(os.path.join(MODELS, 'Lora'))
opts = webui_stub.install(models_path=MODELS)

import requests as real_requests                         # noqa: E402
from model_manager import download_service as ds         # noqa: E402

try:
    from model_manager import disk_room
except ImportError:
    disk_room = None                                     # the code before #221

fails = []


def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


saved = []
ds.DownloadService.store = (lambda: [dict(r) for r in saved], lambda rows: saved.__setitem__(slice(None), [dict(r) for r in rows]))
ds.DownloadService.library = lambda file_id: []
ds.DownloadService._sync_downloaded_file = lambda self, *a, **k: None
ds.time = types.SimpleNamespace(sleep=lambda seconds: None)
ds.STRETCH, ds.PART_MIN = 75, 10
KEPT_FREE, ds.KEEP_FREE = getattr(ds, 'KEEP_FREE', 0), 0    # what is always left free: 0 but in the checks of 16


# --------------------------------------------------------------- the disks
class Disk:
    """A disk of `size` bytes under one folder; `others`, what another program took of it."""
    def __init__(self, root, size, device):
        self.root, self.size, self.device, self.others, self.says = root, size, device, 0, True

    def used(self):
        return self.others + sum(os.path.getsize(os.path.join(d, n)) for d, _, names in os.walk(self.root)
                                 for n in names if '.safetensors' in n and disk_at(os.path.join(d, n)) is self)


LORA, VAE = os.path.join(MODELS, 'Lora'), os.path.join(MODELS, 'VAE')
one = Disk(MODELS, 10 ** 9, 1)
two = Disk(VAE, 10 ** 9, 2)
split = [False]                                          # whether the VAE folder is a disk of its own


def disk_at(path):
    return two if split[0] and os.path.abspath(path).startswith(VAE) else one


asked_of = []
both = [None]
asking = [None]                                          # what happens while a disk is asked


def usage(path):
    asked_of.append(os.path.relpath(path, MODELS))
    if both[0]:
        try:
            both[0].wait(5)
        except threading.BrokenBarrierError:
            pass
    if asking[0]:
        asking[0]()
    if not os.path.isdir(path):
        raise FileNotFoundError(2, 'The system cannot find the path specified')
    disk = disk_at(path)
    if disk.says is not True:
        if disk.says == 'nothing':
            return types.SimpleNamespace(total=0, used=0, free=0)
        raise OSError(1, 'Incorrect function')
    return types.SimpleNamespace(total=disk.size, used=disk.used(), free=max(0, disk.size - disk.used()))


shutil.disk_usage = usage
if disk_room:
    disk_room.os = types.SimpleNamespace(path=os.path, stat=lambda p: types.SimpleNamespace(st_dev=disk_at(p).device))


class OnDisk:
    """An unfinished file: what does not fit is refused, what fits of it written."""
    one_at_a_time = threading.Lock()

    def __init__(self, path, handle):
        self.path, self.handle = path, handle

    def __enter__(self):
        return self

    def __exit__(self, *how):
        self.handle.close()

    def __getattr__(self, name):
        return getattr(self.handle, name)

    def write(self, block):
        with OnDisk.one_at_a_time:                       # two parts told of the same room wrote past the disk's end
            disk = disk_at(self.path)
            room = max(0, disk.size - disk.used())
            written = self.handle.write(block[:room])
        if len(block) > room:
            raise OSError(28, 'No space left on device')
        return written


real_open = open
ds.open = lambda path, mode='r', *more, **named: (
    OnDisk(path, real_open(path, mode, buffering=0)) if mode in ('ab', 'wb') and '.partial' in path
    else real_open(path, mode, *more, **named))


# ------------------------------------------------------------- the storage
class Reply:
    def __init__(self, name, body, start, end, whole):
        self.name, self.body, self.start, self.url = name, body, start, 'https://storage.invalid/' + name
        self.status_code = 200 if whole else 206
        self.headers = {'content-length': str(end - start + 1), 'content-range': 'bytes %d-%d/%d' % (start, end, len(body))}
        self.data = body[start:end + 1]

    def raise_for_status(self):
        pass

    def iter_content(self, chunk_size=1):
        for i in range(0, len(self.data), 25):
            at = self.start + i
            if self.name in held and at >= held[self.name][0]:
                reached[self.name].set()
                held[self.name][1].wait(10)
            yield self.data[i:i + 25]

    def close(self):
        pass


class Session:
    def get(self, url, headers=None, stream=False, timeout=None):
        name = url.rsplit('/', 1)[1]
        asked = (headers or {}).get('Range')
        requests_of.append((name, asked))
        body = bodies[name]
        start, end = 0, len(body) - 1
        if asked:
            first, last = asked[6:].split('-')
            start, end = int(first), int(last) if last else end
        return Reply(name, body, start, end, not asked)

    def close(self):
        pass


ds.requests = types.SimpleNamespace(Session=Session, exceptions=real_requests.exceptions)
bodies, requests_of, held, reached = {}, [], {}, {}


def version(n, size, listed=True, short=0):
    name = 'f%d.safetensors' % n
    bodies[name] = bytes((n * 7 + i) % 256 for i in range(size))
    return {'id': n, 'baseModel': 'X', 'files': [{
        'id': 100000 + n, 'name': name, 'primary': True, 'downloadUrl': 'https://civitai.invalid/' + name,
        'hashes': {'SHA256': hashlib.sha256(bodies[name]).hexdigest()}, **({'sizeKB': (size - short) / 1024} if listed else {})}]}


def fresh(free, at_once=2, parts=True):
    """An empty disk with this much free, and a queue of its own."""
    shutil.rmtree(MODELS, ignore_errors=True)
    os.makedirs(LORA)
    one.size, one.others, one.says, two.size, two.others, split[0] = free, 0, True, free, 0, False
    for kept in (requests_of, held, reached, asked_of, saved):
        kept.clear()
    opts.model_manager_download_in_parts = parts
    service = ds.DownloadService()
    service.max_concurrent = at_once
    return service


def hold(n, at):
    """The storage stops sending file n at this byte, until let go."""
    name = 'f%d.safetensors' % n
    held[name], reached[name] = (at, threading.Event()), threading.Event()
    return held[name][1], reached[name]


def press(service, n, size, kind='LORA', **more):
    service.queue_download(n, {'id': 5, 'name': 'M', 'type': kind}, version(n, size, **more))
    return 100000 + n


def until(what):
    for _ in range(500):
        if what():
            return
        threading.Event().wait(0.01)


def state(service, key):
    return service.get_progress(key).status


def why(service, key):
    return service.get_progress(key).error or ''


def fetched(n):
    return [r for name, r in requests_of if name == 'f%d.safetensors' % n]


def whole(n, folder=LORA):
    path = os.path.join(folder, 'f%d.safetensors' % n)
    return os.path.exists(path) and real_open(path, 'rb').read() == bodies['f%d.safetensors' % n]


def unfinished():
    return sorted(n for d, _, names in os.walk(MODELS) for n in names if '.partial' in n)


# ------------------------------------------------------ before the first byte
s = fresh(2048, at_once=1)
big, small = press(s, 1, 5120), press(s, 2, 1024)
s.wait()
check('1. a file larger than the room left: paused, nothing of it asked for, and the next in the queue comes',
      [state(s, big), fetched(1), state(s, small), whole(2)], ['paused', [], 'complete', True])
drive = os.path.splitdrive(MODELS)[0] or LORA
check('1. and it says what it needs, what is free and how much more room it takes', why(s, big),
      'Not enough room on %s for this file. It needs 5.00 KB. 2.00 KB is free, and 0 B is always left free. '
      'Make 3.00 KB more room there, then press Resume.' % drive)
def restarted():
    """The list as the next start brings it back: each file's id, state and bytes."""
    after = ds.DownloadService()
    after.restore()
    return [(p['file_id'], p['status'], p['downloaded_bytes']) for p in after.get_all_progress()]


check('2. it is back after a restart, paused', restarted(), [(big, 'paused', 0)])
asks = len(requests_of)
s.resume(big)
s.wait()
check('3. Resume with no room yet: paused again, with the numbers as they are now, nothing asked for',
      [state(s, big), '1.00 KB is free' in why(s, big), len(requests_of) - asks], ['paused', True, 0])
one.size = 10240
s.resume(big)
s.wait()
check('3. Resume once there is room: the file comes, whole', [state(s, big), whole(1)], ['complete', True])

s = fresh(400)
let_go, came = hold(3, 100)
first = press(s, 3, 300)
until(lambda: s.get_progress(first).downloaded_bytes >= 100)      # all that comes before it is let go
second = press(s, 4, 300)
until(lambda: state(s, second) in ('paused', 'error') or fetched(4))
let_go.set()
s.wait()
check('4. two at once, room for one: the first comes whole, the second pauses with nothing asked for',
      [state(s, first), whole(3), state(s, second), fetched(4)], ['complete', True, 'paused', []])
check('4. and says how much of the free room is spoken for', why(s, second),
      'Not enough room on %s for this file. It needs 300 B. Of the 300 B free, the downloads running now still need 200 B, '
      'and 0 B is always left free. Make 200 B more room there, then press Resume.' % drive)

s = fresh(600)
let_go, came = hold(25, 300)
first = press(s, 25, 400)
until(lambda: s.get_progress(first).downloaded_bytes >= 300)
second = press(s, 26, 150)
until(lambda: state(s, second) not in ('pending', 'downloading'))
let_go.set()
s.wait()
check('4. one running counts for what it still needs, not for what it has written already',
      [state(s, first), state(s, second)], ['complete', 'complete'])
s = fresh(600)
let_go, came = hold(38, 100)
first = press(s, 38, 300)
until(lambda: s.get_progress(first).downloaded_bytes >= 75)
s.pause(first)
let_go.set()
s.wait()
let_go, came = hold(38, 275)
s.resume(first)
until(lambda: s.get_progress(first).downloaded_bytes >= 275)
second = press(s, 39, 301)
until(lambda: state(s, second) not in ('pending', 'downloading'))
let_go.set()
s.wait()
check('4. a resumed one, running, counts for all that it has yet to write',
      [state(s, first), state(s, second)], ['complete', 'paused'])
s = fresh(400)
both[0] = threading.Barrier(2)                            # neither has its answer until both have asked
pair = [press(s, 23, 300), press(s, 24, 300)]
s.wait()
both[0] = None
check('4. two asking at the same moment: still only one of them starts',
      sorted(state(s, key) for key in pair), ['complete', 'paused'])

s = fresh(300)
exact = press(s, 5, 300)
s.wait()
check('5. exactly the room it needs: it comes', [state(s, exact), whole(5)], ['complete', True])
s = fresh(299)
exact = press(s, 5, 300)
s.wait()
check('5. one byte less: it does not', [state(s, exact), fetched(5)], ['paused', []])

s = fresh(400)
let_go, came = hold(6, 200)
half = press(s, 6, 300)
until(lambda: s.get_progress(half).downloaded_bytes >= 100)
s.pause(half)
let_go.set()
s.wait()
kept = os.path.getsize(os.path.join(LORA, 'f6.safetensors.partial'))
one.others = 400 - 300                                    # room for what is left of it, not for all of it
held.clear()
s.resume(half)
s.wait()
check('6. a resumed one needs only what is left of it', [0 < kept < 300, state(s, half), whole(6)], [True, 'complete', True])

# One kept in four parts, as its stretches kept failing: the .partial holds two of them, the last lacks 50 bytes.
s = fresh(1000)
let_go, came = hold(37, 100)
split_up = press(s, 37, 300)
came.wait(10)
s.pause(split_up)
let_go.set()
s.wait()
for end, first_byte, last_byte in (('', 0, 150), ('.3', 150, 225), ('.4', 225, 250)):
    with real_open(os.path.join(LORA, 'f37.safetensors.partial' + end), 'wb') as part:
        part.write(bodies['f37.safetensors'][first_byte:last_byte])
asks, one.others = len(requests_of), 1000 - 250 - 124
s.resume(split_up)
s.wait()
check('6. one kept in parts needs what is left and room for one part more, to join them: a byte less, and it waits',
      [state(s, split_up), 'It needs 125 B more' in why(s, split_up), len(unfinished()), len(requests_of) - asks], ['paused', True, 3, 0])
one.others -= 1 + 60
let_go, came = hold(37, 275)
s.resume(split_up)
until(lambda: s.get_progress(split_up).downloaded_bytes >= 275)
beside = press(s, 43, 100)
until(lambda: state(s, beside) not in ('pending', 'downloading'))
let_go.set()
s.wait()
check('6. and that room is kept for it while it runs: it is joined, and one started beside it waits',
      [state(s, split_up), whole(37), state(s, beside)], ['complete', True, 'paused'])

# Its .partial deleted by hand, to make room: nothing of it is kept, so it is as one not begun.
s = fresh(400)
let_go, came = hold(44, 200)
emptied = press(s, 44, 300)
until(lambda: s.get_progress(emptied).downloaded_bytes >= 75)
s.pause(emptied)
let_go.set()
s.wait()
os.remove(os.path.join(LORA, 'f44.safetensors.partial'))
one.others = 200
s.resume(emptied)
s.wait()
check('6. one whose kept file was deleted needs all of it again, shows none of it, holds no folder, and is back after a restart',
      ['It needs 300 B. 200 B is free' in why(s, emptied), s.get_progress(emptied).downloaded_bytes, s.busy_in([MODELS]), restarted()],
      [True, 0, None, [(emptied, 'paused', 0)]])

s = fresh(500)
let_go, came = hold(7, 100)
paused = press(s, 7, 300)
until(lambda: s.get_progress(paused).downloaded_bytes >= 75)
s.pause(paused)
let_go.set()
s.wait()
other = press(s, 8, 350)
s.wait()
check('7. one paused by the person holds only what it has: what it still needs is not kept for it',
      [state(s, paused), state(s, other)], ['paused', 'complete'])

s = fresh(500)
let_go, came = hold(9, 100)
gone = press(s, 9, 400)
came.wait(10)
s.cancel(gone)
let_go.set()
s.wait()
after = press(s, 10, 400)
s.wait()
check('8. one cancelled is counted no more', [state(s, gone), state(s, after)], ['cancelled', 'complete'])

s = fresh(300)                                            # with the first there, no room for the second on its disk
split[0] = True
os.makedirs(VAE)
let_go, came = hold(11, 100)
here = press(s, 11, 300)
came.wait(10)
there = press(s, 12, 300, kind='VAE')
until(lambda: state(s, there) not in ('pending', 'downloading'))
let_go.set()
s.wait()
check('9. two at once on two disks: each has its own room', [state(s, here), state(s, there)], ['complete', 'complete'])

for label, says in (('does not say', 'error'), ('gives its size as 0', 'nothing')):
    s = fresh(10 ** 6)
    one.says = says
    unsaid = press(s, 13, 300)
    s.wait()
    check('10. a disk that %s: the download starts, as before' % label, state(s, unsaid), 'complete')
s = fresh(10 ** 6)
unlisted = press(s, 14, 300, listed=False)
s.wait()
check('10. a file whose size Civitai does not list: it starts, as before', state(s, unlisted), 'complete')

s = fresh(200)
shutil.rmtree(MODELS)
nowhere = press(s, 15, 300)
s.wait()
check('11. its folder not made yet, nor the one above: the disk is asked of the nearest there, and none is made',
      [state(s, nowhere), os.path.isdir(MODELS)], ['paused', False])

# Waiting for its folder's place, it keeps that folder; with no room there, Resume places it afresh.
s = fresh(200)
placed = press(s, 16, 300)
s.wait()
s._jobs[placed]['folder'] = LORA
s.resume(placed)
s.wait()
check('12. no room in the folder it was waiting for: Resume picks its folder afresh',
      [state(s, placed), 'folder' in s._jobs[placed]], ['paused', False])

# ------------------------------- another file's bytes, left under its .partial's name
for sha, held_back in ((True, 'room'), (False, 'room'), (False, 'waiting')):
    s = fresh(150 if held_back == 'room' else 1000, at_once=1)
    one_version = version(45, 300)
    if not sha:
        one_version['files'][0]['hashes'] = {}               # nothing to compare the finished file with
    with real_open(os.path.join(LORA, 'f45.safetensors.partial'), 'wb') as stray:
        stray.write(b'x' * 100)
    let_go, came = hold(46, 100)
    if held_back == 'waiting':
        press(s, 46, 300)
        came.wait(10)
    s.queue_download(45, {'id': 5, 'name': 'M', 'type': 'LORA'}, one_version)
    if held_back == 'waiting':
        s.pause(100045)
    else:
        s.wait()
        one.size = 1000
    let_go.set()
    s.resume(100045)
    s.wait()
    check('21. paused before its first byte (%s), then resumed beside bytes of another file: it starts afresh%s'
          % (held_back, '' if sha else ', where no SHA-256 would tell'), [state(s, 100045), whole(45)], ['complete', True])

# ------------------------------------------ some room is always left there
ds.KEEP_FREE = KEPT_FREE
s = fresh(100 * 1024 * 1024 + 299)
tight = press(s, 27, 300)
s.wait()
check('16. it would fit, but leave less than is always left free: paused, and says so',
      [state(s, tight), fetched(27), 'and 100.00 MB is always left free. Make 1 B more' in why(s, tight)],
      ['paused', [], True])
s = fresh(100 * 1024 * 1024 + 300)
tight = press(s, 27, 300)
s.wait()
check('16. it leaves just that: it comes', [state(s, tight), whole(27)], ['complete', True])
ds.KEEP_FREE = 0

# ------------------------------- Cancel or Pause pressed while the disk is asked
for button, ends in (('cancel', 'cancelled'), ('pause', 'paused')):
    s, taken = fresh(200), []

    def pressed():
        by_hand = threading.Thread(target=getattr(s, button), args=(100030,))
        by_hand.start()
        by_hand.join(2)
        taken.append(not by_hand.is_alive())             # the list is not held up while a disk is asked
    asking[0] = pressed
    asked = press(s, 30, 300)
    s.wait()
    asking[0] = None
    check('17. %s pressed while its disk is asked: taken at once, and %s, with no reason of the disk\'s' % (button.title(), ends),
          [taken, state(s, asked), 'Not enough room' in why(s, asked)], [[True], ends, False])

# -------------------------------------------- whole already, only not in place
# Civitai's size is a little less than the file's, as it is for some.
s = fresh(1000)
let_go, came = hold(31, 200)
ended = press(s, 31, 300, short=3)
until(lambda: s.get_progress(ended).downloaded_bytes >= 100)
s.pause(ended)
let_go.set()
s.wait()
with real_open(os.path.join(LORA, 'f31.safetensors.partial'), 'wb') as whole_file:
    whole_file.write(bodies['f31.safetensors'])
real_open(os.path.join(LORA, 'f31.safetensors.partial.2'), 'wb').close()      # one a join could not remove
one.others, ds.KEEP_FREE = 1000 - 300, 100                # not a byte free, less than is always left
held.clear()
s.resume(ended)
s.wait()
check('18. one that has all of its bytes needs no room: it is put in place', [state(s, ended), whole(31)], ['complete', True])
ds.KEEP_FREE = 0
s = fresh(300)
version(40, 300)
with real_open(os.path.join(LORA, 'f40.safetensors'), 'wb') as there_already:
    there_already.write(bodies['f40.safetensors'])
had = press(s, 40, 300)
s.wait()
check('18. nor does one whose file is there already: it is added to the library', [state(s, had), fetched(40)], ['complete', []])
# All of its bytes, but not Civitai's: it is fetched again from the first, and counts for all of them.
s = fresh(700)
let_go, came = hold(41, 100)
damaged = press(s, 41, 300)
came.wait(10)
s.pause(damaged)
let_go.set()
s.wait()
with real_open(os.path.join(LORA, 'f41.safetensors.partial'), 'wb') as other_bytes:
    other_bytes.write(b'x' * 300)
let_go, came = hold(41, 100)
s.resume(damaged)
until(lambda: s.get_progress(damaged).downloaded_bytes == 100)
beside = press(s, 42, 500)
until(lambda: state(s, beside) not in ('pending', 'downloading'))
let_go.set()
s.wait()
check('18. one whose bytes are not Civitai\'s starts over, and its room is kept for it',
      [state(s, damaged), whole(41), state(s, beside)], ['complete', True, 'paused'])

# ------------------------------------------------------- every way to start one
s = fresh(100, at_once=1)
three = [press(s, n, 300) for n in (32, 33, 34)]
s.wait()
one.size = 700
s.resume_all()
s.wait()
check('19. Resume all with room for two of three: two come, one pauses again',
      [state(s, key) for key in three], ['complete', 'complete', 'paused'])
check('19. paused with nothing written, it does not hold up a move of its folder', s.busy_in([MODELS]), None)
s = fresh(500, at_once=1)
let_go, came = hold(35, 100)
first = press(s, 35, 300)
until(lambda: s.get_progress(first).downloaded_bytes >= 100)      # all of it written that will be
forced = press(s, 36, 300)
s._active_downloads[forced].total_bytes = 0              # as one the page knew no size of
s.start_now(forced)
until(lambda: state(s, forced) not in ('pending', 'downloading'))
let_go.set()
s.wait()
check('19. Start now with no room beside the one running: paused, nothing asked for, its size on its row',
      [state(s, first), state(s, forced), fetched(36), s.get_progress(forced).total_bytes], ['complete', 'paused', [], 300])

# ------------------------------------------------- the drive's name to a person
if disk_room:
    at = {'F:\\': 1, 'F:\\models\\Lora': 1, 'F:\\linked': 2, 'Z:\\': 2, 'F:\\mounted': 3}
    leads = {'F:\\linked': 'Z:\\models'}
    kept_os, disk_room.os = disk_room.os, types.SimpleNamespace(
        stat=lambda path: types.SimpleNamespace(st_dev=at[path]),
        path=types.SimpleNamespace(splitdrive=os.path.splitdrive, sep='\\', realpath=lambda path: leads.get(path, path)))
    names = [disk_room._name(folder, at[folder]) for folder in ('F:\\models\\Lora', 'F:\\linked', 'F:\\mounted')]
    disk_room.os = kept_os
    check('20. the drive named is the one to make room on: a linked folder\'s is the drive it leads to, and one on '
          'a disk with no letter is named itself', names, ['F:', 'Z:', 'F:\\mounted'])

if fails:
    for line in fails:
        print('FAIL', line)
    print('%d check(s) failed' % len(fails))
    sys.exit(1)
print('All checks passed.')
