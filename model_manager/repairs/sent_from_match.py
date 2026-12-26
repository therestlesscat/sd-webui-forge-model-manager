"""
Which Civitai image an older generation was sent from, looked for by its
prompt, its seed and its settings (#108): run once, or again, when the person
asks for it.

A generation made before 0.113.1 names no image: what it was sent from was
not kept. This looks for it among the stored Civitai images uploaded before
the generation was made. What the two have in common is worth points, the
prompt the most, and the image with the most is taken where it has LINE or
more. It is a likeness, not a record, and its window
(javascript/repairs/sent_from_match.mjs) says so before the press. What it
finds is written as a Send's own is; a generation that names an image already
is never touched, nor one recorded since 0.113.1: the page knew then, and
none means none.

How alike two prompts are is the cosine of their words, LoRA tags out, each
weighed by how few of the Civitai prompts have it (TF-IDF): a shared "girl"
says little, a shared name a lot. So those prompts are read twice: first for
how many have each word, then to be compared. The generations' are held, and
Civitai's read past them in parts: the other way round held every Civitai
prompt, 1.4 GB for 289,479 of them.

It is one of the long jobs (jobs.py). It can be cancelled, which writes
nothing, and it waits while a generation of the person's runs.
"""
import bisect
import json
import math
import re
import threading
import time
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, NamedTuple, Optional, Set, Tuple

from ..console import say
from ..forge_host import current_job
from ..jobs import jobs

# Its tab, and where it keeps when it last ran to its end, and how many images it named.
AREA = "generations"
KIND = "sent_from_match"
SEARCHED_KEY = "sent_from_searched"
# What an image and a generation have in common, in points of 100. Weighed on
# 1,656 prompts of one library whose image was known, as it had the same long
# seed, each against the likest images that were not it: the same steps, say,
# in 89% of the right ones and 37% of the others. A sampler or a LoRA in
# common told next to nothing once the prompt had been changed.
PROMPT, SEED, MODEL, VERSION, NEGATIVE, STEPS, SIZE, CFG = 60, 25, 5, 3, 2, 2, 2, 1
# More, where another prompt's generation made this near in time points to the same Civitai prompt.
NEAR, NEAR_SECONDS = 10, 30 * 60
# The points a match has. The same prompt has them alone; the same seed and settings with another prompt do not.
LINE = 55
# The least alike two prompts are that can come to LINE with no seed in common.
LEAST = (LINE - MODEL - VERSION - NEGATIVE - STEPS - SIZE - CFG - NEAR) / PROMPT
# Two negative prompts count as the same where they share this much of the longer one's words.
NEGATIVE_SHARE = 0.75
# A seed up to this is one typed by hand, such as 1 or 12345, which many images have by chance.
SHORT_SEED = 100_000
# Prompts read at a time, and the rest given to the WebUI's other work after each part.
PART, REST_SECONDS = 1000, 0.01
# How often it looks whether the generation it waits for has ended.
LOOK_SECONDS = 0.5
WRITE = 500
_TAG = re.compile(r"<\w+:[^>]+>")
_WORD = re.compile(r'[^\s,.;!?"()\[\]{}:|\uff0c\u3001\u3002]+')
_NUMBER = re.compile(r"[\d.]+")


def words(prompt: Optional[str]) -> set:
    """A prompt's different words, in lower case: no LoRA tag, bracket or weight."""
    return {w for w in _WORD.findall(_TAG.sub(" ", prompt or "").lower()) if not _NUMBER.fullmatch(w)}


def needed(db) -> int:
    """1 while there are generations to look for and Civitai images to look
    through, else 0 - after a run too: more images may be stored since."""
    return int(db.any_generation_naming_no_image())


def searched(db) -> Optional[Dict[str, Any]]:
    """When it last ran to its end, and how many of your images then named one: {at, images}; None if never."""
    try:
        found = json.loads(db.get_info(SEARCHED_KEY) or "null")
        return {"at": str(found["at"]), "images": found.get("images")}
    except (TypeError, KeyError, ValueError):
        return None


