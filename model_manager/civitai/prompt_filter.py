"""
Finding models you could actually reproduce an image from.

The browser can hide models whose example images carry no usable prompt.
Civitai cannot filter on that, so candidates are fetched and examined, which
makes paging awkward: a page of ten may need eighty models looked at, and the
page boundary no longer lines up with Civitai's cursors. The token functions
below carry both the cursor and how far into a batch we had read.

The public /images endpoint returns meta: null, so generation data comes from
a separate call, batched.
"""
import base64
import json
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

from .client import CivitaiClient, CivitaiRateLimitError, stamp_now
from ..console import say, say_failure

FILTER_TOKEN_PREFIX = "mmfilter:"

# check()'s answers in the filter loop, besides a reason string.
KEEP = object()
SKIPPED = object()
RATE_LIMITED = object()

def encode_filter_token(cursor: Optional[str], index: int) -> Optional[str]:
    """
    Pack a search cursor plus a within-batch offset into one opaque token.

    When models are filtered out, page boundaries stop lining up with Civitai's
    cursors: a page can end midway through a batch. Recording which batch we
    were in and how far we got makes the next page resume exactly there, and
    keeps the frontend's existing cursor array working unchanged.
    """
    if cursor is None and index <= 0:
        return None

    payload = json.dumps({"c": cursor or "", "i": index}, separators=(",", ":"))
    encoded = base64.urlsafe_b64encode(payload.encode("utf-8")).decode("ascii")
    return FILTER_TOKEN_PREFIX + encoded


def decode_filter_token(token: Optional[str]) -> Tuple[Optional[str], int]:
    """
    Unpack a token from encode_filter_token().

    A plain Civitai cursor (or nothing) yields an offset of 0, so unfiltered
    and filtered browsing can share the same cursor plumbing.

    Returns:
        Tuple of (cursor, index within that batch).
    """
    if not token:
        return None, 0

    if not token.startswith(FILTER_TOKEN_PREFIX):
        return token, 0

    try:
        raw = base64.urlsafe_b64decode(token[len(FILTER_TOKEN_PREFIX):].encode("ascii"))
        data = json.loads(raw.decode("utf-8"))
        return (data.get("c") or None), int(data.get("i", 0))
    except Exception:
        # A malformed token should restart the listing, not break it
        say("Ignoring malformed browse token")
        return None, 0


def search_models_with_usable_prompts(
    client: CivitaiClient,
    search_params: Dict[str, Any],
    count_usable_images: Optional[Callable[[Dict[str, Any]], int]],
    page_size: int,
    min_usable: int = 1,
    start_token: Optional[str] = None,
    max_checks: Optional[int] = None,
    batch_size: int = 20,
    workers: int = 4,
    accept: Optional[Callable[[Dict[str, Any]], bool]] = None,
    max_searches: Optional[int] = None,
    inspect: Optional[Callable[[Dict[str, Any]], Optional[str]]] = None,
    inspect_many: Optional[Callable[[List[Dict[str, Any]]], List[Any]]] = None,
    leave_out: Iterable[int] = (),
    paid: Optional[Callable[[Dict[str, Any]], bool]] = None,
    keep_held: Optional[Callable[[Dict[str, Any]], bool]] = None,
) -> Dict[str, Any]:
    """
    Collect a full page of models with usable prompts.

    Thin wrapper over iter_models_with_usable_prompts() for callers that want
    the whole page at once rather than results as they are found.
    """
    summary: Dict[str, Any] = {}

    for kind, payload in iter_models_with_usable_prompts(
        client, search_params, count_usable_images, page_size,
        min_usable=min_usable, start_token=start_token, max_checks=max_checks,
        batch_size=batch_size, workers=workers, accept=accept, max_searches=max_searches,
        inspect=inspect, inspect_many=inspect_many, leave_out=leave_out, paid=paid,
        keep_held=keep_held,
    ):
        if kind == "done":
            summary = payload

    return summary


