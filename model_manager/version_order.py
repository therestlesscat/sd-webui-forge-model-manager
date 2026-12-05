"""
The order a model's versions are shown in (#463): newest published first.

Not Civitai's order - a creator can list the oldest first, or move an older
one to the front. Both tabs' pills are drawn in it, and the Civitai Browser's
card is its first version: drawn, opened, downloaded, and judged by Hide paid
and the search's filters (`api/civitai.py`, `civitai/size_filter.py`,
`api/prompts.py`). A module of its own, importing nothing of the package:
the search's filters, inside `civitai/`, read it, and `newer_versions`
imports `civitai/` back.
"""
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional


_NEVER = datetime.min.replace(tzinfo=timezone.utc)


def _iso(value: str) -> str:
    """
    An ISO 8601 text put in the one shape both WebUIs' Pythons read alike.
    Python 3.10's `fromisoformat` (the original Forge) takes no "Z", no
    zone without its colon ("+0000"), and a fraction of a second of 3 or 6
    digits only; 3.13's (Neo) takes all of these, so a version read as
    undated by one would be dated by the other. So: "Z" as "+00:00", the
    zone's colon put in, the fraction padded or cut to 6 digits.
    """
    text = value.strip()
    if "T" not in text and "t" not in text:
        return text
    if text[-1:] in ("Z", "z"):
        text = text[:-1] + "+00:00"
    text = re.sub(r"([+-]\d{2})(\d{2})$", r"\1:\2", text)
    return re.sub(r"\.(\d+)", lambda m: "." + (m.group(1) + "000000")[:6], text)


def moment(value: Any) -> Optional[datetime]:
    """
    A time Civitai gave - "2026-12-20T19:07:46.003Z" - as a moment in UTC, or
    None: not text, empty, or one that cannot be read. A date, or a time
    without a zone, is taken as UTC. Read through `_iso`, so both WebUIs'
    Pythons read it alike. A version's `publishedAt` (`_published`) and an
    Early Access end (`civitai/licensing.paid_access_info`, #474) are read by it.
    """
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        when = datetime.fromisoformat(_iso(value))
    except ValueError:
        return None
    return when if when.tzinfo else when.replace(tzinfo=timezone.utc)


def _published(version: Any) -> Optional[datetime]:
    """
    A version's `publishedAt` as a moment in UTC, to the millisecond, or
    None: no date, or one that cannot be read. Read, not compared as text:
    "2026-02-01" would sort before "2026-02-01T00:00:00.000Z", and "...:00Z"
    after "...:00.000Z" of the same second. A date, or a time without a zone,
    is taken as UTC (`moment`). To the millisecond, as SQLite's `julianday`
    reads it: the New version filter's SQL (`newer_versions.NEWER_SQL`) orders
    by it.
    """
    when = moment(version.get("publishedAt") if isinstance(version, dict) else None)
    return None if when is None else when.replace(microsecond=when.microsecond // 1000 * 1000)


def newest_first(versions: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
    """
    A model's versions newest published first (#463), as a new list: a
    version with no date, or one that cannot be read, after every dated
    one; versions of the same moment in the order handed in - Civitai's,
    from a search or a stored list.
    """
    def key(version):
        moment = _published(version)
        return (moment is not None, moment or _NEVER)
    # Stable under reverse=True too: equal keys keep the order handed in.
    return sorted(versions or [], key=key, reverse=True)
