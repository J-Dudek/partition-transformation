import os
import signal
import threading
from pathlib import Path

import pytest

from jobs.main import EXIT_CONFIGURATION_ERROR, main, make_runner, stop_on_signals
from jobs.settings import WorkerSettings
from tests.jobs.fakes import FakeQueue


def test_une_configuration_invalide_arrete_le_service(caplog: pytest.LogCaptureFixture) -> None:
    assert main({}, stop=threading.Event()) == EXIT_CONFIGURATION_ERROR
    assert "DATABASE_URL" in caplog.text


def test_le_service_s_arrete_quand_on_le_demande() -> None:
    stop = threading.Event()
    stop.set()
    assert main({"DATABASE_URL": "postgresql://db/p"}, stop=stop) == 0


def test_le_runner_reprend_les_reglages(tmp_path: Path) -> None:
    settings = WorkerSettings("postgresql://db/p", tmp_path, "nas-1", retry_delay_s=30.0)
    queue = FakeQueue()

    runner = make_runner(settings, queue)

    assert runner.queue is queue
    assert runner.worker_id == "nas-1"
    assert runner.lease_s == settings.lease_s
    assert runner.retry_delay_s == 30.0


def test_sigterm_demande_l_arret() -> None:
    previous = signal.getsignal(signal.SIGTERM)
    try:
        stop = stop_on_signals()
        os.kill(os.getpid(), signal.SIGTERM)
        assert stop.wait(timeout=1)
    finally:
        signal.signal(signal.SIGTERM, previous)
        signal.signal(signal.SIGINT, signal.default_int_handler)
