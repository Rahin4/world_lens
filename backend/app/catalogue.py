"""Indicator and source catalogue.

The YAML catalogue is the single source of truth for:
- which open data sources Orbichron uses and how they are licensed,
- which canonical indicators exist, with units and validation bounds,
- which upstream indicator code (World Bank code or OWID column) feeds each one.
"""

from __future__ import annotations

from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

Topic = Literal["gdp", "inflation", "trade", "energy", "context", "health", "poverty", "jobs_education"]
ValueType = Literal["level", "rate", "share", "per_capita", "index"]
Driver = Literal["world_bank", "owid"]
DerivedFormula = Literal["difference"]

TOPICS: tuple[str, ...] = ("gdp", "inflation", "trade", "energy", "context", "health", "poverty", "jobs_education")


class CatalogueError(ValueError):
    """Raised when the catalogue file is missing, malformed, or inconsistent."""


class SourceDef(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(pattern=r"^[a-z][a-z0-9_]*$")
    name: str
    driver: Driver
    homepage: str | None = None
    license: str
    terms_url: str | None = None
    attribution_text: str
    data_url: str | None = None

    @model_validator(mode="after")
    def _check(self) -> SourceDef:
        if self.driver == "owid" and not self.data_url:
            raise ValueError("owid sources must define data_url")
        return self


class SourceRef(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_id: str
    code: str | None = None
    name: str | None = None
    priority: int = Field(default=1, ge=1)


class IndicatorDef(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(pattern=r"^[a-z][a-z0-9_]*$")
    name: str
    short_name: str | None = None
    topic: Topic
    unit: str
    value_type: ValueType
    decimals: int = Field(default=1, ge=0, le=6)
    description: str = ""
    frequency: Literal["annual"] = "annual"
    coverage_note: str | None = None
    higher_is_better: bool | None = None
    min_value: float | None = None
    max_value: float | None = None
    min_countries: int = Field(default=100, ge=1)
    max_lag_years: int = Field(default=3, ge=0)
    derived: bool = False
    derived_formula: DerivedFormula | None = None
    derived_from: list[str] = Field(default_factory=list)
    sources: list[SourceRef]

    @model_validator(mode="after")
    def _check(self) -> IndicatorDef:
        if not self.sources:
            raise ValueError("indicator must reference at least one source")
        source_ids = [s.source_id for s in self.sources]
        if len(set(source_ids)) != len(source_ids):
            raise ValueError("indicator lists the same source more than once")
        primary = [s for s in self.sources if s.priority == 1]
        if len(primary) != 1:
            raise ValueError("indicator must have exactly one priority-1 source")
        if self.derived:
            if self.derived_formula is None or len(self.derived_from) != 2:
                raise ValueError("derived indicators need derived_formula and exactly two derived_from inputs")
            if any(s.code for s in self.sources):
                raise ValueError("derived indicators must not declare a source code")
        else:
            if self.derived_from or self.derived_formula is not None:
                raise ValueError("non-derived indicators must not declare derived_* fields")
            if any(not s.code for s in self.sources):
                raise ValueError("all sources of a non-derived indicator need a code")
        if self.min_value is not None and self.max_value is not None and self.min_value >= self.max_value:
            raise ValueError("min_value must be lower than max_value")
        return self

    @property
    def primary_ref(self) -> SourceRef:
        return next(s for s in self.sources if s.priority == 1)


class _RawCatalogue(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: int
    sources: list[SourceDef]
    indicators: list[IndicatorDef]


class Catalogue:
    """Validated, indexed view of the YAML catalogue."""

    def __init__(self, version: int, sources: list[SourceDef], indicators: list[IndicatorDef]):
        self.version = version
        self.sources = sources
        self.indicators = indicators

        self._sources: dict[str, SourceDef] = {}
        for source in sources:
            if source.id in self._sources:
                raise CatalogueError(f"duplicate source id: {source.id}")
            self._sources[source.id] = source

        self._indicators: dict[str, IndicatorDef] = {}
        for indicator in indicators:
            if indicator.id in self._indicators:
                raise CatalogueError(f"duplicate indicator id: {indicator.id}")
            self._indicators[indicator.id] = indicator

        for indicator in indicators:
            for ref in indicator.sources:
                if ref.source_id not in self._sources:
                    raise CatalogueError(f"indicator '{indicator.id}' references unknown source '{ref.source_id}'")
            if indicator.derived:
                for dep_id in indicator.derived_from:
                    dep = self._indicators.get(dep_id)
                    if dep is None:
                        raise CatalogueError(f"derived indicator '{indicator.id}' depends on unknown '{dep_id}'")
                    if dep.derived:
                        raise CatalogueError(f"derived indicator '{indicator.id}' cannot depend on derived '{dep_id}'")
                    if dep.primary_ref.source_id != indicator.primary_ref.source_id:
                        raise CatalogueError(
                            f"derived indicator '{indicator.id}' and its input '{dep_id}' must share a source"
                        )

    @classmethod
    def from_dict(cls, data: object) -> Catalogue:
        if not isinstance(data, dict):
            raise CatalogueError("catalogue root must be a mapping")
        try:
            raw = _RawCatalogue.model_validate(data)
        except ValidationError as exc:
            raise CatalogueError(f"invalid catalogue: {exc}") from exc
        return cls(raw.version, raw.sources, raw.indicators)

    @classmethod
    def from_text(cls, text: str) -> Catalogue:
        try:
            data = yaml.safe_load(text)
        except yaml.YAMLError as exc:
            raise CatalogueError(f"catalogue is not valid YAML: {exc}") from exc
        return cls.from_dict(data)

    def source(self, source_id: str) -> SourceDef:
        try:
            return self._sources[source_id]
        except KeyError as exc:
            raise CatalogueError(f"unknown source '{source_id}'") from exc

    def indicator(self, indicator_id: str) -> IndicatorDef:
        try:
            return self._indicators[indicator_id]
        except KeyError as exc:
            raise CatalogueError(f"unknown indicator '{indicator_id}'") from exc

    def indicators_for_source(self, source_id: str, *, include_derived: bool = False) -> list[IndicatorDef]:
        return [
            ind
            for ind in self.indicators
            if ind.primary_ref.source_id == source_id and (include_derived or not ind.derived)
        ]

    def derived_indicators(self) -> list[IndicatorDef]:
        return [ind for ind in self.indicators if ind.derived]


def load_catalogue(path: Path) -> Catalogue:
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise CatalogueError(f"cannot read catalogue at {path}: {exc}") from exc
    return Catalogue.from_text(text)