def iter_models_with_usable_prompts(
    client: CivitaiClient,
    search_params: Dict[str, Any],
    count_usable_images: Optional[Callable[[Dict[str, Any]], int]],
    page_size: int,
    min_usable: int = 1,
    start_token: Optional[str] = None,
    max_checks: Optional[int] = None,
    batch_size: int = 20,
    workers: int = 4,
    accept: Optional[Callable[[Dict[str, Any]], bool]] = None,
    max_searches: Optional[int] = None,
    inspect: Optional[Callable[[Dict[str, Any]], Optional[str]]] = None,
    inspect_many: Optional[Callable[[List[Dict[str, Any]]], List[Any]]] = None,
    leave_out: Iterable[int] = (),
    paid: Optional[Callable[[Dict[str, Any]], bool]] = None,
    keep_held: Optional[Callable[[Dict[str, Any]], bool]] = None,
):
    """
    Search models, keeping only those with enough usable-prompt images.

    Civitai cannot filter on this, so models are pulled in batches and checked
    one at a time until the page is full. Models that fail the check are
    skipped; the returned token records exactly where to resume, so the ones
    that were never reached show up on the next page rather than being lost.

    Checking costs API calls, so `max_checks` bounds the work per page. Hitting
    that bound returns a short page rather than stalling - the token still
    points at the next unchecked model.

    `accept` is a second filter, for anything decidable from the search
    result alone (the file size filter). It runs first, costs nothing, and a
    model it rejects is never prompt-checked. With no prompt check at all
    (`count_usable_images` None) it is the only filter. Either way a narrow
    one can mean many batches for one page, so `max_searches` bounds the
    search calls the same way `max_checks` bounds the prompt checks.

    `inspect` is the general form of the costly check, for more than one
    question per model: it returns None to keep a model, or why it was left
    out - "prompt" or "nsfw" - and each reason is counted on its own. It
    replaces `count_usable_images`; give one or the other. `inspect_many`
    is the same for a whole chunk at once, so the chunk's requests can be
    pooled; it answers one verdict per model, and RATE_LIMITED for one
    Civitai refused. It takes precedence over `inspect`.

    `leave_out` is the ids of models to pass over unless `keep_held` keeps
    them - those the library holds, for "Hide models in my library" (#217).
    Free like `accept`, it is asked
    first, and a model it names is counted as `in_library`, never as
    `rejected`. Each model passed over is counted once, where the loop moves
    past it: a chunk asks again about what the skip before it let through,
    and a page full partway through a chunk leaves the rest to the next page.

    `keep_held` is asked only of a model `leave_out` names, and true keeps it,
    on to the checks after: the Hide box keeps a model Civitai has a newer
    version of (#386). Asked of every path that asks why a model is passed
    over, so the free pass, the costly checks and the counts all agree.

    `paid` says whether a model is to be passed over for the paid switch:
    under Hide one whose shown version is paid or Early Access (#385), under
    Only one with no paid version (#437). Free like `accept`, it is asked
    after `leave_out` and before `accept`, and a model it names is counted as
    `paid` - under Only, the free models passed over - never as `rejected`.

    If Civitai rate-limits a search or a check (CivitaiRateLimitError), the
    page stops there with `rate_limited` set, and the token points at the
    model that was not checked, so Next retries it rather than skipping it.

    Args:
        client: Civitai client.
        search_params: Arguments for client.search_models (without limit/cursor).
        count_usable_images: Returns how many usable-prompt images a model
            has, or None for no prompt check.
        page_size: How many models to return.
        min_usable: Minimum usable-prompt images for a model to qualify.
        start_token: Token from a previous call, or a plain cursor, or None.
        max_checks: Maximum models to check before giving up on filling the page.
        batch_size: Models to pull from Civitai per search call.
        accept: Free check run before the prompt check; False drops the model.
        leave_out: Ids of models to pass over before any other check.
        paid: True for a model to pass over for the paid switch, asked after leave_out.
        keep_held: True for a model leave_out names that is to stay.
        max_searches: Maximum search calls before giving up on filling the page.
        inspect: Costly check returning None to keep, or a reason to drop.
        inspect_many: The same, for a chunk of models at once.

    Yields events as the work happens, so a caller can show results while the
    rest are still being checked:
        ("progress", {"checked", "dropped", "unsafe", "failed", "rejected",
                          "in_library", "paid", "found"})
            after each search and before each chunk of costly checks
        ("model", model) as each qualifying model is found
        ("done", summary) once, last, with nextCursor and final counts

    Yields:
        Tuples of (event kind, payload).
    """
    if (inspect is not None or inspect_many is not None) and count_usable_images is not None:
        raise ValueError("give count_usable_images or inspect, not both")
    if count_usable_images is not None:
        def inspect(model):
            return None if count_usable_images(model) >= min_usable else "prompt"

    cursor, index = decode_filter_token(start_token)
    leave_out = set(leave_out or ())

    def passed_over(model):
        """Why a free check passes this model over - "library", "paid" or "rejected" - or None."""
        if model.get("id") in leave_out and not (keep_held is not None and keep_held(model)):
            return "library"
        if paid is not None and paid(model):
            return "paid"
        if accept is not None and not accept(model):
            return "rejected"
        return None

    models: List[Dict[str, Any]] = []
    batch: Optional[List[Dict[str, Any]]] = None
    batch_next_cursor: Optional[str] = None
    checked = 0       # costly checks made, which is what max_checks bounds
    dropped = 0       # failed the prompt check
    unsafe = 0        # failed the SFW check
    failed = 0        # the check itself failed, so nothing is known
    rejected = 0      # failed accept(), never given a costly check
    in_library = 0    # in leave_out, never given any other check
    paywalled = 0     # paid() said so, never given accept() or a costly check
    searches = 0
    exhausted = False
    budget_reached = False
    rate_limited = False

    def counts():
        return {"checked": checked, "dropped": dropped, "unsafe": unsafe,
                "failed": failed, "rejected": rejected, "in_library": in_library,
                "paid": paywalled, "found": len(models)}

    while len(models) < page_size:
        if max_checks is not None and checked >= max_checks:
            budget_reached = True
            break

        # Need another batch? (first pass, or current one fully consumed)
        if batch is None or index >= len(batch):
            if batch is not None:
                if not batch_next_cursor:
                    exhausted = True
                    break
                cursor = batch_next_cursor
                index = 0

            # The token already points at the start of this batch, so a page
            # cut short here resumes exactly where it stopped.
            if max_searches is not None and searches >= max_searches:
                budget_reached = True
                break

            try:
                result = client.search_models(**search_params, limit=batch_size, cursor=cursor)
            except CivitaiRateLimitError:
                rate_limited = budget_reached = True
                break
            searches += 1
            batch = result.get("items", []) or []
            batch_next_cursor = result.get("nextCursor")

            # Each search is a wait of its own, and with only the size filter
            # there is no per-chunk progress below to say anything is moving.
            yield "progress", counts()

            # An answer with no models may still say where Civitai goes on
            # (#424): only one without a next cursor is the end.
            if not batch and not batch_next_cursor:
                exhausted = True
                break

            # A token can point past the end if the batch shrank; treat as consumed
            if index >= len(batch):
                if not batch_next_cursor:
                    exhausted = True
                    break
                cursor = batch_next_cursor
                index = 0
                continue

        # Pass over what the free checks rule out before any prompt check is
        # spent on it. Consumed in order, so the resume token stays exact.
        if accept is not None or leave_out or paid is not None:
            passed = 0
            while index < len(batch):
                reason = passed_over(batch[index])
                if reason is None:
                    break
                index += 1
                passed += 1
                if reason == "library":
                    in_library += 1
                elif reason == "paid":
                    paywalled += 1
                else:
                    rejected += 1
            # Said at once: progress after a search alone counted only the
            # batches before this one, and a page filled from one said 0.
            if passed:
                yield "progress", counts()
            if index >= len(batch):
                continue

        # No costly check: whatever accept() let through qualifies as it is.
        if inspect is None and inspect_many is None:
            model = batch[index]
            index += 1
            models.append(model)
            yield "model", model
            continue

        # Check several models at once - each check is a couple of network
        # round trips, so this is the difference between a page taking seconds
        # and taking tens of seconds. Results are consumed strictly in order so
        # the resume token stays exact.
        yield "progress", counts()

        remaining_budget = (max_checks - checked) if max_checks is not None else len(batch)
        take = max(1, min(workers, len(batch) - index, remaining_budget))
        chunk = batch[index:index + take]

        # What check() says about a model: KEEP, a reason string, SKIPPED
        # for one a free check rules out (costing no check), or RATE_LIMITED.
        def check(model):
            if passed_over(model) is not None:
                return SKIPPED
            try:
                return inspect(model) or KEEP
            except CivitaiRateLimitError:
                return RATE_LIMITED
            except Exception as e:
                # Never let one bad model abort the whole page
                say(f"Check failed for model {model.get('id')}: {e}")
                return "prompt" if count_usable_images is not None else "failed"

        if inspect_many is not None:
            eligible = [passed_over(model) is None for model in chunk]
            try:
                answers = iter(inspect_many([m for m, ok in zip(chunk, eligible) if ok]))
                verdicts = [(next(answers) or KEEP) if ok else SKIPPED for ok in eligible]
            except CivitaiRateLimitError:
                verdicts = [RATE_LIMITED if ok else SKIPPED for ok in eligible]
            except Exception as e:
                say(f"Checks failed for {len(chunk)} models: {e}")
                verdicts = ["failed" if ok else SKIPPED for ok in eligible]
        elif len(chunk) == 1:
            verdicts = [check(chunk[0])]
        else:
            with ThreadPoolExecutor(max_workers=len(chunk)) as executor:
                verdicts = list(executor.map(check, chunk))

        checked += sum(1 for v in verdicts if v not in (SKIPPED, RATE_LIMITED))

        # Anything checked past the end of the page is left for the next one,
        # and checked again there: the SFW check remembers its verdict, the
        # prompt check does not.
        consumed = 0
        for model, verdict in zip(chunk, verdicts):
            if len(models) >= page_size:
                break
            if verdict is RATE_LIMITED:
                # Not consumed: the token points here, so Next retries it.
                rate_limited = budget_reached = True
                break
            consumed += 1
            if verdict is SKIPPED:
                reason = passed_over(model)
                if reason == "library":
                    in_library += 1
                elif reason == "paid":
                    paywalled += 1
                else:
                    rejected += 1
            elif verdict is KEEP:
                models.append(model)
                yield "model", model
            elif verdict == "nsfw":
                unsafe += 1
            elif verdict == "failed":
                failed += 1
            else:
                dropped += 1

        index += consumed
        if rate_limited:
            break

    if exhausted:
        next_token = None
    elif batch is not None and index >= len(batch):
        # Batch fully consumed - resume at the start of the next one
        next_token = encode_filter_token(batch_next_cursor, 0) if batch_next_cursor else None
    else:
        next_token = encode_filter_token(cursor, index)

    yield "done", {
        "models": models,
        "nextCursor": next_token,
        "checked": checked,
        "dropped": dropped,
        "unsafe": unsafe,
        "failed": failed,
        "rejected": rejected,
        "in_library": in_library,
        "paid": paywalled,
        "budget_reached": budget_reached,
        "rate_limited": rate_limited,
        "exhausted": exhausted,
    }


