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
webui_stub.install()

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

if fails:
    print('FAIL %d check(s):' % len(fails))
    for f in fails:
        print(' - ' + f)
    sys.exit(1)
print('All checks passed')
