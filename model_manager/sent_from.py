"""
Which image a generation was sent from (#108).

A Send puts an image's settings in a tab; the press of Generate or Queue comes
later, on its own, and Forge ties the two by nothing. So the loader names the
image in its answer (source_of), the page keeps it while the prompt box still
holds some of its text (javascript/shared/sent_from.mjs), and each press hands
it back (read), to be kept on the generation, or on the queued task until its
runs are recorded: two columns, `sent_from` - which kind of image - and
`sent_image_id`, that kind's own id.
"""
import json
from typing import Any, Dict, Optional

CIVITAI, OWN = "civitai_image", "generation_image"
COLUMNS = ("sent_from", "sent_image_id")
# An id as SQLite holds one.
_MOST = 2 ** 63 - 1


def _named(kind: str, image: Any) -> Dict[str, Any]:
    return dict(zip(COLUMNS, (kind, int(image))))


def source_of(db, source: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """A Send's source as it is kept: a Civitai image's id, or that of one of your images."""
    if source.get("kind") == "civitai":
        return _named(CIVITAI, source["image"])
    if source.get("kind") != "generation":
        return None
    images = (db.get_generation(int(source["generation"])) or {}).get("images") or []
    image = next((i for i in images if i.get("id") == source.get("image")), images[0] if images else None)
    return _named(OWN, image["id"]) if image else None


def kept_on(row: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """The image a task or a generation names, for another row to take: {} where it names none."""
    row = row or {}
    return {c: row[c] for c in COLUMNS} if row.get("sent_from") and row.get("sent_image_id") else {}


def read(text: Any) -> Dict[str, Any]:
    """What the page handed back with a press, as source_of() made it: {} for
    nothing, and for anything else - it comes from a page."""
    try:
        kept = json.loads(text) if text else None
        if kept["sent_from"] in (CIVITAI, OWN) and 0 < int(kept["sent_image_id"]) <= _MOST:
            return _named(kept["sent_from"], kept["sent_image_id"])
    except (KeyError, TypeError, ValueError, OverflowError, RecursionError):
        pass
    return {}
