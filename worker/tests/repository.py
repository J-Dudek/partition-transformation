"""Fichiers du dépôt partagés avec l'API : migrations du schéma et contrats d'échange.

`REPOSITORY_ROOT` désigne la racine du dépôt quand les tests tournent ailleurs (conteneur).
"""

import os
from pathlib import Path

REPOSITORY_ROOT = Path(os.environ.get("REPOSITORY_ROOT", Path(__file__).parents[2]))
MIGRATIONS = REPOSITORY_ROOT / "api" / "src" / "main" / "resources" / "db" / "migration"
CONTRACTS = REPOSITORY_ROOT / "contracts"
