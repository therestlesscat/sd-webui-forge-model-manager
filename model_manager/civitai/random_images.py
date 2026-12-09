"""
Civitai mode's draw (#481): images from all of Civitai, or from those posted
in a period (#485), at random, by a seed.

Civitai has no random order, but its image route takes a list of ids
(`ids`, at most 100) together with its own filters, and answers only those
that exist, are public and match: about 74 of 100 ids picked from 1 to the
newest come back at every level (2026-12-07). So a draw picks ids.

The ids come from a seed, so a seed brings its draw back. The generator is
the "minimal standard" one, x -> 48,271 x mod 2,147,483,647: in one cycle it
gives every number from 1 to 2,147,483,646 once, in an order that depends
on the seed alone, as plain integer arithmetic - the same under the original
Forge's Python 3.10 and Neo's 3.13, which `random` is not relied on for. Its
range is fixed: a number above the newest id is skipped without asking, and
joins the draw where it stands once Civitai has grown past it, so a seed
keeps its images in their order while newer ones join (about 107,000 ids a
day, 2026-12-08: 1 image in 200 a week later). Under a period the walk keeps
only numbers at or above the period's start, an id (`period_starts`, handed
in as `start_for`): a seed shows All time's images that fall inside the
period, in the same order, until the start moves at the next run. The
number at any place is the seed times 48,271 to that place's power, so a
later part starts where the page says without walking the sequence from its
start.

A part goes on until as many images as the page asked for are shown, the
time limit, a 429, or the page closing the stream: the route runs it on a
thread of its own and sets its stop flag as the stream closes, which the
part reads between batches. A 429 ends the part, not the draw: its place
stays before the batch Civitai refused, so a seed still brings that batch
back, and the end of Civitai's wait is kept for the WebUI - a part asked
before it asks Civitai nothing and answers the time left, so neither a
scroll, a Refresh nor a second page asks inside the wait (#481's follow-up). Images are judged on a
resolved copy (their public meta put back where the rules read it), at the
extension's own level, with no rating: Civitai mode reads nothing of the
library (#481's Decided 7 and 16).
"""
import math
import threading
import time
from datetime import datetime
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

from ..gallery import ALL, SAFE, nsfw_mode
from ..nsfw import PG, PG13, R, SFW_MAX, X, XXX, image_level
from ..prompt_rules import image_readable
from .client import CivitaiAPIError, CivitaiAuthError, CivitaiRateLimitError, tell
from .prompt_filter import resolve_images

MODULUS = 2_147_483_647
MULTIPLIER = 48_271
# The most ids Civitai takes in one request.
BATCH = 100
# The largest seed: the generator's states are 1 to MODULUS - 1, one seed each.
MOST_SEED = MODULUS - 1
# Numbers walked for one batch at most. At Civitai's newest id (151.5 million)
# a batch takes about 1,436; this bounds a batch's walk should the newest id
# ever read small, so the time limit and the stop flag are read between walks.
MOST_NUMBERS = 1_000_000
# Each request's own limit, as Send's fetch of a live image keeps one (send.py):
# what is left of the part beyond it is the wait for a turn.
REQUEST_SECONDS = 7.0
# How long a part may take (Decided 4): its batches, as the draw fills no
# resources - Send does, for the image sent (#481's follow-up).
LIMIT_SECONDS = 15.0
# How long the newest image's id is taken as the newest.
NEWEST_ID_SECONDS = 60 * 60
# Civitai's wait at least: a Retry-After of 0 or 1 would have the page ask again
# at once, about a request a second, while Civitai still refuses.
LEAST_WAIT_SECONDS = 2.0
# The wait where Civitai gave none, or gave a date: ours, and said as ours.
NO_WAIT_GIVEN_SECONDS = 60.0
# The levels the level filter offers in Civitai mode: no Blocked, Unknown or Hidden.
PICKS = (PG, PG13, R, X, XXX)
# Civitai's image levels, which add up: the one that takes in each of ours.
CIVITAI_LEVEL = {PG: "None", PG13: "Soft", R: "Mature", X: "X", XXX: "X"}
# The periods a draw takes, in days, as its words say them; All time is 0.
PERIOD_NAMES = {30: "the last ~30 days", 91: "the last ~3 months", 182: "the last ~6 months",
                365: "the last ~12 months", 548: "the last ~1.5 years", 730: "the last ~2 years"}

_newest_lock = threading.Lock()
# The newest image - its id and upload date - and when it was read; when
# Civitai takes requests again after its 429, and whether it said so - one of
# each for the WebUI, on the parts' clock.
_newest: Dict[str, Any] = {"id": None, "date": None, "at": 0.0, "resume_at": 0.0, "wait_given": False}


