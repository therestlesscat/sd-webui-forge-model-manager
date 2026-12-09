"""
Measures when Civitai's images were posted, by id (#485): the shipped dates
Civitai mode's Uploaded menu turns a period into a lowest id with
(`model_manager/civitai/period_starts.py`). Run by hand, never by the
extension, and again before a release:

    python tools/civitai_image_dates.py [--key-from <config.json>]

For each multiple of 100,000 up to Civitai's newest image, of the images
Civitai answers among the 100 from it, the one whose `createdAt` is the
middle of theirs, with its own id and date: a real image's, and not one
dated apart from its block - of the 72 answered from 45,100,000, 71 were
posted on 2024-12-12 and 45,100,000 itself on 2024-12-21. A block that answers nothing is tried further up -
100 ids, then 200, 400 and so on - held below the next multiple. Where two
neighbouring points of the last 750 days are more than a day apart, a point
is added halfway between them, until none is, so a period's start between
shipped points is never more than 2 days from its date.

Asks only what the file lacks: the blocks above its last point, and the
gaps. One request at a time, under Civitai's 120 a minute on the image list;
a 429 is waited out for its Retry-After and asked again. The file is written
every 50 points, so a run stopped part way keeps what it measured. With
--key-from, the extension's API key is read from that config.json by its key
alone and sent; it is never printed. Run with no WebUI asking Civitai
meanwhile: the 120 a minute may be shared.
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from model_manager.version_order import moment  # noqa: E402

PATH = os.path.join(ROOT, "model_manager", "data", "civitai_image_dates.json")
API = "https://civitai.com/api/v1/images"
STEP = 100_000
BLOCK = 100
# Under Civitai's 120 requests a minute on the image list.
PAUSE = 0.55
GAP = timedelta(days=1)
RECENT = timedelta(days=750)
WRITE_EVERY = 50
KEY_NAME = "model_manager_civitai_api_key"


def point_for(fetch, start, limit):
    """
    The image answered from `start`, below `limit`, whose date is the middle
    of its block's, with its own id and date: (id, createdAt), or None for a
    stretch that answers nothing. An empty block is tried further up, 100
    ids, then 200, 400 and so on.
    """
    at, step = start, BLOCK
    while at < limit:
        ids = list(range(at, min(at + BLOCK, limit)))
        dated = sorted(((moment(item.get("createdAt")), item["id"], item["createdAt"]) for item in fetch(ids)
                        if isinstance(item.get("id"), int) and moment(item.get("createdAt"))),
                       key=lambda d: (d[0], d[1]))
        if dated:
            _, id_, created = dated[(len(dated) - 1) // 2]
            return id_, created
        at += step
        step *= 2
    return None


def gaps(points, newest_date):
    """Neighbouring points of the last 750 days more than a day apart, as (lower, upper)."""
    since = newest_date - RECENT
    out = []
    for a, b in zip(points, points[1:]):
        da, db = moment(a[1]), moment(b[1])
        if db >= since and db - da > GAP and b[0] - a[0] > BLOCK:
            out.append((a, b))
    return out


def measure(fetch, newest_id, newest_date, points, save=lambda points: None, say=print):
    """
    Adds to `points` (sorted (id, createdAt) pairs) what they lack: a point
    for each multiple of 100,000 above the last one, then halfway points in
    the gaps, until none can be closed. Calls `save` every 50 new points and
    at the end. Answers the gaps it could not close.
    """
    points = sorted(points)
    added = 0
    first = (points[-1][0] // STEP + 1) * STEP if points else STEP
    for start in range(first, newest_id, STEP):
        point = point_for(fetch, start, min(start + STEP, newest_id))
        if point is None:
            say(f"No image answers from {start:,} to {start + STEP - 1:,}")
            continue
        points.append(point)
        added += 1
        if added % WRITE_EVERY == 0:
            save(points)
    # A gap whose upper half answers nothing has its top moved down to the
    # half's start, its date kept: ids below it may still close it.
    tops = {}
    open_gaps = []
    while True:
        found = False
        open_gaps = []
        for a, b in gaps(points, newest_date):
            top = tops.get((a[0], b[0]), b[0])
            if top - a[0] <= BLOCK:
                open_gaps.append((a, b))
                continue
            middle = (a[0] + top) // 2
            point = point_for(fetch, middle, top)
            if point is None:
                tops[(a[0], b[0])] = middle
                found = True
                continue
            if point in points:
                open_gaps.append((a, b))
                continue
            points.append(point)
            found = True
        points.sort()
        if not found:
            break
        save(points)
    for a, b in zip(points, points[1:]):
        if moment(b[1]) < moment(a[1]) - timedelta(minutes=1):
            say(f"Out of order: {b[0]:,} at {b[1]} after {a[0]:,} at {a[1]}")
    for a, b in open_gaps:
        say(f"Gap not closed: {a[0]:,} at {a[1]} to {b[0]:,} at {b[1]}")
    save(points)
    return open_gaps


def read(path=PATH):
    """The file's points, or none where there is no file."""
    try:
        with open(path, encoding="utf-8") as f:
            return [tuple(p) for p in json.load(f)["points"]]
    except FileNotFoundError:
        return []


