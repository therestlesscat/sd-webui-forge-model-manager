"""
The Civitai Images tab's reads (#209, #283): the Civitai images stored for the
models in the library, in an order a seed picks - every image, a search's,
and grouped one or two deep.

Each image is shown once, under the lowest version id the library has a file
of among the galleries that show it (`image_galleries`, v42). Each gets a
score from the seed and its own id, and the tab shows them by score: the same
seed, the same order; another seed, another. The score mixes the seed in
(XOR, spelt `(a | b) - (a & b)`, as SQLite has no XOR) before the multiply:
added instead, every seed gave the same cycle, started at another place.

A page is picked by its keys first, then only its records are read
(model_manager/db/AGENTS.md, "Choose the page, then look up its details").
"""
import json
import sqlite3
import time
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, Iterable, Iterator, List, Optional, Sequence, Set, Tuple

from ..civitai.prompt_filter import with_resolved
from ..console import say_failure
from ..gallery import ALL, nsfw_kept_sql
from ..nsfw import LEVEL_PICKS, SFW_MAX, level_pick_sql
from .images_ops import IMAGE_PROMPTS
from .prompt_table import like_pattern
from .query import commercial_use_sql

# The multiplier, a large odd number, and the 32 bits the score is kept to.
_MIX = 2654435761
_SPAN = 4294967296

# A size as a group's key: width, the sign, height.
SIZE_SIGN = "×"
# The type is what the version's file is (file_identity), Civitai's for a file
# no sync has read (model_manager/AGENTS.md, "Civitai's labels are the uploader's").
_FILE_TYPE = ("(SELECT f.file_type FROM files f WHERE f.version_id = v.id AND f.file_type IS NOT NULL"
              " ORDER BY f.file_path LIMIT 1)")
# What a grouping groups by: its key, what a group is called, and the tables
# the two read (_joins). A prompt group is named by its text and a LoRA group
# by its LoRAs, which the endpoint reads for the groups it shows rather than
# for every group.
GROUPINGS: Dict[str, Tuple[str, str, Tuple[str, ...]]] = {
    "model": ("v.model_id", "COALESCE(m.name, '')", ("models",)),
    "base_model": ("COALESCE(v.base_model, '')", "COALESCE(v.base_model, '')", ("versions",)),
    "type": (f"COALESCE({_FILE_TYPE}, m.type, '')", f"COALESCE({_FILE_TYPE}, m.type, '')", ("models",)),
    "size": (f"COALESCE(i.width || '{SIZE_SIGN}' || i.height, '')", f"COALESCE(i.width || '{SIZE_SIGN}' || i.height, '')",
             ("images",)),
    "prompt": ("COALESCE(ip.grouped_as, 0)", "''", ("prompts",)),
    "loras": ("COALESCE(combo.k, '')", "''", ("combo",)),
    # Your local date: Civitai's times are UTC (#283, question 11).
    "day": ("COALESCE(date(i.created_at, 'localtime'), '')", "COALESCE(date(i.created_at, 'localtime'), '')", ("images",)),
}
# Groupings whose key is a number in a request.
NUMBER_KEYS = ("model", "prompt")
# What the Type filter reads (#444): Group by Type's key, worked out once per version.
TYPE_RULE = f"COALESCE({_FILE_TYPE}, m.type, '')"
# What an image is, for the Images and videos filter: images.media_type's values.
MEDIA = ("image", "video")

# Each image once, of a version the library has a file of, with its level -
# the most explicit its rows are stamped, where they differ. Read from the
# index by image (idx_image_galleries_image), which holds the version and level.
_PICKED = """
    WITH lib AS (SELECT DISTINCT version_id FROM files WHERE version_id IS NOT NULL),
    picked AS (SELECT g.image_id AS id, MIN(g.version_id) AS version_id, MAX(g.effective_nsfw_level) AS level
               FROM image_galleries g INDEXED BY idx_image_galleries_image
               JOIN lib ON lib.version_id = g.version_id GROUP BY g.image_id)"""
# Each image's LoRAs, as the LoRA grouping's key: their version ids, sorted,
# once each - made once and joined, as the Generations tab's combination is.
_COMBO = """,
    combo AS (SELECT image_id, group_concat(version_id, ',') AS k FROM (
        SELECT DISTINCT image_id, version_id FROM image_resources INDEXED BY idx_image_resources_image
        WHERE role = 'lora' AND version_id IS NOT NULL ORDER BY image_id, version_id) GROUP BY image_id)"""
