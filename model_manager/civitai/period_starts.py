"""
Where a period of Civitai mode's Uploaded menu starts (#485): the lowest
image id posted in the last ~30 days, ~3 months and so on.

Civitai hands out image ids in upload order, so a period's first moment -
the newest image's own date less the period's days - is one id. It is read
from the points the extension knows - an image id and that image's own
upload date - where two of them lie around the moment, the lower within 2
days of it: the precision a period's "~" stands for. The extension ships
one in every block of 100,000 ids (`data/civitai_image_dates.json`,
measured by `tools/civitai_image_dates.py` before a release).

The rule for a start is this module's alone; the draw (`random_images.py`)
is handed it.
"""
import json
import os
from datetime import datetime, timedelta, timezone
from typing import List, Optional, Sequence, Tuple

from ..version_order import moment

# A point: an image id and that image's own upload date.
Point = Tuple[int, datetime]

SHIPPED_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                            "data", "civitai_image_dates.json")

# The periods the menu offers, in days; All time is none.
PERIODS = (30, 91, 182, 365, 548, 730)

# How far a start may lie before its period's first moment.
TOLERANCE = timedelta(days=2)

# Below every point: id 1, at a date before Civitai's first image. Ids 1 to
# 100 answer nothing; the lowest answered, 1,088, was posted 2022-11-16
# (read 2026-12-09).
EARLIEST: Point = (1, datetime(2022, 11, 1, tzinfo=timezone.utc))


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