def write(points, day, path=PATH):
    """The file as text, one point a line, so a diff reads it."""
    lines = ",\n".join(f"    [{i}, {json.dumps(d)}]" for i, d in points)
    text = ('{\n  "version": 1,\n  "measured": ' + json.dumps(day) + ',\n  "points": [\n'
            + lines + "\n  ]\n}\n")
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    os.replace(tmp, path)


def retry_after(value):
    """A 429's wait in seconds: its Retry-After as a number, else 60."""
    try:
        return max(float(value), 0.0)
    except (TypeError, ValueError):
        return 60.0


def day_of(newest_at):
    """The file's day: the newest image's, as Civitai dates it."""
    return moment(newest_at).date().isoformat()


class Civitai:
    """Civitai's image route, one request at a time, a 429 waited out."""

    def __init__(self, key=""):
        self.key = key
        self.requests = 0
        self.last = 0.0

    def get(self, query):
        while True:
            wait = PAUSE - (time.monotonic() - self.last)
            if wait > 0:
                time.sleep(wait)
            self.last = time.monotonic()
            request = urllib.request.Request(API + "?" + query, headers={"User-Agent": "image-dates-tool"})
            if self.key:
                request.add_header("Authorization", "Bearer " + self.key)
            try:
                self.requests += 1
                with urllib.request.urlopen(request, timeout=60) as answer:
                    return json.load(answer)
            except urllib.error.HTTPError as e:
                if e.code != 429:
                    raise
                after = retry_after(e.headers.get("Retry-After"))
                print(f"Civitai asks to wait {after:g} s", flush=True)
                time.sleep(after)

    def fetch(self, ids):
        # Commas unencoded: Civitai's `ids` as the extension sends it.
        data = self.get("ids=" + ",".join(map(str, ids)) + "&limit=100&nsfw=X")
        return [i for i in data.get("items") or [] if isinstance(i, dict)]

    def newest(self):
        data = self.get("sort=Newest&nsfw=X&limit=20")
        items = [i for i in data.get("items") or [] if isinstance(i.get("id"), int)]
        top = max(items, key=lambda i: i["id"])
        return top["id"], top["createdAt"]


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--key-from", help="a config.json whose Civitai API key is sent")
    args = parser.parse_args()
    key = ""
    if args.key_from:
        with open(args.key_from, encoding="utf-8") as f:
            key = json.load(f).get(KEY_NAME) or ""
        print("API key: " + ("read" if key else "none in that file"), flush=True)
    civitai = Civitai(key)
    newest_id, newest_at = civitai.newest()
    day = day_of(newest_at)
    print(f"Newest image: {newest_id:,} at {newest_at}", flush=True)
    points = read()
    print(f"Points in the file: {len(points)}", flush=True)
    started = time.monotonic()

    def save(points):
        write(points, day)
        print(f"{len(points)} points written, {civitai.requests} requests, "
              f"{time.monotonic() - started:.0f} s", flush=True)

    open_gaps = measure(civitai.fetch, newest_id, moment(newest_at), points, save)
    print(f"Done: {len(read())} points, {civitai.requests} requests, "
          f"{len(open_gaps)} gaps not closed", flush=True)


if __name__ == "__main__":
    main()
