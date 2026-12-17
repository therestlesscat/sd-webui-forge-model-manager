"""
A version's gallery.

Reading cached images, fetching the next page, and re-fetching a version's
images from Civitai. Kept apart from models.py because a gallery is paged and
refreshed on its own schedule, and its endpoints are about pictures rather
than about the model they belong to.
"""

import re
from urllib.parse import urljoin

import requests
from fastapi import FastAPI, Form
from fastapi.responses import JSONResponse, RedirectResponse, Response, StreamingResponse
from starlette.concurrency import run_in_threadpool

from typing import Any, Callable, Dict, Optional, Tuple

from ..db import get_models_db
from ..forge_host import setting
from ..nsfw import SFW_MAX, stamp_levels
from ..send import LIVE_TIMEOUT, stamp_readings
from ..comfy_graph import fill_images
from ..civitai import CivitaiClient
from ..civitai.prompt_filter import fill_public_resources, resolve_images
from ..civitai.images import IMAGE_HOST, is_image_address, is_public_address
from ..gallery import IMAGES_PER_REQUEST, NSFW, SAFE, filter_images, mm_images_page_size, nsfw_mode
from .common import failed, gate, streams_status
from ..console import say

# How many batches of 100 "Download More Images" asks Civitai for, at most,
# while every one holds only images already stored.
LOAD_MORE_BATCHES = 5


def gallery_switches(nsfw: Optional[str],
                     hide_promptless: Optional[bool]) -> Tuple[str, bool]:
    """
    The Model Manager gallery's two switches - the NSFW switch's mode
    (gallery.nsfw_mode) and whether unusable prompts are hidden: as the page
    set them, or, until it has, as the settings say. The page sends neither
    on a model's first load, so that the settings are read at all.
    """
    mode = nsfw_mode(bool(setting('model_manager_gallery_hide_nsfw')) if nsfw is None else nsfw)
    if hide_promptless is None:
        hide_promptless = setting('model_manager_hide_promptless_images')
    return mode, hide_promptless


def civitai_has_more(version: Optional[Dict[str, Any]]) -> bool:
    """
    Whether Civitai may have images of this version not stored yet: a cursor
    to the next batch, or no sign a sync ever looked - a version never
    synced, or one a bulk sync stored before it kept the cursor. A sync that
    reached the end leaves no cursor and its date.
    """
    if not version:
        return False
    return bool(version.get("next_images_cursor")) or not version.get("images_sync_last_date")


# How many batches a page may fetch from Civitai before showing what it has:
# a page of 100 needs one at most, a large one a few.
PAGE_FETCHES = 5


def gallery_page(db, version_id: int, page: int, nsfw: Any, hide_promptless: bool,
                 fetch: bool = True) -> Dict[str, Any]:
    """
    Page `page` of a version's gallery: the images stored at places
    (page - 1) * size + 1 to page * size, in gallery order, before the
    switches - which only decide which of them are drawn. A page does not
    depend on how the images came, nor on the page size they came under:
    when fewer are stored than the page reaches, the rest are fetched from
    Civitai first, in its batches of 100, until there are enough or Civitai
    has no more.

    Returns:
        images: the page's images the switches let through, judged - none
            you hid (#440);
        page: its number and size, how many images it holds, how many are
            shown, what each switch hid and how many you hid, whether more
            come after it, and the error if fetching failed - what is stored
            is shown anyway;
        images_state: the gallery's totals, for the banner.
    """
    size = mm_images_page_size()
    page = max(1, int(page or 1))
    version = db.get_version_by_id(version_id)
    stored = db.count_images_by_version([version_id]).get(version_id, 0)
    error = None
    fetches = 0
    while fetch and stored < page * size and civitai_has_more(version) and fetches < PAGE_FETCHES:
        fetches += 1
        try:
            brought = download_more(db, version)
        except Exception as e:
            error = str(e)
            say(f"Fetching images for page {page} of version {version_id} failed: {e}")
            break
        version = db.get_version_by_id(version_id)
        stored = db.count_images_by_version([version_id]).get(version_id, 0)
        # Nothing new ends it: download_more() has already passed over up to
        # LOAD_MORE_BATCHES batches of stored images to find any.
        if not brought.get("downloaded_count"):
            break

    rows = db.get_image_page(version_id, (page - 1) * size, size)
    # Your ratings first (#361): what the switches let through, and the level shown.
    ratings = db.image_ratings([row.get("id") for row in rows])
    shown, counts = filter_images(rows, nsfw, hide_promptless, ratings=ratings)
    return {
        # Judged by Civitai's data, then filled from its graph to show (#232).
        "images": stamp_readings(fill_images(stamp_levels(shown, ratings=ratings))),
        "page": {
            "number": page,
            "size": size,
            "count": len(rows),
            "shown": counts["filtered"],
            "hidden_nsfw": counts["hidden_nsfw"],
            "hidden_safe": counts["hidden_safe"],
            "hidden_promptless": counts["hidden_promptless"],
            "hidden_both": counts["hidden_both"],
            "hidden_mine": counts["hidden_mine"],
            "more": stored > page * size or civitai_has_more(version),
            "error": error,
        },
        "images_state": gallery_state(db, version_id, nsfw, hide_promptless),
    }


