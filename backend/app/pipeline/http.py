"""HTTP client with retries and a raw-snapshot store.

Every upstream payload is written to ``data/raw/<source>/<name>/<timestamp>.<ext>``
(plus a ``latest.<ext>`` copy) before it is parsed. That keeps ingestion
reproducible, makes ``--offline`` replays possible, and means a failed refresh can
never wipe out good data already in the warehouse.
"""

from __future__ import annotations

import json
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx

USER_AGENT = "WorldLens/0.1 (open-data pipeline; https://github.com/worldlens)"
RETRY_STATUS = frozenset({429, 500, 502, 503, 504})
RETRY_AFTER_CAP_SECONDS = 30.0
_SAFE_SEGMENT = re.compile(r"^[A-Za-z0-9_.-]+$")


class FetchError(RuntimeError):
    """A remote request failed, or a cached payload is missing/invalid."""


def loads_json(content: bytes, *, context: str) -> Any:
    """Decode JSON bytes, raising FetchError with context on failure."""
    try:
        return json.loads(content)
    except (ValueError, UnicodeDecodeError) as exc:
        raise FetchError(f"invalid JSON from {context}: {exc}") from exc


def _parse_retry_after(value: str | None) -> float | None:
    if not value:
        return None
    try:
        return max(0.0, float(value))
    except ValueError:
        return None


class HttpClient:
    """Small wrapper around httpx.Client with bounded exponential backoff."""

    def __init__(
        self,
        *,
        timeout: float = 60.0,
        max_attempts: int = 4,
        backoff_base: float = 1.0,
        sleep: Callable[[float], None] = time.sleep,
        transport: httpx.BaseTransport | None = None,
        client: httpx.Client | None = None,
    ):
        if max_attempts < 1:
            raise ValueError("max_attempts must be >= 1")
        self.max_attempts = max_attempts
        self.backoff_base = backoff_base
        self._sleep = sleep
        self._owns_client = client is None
        self._client = client or httpx.Client(
            timeout=timeout,
            follow_redirects=True,
            transport=transport,
            headers={"User-Agent": USER_AGENT, "Accept-Encoding": "gzip, deflate"},
        )
        self._client.headers.setdefault("User-Agent", USER_AGENT)

    def __enter__(self) -> HttpClient:
        return self

    def __exit__(self, *exc_info: object) -> None:
        self.close()

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def get(self, url: str, params: dict[str, Any] | None = None) -> httpx.Response:
        last_error = "unknown error"
        for attempt in range(1, self.max_attempts + 1):
            retry_after: float | None = None
            try:
                response = self._client.get(url, params=params)
            except httpx.HTTPError as exc:
                last_error = f"{type(exc).__name__}: {exc}"
            else:
                if response.status_code < 400:
                    return response
                last_error = f"HTTP {response.status_code} for {url}"
                if response.status_code not in RETRY_STATUS:
                    raise FetchError(last_error)
                retry_after = _parse_retry_after(response.headers.get("Retry-After"))
            if attempt < self.max_attempts:
                delay = retry_after if retry_after is not None else self.backoff_base * (2 ** (attempt - 1))
                self._sleep(min(delay, RETRY_AFTER_CAP_SECONDS))
        raise FetchError(f"{last_error} (after {self.max_attempts} attempts)")

    def get_json(self, url: str, params: dict[str, Any] | None = None) -> Any:
        response = self.get(url, params=params)
        return loads_json(response.content, context=url)


@dataclass(frozen=True)
class RawSnapshot:
    path: Path
    from_cache: bool


class RawStore:
    """Versioned raw snapshots on the local filesystem."""

    def __init__(self, root: Path):
        self.root = root

    def _folder(self, source_id: str, name: str) -> Path:
        for segment in (source_id, name):
            if not _SAFE_SEGMENT.match(segment):
                raise ValueError(f"unsafe raw snapshot path segment: {segment!r}")
        return self.root / source_id / name

    def save(self, source_id: str, name: str, content: bytes, ext: str) -> RawSnapshot:
        if not _SAFE_SEGMENT.match(ext):
            raise ValueError(f"unsafe raw snapshot extension: {ext!r}")
        folder = self._folder(source_id, name)
        folder.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")
        path = folder / f"{stamp}.{ext}"
        path.write_bytes(content)
        (folder / f"latest.{ext}").write_bytes(content)
        return RawSnapshot(path=path, from_cache=False)

    def latest(self, source_id: str, name: str, ext: str) -> RawSnapshot:
        path = self._folder(source_id, name) / f"latest.{ext}"
        if not path.is_file():
            raise FetchError(f"no cached {ext} snapshot for {source_id}/{name} at {path}")
        return RawSnapshot(path=path, from_cache=True)
