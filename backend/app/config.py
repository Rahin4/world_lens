"""Runtime settings for the Orbichron backend.

All paths default to the monorepo layout and can be overridden with environment
variables (useful for tests and container deployments).
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent


@dataclass(frozen=True)
class Settings:
    catalogue_path: Path
    data_dir: Path

    @property
    def raw_dir(self) -> Path:
        return self.data_dir / "raw"

    @property
    def warehouse_path(self) -> Path:
        return self.data_dir / "warehouse" / "orbichron.duckdb"

    @property
    def reports_dir(self) -> Path:
        return self.data_dir / "reports"


def load_settings() -> Settings:
    data_dir = Path(os.environ.get("ORBICHRON_DATA_DIR", REPO_ROOT / "data")).expanduser().resolve()
    catalogue_path = Path(
        os.environ.get("ORBICHRON_CATALOGUE", BACKEND_DIR / "catalogue" / "catalogue.yaml")
    ).expanduser().resolve()
    return Settings(catalogue_path=catalogue_path, data_dir=data_dir)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return load_settings()