STILL_HOST = IMAGE_HOST
STILL_IMAGE_SECONDS = 7 * 24 * 3600
STILL_NONE_SECONDS = 24 * 3600


def still_answer(url: str, head=requests.head):
    """
    The response for /model-manager/video-still: a cached redirect to `url`
    if Civitai serves an image there, a cached 404 if it serves anything
    else. Only Civitai's image server's addresses are followed - nothing else
    is asked for, or redirected to. Civitai not answering, it is redirected
    to all the same, uncached: the check is a guard, not a gate.
    """
    if not is_image_address(url):
        return Response(status_code=400)
    try:
        reply = head(url, allow_redirects=True, timeout=15)
        kind = (reply.headers.get("Content-Type") or "").split(";")[0].strip().lower()
    except Exception as e:
        say(f"Could not check a video's still: {e}")
        return RedirectResponse(url, status_code=302, headers={"Cache-Control": "no-store"})
    if reply.status_code < 400 and kind.startswith("image/"):
        return RedirectResponse(url, status_code=302,
                                headers={"Cache-Control": f"private, max-age={STILL_IMAGE_SECONDS}"})
    return Response(status_code=404, headers={"Cache-Control": f"private, max-age={STILL_NONE_SECONDS}"})


# ------------------------------------------------- saving a Civitai image
# An image's original, fetched from Civitai and streamed on as the browser's
# own download (#130): asked for by the image's id alone, so the route can be
# made to fetch nothing but a Civitai image.

# The types a saved file is named and typed by; any other image or video is
# saved as bytes of no known kind, never typed as Civitai said.
SAVED_TYPES = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif",
               "video/mp4": "mp4", "video/webm": "webm"}
# How long Civitai may send nothing before a save ends. No limit on size: a
# long video is saved whole, however long it takes (#130, Question 12).
SAVE_STALL_SECONDS = 30
# image.civitai.com answers with one redirect, to its storage.
SAVE_REDIRECTS = 3
SAVE_CHUNK = 1 << 16
# The segment before a Civitai image address's file name, which says what to
# send - as media.mjs's CIVITAI_OPTIONS reads it.
_ADDRESS_OPTIONS = re.compile(r"/[a-z]+=[^/]*/([^/]+)$", re.IGNORECASE)


class SaveFailed(Exception):
    """Why a save could not start: said on the console, and in the answer."""


def original_address(url: str) -> str:
    """A Civitai image address asking for the upload as it was (`original=true`), as media.mjs's originalMediaUrl."""
    return _ADDRESS_OPTIONS.sub(r"/original=true/\1", url) if is_image_address(url) else url


