"""
Turning a filter bar into one SQL query.

The Model Manager grid asks a lot at once: a text search, a type, a base
model, NSFW levels, licence terms, bookmark state, a sort column, a page. All
of it has to become a single grouped query, because the grid shows one card
per Civitai model while the library stores one row per local file.

The grouping is the reason this is not a simple SELECT. A model with four
local files is one card, and the card has to show the newest version, the
least NSFW preview and how many versions it has - so the query picks a
representative file per group rather than returning all four.

Kept apart from models_ops.py because reading rows and composing a query out
of user choices are different jobs; this one changes whenever the filter bar
does.
"""
import json
import os
import re
import time
from dataclasses import dataclass

from ..nsfw import SFW_MAX, UNKNOWN, max_mode_ceiling, model_level_sql
from ..newer_versions import NEWER_ON_SQL, NEWER_SQL
from .images_ops import GALLERY_ORDER
from .library import LIBRARY

# How many of a version's images "Only Show Models with SFW images" looks at - the same
# sample the Civitai Browser judges a model by (PROMPT_SAMPLE_SIZE there).
SFW_SAMPLE_SIZE = 20
# Not an image you hid (#440), over image_galleries unaliased: the hidden
# rows' partial index, read as a list.
NOT_HIDDEN = "image_id NOT IN (SELECT image_id FROM image_ratings WHERE hidden = 1)"

# What a file is, for the Type filter and Checkpoint Type alike.
FILE_TYPE_SQL = "COALESCE(v.file_type, m.type, 'Unknown')"
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple
from ..console import say

# A model's commercial use (#444), as Civitai's allowCommercialUse is stored
# in allow_commercial_use: a PostgreSQL-style list, "{Image,RentCivit,Rent}",
# and "{}" where nothing is allowed. The grid's None and the Civitai Images
# tab's - "No commercial use permitted" - are that empty list; Unknown, the
# Civitai Images tab's, is a model with no value - none stored, or no row.
COMMERCIAL_NONE = "None"
COMMERCIAL_UNKNOWN = "Unknown"


def commercial_use_sql(column: str, values: Sequence[str], bind: Callable[[str], str]) -> str:
    """
    The condition for a model whose commercial use is any of `values`: a
    permission matched whole, between the list's braces or commas - Image is
    not ImageX; None, the empty list (and a list naming None, as the grid
    matched until 0.92.0); Unknown, no value. `bind` turns a value into its
    placeholder: the grid's are positional, the Civitai Images tab's named.
    Until 0.92.0 None matched only "{None}", which Civitai never sends: ticked
    alone, it found none of a library's models that allow nothing.
    """
    parts = []
    for value in values:
        if value == COMMERCIAL_UNKNOWN:
            parts.append(f"({column} IS NULL OR {column} = '')")
            continue
        whole = (f"({column} LIKE {bind('{' + value + '}')} OR {column} LIKE {bind('{' + value + ',%')} OR "
                 f"{column} LIKE {bind('%,' + value + '}')} OR {column} LIKE {bind('%,' + value + ',%')})")
        parts.append(f"({column} = '{{}}' OR {whole})" if value == COMMERCIAL_NONE else whole)
    return "(" + " OR ".join(parts) + ")" if parts else "1"


# A list of ids after model: or version:, a space allowed around each comma
# (#456): "101,102" and "101, 102" alike. One id is a list of one.
_ID_LIST = re.compile(r"\d+(?:\s*,\s*\d+)*")
# The same for hash:, two or more; anything else after hash: - one hash, or
# a value with an empty part - is matched whole, as before the lists.
_HASH_LIST = re.compile(r"[^,\s]+(?:\s*,\s*[^,\s]+)+")


