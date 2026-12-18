"""
Civitai API client with rate limiting and retry logic.
"""
import contextlib
import contextvars
import time
import threading
import requests
from datetime import datetime
from typing import Optional, List, Dict, Any, Callable, Iterable, Iterator, Set, Tuple
from urllib.parse import urlencode

from ..forge_host import setting
from ..console import say
from ..remembered import Remembered
from ..version_order import moment


class CivitaiAPIError(Exception):
    """Base exception for Civitai API errors."""
    pass


# Who hears what the request being served is waiting on - a turn at the
# rate, a retry, a slow step - so a page can say it while it waits (#132):
# it saw "Loading images..." through every retry, and learnt only the last
# error. A context variable, so nothing between an endpoint and the client
# passes it along; nobody listening, nothing is told.
_listener: contextvars.ContextVar = contextvars.ContextVar("civitai_listener", default=None)


@contextlib.contextmanager
def telling(listener: Callable[[Dict[str, Any]], None]) -> Iterator[None]:
    """Tell `listener` {text, wait} of each wait, in this context, while it lasts."""
    token = _listener.set(listener)
    try:
        yield
    finally:
        _listener.reset(token)


def tell(text: str, wait: Optional[float] = None) -> None:
    """Say what is being waited on, and for how many seconds when it is known."""
    listener = _listener.get()
    if listener is None:
        return
    try:
        listener({"text": text, "wait": wait})
    except Exception as e:                  # the page's, never the request's
        say(f"Could not say what Civitai is waited on: {e}")


def _civitai_says(response) -> str:
    """What Civitai's answer says went wrong - its "error", or "message" - or ''."""
    try:
        body = response.json()
    except Exception:
        return ""
    if not isinstance(body, dict):
        return ""
    said = body.get("error") or body.get("message")
    return said.strip() if isinstance(said, str) else ""


class CivitaiRateLimitError(CivitaiAPIError):
    """
    Civitai not asked, or not answering, for the rate: the message says which.
    One text served both - "Rate limited. Retry after 60s" - and blamed
    Civitai for the extension's own queue, with a wait nobody gave (#208).
    """
    def __init__(self, message: str = "Civitai is limiting requests.", retry_after: Optional[int] = None):
        super().__init__(message)
        # The seconds Civitai's Retry-After gave, or None: none given, a date,
        # or not Civitai's refusal at all (#481's follow-up).
        self.retry_after = retry_after


class CivitaiNotFoundError(CivitaiAPIError):
    """Model not found on Civitai."""
    pass


class CivitaiAuthError(CivitaiAPIError):
    """Civitai refused the request's key (401), or what it asked for (403)."""
    def __init__(self, status: int):
        self.status = status
        super().__init__("Civitai refused the API key" if status == 401
                         else "Civitai refused the request (403)")


class TokenBucketRateLimiter:
    """
    Token bucket rate limiter for API calls.

    Allows burst requests up to max_tokens, then limits to tokens_per_second.
    Thread-safe implementation.
    """

    def __init__(self, tokens_per_second: float, max_tokens: int):
        self.tokens_per_second = tokens_per_second
        self.max_tokens = max_tokens
        self.tokens = float(max_tokens)
        self.last_refill = time.time()
        self._lock = threading.Lock()

    def _refill(self):
        """Refill tokens based on elapsed time."""
        now = time.time()
        elapsed = now - self.last_refill
        self.tokens = min(self.max_tokens, self.tokens + elapsed * self.tokens_per_second)
        self.last_refill = now

    def acquire(self, timeout: float = 120.0) -> bool:
        """
        Wait for a token, return True if acquired, False if timeout.

        Args:
            timeout: Maximum time to wait in seconds.

        Returns:
            True if token acquired, False if timed out.
        """
        start = time.time()

        while True:
            with self._lock:
                self._refill()

                if self.tokens >= 1.0:
                    self.tokens -= 1.0
                    return True

            # Check timeout
            if time.time() - start >= timeout:
                return False

            # Wait for next token
            wait_time = min(1.0 / self.tokens_per_second, timeout - (time.time() - start))
            if wait_time > 0:
                time.sleep(wait_time)

    def wait_time(self) -> float:
        """Get estimated wait time for next token."""
        with self._lock:
            self._refill()
            if self.tokens >= 1.0:
                return 0.0
            return (1.0 - self.tokens) / self.tokens_per_second


# One bucket per rate, shared by every client at that rate. Each client used
# to make its own, full: a sync, each download and every search paced itself
# alone, and together they went past the rate set.
_limiters: Dict[Tuple[float, int], TokenBucketRateLimiter] = {}
_limiters_lock = threading.Lock()


def shared_limiter(rate: float, burst: int, label: str) -> TokenBucketRateLimiter:
    """The bucket every client at this rate draws from, made on first use."""
    with _limiters_lock:
        limiter = _limiters.get((rate, burst))
        if limiter is None:
            limiter = _limiters[(rate, burst)] = TokenBucketRateLimiter(rate, burst)
            say(f"Civitai requests {label}: {rate:g} req/s")
        return limiter


