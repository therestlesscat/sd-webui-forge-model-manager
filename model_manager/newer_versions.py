"""
A model's versions as a card shows them, both tabs alike: in which order,
and whether one is newer than any the library holds (#218).

Newest first (#463, `version_order.newest_first`) is by published date,
not Civitai's order: a creator can list the oldest first, or move one to the
front. The pills of both tabs are drawn in it, and the Civitai Browser's card
is its first version - drawn, opened, downloaded, and judged by Hide paid and
the search's filters.

Newer means sorted before every held version, newest first (#463): its
published date is later, or the same, and it is listed earlier. Until 0.90.1
it meant listed earlier in Civitai's order, which named older versions as
newer on a list its creator arranged oldest first. Ties are read by a
version's place in its list, not its `index`: a stored list is kept in
Civitai's order, by `index` where it has one and newest first where it does
not (`_civitai_order`), and a search answers in Civitai's order - so a list
merged from sidecars reads as one Civitai gave.

The rule lives here twice, as `nsfw.py` keeps a level and its SQL: in Python
for the cards' badge, in SQL for the Model Manager's Newer Version filter.
`newer_versions_test.py` puts every case to both.

With a base model picked in a tab's Base Model filter (#387), only that base
model's versions count (`newer_on`, `NEWER_ON_SQL`): a port of a held model
to a base model the user does not use is no new version of it.
"""
from typing import Any, Dict, Iterable, List, Mapping, Optional, Tuple

from .civitai.licensing import on_site_only, paid_access_info
from .version_order import _published, newest_first

# A held version as `newer_on` takes it: its version id, with its own row's
# base model and published date, which count only where the list does not
# name the version.
Held = Mapping[int, Tuple[Optional[str], Optional[str]]]


def newer_versions(listed: List[Dict[str, Any]], held_ids: Iterable[int]) -> List[Dict[str, Any]]:
    """
    The versions sorted before the first held one, newest first (#463): none
    when nothing is held, no held version is listed (Civitai deleted it), or
    the held one sorts first.
    """
    held = set(held_ids)
    ordered = newest_first(listed)
    for place, version in enumerate(ordered):
        if version.get("id") in held:
            return ordered[:place]
    return []


def _held_as_listed(listed: List[Dict[str, Any]], held: Held) -> Dict[int, Tuple[Optional[str], Optional[str]]]:
    """
    Each held version's base model and published date: its list entry's
    where the list names it, its own row's where not - a version Civitai
    deleted, or in the Civitai Browser one its search left out for being on
    another base model. The list first, as `NEWER_ON_SQL` reads only the
    list: a row a sync wrote at another moment would make the two disagree.
    """
    entries = {v.get("id"): v for v in listed}
    return {vid: ((entries[vid].get("baseModel"), entries[vid].get("publishedAt")) if vid in entries else row)
            for vid, row in held.items()}


def held_on_base(listed: List[Dict[str, Any]], held: Held, base_models: Iterable[str]) -> bool:
    """Whether a version held is on one of the picked base models, as `newer_on` decides it."""
    picked = set(base_models)
    return any(base in picked for base, _ in _held_as_listed(listed, held).values())


def newer_on(listed: List[Dict[str, Any]], held: Held, base_models: Iterable[str]) -> List[Dict[str, Any]]:
    """
    The listed versions on a picked base model that are newer, newest first
    (#387). Nothing held: none, as for a model not owned. A version held on
    a picked base model: those sorted before every version held on it
    (`newer_versions`), so none when Civitai deleted it. Held only on other
    base models: those published after every version held, by date - a tie
    is not newer, as the held version is not in this list to break it by
    place; an undated one is never newer; an undated held version counts as
    the oldest, as `newest_first` places it. No base model picked: today's
    rule.
    """
    picked = set(base_models)
    if not picked:
        return newer_versions(listed, held)
    if not held:
        return []
    kept = [v for v in listed if v.get("baseModel") in picked]
    as_listed = _held_as_listed(listed, held)
    on_base = {vid for vid, (base, _) in as_listed.items() if base in picked}
    if on_base:
        return newer_versions(kept, on_base)
    dates = [when for when in (_published({"publishedAt": at}) for _, at in as_listed.values()) if when]
    latest = max(dates) if dates else None
    newer = []
    for version in newest_first(kept):
        when = _published(version)
        if when is not None and (latest is None or when > latest):
            newer.append(version)
    return newer


def describe(versions: List[Dict[str, Any]],
             usage_controls: Optional[Mapping[int, str]] = None) -> List[Dict[str, Any]]:
    """
    What a card says of each newer version, both tabs alike: its id, name,
    base model, "Paid" or "Early Access", and whether Civitai allows it only
    on its site - from the stored lookups by hash, where the caller has them
    (the Model Manager); None, unknown, where not (the Civitai Browser's page
    adds what its own marks asked).
    """
    words = usage_controls or {}
    described = []
    for version in versions:
        paid = paid_access_info(version)
        described.append({
            "id": version.get("id"),
            "name": version.get("name") or "",
            "base_model": version.get("baseModel") or "",
            "paid": None if not paid else ("Paid" if paid.get("permanent") else "Early Access"),
            "on_site_only": on_site_only(words.get(version.get("id"))),
        })
    return described


