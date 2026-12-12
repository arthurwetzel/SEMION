"""Konfiguration über Umgebungsvariablen."""

from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    database_url: str
    default_tenant: str


def get_settings() -> Settings:
    return Settings(
        database_url=os.environ.get(
            "SEMIOM_DATABASE_URL", "postgresql://semiom:semiom@localhost:5432/semiom"
        ),
        default_tenant=os.environ.get("SEMIOM_DEFAULT_TENANT", "default"),
    )
