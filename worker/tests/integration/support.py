"""Réglages et types partagés par les tests d'intégration et leurs fixtures."""

import os
import shlex
import uuid
from collections.abc import Callable

import psycopg
from psycopg.rows import DictRow

AUDIVERIS_COMMAND = tuple(shlex.split(os.environ.get("AUDIVERIS_COMMAND", "audiveris")))
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")

type Database = psycopg.Connection[DictRow]
type InsertJob = Callable[..., uuid.UUID]
type JobRow = Callable[[uuid.UUID], DictRow]