def saved_image_address(image_id: int, db=None, client_factory: Optional[Callable] = None) -> Optional[str]:
    """
    Where image `image_id` is on Civitai's image server: its stored record's
    address, else Civitai's answer for the image - one request, for its
    address alone, whatever its data holds (a Civitai Browser image the
    library does not hold). None where neither knows it. Raises SaveFailed
    when Civitai cannot be asked.
    """
    try:
        record = next(iter((db or get_models_db()).filled_records([int(image_id)])), None)
    except Exception as e:
        raise SaveFailed(f"could not read the library's record of the image: {e}")
    if record and record.get("url"):
        return record["url"]
    client = None
    try:
        client = (client_factory or CivitaiClient.from_settings)()
        # As Send asks for a Civitai Browser image: no waiting out a rate
        # limit, a short limit on the request (send.fetch_civitai_image).
        client.wait_on_rate_limit = False
        client.REQUEST_TIMEOUT = LIVE_TIMEOUT
        client.turn_timeout = LIVE_TIMEOUT
        with client.once():
            image = client.get_image(int(image_id))
    except Exception as e:
        raise SaveFailed(f"could not ask Civitai for the image: {e}")
    finally:
        if client is not None:
            client.close()
    return (image or {}).get("url") or None


def open_original(url: str, get: Callable = requests.get, public: Callable = is_public_address):
    """
    Civitai's answer for `url`, streaming, asked with no encoding so the
    bytes come as stored, and its redirects followed by hand: at most
    SAVE_REDIRECTS, each to an https host whose address is public. Any host,
    so a move of Civitai's storage is followed (model_manager/civitai/AGENTS.md,
    "image.civitai.com answers each address with one redirect"); never a
    machine on the WebUI's own network. Raises SaveFailed.
    """
    if not is_image_address(url):
        raise SaveFailed("the address is not Civitai's image server")
    address, hops = url, 0
    while True:
        try:
            response = get(address, stream=True, allow_redirects=False, timeout=SAVE_STALL_SECONDS,
                           headers={"Accept-Encoding": "identity"})
        except Exception as e:
            raise SaveFailed(f"no answer from Civitai: {e}")
        if response.status_code not in (301, 302, 303, 307, 308):
            return response
        response.close()
        if hops == SAVE_REDIRECTS:
            raise SaveFailed(f"Civitai redirected more than {SAVE_REDIRECTS} times")
        hops += 1
        address = urljoin(address, response.headers.get("Location") or "")
        if not public(address):
            raise SaveFailed("Civitai redirected to an address that is not public")


async def stream_body(response, image_id: int = 0):
    """
    Civitai's bytes as they come, its connection closed whether they ended,
    failed or the browser stopped. Each read waits in a worker thread, the
    generator itself on the event loop, so a browser stopping cancels it
    there and its `finally` runs at once: a plain generator is held by the
    worker thread that last read it - in the original Forge's Starlette 0.27,
    until that thread's next job. A failure once the bytes have started -
    Civitai silent for SAVE_STALL_SECONDS, a cut connection - is said, and
    ends the download cut short, which the browser lists as failed.
    """
    chunks = response.iter_content(SAVE_CHUNK)
    try:
        while True:
            chunk = await run_in_threadpool(next, chunks, None)
            if chunk is None:
                return
            if chunk:
                yield chunk
    except Exception as e:
        say(f"Saving image {image_id} stopped partway: {e}")
        raise
    finally:
        response.close()


