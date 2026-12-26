"""Shared fixtures for the Orbichron pipeline tests."""

from __future__ import annotations

from pathlib import Path

import pytest

from app.catalogue import Catalogue, load_catalogue

CATALOGUE_PATH = Path(__file__).resolve().parents[1] / "catalogue" / "catalogue.yaml"


@pytest.fixture(scope="session")
def catalogue() -> Catalogue:
    return load_catalogue(CATALOGUE_PATH)
