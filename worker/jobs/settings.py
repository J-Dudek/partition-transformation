"""Réglages de déploiement du worker, lus dans les variables d'environnement."""

import shlex
from collections.abc import Mapping
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Self

from pipeline.config import DEFAULT_CONFIG, PipelineConfig

DEFAULT_STORAGE_ROOT = Path("/data")
LEASE_MARGIN_S = 300.0
"""Marge du bail au-delà du délai maximal d'Audiveris (lecture, gravure, écriture)."""


class SettingsError(ValueError):
    """Variable d'environnement absente ou invalide."""


@dataclass(frozen=True)
class WorkerSettings:
    database_url: str
    storage_root: Path = DEFAULT_STORAGE_ROOT
    worker_id: str = "worker"
    poll_interval_s: float = 5.0
    audiveris_command: tuple[str, ...] = DEFAULT_CONFIG.audiveris_command
    retry_delay_s: float = 60.0
    reconnect_delay_s: float = 10.0

    @classmethod
    def from_env(cls, env: Mapping[str, str], *, default_worker_id: str) -> Self:
        database_url = env.get("DATABASE_URL", "").strip()
        if not database_url:
            raise SettingsError("variable DATABASE_URL manquante (postgresql://…)")
        command = env.get("AUDIVERIS_COMMAND")
        return cls(
            database_url=database_url,
            storage_root=Path(env.get("STORAGE_ROOT", cls.storage_root)),
            worker_id=env.get("WORKER_ID") or default_worker_id,
            poll_interval_s=_seconds(env, "WORKER_POLL_SECONDS", cls.poll_interval_s),
            audiveris_command=tuple(shlex.split(command)) if command else cls.audiveris_command,
        )

    def pipeline_config(self, base: PipelineConfig = DEFAULT_CONFIG) -> PipelineConfig:
        return replace(base, audiveris_command=self.audiveris_command)

    @property
    def lease_s(self) -> float:
        """Durée pendant laquelle un job réclamé reste réservé à ce worker."""
        return self.pipeline_config().omr_timeout_s + LEASE_MARGIN_S


def _seconds(env: Mapping[str, str], name: str, default: float) -> float:
    raw = env.get(name)
    if raw is None:
        return default
    try:
        value = float(raw)
    except ValueError as error:
        raise SettingsError(f"{name} doit être un nombre de secondes") from error
    if value <= 0:
        raise SettingsError(f"{name} doit être positif")
    return value