def forget_newest() -> None:
    """Forget the newest image and Civitai's wait kept, so the next part asks again."""
    with _newest_lock:
        _newest.update(id=None, date=None, at=0.0, resume_at=0.0, wait_given=False)


def newest_image(client, clock: Callable[[], float] = time.monotonic,
                 fresh: bool = False) -> Tuple[int, Optional[datetime]]:
    """
    Civitai's newest image: the highest id among its 20 newest, and that
    image's upload date - None where it has none. Kept for an hour, and
    shared by every part and by the period starts' run (#485), so both count
    from one newest image; `fresh` reads it again, as the run does.
    """
    with _newest_lock:
        if not fresh and _newest["id"] and clock() - _newest["at"] < NEWEST_ID_SECONDS:
            return _newest["id"], _newest["date"]
    images = client.newest_images()
    if not images:
        raise RuntimeError("Civitai listed no images to draw from")
    newest = max(images, key=lambda image: image[0])
    with _newest_lock:
        _newest.update(id=newest[0], date=newest[1], at=clock())
    return newest


def note_wait(given: Optional[float], clock: Callable[[], float] = time.monotonic) -> float:
    """
    Civitai's 429: its wait - at least LEAST_WAIT_SECONDS, ours where it gave
    none - kept for every part asked until it ends, and for the period
    starts' run (#485). Two refusals keep the longer: a later, shorter answer
    never brings the end forward. Answers the wait.
    """
    wait = max(LEAST_WAIT_SECONDS, float(given) if given is not None else NO_WAIT_GIVEN_SECONDS)
    with _newest_lock:
        end = clock() + wait
        if end > _newest["resume_at"]:
            _newest.update(resume_at=end, wait_given=given is not None)
    return wait


def wait_left(clock: Callable[[], float] = time.monotonic) -> Tuple[float, bool]:
    """What is left of Civitai's wait, and whether Civitai gave it."""
    with _newest_lock:
        return max(0.0, _newest["resume_at"] - clock()), _newest["wait_given"]


class Stopped(Exception):
    """The page dropped the part while its period's start was searched."""


def start_of(seed: int) -> int:
    """The seed as the generator takes it, 1 to MOST_SEED: each its own start."""
    seed = int(seed)
    if not 1 <= seed <= MOST_SEED:
        raise ValueError(f"A seed is 1 to {MOST_SEED:,}")
    return seed


def number_at(seed: int, place: int) -> int:
    """The sequence's number at `place`, from 0: the seed times MULTIPLIER to the place + 1."""
    return start_of(seed) * pow(MULTIPLIER, int(place) + 1, MODULUS) % MODULUS


def ids_from(seed: int, place: int, newest: int, count: int = BATCH,
             most: int = MOST_NUMBERS, lowest: int = 1) -> Tuple[List[int], int]:
    """
    The next `count` numbers of the seed's sequence from `place` that are at
    least `lowest` - a period's start - and at most `newest` - fewer where
    `most` numbers were walked first - and the place after the last one
    walked.
    """
    if newest < max(1, lowest):
        return [], place
    value = number_at(seed, place)
    ids: List[int] = []
    for _ in range(most):
        place += 1
        if lowest <= value <= newest:
            ids.append(value)
            if len(ids) >= count:
                break
        value = value * MULTIPLIER % MODULUS
    return ids, place


def civitai_level(mode: str, picks: Optional[Sequence[int]]) -> str:
    """
    The Civitai level sent: the one that adds up to the highest level shown.
    Never `true` (Mature and X alone): the extension raises an image Civitai
    rates PG or PG-13 to X when its prompt is explicit, and `true` would
    leave it out before it was judged.
    """
    if picks:
        return CIVITAI_LEVEL[max(picks)]
    return "Soft" if mode == SAFE else "X"


def shown(level: int, mode: str, picks: Optional[Sequence[int]]) -> bool:
    """Whether the NSFW switch's mode, or the level filter's picks, show a level."""
    if picks:
        return level in picks
    if mode == ALL:
        return True
    return (level <= SFW_MAX) == (mode == SAFE)


