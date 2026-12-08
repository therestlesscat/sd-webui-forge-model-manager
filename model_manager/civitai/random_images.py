"""
Civitai mode's draw (#481): images from all of Civitai, at random, by a seed.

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
day, 2026-12-08: 1 image in 200 a week later). The number at any place is
the seed times 48,271 to that place's power, so a later part starts where
the page says without walking the sequence from its start.

A part goes on until as many images as the page asked for are shown, the
time limit, a 429, or the page closing the stream: the route runs it on a
thread of its own and sets its stop flag as the stream closes, which the
part reads between batches. Images are judged on a
resolved copy (their public meta put back where the rules read it), at the
extension's own level, with no rating: Civitai mode reads nothing of the
library (#481's Decided 7 and 16).
"""
import threading
import time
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
# How long a part may take, its resource fill included (Decided 4)...
LIMIT_SECONDS = 15.0
# ...of which the fill is kept this much: the batches stop with it left.
FILL_SECONDS = 3.0
# How long the newest image's id is taken as the newest.
NEWEST_ID_SECONDS = 60 * 60
# The levels the level filter offers in Civitai mode: no Blocked, Unknown or Hidden.
PICKS = (PG, PG13, R, X, XXX)
# Civitai's image levels, which add up: the one that takes in each of ours.
CIVITAI_LEVEL = {PG: "None", PG13: "Soft", R: "Mature", X: "X", XXX: "X"}

_newest_lock = threading.Lock()
_newest: Dict[str, Any] = {"id": None, "at": 0.0}


def forget_newest() -> None:
    """Forget the newest id kept, so the next part asks it again."""
    with _newest_lock:
        _newest.update(id=None, at=0.0)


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
             most: int = MOST_NUMBERS) -> Tuple[List[int], int]:
    """
    The next `count` numbers of the seed's sequence from `place` that are at
    most `newest` - fewer where `most` numbers were walked first - and the
    place after the last one walked.
    """
    if newest < 1:
        return [], place
    value = number_at(seed, place)
    ids: List[int] = []
    for _ in range(most):
        place += 1
        if value <= newest:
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
                 clock: Callable[[], float] = time.monotonic):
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
        self.deadline = clock() + LIMIT_SECONDS
        self.requests = 0           # batches asked; the newest id is not counted
        self.drawn = 0              # images Civitai answered, asked for
        self.hidden_level = 0
        self.hidden_promptless = 0
        self.images: List[Dict[str, Any]] = []
        self.ended = ""             # "", "limit", "rate", "refused", "error", "stopped"
        self.error = ""

    def _left(self, keep: float = FILL_SECONDS) -> float:
        return self.deadline - self.clock() - keep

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
        with _newest_lock:
            if _newest["id"] and self.clock() - _newest["at"] < NEWEST_ID_SECONDS:
                return _newest["id"]
        self._bound(self._left())
        ids = self.client.newest_image_ids()
        if not ids:
            raise RuntimeError("Civitai listed no images to draw from")
        with _newest_lock:
            _newest.update(id=max(ids), at=self.clock())
        return max(ids)

    def judge(self, batch: List[Dict[str, Any]]) -> None:
        """Keep those the switches show; the rest are counted. Judged on a resolved copy."""
        for raw, image in zip(batch, resolve_images(batch)):
            if not shown(image_level(image, True), self.mode, self.picks):
                self.hidden_level += 1
            elif self.hide_promptless and not image_readable(image, True):
                self.hidden_promptless += 1
            else:
                self.images.append(raw)

    def run(self, stop: Optional[threading.Event] = None) -> None:
        """
        Ask batch after batch, saying the count between them (`tell`), until
        enough are shown or the part has to stop: `stop` set - the page
        dropped the part - is read between batches. Each request is tried
        once, bounded by what is left of the limit.
        """
        level = civitai_level(self.mode, self.picks)
        with self.client.once():
            try:
                newest = self.newest()
                while len(self.images) < self.count:
                    if stop is not None and stop.is_set():
                        self.ended = "stopped"
                        return
                    left = self._left()
                    if left <= 0:
                        self.ended = "limit"
                        return
                    ids, self.place = ids_from(self.seed, self.place, newest)
                    if not ids:
                        continue
                    self._bound(left)
                    self.requests += 1
                    answer = self.client.get_images_by_ids(ids, nsfw=level, base_models=self.base_models,
                                                          media=self.media)
                    # Only what was asked: a Civitai that ignored `ids` would
                    # otherwise hand over its own feed as a random page.
                    by_id = {image.get("id"): image for image in answer if isinstance(image.get("id"), int)}
                    batch = [by_id[i] for i in ids if i in by_id]
                    self.drawn += len(batch)
                    self.judge(batch)
                    if len(self.images) < self.count:
                        tell(f"Drawing: {len(self.images)} of {self.count} images "
                             f"in {self.requests} request{'s' if self.requests != 1 else ''}")
            except CivitaiRateLimitError as e:
                # Our own limiter refusing a turn the time left cannot cover is
                # the limit, not Civitai's 429.
                self.ended = "limit" if str(e).startswith("Civitai was not asked") else "rate"
                self.error = str(e)
            except CivitaiAuthError as e:
                self.ended = "refused"
                self.error = str(e)
            except CivitaiAPIError as e:
                # A timeout, a 5xx: tried once, said with what was found.
                self.ended = "error"
                self.error = str(e)

    def fill_time(self) -> None:
        """What is left of the limit, for the resource fill after the batches."""
        self._bound(self._left(keep=0.0))

    def summary(self) -> Dict[str, Any]:
        return {
            "seed": self.seed,
            "place": self.place,
            "count": self.count,
            "requests": self.requests,
            "drawn": self.drawn,
            "shown": len(self.images),
            "hidden_level": self.hidden_level,
            "hidden_promptless": self.hidden_promptless,
            "ended": self.ended,
            "error": self.error,
        }


def _sentence(text: str) -> str:
    text = str(text).strip()
    return text if text.endswith((".", "!", "?")) else text + "."


def ended_text(part: Part) -> str:
    """How a part that stopped short ended, said whole for the banner (Decided 13)."""
    n = len(part.images)
    found = f"{n} image{'s' if n != 1 else ''} in {part.requests} request{'s' if part.requests != 1 else ''}"
    if part.ended == "limit":
        if not n:
            return (f"Stopped at the {LIMIT_SECONDS:g} s limit with no image found in {part.requests} "
                    f"request{'s' if part.requests != 1 else ''}: few images, if any, match these filters.")
        return (f"Stopped at the {LIMIT_SECONDS:g} s limit with {found}: few images match these filters. "
                f"Scroll down for more.")
    if part.ended == "rate":
        return f"Civitai is limiting requests: {found} were found before it. Press Refresh again in a minute."
    if part.ended == "refused":
        return f"Civitai refused the request: {_sentence(part.error)} {found} were found before it."
    if part.ended == "error":
        return f"Civitai did not answer: {_sentence(part.error)} {found} were found before it."
    return ""
