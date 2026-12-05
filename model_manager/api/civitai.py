"""
Standing between the browser and Civitai.

Searching, streaming results as they qualify, fetching a model, its images,
downloading a file, tags, and the enum lists the filters are built from.

Nothing here touches the local library except to mark what is already owned.
"""
import hashlib
import json
import re
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional
from fastapi import FastAPI, Form
from fastapi.responses import JSONResponse, StreamingResponse

from ..db import get_models_db
from ..forge_host import setting
from ..model_dirs import held_here
from ..civitai import random_draw
from ..civitai.prompt_filter import fill_public_resources, resolve_images
from ..civitai import (
    CivitaiClient,
    CivitaiRateLimitError,
    decode_filter_token,
    enrich_images_with_generation_data,
    iter_models_with_usable_prompts,
    iter_random_models,
    paid_access_info,
    search_models_with_usable_prompts,
    size_range_check,
)
from ..civitai.client import tell
from ..civitai.licensing import versions_on_site_only
from ..version_order import newest_first
from .annotations import (annotate_image_levels, annotate_local_ownership, annotate_paid_access,
                          annotate_version_order, has_newer_version, held_model_ids, held_versions,
                          ownership)
from ..nsfw import image_id, stamp_levels
from ..send import stamp_readings
from ..comfy_graph import fill_images
from ..gallery import cb_images_page_size
from ..gallery import ALL, filter_images
from .images import PAGE_FETCHES

# The most Civitai's /images gives one request, whatever limit it is sent:
# 150, 200 and 201 all came back as 100.
CIVITAI_IMAGES_PER_REQUEST = 100
from .prompts import PROMPT_CHECK_WORKERS, inspect_models
from .common import card_size, failed, gate, streams_status
from ..console import say, say_failure
from ..remembered import Remembered

# Cached Civitai enums (model types, base models). They change only when
# Civitai ships a new base model, and the browser asks for them on every tab
# load, so serve them from memory and refresh a few times a day.
_enums_cache: Optional[Dict[str, List[str]]] = None
_enums_cached_at: float = 0.0
_enums_lock = threading.Lock()
ENUMS_TTL_SECONDS = 6 * 60 * 60

# A filtered page is filled from as many searches as it takes, up to this
# many - with no bound under a Fill each page setting: the SFW one with the
# SFW check, the paid one under Only (#437). Only the free checks can need
# them - the size filter, hiding the library's models (#217) and the paid
# switch (#385, #437): a narrow range, a search the library or a paid
# creator mostly fills, or one where paid models are rare and only those are
# kept, is bounded by the search calls, not the checks. So is the fill of a
# search that includes NSFW models (#424), which checks nothing.
MAX_FILTER_SEARCHES = 5
# Civitai's largest search page. The free checks ask for the most they can
# per call, since each call is the whole cost of checking a batch.
SIZE_FILTER_BATCH = 100

# The paid switch's parts a search can be sent with (#437); no part is Show.
PAID_MODES = ("hide", "only")


def _paid_shown(model) -> bool:
    """
    Whether the version a card shows - the newest published (#463,
    `newest_first`), not Civitai's first - is paid or Early Access (#385),
    read as the card's own badge reads it.
    """
    versions = model.get("modelVersions") or []
    return bool(versions) and paid_access_info(newest_first(versions)[0]) is not None


def _paid_any(model) -> bool:
    """
    Whether any version the search lists for the model is paid or Early
    Access (#437) - with a Base Model picked, Civitai lists only the versions
    on it - each read as the card's badge reads one. A model with no versions
    is free.
    """
    return any(paid_access_info(version) is not None for version in model.get("modelVersions") or [])


def _paid_mode(paid: str, hide_paid: bool) -> str:
    """
    The paid switch's part a search was sent with (#437): `paid`, "hide" or
    "only", any other value Show; or, from a page loaded before the switch,
    the Hide box (`hide_paid`), which `paid` outranks when both come.
    """
    if paid:
        return paid if paid in PAID_MODES else ""
    return "hide" if hide_paid else ""


def _passed_over_as_paid(paid: str) -> Optional[Callable[[Dict[str, Any]], bool]]:
    """
    What the filter loop passes over for the paid switch, as its `paid`
    argument: under Hide a model whose shown version is paid (#385), under
    Only a model with no paid version (#437); under Show nothing is asked.
    """
    if paid == "hide":
        return _paid_shown
    if paid == "only":
        return lambda model: not _paid_any(model)
    return None


def _filter_options(client, *, require_prompt, sfw_only, nsfw, size_check,
                    limit, min_usable, fill_page=False, leave_out=(), keep_held=None, paid="",
                    paid_fill_page=False):
    """
    The filter loop's arguments for the filters asked for.

    "Only Show Models with SFW images" means nothing once NSFW models are included, so it
    is ignored then, whatever the request says - the browser greys it out,
    and this is the same rule on the server's side.

    A filter that checks models one at a time stops a page on a 429 rather
    than sitting out Retry-After: most models fail the SFW check, so it makes
    the most requests of anything here, and a page it cuts short can be
    resumed.

    `fill_page` is "Fill each page with models when hiding NSFW models". It
    lifts the per-page limits on checks and searches while the SFW check is
    on, so a page runs until it is full or Civitai has no more to give. The
    429 stop above still applies, and is then the only thing that ends a page
    early. `paid_fill_page` is "Fill each page with models when keeping only
    paid ones" (#437): under Only it lifts the limit on searches - the whole
    loop's, so the size range and the library's models beside it go as far -
    and stops a page on a 429 as the SFW check does, where the client would
    wait each one out. The limit on checks stays the checks' own.

    `leave_out` is the ids of the models the library holds, with "Hide models
    in my library" ticked (#217): free like the size filter, and asked first.
    `keep_held` keeps one of them Civitai has a newer version of (#386).
    `paid` is the paid switch's part (#385, #437): Hide passes over a model
    whose shown version is paid, Only one with no paid version; free too,
    and asked next.

    Returns:
        (whether the SFW check is on, the loop's keyword arguments)
    """
    sfw = bool(sfw_only and not nsfw)
    costly = require_prompt or sfw
    paid_unbounded = paid == "only" and bool(paid_fill_page)
    if costly or paid_unbounded:
        client.wait_on_rate_limit = False

    inspect_many = (
        (lambda models: inspect_models(client, models, want_prompts=require_prompt,
                                       want_sfw=sfw, min_usable=min_usable))
        if costly else None
    )
    unbounded = sfw and fill_page
    return sfw, dict(
        inspect_many=inspect_many,
        page_size=limit,
        max_checks=None if unbounded else max(limit * 4, 20),
        batch_size=max(limit * 2, 20) if costly else SIZE_FILTER_BATCH,
        workers=PROMPT_CHECK_WORKERS,
        accept=size_check,
        max_searches=None if unbounded or paid_unbounded else MAX_FILTER_SEARCHES,
        leave_out=leave_out,
        keep_held=keep_held,
        paid=_passed_over_as_paid(paid),
    )


