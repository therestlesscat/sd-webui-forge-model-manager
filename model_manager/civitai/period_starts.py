"""
Where a period of Civitai mode's Uploaded menu starts (#485): the lowest
image id posted in the last ~30 days, ~3 months and so on.

Civitai hands out image ids in upload order, so a period's first moment -
the newest image's own date less the period's days - is one id. It is read
from the points the extension knows - an image id and that image's own
upload date - where two of them lie around the moment, the lower within 2
days of it: the precision a period's "~" stands for. The extension ships
one in every block of 100,000 ids (`data/civitai_image_dates.json`,
measured by `tools/civitai_image_dates.py` before a release); every point a
search reads is kept in a file of this copy of the extension (`LOCAL_PATH`,
git-ignored), with the newest image a point too.

Past the known points, the start is searched on Civitai: probes of 100
consecutive ids, each placed where the straight line between the two points
around the moment puts it, until a point within 2 days at or before it is
read. One search a period at a time; each start found is kept in memory.

The rule for a start is this module's alone; the draw (`random_images.py`)
is handed it.
"""
import json
import os
import tempfile
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

from ..console import say
from ..version_order import moment

# A point: an image id and that image's own upload date.
Point = Tuple[int, datetime]

_PACKAGE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHIPPED_PATH = os.path.join(_PACKAGE, "data", "civitai_image_dates.json")
# This copy's own: runtime data, not the user's, at the extension's root.
LOCAL_PATH = os.path.join(os.path.dirname(_PACKAGE), "civitai_image_dates.local.json")

# The periods the menu offers, in days; All time is none.
PERIODS = (30, 91, 182, 365, 548, 730)

# How far a start may lie before its period's first moment.
TOLERANCE = timedelta(days=2)

# Below every point: id 1, at a date before Civitai's first image. Ids 1 to
# 100 answer nothing; the lowest answered, 1,088, was posted 2022-11-16
# (read 2026-12-09).
EARLIEST: Point = (1, datetime(2022, 11, 1, tzinfo=timezone.utc))

# The ids a probe asks: Civitai's most in one request.
BLOCK = 100


def read_points(path: str) -> List[Point]:
    """
    A file's points, sorted by id: each `[id, createdAt]` with an int id and
    a date `moment` reads. A file that is not there, or cannot be read, is
    read as none.
    """
    try:
        with open(path, encoding="utf-8") as f:
            raw = json.load(f).get("points") or []
    except (OSError, ValueError, AttributeError):
        return []
    if not isinstance(raw, list):
        return []
    points = []
    for item in raw:
        if not isinstance(item, list) or len(item) != 2 or not isinstance(item[0], int) \
                or isinstance(item[0], bool):
            continue
        when = moment(item[1])
        if when is not None:
            points.append((item[0], when))
    return sorted(points)


_shipped: Optional[List[Point]] = None


def shipped() -> List[Point]:
    """The shipped points, read once."""
    global _shipped
    if _shipped is None:
        _shipped = read_points(SHIPPED_PATH)
    return _shipped


def around(when: datetime, points: Sequence[Point]) -> Tuple[Point, Optional[Point]]:
    """
    The highest point at or before `when` - `EARLIEST` where none is - and
    the lowest after it, or None where none is. Points are compared by date:
    ids rise with dates, a few seconds out of order inside a block aside.
    """
    lower, upper = EARLIEST, None
    for point in points:
        if point[1] <= when:
            if point[1] >= lower[1]:
                lower = point
        elif upper is None or point[1] < upper[1]:
            upper = point
    return lower, upper


def start_from_points(when: datetime, points: Sequence[Point]) -> Optional[int]:
    """
    The start of a period whose first moment is `when`, from the points
    alone: the id of the highest point at or before it, where that point is
    within 2 days of it and a point after it is known - else None, and the
    start is searched for between the two.
    """
    lower, upper = around(when, points)
    if upper is None or when - lower[1] > TOLERANCE:
        return None
    return lower[0]


