"""Assemblage du service : réglages, file PostgreSQL, volume et pipeline."""

import logging
import os
import signal
import socket
import threading
from collections.abc import Mapping
from functools import partial
from pathlib import Path
from types import FrameType

from jobs.postgres import PostgresJobQueue
from jobs.queue import JobQueue
from jobs.runner import Runner, serve
from jobs.settings import SettingsError, WorkerSettings
from jobs.storage import Storage
from pipeline.config import PipelineConfig
from pipeline.omr import run_command
from pipeline.process import ProcessRequest, ProcessResult, process

logger = logging.getLogger("jobs")

EXIT_CONFIGURATION_ERROR = 2


def main(env: Mapping[str, str] = os.environ, *, stop: threading.Event | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    try:
        settings = WorkerSettings.from_env(env, default_worker_id=socket.gethostname())
    except SettingsError as error:
        logger.error("configuration invalide : %s", error)
        return EXIT_CONFIGURATION_ERROR
    logger.info("worker %s démarré, volume %s", settings.worker_id, settings.storage_root)
    serve(
        partial(PostgresJobQueue.connect, settings.database_url),
        partial(make_runner, settings),
        stop=stop or stop_on_signals(),
        poll_s=settings.poll_interval_s,
        reconnect_delay_s=settings.reconnect_delay_s,
    )
    logger.info("worker %s arrêté", settings.worker_id)
    return 0


def make_runner(settings: WorkerSettings, queue: JobQueue) -> Runner:
    return Runner(
        queue=queue,
        storage=Storage(settings.storage_root),
        processor=partial(run_pipeline, config=settings.pipeline_config()),
        worker_id=settings.worker_id,
        lease_s=settings.lease_s,
        retry_delay_s=settings.retry_delay_s,
    )


def run_pipeline(
    request: ProcessRequest, workdir: Path, *, config: PipelineConfig
) -> ProcessResult:
    return process(request, workdir=workdir, runner=run_command, config=config)


def stop_on_signals() -> threading.Event:
    """Arrêt propre sur SIGTERM (`docker stop`) ou SIGINT : le job en cours se termine."""
    stop = threading.Event()

    def request_stop(signum: int, frame: FrameType | None) -> None:
        logger.info("signal %s reçu : arrêt après le job en cours", signal.Signals(signum).name)
        stop.set()

    for signum in (signal.SIGTERM, signal.SIGINT):
        signal.signal(signum, request_stop)
    return stop