def _fill_page_setting() -> bool:
    """Whether "Fill each page with models when hiding NSFW models" is on."""
    return bool(setting('model_manager_civitai_sfw_fill_page'))


def _paid_fill_page_setting() -> bool:
    """Whether "Fill each page with models when keeping only paid ones" is on (#437)."""
    return bool(setting('model_manager_civitai_paid_fill_page'))


def _nsfw_fill_page_setting() -> bool:
    """Whether "Fill each page with models when including NSFW models" is on (#424)."""
    return bool(setting('model_manager_civitai_nsfw_fill_page'))


class _KeepsRateLimit:
    """
    The client for the NSFW fill's searches, keeping the rate-limit error one
    raised. The filter loop stops on it and says only that it happened; the
    page should read the error's own words, as one search shows them - a 429
    with Civitai's wait, or the extension's own queue, which never asked
    Civitai (#208, #424).
    """
    def __init__(self, client):
        self._client = client
        self.limited: Optional[CivitaiRateLimitError] = None

    def search_models(self, **kwargs):
        try:
            return self._client.search_models(**kwargs)
        except CivitaiRateLimitError as e:
            self.limited = e
            raise


def _filter_stats(summary, *, require_prompt, sfw, size_check, min_usable, hide_owned=False,
                  paid=""):
    """What a filtered page passed over, for the browser's status line."""
    return {
        "checked": summary["checked"],
        "dropped": summary["dropped"],
        "unsafe": summary["unsafe"],
        "failed": summary["failed"],
        "rejected": summary["rejected"],
        "inLibrary": summary["in_library"],
        "paid": summary["paid"],
        "promptFilter": require_prompt,
        "sfwFilter": sfw,
        "sizeFilter": size_check is not None,
        "libraryFilter": hide_owned,
        "paidFilter": bool(paid),
        "budgetReached": summary["budget_reached"],
        "rateLimited": summary["rate_limited"],
        "minUsable": min_usable,
    }


@dataclass
class _Search:
    """
    What both searches start from - the plain one and the streaming one used
    to build each piece of it themselves.
    """
    limit: int                              # the page size
    card_width: int
    card_height: int
    params: Dict[str, Any]                  # Civitai's search parameters
    min_usable: int                         # usable images that make a model count
    size_check: Optional[Callable]          # None: no size filter
    hide_owned: bool = False                # Hide models in my library (#217)
    paid: str = ""                          # the paid switch's part, "hide" or "only"; "" is Show (#385, #437)

    def options(self, client, *, require_prompt: bool, sfw_only: bool):
        """
        (whether the SFW check is on, the filter loop's arguments) - _filter_options().

        The models the library holds, with their held versions, are read once
        for the request, by the rule a draw leaves them out by. One Civitai
        lists a newer version of stays (#386), by the New version badge's
        rule. A read that fails fails the search, as each card's Owned badge,
        reading the same rows, would.
        """
        held = held_versions(get_models_db()) if self.hide_owned else {}
        every_held = set().union(*held.values()) if held else set()
        return _filter_options(client, require_prompt=require_prompt, sfw_only=sfw_only,
                               nsfw=self.params["nsfw"], size_check=self.size_check, limit=self.limit,
                               min_usable=self.min_usable, fill_page=_fill_page_setting(),
                               leave_out=set(held),
                               keep_held=(lambda model: has_newer_version(model, every_held)) if held else None,
                               paid=self.paid, paid_fill_page=_paid_fill_page_setting())

    def stats(self, summary, *, require_prompt: bool, sfw: bool):
        """What a filtered page passed over - _filter_stats()."""
        return _filter_stats(summary, require_prompt=require_prompt, sfw=sfw,
                             size_check=self.size_check, min_usable=self.min_usable,
                             hide_owned=self.hide_owned, paid=self.paid)


def _search(*, query, types, base_models, nsfw, sort, period, tag, checkpoint_type,
            min_size_gb, max_size_gb, limit, hide_owned=False, paid="") -> _Search:
    """A search as both endpoints read it: the page size the setting gives when
    none is asked for, the card size, and the comma-separated lists split."""
    def split(values):
        return [v.strip() for v in values.split(",") if v.strip()] if values else None

    card_width, card_height = card_size('model_manager_civitai_card_size')
    return _Search(
        limit=limit if limit > 0 else int(setting('model_manager_civitai_page_size')),
        card_width=card_width, card_height=card_height,
        params=dict(query=query, types=split(types), base_models=split(base_models), sort=sort,
                    period=period, nsfw=nsfw, tag=tag, checkpoint_type=checkpoint_type),
        min_usable=max(int(setting('model_manager_civitai_min_prompt_images')), 1),
        size_check=size_range_check(min_size_gb, max_size_gb),
        hide_owned=hide_owned,
        paid=paid,
    )


def _ids(text: str) -> List[int]:
    """
    Comma-separated ids, each once, in the order given; anything else in the
    list is passed over - a digit that is not 0 to 9 ("²" passes isdigit and
    int() refuses it), or more digits than any id has.
    """
    return list(dict.fromkeys(int(i.strip()) for i in (text or "").split(",")
                              if re.fullmatch(r"[0-9]{1,18}", i.strip())))


def _shown_files(text: str) -> Dict[int, List[Dict[str, Any]]]:
    """
    The files a page shows, as it sends them to be judged (#460) - {version
    id: [[file id, SHA-256, BLAKE3], ...]} - as a Civitai answer lists them:
    {version id: [{"id", "hashes"}]}. Anything else in the list is passed
    over; text that is not such an object raises ValueError.
    """
    try:
        data = json.loads(text or "{}")
    except (ValueError, RecursionError) as e:
        raise ValueError(f"not JSON: {e}")
    if not isinstance(data, dict):
        raise ValueError("not an object of versions")
    shown: Dict[int, List[Dict[str, Any]]] = {}
    for version_id, files in data.items():
        if not re.fullmatch(r"[0-9]{1,18}", str(version_id)) or not isinstance(files, list):
            continue
        shown[int(version_id)] = [
            {"id": entry[0] if isinstance(entry[0], int) and not isinstance(entry[0], bool) else None,
             "hashes": {kind: value for kind, value in (("SHA256", entry[1]), ("BLAKE3", entry[2]))
                        if isinstance(value, str) and value}}
            for entry in files if isinstance(entry, list) and len(entry) == 3]
    return shown


