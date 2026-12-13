from pathlib import Path

import pytest

from jobs.settings import SettingsError, WorkerSettings
from pipeline.config import DEFAULT_CONFIG


def test_les_reglages_sont_lus_dans_l_environnement() -> None:
    settings = WorkerSettings.from_env(
        {
            "DATABASE_URL": "postgresql://worker@db/partitions",
            "STORAGE_ROOT": "/volume1/partitions",
            "WORKER_ID": "nas-1",
            "WORKER_POLL_SECONDS": "2.5",
            "AUDIVERIS_COMMAND": "java -jar '/opt/audiveris/app.jar'",
        },
        default_worker_id="hote-42",
    )
    assert settings.database_url == "postgresql://worker@db/partitions"
    assert settings.storage_root == Path("/volume1/partitions")
    assert settings.worker_id == "nas-1"
    assert settings.poll_interval_s == 2.5
    assert settings.audiveris_command == ("java", "-jar", "/opt/audiveris/app.jar")


def test_des_valeurs_par_defaut_conviennent_au_conteneur() -> None:
    settings = WorkerSettings.from_env({"DATABASE_URL": "postgresql://db/p"}, default_worker_id="h")
    assert settings.storage_root == Path("/data")
    assert settings.worker_id == "h"
    assert settings.audiveris_command == ("audiveris",)


def test_la_configuration_du_pipeline_recoit_la_commande_audiveris() -> None:
    settings = WorkerSettings.from_env(
        {"DATABASE_URL": "postgresql://db/p", "AUDIVERIS_COMMAND": "/opt/a/Audiveris"},
        default_worker_id="h",
    )
    config = settings.pipeline_config()
    assert config.audiveris_command == ("/opt/a/Audiveris",)
    assert config.page == DEFAULT_CONFIG.page


def test_le_bail_couvre_le_delai_maximal_d_audiveris() -> None:
    settings = WorkerSettings.from_env({"DATABASE_URL": "postgresql://db/p"}, default_worker_id="h")
    assert settings.lease_s > settings.pipeline_config().omr_timeout_s


def test_l_adresse_de_la_base_est_obligatoire() -> None:
    with pytest.raises(SettingsError, match="DATABASE_URL"):
        WorkerSettings.from_env({}, default_worker_id="h")


@pytest.mark.parametrize("value", ["zero", "0", "-3"])
def test_un_intervalle_d_attente_invalide_est_refuse(value: str) -> None:
    env = {"DATABASE_URL": "postgresql://db/p", "WORKER_POLL_SECONDS": value}
    with pytest.raises(SettingsError, match="WORKER_POLL_SECONDS"):
        WorkerSettings.from_env(env, default_worker_id="h")