def _order_key_sql(entry: str, key: str) -> str:
    """
    A stored list entry's place in `version_order.newest_first` as one
    whole number, larger first: its published moment in milliseconds, times
    10,000, less its place in the list - or, undated, far below any date,
    less its place. Its `publishedAt` read as `_published` reads it: only
    text; trimmed; a zone without its colon ("+0200") given one; to the
    millisecond, a fraction of a second cut to its first 3 digits.
    `julianday` reads "Z" and a date alone itself, but is handed the time to
    the whole second, the milliseconds added as a whole number: past 3
    digits Neo's SQLite (3.50.4) rounds where the original Forge's (3.37.2)
    cuts, and 3.37.2 reads about 2 in 100 three-digit fractions a
    millisecond low (".001" as ".000"). Each step a subquery of its own:
    written as one expression, 3.37.2's parser ran out of stack.
    """
    return f"""(SELECT COALESCE((CAST(round((julianday(whole) - 2440587.5) * 86400) AS INTEGER) * 1000 + ms) * 10000,
                            -1000000000000000000) - p
            FROM (SELECT CASE WHEN dot = 0 THEN z ELSE substr(z, 1, dot - 1) || ltrim(r, '0123456789') END AS whole,
                         CASE WHEN dot = 0 THEN 0
                              ELSE CAST(substr(substr(r, 1, length(r) - length(ltrim(r, '0123456789'))) || '000', 1, 3)
                                        AS INTEGER) END AS ms, p
                  FROM (SELECT z, instr(z, '.') AS dot, substr(z, instr(z, '.') + 1) AS r, p
                        FROM (SELECT CASE WHEN t GLOB '*[Tt]*[+-][0-9][0-9][0-9][0-9]'
                                          THEN substr(t, 1, length(t) - 2) || ':' || substr(t, -2) ELSE t END AS z, p
                              FROM (SELECT CASE WHEN json_type({entry}, '$.publishedAt') = 'text'
                                                THEN trim(json_extract({entry}, '$.publishedAt')) END AS t,
                                           CAST({key} AS INTEGER) AS p)))))"""


# The same, of the model the version `{version_id}` belongs to: some version
# sorts before every one with a file in the library, newest first - so the
# list's first, its largest key (no two entries share one: the place is in
# it), is above the largest held one's. Two passes over the list: over one
# library's 2,577 held versions 138 ms under Neo's SQLite and 144 under the
# original Forge's, where the rule by place took 147 and 149; each version
# against the held ones' largest key had taken 238 in a run where the rule
# by place took 145. A version id of NULL - a
# file Civitai does not know - has no model, and no newer version; nothing
# held is no maximum, and no newer version either.
NEWER_SQL = f"""EXISTS (
    SELECT 1 FROM versions nv JOIN models nm ON nm.id = nv.model_id
    WHERE nv.id = {{version_id}} AND nm.versions IS NOT NULL
      AND (SELECT MAX({_order_key_sql("j.value", "j.key")}) FROM json_each(nm.versions) j)
          > (SELECT MAX({_order_key_sql("h.value", "h.key")}) FROM json_each(nm.versions) h
             WHERE EXISTS (SELECT 1 FROM files f WHERE f.version_id = json_extract(h.value, '$.id')))
)"""

# The same with a base model picked (#387), bound twice - the list's entries
# on it, then the held entries on it: the first branch of `newer_on` alone.
# The Model Manager draws a card only for a version held on the picked base
# model (`v.base_model = ?` picks the rows before the card's version is
# chosen), so the branches for nothing held on it are not asked there: where
# a sync left a held version's row on it and its list entry on another,
# `api/models.mark_newer_versions` answers none too.
# A held version's base model is its list entry's, as `newer_on` reads it.
# Nothing held on it is no maximum, and no newer version.
NEWER_ON_SQL = f"""EXISTS (
    SELECT 1 FROM versions nv JOIN models nm ON nm.id = nv.model_id
    WHERE nv.id = {{version_id}} AND nm.versions IS NOT NULL
      AND (SELECT MAX({_order_key_sql("j.value", "j.key")}) FROM json_each(nm.versions) j
           WHERE json_extract(j.value, '$.baseModel') = ?)
          > (SELECT MAX({_order_key_sql("h.value", "h.key")}) FROM json_each(nm.versions) h
             WHERE json_extract(h.value, '$.baseModel') = ?
               AND EXISTS (SELECT 1 FROM files f WHERE f.version_id = json_extract(h.value, '$.id')))
)"""