def api_key_from_settings() -> Optional[str]:
    """
    The Civitai API key the settings hold, trimmed, or None.

    The one place it is read. Civitai's API takes a key pasted with a space
    or a newline around it; the download header, which read it separately,
    sent it as pasted.
    """
    key = str(setting('model_manager_civitai_api_key') or '').strip()
    return key or None


# What Civitai says of each version an image's resources name (the 0.92.9
# fix): version id -> {type, name, modelId, modelVersionName}, or None where it
# answered 404 - kept for the WebUI's run, so a version is asked once.
_RESOURCE_DETAILS = Remembered(50000)
_UNASKED = object()


def stamp_now() -> str:
    """When a half of an image's meta came: UTC, to the second, comparable as text."""
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


class CivitaiClient:
    """
    Civitai API client with rate limiting and retry logic.

    Usage:
        client = CivitaiClient.from_settings()
        version = client.get_model_by_hash("abc123...")
        model = client.get_model(version["modelId"])
        images = client.get_model_images(version["id"])
    """

    BASE_URL = "https://civitai.com/api/v1"

    # Civitai's bulk lookup by hash takes at most this many (its own limit).
    VERSIONS_BY_HASH_BATCH = 100

    # Rate limits (requests per second).
    # Civitai was measured serving ~10 req/s without complaint; these stay well
    # under that. AUTH_RATE is the default for the setting, not a hard cap.
    AUTH_RATE = 6.0
    AUTH_BURST = 12
    UNAUTH_RATE = 0.5
    UNAUTH_BURST = 5

    # Retry settings: a request is tried again MAX_RETRIES times, waiting
    # BACKOFF_STEPS of RETRY_BACKOFF_BASE before each - 2, 4 and 8 seconds.
    # Tried once more at the end of a sync (patiently()), six times: 2, 4, 8,
    # 8, 8 and 8 - an overload Civitai has said is passing, waited out.
    MAX_RETRIES = 3
    RETRY_BACKOFF_BASE = 2.0  # seconds
    BACKOFF_STEPS = (1, 2, 4)
    PATIENT_STEPS = (1, 2, 4, 4, 4, 4)

    # Request timeout
    REQUEST_TIMEOUT: float = 30  # seconds

    def __init__(
        self,
        api_key: Optional[str] = None,
        requests_per_second: Optional[float] = None
    ):
        """
        Initialize the client.

        Args:
            api_key: Optional Civitai API key for higher rate limits.
            requests_per_second: Override the authenticated request rate.
                Ignored without an API key.
        """
        self.api_key = api_key
        # Whether a 429 is waited out (Retry-After, up to MAX_RETRIES times)
        # or raised at once. A filter checking a page of models turns it off:
        # it would rather stop the page, which it can resume, than sit out
        # minutes of Retry-After with the stream showing nothing.
        self.wait_on_rate_limit = True
        # How long a request waits for the rate limiter's turn before it is
        # not made at all. A Send of a Civitai Browser image lowers it, as the
        # page waits for its answer (#458).
        self.turn_timeout = 120.0
        # This thread's waits between tries, while patiently() holds them.
        self._local = threading.local()
        self.session = requests.Session()
        self.session.headers["User-Agent"] = "SD-WebUI-Forge-Model-Manager/1.0"

        if api_key:
            rate = float(requests_per_second or self.AUTH_RATE)
            rate = max(0.5, min(rate, 10.0))
            self.rate_limiter = shared_limiter(rate, max(int(rate * 2), 5), "with an API key")
            self.session.headers["Authorization"] = f"Bearer {api_key}"
        else:
            self.rate_limiter = shared_limiter(self.UNAUTH_RATE, self.UNAUTH_BURST,
                                               "without an API key")

    @classmethod
    def from_settings(cls) -> "CivitaiClient":
        """Create client using API key from WebUI settings."""
        api_key = api_key_from_settings()
        rate = None
        try:
            configured = setting('model_manager_civitai_requests_per_second')
            if configured:
                rate = float(configured)
        except (TypeError, ValueError):
            pass

        return cls(api_key, requests_per_second=rate)

    @contextlib.contextmanager
    def patiently(self) -> Iterator["CivitaiClient"]:
        """
        Requests made inside it, on this thread, are tried again six times,
        waiting 2, 4, 8, 8, 8 and 8 seconds (PATIENT_STEPS): a sync's second
        try at a model Civitai failed on. Other threads keep their own.
        """
        local = self.__dict__.setdefault("_local", threading.local())
        before = getattr(local, "steps", None)
        local.steps = self.PATIENT_STEPS
        try:
            yield self
        finally:
            local.steps = before

    @contextlib.contextmanager
    def once(self) -> Iterator["CivitaiClient"]:
        """
        Requests made inside it, on this thread, are tried once: no retry, and
        a 429 raised as it comes, if `wait_on_rate_limit` is off. For a page
        waiting on the answer - a Civitai Browser image's Send (#458) - which
        says a failure and lets the person press again.
        """
        local = self.__dict__.setdefault("_local", threading.local())
        before = getattr(local, "steps", None)
        local.steps = ()
        try:
            yield self
        finally:
            local.steps = before

    @contextlib.contextmanager
    def no_rate_waiting(self) -> Iterator["CivitaiClient"]:
        """
        Requests made inside it, on this thread, raise a 429 as it comes,
        whatever `wait_on_rate_limit` says: the on-site lookup of a search's
        page (#228), which stops the page there for Next to ask again, while
        the search's own requests wait a 429 out as before.
        """
        local = self.__dict__.setdefault("_local", threading.local())
        before = getattr(local, "no_rate_wait", False)
        local.no_rate_wait = True
        try:
            yield self
        finally:
            local.no_rate_wait = before

    def _backoff_steps(self) -> Tuple[float, ...]:
        """The waits between this thread's tries, in RETRY_BACKOFF_BASE: none inside once()."""
        steps = getattr(getattr(self, "_local", None), "steps", None)
        return self.BACKOFF_STEPS if steps is None else steps

    def _request(
        self,
        method: str,
        endpoint: str,
        params: Optional[Any] = None,
        json_body: Optional[Any] = None
    ) -> Any:
        """
        Make a rate-limited request with retry logic.

        Args:
            method: HTTP method (GET, POST, etc.)
            endpoint: API endpoint (e.g., "/models/123")
            params: Query parameters, or a query string already encoded
            json_body: A body sent as JSON (the bulk lookup by hash). A
                request without one is sent as it always was.

        Returns:
            Parsed JSON response.

        Raises:
            CivitaiNotFoundError: If resource not found (404)
            CivitaiAuthError: If the key is refused (401, 403) - at once,
                since asking again with the same key gets the same answer
            CivitaiRateLimitError: If rate limited and retries exhausted
            CivitaiAPIError: For other API errors
        """
        url = f"{self.BASE_URL}{endpoint}"
        last_error = None

        # Log auth status on first request
        auth_header = self.session.headers.get("Authorization", "")
        has_auth = bool(auth_header)
        label = endpoint or url.split("?")[0]
        say(f"Request: {method} {label} (auth={'yes' if has_auth else 'no'})")

        steps = self._backoff_steps()
        retries = len(steps)

        def again(why: str, wait: float, attempt: int) -> None:
            # A sentence, whoever wrote it: Civitai's words may end without a stop.
            why = why if why.endswith((".", "!", "?")) else why + "."
            tell(f"{why} Trying again ({attempt + 1} of {retries})", wait)

        for attempt in range(retries + 1):
            # Wait for rate limiter - shared by every request at this rate
            turn = self.rate_limiter.wait_time()
            if turn >= 1.0:
                tell(f"Waiting for a turn: Civitai is asked at most "
                     f"{self.rate_limiter.tokens_per_second:g} times a second", turn)
            waits = getattr(self, "turn_timeout", 120.0)
            if not self.rate_limiter.acquire(timeout=waits):
                waited = "2 minutes" if waits == 120.0 else f"{waits:g} s"
                raise CivitaiRateLimitError(
                    f"Civitai was not asked: this request waited {waited} for a turn. Civitai is asked at most "
                    f"{self.rate_limiter.tokens_per_second:g} times a second here.")

            try:
                response = self.session.request(
                    method,
                    url,
                    params=params,
                    timeout=self.REQUEST_TIMEOUT,
                    **({"json": json_body} if json_body is not None else {})
                )

                # Handle specific status codes
                if response.status_code == 404:
                    raise CivitaiNotFoundError(f"Not found: {endpoint}")

                if response.status_code in (401, 403):
                    raise CivitaiAuthError(response.status_code)

                if response.status_code == 429:
                    # Rate limited: the wait Civitai asks for, if it gives one
                    # in seconds, else 60 s - which is ours, and not said as its.
                    given = (response.headers.get("Retry-After") or "").strip()
                    asked = int(given) if given.isdigit() else None
                    retry_after = asked if asked is not None else 60
                    said = _civitai_says(response)
                    waits = self.wait_on_rate_limit and not getattr(
                        getattr(self, "_local", None), "no_rate_wait", False)
                    if waits and attempt < retries:
                        say(f"Rate limited, waiting {retry_after}s...")
                        again(f"Civitai is limiting requests{': ' + said if said else '.'}",
                              retry_after, attempt)
                        time.sleep(retry_after)
                        continue
                    tries = attempt + 1
                    quoted = f': "{said}"' if said else ''
                    waited = f"It asked to wait {asked} s" if asked is not None else "Civitai gave no wait time"
                    raise CivitaiRateLimitError(f"Civitai is limiting requests{quoted}. {waited}; "
                                                f"tried {tries} time{'s' if tries > 1 else ''}.", retry_after=asked)

                if response.status_code >= 500:
                    # Server error - retry with backoff. Civitai says why in
                    # the body, when it says anything: "Image search is
                    # temporarily overloaded - please retry." It used to be
                    # left unread, and the page said only "Server error: 503".
                    said = _civitai_says(response)
                    if attempt < retries:
                        wait_time = self.RETRY_BACKOFF_BASE * steps[attempt]
                        say(f"Server error {response.status_code}"
                              f"{': ' + said if said else ''}, retrying in {wait_time}s...")
                        again(f"Civitai: {said}" if said else f"Civitai answered {response.status_code}.",
                              wait_time, attempt)
                        time.sleep(wait_time)
                        continue
                    raise CivitaiAPIError(f"Civitai: {said} ({response.status_code})" if said
                                          else f"Server error: {response.status_code}")

                # Check for other errors
                response.raise_for_status()

                return response.json()

            except requests.exceptions.Timeout:
                last_error = CivitaiAPIError("Request timed out")
                if attempt < retries:
                    wait_time = self.RETRY_BACKOFF_BASE * steps[attempt]
                    say(f"Timeout, retrying in {wait_time}s...")
                    again(f"Civitai did not answer within {self.REQUEST_TIMEOUT} s.", wait_time, attempt)
                    time.sleep(wait_time)
                    continue

            except requests.exceptions.ConnectionError as e:
                last_error = CivitaiAPIError(f"Connection error: {e}")
                if attempt < retries:
                    wait_time = self.RETRY_BACKOFF_BASE * steps[attempt]
                    say(f"Connection error, retrying in {wait_time}s...")
                    again("Could not reach Civitai.", wait_time, attempt)
                    time.sleep(wait_time)
                    continue

            except CivitaiAPIError:
                # Raised above, and already saying what happened - not to be
                # wrapped again as "Request failed: ...".
                raise

            except Exception as e:
                last_error = CivitaiAPIError(f"Request failed: {e}")
                if attempt < retries:
                    wait_time = self.RETRY_BACKOFF_BASE * steps[attempt]
                    again(f"The request to Civitai failed: {e}.", wait_time, attempt)
                    time.sleep(wait_time)
                    continue

        raise last_error or CivitaiAPIError("Request failed after retries")

    def whoami(self) -> Dict[str, Any]:
        """
        The account the API key belongs to - its username, among others.

        Raises:
            CivitaiAuthError: If Civitai refuses the key, or there is none.
            CivitaiAPIError: If Civitai cannot be asked.
        """
        return self._request("GET", "/me")

    def get_model_by_hash(self, file_hash: str) -> Optional[Dict[str, Any]]:
        """
        Get model version by file hash.

        Args:
            file_hash: SHA256 hash of the model file.

        Returns:
            Version info dict with embedded model reference, or None if not found.
        """
        try:
            return self._request("GET", f"/model-versions/by-hash/{file_hash}")
        except CivitaiNotFoundError:
            return None

    def get_versions_by_hashes(self, hashes: List[str]) -> List[Dict[str, Any]]:
        """
        The versions whose files have these SHA-256s, up to 100 a call: the
        one answer that says each version's `usageControl` (#229) - the
        search and /models/{id} do not. Only published versions are
        answered; a hash nothing matches is left out.
        """
        if not hashes:
            return []
        if len(hashes) > self.VERSIONS_BY_HASH_BATCH:
            raise ValueError(f"at most {self.VERSIONS_BY_HASH_BATCH} hashes a call, not {len(hashes)}")
        answer = self._request("POST", "/model-versions/by-hash", json_body=list(hashes))
        return [v for v in answer if isinstance(v, dict)] if isinstance(answer, list) else []

    def get_model_version(self, version_id: int) -> Optional[Dict[str, Any]]:
        """
        Get one model version by its id: its baseModel, files, and the model
        it belongs to.

        Returns:
            Version info dict with embedded model reference, or None if not found.
        """
        try:
            return self._request("GET", f"/model-versions/{int(version_id)}")
        except CivitaiNotFoundError:
            return None

    def resource_details(self, version_ids: Iterable[int], alone: bool = True,
                         strict: bool = False) -> Dict[int, Optional[Dict[str, Any]]]:
        """
        What Civitai says of each version, in the website route's shape for an
        image's resource - {type, name, modelId, modelVersionName} - or None
        for a version it answers 404 for. A hundred versions a request
        (/models?modelVersionIds), each model listing only the versions asked
        for, with `nsfw` so no NSFW-rated model is left out (models_of_versions);
        a version the batch still leaves out is asked alone, where only a 404
        says it is gone. 100 of one gallery's 193 versions: 90 answered in 0.21 s,
        and the other 10 each answered 404 alone (2026-12-05). Answers kept for
        the WebUI's run. A 429 is not waited out, and ends the asking: what is
        not answered now stays unfilled, and is asked at the next fetch. Not
        `alone`, what the batch leaves out is not asked alone: Send, which the
        page waits on, asks the batch only. `strict`: a failure of the batch is
        raised, not said and passed - Send says it, where a bare checkpoint
        would otherwise read as none named (#481's follow-up).
        """
        wanted = list(dict.fromkeys(int(v) for v in version_ids if str(v).isdigit() and int(v) > 0))
        answers: Dict[int, Optional[Dict[str, Any]]] = {}
        for v in wanted:
            kept = _RESOURCE_DETAILS.get(v, _UNASKED)
            if kept is not _UNASKED:
                answers[v] = kept
        ask = [v for v in wanted if v not in answers]
        local = self.__dict__.setdefault("_local", threading.local())
        before = getattr(local, "no_rate_wait", False)
        local.no_rate_wait = True
        try:
            batches = range(0, len(ask), self.MODELS_BY_ID_BATCH)
            for number, start in enumerate(batches, 1):
                batch = ask[start:start + self.MODELS_BY_ID_BATCH]
                tell(f"Asking Civitai what {len(ask):,} resource{'' if len(ask) == 1 else 's'} of the images are"
                     + (f" ({number} of {len(batches)})" if len(batches) > 1 else ""))
                try:
                    data = self._request("GET", "/models", {"modelVersionIds": ",".join(str(v) for v in batch),
                                                            "limit": self.MODELS_BY_ID_BATCH, "nsfw": "true"})
                except CivitaiAPIError as e:
                    if strict:
                        raise
                    say(f"Resources of the images could not be asked: {e}")
                    return answers
                asked = set(batch)
                for model in (data or {}).get("items", []) or []:
                    for version in model.get("modelVersions") or []:
                        if version.get("id") in asked:
                            found = {"type": model.get("type"), "name": model.get("name"),
                                     "modelId": model.get("id"), "modelVersionName": version.get("name")}
                            answers[version["id"]] = _RESOURCE_DETAILS[version["id"]] = found
            # What the batch left out, alone: a 404 is gone; an error leaves it to the next fetch.
            for version_id in [v for v in ask if v not in answers] if alone else []:
                try:
                    version = self.get_model_version(version_id)
                except CivitaiRateLimitError as e:
                    say(f"Resource versions not asked alone: {e}")
                    break
                except CivitaiAPIError as e:
                    say(f"Resource version {version_id} could not be asked: {e}")
                    continue
                if version is None:
                    answers[version_id] = _RESOURCE_DETAILS[version_id] = None
                    continue
                model = version.get("model") or {}
                found = {"type": model.get("type"), "name": model.get("name"),
                         "modelId": version.get("modelId"), "modelVersionName": version.get("name")}
                answers[version_id] = _RESOURCE_DETAILS[version_id] = found
        finally:
            local.no_rate_wait = before
        return answers

    def get_model(self, model_id: int) -> Optional[Dict[str, Any]]:
        """
        Get full model info by ID.

        Args:
            model_id: Civitai model ID.

        Returns:
            Full model dict with all versions, or None if not found.
        """
        try:
            return self._request("GET", f"/models/{model_id}")
        except CivitaiNotFoundError:
            return None

    def search_models(
        self,
        query: str = "",
        types: Optional[List[str]] = None,
        base_models: Optional[List[str]] = None,
        sort: str = "Most Downloaded",
        period: str = "AllTime",
        nsfw: bool = False,
        tag: str = "",
        checkpoint_type: str = "",
        limit: int = 10,
        cursor: Optional[str] = None,
        ids: Optional[List[int]] = None,
    ) -> Dict[str, Any]:
        """
        Search models on Civitai using cursor-based pagination.

        Args:
            query: Search text.
            types: Model types (Checkpoint, LORA, etc).
            base_models: Base models (SD 1.5, SDXL, Pony, Flux, etc).
            sort: Sort order (Most Downloaded, Highest Rated, Newest).
            period: Time period (AllTime, Year, Month, Week, Day).
            nsfw: Include NSFW models.
            tag: Filter by tag.
            checkpoint_type: "Trained" or "Merge". Checkpoints only; the API
                rejects anything else, so an empty value is left off.
            limit: Results per page.
            cursor: Cursor for pagination (from previous response's nextCursor).
            ids: Only these models, of those the filters allow. Civitai takes
                about 4,000 in one request - the URL's length, some 32 KB, is
                the bound, not the number - and a text query ignores them.

        Returns:
            Dict with 'items' (models), 'metadata', and 'nextCursor'.
        """
        params = {
            "limit": limit,
            "sort": sort,
            "period": period,
        }

        if cursor:
            params["cursor"] = cursor
        if query:
            params["query"] = query
        # Each value its own parameter: joined by commas, Civitai refuses two
        # types and answers two base models with nothing (#341).
        if types:
            params["types"] = list(types)
        if base_models:
            params["baseModels"] = list(base_models)
        if nsfw:
            params["nsfw"] = "true"
        if tag:
            params["tag"] = tag
        if checkpoint_type in ("Trained", "Merge"):
            params["checkpointType"] = checkpoint_type
        if ids:
            params["ids"] = ",".join(str(i) for i in ids)
            # With its commas as they are: requests sends each as %2C, and
            # 3,500 ids came to 35 KB of URL, which Civitai refused (431).
            data = self._request("GET", "/models", urlencode(params, safe=",", doseq=True))
        else:
            data = self._request("GET", "/models", params)
        metadata = data.get("metadata", {}) or {}

        return {
            "items": data.get("items", []),
            "metadata": metadata,
            "nextCursor": metadata.get("nextCursor")
        }

    # /models accepts at most 100 ids, and limit caps at 100.
    MODELS_BY_ID_BATCH = 100

    # Civitai accepts checkpointType as a filter but never returns it as a
    # field - it is on neither the model nor the version payload, from either
    # /models or /models/{id}. So the value is learned from which filtered
    # query a model comes back in, rather than read from a response.
    CHECKPOINT_TYPES = ("Trained", "Merge")

    def get_checkpoint_types(self, model_ids: List[int]) -> Dict[int, str]:
        """
        Which of these checkpoint models are trained, and which are merges.

        Asks once per type per batch of a hundred ids and takes the answer from
        set membership: a model returned by the Trained query is trained, one
        returned by the Merge query is a merge, and one returned by neither is
        left out. Over this library the two sets are disjoint and together with
        the leftovers they partition the batch exactly, which is what says the
        server is applying both filters rather than ignoring one.

        Since that is inference rather than a documented field, a batch whose
        answers do not partition it is discarded rather than guessed at.

        Asked with `nsfw`, as the batches are: without it only checkpoints
        with a PG rating answer (#262) - in one library none of 43 without
        one, and 39 with it. What is left unanswered is asked once more
        without it, which answers the ones Civitai keeps out of its NSFW lists.

        Args:
            model_ids: Civitai model ids, which should be checkpoints. Asking
                about anything else simply returns nothing for it.

        Returns:
            Model id -> "Trained" or "Merge". Ids with no answer are absent.
        """
        ids = [int(i) for i in model_ids if i]
        if not ids:
            return {}

        out: Dict[int, str] = {}

        for start in range(0, len(ids), self.MODELS_BY_ID_BATCH):
            batch = ids[start:start + self.MODELS_BY_ID_BATCH]
            answered = self._checkpoint_types_of(batch, nsfw=True)
            if answered is None:
                continue
            out.update(answered)
            left = [i for i in batch if i not in answered]
            if left:
                out.update(self._checkpoint_types_of(left, nsfw=False) or {})

        return out

    def _checkpoint_types_of(self, batch: List[int], nsfw: bool) -> Optional[Dict[int, str]]:
        """get_checkpoint_types() for one batch, asked with or without `nsfw`.
        None when the batch failed or its answers do not partition it."""
        wanted = set(batch)
        answers: Dict[str, set] = {}

        for kind in self.CHECKPOINT_TYPES:
            params: Dict[str, Any] = {
                "ids": ",".join(str(i) for i in batch),
                "checkpointType": kind,
                "limit": self.MODELS_BY_ID_BATCH,
            }
            if nsfw:
                params["nsfw"] = "true"
            try:
                data = self._request("GET", "/models", params=params)
            except CivitaiAPIError as e:
                say(f"checkpointType {kind} batch failed: {e}")
                return None

            # An id we did not ask about means `ids` was not applied, and
            # the whole answer is about somebody else's models.
            returned = {m.get("id") for m in (data.get("items") or []) if m.get("id")}
            answers[kind] = returned & wanted
            if returned - wanted:
                say("checkpointType answer included ids that were "
                      "not asked for; ignoring this batch")
                return None

        trained, merged = answers["Trained"], answers["Merge"]
        if trained & merged:
            say("a model came back as both Trained and Merge; "
                  "ignoring this batch")
            return None

        out = {model_id: "Trained" for model_id in trained}
        out.update({model_id: "Merge" for model_id in merged})
        return out

    def get_models_by_ids(self, model_ids: List[int], nsfw: bool = True) -> Dict[int, Dict[str, Any]]:
        """
        Fetch several models in one request each 100, keyed by id.

        A metadata refresh needs the full model payload for every model in the
        library. Asking per model is one call each; `ids` collapses that to one
        call per hundred, which is the difference between minutes and seconds.

        An id missing from the result is not one Civitai deleted (#262): with
        `nsfw` it leaves out the models it marks `minor`, without it every
        model with no PG rating, and some models either way. Only
        get_model()'s None says a model is gone.

        Args:
            model_ids: Civitai model ids.
            nsfw: ask for NSFW models too. Asked again without it, the
                `minor` ones come back.

        Returns:
            Dict of model id to the model payload.
        """
        found: Dict[int, Dict[str, Any]] = {}
        unique = list(dict.fromkeys(int(m) for m in model_ids if m))

        for start in range(0, len(unique), self.MODELS_BY_ID_BATCH):
            batch = unique[start:start + self.MODELS_BY_ID_BATCH]
            params: Dict[str, Any] = {"ids": ",".join(str(m) for m in batch), "limit": len(batch)}
            if nsfw:
                # Without it Civitai strips every showcase image but PG, and
                # the version's cover goes with them - see version_covers().
                params["nsfw"] = "true"
            data = self._request("GET", "/models", params)
            for item in (data or {}).get("items", []) or []:
                if item.get("id"):
                    found[item["id"]] = item

        return found

    def models_of_versions(self, version_ids: List[int]) -> Dict[int, int]:
        """
        Which model holds each of these versions, a hundred versions a
        request (#456).

        /models with `modelVersionIds` answers the models holding them, each
        listing only the versions named - so the answer is read for which
        model holds which version, never kept as a model's payload. Asked with
        `nsfw`, or Civitai leaves out every NSFW-rated model, and with no sort
        or period: a period of Day emptied such a request (probed,
        2026-11-30). A version the answer leaves out may still exist, as with
        `ids` (#262): its caller asks it alone.

        Returns:
            Version id -> model id, for the versions answered.
        """
        found: Dict[int, int] = {}
        unique = list(dict.fromkeys(int(v) for v in version_ids if v))
        batches = range(0, len(unique), self.MODELS_BY_ID_BATCH)
        for number, start in enumerate(batches, 1):
            batch = unique[start:start + self.MODELS_BY_ID_BATCH]
            tell(f"Asking Civitai which models hold {len(unique):,} version{'' if len(unique) == 1 else 's'}"
                 + (f" ({number} of {len(batches)})" if len(batches) > 1 else ""))
            data = self._request("GET", "/models", {"modelVersionIds": ",".join(str(v) for v in batch),
                                                    "limit": self.MODELS_BY_ID_BATCH, "nsfw": "true"})
            asked = set(batch)
            for item in (data or {}).get("items", []) or []:
                for version in item.get("modelVersions") or []:
                    if item.get("id") and version.get("id") in asked:
                        found[version["id"]] = item["id"]
        return found

    def get_models_or_gone(self, model_ids: List[int], ask_without_nsfw: bool = True,
                           known_gone: Iterable[int] = (),
                           alone: Optional[List[int]] = None,
                           ) -> Tuple[Dict[int, Dict[str, Any]], Set[int]]:
        """
        Civitai's models by id, and the ids it answered 404 for.

        A batch (/models?ids) leaves out more than deleted models (#262): with
        `nsfw` the ones Civitai keeps out of its NSFW lists, and some either
        way - 5 of the 18 one library's batch left out still existed. So what
        it leaves out is asked again without `nsfw`, and what is still missing
        alone, where only a 404 says gone (#260). One that could not be asked
        is in neither.

        Args:
            model_ids: Civitai model ids.
            ask_without_nsfw: the second batch. Without `nsfw` Civitai strips
                every showcase image but PG, and the version's cover with them:
                a caller that stores the payload - the metadata sync - goes
                straight to asking alone.
            known_gone: ids Civitai answered 404 for before. Left out of the
                batches, they are gone without being asked alone again.
            alone: given a list, the ids asked alone are added to it.
        """
        models = self.get_models_by_ids(model_ids)
        left = [m for m in model_ids if m not in models]
        if left and ask_without_nsfw:
            try:
                models.update(self.get_models_by_ids(left, nsfw=False))
            except Exception as e:
                say(f"Models {left} could not be asked again: {e}")
        known_gone = set(known_gone)
        gone = set()
        for model_id in [m for m in model_ids if m not in models]:
            if model_id in known_gone:
                gone.add(model_id)
                continue
            if alone is not None:
                alone.append(model_id)
            try:
                model = self.get_model(model_id)
            except Exception as e:
                say(f"Model {model_id} could not be asked: {e}")
                continue
            if model is None:
                gone.add(model_id)
            else:
                models[model_id] = model
        return models, gone

    def search_tags(
        self,
        query: str = "",
        limit: int = 20,
        page: int = 1
    ) -> Dict[str, Any]:
        """
        Search tags on Civitai.

        Args:
            query: Search text to filter tags by name.
            limit: Results per page (max 200).
            page: Page number.

        Returns:
            Dict with 'items' (tags) and 'metadata' (pagination info).
        """
        params = {
            "limit": limit,
            "page": page,
        }

        if query:
            params["query"] = query

        data = self._request("GET", "/tags", params)

        return {
            "items": data.get("items", []),
            "metadata": data.get("metadata", {})
        }

    def get_enums(self) -> Dict[str, List[str]]:
        """
        Fetch the enums Civitai accepts as filter values.

        Keys include ModelType, BaseModel, ActiveBaseModel (the subset still
        being published) and BaseModelType. Hardcoding these goes stale every
        time Civitai ships a new base model.

        Returns:
            Dict of enum name to list of values.
        """
        data = self._request("GET", "/enums")
        if not isinstance(data, dict):
            return {}
        return {k: v for k, v in data.items() if isinstance(v, list)}

    @staticmethod
    def _public_meta_apart(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        """
        Each image's `meta`, as the public images list gives it asked withMeta=true,
        kept as `metaPublic`, with when it came (`metaPublicAt`); `meta` is null,
        as the list always answered before. `meta` is the website route's half
        (the 0.92.8 download fix): the two are kept apart in the stored record and
        resolved where they are read (prompt_filter.resolved_meta).
        """
        now = stamp_now()
        for item in items:
            if not isinstance(item, dict) or "meta" not in item:
                continue
            public = item.get("meta")
            item["meta"] = None
            # Asked by its id, an image made on Civitai's own generator comes
            # with its meta one level down, `{id, meta: {...}}`, where its
            # version's gallery page gives it flat: taken as the page gives it.
            # One with no generation data comes `{id, meta: null}`: none, as
            # the page gives it, or its Send stayed enabled (#488).
            if (isinstance(public, dict) and "meta" in public and set(public) <= {"id", "meta"}
                    and (public["meta"] is None or isinstance(public["meta"], dict))):
                public = public["meta"]
            if isinstance(public, dict) and public:
                item["metaPublic"] = public
                item["metaPublicAt"] = now
        return items

    def get_model_images(
        self,
        version_id: int,
        cursor: str = None,
        limit: int = 100
    ) -> Dict[str, Any]:
        """
        Get images for a model version using cursor-based pagination.

        Args:
            version_id: Civitai model version ID.
            cursor: Cursor for pagination (from previous response's nextCursor).
            limit: Results per page (max 100 for cursor to work).

        Returns:
            Dict with 'images' and 'next_cursor' (None if no more pages).
        """
        params = {
            "modelVersionId": version_id,
            "limit": min(limit, 100),  # Use 100 to ensure cursor is returned
            "nsfw": "X",  # Include all NSFW levels up to X
            # Without it every image comes with `meta: null`, and its prompt
            # only from the website's route, which Civitai refuses (403, then a
            # 429 asking an hour). With it, most images come with their meta,
            # kept apart as `metaPublic` (_public_meta_apart).
            "withMeta": "true",
        }

        if cursor:
            params["cursor"] = cursor

        tell("Asking Civitai for images...")
        try:
            data = self._request("GET", "/images", params)
        except CivitaiNotFoundError:
            return {"images": [], "next_cursor": None}

        items = self._public_meta_apart(data.get("items", []) or [])
        metadata = data.get("metadata", {}) or {}

        # Get next cursor for pagination (None if no more pages)
        next_cursor = metadata.get("nextCursor")

        return {
            "images": items,
            "next_cursor": next_cursor
        }

    def get_images_by_ids(self, ids: List[int], nsfw: str = "X",
                          base_models: Optional[List[str]] = None,
                          media: str = "", with_meta: bool = True) -> List[Dict[str, Any]]:
        """
        Those of `ids` Civitai has and its filters let through (#481): at most
        100 ids a request - more are refused - with `limit` sent as 100, as a
        lower one cuts the answer and leaves a cursor. `nsfw` is one of
        Civitai's image levels, which add up (None, Soft, Mature, X); `media`
        "image" or "video", or "" for both. Each base model its own parameter,
        as the model search sends them (comma-joined answered the same here).
        Their public meta comes apart as get_model_images' does. `with_meta`
        False leaves `withMeta` out: a probe of Civitai mode's period starts
        reads only ids and dates (#485).
        """
        if len(ids) > 100:
            raise ValueError("Civitai takes at most 100 image ids a request")
        params: Dict[str, Any] = {
            "ids": ",".join(str(int(i)) for i in ids),
            "limit": 100,
            "nsfw": nsfw,
        }
        if with_meta:
            params["withMeta"] = "true"
        if base_models:
            params["baseModels"] = list(base_models)
        if media:
            params["type"] = media
        try:
            data = self._request("GET", "/images", params)
        except CivitaiNotFoundError:
            return []
        items = (data.get("items") or []) if isinstance(data, dict) else []
        return self._public_meta_apart([item for item in items if isinstance(item, dict)])

    def newest_images(self) -> List[Tuple[int, Optional[datetime]]]:
        """
        Civitai's 20 newest images, at every level (#481): each its id and its
        upload date (`createdAt`, read with `moment`), None where it has none
        or it cannot be read (#485). An item with no int id is left out.
        """
        data = self._request("GET", "/images", {"sort": "Newest", "nsfw": "X", "limit": 20})
        items = (data.get("items") or []) if isinstance(data, dict) else []
        return [(item["id"], moment(item.get("createdAt"))) for item in items
                if isinstance(item, dict) and isinstance(item.get("id"), int) and not isinstance(item["id"], bool)]

    def get_image(self, image_id: int) -> Optional[Dict[str, Any]]:
        """
        One image by its id, as a page of a version's images gives each:
        its size, base model, type, level and address, `meta` null and its
        public meta as `metaPublic` where Civitai has one (#458).

        Returns:
            The image, or None where Civitai has no such image: it answers
            an empty page for an id it does not know, and a 404 is read so
            too, as get_model_images reads one.
        """
        tell("Asking Civitai for the image...")
        try:
            data = self._request("GET", "/images", {"imageId": int(image_id), "nsfw": "X", "withMeta": "true"})
        except CivitaiNotFoundError:
            return None
        items = (data.get("items") or []) if isinstance(data, dict) else []
        found = next((item for item in items if isinstance(item, dict) and item.get("id") == int(image_id)), None)
        return self._public_meta_apart([found])[0] if found is not None else None

    def close(self):
        """Close the session."""
        self.session.close()

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        self.close()