def _count(ids: List[int], what: str) -> str:
    """"3 models", "1 version": how many, for what the route says while it waits."""
    return f"{len(ids):,} {what}{'' if len(ids) == 1 else 's'}"


def _annotate(models: List[Dict[str, Any]]) -> None:
    """What a card shows besides Civitai's own: whether the library holds it,
    what is paid, each image's level, and its versions' order."""
    annotate_version_order(models)
    annotate_local_ownership(get_models_db(), models)
    annotate_paid_access(models)
    annotate_image_levels(models)


# Each version's price under Only (#437), as the website's route answered it:
# version id -> (answer, when asked), at most PRICES_MOST, for PRICE_TTL
# seconds, for the key they were asked with (hashed): a new key starts anew,
# as ownership.py keeps the versions an account bought. Not known is never
# kept - the next ask tries again.
PRICE_TTL = 300.0
PRICES_MOST = 2000
_prices: Dict[str, Any] = {"key": None, "answers": Remembered(PRICES_MOST)}
_prices_lock = threading.Lock()


def _past(when: Optional[str], now: datetime) -> bool:
    """Whether an ISO time Civitai gave - "2026-10-11T12:46:06.261Z" - is before now; unreadable is not."""
    if not isinstance(when, str) or not when:
        return False
    try:
        moment = datetime.fromisoformat(when.replace("Z", "+00:00"))
    except ValueError:
        return False
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment < now


def _price_of(access: Optional[Dict[str, Any]], now: datetime) -> Dict[str, Any]:
    """
    One version's price as the page draws it, from the website's paidAccess:
    {"paid": False} once it is no longer paid - no paidAccess, or Early
    Access whose end has passed, which the route still answers with its old
    terms while the public API calls it free (2026-11-30) - else its download
    price now, a sale's list price, percent and end, the generation terms,
    blue Buzz, and when Early Access ends. A sale whose end has passed is
    no sale, for the same reason.
    """
    if not isinstance(access, dict) or _past(access.get("endsAt"), now):
        return {"paid": False}

    def price(terms):
        value = ((terms or {}).get("download") or {}).get("price")
        return value if isinstance(value, (int, float)) and not isinstance(value, bool) else None

    terms = access.get("terms") or {}
    generation = terms.get("generation") if isinstance(terms.get("generation"), dict) else None
    sale = access.get("sale") if isinstance(access.get("sale"), dict) else None
    if sale and _past(sale.get("endsAt"), now):
        sale = None
    answer = {
        "paid": True,
        "price": price(terms),
        "ends_at": access.get("endsAt") or None,
        "generation": None if generation is None else {
            "free": bool(generation.get("free")),
            "price": generation.get("price"),
            "tries": generation.get("trialLimit"),
        },
        "blue_buzz": bool(terms.get("acceptsBlueBuzz")),
        "list_price": None,
        "sale_percent": None,
        "sale_ends_at": None,
    }
    if sale:
        listed = price(sale.get("listTerms"))
        if listed is not None and listed != answer["price"]:
            answer["list_price"] = listed
        if sale.get("discountType") == "Percent":
            answer["sale_percent"] = sale.get("discountAmount")
        answer["sale_ends_at"] = sale.get("endsAt") or None
    return answer


def version_prices(client, version_ids: List[int],
                   now: Callable[[], float] = time.monotonic) -> Optional[Dict[int, Dict[str, Any]]]:
    """
    {version id: price} for those Civitai answered, each kept PRICE_TTL
    seconds; None without an API key, when nothing is asked.
    """
    if not getattr(client, "api_key", None):
        return None
    key = hashlib.sha256(client.api_key.encode("utf-8")).hexdigest()
    with _prices_lock:
        if _prices["key"] != key:
            _prices.update(key=key, answers=Remembered(PRICES_MOST))
        answers = _prices["answers"]
    ids = list(dict.fromkeys(int(v) for v in version_ids))
    # Read once each: another request may drop one between asking and reading.
    known = {i: answers.get(i) for i in ids}
    stale = [i for i, entry in known.items() if entry is None or now() - entry[1] > PRICE_TTL]
    if stale:
        found = client.get_version_access(stale)
        wall = datetime.now(timezone.utc)
        for i in stale:
            known[i] = None
            if i in found:
                known[i] = answers[i] = (_price_of(found[i], wall), now())
    return {i: entry[0] for i, entry in known.items() if entry is not None}


