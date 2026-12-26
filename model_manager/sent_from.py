"""
Which image a generation was sent from (#108).

A Send puts an image's settings in a tab; the press of Generate or Queue comes
later, on its own, and Forge ties the two by nothing. So the loader names the
image in its answer (source_of), and the page keeps it while the prompt box
still holds some of its text (javascript/shared/sent_from.mjs). An image is
named by two values: `sent_from`, which kind of image, and `sent_image_id`,
that kind's own id.
"""
from typing import Any, Dict, Optional

CIVITAI, OWN = "civitai_image", "generation_image"
COLUMNS = ("sent_from", "sent_image_id")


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