class Matcher(object):
    """The generations' prompts, for Civitai's to be read past one by one. `seen` is
    how many of Civitai's `total` prompts have each word."""

    def __init__(self, prompts: Iterable[str], seen: Dict[str, int], total: int):
        # Asked for here, not as the WebUI starts. One of Civitai's prompts shares
        # a word or two with hundreds of the generations': added up for all of them
        # at once, 290,000 took half a minute, and pair by pair a quarter of an hour.
        import numpy
        self._numpy, self._seen, self._most, self._worths = numpy, seen, 1 + total, {}
        held = {text: words(text) for text in dict.fromkeys(prompts)}
        self.texts = [text for text, its in held.items() if its]
        self._place = {text: n for n, text in enumerate(self.texts)}
        self._size = numpy.array([sum(map(self._worth, held[text])) for text in self.texts])
        having: Dict[str, List[int]] = defaultdict(list)
        for n, text in enumerate(self.texts):
            for w in held[text]:
                having[w].append(n)
        self._having = {w: numpy.array(its) for w, its in having.items()}
        # Each prompt's likenesses: (how alike, the Civitai prompt's id).
        self.found: Dict[str, List[Tuple[float, int]]] = defaultdict(list)

    def _worth(self, word: str) -> float:
        """A word's weight, squared: the fewer prompts have it, the more."""
        seen = self._seen.get(word, 0)
        if seen not in self._worths:
            self._worths[seen] = (math.log(self._most / (1 + seen)) + 1) ** 2
        return self._worths[seen]

    def read(self, prompt_id: int, text: Optional[str], seeded: Iterable[str] = ()) -> bool:
        """Compare one of Civitai's prompts: whether any of the generations' is alike.
        Those `seeded`, with the seed of one of its images, are kept however little alike, if a word is shared."""
        numpy, held = self._numpy, words(text)
        common = [w for w in held if w in self._having]
        if not common:
            return False
        size, having = sum(map(self._worth, held)), [self._having[w] for w in common]
        worth = numpy.repeat([self._worth(w) for w in common], [len(its) for its in having])
        alike = numpy.bincount(numpy.concatenate(having), worth, len(self.texts)) / numpy.sqrt(size * self._size)
        kept = {self._place[t] for t in seeded if t in self._place}
        kept.update(numpy.flatnonzero(alike >= LEAST).tolist())
        for n in kept:
            self.found[self.texts[n]].append((float(alike[n]), prompt_id))
        return bool(kept)


_ZONE = re.compile(r"([+-])(\d\d):?(\d\d)$")
_OLDEST = datetime.min.replace(tzinfo=timezone.utc)


def _moment(text: Optional[str], local: bool = False) -> Optional[datetime]:
    """
    A stored date, to the second, in UTC. Civitai's is that already; a
    generation's is this computer's own time (`local`), or has its zone after
    it, where Sync images read one from a file's name. Read in parts: Python
    3.10 refuses a Z, and a zone without its colon.
    """
    text = str(text or "").strip()
    utc = text.endswith("Z")
    text = text.rstrip("Z")
    zone = _ZONE.search(text[19:])
    try:
        moment = datetime.fromisoformat(text[:19])
        if zone:
            offset = timedelta(hours=int(zone[2]), minutes=int(zone[3]))
            return (moment - offset if zone[1] == "+" else moment + offset).replace(tzinfo=timezone.utc)
        if local and not utc:
            return moment.astimezone(timezone.utc)
        return moment.replace(tzinfo=timezone.utc)
    except (ValueError, OverflowError, OSError):
        return None


class Image(NamedTuple):
    """A Civitai image, as images_of_prompts() reads it, its date as a moment."""
    at: datetime
    id: int
    seed: Optional[int]
    steps: Optional[int]
    cfg: Optional[float]
    width: Optional[int]
    height: Optional[int]


class Like(NamedTuple):
    """An image with a chance of being a generation's: its points, and the Civitai prompt it has."""
    points: float
    at: datetime
    image: int
    prompt: int


def dated(images: Dict[int, List[tuple]]) -> Dict[int, List[Image]]:
    """What images_of_prompts() reads, each date as a moment; one with none counts as the oldest."""
    return {prompt_id: [Image(_moment(at) or _OLDEST, *rest) for at, *rest in found] for prompt_id, found in images.items()}


