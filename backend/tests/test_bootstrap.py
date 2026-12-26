"""Tests for the B2 bootstrap: raw DuckDB and gzip-compressed downloads."""

from __future__ import annotations

import gzip
from pathlib import Path

from app.bootstrap import extract_warehouse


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
