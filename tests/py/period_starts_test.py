"""
Where a period of Civitai mode's Uploaded menu starts (#485):
model_manager/civitai/period_starts.py, and the tool that measures the
dates it ships, tools/civitai_image_dates.py.

The shipped file is read as it ships. The tool is driven with a stand-in
Civitai that answers each block from a made-up curve of ids against dates -
slow in its early years, fast in its late ones, as the real one is - with
stretches that answer nothing. No request leaves the suite.
"""
import json
import os
import sys
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = os.path.dirname(HERE)
ROOT = os.path.dirname(TESTS)
for _p in (ROOT, TESTS, os.path.join(ROOT, 'tools')):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import webui_stub                                        # noqa: E402
opts = webui_stub.install()

import civitai_image_dates as tool                       # noqa: E402
import model_manager.civitai.period_starts as ps         # noqa: E402
from model_manager.version_order import moment           # noqa: E402

fails = []
def check(label, got, want=True):
    if got != want:
        fails.append('%s\n   got  %r\n   want %r' % (label, got, want))


WORK = os.path.join(TESTS, 'work', 'period_starts_test')
os.makedirs(WORK, exist_ok=True)
UTC = timezone.utc
DAY = timedelta(days=1)

# ---------------------------------------------------------- the shipped file
# A bad run of the tool is held back from a commit here.
with open(ps.SHIPPED_PATH, encoding='utf-8') as f:
    shipped_file = json.load(f)
raw = shipped_file['points']
points = ps.read_points(ps.SHIPPED_PATH)
check('the shipped file: at least 1,400 points', len(points) >= 1400, True)
check('the shipped file: every point read - an int id and a date moment reads', len(points), len(raw))
ids = [p[0] for p in raw]
check('the shipped file: ids rising', ids == sorted(set(ids)), True)
dates = [moment(p[1]) for p in raw]
behind = [(ids[n], raw[n][1]) for n in range(1, len(raw))
          if dates[n] < dates[n - 1] - timedelta(minutes=1)]
check('the shipped file: no date earlier than the one before by more than a minute', behind, [])
day = datetime.fromisoformat(shipped_file['measured']).replace(tzinfo=UTC)
recent = [(raw[n - 1][0], raw[n][0]) for n in range(1, len(raw))
          if dates[n] >= day - timedelta(days=731) and dates[n] - dates[n - 1] > 2 * DAY]
check('the shipped file: no two points of the last 731 days more than 2 days apart', recent, [])
# A run stopped part way leaves a file dated its day whose points end early.
check('the shipped file: its last point within 2 days of its day', abs(dates[-1] - day) <= 2 * DAY, True)
check('the shipped file: every period counted from its day has a start from the points alone',
      [d for d in ps.PERIODS if not isinstance(ps.start_from_points(day - timedelta(days=d), points), int)], [])

# ---------------------------------------------------------------- the tool
START = datetime(2022, 11, 16, tzinfo=UTC)


def date_of(i):
    """The curve: 20,000 ids a day for the first 2 million, 120,000 after."""
    if i < 2_000_000:
        return START + timedelta(days=i / 20_000)
    return START + timedelta(days=100 + (i - 2_000_000) / 120_000)


def stamp(when):
    return when.isoformat(timespec='milliseconds').replace('+00:00', 'Z')


class Stalled(Exception):
    pass


def measure(civitai, *args, **kwargs):
    """The tool's measure, failing a check where it asks 5,000 times."""
    try:
        return tool.measure(civitai, *args, **kwargs)
    except Stalled:
        fails.append('the tool asked the stand-in 5,000 times: a search that does not end')
        return []


class StandIn:
    """Civitai's image route by ids: every third id answers, but the empty stretches."""

    def __init__(self, empty=()):
        self.empty = list(empty)
        self.asked = []

    def __call__(self, ids):
        self.asked.append((ids[0], ids[-1]))
        # A search that does not end fails here rather than hanging the suite.
        if len(self.asked) > 5000:
            raise Stalled()
        return [{'id': i, 'createdAt': stamp(date_of(i))} for i in ids
                if i % 3 == 0 and not any(a <= i < b for a, b in self.empty)]


class OneLate(StandIn):
    """A block whose lowest id is dated nine days after the rest, as 45,100,000 was."""
    def __call__(self, ids):
        out = super().__call__(ids)
        if out:
            out[0] = dict(out[0], createdAt=stamp(date_of(out[0]['id']) + timedelta(days=9)))
        return out