def _map_civitai_resources(resources: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
    """
    Convert generation-data resources into the `civitaiResources` shape the UI
    expects (type / name / modelVersionId, used for View + Download links).
    """
    mapped = []

    for resource in resources or []:
        if not isinstance(resource, dict):
            continue

        version_id = resource.get("versionId") or resource.get("modelVersionId")
        entry = {
            "type": resource.get("modelType") or "Unknown",
            "name": resource.get("modelName") or resource.get("versionName") or "Unknown",
            "modelId": resource.get("modelId"),
            "modelVersionId": version_id,
            "modelVersionName": resource.get("versionName"),
        }

        if resource.get("strength") is not None:
            entry["weight"] = resource.get("strength")

        mapped.append(entry)

    return mapped


def enrich_images_with_generation_data(
    client: CivitaiClient,
    images: List[Dict[str, Any]],
    workers: int = 1,
) -> int:
    """
    Fill in missing generation metadata on images, in place.

    Only images that lack a usable prompt are looked up. Failures are logged
    and swallowed - images are left as-is rather than breaking the caller.

    Args:
        client: Civitai client to use for the lookup.
        images: Image dicts from the /images endpoint (modified in place).
        workers: Lookup requests in flight at once (get_generation_data).

    Returns:
        Number of images that were enriched.
    """
    needs_lookup = generation_ids_needing_lookup(images)
    if not needs_lookup:
        return 0

    try:
        generation_data = client.get_generation_data(needs_lookup, workers=workers)
    except Exception as e:
        say(f"Generation data lookup failed: {e}")
        return 0

    return apply_generation_data(images, generation_data)


def generation_ids_needing_lookup(images: List[Dict[str, Any]]) -> List[int]:
    """
    The image ids whose generation data still has to be fetched.

    Split out from enrich_images_with_generation_data() so a caller holding
    several galleries can pool their ids into one set of batches. The lookup
    costs one request per 30 ids however they are grouped, so a batch filled
    from a single gallery is mostly half-empty - see SyncService.
    """
    if not images:
        return []
    return [
        img.get("id") for img in images
        if img.get("id") and not (resolved_meta(img) or {}).get("prompt")
    ]


# The record's two halves of an image's meta (the 0.92.8 download fix): `meta`, the
# website route's - what every reader reads, and all a record held before -
# and `metaPublic`, the public images list's, asked withMeta=true, with when
# each came (`metaAt`, `metaPublicAt`; a website half from before has none,
# and counts as the older).
PUBLIC_KEYS = ("metaPublic", "metaPublicAt")


def _given(value: Any) -> bool:
    """A value a half says: not None, and not an empty text, which would hide the other half's."""
    return value is not None and value != ""


def resolved_meta(record: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """
    The meta a reader sees, from the record's two halves: the newer half's
    keys win, the older's fill what it lacks or leaves empty; on a tie the
    website half wins, as it is asked after the public page. `civitaiResources`
    is joined by version: Civitai's public list names a resource by its version
    alone and lists few (4 of 20 images in one version's page), the website
    route's gave every one with names - an entry keeps the names either half
    gives, the newer's other fields winning; a version listed twice is matched
    in order, an entry without a version matches none, and what only one half
    lists stays.
    """
    if not isinstance(record, dict):
        return None
    site = record.get("meta") if isinstance(record.get("meta"), dict) else None
    public = record.get("metaPublic") if isinstance(record.get("metaPublic"), dict) else None
    if not public:
        return record.get("meta")
    if not site:
        return public
    site_newer = bool(record.get("metaAt")) and str(record.get("metaAt")) >= str(record.get("metaPublicAt") or "")
    newer, older = (site, public) if site_newer else (public, site)
    resolved = dict(older)
    resolved.update({key: value for key, value in newer.items() if _given(value)})
    new_list, old_list = newer.get("civitaiResources"), older.get("civitaiResources")
    if isinstance(new_list, list) and isinstance(old_list, list):
        waiting: Dict[Any, List[int]] = {}
        for index, entry in enumerate(old_list):
            if isinstance(entry, dict) and entry.get("modelVersionId") is not None:
                waiting.setdefault(entry["modelVersionId"], []).append(index)
        used, joined = set(), []
        for entry in new_list:
            version = entry.get("modelVersionId") if isinstance(entry, dict) else None
            if version is not None and waiting.get(version):
                index = waiting[version].pop(0)
                used.add(index)
                joined.append({**old_list[index], **{k: v for k, v in entry.items() if _given(v)}})
            else:
                joined.append(entry)
        joined.extend(entry for index, entry in enumerate(old_list) if index not in used)
        resolved["civitaiResources"] = joined
    return resolved


# The halves and their times: kept in the record, not in what a reader takes.
SPLIT_KEYS = PUBLIC_KEYS + ("metaAt",)


def with_resolved(record: Dict[str, Any]) -> Dict[str, Any]:
    """
    The record as a reader takes it: its `meta` resolved from both halves, and
    the halves themselves left out - a page shows every key of an image, and
    would show its meta twice. Nothing that writes takes it.
    """
    if not isinstance(record, dict) or not any(key in record for key in SPLIT_KEYS):
        return record
    reader = {key: value for key, value in record.items() if key not in SPLIT_KEYS}
    reader["meta"] = resolved_meta(record)
    return reader


def resolve_images(images: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Images for a reader - a page, a judge - each with its meta resolved; what is stored is not."""
    return [with_resolved(image) for image in images]


# A resource's fields in the website route's shape; `modelVersionId` and
# `weight` are the entry's own.
RESOURCE_FIELDS = ("type", "name", "modelId", "modelVersionName")


def _unfilled(entry: Any) -> bool:
    return (isinstance(entry, dict) and str(entry.get("modelVersionId") or "").isdigit()
            and any(not entry.get(field) for field in RESOURCE_FIELDS))


def fill_public_resources(client: Any, images: List[Dict[str, Any]], alone: bool = True) -> int:
    """
    Each resource an image's public meta lists without the website route's
    fields - Civitai's generator writes `{modelVersionId, weight}` alone, so
    Send found no checkpoint - filled from what Civitai says
    of its version (client.resource_details): `type`, `name`, `modelId`,
    `modelVersionName`, where the entry lacks them; what it gives stays.
    Inside `metaPublic`, in place, at the fetch that stores, shows or sends
    the images: one request per hundred versions across them all; `alone`, as
    client.resource_details takes it. A version Civitai no longer has stays as
    given. An extra, as the website route's prompts are: a failure is said and
    fills nothing. Returns how many entries were filled.
    """
    details_of = getattr(client, "resource_details", None)
    lists = [image["metaPublic"]["civitaiResources"] for image in images
             if isinstance(image, dict) and isinstance(image.get("metaPublic"), dict)
             and isinstance(image["metaPublic"].get("civitaiResources"), list)]
    wanted = [int(entry["modelVersionId"]) for listed in lists for entry in listed if _unfilled(entry)]
    if not wanted or details_of is None:
        return 0
    try:
        details = details_of(wanted, alone=alone)
        filled = 0
        for listed in lists:
            for index, entry in enumerate(listed):
                found = details.get(int(entry["modelVersionId"])) if _unfilled(entry) else None
                given = {field: found[field] for field in RESOURCE_FIELDS
                         if isinstance(found, dict) and not entry.get(field) and found.get(field) is not None}
                if given:
                    listed[index] = {**entry, **given}
                    filled += 1
        return filled
    except Exception as e:  # noqa: BLE001 - an answer of another shape fills nothing, never fails the fetch
        say_failure(f"The images' resources could not be filled: {e}")
        return 0


def keep_generation_data(images: List[Dict[str, Any]],
                         previous: Optional[List[Dict[str, Any]]]) -> int:
    """
    Give freshly fetched images the generation data their stored copies had.

    /images returns meta: null - asked withMeta=true, it gives Civitai's
    public meta, kept apart as `metaPublic` (resolved_meta). The website
    route's half - the prompt, the settings and the named resources - comes
    from a separate lookup, which a sync may skip ("Image prompts" unticked),
    which fails without an API key, and which Civitai now refuses. A gallery
    replaced with only what /images says therefore lost every prompt it had.
    So before one is replaced, each image whose fresh copy has no website half
    takes the one its stored copy had, with its time; anything the fresh meta
    does carry wins. A fresh copy with no public half keeps the stored one.
    Everything else about the image comes from the fresh copy.

    Call it before the lookup: what is carried over is not looked up again.

    Args:
        images: The fresh images, changed in place.
        previous: The same version's images as stored, or None.

    Returns:
        How many images kept their generation data.
    """
    if not images or not previous:
        return 0

    stored = {img.get("id"): img for img in previous if img.get("id")}
    kept = 0

    for img in images:
        record = stored.get(img.get("id"))
        if not record:
            continue
        if not isinstance(img.get("metaPublic"), dict) and isinstance(record.get("metaPublic"), dict):
            img["metaPublic"] = record["metaPublic"]
            img["metaPublicAt"] = record.get("metaPublicAt")
        old = record.get("meta")
        fresh = img.get("meta") or {}
        if not old or fresh.get("prompt"):
            continue
        merged = dict(old)
        merged.update({key: value for key, value in fresh.items() if value is not None})
        img["meta"] = merged
        if record.get("metaAt") and not img.get("metaAt"):
            img["metaAt"] = record["metaAt"]
        kept += 1

    return kept


def apply_generation_data(images: List[Dict[str, Any]],
                          generation_data: Dict[int, Dict[str, Any]]) -> int:
    """
    Write looked-up generation data onto `images`, in place.

    The other half of enrich_images_with_generation_data(): it takes what the
    lookup returned rather than performing it, so one pooled lookup can be
    spread back over the galleries its ids came from.
    """
    if not generation_data:
        return 0

    enriched = 0

    for img in images:
        data = generation_data.get(img.get("id"))
        if not data:
            continue

        meta = data.get("meta") or {}
        if not meta:
            continue

        # Keep anything the existing meta had that the new one lacks
        merged = dict(meta)
        for key, value in (img.get("meta") or {}).items():
            merged.setdefault(key, value)

        civitai_resources = _map_civitai_resources(data.get("resources"))
        if civitai_resources:
            merged["civitaiResources"] = civitai_resources

        img["meta"] = merged
        img["metaAt"] = stamp_now()
        enriched += 1

    return enriched