def _targeted_search_condition(search: str) -> Optional[Tuple[str, List[Any]]]:
    """
    Turn a "prefix:value" search into an exact lookup.

    Lets something else - the Civitai Browser's "Show in Model Manager"
    button, say - point at one specific model instead of hoping a free-text
    search happens to match it.

    Supported: model:<ids>, version:<ids>, hash:<hashes>, file:<name>, and
    path:<the file's full path>, exactly - where a generation's record says
    which checkpoint it used; file: matches any name containing its value.
    model:, version: and hash: take one value or a comma-separated list, any
    of which matches (#456), so a list worked out elsewhere - a set of
    duplicates, the resources of several images - can be pasted whole. file:
    and path: take one: a name or a path can hold a comma.
    Anything else (including a plain search that happens to contain a
    colon) returns None so the caller falls back to free-text matching.

    Returns:
        Tuple of (SQL condition, its values in placeholder order), or None.
    """
    prefix, separator, value = search.partition(":")
    if not separator:
        return None

    prefix = prefix.strip().lower()
    value = value.strip()
    if not value:
        return None

    if prefix in ("model", "version") and _ID_LIST.fullmatch(value):
        column = "v.model_id" if prefix == "model" else "v.id"
        ids = [int(n) for n in re.split(r"\s*,\s*", value)]
        return f"{column} IN ({', '.join('?' for _ in ids)})", ids

    if prefix == "hash":
        # file_hashes is a JSON object of hash type -> uppercase hash. A hash
        # holds no comma, so one in the value parts a list. The parentheses
        # keep the OR inside this condition: without them a hash list would
        # pass every other filter the grid has.
        hashes = re.split(r"\s*,\s*", value) if _HASH_LIST.fullmatch(value) else [value]
        condition = " OR ".join("UPPER(COALESCE(v.file_hashes, '')) LIKE ?" for _ in hashes)
        return (f"({condition})" if len(hashes) > 1 else condition), [f"%{h.upper()}%" for h in hashes]

    if prefix == "file":
        return "v.file_name LIKE ?", [f"%{value}%"]

    if prefix == "path":
        return "v.file_path = ? COLLATE NOCASE", [value]

    return None


# Of a model's local versions, the card shows the newest published. Two can
# share the date to the millisecond (Deep Negative's V1 75T and V1 64T), and
# SQLite then returned either, so a card's cover could change between loads
# (#25). Ties go as Civitai orders versions - the creator's order, `index` in
# models.versions, whose first a model's page and card show - then by
# version id and file, so the choice is always the same. The index is read
# from the JSON only for a version another of its model shares the date with
# - no date at all included, which is a tie too - found through
# idx_cv_model_published: read for every version it cost
# 13.6 ms a query, and counting ties with a window 25 ms, in a 1,161-version
# library. Two files of one version are told apart by their paths.
SHOWN_ORDER = """fv.published_at DESC NULLS LAST,
                             CASE WHEN EXISTS (SELECT 1 FROM versions tie
                                               WHERE tie.model_id = fv.model_id
                                               AND tie.published_at IS fv.published_at AND tie.id <> fv.id)
                             THEN (SELECT COALESCE(json_extract(j.value, '$.index'), CAST(j.key AS INTEGER))
                                   FROM models cm2, json_each(cm2.versions) j
                                   WHERE cm2.id = fv.model_id AND json_extract(j.value, '$.id') = fv.id)
                             END ASC NULLS LAST,
                             fv.id DESC, fv.file_path"""


# A card counts its versions, not its files: a version with an fp16 and an
# fp32 file is one (#133) - and a file Civitai does not know, a version of
# its own. SQLite has no COUNT(DISTINCT) over a window, so the matching files
# are counted per card apart, from their ids alone, and joined: numbering
# each version's files with a window sorted every matching row, model and
# all, and took a 50-card page from 40 ms to 70.
VERSION_COUNTS = """version_counts AS (
            SELECT COALESCE(model_id, file_path) AS card,
                   COUNT(DISTINCT COALESCE(id, file_path)) AS local_version_count
            FROM filtered_versions GROUP BY 1
        )"""