def _same(a: Any, b: Any) -> bool:
    """Whether both say it, and the same."""
    return a is not None and a == b


def _likes(found: List[Tuple[float, int]], images: Dict[int, List[Image]], made: Optional[str],
           own: tuple, seeds: set, of_prompt: set) -> List[Like]:
    """
    The images uploaded before a generation was made, with their points for the
    prompt, the seed and the settings; of them those that can still win. The
    seed is that of any image of the generation, as a batch counts on from the
    one Send set; where none has it, that of another generation with the very
    same prompt: it was made again with another seed.
    """
    until = _moment(made, local=True)
    before = [(alike, prompt_id, image) for alike, prompt_id in found for image in images.get(prompt_id, ())
              if until is None or image.at <= until]
    counted = seeds if any(image.seed in seeds for _, _, image in before) else of_prompt
    steps, cfg, width, height = own
    likes = [Like(PROMPT * alike + SEED * (image.seed in counted) + STEPS * _same(image.steps, steps) + CFG * _same(image.cfg, cfg)
                  + SIZE * (_same(image.width, width) and _same(image.height, height)), image.at, image.id, prompt_id)
             for alike, prompt_id, image in before]
    most = max([like.points for like in likes], default=0)
    return [like for like in likes if like.points >= max(most, LINE) - MODEL - VERSION - NEGATIVE - NEAR]


def _with_the_rest(held: Dict[int, List[Like]], db) -> Dict[int, List[Like]]:
    """Each one's points with those for its checkpoint and its negative prompt, which are read for these few alone."""
    ids = {like.image for likes in held.values() for like in likes}
    own, theirs = db.checkpoints_of_generations(held), db.checkpoints_of_images(ids)
    not_wanted, nor_there = db.negatives_of_generations(held), db.negatives_of_images(ids)

    def rest(generation: int, image: int) -> int:
        a, b = own.get(generation, set()), theirs.get(image, set())
        model = VERSION + MODEL if a & b else MODEL if {model for _, model in a} & {model for _, model in b} - {None} else 0
        a, b = words(not_wanted.get(generation)), words(nor_there.get(image))
        return model + NEGATIVE * bool(a and b and len(a & b) >= NEGATIVE_SHARE * max(len(a), len(b)))

    return {generation: [like._replace(points=like.points + rest(generation, like.image)) for like in likes]
            for generation, likes in held.items()}


def _best(likes: List[Like]) -> Optional[Like]:
    """The one with the most points, the newest of several, where it has LINE."""
    best = max(likes, key=lambda like: (round(like.points, 6), like.at, like.image), default=None)
    return best if best and best.points >= LINE else None


class _Nearby(object):
    """What the generations near a moment point to: each a (moment, its prompt, the Civitai prompt)."""

    def __init__(self, pointed: Iterable[Tuple[datetime, str, int]]):
        self._pointed = sorted(pointed, key=lambda one: one[0])
        self._at = [at for at, _, _ in self._pointed]

    def of(self, at: Optional[datetime], text: str) -> Set[int]:
        """The Civitai prompts those of another prompt than `text` point to."""
        if at is None:
            return set()
        span = timedelta(seconds=NEAR_SECONDS)
        around = self._pointed[bisect.bisect_left(self._at, at - span):bisect.bisect_right(self._at, at + span)]
        return {prompt_id for _, other, prompt_id in around if other != text}


