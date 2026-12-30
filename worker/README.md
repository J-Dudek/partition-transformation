# Worker

Deux paquets :

- `pipeline/` : traitement d'une partition, `ingest` → `preprocess` → `omr` → `split` →
  `validate` → `collate` → `metadata` → `transpose` → `layout` → `render_pdf`, enchaînées par
  `pipeline/process.py` ; `split` sépare les parties d'un fichier qui en enchaîne plusieurs
  (une par instrument ou pupitre), et celles d'un conducteur, chacune poursuivant seule les
  étapes suivantes, et `collate` combine mesure par mesure les
  exemplaires d'une partie imprimée plusieurs fois ;
- `jobs/` : service qui réclame les traitements dans PostgreSQL (`SELECT … FOR UPDATE SKIP
  LOCKED`, réveil par `LISTEN/NOTIFY`), lit les dépôts et range les résultats sur le volume
  partagé avec l'API.

```bash
uv sync
uv run pytest                       # tests unitaires (Audiveris et PostgreSQL simulés)
uv run pytest --cov=pipeline --cov-fail-under=90
uv run ruff check . && uv run ruff format --check . && uv run pyright
uv run python -m jobs               # le service (variables ci-dessous)
```

## Service

| Variable              | Défaut       | Rôle                                                       |
| --------------------- | ------------ | ---------------------------------------------------------- |
| `DATABASE_URL`        | obligatoire  | base de l'API, ex. `postgresql://worker:…@db/partitions`   |
| `STORAGE_ROOT`        | `/data`      | racine du volume partagé avec l'API                        |
| `WORKER_ID`           | nom d'hôte   | identifiant unique du worker (baux des jobs)               |
| `WORKER_POLL_SECONDS` | `5`          | attente maximale entre deux vérifications de la file       |
| `AUDIVERIS_COMMAND`   | `audiveris`  | commande de lancement d'Audiveris                          |

Le schéma appartient à l'API (migrations Flyway dans `api/src/main/resources/db/migration`) :
l'API dépose le fichier sous `uploads/…` et insère un job ; le worker grave la partie dans les deux
sens de page (`Orientation`), écrit `results/<job>/partie-portrait.pdf`, `partie-landscape.pdf` et
`partie.musicxml`, puis passe le job à `SUCCEEDED` ou `FAILED`.

Une **regravure** (`kind = 'ENGRAVE'`, demandée par le musicien avant publication) part du
`partie.musicxml` déjà reconnu : seules la mise en page, avec les réglages de la colonne `layout`,
et les PDF sont refaits. Elle passe avant les autres jobs. En cas d'échec, le job redevient
`SUCCEEDED` avec la gravure précédente et le message d'erreur.

Une **correction** (`kind = 'CORRECT'`) remplace la lecture d'Audiveris par le MusicXML corrigé
du musicien, rangé par l'API à `results/<job>/correction` (en clair ou `.mxl`) :
`pipeline.process.correct` le contrôle (`validate`, sans les réparations de lecture : le fichier
du musicien fait foi) puis le grave avec l'en-tête et les réglages
de la partie, sans reconnaissance ni transposition (la partie est déjà écrite pour son
instrument). `partie.musicxml`, les PDF, `issues`, `needs_review` et `engravings` sont remplacés,
et `corrected` passe à vrai. Même priorité et même repli en cas d'échec qu'une regravure.

Le résultat donne aussi, sous `measures`, le cadre de chaque mesure sur les pages originales
(fractions de la page) : `omr.read_layouts` lit dans le projet Audiveris (`.omr`) les bords des
mesures et les lignes de portée de chaque image, et `locate.locate_measures` les apparie aux
mesures de la partie, dans l'ordre de lecture, en ne gardant que les portées de l'instrument d'un
conducteur. Faute d'autant de mesures de part et d'autre, la liste est vide.

La mise en page (`pipeline/layout.py`) a un double dans l'interface, pour l'aperçu :
`web/src/app/core/engraving.ts` reprend la préparation de la partie (`engraving_source`) et la
recherche d'une seule page (`_fit_single_page`), et les
options de Verovio lui parviennent par `contracts/engraving.json`. Toute modification de l'un
est à reporter dans l'autre.

- **Erreur métier** (pas de portée, musique illisible…) : échec définitif, message pour le musicien.
- **Incident** (exception inattendue) : nouvelle tentative différée, jusqu'à `max_attempts`.
- **Worker arrêté en plein traitement** : le job est remis en file à son redémarrage, ou par un
  autre worker quand son bail expire.
- **Arrêt** : `SIGTERM` (`docker stop`) laisse finir le job en cours ; prévoir un délai d'arrêt
  (`stop_grace_period`) de quelques minutes.

### Sur un NAS

- L'image est `linux/amd64` : Audiveris n'est publié que pour x86_64.
- Tout UID convient : lancer l'API et le worker avec le même `user: "UID:GID"` que le
  propriétaire du dossier partagé.
- La JVM d'Audiveris prend au plus 75 % de la mémoire du conteneur : fixer une limite (1 Go
  mesuré sur un A4 de deux feuilles ; `mem_limit: 8g` dans `docker/compose.yml`, pour la marge).
- L'image embarque un cache de démarrage de la JVM d'Audiveris (cache AOT de Java 25), entraîné
  à sa construction par `python -m jobs.audiveris_cache`.

## Tests d'intégration

L'image `docker/worker.Dockerfile` embarque Audiveris 5.11 et les données OCR (anglais,
français). Depuis la racine du dépôt :

```bash
docker build -f docker/worker.Dockerfile --target test -t partition-worker:test .
docker run --rm -e TEST_DATABASE_URL=postgresql://… partition-worker:test
```

- `AUDIVERIS_COMMAND` (par défaut `audiveris`) : les tests Audiveris sont ignorés si la commande
  est introuvable.
- `TEST_DATABASE_URL` : base PostgreSQL **de test** ; chaque session y crée un schéma jetable
  portant les migrations, puis le supprime. Sans elle, les tests PostgreSQL sont ignorés.