def register(app: FastAPI):
    """Attach this module's endpoints to the app.

    The ones that wait on Civitai, or on a sync, are plain `def`, not `async
    def`. This app is the WebUI's own, and it serves every request from one
    event loop: an async handler runs on that loop, and one that blocks in
    `requests` holds it, so every other request in the WebUI - Gradio's
    included - waits until Civitai answers. FastAPI runs a plain `def` handler
    on a worker thread instead. tests/py/loop_test.py holds this in place.
    """
    @app.get("/model-manager/civitai/models")
    @gate("civitai_browser")
    def civitai_search_models(
        query: str = "",
        types: str = "",          # Comma-separated: Checkpoint,LORA,etc
        base_models: str = "",    # Comma-separated: SD 1.5,SDXL,etc
        nsfw: bool = False,
        sort: str = "Most Downloaded",
        period: str = "AllTime",
        tag: str = "",
        checkpoint_type: str = "",  # Trained or Merge; checkpoints only
        cursor: str = "",         # Cursor for pagination (empty = first page)
        require_prompt: bool = False,  # Only models with usable-prompt images
        sfw_only: bool = False,   # Only models whose first images are all SFW
        min_size_gb: float = 0,   # Latest version's primary file; 0 = no bound
        max_size_gb: float = 0,
        limit: int = 0,  # 0 = use setting
        hide_owned: bool = False,  # leave out the models the library holds (#217)
        paid: str = "",           # the paid switch: "hide" or "only"; anything else is Show (#437)
        hide_paid: bool = False,   # Hide, from a page loaded before the switch (#385); `paid` outranks it
    ):
        """
        Search Civitai models with local ownership detection.

        Uses cursor-based pagination. Pass cursor from previous response's nextCursor.
        Returns models from Civitai with ownership indicators for locally owned versions.
        """
        try:
            search = _search(query=query, types=types, base_models=base_models, nsfw=nsfw, sort=sort,
                             period=period, tag=tag, checkpoint_type=checkpoint_type,
                             min_size_gb=min_size_gb, max_size_gb=max_size_gb, limit=limit,
                             hide_owned=hide_owned, paid=_paid_mode(paid, hide_paid))
            client = CivitaiClient.from_settings()
            filter_stats = None
            try:
                sfw, options = search.options(client, require_prompt=require_prompt, sfw_only=sfw_only)
                if require_prompt or sfw or search.size_check or search.hide_owned or search.paid:
                    # Civitai can filter on none of these, so models are
                    # checked locally and the page is filled from what
                    # survives.
                    filtered = search_models_with_usable_prompts(
                        client, search.params, None,
                        start_token=cursor if cursor else None,
                        **options,
                    )
                    items = filtered["models"]
                    next_cursor = filtered["nextCursor"]
                    filter_stats = search.stats(filtered, require_prompt=require_prompt, sfw=sfw)
                elif search.params["nsfw"] and _nsfw_fill_page_setting():
                    # For a search with words, Civitai picks a page's worth of
                    # matches and then leaves out those it keeps from lists that
                    # include NSFW, so the page comes back short (#424). The
                    # loop, with no check, asks for the next ones until it is
                    # full. A rate limit stays an error, as one request's is.
                    kept = _KeepsRateLimit(client)
                    filled = search_models_with_usable_prompts(
                        kept, search.params, None, search.limit,
                        start_token=cursor if cursor else None,
                        batch_size=search.limit, max_searches=MAX_FILTER_SEARCHES,
                    )
                    if filled["rate_limited"]:
                        raise kept.limited or CivitaiRateLimitError()
                    items = filled["models"]
                    next_cursor = filled["nextCursor"]
                else:
                    # Un-ticking the filter mid-listing can hand us a filter
                    # token; Civitai would reject it, so unwrap the real cursor
                    plain_cursor, _ = decode_filter_token(cursor if cursor else None)
                    result = client.search_models(**search.params, limit=search.limit, cursor=plain_cursor)
                    items = result.get("items", [])
                    next_cursor = result.get("nextCursor")
            finally:
                client.close()

            _annotate(items)
            return JSONResponse({
                "success": True,
                "models": items,
                "nextCursor": next_cursor,
                "pageSize": search.limit,
                "cardWidth": search.card_width,
                "cardHeight": search.card_height,
                "filterStats": filter_stats,
            })

        except Exception as e:
            return failed(e, "Civitai search error")

    @app.get("/model-manager/civitai/models/stream")
    @gate("civitai_browser")
    async def civitai_search_models_stream(
        query: str = "",
        types: str = "",
        base_models: str = "",
        nsfw: bool = False,
        sort: str = "Most Downloaded",
        period: str = "AllTime",
        tag: str = "",
        checkpoint_type: str = "",
        cursor: str = "",
        require_prompt: bool = True,
        sfw_only: bool = False,
        min_size_gb: float = 0,
        max_size_gb: float = 0,
        limit: int = 0,
        hide_owned: bool = False,
        paid: str = "",
        hide_paid: bool = False,
    ):
        """
        Search Civitai with the usable-prompt or size filter, streaming results.

        A filtered page can take a while to fill: prompt checks cost API calls,
        and a narrow size range can take several searches.
        This emits newline-delimited JSON as the work happens, letting the UI
        show each model the moment it qualifies instead of waiting for the
        whole page:

            {"type": "meta",     ...}                 once, first
            {"type": "progress", "checked", ...}      periodically
            {"type": "model",    "model": {...}}      per qualifying model
            {"type": "done",     "nextCursor", ...}   once, last
            {"type": "error",    "error": "..."}      on failure

        Results and paging are identical to the non-streaming endpoint.
        """
        search = _search(query=query, types=types, base_models=base_models, nsfw=nsfw, sort=sort,
                         period=period, tag=tag, checkpoint_type=checkpoint_type,
                         min_size_gb=min_size_gb, max_size_gb=max_size_gb, limit=limit,
                         hide_owned=hide_owned, paid=_paid_mode(paid, hide_paid))

        def generate():
            client = CivitaiClient.from_settings()
            try:
                yield json.dumps({
                    "type": "meta",
                    "pageSize": search.limit,
                    "cardWidth": search.card_width,
                    "cardHeight": search.card_height,
                    "minUsable": search.min_usable,
                }) + "\n"

                sfw, options = search.options(client, require_prompt=require_prompt, sfw_only=sfw_only)
                for kind, payload in iter_models_with_usable_prompts(
                    client, search.params, None,
                    start_token=cursor if cursor else None,
                    **options,
                ):
                    if kind == "model":
                        _annotate([payload])
                        yield json.dumps({"type": "model", "model": payload}) + "\n"
                    elif kind == "progress":
                        yield json.dumps({"type": "progress", **payload}) + "\n"
                    elif kind == "done":
                        yield json.dumps({
                            "type": "done",
                            "nextCursor": payload["nextCursor"],
                            "filterStats": search.stats(payload, require_prompt=require_prompt, sfw=sfw),
                        }) + "\n"

            except Exception as e:
                say_failure(f"Civitai stream error: {e}")
                yield json.dumps({"type": "error", "error": str(e)}) + "\n"
            finally:
                client.close()

        return StreamingResponse(
            generate(),
            media_type="application/x-ndjson",
            # proxies and buffering layers would otherwise hold the whole
            # response back, defeating the point of streaming
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.get("/model-manager/civitai/models/random")
    @gate("civitai_browser")
    async def civitai_random_models(
        types: str = "",
        base_models: str = "",
        nsfw: bool = False,
        period: str = "AllTime",
        tag: str = "",
        checkpoint_type: str = "",
        limit: int = 0,
    ):
        """
        "I'm feeling lucky": a page of models drawn at random from those
        Civitai's own filters allow (civitai/random_draw.py), streamed as the
        draw goes, since a narrow filter can take a dozen requests:

            {"type": "meta",     ...}                       once, first
            {"type": "progress", "asked", "found", ...}     before each request
            {"type": "done",     "models", "draw": {...}}   once, last
            {"type": "error",    "error": "..."}            on failure

        It takes no text query and no sort - a query ignores the ids a draw
        asks for - and none of the filters checked here (prompts, SFW images,
        file size), which would cost requests per model. It leaves out the
        models the draws before it showed, under the same filters, and those
        the library has (#191); "done" says how many of each.
        """
        search = _search(query="", types=types, base_models=base_models, nsfw=nsfw, sort="",
                         period=period, tag=tag, checkpoint_type=checkpoint_type,
                         min_size_gb=0, max_size_gb=0, limit=limit)
        filters = {name: value for name, value in search.params.items() if name not in ("query", "sort")}

        def generate():
            client = CivitaiClient.from_settings()
            # A 429 ends the draw with what it found, rather than sitting out
            # Retry-After with the page saying nothing.
            client.wait_on_rate_limit = False
            try:
                yield json.dumps({
                    "type": "meta",
                    "pageSize": search.limit,
                    "cardWidth": search.card_width,
                    "cardHeight": search.card_height,
                }) + "\n"
                shown = random_draw.shown_for(filters)
                try:
                    library = held_model_ids(get_models_db())
                except Exception as e:
                    say(f"Could not read the library's models, so a draw keeps them in: {e}")
                    library = set()
                for kind, payload in iter_random_models(client, filters, search.limit,
                                                        leave_out=shown | library):
                    if kind == "progress":
                        yield json.dumps({"type": "progress", **payload}) + "\n"
                    elif kind == "done":
                        models = payload.pop("models")
                        random_draw.remember_shown(filters, [m["id"] for m in models if m.get("id") is not None])
                        payload.update(shown_before=len(shown - library), in_library=len(library),
                                       shown_total=len(random_draw.shown_for(filters) - library))
                        _annotate(models)
                        yield json.dumps({"type": "done", "models": models, "draw": payload}) + "\n"
            except Exception as e:
                say_failure(f"Civitai random draw error: {e}")
                yield json.dumps({"type": "error", "error": str(e)}) + "\n"
            finally:
                client.close()

        return StreamingResponse(
            generate(),
            media_type="application/x-ndjson",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.post("/model-manager/civitai/models/random/forget")
    @gate("civitai_browser")
    def civitai_random_forget():
        """Start over: forget the models the draws have shown, so they can be drawn again (#191)."""
        random_draw.forget_shown()
        return {"success": True}

    @app.get("/model-manager/civitai/usage")
    @gate("downloads")
    def civitai_usage(versions: str = ""):
        """
        Which of these versions Civitai allows only for generating on its site
        (#229), for the Civitai Browser's cards and panel with its setting on:
        `versions` is "id:sha256" pairs, comma-separated - the file hashes the
        search gave. One lookup by hash per hundred. A version Civitai does not
        answer is left out of `versions`: unknown, never on-site only.
        """
        wanted: Dict[int, str] = {}
        for pair in versions.split(","):
            vid, _, sha = pair.strip().partition(":")
            if vid.isdigit() and len(sha) == 64:
                wanted[int(vid)] = sha
        try:
            client = CivitaiClient.from_settings()
            try:
                answer = versions_on_site_only(client, wanted) if wanted else {}
            finally:
                client.close()
            say(f"Asked Civitai which of {len(wanted)} versions allow downloads: "
                f"{sum(answer.values())} on-site only")
            return {"success": True, "versions": {str(k): v for k, v in answer.items()}}
        except Exception as e:
            return failed(e, "Civitai usage lookup error")

    @app.get("/model-manager/civitai/prices")
    @gate("civitai_browser")
    def civitai_prices(versions: str = ""):
        """
        The prices of these versions - comma-separated ids - under Only
        (#437), from the website's own route, which the public API's answers
        lack: `prices` keyed by id, each `{"paid": false}` once no longer paid
        or a price (`_price_of`); a version not answered is left out: not
        known. `no_key` when there is no API key, and nothing was asked.
        """
        ids = [int(v) for v in versions.split(",") if v.strip().isascii() and v.strip().isdigit()]
        try:
            client = CivitaiClient.from_settings()
            try:
                answer = version_prices(client, ids) if ids else {}
            finally:
                client.close()
            if answer is None:
                return {"success": True, "no_key": True, "prices": {}}
            return {"success": True, "no_key": False, "prices": {str(k): v for k, v in answer.items()}}
        except Exception as e:
            return failed(e, "Civitai price lookup error")

    @app.get("/model-manager/civitai/owned")
    @gate("civitai_browser")
    def civitai_owned(model_ids: str = "", version_ids: str = ""):
        """
        What the library holds of these models and versions, asked again by
        the page (#190): a search's answer is kept, and the library changes
        under it - a delete here or by hand, a download in the other WebUI.
        Comma-separated ids; the answer is ownership()'s, keyed by id.
        """
        def ids(text):
            return {int(i) for i in text.split(",") if i.strip().isdigit()}
        held = ownership(get_models_db(), ids(model_ids), ids(version_ids))
        return {"success": True,
                "models": {str(k): v for k, v in held["models"].items()},
                "versions": {str(k): v for k, v in held["versions"].items()}}

    # Beside the GET, which an older page still asks: Starlette tells the two
    # apart by method, as /models/by-id below.
    @app.post("/model-manager/civitai/owned")
    @gate("civitai_browser")
    def civitai_owned_shown(model_ids: str = Form(default=""), version_ids: str = Form(default=""),
                            shown: str = Form(default="{}")):
        """
        The GET's answer, with the files the page shows judged file by file
        (#460): `shown` is JSON, {version id: [[file id, SHA-256, BLAKE3],
        ...]}, each version's files as the page drew them - a held file with
        no Civitai id is compared with them by its bytes, as a search's
        answer is (annotations.ownership). In the body: a page of fifty
        models' lists runs to tens of KB, past what an address may hold
        (`model_manager/api/AGENTS.md`, "Neo's server refuses a request line
        past 64 KB").
        """
        try:
            listed = _shown_files(shown)
        except ValueError as e:
            return failed(e, "Civitai ownership: the files shown")
        held = ownership(get_models_db(), set(_ids(model_ids)), set(_ids(version_ids)), listed)
        return {"success": True,
                "models": {str(k): v for k, v in held["models"].items()},
                "versions": {str(k): v for k, v in held["versions"].items()}}

    # Beside the single lookup. Starlette tells the two apart by method: only
    # a GET of /models/by-id would be read as a model id.
    @app.post("/model-manager/civitai/models/by-id")
    @gate("civitai_browser")
    @streams_status
    def civitai_models_by_id(models: str = Form(default=""), versions: str = Form(default="")):
        """
        The models a list of ids names, whole, for the Civitai Browser's
        search box (#456): `models` and `versions`, comma-separated, in the
        body - a list long enough would pass Neo's 64 KB limit on an address.

        Which model holds each version is asked in one request a hundred
        versions (`models_of_versions`); the models, named and found, through
        the client's own batch and fallback (`get_models_or_gone`), so each
        comes with every version. What a batch leaves out is asked alone, as
        a single lookup is. No filter of the page is sent: a lookup names its
        models outright.

        Answers the models in order - those named by model:, then the
        versions' models, each once - marked up as a search's; `opens`, for
        each model reached through version:, the first version named of it;
        `missing`, the ids Civitai answered 404 for; and `unasked`, those an
        error kept from being asked.
        """
        model_ids = _ids(models)
        version_ids = _ids(versions)
        if not model_ids and not version_ids:
            return {"success": False, "error": "No model or version id to look up."}
        missing = {"models": [], "versions": []}
        unasked = {"models": [], "versions": []}
        try:
            client = CivitaiClient.from_settings()
            try:
                holder: Dict[int, int] = {}
                if version_ids:
                    holder = client.models_of_versions(version_ids)
                    left = [v for v in version_ids if v not in holder]
                    if left:
                        tell(f"Asking Civitai about {_count(left, 'version')} one at a time")
                    for version_id in left:
                        try:
                            answer = client.get_model_version(version_id)
                        except Exception as e:
                            say(f"Version {version_id} could not be asked: {e}")
                            unasked["versions"].append(version_id)
                            continue
                        if answer and answer.get("modelId"):
                            holder[version_id] = int(answer["modelId"])
                        else:
                            missing["versions"].append(version_id)
                wanted = list(dict.fromkeys(model_ids + [holder[v] for v in version_ids if v in holder]))
                found: Dict[int, Dict[str, Any]] = {}
                gone: set = set()
                if wanted:
                    tell(f"Fetching {_count(wanted, 'model')} from Civitai")
                    # Without nsfw a second batch would bring back what Civitai
                    # keeps out of its NSFW lists; what the batch leaves out is
                    # asked alone instead, as typing its id would.
                    found, gone = client.get_models_or_gone(wanted, ask_without_nsfw=False)
            finally:
                client.close()

            # What was not found is said by the ids typed: a model reached
            # through version: that Civitai has no record of, or could not be
            # asked about, is said as that version, never a model id the
            # person never typed.
            missing["models"] = [m for m in model_ids if m in gone]
            unasked["models"] = [m for m in model_ids if m not in found and m not in gone]
            for version_id in version_ids:
                if version_id in holder and holder[version_id] not in found:
                    (missing if holder[version_id] in gone else unasked)["versions"].append(version_id)
            for kind in (missing, unasked):
                kind["versions"] = [v for v in version_ids if v in set(kind["versions"])]
            shown = [found[m] for m in wanted if m in found]
            opens: Dict[str, int] = {}
            for version_id in version_ids:
                if holder.get(version_id) in found:
                    opens.setdefault(str(holder[version_id]), version_id)
            _annotate(shown)
            return {"success": True, "models": shown, "opens": opens,
                    "missing": missing, "unasked": unasked}
        except Exception as e:
            return failed(e, "Civitai lookup by id error")

    @app.get("/model-manager/civitai/models/{model_id}")
    @gate("civitai_browser")
    def civitai_get_model(model_id: int):
        """
        Get full model details from Civitai with local ownership status.
        """
        try:
            client = CivitaiClient.from_settings()
            try:
                model = client.get_model(model_id)
            finally:
                client.close()

            if not model:
                return JSONResponse(
                    {"success": False, "error": "Model not found"},
                    status_code=404
                )

            # Owned as a search card says it: the one rule (annotations.ownership).
            _annotate([model])

            return JSONResponse({
                "success": True,
                "model": model
            })

        except Exception as e:
            return failed(e, "Civitai get model error")

    @app.get("/model-manager/civitai/versions/{version_id}/images")
    @gate("civitai_browser")
    @streams_status
    def civitai_get_version_images(
        version_id: int,
        page: int = 1,
        cursor: str = "",
        nsfw_images: str = ALL,
        hide_promptless_images: bool = False,
    ):
        """
        Page `page` of a Civitai version's images, live from Civitai: the next
        `size` images after `cursor` (the first when it is empty), before the
        switches - the NSFW switch's mode (gallery.NSFW_MODES) and the prompt
        switch - which only decide which are drawn. The page carries the
        cursor to the one after it; nothing is kept here.

        It used to page a cache of every image the browser had fetched, which
        was never cleared: 16,807 images for 911 versions, 825 of them only
        the search filter's samples, with the ratings they had when fetched.

        Returns:
            images (the page's shown images, judged); page: its number, size,
            how many it holds and shows, what each switch hid and how many of
            each kind it holds, how many you hid (hidden_mine, in no switch's
            number), whether more come after it, and the error if Civitai
            failed part-way; next_cursor, for the page after.
        """
        try:
            size = cb_images_page_size()
            page = max(1, int(page or 1))
            images, next_cursor, error = [], cursor or None, None
            client = CivitaiClient.from_settings()
            try:
                # Civitai gives at most 100 a request, and sometimes fewer
                # with more to come, so a page asks until it is full.
                for fetch in range(PAGE_FETCHES):
                    want = min(size - len(images), CIVITAI_IMAGES_PER_REQUEST)
                    try:
                        result = client.get_model_images(
                            version_id, cursor=next_cursor, limit=want)
                    except Exception as e:
                        if not images:
                            raise
                        error = str(e)
                        say(f"Filling page {page} of version "
                              f"{version_id} failed: {e}")
                        break
                    batch = result.get("images") or []
                    images.extend(batch)
                    next_cursor = result.get("next_cursor") or None
                    if not batch or not next_cursor or len(images) >= size:
                        break
                # The public list's meta comes apart (metaPublic), its resources
                # filled from what Civitai says of each version (0.92.9): the
                # website's half only for an image without a prompt in it, then
                # both resolved.
                fill_public_resources(client, images)
                enrich_images_with_generation_data(client, images,
                                                   workers=PROMPT_CHECK_WORKERS)
                images = resolve_images(images)
            finally:
                client.close()

            # Filtered, judged and shown filled from their ComfyUI graphs (#232):
            # live images are never stored, so nothing about them waits for Fill.
            # Your marks as a model's gallery takes them (#361, #440), of the
            # images whose record is stored, as the Hidden pick lists them.
            ids = [found for found in map(image_id, images) if found is not None]
            ratings = get_models_db().image_ratings(ids, stored=True) if ids else None
            shown, counts = filter_images(images, nsfw_images, hide_promptless_images, filled=True,
                                          ratings=ratings)
            return JSONResponse({
                "success": True,
                "images": stamp_readings(fill_images(stamp_levels(shown, filled=True, ratings=ratings))),
                "page": {
                    "number": page,
                    "size": size,
                    "count": len(images),
                    "shown": counts["filtered"],
                    "hidden_nsfw": counts["hidden_nsfw"],
                    "hidden_safe": counts["hidden_safe"],
                    "hidden_promptless": counts["hidden_promptless"],
                    "hidden_both": counts["hidden_both"],
                    "nsfw_count": counts["nsfw_count"],
                    "safe_count": counts["safe_count"],
                    "promptless_count": counts["promptless_count"],
                    "promptless_total": counts["promptless_total"],
                    "hidden_mine": counts["hidden_mine"],
                    "more": bool(next_cursor),
                    "error": error,
                },
                "next_cursor": next_cursor,
            })

        except Exception as e:
            return failed(e, "Civitai images error")

    @app.get("/model-manager/civitai/file-by-hash")
    @gate("downloads")
    def civitai_file_by_hash(hash: str = ""):
        """
        Which of a version's files on Civitai has this hash - what the
        Resources dialog downloads for an image whose own file the library
        lacks, though it may hold another file of that version (#233).

        Returns:
            file: resources.file_for_hash()'s answer; 404 when Civitai knows
            no version by the hash.
        """
        from ..resources import file_for_hash
        try:
            found = file_for_hash(CivitaiClient.from_settings(), hash)
        except Exception as e:
            return failed(e)
        if found is None:
            return JSONResponse({"success": False, "error": "Civitai knows no file by this hash"}, status_code=404)
        return JSONResponse({"success": True, "file": found})

    @app.post("/model-manager/civitai/download")
    @gate("downloads")
    def civitai_download_model(
        version_id: int = Form(...),
        model_id: Optional[int] = Form(default=None),
        file_index: Optional[int] = Form(default=None),
        file_id: Optional[int] = Form(default=None),
        newer_if_gone: bool = Form(default=False),
        file_name: Optional[str] = Form(default=None),
        size_kb: Optional[float] = Form(default=None),
        try_paid: bool = Form(default=False),
    ):
        """
        Start downloading a model version from Civitai.

        Named by its model and version, it joins the queue at once, by its
        ids (#223): the download asks Civitai at its turn and makes every
        check there - paid, no file, gone - as one brought back after a
        restart does. Asking first cost each press about 0.4 s, and Download
        selected pressed one after another. Only a file the library holds
        here is answered at once: the database alone says so. file_name and
        size_kb are the page's, the row's until its turn.

        Otherwise - newer_if_gone, or no model_id - it fetches the model's
        data first, then queues the download. Without model_id, Civitai is
        asked which model the version belongs to - an image's resources do
        not always say.

        file_id names one of the version's files outright and is what the file
        picker sends; file_index picks one by position. Leave both out and the
        file Civitai marks primary is used, which is not always the first one.
        A download is found by its file (#374), so the file is named before it
        is queued: without file_id, from the version's files the library has
        stored, else by asking Civitai first, as below.

        newer_if_gone is for a version an image names: uploaders delete
        versions, and the image's is then gone for good. The model's newest
        version is downloaded instead, and the answer says so - unless this
        WebUI holds it already (model_dirs.held_here, #188). The image's own
        version is not asked about: the page offers its Download only when
        the library lookup found no file of it here, and a file already
        where the download goes is added without fetching it. Asked about
        any file anywhere, a version only the other WebUI holds was never
        downloaded, and its chip asked again for ever (#111).

        try_paid asks Civitai for a paid version's file without first asking
        whether the account bought it (#436): the press of Try download.

        Returns:
            progress, and version_id / version_name - the version being
            downloaded, which with newer_if_gone may not be the one asked
            for; substituted says it is not. already_installed instead of
            progress when that substitute is held here.
        """
        try:
            from ..download_service import get_download_service, pick_file_index

            if model_id and not newer_if_gone and file_id is None:
                stored, _ = get_models_db().get_civitai_versions(model_id)
                listed = next((v for v in stored or [] if v.get("id") == version_id), None)
                files = (listed or {}).get("files") or []
                if files:
                    chosen = files[pick_file_index(files, file_index)]
                    file_id = chosen.get("id")
                    file_name = file_name or chosen.get("name")
                    size_kb = size_kb or chosen.get("sizeKB")

            if model_id and not newer_if_gone and file_id is not None:
                service = get_download_service()
                asked = {"version_id": version_id, "version_name": None, "substituted": False,
                         "file_id": file_id}
                if file_id is not None:
                    place, held_path = service.library_place(file_id)
                    if place == "held":
                        return JSONResponse({"success": True, "already_installed": True,
                                             "file_path": held_path, **asked})
                progress = service.queue_download(version_id, None, None, file_index=file_index,
                                                  file_id=file_id, model_id=model_id,
                                                  file_name=file_name, size_kb=size_kb, try_paid=try_paid)
                return JSONResponse({"success": True, "message": "Download queued",
                                     "progress": progress.to_dict(), **asked})

            # Fetch model and version data from Civitai
            client = CivitaiClient.from_settings()
            try:
                if not model_id:
                    version = client.get_model_version(version_id)
                    model_id = (version or {}).get("modelId")
                    if not model_id:
                        say(f"Download of version {version_id} refused: not on Civitai")
                        return JSONResponse(
                            {"success": False, "error": "Version not found on Civitai"},
                            status_code=404
                        )
                model_data = client.get_model(model_id)
            finally:
                client.close()

            if not model_data:
                say(f"Download of version {version_id} refused: model {model_id} not on Civitai")
                return JSONResponse(
                    {"success": False, "error": "Model not found on Civitai"},
                    status_code=404
                )

            # Find the requested version
            version_data = None
            for v in model_data.get("modelVersions", []):
                if v.get("id") == version_id:
                    version_data = v
                    break

            substituted = False
            if not version_data and newer_if_gone and model_data.get("modelVersions"):
                # The model's newest published (#463), as the Resources
                # dialog said before the press (resources.py, `newest`) -
                # not Civitai's first: a creator can list the oldest first.
                version_data = newest_first(model_data["modelVersions"])[0]
                substituted = True

            if not version_data:
                say(f"Download of version {version_id} refused: not among model {model_id}'s versions")
                return JSONResponse(
                    {"success": False, "error": "Version not found"},
                    status_code=404
                )

            chosen = {"version_id": version_data.get("id"),
                      "version_name": version_data.get("name"),
                      "substituted": substituted}
            if substituted and any(held_here(row["file_path"]) for row
                                   in get_models_db().library_files(version_ids=[version_data.get("id")])):
                return JSONResponse({"success": True, "already_installed": True, **chosen})

            # The very file held here is not queued (#276): the page learns at
            # once, and nothing joins the queue. The queue asks again at the
            # download's turn - the file may arrive while it waits.
            service = get_download_service()
            files = version_data.get("files") or []
            if files:
                wanted = files[pick_file_index(files, file_index, file_id)]
                chosen["file_id"] = wanted.get("id")
                place, held_path = service.library_place(wanted.get("id"))
                if place == "held":
                    return JSONResponse({"success": True, "already_installed": True,
                                         "file_path": held_path, **chosen})

            # Said now, not as an Error row at its turn (#223): a batch
            # counts the answer, and nothing joins the queue.
            refused = None if try_paid else service.paid_refusal(version_data.get("id"), version_data)
            if refused:
                return JSONResponse({"success": False, "paid": True, "error": refused, **chosen},
                                    status_code=403)
            if not files:
                return JSONResponse({"success": False, "no_file": True,
                                     "error": "No files available for download", **chosen}, status_code=409)

            # Queue download
            progress = service.queue_download(
                version_id=version_data.get("id"),
                model_data=model_data,
                version_data=version_data,
                file_index=file_index,
                file_id=file_id,
                try_paid=try_paid
            )

            return JSONResponse({
                "success": True,
                "message": "Download queued",
                "progress": progress.to_dict(),
                **chosen,
            })

        except Exception as e:
            return failed(e, "Civitai download error")

    @app.get("/model-manager/civitai/download/progress")
    @gate("downloads")
    def civitai_download_progress(file_id: Optional[int] = None):
        """
        Get download progress for one download, by its file (#374), or for all.
        """
        try:
            from ..download_service import get_download_service

            service = get_download_service()

            if file_id:
                progress = service.get_progress(file_id)
                if not progress:
                    return JSONResponse({
                        "success": True,
                        "progress": None,
                        "message": "No download found for this file"
                    })
                return JSONResponse({
                    "success": True,
                    "progress": progress.to_dict()
                })
            else:
                all_progress = service.get_all_progress()
                return JSONResponse({
                    "success": True,
                    "downloads": all_progress
                })

        except Exception as e:
            return failed(e, "Download progress error")

    @app.post("/model-manager/civitai/download/cancel")
    @gate("downloads")
    def civitai_cancel_download(file_id: int = Form(default=0)):
        """
        Cancel a download, by its file. If file_id=0, cancels all downloads.
        """
        try:
            from ..download_service import get_download_service

            service = get_download_service()

            if file_id:
                service.cancel(file_id)
                return JSONResponse({
                    "success": True,
                    "message": f"Cancelled download of file {file_id}"
                })
            else:
                service.cancel_all()
                return JSONResponse({
                    "success": True,
                    "message": "Cancelled all downloads"
                })

        except Exception as e:
            return failed(e, "Cancel download error")

    @app.post("/model-manager/civitai/download/control")
    @gate("downloads")
    def civitai_download_control(action: str = Form(...), file_id: int = Form(default=0)):
        """
        Steer the downloads: `pause` or `resume` one, `start_now` a waiting
        one (over the limit), move one `up` or `down` the queue, `retry` a
        failed one, or `pause_all` / `resume_all`. One is named by its file
        (#374). Cancel is /download/cancel.

        Returns:
            done: whether it applied (a download already finished, say, is
            not paused); downloads: every download, as the poll gives them.
        """
        try:
            from ..download_service import get_download_service
            service = get_download_service()
            one = {"pause": service.pause, "resume": service.resume, "start_now": service.start_now,
                   "up": lambda v: service.move(v, -1), "down": lambda v: service.move(v, 1),
                   "retry": service.retry}
            if action in one:
                done = bool(one[action](file_id))
            elif action == "pause_all":
                service.pause_all()
                done = True
            elif action == "resume_all":
                service.resume_all()
                done = True
            else:
                return JSONResponse({"success": False, "error": f"Unknown action: {action}"}, status_code=400)
            return JSONResponse({"success": True, "done": done, "downloads": service.get_all_progress()})
        except Exception as e:
            say(f"Download control error: {e}")
            return JSONResponse({"success": False, "error": str(e)}, status_code=500)

    @app.post("/model-manager/civitai/download/dismiss")
    @gate("downloads")
    def civitai_dismiss_download(file_id: int = Form(default=0)):
        """
        Forget a finished download, so the downloads list stops showing it -
        or, with file_id=0, every finished one. One still running is kept.

        Returns:
            dismissed: the file ids forgotten.
        """
        try:
            from ..download_service import get_download_service
            gone = get_download_service().dismiss(file_id or None)
            return JSONResponse({"success": True, "dismissed": gone})
        except Exception as e:
            say(f"Dismiss download error: {e}")
            return JSONResponse({"success": False, "error": str(e)}, status_code=500)

    @app.get("/model-manager/civitai/tags")
    @gate("civitai_browser")
    def civitai_search_tags(
        query: str = "",
        limit: int = 20,
    ):
        """
        Search Civitai tags for autocomplete.

        Args:
            query: Search text to filter tags.
            limit: Max results to return (default 20).

        Returns:
            List of tag names matching the query.
        """
        try:
            # Don't search if query is too short
            if len(query) < 3:
                return JSONResponse({
                    "success": True,
                    "tags": []
                })

            client = CivitaiClient.from_settings()
            try:
                result = client.search_tags(query=query, limit=limit)
            finally:
                client.close()

            # Extract just the tag names
            tags = [tag.get("name") for tag in result.get("items", []) if tag.get("name")]

            return JSONResponse({
                "success": True,
                "tags": tags
            })

        except Exception as e:
            say_failure(f"Tags search error: {e}")
            return JSONResponse(
                {"success": False, "error": str(e), "tags": []},
                status_code=500
            )

    @app.get("/model-manager/civitai/enums")
    @gate("civitai_browser")
    def civitai_enums():
        """
        Model types and base models Civitai currently accepts as filters.

        Feeds the Civitai Browser's Type and Base Model dropdowns so they do not
        have to be hardcoded. Cached for ENUMS_TTL_SECONDS. On failure the
        browser keeps the static options already in the page, so a Civitai
        outage or a missing network just leaves the dropdowns as they were.
        """
        global _enums_cache, _enums_cached_at

        try:
            with _enums_lock:
                fresh = (
                    _enums_cache is not None
                    and (time.time() - _enums_cached_at) < ENUMS_TTL_SECONDS
                )
                if not fresh:
                    client = CivitaiClient.from_settings()
                    try:
                        _enums_cache = client.get_enums()
                    finally:
                        client.close()
                    _enums_cached_at = time.time()

                enums = _enums_cache or {}

            # ActiveBaseModel drops the base models Civitai has retired, which
            # is what a browse filter wants; fall back to the full list.
            base_models = enums.get("ActiveBaseModel") or enums.get("BaseModel") or []

            return JSONResponse({
                "success": True,
                "model_types": enums.get("ModelType", []),
                "base_models": base_models,
            })

        except Exception as e:
            say_failure(f"Enums error: {e}")
            return JSONResponse(
                {"success": False, "error": str(e), "model_types": [], "base_models": []},
                status_code=500
            )
