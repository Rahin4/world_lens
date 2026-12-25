"""Catalogue parsing and consistency checks."""

from __future__ import annotations

import pytest

from app.catalogue import Catalogue, CatalogueError, load_catalogue


def test_catalogue_loads(catalogue):
    assert catalogue.version == 1
    assert len(catalogue.sources) == 3
    assert len(catalogue.indicators) == 105
    ids = [ind.id for ind in catalogue.indicators]
    assert len(ids) == len(set(ids))
    topics = {ind.topic for ind in catalogue.indicators}
    assert topics == {"gdp", "inflation", "trade", "energy", "context", "health", "poverty", "jobs_education"}


def test_every_source_has_license_and_attribution(catalogue):
    for source in catalogue.sources:
        assert source.license
        assert source.attribution_text


def test_every_indicator_has_primary_source(catalogue):
    for indicator in catalogue.indicators:
        ref = indicator.primary_ref
        assert ref.priority == 1
        assert catalogue.source(ref.source_id) is not None
        if not indicator.derived:
            assert ref.code


def test_derived_indicator_is_consistent(catalogue):
    derived = catalogue.derived_indicators()
    assert [d.id for d in derived] == ["trade_balance_usd"]
    indicator = derived[0]
    assert indicator.derived_from == ["exports_usd", "imports_usd"]


def test_unknown_source_is_rejected():
    with pytest.raises(CatalogueError):
        Catalogue.from_dict(
            {
                "version": 1,
                "sources": [],
                "indicators": [
                    {
                        "id": "x",
                        "name": "X",
                        "topic": "gdp",
                        "unit": "u",
                        "value_type": "level",
                        "sources": [{"source_id": "missing", "code": "C"}],
                    }
                ],
            }
        )


def test_catalogue_file_is_valid():
    from pathlib import Path

    path = Path(__file__).resolve().parents[1] / "catalogue" / "catalogue.yaml"
    assert len(load_catalogue(path).indicators) == 105
