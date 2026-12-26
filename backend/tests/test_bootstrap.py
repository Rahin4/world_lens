"""Tests for the B2 bootstrap: raw DuckDB and gzip-compressed downloads."""

from __future__ import annotations

import gzip
from pathlib import Path

from app.bootstrap import extract_warehouse, warehouse_urls


def test_warehouse_urls_put_config_source_first(monkeypatch) -> None:
    monkeypatch.setenv("WORLDLENS_WAREHOUSE_URL", "https://example.test/backup.duckdb")
    urls = warehouse_urls()
    assert urls[0].startswith("https://github.com/Rahin4/world_lens/releases/download/")
    assert urls[0].endswith("/worldlens.duckdb.gz")
    assert urls[-1] == "https://example.test/backup.duckdb"


def test_extract_raw_file_moves_into_place(tmp_path: Path) -> None:
    src = tmp_path / "worldlens.duckdb.part"
    dest = tmp_path / "worldlens.duckdb"
    src.write_bytes(b"DUCK-data")
    assert extract_warehouse(src, dest) is False
    assert dest.read_bytes() == b"DUCK-data"
    assert not src.exists()


def test_extract_gzip_file_unpacks(tmp_path: Path) -> None:
    src = tmp_path / "worldlens.duckdb.part"
    dest = tmp_path / "worldlens.duckdb"
    payload = b"DUCK-data" * 5000
    src.write_bytes(gzip.compress(payload))
    assert extract_warehouse(src, dest) is True
    assert dest.read_bytes() == payload
    assert not src.exists()
    assert not (tmp_path / "worldlens.duckdb.unpack").exists()