class Part:
    """One part of a draw: its batches, until enough are shown or it has to stop."""

    def __init__(self, client, seed: int, place: int, count: int, nsfw: Any = SAFE,
                 picks: Optional[Sequence[int]] = None, base_models: Sequence[str] = (),
                 media: str = "", hide_promptless: bool = False,
                 clock: Callable[[], float] = time.monotonic, days: int = 0,
                 start_for: Optional[Callable[..., Optional[int]]] = None):
        self.client = client
        start_of(seed)              # a seed out of range is refused here
        self.seed = seed
        self.place = max(0, int(place))
        self.count = max(1, int(count))
        self.mode = nsfw_mode(nsfw)
        self.picks = sorted(set(picks)) if picks else None
        if self.picks and any(level not in PICKS for level in self.picks):
            raise ValueError("A level is one of " + ", ".join(str(level) for level in PICKS))
        self.base_models = list(base_models)
        self.media = media
        self.hide_promptless = hide_promptless
        self.clock = clock
        if days and days not in PERIOD_NAMES:
            raise ValueError("A period is one of " + ", ".join(str(d) for d in PERIOD_NAMES) + " days")
        if days and start_for is None:
            raise ValueError("A period needs its start")
        self.days = int(days)
        self.start_for = start_for
        self.lowest: Optional[int] = None if days else 1   # the period's start; 1 for All time
        self.searching = False      # the period's start is being worked out
        self.no_date = False        # the newest image came with no date
        self.turn_refused = False   # the time went waiting for a turn to ask Civitai
        self.deadline = clock() + LIMIT_SECONDS
        self.requests = 0           # batches and probes asked; the newest id is not counted
        self.drawn = 0              # images Civitai answered, asked for
        self.hidden_level = 0
        self.hidden_promptless = 0
        self.images: List[Dict[str, Any]] = []
        self.ended = ""             # "", "limit", "rate", "refused", "error", "stopped"
        self.error = ""
        self.wait: Optional[float] = None   # at "rate": the seconds until Civitai takes requests again
        self.wait_given = False             # ...and whether Civitai gave them

    def _left(self) -> float:
        return self.deadline - self.clock()

    def _bound(self, left: float) -> None:
        """
        Hold the next request to what is left: its own limit, REQUEST_SECONDS
        or half of what is left, and the wait for its turn the rest, so the
        two together - the client waits for its turn, then asks - never pass
        what is left.
        """
        left = max(left, 0.0)
        request = min(REQUEST_SECONDS, left / 2)
        self.client.REQUEST_TIMEOUT = max(request, 0.01)
        self.client.turn_timeout = max(left - request, 0.0)

    def newest(self) -> int:
        """The newest image's id - the top below which numbers are asked."""
        return self.newest_image()[0]

    def newest_image(self) -> Tuple[int, Optional[datetime]]:
        self._bound(self._left())
        return newest_image(self.client, self.clock)

    def period_start(self, newest: Tuple[int, Optional[datetime]],
                     stop: Optional[threading.Event]) -> Optional[int]:
        """
        The period's start, through `start_for` (#485): kept, from the known
        points, or searched here inside the part's time - each probe bounded
        by what is left and counted in its requests, the page's stop read
        before it. None where the newest image has no date, or the time ran
        out waiting for another caller's search of it.
        """
        if newest[1] is None:
            self.no_date = True
            return None

        def before_probe() -> None:
            if stop is not None and stop.is_set():
                raise Stopped()
            self._bound(self._left())
            self.requests += 1

        self.searching = True
        start = self.start_for(self.days, self.client, newest, wait=max(0.0, self._left()),
                               before_probe=before_probe)
        if start is not None:
            self.searching = False
        return start

    def judge(self, batch: List[Dict[str, Any]]) -> None:
        """Keep those the switches show; the rest are counted. Judged on a resolved copy."""
        for raw, image in zip(batch, resolve_images(batch)):
            if not shown(image_level(image, True), self.mode, self.picks):
                self.hidden_level += 1
            elif self.hide_promptless and not image_readable(image, True):
                self.hidden_promptless += 1
            else:
                self.images.append(raw)

    def run(self, stop: Optional[threading.Event] = None,
            on_batch: Optional[Callable[[List[Dict[str, Any]]], None]] = None) -> None:
        """
        Ask batch after batch, saying the count between them (`tell`), until
        enough are shown or the part has to stop: `stop` set - the page
        dropped the part - is read between batches. Each request is tried
        once, bounded by what is left of the limit. `on_batch` is handed each
        batch's images the switches show, as they are found (#481's follow-up).
        """
        level = civitai_level(self.mode, self.picks)
        if self._inside_wait():
            return
        with self.client.once():
            try:
                newest_image = self.newest_image()
                newest = newest_image[0]
                if self.days:
                    start = self.period_start(newest_image, stop)
                    if start is None:
                        self.ended = "error" if self.no_date else "limit"
                        return
                    self.lowest = start
                while len(self.images) < self.count:
                    if stop is not None and stop.is_set():
                        self.ended = "stopped"
                        return
                    left = self._left()
                    if left <= 0:
                        self.ended = "limit"
                        return
                    ids, after = ids_from(self.seed, self.place, newest, lowest=self.lowest or 1)
                    if not ids:
                        if after == self.place:
                            # Nothing between the start and the newest: no walk can find one.
                            self.ended = "limit"
                            return
                        self.place = after
                        continue
                    self._bound(left)
                    self.requests += 1
                    answer = self.client.get_images_by_ids(ids, nsfw=level, base_models=self.base_models,
                                                          media=self.media)
                    # Past the batch only once it is answered: one Civitai
                    # refused is asked again by the next part.
                    self.place = after
                    # Only what was asked: a Civitai that ignored `ids` would
                    # otherwise hand over its own feed as a random page.
                    by_id = {image.get("id"): image for image in answer if isinstance(image.get("id"), int)}
                    batch = [by_id[i] for i in ids if i in by_id]
                    self.drawn += len(batch)
                    kept = len(self.images)
                    self.judge(batch)
                    if on_batch is not None and len(self.images) > kept:
                        on_batch(self.images[kept:])
                    if len(self.images) < self.count:
                        tell(f"Drawing: {len(self.images)} of {self.count} images "
                             f"in {self.requests} request{'s' if self.requests != 1 else ''}")
            except Stopped:
                self.ended = "stopped"
            except CivitaiRateLimitError as e:
                # Our own limiter refusing a turn the time left cannot cover is
                # the limit, not Civitai's 429.
                if str(e).startswith("Civitai was not asked"):
                    self.ended = "limit"
                    self.turn_refused = True
                else:
                    self._remember_wait(e.retry_after)
                self.error = str(e)
            except CivitaiAuthError as e:
                self.ended = "refused"
                self.error = str(e)
            except CivitaiAPIError as e:
                # A timeout, a 5xx: tried once, said with what was found. A
                # probe timed out at what was left of the part's time is the
                # time used up before the start was found (#485).
                self.ended = "limit" if self.searching and str(e) == "Request timed out" else "error"
                self.error = str(e)

    def _remember_wait(self, given: Optional[int]) -> None:
        """
        Civitai's 429: its wait - at least LEAST_WAIT_SECONDS - kept for every
        part asked until it ends. Two pages refused together keep the longer:
        a later, shorter answer never brings the end forward.
        """
        self.ended = "rate"
        self.wait_given = given is not None
        self.wait = note_wait(given, self.clock)

    def _inside_wait(self) -> bool:
        """Asked before Civitai takes requests again: ended `rate` with the time left, Civitai not asked."""
        with _newest_lock:
            left = _newest["resume_at"] - self.clock()
            given = _newest["wait_given"]
        if left <= 0:
            return False
        self.ended = "rate"
        self.wait = left
        self.wait_given = given
        return True

    def summary(self) -> Dict[str, Any]:
        return {
            "seed": self.seed,
            "place": self.place,
            "days": self.days,
            "lowest": self.lowest,
            "count": self.count,
            "requests": self.requests,
            "drawn": self.drawn,
            "shown": len(self.images),
            "hidden_level": self.hidden_level,
            "hidden_promptless": self.hidden_promptless,
            "ended": self.ended,
            "error": self.error,
            # Rounded up, never to 0: a page told 0 would ask again before the server's time.
            "wait": None if self.wait is None else max(0.1, math.ceil(self.wait * 10) / 10),
            "wait_given": self.wait_given,
        }