@dataclass
class GridQuery:
    """
    What the Model Manager grid asks for - its filters, sort and page - read
    from the request once (api/models.py) and handed through unchanged to
    query_models_grouped(). Each default is the grid unfiltered.
    """
    search: Optional[str] = None
    # What the files are, any of them (#341): the page sends the LoRA row as
    # its six kinds, so no family is known here.
    model_types: Optional[Tuple[str, ...]] = None
    base_model: Optional[str] = None
    # NSFW levels as numbers: "max" shows models up to the highest of them,
    # "contains" those with any of them.
    nsfw_levels: Optional[List[int]] = None
    nsfw_mode: str = "max"
    has_civitai: Optional[bool] = None
    is_bookmarked: Optional[bool] = None
    min_versions: Optional[int] = None
    # The file's size, in GB of 1024^3 bytes as the page shows sizes; either
    # end may be left open. A model shows if any of its local files is in
    # range, with the newest that is - as with every filter on a version.
    min_size_gb: Optional[float] = None
    max_size_gb: Optional[float] = None
    # Comma-separated: None, Image, Rent, RentCivit, Sell, SellMerge.
    commercial_use: Optional[str] = None
    # "true", "false", or "unknown" - no Civitai licence; anything else, no
    # filter. Strings, as the page sends them: the facade once said bool, and
    # a caller trusting it got no filter at all.
    allow_derivatives: Optional[str] = None
    allow_different_license: Optional[str] = None
    # "Trained", "Merge", or "unknown"; only checkpoints have one.
    checkpoint_type: Optional[str] = None
    # Only models with no image in the library above PG-13.
    sfw_only: bool = False
    # Only models Civitai lists a newer version of than any held (#218).
    newer_only: bool = False
    # The grid's tabs: True the pinned cards, False the rest, None all.
    pinned: Optional[bool] = None
    sort_by: str = "file_modified"
    sort_order: str = "desc"
    limit: int = 50
    offset: int = 0
    # The card's preview: the least explicit image if True, else the newest.
    preview_least_nsfw: bool = True


