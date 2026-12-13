"""Contrat de la file des traitements (implémentée sur PostgreSQL dans `jobs.postgres`)."""

from typing import Protocol

from jobs.model import EngravingSuccess, JobSuccess, QueuedJob


class QueueUnavailableError(Exception):
    """La base est injoignable ou son schéma n'est pas encore en place."""


class JobQueue(Protocol):
    def claim(self, worker_id: str, lease_s: float) -> QueuedJob | None:
        """Réserve pour `lease_s` secondes le plus ancien job disponible : regravures d'abord
        (le musicien attend devant l'aperçu), puis membres, puis essais sans compte."""
        ...

    def succeed(
        self, job: QueuedJob, worker_id: str, success: JobSuccess | EngravingSuccess
    ) -> bool:
        """Range le résultat ; faux si le bail a été perdu entre-temps."""
        ...

    def fail(
        self,
        job: QueuedJob,
        worker_id: str,
        message: str,
        details: str,
        *,
        retry_in_s: float | None,
    ) -> bool:
        """Échec définitif, ou nouvelle tentative différée s'il en reste. Une regravure en échec
        garde la gravure précédente : le job redevient réussi, avec le message d'erreur."""
        ...

    def release_abandoned(self, worker_id: str) -> int:
        """Remet en file les jobs dont le bail a expiré ou que ce worker tenait avant de redémarrer.

        Appelé uniquement entre deux traitements : le worker ne tient alors aucun job.
        """
        ...

    def wait(self, timeout_s: float) -> None:
        """Attend qu'un job soit annoncé, au plus `timeout_s` secondes."""
        ...

    def close(self) -> None: ...