civitai = OneLate()
check('the tool: the image dated in the middle of its block, with its own id and date',
      tool.point_for(civitai, 300_000, 300_100), (300_051, stamp(date_of(300_051))))
civitai = StandIn(empty=[(300_000, 300_100), (300_100, 300_300)])
tool.point_for(civitai, 300_000, 400_000)
check('the tool: an empty block tried 100, then 200 ids higher',
      [a for a, b in civitai.asked], [300_000, 300_100, 300_300])
civitai = StandIn(empty=[(300_000, 400_000)])
check('the tool: a stretch with none gives no point', tool.point_for(civitai, 300_000, 400_000), None)
# A limit 50 ids into the third block: the block is cut at it.
civitai = StandIn(empty=[(300_000, 400_000)])
tool.point_for(civitai, 300_000, 300_350)
check('the tool: its steps held below the next multiple', civitai.asked[-1], (300_300, 300_349))

newest = 8_000_000
civitai = StandIn()
saves = []
measured = []
open_gaps = measure(civitai, newest, date_of(newest), measured,
                         save=lambda p: saves.append(list(p)), say=lambda line: None)
last = saves[-1]
check('the tool: a point for every multiple of 100,000 below the newest',
      [p[0] // 100_000 * 100_000 for p in last if p[0] % 100_000 < 100], list(range(100_000, newest, 100_000)))
check('the tool: written every 50 points and at the end', len(saves) >= 2 and len(saves[0]) == 50, True)
gaps_left = [(a[0], b[0]) for a, b in zip(last, last[1:])
             if moment(b[1]) - moment(a[1]) > DAY and moment(b[1]) >= date_of(newest) - timedelta(days=750)
             and b[0] - a[0] > 100]
check('the tool: no gap of more than a day left in the last 750 days', (gaps_left, open_gaps), ([], []))
check('the tool: the slow years got points between the multiples',
      any(p[0] % 100_000 >= 100 for p in last), True)

civitai = StandIn()
again = measure(civitai, newest + 300_000, date_of(newest + 300_000), list(last),
                     save=lambda p: None, say=lambda line: None)
check('the tool: a second run asks only the blocks above the last point',
      min(a for a, b in civitai.asked) >= newest, True)

# The last 750 days of a newest image dated 700 days after the curve's end
# start at id 2,000,000: the slow years' gaps lie before them, and the gap
# from 1,900,000 straddles their edge.
civitai = StandIn()
measure(civitai, newest, date_of(newest) + timedelta(days=700), [], save=lambda p: None, say=lambda line: None)
halfway = [a for a, b in civitai.asked if a % 100_000]
check('the tool: no gap before the last 750 days probed', [a for a in halfway if a < 1_900_000], [])
check('the tool: the gap straddling their edge probed', any(1_900_000 < a < 2_000_000 for a in halfway), True)

# A gap whose upper half answers nothing is closed from below it.
civitai = StandIn(empty=[(150_000, 200_000)])
found = []
left = measure(civitai, 300_000, date_of(300_000), [], save=lambda p: found.__setitem__(slice(None), p),
                    say=lambda line: None)
check('the tool: a gap whose upper half is empty gets points below it',
      any(100_100 < p[0] < 150_000 for p in found), True)

# Civitai's 429: its Retry-After waited out, and the same ids asked again.
import io                                                   # noqa: E402
import urllib.error                                         # noqa: E402
asked_urls, slept = [], []
def urlopen(request, timeout=None):
    asked_urls.append(request.full_url)
    if len(asked_urls) == 1:
        raise urllib.error.HTTPError(request.full_url, 429, 'Too Many Requests', {'Retry-After': '3'}, None)
    return io.BytesIO(json.dumps({'items': [{'id': 7, 'createdAt': '2024-01-01T00:00:00Z'}]}).encode())
real_urlopen, real_sleep = tool.urllib.request.urlopen, tool.time.sleep
tool.urllib.request.urlopen, tool.time.sleep = urlopen, slept.append
try:
    got = tool.Civitai().fetch([7, 8])
except urllib.error.HTTPError:
    got = []
finally:
    tool.urllib.request.urlopen, tool.time.sleep = real_urlopen, real_sleep
check('the tool: a 429 waited out for its Retry-After', 3.0 in slept, True)
check('the tool: the same ids asked again after it', (len(asked_urls), asked_urls[0] == asked_urls[-1], [i['id'] for i in got]),
      (2, True, [7]))
check('the tool: a Retry-After that is no number waits 60 s', tool.retry_after('Wed, 21 Oct 2026 07:28:00 GMT'), 60.0)
check('the tool: the file\'s day is the newest image\'s day', tool.day_of('2026-12-09T23:59:59.000Z'), '2026-12-09')

path = os.path.join(WORK, 'dates.json')
tool.write([(100_002, '2023-02-14T05:29:45.184Z'), (200_001, '2023-03-01T00:00:00.000Z')], '2026-12-09', path)
with open(path, encoding='utf-8') as f:
    text = f.read()
check('the tool: the file one point a line', text.count('\n    [') , 2)
check('the tool: the file read back as written',
      ps.read_points(path), [(100_002, moment('2023-02-14T05:29:45.184Z')), (200_001, moment('2023-03-01T00:00:00.000Z'))])

# ------------------------------------------------- a start from the points
P = [(1_000_000, datetime(2024, 1, 1, tzinfo=UTC)), (1_100_000, datetime(2024, 1, 2, tzinfo=UTC)),
     (1_200_000, datetime(2024, 1, 6, tzinfo=UTC)), (1_300_000, datetime(2024, 1, 7, tzinfo=UTC))]
check('a start: between points a day apart, the lower one\'s id',
      ps.start_from_points(datetime(2024, 1, 1, 12, tzinfo=UTC), P), 1_000_000)
check('a start: on a point, that point\'s id',
      ps.start_from_points(datetime(2024, 1, 6, tzinfo=UTC), P), 1_200_000)
check('a start: the lower point more than 2 days before it, none from points alone',
      ps.start_from_points(datetime(2024, 1, 5, tzinfo=UTC), P), None)
check('a start: past the last point, none from points alone',
      ps.start_from_points(datetime(2024, 1, 8, tzinfo=UTC), P), None)
check('a start: no points, the lower one is EARLIEST',
      ps.around(datetime(2024, 1, 5, tzinfo=UTC), []), (ps.EARLIEST, None))
check('a start: before the first point, the lower one is EARLIEST',
      ps.around(datetime(2023, 6, 1, tzinfo=UTC), P)[0], ps.EARLIEST)
missing = os.path.join(WORK, 'none.json')
broken = os.path.join(WORK, 'broken.json')
with open(broken, 'w', encoding='utf-8') as f:
    f.write('{"points": [[1, ')
check('a start: a file not there is read as no points', ps.read_points(missing), [])
check('a start: a file that cannot be read is read as no points', ps.read_points(broken), [])
odd = os.path.join(WORK, 'odd.json')
with open(odd, 'w', encoding='utf-8') as f:
    f.write('{"points": 5}')
try:
    read = ps.read_points(odd)
except TypeError as e:
    read = 'raised %s' % e
check('a start: a file whose points are no list is read as no points', read, [])
with open(odd, 'w', encoding='utf-8') as f:
    f.write('{"points": [[true, "2024-01-01T00:00:00Z"], [1, 5], [3, "2024-01-01T00:00:00Z"], "x"]}')
check('a start: only the points with an int id and a date are read',
      ps.read_points(odd), [(3, datetime(2024, 1, 1, tzinfo=UTC))])

# Points dated a few seconds against their ids, as middle-dated points can be:
# the lower and upper points are chosen by date.
T0 = datetime(2024, 3, 1, 12, tzinfo=UTC)
Q = [(5_000_000, T0 + timedelta(seconds=2)), (5_000_050, T0), (5_100_000, T0 + DAY), (5_200_000, T0 + 2 * DAY)]
check('a start: the lower point the latest at or before it, by date',
      ps.around(T0 + timedelta(seconds=3), Q), ((5_000_000, T0 + timedelta(seconds=2)), (5_100_000, T0 + DAY)))
check('a start: the lower point exactly 2 days before it still gives the start',
      ps.start_from_points(datetime(2024, 1, 3, tzinfo=UTC), [P[0], P[2]]), 1_000_000)

# ------------------------------------------------------------ the search
# Civitai's image route by ids, on a curve through the dates measured on
# 2026-12-08 (slow early years, fast late ones); one id in four answers nothing.
import threading                                           # noqa: E402
CURVE = [(1, datetime(2022, 11, 16, tzinfo=UTC)), (1_000_000, datetime(2023, 6, 2, tzinfo=UTC)),
         (10_000_000, datetime(2024, 4, 16, tzinfo=UTC)), (50_000_000, datetime(2025, 1, 6, tzinfo=UTC)),
         (100_000_000, datetime(2025, 9, 13, tzinfo=UTC)), (130_000_000, datetime(2026, 5, 7, tzinfo=UTC)),
         (150_000_000, datetime(2026, 11, 23, tzinfo=UTC)), (151_614_464, datetime(2026, 12, 9, tzinfo=UTC))]
NEWEST_POINT = CURVE[-1]


def uploaded(i, curve=CURVE):
    for (a, da), (b, db) in zip(curve, curve[1:]):
        if i <= b:
            return da + (db - da) * ((i - a) / (b - a))
    return curve[-1][1]


def id_at(when, curve=CURVE):
    for (a, da), (b, db) in zip(curve, curve[1:]):
        if when <= db:
            return a + int((b - a) * ((when - da) / (db - da)))
    return curve[-1][0]


class Probes(Exception):
    pass


class Search:
    """The client a search is handed: get_images_by_ids as Civitai answers it, past 40 probes refused."""

    def __init__(self, empty=(), curve=CURVE, hold=None, most=40):
        self.empty, self.curve, self.hold, self.most = list(empty), curve, hold, most
        self.asked = []

    def get_images_by_ids(self, ids, nsfw='X', base_models=None, media='', with_meta=True):
        self.asked.append((ids[0], ids[-1], nsfw, with_meta))
        if self.hold is not None:
            self.hold()
        if len(self.asked) > self.most:
            raise Probes()
        return [{'id': i, 'createdAt': stamp(uploaded(i, self.curve)), 'meta': None} for i in ids
                if i % 4 and not any(a <= i < b for a, b in self.empty)]


def fresh(shipped=None, local_points=None):
    """The module with nothing kept, its shipped and local files the suite's own."""
    ps.SHIPPED_PATH = os.path.join(WORK, 'shipped.json')
    ps.LOCAL_PATH = os.path.join(WORK, 'local.json')
    for path, pts in ((ps.SHIPPED_PATH, shipped), (ps.LOCAL_PATH, local_points)):
        if os.path.exists(path):
            os.remove(path)
        if pts is not None:
            tool.write([(i, stamp(w)) for i, w in pts], '2026-12-09', path)
    ps.forget()


def started(days, client, newest=NEWEST_POINT, **kw):
    try:
        return ps.start_for(days, client, newest, **kw)
    except Probes:
        fails.append('a search of %d days asked more than 40 probes' % days)
        return None


fresh()
for days in ps.PERIODS:
    civitai = Search()
    when = NEWEST_POINT[1] - timedelta(days=days)
    start = started(days, civitai)
    lands = start is not None and when - 2 * DAY <= uploaded(start) <= when
    check('the search: the last %d days found within 2 days, in at most 6 probes, from the newest image alone'
          % days, (lands, len(civitai.asked) <= 6), (True, True))
check('the search: a probe asks every level and no meta', {(a[2], a[3]) for a in civitai.asked}, {('X', False)})

# A curve whose straight line keeps landing on one side: half of its ids in
# its last 10 days. Without halving the search runs past 40 probes.
STEEP = [(1, datetime(2022, 11, 16, tzinfo=UTC)), (75_807_232, datetime(2026, 11, 29, tzinfo=UTC)),
         (151_614_464, datetime(2026, 12, 9, tzinfo=UTC))]
civitai = Search(curve=STEEP)
when = STEEP[-1][1] - timedelta(days=30)
try:
    start = ps.find_start(civitai, when, ps.EARLIEST, (STEEP[-1][0], STEEP[-1][1]))
except Probes:
    start = None
check('the search: a straight line that overshoots is brought back by halving after two moves, in at most 10 probes',
      (start is not None and when - 2 * DAY <= uploaded(start, STEEP) <= when, len(civitai.asked) <= 10),
      (True, True))

# Empty blocks: tried 100, then 200 ids higher; a stretch empty up to the upper
# point moves it down, and the search goes on.
civitai = Search(empty=[(5_000_000, 5_000_100), (5_000_100, 5_000_300)])
read = []
ps.probe(civitai, 5_000_000, 6_000_000, read)
check('the search: an empty block tried 100, then 200 ids higher',
      [a[0] for a in civitai.asked], [5_000_000, 5_000_100, 5_000_300])
check('the search: the point read kept', [p[0] // 100 for p in read], [5_000_300 // 100])
civitai = Search()
ps.probe(civitai, 5_000_000, 5_000_050, [])
check('the search: a probe held below the upper point', civitai.asked[-1][:2], (5_000_000, 5_000_049))


class LateFirst(Search):
    """A block whose lowest id answered is dated nine days after the rest, as 45,100,000 was; and an id not asked."""
    def get_images_by_ids(self, ids, **kw):
        out = super().get_images_by_ids(ids, **kw)
        if out:
            out[0] = dict(out[0], createdAt=stamp(uploaded(out[0]['id']) + timedelta(days=9)))
        return out + [{'id': ids[-1] + 5_000, 'createdAt': stamp(uploaded(ids[0]) - timedelta(days=30))}]


answered = [i for i in range(5_000_000, 5_000_100) if i % 4]
middle = answered[1:][(len(answered) - 1) // 2]
check('the search: a probe\'s point is its block\'s middle-dated image, one dated apart and one not asked left out',
      ps.probe(LateFirst(), 5_000_000, 6_000_000, []), (middle, moment(stamp(uploaded(middle)))))
# Nothing answers from a day and a half before the last 30 days up to the
# newest image, as if those ids were not published yet.
when = NEWEST_POINT[1] - timedelta(days=30)
civitai = Search(empty=[(id_at(when - timedelta(days=1.5)), NEWEST_POINT[0])])
try:
    start = ps.find_start(civitai, when, ps.EARLIEST, NEWEST_POINT)
except Probes:
    start = None
check('the search: a stretch empty up to the upper point lowers it, and the search ends within 2 days',
      start is not None and when - 2 * DAY <= uploaded(start) <= when, True)

# The edges.
fresh()
civitai = Search()
check('the search: a newest image with no date answers no start, asking nothing',
      (ps.start_for(30, civitai, (NEWEST_POINT[0], None)), civitai.asked), (None, []))
lower, upper = (1_000_000, datetime(2024, 1, 1, tzinfo=UTC)), (1_000_050, datetime(2024, 1, 9, tzinfo=UTC))
check('the search: two points less than a block apart answer the lower one\'s id',
      ps.find_start(Search(), datetime(2024, 1, 5, tzinfo=UTC), lower, upper), 1_000_000)

# The local dates.
for name in os.listdir(WORK):
    if name.startswith('.civitai_image_dates.'):
        os.remove(os.path.join(WORK, name))
fresh()
civitai = Search()
first = started(30, civitai)
on_file = ps.read_points(ps.LOCAL_PATH)
asked_again = Search()
later = (NEWEST_POINT[0] + 500_000, NEWEST_POINT[1] + 5 * DAY)
check('a start kept: answered again for a later newest image, asking nothing, until the run replaces it',
      (started(30, asked_again, newest=later), asked_again.asked), (first, []))
check('the local dates: a search\'s points written once it ends, one a probe that answered',
      (len(on_file) > 0, len(on_file)), (True, len(civitai.asked)))
ps.forget()
check('the local dates: read back by a fresh start of the module', ps.local(), on_file)
civitai = Search()
check('the local dates: the same period again needs no probe', (started(30, civitai), civitai.asked), (first, []))
# Another process of this copy writes its points meanwhile.
other = (151_000_000, moment(stamp(uploaded(151_000_000))))
tool.write([(i, stamp(w)) for i, w in on_file + [other]], '2026-12-09', ps.LOCAL_PATH)
civitai = Search()
started(91, civitai)
check('the local dates: a file another process wrote meanwhile is merged, not overwritten',
      other in ps.read_points(ps.LOCAL_PATH) and set(on_file) <= set(ps.read_points(ps.LOCAL_PATH)), True)
fresh()
with open(ps.LOCAL_PATH, 'w', encoding='utf-8') as f:
    f.write('{"points": [[1, ')
check('the local dates: a file that cannot be read is read as none', ps.local(), [])
started(30, Search())
check('the local dates: and replaced at the next write', len(ps.read_points(ps.LOCAL_PATH)) > 0, True)
fresh()
after_a = []
said, real_say, real_replace = [], ps.say, ps.os.replace
def refused(a, b):
    raise OSError(28, 'No space left on device')
ps.say, ps.os.replace = said.append, refused
try:
    a = started(30, Search())
    after_a = ps.local()
    b = started(91, Search())
    raised = ''
except OSError as e:
    a = b = None
    raised = str(e)
finally:
    ps.say, ps.os.replace = real_say, real_replace
check('the local dates: a write that fails is said once, and each search still answers',
      (raised, len(said), isinstance(a, int), isinstance(b, int)), ('', 1, True, True))
check('the local dates: both searches\' points kept in memory',
      (len(after_a) > 0, set(after_a) < set(ps.local())), (True, True))
check('the local dates: no temporary file left beside it',
      [n for n in os.listdir(WORK) if n.startswith('.civitai_image_dates.')], [])

# A search that fails: its period is no longer searched, and the points it
# read before failing are kept.
fresh()
class FailsSecond(Search):
    def get_images_by_ids(self, ids, **kw):
        if len(self.asked) >= 1:
            self.asked.append(None)
            raise RuntimeError('Civitai did not answer')
        return super().get_images_by_ids(ids, **kw)
try:
    started(182, FailsSecond())
    raised = False
except RuntimeError:
    raised = True
check('a search that fails: its error raised, the point it read before kept on file',
      (raised, len(ps.read_points(ps.LOCAL_PATH))), (True, 1))
check('a search that fails: its period searched again by the next caller, not waited on',
      isinstance(started(182, Search(), wait=0), int), True)

# Callers waiting on searches that fail wait their own time in all, not again for each.
import time                                                 # noqa: E402
fresh()
class Slow(Search):
    def get_images_by_ids(self, ids, **kw):
        time.sleep(0.4)
        raise RuntimeError('Civitai did not answer')
ended = {}
def caller(name, wait):
    t0 = time.monotonic()
    try:
        ended[name] = (started(30, Slow(), wait=wait), round(time.monotonic() - t0, 2))
    except RuntimeError:
        ended[name] = ('raised', round(time.monotonic() - t0, 2))
callers = [threading.Thread(target=caller, args=('a', 0))]
callers[0].start()
time.sleep(0.1)
callers += [threading.Thread(target=caller, args=(n, 0.6)) for n in 'bc']
for t in callers[1:]:
    t.start()
for t in callers:
    t.join(5)
late = [n for n in 'bc' if ended.get(n, (None, 9))[1] > 0.9]
check('one search a period: a caller waiting on searches that fail waits its own time in all', late, [])

# One search a period at a time.
fresh()
release, inside = threading.Event(), threading.Event()
def hold():
    inside.set()
    release.wait(5)
civitai = Search(hold=hold)
got = {}
first_caller = threading.Thread(target=lambda: got.__setitem__('a', started(182, civitai)))
first_caller.start()
inside.wait(5)
second_caller = threading.Thread(target=lambda: got.__setitem__('b', started(182, civitai, wait=5)))
second_caller.start()
second_caller.join(0.3)
civitai.hold = None
release.set()
first_caller.join(5)
second_caller.join(5)
alone = Search()
fresh()
started(182, alone)
check('one search a period: two callers together see one search\'s probes, and both its start',
      (len(civitai.asked), got.get('a') is not None and got.get('a') == got.get('b')), (len(alone.asked), True))

# A start the known points give is answered while a search of its period still
# runs, as when another period's search has just kept the points around it.
fresh()
release, inside = threading.Event(), threading.Event()
civitai = Search(hold=hold)
first_caller = threading.Thread(target=lambda: started(30, civitai))
first_caller.start()
inside.wait(5)
when = NEWEST_POINT[1] - timedelta(days=30)
ps.keep_points([(id_at(when - timedelta(hours=12)), when - timedelta(hours=12)), (id_at(when + DAY), when + DAY)])
known = started(30, Search(), wait=0)
civitai.hold = None
release.set()
first_caller.join(5)
check('one search a period: a start the known points give answered while its search runs',
      known, id_at(when - timedelta(hours=12)))

# ------------------------------------------------------------ the run
# The real CivitaiClient over a stand-in session: its rules for retries are the
# client's own. Civitai answers its newest images and blocks of ids from the curve.
import types                                                # noqa: E402
import model_manager.civitai.client as client_module        # noqa: E402
import model_manager.civitai.random_images as ri            # noqa: E402
from model_manager.civitai.client import CivitaiClient, TokenBucketRateLimiter  # noqa: E402


class Answer:
    def __init__(self, status, body=None, headers=None):
        self.status_code, self._body, self.headers = status, body or {}, headers or {}

    def json(self):
        return self._body

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError('HTTP %d' % self.status_code)


class Session:
    """Civitai's image route: `refuse(ids)` answers a status of its own for a block of ids."""

    def __init__(self, refuse=None):
        self.refuse = refuse
        self.asked = []
        self.headers = {}

    def request(self, method, url, params=None, timeout=None, **kw):
        params = params or {}
        if params.get('sort') == 'Newest':
            self.asked.append('newest')
            return Answer(200, {'items': [{'id': NEWEST_POINT[0] - k, 'createdAt': stamp(uploaded(NEWEST_POINT[0] - k))}
                                          for k in range(20)]})
        ids = [int(i) for i in params['ids'].split(',')]
        self.asked.append((ids[0], ids[-1]))
        refused = self.refuse(ids) if self.refuse else None
        if refused is not None:
            return refused
        return Answer(200, {'items': [{'id': i, 'createdAt': stamp(uploaded(i))} for i in ids if i % 4]})

    def close(self):
        pass


def client_over(session):
    def make():
        client = CivitaiClient()
        client.rate_limiter = TokenBucketRateLimiter(1000.0, 100)
        client.session = session
        return client
    return make


class RunClock:
    def __init__(self):
        self.now = 5000.0

    def __call__(self):
        return self.now


said, waits, slept = [], [], []
real_say, real_client_sleep = ps.say, client_module.time.sleep
ps.say = said.append
client_module.time.sleep = waits.append
try:
    fresh()
    ri.forget_newest()
    session = Session()
    clock = RunClock()
    got = ps.run_once(client_over(session), clock=clock, sleep=slept.append)
    starts = dict(ps._starts)
    lands = [d for d in ps.PERIODS if d in starts and
             NEWEST_POINT[1] - timedelta(days=d) - 2 * DAY <= uploaded(starts[d]) <= NEWEST_POINT[1] - timedelta(days=d)]
    check('the run: every period found and kept, each within 2 days', (got['found'], lands),
          (list(ps.PERIODS), list(ps.PERIODS)))
    check('the run: its requests counted - the newest image and each probe', got['asked'], len(session.asked))
    check('the run: one line on the console says it', [line for line in said if 'periods' in line],
          ["Civitai mode's periods: every start found, in %d requests to Civitai." % len(session.asked)])

    # A search that fails: that period and those after it forgotten, those before kept.
    fresh()
    ri.forget_newest()
    for d in ps.PERIODS:
        ps._starts[d] = 1
    edge = id_at(NEWEST_POINT[1] - timedelta(days=150))
    session = Session(refuse=lambda ids: Answer(503, {'error': 'Image search is temporarily overloaded'})
                      if ids[0] < edge else None)
    waits.clear()
    got = ps.run_once(client_over(session), clock=RunClock(), sleep=slept.append)
    check('the run: a search that fails forgets its period\'s start and those after, keeps those before',
          (sorted(ps._starts), got['found']), ([30, 91], [30, 91]))
    check('the run: asked inside once(), a 5xx raised as it comes, not asked again',
          (waits, len([a for a in session.asked if a != 'newest' and a[0] < edge])), ([], 1))

    # Civitai's 429: the run ends, and its wait is the draw's, on the draw's clock.
    fresh()
    ri.forget_newest()
    session = Session(refuse=lambda ids: Answer(429, {}, {'Retry-After': '40'}))
    clock = RunClock()
    got = ps.run_once(client_over(session), clock=clock, sleep=slept.append)
    check('the run: a 429 ends it, every start forgotten', (got['found'], dict(ps._starts)), ([], {}))
    check('the run: its wait kept as the draw\'s, on the draw\'s clock', ri.wait_left(clock), (40.0, True))
    slept.clear()
    session = Session()
    ps.run_once(client_over(session), clock=clock, sleep=slept.append)
    check('the run: one started inside the wait waits it out first', slept[:1], [40.0])

    # The run reads the newest image afresh, not the one a part kept within the hour.
    fresh()
    ri.forget_newest()
    clock = RunClock()
    ri._newest.update(id=NEWEST_POINT[0] - 5_000_000, date=NEWEST_POINT[1] - 50 * DAY, at=clock())
    ps.run_once(client_over(Session()), clock=clock, sleep=slept.append)
    check('the run: the newest image read afresh', (ri._newest['id'], ri._newest['date']), NEWEST_POINT)
finally:
    ps.say, client_module.time.sleep = real_say, real_client_sleep
    ri.forget_newest()

# The run meets a part's search of a period: it waits for it, and takes its start.
# Nothing was posted from 3 days before the period's first moment to a day
# after: the search ends on the point below the gap, which the known points
# alone do not give, as it is more than 2 days early.
fresh()
release, inside = threading.Event(), threading.Event()
when = NEWEST_POINT[1] - timedelta(days=30)
GAP = [(id_at(when - 3 * DAY), id_at(when + DAY))]
part_search = Search(hold=hold, empty=GAP, most=200)
held = {}
searcher = threading.Thread(target=lambda: held.__setitem__('start', started(30, part_search)))
searcher.start()
inside.wait(5)
threading.Timer(0.3, release.set).start()
runs_own = Search(empty=GAP)
got = started(30, runs_own, wait=5, fresh=True)
searcher.join(5)
check('the run: a part\'s search in flight waited for, its start taken, no probe of its own',
      (got is not None and got == held.get('start'), uploaded(got or 1) < when - 2 * DAY, runs_own.asked),
      (True, True, []))

# While the run works a period out again, the start it replaces stays kept for parts.
fresh()
ps._starts[30] = 42
release, inside = threading.Event(), threading.Event()
runs_search = Search(hold=hold)
again = {}
runner = threading.Thread(target=lambda: again.__setitem__('start', started(30, runs_search, fresh=True)))
runner.start()
inside.wait(5)
a_part = Search()
meanwhile = started(30, a_part)
release.set()
runner.join(5)
check('the run: the start it replaces read by parts meanwhile, then replaced',
      (meanwhile, a_part.asked, ps._starts.get(30) == again.get('start') != 42), (42, [], True))

# The loop: a run that raises is said, and the loop goes on.
class Ended(Exception):
    pass


runs, failures, naps = [], [], []
def run_raising_first():
    runs.append(1)
    if len(runs) == 1:
        raise RuntimeError('a run that raised')
def nap(seconds):
    naps.append(seconds)
    if len(naps) >= 2:
        raise Ended()
opts.model_manager_gallery_tab = True
real = ps.run_once, ps.say_failure, ps.time.sleep
ps.run_once, ps.say_failure, ps.time.sleep = run_raising_first, failures.append, nap
try:
    ps._loop()
except Ended:
    pass
except Exception as e:                                      # noqa: BLE001 - a check fails, not the suite
    failures.append('the loop ended: %r' % e)
finally:
    ps.run_once, ps.say_failure, ps.time.sleep = real
check('the loop: a run that raises is said, and the loop goes on every 12 hours',
      (len(runs), failures, naps), (2, ["Civitai mode's period starts could not be worked out"], [ps.INTERVAL] * 2))

# The schedule: one thread with the Civitai Images tab on, none with it off.
threads, running = [], []
real_threading = ps.threading
ps.threading = types.SimpleNamespace(
    enumerate=lambda: list(running),
    Thread=lambda target, name, daemon: types.SimpleNamespace(
        start=lambda: (threads.append(name), running.append(types.SimpleNamespace(name=name)))))
try:
    opts.model_manager_gallery_tab = False
    ps.start_in_background()
    off = list(threads)
    opts.model_manager_gallery_tab = True
    ps.start_in_background()
    ps.start_in_background()
finally:
    ps.threading = real_threading
check('the schedule: no thread with the tab off; one with it on, a second start leaving it alone',
      (off, threads), ([], ['model-manager-period-starts']))

if fails:
    print('FAIL %d check(s):' % len(fails))
    for f in fails:
        print(' - ' + f)
    sys.exit(1)
print('All checks passed')