def query_models_grouped(
    cursor_factory: Callable,
    grid: GridQuery,
    counts: Optional[Dict[str, int]] = None,
) -> Tuple[List[Dict[str, Any]], int]:
    """
    The grid's page: one card per Civitai model, the newest matching version
    of each, with its version count - and how many cards match in all.

    Args:
        grid: the filters, sort and page (GridQuery).
        counts: filled, if given, with how many cards match the filters in
            each tab: {"pinned": n, "others": m}, whichever tab is asked for.
    """
    conditions = []
    params = []

    # The library knows every file's size: exact, and paged as any filter.
    # (The Civitai Browser cannot ask Civitai for this, and checks results.)
    for bound, op in ((grid.min_size_gb, ">="), (grid.max_size_gb, "<=")):
        if bound is not None and bound > 0:
            conditions.append(f"v.file_size {op} ?")
            params.append(int(bound * 1024 ** 3))

    # Build WHERE conditions for versions
    if grid.search:
        targeted = _targeted_search_condition(grid.search)
        if targeted:
            condition, values = targeted
            conditions.append(condition)
            params.extend(values)
        else:
            conditions.append("""(
                v.file_name LIKE ? OR
                v.trained_words LIKE ? OR
                COALESCE(m.name, v.file_name) LIKE ? OR
                COALESCE(m.tags, '[]') LIKE ?
            )""")
            search_pattern = f"%{grid.search}%"
            params.extend([search_pattern, search_pattern, search_pattern, search_pattern])

    if grid.model_types:
        # What the file is, read from it (file_identity.py); Civitai's type
        # only for a file not read yet - it is what the uploader filed it
        # under, and a VAE shared as a "Checkpoint" is still a VAE.
        conditions.append(f"{FILE_TYPE_SQL} IN ({', '.join('?' for _ in grid.model_types)})")
        params.extend(grid.model_types)

    if grid.base_model:
        conditions.append("v.base_model = ?")
        params.append(grid.base_model)

    if grid.nsfw_levels:
        # The same rule as nsfw.model_level(), expressed for the database so
        # the grid can filter without loading every row.
        effective_level_expr = model_level_sql(
            "m.nsfw_level",
            "v.nsfw_level",
            "SELECT MAX(effective_nsfw_level) FROM image_galleries WHERE version_id = v.id",
        )

        if grid.nsfw_mode == "contains":
            # Exactly the chosen levels, nothing else.
            placeholders = ','.join(['?'] * len(grid.nsfw_levels))
            conditions.append(f"({effective_level_expr}) IN ({placeholders})")
            params.extend(grid.nsfw_levels)
        else:
            # Everything up to the highest chosen level. See max_mode_ceiling
            # for why this is a `<` against a doubled bound.
            conditions.append(f"({effective_level_expr}) < ?")
            params.append(max_mode_ceiling(grid.nsfw_levels))

    if grid.has_civitai is not None:
        conditions.append("v.has_civitai_data = ?")
        params.append(1 if grid.has_civitai else 0)

    if grid.is_bookmarked is not None:
        conditions.append("COALESCE(m.is_bookmarked, 0) = ?")
        params.append(1 if grid.is_bookmarked else 0)

    # License filters (only apply to models with Civitai data)
    # allow_commercial_use is stored as PostgreSQL-style array literal: "{Image,RentCivit,Rent}"
    # Filter can have multiple comma-separated values; model matches if it contains ANY of them
    if grid.commercial_use:
        values = [v.strip() for v in grid.commercial_use.split(',') if v.strip()]
        if values:
            # The Civitai Images tab's Commercial use filter reads the same rule.
            conditions.append(commercial_use_sql("m.allow_commercial_use", values,
                                                 lambda value: (params.append(value), "?")[1]))

    # Four-valued, because the data is: a model with no Civitai row has
    # no licence at all, and the LEFT JOIN leaves these NULL. "unknown"
    # is the only way to ask for those - "true"/"false" exclude them,
    # which is why picking either quietly drops every unsynced model.
    # Trained or merged, which only checkpoints have. Three-valued like the
    # licence columns: NULL is a model nobody has established it for, which is
    # every model Civitai no longer serves.
    # Asked with other types beside Checkpoint, it narrows the checkpoints
    # alone, as Civitai's search does; asked with none, it is the checkpoints
    # of that kind, as it always was.
    if grid.checkpoint_type in ("unknown", "Trained", "Merge"):
        kind = ("m.checkpoint_type IS NULL" if grid.checkpoint_type == "unknown"
                else "m.checkpoint_type = ?")
        if grid.checkpoint_type != "unknown":
            params.append(grid.checkpoint_type)
        if any(t != "Checkpoint" for t in grid.model_types or ()):
            conditions.append(f"({FILE_TYPE_SQL} <> 'Checkpoint' OR {kind})")
        else:
            conditions.append(kind)

    for column, choice in (
        ("allow_derivatives", grid.allow_derivatives),
        ("allow_different_license", grid.allow_different_license),
    ):
        if choice == "unknown":
            conditions.append(f"m.{column} IS NULL")
        elif choice in ("true", "false"):
            conditions.append(f"m.{column} = ?")
            params.append(1 if choice == "true" else 0)

    where_clause = " AND ".join(conditions) if conditions else "1=1"

    # Validate sort field. Text sorts ignore case: SQLite's default collation
    # compares bytes, which put every capitalised name before every
    # lowercase one - "Zeta" ahead of "alpha".
    valid_sort_fields = {
        "name": "COALESCE(cm_name, file_name) COLLATE NOCASE",
        "display_name": "COALESCE(cm_name, file_name) COLLATE NOCASE",
        "file_name": "file_name COLLATE NOCASE",
        "file_size": "file_size",
        "file_modified": "file_modified",
        "base_model": "base_model COLLATE NOCASE",
        "nsfw_level": "nsfw_level",
        "rating": "COALESCE(cm_stats_rating, 0)",
        "download_count": "COALESCE(cm_stats_download_count, stats_download_count)",
        "published_at": "published_at",
        "scanned_at": "scanned_at",
        # downloaded_at is only set for models fetched through the
        # Civitai Browser. Everything acquired another way falls back
        # to the file timestamp, which is when it landed on disk.
        "downloaded_at": "group_acquired_at",
        "updated_at": "cm_updated_at",
        # How many images the card's version has stored. A subquery on the
        # row being sorted, named by {row}: ranked while the page is chosen,
        # page once it has been. Counting through the gallery key for
        # every model took 6.3 ms on a library of 1,051 files and 86,872
        # images; sorting by file size, 2.9.
        "image_count": "(SELECT COUNT(*) FROM image_galleries WHERE image_galleries.version_id = {row}.id)",
    }
    sort_field = valid_sort_fields.get(grid.sort_by, "file_modified")
    sort_dir = "DESC" if grid.sort_order.lower() == "desc" else "ASC"

    # Build outer WHERE clause (filters on CTE results)
    outer_conditions = ["rn = 1"]
    outer_params = []
    if grid.min_versions is not None and grid.min_versions > 1:
        outer_conditions.append("local_version_count >= ?")
        outer_params.append(grid.min_versions)
    if grid.sfw_only:
        # "Only Show Models with SFW images", as the Civitai Browser asks it: none of the
        # first 20 images of the version the card shows - in the order its
        # gallery shows them, those you hid passed over (#440) - is above
        # PG-13, or unrated. And there has to
        # be at least one: a model with no images has nothing to show it
        # does not generate NSFW, so it is left out too.
        #
        # Asked here, of the one row per model the grid shows, rather than
        # of every version: checking every image of every version took
        # 13.7 s against a library of 101,759 images, the unfiltered grid 1.1.
        outer_conditions.append(f"""EXISTS (
            SELECT 1 FROM image_galleries WHERE version_id = ranked.id AND {NOT_HIDDEN}
        ) AND NOT EXISTS (
            SELECT 1 FROM (
                SELECT effective_nsfw_level FROM image_galleries
                WHERE version_id = ranked.id AND {NOT_HIDDEN}
                ORDER BY {GALLERY_ORDER}
                LIMIT ?
            ) WHERE effective_nsfw_level > ?
        )""")
        outer_params.extend([SFW_SAMPLE_SIZE, SFW_MAX])
    if grid.newer_only and grid.base_model:
        # A base model picked (#387): only its versions count, against those
        # held on it - the badge's `newer_on`. The card's version is one held
        # on it, as `v.base_model = ?` chose the rows.
        outer_conditions.append(NEWER_ON_SQL.format(version_id="ranked.id"))
        outer_params.extend([grid.base_model, grid.base_model])
    elif grid.newer_only:
        # Of the version the card shows, which names its model - the rule
        # the cards' badge takes in Python (newer_versions.py).
        outer_conditions.append(NEWER_SQL.format(version_id="ranked.id"))
    # Both tabs' counts come from one count, before the tab's own condition.
    count_where = " AND ".join(outer_conditions)
    if grid.pinned is not None:
        outer_conditions.append("is_pinned = 1" if grid.pinned else "is_pinned = 0")
    outer_where = " AND ".join(outer_conditions)

    # The card's image. NSFW allowed: the version's cover, else the first
    # image of its gallery. NSFW hidden: its safe cover - the cover itself
    # if that is PG or PG-13, or the first such image after it - else the
    # first PG or PG-13 image of its gallery, else none. Galleries are read
    # in Civitai's order. '' in a cover column means "has none" and NULL
    # "not known"; either way the gallery is looked at next. See
    # version_covers().
    # The image is picked from its gallery's index, then its address read by key.
    # An image you hid is passed over (#440); the covers stored are kept so
    # by the hide and the sync (ImagesOps.hide, nsfw.version_covers).
    first_image = (f"(SELECT url FROM image_records WHERE image_id = (SELECT image_id FROM image_galleries "
                   f"WHERE version_id = page.id AND {NOT_HIDDEN} ORDER BY {GALLERY_ORDER} LIMIT 1))")
    first_safe_image = (f"(SELECT url FROM image_records WHERE image_id = (SELECT image_id FROM image_galleries "
                        f"WHERE version_id = page.id AND effective_nsfw_level <= {SFW_MAX} AND {NOT_HIDDEN} "
                        f"ORDER BY {GALLERY_ORDER} LIMIT 1))")
    preview_url_column = (
        f"COALESCE(NULLIF(page.safe_cover_url, ''), {first_safe_image})" if grid.preview_least_nsfw
        else f"COALESCE(NULLIF(page.cover_url, ''), NULLIF(page.safe_cover_url, ''), {first_image})"
    )

    # The rows are chosen first - filtered, grouped, sorted and cut to the
    # page - and only then are their images looked at. Nothing that decides
    # which models a page holds, or their order, reads the images table
    # except the filters that ask about images themselves. Ranking every
    # image of every matching version to pick 20 previews took 740 ms of a
    # 1.3 s load on a library of 100,651 images; three lookups per row,
    # through idx_images_gallery, take milliseconds.
    #
    # file_path breaks ties in the sort: rows the sort field cannot tell
    # apart came back in no fixed order, so paging through them could show
    # a model twice and another never.
    #
    # Pinned cards come first, in the same sort, and once: the pin is part of
    # the order, not a second list, so paging cannot repeat or skip one.
    order_by = f"is_pinned DESC, {sort_field} {sort_dir}, file_path"
    ranked_order_by = order_by.replace("{row}", "ranked")
    order_by = order_by.replace("{row}", "page")
    query = f"""
        WITH filtered_versions AS (
            SELECT
                v.*,
                m.id as cm_id,
                m.name as cm_name,
                m.description as cm_description,
                m.type as cm_type,
                m.nsfw as cm_nsfw,
                m.nsfw_level as cm_nsfw_level,
                m.tags as cm_tags,
                m.creator_username as cm_creator_username,
                m.creator_image_url as cm_creator_image_url,
                m.stats_download_count as cm_stats_download_count,
                m.stats_thumbs_up as cm_stats_thumbs_up,
                m.stats_thumbs_down as cm_stats_thumbs_down,
                m.stats_rating as cm_stats_rating,
                m.allow_no_credit as cm_allow_no_credit,
                m.allow_commercial_use as cm_allow_commercial_use,
                m.checkpoint_type as cm_checkpoint_type,
                m.allow_derivatives as cm_allow_derivatives,
                m.allow_different_license as cm_allow_different_license,
                m.supports_generation as cm_supports_generation,
                m.is_bookmarked as cm_is_bookmarked,
                m.updated_at as cm_updated_at,
                (EXISTS (SELECT 1 FROM pins WHERE pins.model_id = v.model_id)
                 OR EXISTS (SELECT 1 FROM pins WHERE pins.file_path = v.file_path)) as file_pinned
            FROM {LIBRARY} v
            LEFT JOIN models m ON v.model_id = m.id
            WHERE {where_clause}
        ),
        {VERSION_COUNTS},
        ranked AS (
            SELECT
                fv.*,
                vc.local_version_count,
                -- The card is pinned if its model is, or any file of it:
                -- one pinned by its path before Civitai knew it still is.
                MAX(fv.file_pinned) OVER (
                    PARTITION BY COALESCE(fv.model_id, fv.file_path)
                ) as is_pinned,
                ROW_NUMBER() OVER (
                    PARTITION BY COALESCE(fv.model_id, fv.file_path)
                    ORDER BY {SHOWN_ORDER}
                ) as rn,
                -- Newest acquisition across every version of this model.
                -- The row shown for a group is its latest *published*
                -- version, which is frequently not the one most recently
                -- downloaded - so sorting on the shown row's own date puts
                -- freshly downloaded models in the wrong position.
                MAX(COALESCE(fv.downloaded_at, fv.file_modified)) OVER (
                    PARTITION BY COALESCE(fv.model_id, fv.file_path)
                ) as group_acquired_at
            FROM filtered_versions fv
            JOIN version_counts vc ON vc.card = COALESCE(fv.model_id, fv.file_path)
        ),
        page AS (
            SELECT * FROM ranked WHERE {outer_where}
            ORDER BY {ranked_order_by}
            LIMIT ? OFFSET ?
        )
        SELECT
            page.*,
            COALESCE((SELECT MAX(effective_nsfw_level) FROM image_galleries
                      WHERE version_id = page.id), {UNKNOWN}) as max_image_nsfw,
            {preview_url_column} as preview_url
        FROM page
        ORDER BY {order_by}
    """

    # Get total count
    count_query = f"""
        WITH filtered_versions AS (
            SELECT
                v.id,
                v.model_id,
                v.file_path,
                v.published_at,
                (EXISTS (SELECT 1 FROM pins WHERE pins.model_id = v.model_id)
                 OR EXISTS (SELECT 1 FROM pins WHERE pins.file_path = v.file_path)) as file_pinned
            FROM {LIBRARY} v
            LEFT JOIN models m ON v.model_id = m.id
            WHERE {where_clause}
        ),
        {VERSION_COUNTS},
        ranked AS (
            SELECT
                fv.id,          -- the outer filters may ask about the shown version
                fv.file_path,
                ROW_NUMBER() OVER (
                    PARTITION BY COALESCE(fv.model_id, fv.file_path)
                    ORDER BY {SHOWN_ORDER}
                ) as rn,
                vc.local_version_count,
                MAX(fv.file_pinned) OVER (
                    PARTITION BY COALESCE(fv.model_id, fv.file_path)
                ) as is_pinned
            FROM filtered_versions fv
            JOIN version_counts vc ON vc.card = COALESCE(fv.model_id, fv.file_path)
        )
        SELECT COUNT(*), COALESCE(SUM(is_pinned), 0) FROM ranked WHERE {count_where}
    """

    # Combine inner params (WHERE clause) with outer params (version count filter)
    all_params = params + outer_params

    # The count and the page read one snapshot. Read apart, a sync, a scan or
    # the other WebUI writing between them left the total and the page
    # disagreeing - a card missing or shown twice across pages. With WAL a
    # reader blocks no writer; the snapshot is held for the two statements.
    with cursor_factory() as cursor:
        if not cursor.connection.in_transaction:
            cursor.execute("BEGIN")
        count_start = time.perf_counter()
        cursor.execute(count_query, all_params)
        matching, pinned_count = cursor.fetchone()
        count_ms = (time.perf_counter() - count_start) * 1000

        data_start = time.perf_counter()
        cursor.execute(query, all_params + [grid.limit, grid.offset])
        rows = cursor.fetchall()
        data_ms = (time.perf_counter() - data_start) * 1000
    total_count = matching if grid.pinned is None else pinned_count if grid.pinned else matching - pinned_count
    if counts is not None:
        counts.update(pinned=pinned_count, others=matching - pinned_count)

    say(
        f"query_models_grouped count_ms={count_ms:.1f} data_ms={data_ms:.1f} "
        f"rows={len(rows)} total={total_count}"
    )

    models = [_grouped_row_to_dict(row) for row in rows]
    return models, total_count