def _sentence(text: str) -> str:
    text = str(text).strip()
    return text if text.endswith((".", "!", "?")) else text + "."


def ended_text(part: Part) -> str:
    """How a part that stopped short ended, said whole for the banner (Decided 13)."""
    n = len(part.images)
    found = f"{n} image{'s' if n != 1 else ''} in {part.requests} request{'s' if part.requests != 1 else ''}"
    period = PERIOD_NAMES.get(part.days, "")
    if part.ended == "error" and part.no_date:
        return f"Civitai's newest image came with no date, so the start of {period} could not be found."
    if part.ended == "limit" and part.searching:
        return (f"Stopped at the {LIMIT_SECONDS:g} s limit before the start of {period} was found on Civitai: "
                f"scroll down to try again.")
    if part.ended == "limit" and part.turn_refused:
        return (f"Stopped at the {LIMIT_SECONDS:g} s limit waiting for a turn to ask Civitai: the extension's "
                f"other requests were using it. Scroll down to try again.")
    within = f" in {period}" if period else ""
    if part.ended == "limit":
        if not n:
            return (f"Stopped at the {LIMIT_SECONDS:g} s limit with no image found in {part.requests} "
                    f"request{'s' if part.requests != 1 else ''}: few images, if any, match these filters{within}.")
        return (f"Stopped at the {LIMIT_SECONDS:g} s limit with {found}: few images match these filters{within}. "
                f"Scroll down for more.")
    if part.ended == "rate":
        # No number: the status line counts the wait down, so the two never disagree.
        return "Civitai is limiting requests: the draw goes on when it allows."
    if part.ended == "refused":
        return f"Civitai refused the request: {_sentence(part.error)} {found} were found before it."
    if part.ended == "error":
        return f"Civitai did not answer: {_sentence(part.error)} {found} were found before it."
    return ""