def _stamp(when: datetime) -> str:
    """A date as Civitai writes one, to the millisecond, in UTC."""
    return when.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def middle_point(answer: Sequence[Any], ids: Sequence[int]) -> Optional[Point]:
    """
    Of the images answered among `ids`, the one whose upload date is the
    middle of theirs, with its own id and date - as the shipped dates' tool
    takes it: one image dated apart from its block never becomes a point.
    None where none answered with a date.
    """
    asked = set(ids)
    dated = sorted((when, item["id"]) for item in answer
                   if isinstance(item, dict) and isinstance(item.get("id"), int)
                   and not isinstance(item["id"], bool) and item["id"] in asked
                   for when in [moment(item.get("createdAt"))] if when is not None)
    if not dated:
        return None
    when, id_ = dated[(len(dated) - 1) // 2]
    return id_, when


def probe(client, start: int, limit: int, points: List[Point],
          before_probe: Optional[Callable[[], None]] = None) -> Optional[Point]:
    """
    The point of the 100 ids from `start`, below `limit`; a block that answers
    nothing is tried further up - 100 ids, then 200, 400 and so on - held
    below `limit`. None for a stretch empty up to it. Each point read is
    added to `points`. `before_probe` is called before each request.
    """
    at, step = start, BLOCK
    while at < limit:
        ids = list(range(at, min(at + BLOCK, limit)))
        if before_probe is not None:
            before_probe()
        point = middle_point(client.get_images_by_ids(ids, nsfw="X", with_meta=False), ids)
        if point is not None:
            points.append(point)
            return point
        at += step
        step *= 2
    return None


def find_start(client, when: datetime, lower: Point, upper: Point,
               before_probe: Optional[Callable[[], None]] = None,
               read: Optional[List[Point]] = None) -> int:
    """
    The start of a period whose first moment is `when`, searched between a
    point at or before it and one after it. Each probe goes where the
    straight line between the two puts a day before `when` - the middle of
    the dates that stop it - or halfway once one side has
    moved twice in a row; it stops at a point within 2 days at or before
    `when`. A stretch empty from a probe up to the upper point moves that
    point's id down to the probe, its date kept, so the gap always narrows.
    Two points less than a block apart answer the lower one's id: the period
    then reaches back further than asked, never less. Every point read is
    added to `read`.
    """
    read = read if read is not None else []
    moved, again = "", 0
    while when - lower[1] > TOLERANCE and upper[0] - lower[0] > BLOCK:
        if again >= 2 or upper[1] <= lower[1]:
            at = (lower[0] + upper[0]) // 2
        else:
            # Aimed a day before `when`, the middle of the dates that stop the
            # search: a point a little late of `when` would leave the line
            # landing just under the upper point again and again.
            share = (when - TOLERANCE / 2 - lower[1]) / (upper[1] - lower[1])
            at = lower[0] + int(share * (upper[0] - lower[0]))
        at = min(max(at, lower[0] + 1), upper[0] - 1)
        point = probe(client, at, upper[0], read, before_probe)
        if point is not None and point[1] <= when:
            side, lower = "lower", point
        else:
            side, upper = "upper", (point if point is not None else (at, upper[1]))
        again = again + 1 if side == moved else 1
        moved = side
    return lower[0]


# What the module keeps: the local points, read once and added to; each
# period's start found; the searches running, one a period.
_lock = threading.Lock()
_local: Optional[List[Point]] = None
_starts: Dict[int, int] = {}
_searching: Dict[int, threading.Event] = {}
_write_failed = False


def forget() -> None:
    """Forget every start, the shipped and local points read, and the searches running."""
    global _shipped, _local, _write_failed
    with _lock:
        _shipped = None
        _local = None
        _starts.clear()
        _searching.clear()
        _write_failed = False


def local() -> List[Point]:
    """The local points, read once from `LOCAL_PATH`."""
    global _local
    with _lock:
        if _local is None:
            _local = read_points(LOCAL_PATH)
        return list(_local)


def _merged(*lists: Sequence[Point]) -> List[Point]:
    by_id: Dict[int, Point] = {}
    for points in lists:
        for point in points:
            by_id[point[0]] = point
    return sorted(by_id.values())


def keep_points(points: Sequence[Point]) -> None:
    """
    Add a search's points to the local ones, and write them: the file read
    again and merged first, so another process of this copy loses none of
    its points; written beside it and moved over it, so a WebUI stopped
    mid-write leaves the old file. A write that fails is said once; the
    points stay in memory.
    """
    global _local, _write_failed
    if not points:
        return
    local()
    with _lock:
        _local = _merged(_local or [], points)
        merged = _merged(read_points(LOCAL_PATH), _local)
        body = ",\n".join(f"    [{id_}, \"{_stamp(when)}\"]" for id_, when in merged)
        text = '{\n  "version": 1,\n  "points": [\n' + body + "\n  ]\n}\n"
        folder = os.path.dirname(LOCAL_PATH) or "."
        temp = None
        try:
            handle, temp = tempfile.mkstemp(prefix=".civitai_image_dates.", suffix=".tmp", dir=folder)
            with os.fdopen(handle, "w", encoding="utf-8", newline="\n") as f:
                f.write(text)
            os.replace(temp, LOCAL_PATH)
            temp = None
        except OSError as e:
            if not _write_failed:
                _write_failed = True
                say(f"The dates Civitai mode's periods read could not be kept in "
                    f"{LOCAL_PATH}: {e}. They are kept until the WebUI stops.")
        finally:
            if temp is not None:
                try:
                    os.remove(temp)
                except OSError:
                    pass


def start_for(days: int, client, newest: Tuple[int, Optional[datetime]], wait: float = 0.0,
              before_probe: Optional[Callable[[], None]] = None) -> Optional[int]:
    """
    The start of the last `days` days, counted from the newest image's date:
    the one kept; else from the known points - shipped, local and the newest
    image; else, while another caller searches it, that search's start,
    waited for up to `wait` seconds in all; else searched here and kept.
    None where the newest image has no date, or the wait ran out. Civitai's
    errors are raised as they come; the points read before one are kept.
    """
    if newest[1] is None:
        return None
    when = newest[1] - timedelta(days=days)
    deadline = time.monotonic() + wait
    while True:
        with _lock:
            if days in _starts:
                return _starts[days]
        points = _merged(shipped(), local(), [(newest[0], newest[1])])
        known = start_from_points(when, points)
        with _lock:
            if days in _starts:
                return _starts[days]
            if known is not None:
                _starts[days] = known
                return known
            running = _searching.get(days)
            if running is None:
                mine = threading.Event()
                _searching[days] = mine
        if running is None:
            break
        if not running.wait(max(0.0, deadline - time.monotonic())):
            return None
        # Its search ended: its start is kept, or it failed and this caller tries.
    start: Optional[int] = None
    read: List[Point] = []
    try:
        lower, upper = around(when, points)
        start = find_start(client, when, lower, upper or (newest[0], newest[1]), before_probe, read)
    finally:
        # The search is ended first, so nothing keeping the points does can
        # leave its period marked as searched.
        with _lock:
            if start is not None:
                _starts[days] = start
            if _searching.get(days) is mine:
                del _searching[days]
            mine.set()
        keep_points(read)
    return start