# What an image is joined to, by the table's name, in the order joined.
_JOIN = {
    "versions": "JOIN versions v ON v.id = p.version_id",
    "models": "LEFT JOIN models m ON m.id = v.model_id",
    "images": "JOIN images i ON i.id = p.id",
    "prompts": "LEFT JOIN image_prompts ip INDEXED BY idx_image_prompts_lookup ON ip.id = i.prompt_id",
    "combo": "LEFT JOIN combo ON combo.image_id = p.id",
}
# What a join reads of another.
_JOIN_READS = {"models": "versions", "prompts": "images"}
# Explicit, as everywhere: an image no rule has judged reads as not safe.
_EXPLICIT = f"(NOT COALESCE(p.level <= {SFW_MAX}, 0))"
_SCORE = f"((((p.id | :seed) - (p.id & :seed)) * {_MIX}) % {_SPAN})"
# Hidden by you (#440): the images you hid, as a list - a person hides tens
# or hundreds - read through the partial index on the hidden rows, which only
# this form uses (the literal 1, no per-row EXISTS). Never the NSFW switch's
# hiding (_EXPLICIT).
_MINE_HIDDEN = "(p.id IN (SELECT image_id FROM image_ratings WHERE hidden = 1))"
# A level's images, read once a request (level()): this connection's alone.
_LEVEL_TABLE = "mm_gallery_level"

# The name of an image's checkpoint (#444): its first checkpoint row by
# position, None where it names none or that row has no name. Looked up per
# image: worked out once for every image and joined, it was slower - 715 ms as
# a window, 1,205 as a join on the first position, against 415 at 357,086 images.
_CHECKPOINT_NAME = ("(SELECT NULLIF(r.name, '') FROM image_resources r WHERE r.image_id = p.id "
                    "AND r.role = 'checkpoint' ORDER BY r.position LIMIT 1)")
SHUFFLED = "shuffled"
# The orders (#444, #360): what fills a level's sort key `s`, the tables it
# reads (_joins), and how the level's images follow it - the image id after,
# in the same direction, so no two images tie and a page never takes another's
# place. Shuffled is the seed's score, as the tab always was; a checkpoint's
# name is in letter order, case ignored, an image naming none last.
ORDERS: Dict[str, Tuple[str, Tuple[str, ...], str]] = {
    SHUFFLED: (_SCORE, (), "p.s, p.id"),
    "newest": ("i.created_at", ("images",), "p.s DESC, p.id DESC"),
    "oldest": ("i.created_at", ("images",), "p.s, p.id"),
    "checkpoint": (_CHECKPOINT_NAME, (), "p.s IS NULL, p.s COLLATE NOCASE, p.id"),
    "id": ("p.id", (), "p.s DESC, p.id DESC"),
}


def _order_by(order: str, s: str = "p.s", image: str = "p.id") -> str:
    """An order's ORDER BY over a level's sort key and image id, as named where it is read."""
    return ORDERS[order][2].replace("p.s", s).replace("p.id", image)


def _joins(source: str, needs: Iterable[str]) -> str:
    """
    The FROM of `source` (its images, as `p`) with the tables `needs` names,
    and no other: every image of a level is looked up in each one joined.
    Joined whether read or not, a level of 305,606 images with no search took
    about 400 ms to fill, and 139 with the one join it reads (#434).
    """
    wanted = set(needs)
    wanted |= {_JOIN_READS[name] for name in wanted if name in _JOIN_READS}
    return f"FROM {source} p " + " ".join(join for name, join in _JOIN.items() if name in wanted)


def score(image_id: int, seed: int) -> int:
    """An image's score, as the SQL works it out: for tests, and nothing else."""
    return (((image_id | seed) - (image_id & seed)) * _MIX) % _SPAN