# ==================== Utility Methods ====================


def _grouped_row_to_dict(row) -> Dict[str, Any]:
    """Convert a grouped query row (version + model) to a dictionary."""
    result = {
        "id": row["id"],
        "model_id": row["model_id"],
        "version_name": row["version_name"],
        "base_model": row["base_model"],
        "published_at": row["published_at"],
        "created_at": row["created_at"],
        "nsfw_level": row["nsfw_level"],
        "trained_words": json.loads(row["trained_words"] or "[]"),
        "description": row["description"],
        "stats_download_count": row["stats_download_count"],
        "stats_thumbs_up": row["stats_thumbs_up"],
        "file_path": row["file_path"],
        "file_name": row["file_name"],
        "file_size": row["file_size"],
        "file_hashes": json.loads(row["file_hashes"]) if row["file_hashes"] else None,
        "file_modified": row["file_modified"],
        "file_extension": row["file_extension"],
        "preview_url": row["preview_url"] if "preview_url" in row.keys() else None,
        "has_civitai_data": bool(row["has_civitai_data"]),
        "scanned_at": row["scanned_at"],
        "downloaded_at": row["downloaded_at"] if "downloaded_at" in row.keys() else None,
        "next_images_cursor": row["next_images_cursor"] if "next_images_cursor" in row.keys() else None,
        "images_sync_last_date": row["images_sync_last_date"] if "images_sync_last_date" in row.keys() else None,
        "local_version_count": row["local_version_count"],
        # Newest acquisition across the group - what the default sort uses,
        # and the honest "when did I get this" for a grouped model
        "group_acquired_at": row["group_acquired_at"] if "group_acquired_at" in row.keys() else None,
        "max_image_nsfw": row["max_image_nsfw"],
        # What the file is, from the file; None until a sync has read it.
        "file_type": row["file_type"] if "file_type" in row.keys() else None,
        "identified_by": row["identified_by"] if "identified_by" in row.keys() else None,
        "architecture": row["architecture"] if "architecture" in row.keys() else None,
        "is_bookmarked": bool(row["cm_is_bookmarked"]) if row["cm_is_bookmarked"] else False,
        "is_pinned": bool(row["is_pinned"]) if "is_pinned" in row.keys() else False,
        "updated_at": row["cm_updated_at"] if "cm_updated_at" in row.keys() else None,
    }

    # Civitai model data (if available)
    if row["cm_id"]:
        result["civitai_model"] = {
            "id": row["cm_id"],
            "name": row["cm_name"],
            "description": row["cm_description"],
            "type": row["cm_type"],
            "nsfw": None if row["cm_nsfw"] is None else bool(row["cm_nsfw"]),
            "nsfw_level": row["cm_nsfw_level"],
            "tags": json.loads(row["cm_tags"] or "[]"),
            "creator_username": row["cm_creator_username"],
            "creator_image_url": row["cm_creator_image_url"],
            "stats_download_count": row["cm_stats_download_count"],
            "stats_thumbs_up": row["cm_stats_thumbs_up"],
            "stats_thumbs_down": row["cm_stats_thumbs_down"],
            "stats_rating": row["cm_stats_rating"],
            "allow_no_credit": bool(row["cm_allow_no_credit"]) if row["cm_allow_no_credit"] is not None else True,
            "allow_commercial_use": row["cm_allow_commercial_use"],
            "checkpoint_type": row["cm_checkpoint_type"] if "cm_checkpoint_type" in row.keys() else None,
            # A permission Civitai never sent stays unknown, as the filters
            # read it (#490): the details read it as Yes before.
            "allow_derivatives": None if row["cm_allow_derivatives"] is None else bool(row["cm_allow_derivatives"]),
            "allow_different_license": (None if row["cm_allow_different_license"] is None
                                        else bool(row["cm_allow_different_license"])),
            "supports_generation": bool(row["cm_supports_generation"]) if row["cm_supports_generation"] is not None else False,
        }
        result["display_name"] = row["cm_name"]
        result["model_type"] = result["file_type"] or row["cm_type"] or "Unknown"
        result["civitai_type"] = row["cm_type"]
        result["tags"] = json.loads(row["cm_tags"] or "[]")
        result["creator"] = row["cm_creator_username"]
        result["download_count"] = row["cm_stats_download_count"] or row["stats_download_count"]
        result["rating"] = row["cm_stats_rating"] or 0
        result["thumbs_up"] = row["cm_stats_thumbs_up"] or 0
        result["thumbs_down"] = row["cm_stats_thumbs_down"] or 0
    else:
        result["civitai_model"] = None
        result["display_name"] = os.path.splitext(row["file_name"])[0]
        result["model_type"] = result["file_type"] or "Unknown"
        result["civitai_type"] = None
        result["tags"] = []
        result["creator"] = None
        result["download_count"] = row["stats_download_count"] or 0
        result["rating"] = 0
        result["thumbs_up"] = row["stats_thumbs_up"] or 0
        result["thumbs_down"] = 0

    return result