def choose(todo: List[Tuple[int, str, str]], found: Dict[str, List[Tuple[float, int]]],
           images: Dict[int, List[Image]], seeds: Dict[int, set], db) -> Dict[int, int]:
    """
    The image each generation is taken to be sent from: {generation: image},
    the one with the most points where it has LINE. Chosen twice: an image is
    often sent once and its prompt changed from one generation to the next, so
    what those near it in time point to, by their own points, is worth NEAR.
    """
    texts = {generation: text for generation, _, text in todo}
    made = {generation: at for generation, at, _ in todo}
    of_prompt: Dict[str, set] = defaultdict(set)
    for generation, text in texts.items():
        of_prompt[text] |= seeds.get(generation, set())
    settings = db.settings_of_generations([generation for generation, text in texts.items() if text in found])
    held = {generation: _likes(found.get(text, []), images, made[generation], settings.get(generation, (None,) * 4),
                               seeds.get(generation, set()), of_prompt[text]) for generation, text in texts.items() if text in found}
    held = _with_the_rest({generation: likes for generation, likes in held.items() if likes}, db)
    first = {generation: _best(likes) for generation, likes in held.items()}
    prompt_of = {image.id: prompt_id for prompt_id, several in images.items() for image in several}
    # Those that name an image already point to it too: what an earlier run found, or a Send's own.
    named = [(_moment(at, local=True), text, prompt_of[image]) for at, text, image in db.generations_naming_civitai_images() if image in prompt_of]
    nearby = _Nearby([(at, text, prompt_id) for at, text, prompt_id in named if at]
                     + [(at, texts[generation], best.prompt) for generation, best in first.items()
                        for at in [_moment(made[generation], local=True)] if best and at])
    chosen = {}
    for generation, likes in held.items():
        around = nearby.of(_moment(made[generation], local=True), texts[generation])
        best = _best([like._replace(points=like.points + NEAR) if like.prompt in around else like for like in likes])
        if best:
            chosen[generation] = best.image
    return chosen


@dataclass
class SearchProgress:
    """
    What the page is told: "running" - `waiting` while a generation runs -
    with `done` of `total` Civitai images looked through, in each `step` of
    two: for how rare each word is, then to compare; then "done" with how
    many of your older `images` it `named` - and how many were `left_out`,
    having no prompt - "cancelled", or "failed" with why.
    All of them images: what it counts to is what its end speaks of. Before any
    run, progress() says "idle".
    """
    state: str = "running"
    waiting: bool = False
    step: int = 1
    done: int = 0
    total: Optional[int] = None
    images: int = 0
    left_out: int = 0
    named: int = 0
    started: float = field(default_factory=time.time)
    error: Optional[str] = None
    finished: Optional[float] = None

    def end(self, state: str, error: Optional[str] = None) -> None:
        self.state, self.error, self.finished = state, error, time.time()

    def fail(self, message: str) -> None:
        """Finished by an error."""
        self.end("failed", message)

    def to_dict(self) -> Dict[str, Any]:
        found = {"state": self.state, "waiting": self.waiting, "step": self.step, "done": self.done, "total": self.total,
                 "images": self.images, "left_out": self.left_out, "named": self.named, "started": self.started}
        if self.state != "running":
            found.update(error=self.error, finished=self.finished)
        return found


class Search(object):
    """One run of the search. A second press while it runs joins it (jobs.start)."""

    def __init__(self):
        self.progress = SearchProgress()
        self._stop = threading.Event()

    def again(self) -> bool:
        """Never asked: a press while one runs joins it."""
        return False

    def cancel(self) -> None:
        self._stop.set()

    def cancelled(self) -> bool:
        return self._stop.is_set()


def _cancelled(search: Search) -> bool:
    """Whether to stop here, asked before each step: ended so if cancelled,
    and gone on from only once no generation runs."""
    # Python runs one thread at a time: beside this, each step of a generation
    # would wait about 10 ms for its turn, time and again.
    while current_job() and not search.cancelled():
        search.progress.waiting = True
        time.sleep(LOOK_SECONDS)
    search.progress.waiting = False
    if search.cancelled():
        search.progress.end("cancelled")
    return search.cancelled()


def _parts(search: Search, db, step: int):
    """Civitai's prompts, a part at a time, each counted as looked through once
    it has been used; ends early where the search is cancelled."""
    progress, last = search.progress, 0
    progress.step, progress.done = step, 0
    while True:
        part = db.civitai_prompts_after(last, PART)
        if _cancelled(search) or not part:
            return
        yield part
        last = part[-1][0]
        progress.done += sum(count for _, _, count in part)
        time.sleep(REST_SECONDS)