def save_answer(image_id: int, get: Callable = requests.get, lookup: Callable = saved_image_address,
                public: Callable = is_public_address):
    """
    The response for /model-manager/images/save: image `image_id`'s original
    as an attachment, `civitai-<id>.<ext>` by the type Civitai sends, streamed
    on as it comes. `Content-Encoding: identity`, so Forge's GZip middleware -
    first in both WebUIs - passes it untouched, its length kept. Any failure
    before the first byte is said on the console and answered as an error: a
    failed download shows the browser no body.
    """
    try:
        url = lookup(image_id)
        if not url:
            say(f"Could not save image {image_id}: Civitai has no such image")
            return JSONResponse({"success": False, "error": f"Civitai has no image {image_id}"}, status_code=404)
        response = open_original(original_address(url), get=get, public=public)
        kind = (response.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if response.status_code != 200 or not kind.startswith(("image/", "video/")):
            response.close()
            raise SaveFailed(f"Civitai answered {response.status_code} with {kind or 'no type'}, not the image")
    except SaveFailed as e:
        say(f"Could not save image {image_id}: {e}")
        return JSONResponse({"success": False, "error": str(e)}, status_code=502)
    extension = SAVED_TYPES.get(kind)
    headers = {"Content-Disposition": f'attachment; filename="civitai-{int(image_id)}.{extension or "bin"}"',
               "Content-Encoding": "identity", "X-Content-Type-Options": "nosniff"}
    length = response.headers.get("Content-Length") or ""
    # A length only for the bytes as stored: an encoded answer is decoded on the way.
    if length.isdigit() and not response.headers.get("Content-Encoding"):
        headers["Content-Length"] = length
    return StreamingResponse(stream_body(response, image_id), media_type=kind if extension else "application/octet-stream",
                             headers=headers)


def gallery_state(db, version_id: int, nsfw: Any, hide_promptless: bool) -> Dict[str, Any]:
    """The gallery's totals, as the banner states them, over every stored image."""
    mode = nsfw_mode(nsfw)
    counts = db.get_image_counts(version_id, max_nsfw_level=SFW_MAX if mode == SAFE else None,
                                 require_prompt=hide_promptless,
                                 min_nsfw_level=SFW_MAX if mode == NSFW else None)
    record = db.get_version_by_id(version_id)
    return {
        "version_id": version_id,
        "next_cursor": record.get("next_images_cursor") if record else None,
        "sync_date": record.get("images_sync_last_date") if record else None,
        "total_count": counts["total"],
        "filtered_count": counts["filtered"],
        "hidden_count": counts["hidden"],
        "hidden_nsfw": counts["hidden_nsfw"],
        "hidden_safe": counts["hidden_safe"],
        "hidden_promptless": counts["hidden_promptless"],
        "hidden_both": counts["hidden_both"],
        "hidden_mine": counts["hidden_mine"],
        "nsfw_count": counts["nsfw_count"],
        "safe_count": counts["safe_count"],
        "promptless_count": counts["promptless_count"],
        "promptless_total": counts["promptless_total"],
        "nsfw_images": mode,
        "hide_promptless_images": hide_promptless,
    }


def download_more(db, version: Dict[str, Any], client: Optional[CivitaiClient] = None,
                  limit: int = IMAGES_PER_REQUEST) -> Dict[str, Any]:
    """
    Fetch the next batch of a version's images from Civitai, and store those
    not stored already, on a page of their own after the last.

    Args:
        version: The version's library row, for its id and cursor.
        client: The caller's Civitai client, left open: a press that asks for
            several versions (#502). None, one of its own.
        limit: How many images a batch asks for, 100 at most.

    Returns:
        images (the new ones, judged), next_cursor, downloaded_count, and a
        message when nothing new came.
    """
    version_id = version["id"]
    cursor = version.get("next_images_cursor")

    # Only images not already stored are new. A version whose first
    # page a bulk sync stored has no cursor - the sync used not to
    # keep one - so the first batch asked for is the one it already
    # has: that batch is passed over and the next one asked for. It
    # used to be stored again under a new page number, and the click
    # showed nothing new.
    stored = db.get_image_ids(version_id)
    own = None if client else CivitaiClient.from_settings()
    client = client or own
    try:
        for _ in range(LOAD_MORE_BATCHES):
            result = client.get_model_images(
                version_id=version_id,
                cursor=cursor,
                limit=limit
            )
            new_images = [img for img in result.get("images", [])
                          if img.get("id") not in stored]
            next_cursor = result.get("next_cursor")
            if new_images or not next_cursor:
                break
            cursor = next_cursor
        # The resources Civitai's public meta lists by version alone, filled
        # before they are stored (0.92.9). The public meta is all there is:
        # the website route is asked no more (#459).
        fill_public_resources(client, new_images)
    finally:
        if own:
            own.close()

    if not new_images:
        # Nothing new: at the end of the gallery, or still among
        # images already stored after LOAD_MORE_BATCHES batches, in
        # which case the next click carries on from there.
        db.update_version_images_state(version_id, next_cursor)
        return {
            "images": [],
            "next_cursor": next_cursor,
            "downloaded_count": 0,
            "message": ("Only images already downloaded so far" if next_cursor
                        else "No more images available"),
        }

    # A page of its own, after the last one stored: the gallery orders
    # by page, then by Civitai's position within it. The number used
    # to come from the image count - reading every image to count
    # them - and fell back onto the last page's number whenever that
    # count was not a multiple of 100, interleaving the two batches.
    page_number = db.get_cached_page_count(version_id) + 1

    # Store images in database
    db.store_images(version_id, page_number, new_images)

    # Update cursor and sync date
    db.update_version_images_state(version_id, next_cursor)

    say(f"Downloaded {len(new_images)} more images for version {version_id} "
          f"(page {page_number}, has_more: {next_cursor is not None})")

    return {
        "images": stamp_readings(stamp_levels(
            resolve_images(new_images), ratings=db.image_ratings([image.get("id") for image in new_images]))),
        "next_cursor": next_cursor,
        "downloaded_count": len(new_images),
    }


def register(app: FastAPI):
    """Attach this module's endpoints to the app.

    The ones that wait on Civitai, or on a sync, are plain `def`, not `async
    def`. This app is the WebUI's own, and it serves every request from one
    event loop: an async handler runs on that loop, and one that blocks in
    `requests` holds it, so every other request in the WebUI - Gradio's
    included - waits until Civitai answers. FastAPI runs a plain `def` handler
    on a worker thread instead. tests/py/loop_test.py holds this in place.
    """
    @app.get("/model-manager/images/gallery-page")
    @gate("model_manager")
    @streams_status
    def get_gallery_page(version_id: int, page: int = 1,
                         nsfw_images: Optional[str] = None,
                         hide_promptless_images: Optional[bool] = None):
        """
        Page `page` of a version's gallery, fetching from Civitai what the
        library lacks to fill it - see gallery_page(). A plain def: it can
        wait on Civitai.

        Args:
            version_id: Civitai version ID.
            page: Which page, from 1.
            nsfw_images, hide_promptless_images: The switches - the NSFW
                switch's mode (gallery.NSFW_MODES); the settings decide either
                one not sent.
        """
        try:
            nsfw, hide_promptless = gallery_switches(nsfw_images, hide_promptless_images)
            return JSONResponse({"success": True, **gallery_page(
                get_models_db(), version_id, page, nsfw, hide_promptless)})
        except Exception as e:
            return failed(e, "Gallery page error")

    @app.get("/model-manager/video-still")
    @gate("any")
    def video_still(url: str = ""):
        """
        A video card's still, checked: a redirect to Civitai's still when it
        is an image, a 404 when it is not. Civitai's still of a video
        (`anim=false`) is now and then the whole original instead - a 32 MB
        MP4 for 1 video in 80 - which the browser downloaded in full as the
        poster, and could not draw. Only the headers are asked for here; the
        browser fetches the image from Civitai as before. The answer is
        remembered by the browser (Cache-Control): a week for an image, a day
        for none, so a still Civitai makes later is picked up. A plain def:
        it waits on Civitai.
        """
        return still_answer(url)

    @app.get("/model-manager/images/save")
    @gate("any")
    def save_image(image_id: int):
        """
        A Civitai image's original, saved as the browser's own download
        (#130): found by its id alone - in the library's stored record, else
        by asking Civitai - and streamed on from Civitai as it comes. A plain
        def: it waits on Civitai.
        """
        return save_answer(image_id)