def day_range(day: str) -> Tuple[str, str]:
    """A local date as the UTC times it covers, in Civitai's spelling: from, and before."""
    start = datetime.strptime(day, "%Y-%m-%d")

    def utc(moment: datetime) -> str:
        return datetime.fromtimestamp(time.mktime(moment.timetuple()), timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")

    return utc(start), utc(start + timedelta(days=1))


@dataclass
class Scope:
    """
    The images a level holds: the NSFW switch's mode (gallery.nsfw_mode), a
    search's words, the groups opened above it, each (grouping, key), and the
    images, versions and models a search names (#336) - an empty list naming
    none - and the samplers and schedule types, as images write them (#509):
    None names none, an empty one is a name no image gives. `levels` and `mine_hidden` are the level filter's picks (#440):
    given - a list, empty where only Hidden is picked - they decide what is
    shown in place of the mode. The Filters menu's picks (#444), each a list
    of which any lets an image through, an empty one no filter - by the
    image's gallery model: `base_models` (Group by Base model's key),
    `commercial` (query.commercial_use_sql's values), `types` (TYPE_RULE's)
    and `media` (MEDIA's); and `model_ids`, the models picked in the menu's
    typed box (#444). `order` is the Order menu's (ORDERS): what the level's
    images, and its groups, follow.
    """
    nsfw: Any = ALL
    words: List[str] = field(default_factory=list)
    opened: List[Tuple[str, Any]] = field(default_factory=list)
    images: List[int] = field(default_factory=list)
    versions: List[int] = field(default_factory=list)
    models: List[int] = field(default_factory=list)
    samplers: Optional[Tuple[str, ...]] = None
    schedulers: Optional[Tuple[str, ...]] = None
    levels: Optional[List[int]] = None
    mine_hidden: bool = False
    base_models: List[str] = field(default_factory=list)
    commercial: List[str] = field(default_factory=list)
    types: List[str] = field(default_factory=list)
    media: List[str] = field(default_factory=list)
    model_ids: List[int] = field(default_factory=list)
    order: str = SHUFFLED

    def filters(self) -> Tuple[Any, ...]:
        """The Filters menu's picks, as a kept group list's key holds them (api/gallery.ordered_groups)."""
        return tuple(tuple(sorted(picks)) for picks in (self.base_models, self.commercial, self.types, self.media,
                                                         self.model_ids))


# The images whose resources name one of a list's versions, or models, or
# that one of those versions' galleries shows (#336). A list is one JSON
# value: the older SQLite takes 999 values a statement.
_BY_VERSIONS = """(p.id IN (SELECT image_id FROM image_resources WHERE version_id IN (SELECT value FROM json_each(:versions)))
    OR p.id IN (SELECT image_id FROM image_galleries WHERE version_id IN (SELECT value FROM json_each(:versions))))"""
_BY_MODELS = """(p.id IN (SELECT image_id FROM image_resources WHERE model_id IN (SELECT value FROM json_each(:models)))
    OR p.id IN (SELECT image_id FROM image_galleries WHERE version_id IN
        (SELECT id FROM versions WHERE model_id IN (SELECT value FROM json_each(:models)))))"""


def _scope_sql(scope: Scope, hide: bool) -> Tuple[str, List[str], Dict[str, Any], Set[str]]:
    """A scope as SQL: the CTEs after `picked`, the conditions, their values, and
    the tables the conditions read (_joins)."""
    ctes, where, args = "", [], {}
    needs: Set[str] = set()
    scans, found = IMAGE_PROMPTS.scans([f":w{n}" for n in range(len(scope.words))])
    ctes += "".join(",\n    " + scan for scan in scans)
    for n, word in enumerate(scope.words):
        needs.add("images")
        args[f"w{n}"] = like_pattern(word)
        where.append(f"(i.prompt_id IN {found[n]} OR i.negative_id IN {found[n]})")
    if scope.images:
        where.append("p.id IN (SELECT value FROM json_each(:images))")
        args["images"] = json.dumps(scope.images)
    if scope.versions:
        where.append(_BY_VERSIONS)
        args["versions"] = json.dumps(scope.versions)
    if scope.models:
        where.append(_BY_MODELS)
        args["models"] = json.dumps(scope.models)
    if scope.samplers is not None:
        where.append("p.id IN (SELECT image_id FROM image_params WHERE sampler IN (SELECT value FROM json_each(:samplers)))")
        args["samplers"] = json.dumps(scope.samplers)
    if scope.schedulers is not None:
        where.append("p.id IN (SELECT image_id FROM image_params WHERE schedule_type IN (SELECT value FROM json_each(:schedulers)) "
                     "OR scheduler IN (SELECT value FROM json_each(:schedulers)))")
        args["schedulers"] = json.dumps(scope.schedulers)
    # The Filters menu's (#444): each by the image's gallery model, its versions
    # named first, as an opened Base model group is - joined to every image,
    # the commercial use took 493 ms against 175 at 357,086 images.
    if scope.base_models:
        where.append("p.version_id IN (SELECT id FROM versions WHERE COALESCE(base_model, '') IN "
                     "(SELECT value FROM json_each(:base_models)))")
        args["base_models"] = json.dumps(sorted(set(scope.base_models)))
    if scope.commercial:
        def bind(value: str) -> str:
            name = f"cu{len([k for k in args if k.startswith('cu')])}"
            args[name] = value
            return f":{name}"
        rule = commercial_use_sql("m.allow_commercial_use", sorted(set(scope.commercial)), bind)
        where.append(f"p.version_id IN (SELECT v.id FROM versions v LEFT JOIN models m ON m.id = v.model_id "
                     f"WHERE {rule})")
    if scope.types:
        where.append(f"p.version_id IN (SELECT v.id FROM versions v LEFT JOIN models m ON m.id = v.model_id "
                     f"WHERE {TYPE_RULE} IN (SELECT value FROM json_each(:types)))")
        args["types"] = json.dumps(sorted(set(scope.types)))
    if scope.model_ids:
        # The models picked by name: an image's gallery model, its versions named first.
        where.append("p.version_id IN (SELECT id FROM versions WHERE model_id IN "
                     "(SELECT value FROM json_each(:model_ids)))")
        args["model_ids"] = json.dumps(sorted(set(int(model_id) for model_id in scope.model_ids)))
    if scope.media:
        needs.add("images")
        where.append("i.media_type IN (SELECT value FROM json_each(:media))")
        args["media"] = json.dumps(sorted(set(scope.media)))
    for n, (grouping, key) in enumerate(scope.opened):
        name = f"o{n}"
        args[name] = key
        if grouping == "model":
            # Its versions named first, so its images are found without
            # joining every image to its version.
            where.append(f"p.version_id IN (SELECT id FROM versions WHERE model_id = :{name})")
            continue
        elif grouping == "base_model":
            where.append(f"p.version_id IN (SELECT id FROM versions WHERE COALESCE(base_model, '') = :{name})")
            continue
        elif grouping == "size" and SIZE_SIGN in str(key):
            needs.add("images")
            width, height = str(key).split(SIZE_SIGN, 1)
            where.append(f"i.width = :{name}w AND i.height = :{name}h")
            args[f"{name}w"], args[f"{name}h"] = _number(width), _number(height)
            continue
        elif grouping == "prompt":
            # The prompts are named by the images' own rows: no join to them.
            needs.add("images")
            where.append(f"(i.prompt_id IN (SELECT id FROM image_prompts WHERE grouped_as = :{name})"
                         + (" OR i.prompt_id IS NULL)" if not key else ")"))
            continue
        elif grouping == "day" and key:
            needs.add("images")
            try:
                args[f"{name}lo"], args[f"{name}hi"] = day_range(str(key))
            except ValueError:
                where.append("0")
                continue
            where.append(f"i.created_at >= :{name}lo AND i.created_at < :{name}hi")
            continue
        needs.update(GROUPINGS[grouping][2])
        where.append(f"{GROUPINGS[grouping][0]} = :{name}")
    if hide:
        where.append(f"NOT {_EXPLICIT}")
    return ctes, where, args, needs


def _number(text: str) -> Any:
    try:
        return int(text)
    except ValueError:
        return text


class GalleryOps:
    """The Civitai Images tab's reads. Writes nothing: the seed is schema_info's (database.py)."""

    def __init__(self, cursor: Callable):
        self._cursor = cursor

    def _level(self, scope: Scope, hide: bool) -> Tuple[str, str, Dict[str, Any]]:
        """The CTEs, the FROM with its joins, and the values, of a scope's images:
        always of a version that has its row, whatever else is read."""
        ctes, where, args, needs = _scope_sql(scope, hide)
        needs |= set(ORDERS[scope.order][1])
        head = _PICKED + (_COMBO if "combo" in needs else "") + ctes
        return head, f"{_joins('picked', needs | {'versions'})} WHERE {' AND '.join(where) or '1'}", args

    @contextmanager
    def level(self, seed: int, scope: Scope) -> Iterator["_Level"]:
        """
        A level of the Civitai Images tab, read once: its images - the
        search's, inside the groups opened, the NSFW switch aside - each with
        its version, level and sort key - the seed's score, or the order's
        (ORDERS) - into a temporary table in memory, which
        its counts, a page and its groups are then read from. Searched, each
        request read every prompt's text twice, for the counts and for the
        page: 1.16 s a request for one word at 117,142 images, 0.57 s through
        the table, and 206 ms against 118 with no search (#283). It has no
        index: one in the tab's order took 96 ms to make at 305,606 images and
        was read once, where SQLite finds a part's best without it in 11 ms
        (#434). The table is this connection's alone, so two requests at once
        have one each; it is dropped on the way out, and one a failed drop
        left is dropped first, as the Generations tab's Single pass does
        (#259).
        """
        head, body, args = self._level(scope, hide=False)
        args["seed"] = int(seed)
        with self._cursor() as cursor:
            # SQLite keeps 2 MB of temporary data in memory and writes the rest
            # to a file: the table is a few MB at 117,142 images.
            cursor.execute("PRAGMA temp_store = MEMORY")
            try:
                cursor.execute(f"DROP TABLE IF EXISTS temp.{_LEVEL_TABLE}")
                # With the level filter on (#440), each image's pick, worked out
                # once: read three times a request, it cost a part 100 to 130 ms.
                pick = f", {level_pick_sql('p.level')} AS pick" if scope.levels is not None else ""
                cursor.execute(f"CREATE TEMP TABLE {_LEVEL_TABLE} AS {head} SELECT p.id AS id, "
                               f"p.version_id AS version_id, p.level AS level, {ORDERS[scope.order][0]} AS s, "
                               f"{_MINE_HIDDEN} AS mine_hidden{pick} {body}", args)
                yield _Level(cursor, scope)
            finally:
                try:
                    cursor.execute(f"DROP TABLE IF EXISTS temp.{_LEVEL_TABLE}")
                    # Back to SQLite's own: a change of it also deletes every
                    # temporary table, a second way the table goes.
                    cursor.execute("PRAGMA temp_store = DEFAULT")
                except sqlite3.Error:
                    say_failure("Civitai Images: a level's table was not dropped; the next request drops it")

    def filter_lists(self) -> Dict[str, List[str]]:
        """
        What the Filters menu lists (#444): the base models and the types of the
        versions the library has a file of - each as Group by groups by it,
        "" for none - in name order. Asked when the menu first opens.
        """
        lib = "SELECT DISTINCT version_id FROM files WHERE version_id IS NOT NULL"
        with self._cursor() as cursor:
            cursor.execute(f"SELECT DISTINCT COALESCE(base_model, '') FROM versions WHERE id IN ({lib})")
            base_models = sorted((row[0] for row in cursor.fetchall()), key=lambda name: (name.lower(), name))
            cursor.execute(f"SELECT DISTINCT {TYPE_RULE} FROM versions v LEFT JOIN models m ON m.id = v.model_id "
                           f"WHERE v.id IN ({lib})")
            types = sorted((row[0] for row in cursor.fetchall()), key=lambda name: (name.lower(), name))
        return {"base_models": base_models, "types": types}

    def models_named(self, text: str, limit: int = 50) -> List[Dict[str, Any]]:
        """
        The Filters menu's typed box (#444): the models the library has a file
        of whose name holds `text` - the case of ASCII letters ignored, as
        typed, `%` and `_` meaning themselves - by name, at most `limit`;
        every model, by name, where nothing is typed.
        """
        lib = "SELECT DISTINCT version_id FROM files WHERE version_id IS NOT NULL"
        named, args = "", []
        if str(text or "").strip():
            named = " AND m.name LIKE ? ESCAPE '\\'"
            args.append(like_pattern(str(text).strip()))
        with self._cursor() as cursor:
            cursor.execute(f"SELECT DISTINCT m.id, m.name FROM versions v JOIN models m ON m.id = v.model_id "
                           f"WHERE v.id IN ({lib}){named} ORDER BY m.name COLLATE NOCASE, m.id LIMIT ?",
                           (*args, int(limit)))
            return [{"id": row[0], "name": row[1] or ""} for row in cursor.fetchall()]

    def searched_versions(self, scope: Scope) -> List[Dict[str, Any]]:
        """
        The versions a search names (#502) that the library has a file of, as
        the tab shows no image of any other: those of `version:`, and every
        one of `model:`'s models; with both keys, the versions of either.
        None where it names images by id: more of a gallery are not those.
        Each with its cursor and when its images were last asked for, which
        is their order, never asked first (SQLite puts NULL before any date)
        - so what a press did not reach is what the next one starts with.
        """
        if scope.images or not (scope.versions or scope.models):
            return []
        with self._cursor() as cursor:
            cursor.execute(
                """SELECT v.id, v.next_images_cursor, v.images_sync_last_date FROM versions v
                   WHERE (v.id IN (SELECT value FROM json_each(?)) OR v.model_id IN (SELECT value FROM json_each(?)))
                     AND EXISTS (SELECT 1 FROM files f WHERE f.version_id = v.id)
                   ORDER BY v.images_sync_last_date, v.id""",
                (json.dumps(scope.versions), json.dumps(scope.models)))
            return [{"id": row[0], "next_images_cursor": row[1], "images_sync_last_date": row[2]}
                    for row in cursor.fetchall()]

    def prompt_names(self, keys: Sequence[int]) -> Dict[int, str]:
        """Prompt groups' names: each group's text, with its spacing tidied."""
        with self._cursor() as cursor:
            texts = IMAGE_PROMPTS.texts(cursor, sorted({int(k) for k in keys if k}))
        return {k: " ".join(str(t).split()) for k, t in texts.items()}

    def images(self, keys: Sequence[Tuple[int, int]]) -> List[Dict[str, Any]]:
        """
        The images named by (image id, version id), in that order, each with
        what the tab shows of it: the stored Civitai record, and its model's
        and version's names and base model.
        """
        if not keys:
            return []
        values = ", ".join("(?, ?)" for _ in keys)
        flat = [part for pair in keys for part in pair]
        with self._cursor() as cursor:
            cursor.execute(
                f"""WITH k(image_id, version_id) AS (VALUES {values})
                    SELECT k.image_id, k.version_id, r.url, i.width, i.height, i.created_at, r.data,
                           v.model_id, v.version_name, v.base_model, m.name AS model_name, m.type AS model_type
                    FROM k JOIN image_records r ON r.image_id = k.image_id JOIN images i ON i.id = k.image_id
                    JOIN versions v ON v.id = k.version_id LEFT JOIN models m ON m.id = v.model_id""", flat)
            rows = {(row[0], row[1]): row for row in cursor.fetchall()}
        found = []
        for image_id, version_id in keys:
            row = rows.get((image_id, version_id))
            if row is None:
                continue
            try:
                image = with_resolved(json.loads(row[6] or "{}"))
            except ValueError:
                image = {}
            if not isinstance(image, dict):
                image = {}
            image.update({"id": row[0], "url": image.get("url") or row[2],
                          "width": image.get("width") or row[3], "height": image.get("height") or row[4],
                          "createdAt": image.get("createdAt") or row[5]})
            found.append({"image": image, "version_id": row[1], "model_id": row[7], "version_name": row[8],
                          "base_model": row[9], "model_name": row[10], "model_type": row[11]})
        return found

    def signature(self, order: str = SHUFFLED) -> Tuple[Any, ...]:
        """
        What changes when the Civitai Images tab's images or groups might:
        images stored, removed or judged again, their prompts or LoRAs
        changed, files coming or going, an image rated or hidden. A kept group list is worked out again
        when it changes. Under an order whose key is read from the images -
        their checkpoints' names, their dates - those too (#444): a store
        that renamed a checkpoint changed no count, and the groups kept
        placed by the old name. Added sums, not every value: a rename keeping
        the name's length and first letter goes unseen. 231 ms for the
        checkpoint rows and 75 for the dates, at 358,088 images.
        """
        with self._cursor() as cursor:
            cursor.execute("SELECT COUNT(*), TOTAL(image_id), TOTAL(effective_nsfw_level) FROM image_galleries")
            galleries = tuple(cursor.fetchone())
            cursor.execute("SELECT COUNT(*), TOTAL(prompt_id), TOTAL(negative_id) FROM images")
            images = tuple(cursor.fetchone())
            cursor.execute("SELECT COUNT(*), TOTAL(version_id) FROM image_resources INDEXED BY "
                           "idx_image_resources_image WHERE role = 'lora'")
            loras = tuple(cursor.fetchone())
            cursor.execute("SELECT COUNT(*), COUNT(DISTINCT version_id) FROM files WHERE version_id IS NOT NULL")
            files = tuple(cursor.fetchone())
            # Your ratings and Hidden (#361, #440): a Hide stamps nothing, and
            # a rating equal to the stamp changes no gallery row.
            cursor.execute("SELECT COUNT(*), TOTAL(hidden), TOTAL(image_id * hidden),"
                           " TOTAL(image_id * COALESCE(user_nsfw_level, 0)), MAX(updated_at) FROM image_ratings")
            marks = tuple(cursor.fetchone())
            keys: Tuple[Any, ...] = ()
            if order == "checkpoint":
                cursor.execute("SELECT COUNT(*), TOTAL(length(name)), TOTAL(unicode(name)), TOTAL(position) "
                               "FROM image_resources INDEXED BY idx_image_resources_image WHERE role = 'checkpoint'")
                keys = tuple(cursor.fetchone())
            elif order in ("newest", "oldest"):
                cursor.execute("SELECT TOTAL(strftime('%s', created_at)) FROM images INDEXED BY idx_images_created")
                keys = tuple(cursor.fetchone())
        return galleries + images + loras + files + marks + keys


class _Level:
    """A level read into its table (GalleryOps.level): its counts, a page, its groups."""

    def __init__(self, cursor, scope: Scope):
        self._cursor = cursor
        self.order = scope.order
        self.picked = scope.levels is not None
        # What is shown, as SQL over the level's table: never an image you
        # hid (#440), and of the rest what the NSFW switch lets through - or,
        # with the level filter on, the levels picked, and every image you
        # hid where Hidden is picked.
        if self.picked:
            levels = ", ".join(str(int(level)) for level in scope.levels) or "NULL"
            self._shown = (f"((NOT p.mine_hidden AND p.pick IN ({levels}))"
                           f" OR (p.mine_hidden AND {int(bool(scope.mine_hidden))}))")
        else:
            self._shown = f"(NOT p.mine_hidden AND {nsfw_kept_sql(scope.nsfw, f'(NOT {_EXPLICIT})')})"

    def counts(self) -> Dict[str, int]:
        """
        Every image the level holds - the NSFW switch aside, your hidden ones
        too - how many of those not hidden are explicit, and how many you hid
        (#440): "stored" counts them, and the banner says them once. With the
        level filter on, also how many are shown, and how many of those not
        hidden each pick holds (`levels`, by its level): each pick's own
        number, which holds when it is pressed.
        """
        # With the level filter on, what it shows and each pick's number in
        # the same pass; under a mode, the statement as before it.
        per_pick = (f", TOTAL({self._shown})"
                    + "".join(f", TOTAL((NOT p.mine_hidden) AND p.pick = {pick})" for pick in LEVEL_PICKS)
                    if self.picked else "")
        self._cursor.execute(f"SELECT COUNT(*), TOTAL((NOT p.mine_hidden) AND {_EXPLICIT}), TOTAL(p.mine_hidden)"
                             f"{per_pick} FROM temp.{_LEVEL_TABLE} p")
        total, explicit, mine, *rest = self._cursor.fetchone()
        shown, each = (rest[0], rest[1:]) if self.picked else (None, [])
        counts = {"total": int(total or 0), "nsfw": int(explicit or 0), "hidden_mine": int(mine or 0)}
        if self.picked:
            counts["shown"] = int(shown or 0)
            counts["levels"] = {pick: int(n) for pick, n in zip(LEVEL_PICKS, each) if n}
        return counts

    def image_keys(self, offset: int, limit: int) -> List[Tuple[int, int]]:
        """
        A page of the level's images by its sort key, as (image id, version
        id), in order. Ties broken by the image id: an order that cannot tie.
        """
        self._cursor.execute(f"SELECT p.id, p.version_id FROM temp.{_LEVEL_TABLE} p WHERE {self._shown} "
                             f"ORDER BY {_order_by(self.order)} LIMIT ? OFFSET ?", (int(limit), int(offset)))
        return [(row[0], row[1]) for row in self._cursor.fetchall()]

    def shown_among(self, image_ids: Iterable[int]) -> List[Tuple[int, int]]:
        """Which of `image_ids` the level shows, as image_keys() gives a page: those just fetched (#502)."""
        self._cursor.execute(f"SELECT p.id, p.version_id FROM temp.{_LEVEL_TABLE} p WHERE {self._shown} "
                             f"AND p.id IN (SELECT value FROM json_each(?)) ORDER BY {_order_by(self.order)}",
                             (json.dumps(sorted(image_ids)),))
        return [(row[0], row[1]) for row in self._cursor.fetchall()]

    def find(self, image_id: int) -> Optional[Tuple[Tuple[int, int], bool]]:
        """
        One image's (image id, version id), if the level holds it, and
        whether it is shown - not hidden by you, and let through by the NSFW
        switch: a rated or hidden tile's.
        """
        self._cursor.execute(f"SELECT p.id, p.version_id, {self._shown} FROM temp.{_LEVEL_TABLE} p WHERE p.id = ?",
                             (int(image_id),))
        row = self._cursor.fetchone()
        return ((row[0], row[1]), bool(row[2])) if row else None

    def groups(self, grouping: str, previews: int = 4) -> List[Dict[str, Any]]:
        """
        Every group of a grouping within the level: its key, its name, how many
        images it has and how many are explicit, and its first `previews` shown
        images by the level's sort key - an image you hid in none of them
        (#440). A group whose every image is hidden - by the NSFW switch, its
        explicit ones or in NSFW mode its safe ones, or by you - is left out.
        Shuffled, the groups' own order is the caller's (one from the seed and
        the group): placed by their lowest-scoring image, the biggest groups
        came first for almost every seed (#209). Under any other order they
        come placed by their first image under it (#444): Newest first, the
        group holding the newest image first.
        """
        key, label, needs = GROUPINGS[grouping]
        # The LoRA combination is worked out only for the grouping that reads it.
        combo_cte = _COMBO.lstrip(",\n ") + "," if "combo" in needs else ""
        # What the level filter shows of each group (#440): only with it on.
        n_shown = ",\n                               TOTAL(shown) OVER (PARTITION BY k) AS n_shown" if self.picked else ""
        sql = f"""WITH {combo_cte}
            scored AS (SELECT p.id, p.version_id, {key} AS k, {label} AS name, p.s AS s,
                              p.mine_hidden AS mine, {_EXPLICIT} AS explicit, ({self._shown}) AS shown
                       {_joins(f"temp.{_LEVEL_TABLE}", needs)}),
            counted AS (SELECT *, TOTAL(NOT mine) OVER (PARTITION BY k) AS n_all,
                               TOTAL((NOT mine) AND explicit) OVER (PARTITION BY k) AS n_explicit{n_shown}
                        FROM scored),
            ranked AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY k ORDER BY {_order_by(self.order, "s", "id")}) AS rn
                       FROM counted WHERE shown)
            SELECT k, name, id, version_id, rn, n_all, n_explicit{", n_shown" if self.picked else ", NULL"} FROM ranked
            {self._group_order()}"""
        found: Dict[Any, Dict[str, Any]] = {}
        # In the order the rows come: under an order, each group's first image's.
        self._cursor.execute(sql, (int(previews),))
        for k, name, image_id, version_id, _, n_all, n_explicit, n_shown in self._cursor.fetchall():
            entry = found.setdefault(k, {"key": k, "name": name or "", "count": int(n_all),
                                         "nsfw": int(n_explicit), "shown": int(n_shown or 0), "previews": []})
            entry["previews"].append((image_id, version_id))
        return list(found.values())

    def _group_order(self) -> str:
        """The groups' rows: by group, shuffled, for the caller to place; else each group placed by its first image."""
        if self.order == SHUFFLED:
            return "WHERE rn <= ? ORDER BY k, rn"
        return (f"r JOIN (SELECT k AS fk, s AS fs, id AS fid FROM ranked WHERE rn = 1) f ON f.fk IS r.k "
                f"WHERE rn <= ? ORDER BY {_order_by(self.order, 'fs', 'fid')}, rn")