def run(search: Search, db) -> None:
    """The search, on the job's thread. A cancel before it writes leaves everything as it was."""
    progress = search.progress
    older = db.generations_naming_no_image()
    # How many images each has: a batch is one generation, and one match names all of it.
    held = {generation: count for generation, _, _, count in older}
    todo = [(generation, made, text) for generation, made, text, _ in older]
    progress.images = sum(held.values())
    progress.left_out = db.generation_images_left_out()
    progress.total = db.civitai_images_with_prompt()
    seen: Counter = Counter()
    prompts = 0
    for part in _parts(search, db, 1):
        for _, text, _ in part:
            seen.update(words(text))
        prompts += len(part)
    if search.cancelled():
        return
    seeds = {generation: {seed for seed in several if seed > SHORT_SEED} for generation, several in db.seeds_of_generations(held).items()}
    by_seed: Dict[int, set] = defaultdict(set)
    for generation, _, text in todo:
        for seed in seeds.get(generation, ()):
            by_seed[seed].add(text)
    matcher, images = Matcher((text for _, _, text in todo), seen, prompts), {}
    del seen
    for part in _parts(search, db, 2):
        # Their images at once: a prompt no image has any more is deleted, and
        # its number can be another's by the end.
        theirs = db.images_of_prompts([prompt_id for prompt_id, _, _ in part])
        for prompt_id, text, _ in part:
            several = theirs.get(prompt_id, [])
            if matcher.read(prompt_id, text, {t for _, _, seed, *_ in several for t in by_seed.get(seed, ())}):
                images.update(dated({prompt_id: several}))
    if search.cancelled():
        return
    named = [(image, generation) for generation, image in choose(todo, matcher.found, images, seeds, db).items()]
    if _cancelled(search):
        return
    for start in range(0, len(named), WRITE):
        progress.named += sum(held[generation] for generation in db.name_sent_images(named[start:start + WRITE]))
    db.set_info(SEARCHED_KEY, json.dumps({"at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "images": progress.named}))
    say(f"The images older generations were sent from: looked through {progress.done} Civitai images; "
        f"{progress.named} of your {progress.images} older images now name one")
    progress.end("done")


def progress() -> Dict[str, Any]:
    """Where the latest run is, for the page."""
    found = jobs.progress(KIND)
    return found.to_dict() if found else {"state": "idle"}


def start(db) -> Dict[str, Any]:
    """Start the search, or join the run under way: its progress."""
    jobs.start(KIND, Search, lambda search: run(search, db))
    return progress()


def cancel() -> Dict[str, Any]:
    """Ask the run under way to stop: its progress, which says so once it has."""
    jobs.cancel(KIND)
    return progress()


def state(db) -> Dict[str, Any]:
    """What the window opens on: whether there is anything to look for, when it
    last ran, and the latest run - read first: one that has ended has written
    the other two."""
    run_now = progress()
    return {"needed": bool(needed(db)), "searched": searched(db), "search": run_now}


def register(app, common) -> None:
    """Its three routes, under the Generations tab's switch: `common` is the
    API's (gate, failed), handed in - the repairs import nothing of the API."""
    from fastapi.responses import JSONResponse
    from ..db import get_models_db

    @app.get("/model-manager/repairs/sent-from-match")
    @common.gate(AREA)
    def get_sent_from_match():
        """Whether there is anything to look for, and the latest run's progress."""
        try:
            return JSONResponse({"success": True, **state(get_models_db())})
        except Exception as e:
            return common.failed(e, "Reading where the search for sent images is")

    @app.post("/model-manager/repairs/sent-from-match/start")
    @common.gate(AREA)
    def start_sent_from_match():
        """Find and update pressed: started, or joined if it runs."""
        try:
            db = get_models_db()
            start(db)
            return JSONResponse({"success": True, **state(db)})
        except Exception as e:
            return common.failed(e, "Starting the search for sent images")

    @app.post("/model-manager/repairs/sent-from-match/cancel")
    @common.gate(AREA)
    def cancel_sent_from_match():
        """Cancel pressed: the run under way is asked to stop, which it does within a part."""
        try:
            cancel()
            return JSONResponse({"success": True, **state(get_models_db())})
        except Exception as e:
            return common.failed(e, "Cancelling the search for sent images")
