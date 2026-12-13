# Partitions A5 pour les lyres de la BAZ

Site privé de la BAZ, un orchestre de rue : un musicien dépose une partition (PDF ou photo prise au
téléphone), l'application **reconnaît la musique**, la **contrôle**, la **regrave au format A5**, en
vertical et en horizontal, en occupant au mieux la page (en-tête sur une ligne : titre, compositeur,
instrument et pupitre),
peut la **transposer** pour un autre instrument, puis la range dans un **catalogue réservé aux
membres**, où chacun télécharge le sens qui convient à sa lyre. Avant de publier, on peut
**ajuster la mise en page** (taille de la musique, espace entre les lignes, mesures par ligne) avec
un aperçu fidèle dans le navigateur. Accès par invitation et connexion
par lien magique, sans mot de passe. Sans compte, on peut aussi **essayer** sur une partition :
le résultat se télécharge par un lien secret pendant 24 h, puis il est effacé, sans rien ajouter
au catalogue.

```
 photo / PDF ──► ingest ► preprocess ► omr (Audiveris) ► validate ► metadata ► transpose ► layout (Verovio) ► render_pdf ──► PDF A5 vertical + horizontal
```

## Architecture

```
            navigateur
                │ HTTPS (proxy inverse du NAS)
        ┌───────▼────────┐
        │ web (nginx)    │  interface Angular + relais /api (même origine)
        └───────┬────────┘
        ┌───────▼────────┐   SQL    ┌──────────────┐
        │ api (Spring)   │◄────────►│  PostgreSQL  │  membres, sessions, catalogue,
        └───────┬────────┘          │              │  file des traitements
                │ volume partagé    └──────▲───────┘
        ┌───────▼────────┐  FOR UPDATE     │
        │ worker (Python │──SKIP LOCKED────┘
        │  + Audiveris)  │  LISTEN/NOTIFY
        └────────────────┘
```

| Dossier      | Contenu                                                                            |
| ------------ | ---------------------------------------------------------------------------------- |
| `worker/`    | pipeline de traitement (Python 3.13, uv) et service qui consomme la file de jobs   |
| `api/`       | API Spring Boot 4 / Java 25 : invitations, lien magique, dépôts, catalogue, Flyway |
| `web/`       | interface Angular 22 + [design-j6n](https://www.npmjs.com/package/design-j6n)      |
| `contracts/` | fichiers partagés API ↔ worker (instruments, règles de gravure, résultat d'un traitement), vérifiés des deux côtés |
| `docker/`    | images (worker avec Audiveris, API, interface nginx) et `compose.yml` complet      |

Chaque dossier a son README détaillé : [worker](worker/README.md), [api](api/README.md),
[web](web/README.md).

## Développer

```bash
# Worker : tests unitaires (Audiveris et PostgreSQL simulés), couverture ≥ 90 %
cd worker && uv sync && uv run pytest --cov=pipeline --cov-fail-under=90
uv run ruff check . && uv run ruff format --check . && uv run pyright

# API : compilation stricte, format, tests (Testcontainers : Docker requis)
cd api && ./mvnw verify
./mvnw spring-boot:test-run          # API de dev sur http://localhost:8080, PostgreSQL jetable

# Interface : http://localhost:4200, /api relayé vers :8080
cd web && npm ci && npm start
npm test && npm run lint

# Toute la stack sur le poste (voir ci-dessous)
scripts/local.sh up

# Tests d'intégration du worker avec Audiveris réel (image Docker)
docker build -f docker/worker.Dockerfile --target test -t partition-worker:test .
docker run --rm -e TEST_DATABASE_URL=postgresql://… partition-worker:test
```

### Toute la stack sur le poste

```bash
scripts/local.sh up              # construit et démarre tout, attend que ce soit prêt
scripts/local.sh up api          # après une modification : reconstruit et relance l'API seule
scripts/local.sh logs worker     # journaux ; aussi ps, psql, down, reset (efface les données)
scripts/local.sh --smtp up api   # vrais envois par le SMTP de docker/.env
```

Le script utilise le `compose.yml` du NAS, complété par `docker/compose.local.yml`. Il ne prend
dans `docker/.env` que les secrets, l'administrateur et le SMTP ; au premier lancement, il crée
le fichier et génère `DB_PASSWORD` s'ils manquent. Le reste est propre au poste :

| Service   | Adresse                     | Rôle                                                         |
| --------- | --------------------------- | ------------------------------------------------------------ |
| interface | http://localhost:8088       | connexion avec `ADMIN_EMAIL`                                 |
| Mailpit   | http://localhost:8025       | e-mails capturés (liens de connexion, invitations)           |
| API       | http://localhost:8080       | pour `cd web && npm start` : interface rechargée à chaud sur :4200 |
| base      | localhost:5432              | base et utilisateur `partitions`, mot de passe `DB_PASSWORD` |

Ports publiés sur 127.0.0.1 seulement, modifiables par `LOCAL_WEB_PORT`, `LOCAL_MAIL_PORT`,
`LOCAL_API_PORT` et `LOCAL_DB_PORT`. Conteneurs lancés avec l'utilisateur courant, données dans
`docker/volumes/` (ignoré par git), cookies sans HTTPS. Les cookies valent pour `localhost`
quel que soit le port : une connexion sur :8088 vaut aussi pour :4200.

## Intégration continue

`.github/workflows/ci.yml`, à chaque push et pull request :

| Job                  | Contenu                                                                        |
| -------------------- | ------------------------------------------------------------------------------ |
| `worker`             | ruff, pyright strict, tests unitaires, couverture du pipeline ≥ 90 %           |
| `worker-integration` | image de test avec Audiveris 5.11 + PostgreSQL 18 : `pytest -m integration`    |
| `api`                | `./mvnw verify` (Java 25, Spotless, Testcontainers) ; rapports si échec        |
| `web`                | tests Vitest, ESLint, Prettier, build de production                            |
| `images`             | construction des images `api`, `web`, `worker` (amd64) une fois tout vert      |

Les images ne sont **publiées** sur `ghcr.io/j-dudek/partition-{api,web,worker}` que depuis
`main` ou une étiquette `v*` (étiquettes : branche, version, commit court). Sur les autres
branches, elles sont seulement construites, pour vérifier les Dockerfile.

## Déployer (NAS Synology)

```bash
cp docker/.env.example docker/.env     # mots de passe, SMTP, adresse publique, admin
docker compose -f docker/compose.yml pull
docker compose -f docker/compose.yml up -d --no-build
```

Le NAS ne construit pas les images : DSM 7.2 tourne sur un noyau Linux 4.4, et le `tar`
d'Ubuntu 24.04, base des images, a besoin de l'appel `openat2` (Linux 5.6). Il récupère celles
que la CI publie sur GHCR, ce que règle `docker/.env.example` (`REGISTRY=ghcr.io/j-dudek/`,
`TAG=main`). Les images, elles, tournent sur ce noyau : la pile a été testée en refusant aux
conteneurs tous les appels système postérieurs à Linux 4.4.

`compose.yml` démarre PostgreSQL 18, l'API, un worker et l'interface ; seule l'interface publie
un port (`WEB_PORT`, `127.0.0.1:8088` par défaut : on n'y entre que par le proxy inverse du NAS).
Les fichiers (dépôts, PDF, MusicXML) et la base vivent dans `DATA_DIR` et `DB_DIR`. Budget
mémoire ≈ 5 Go au plus (base 768 Mo, API 1 Go, worker 3 Go, nginx 128 Mo) ; un seul worker, car
Audiveris occupe à lui seul les deux cœurs du DS220+.

### Reste à faire avant la mise en service

**Bloquant**

1. **SMTP** : boîte OVH `noreply@byj6n.fr` (`ssl0.ovh.net`, port 465, `SMTP_SSL=true`), déjà
   utilisée par l'instance Appwrite ; il ne reste qu'à mettre son mot de passe dans
   `SMTP_PASSWORD`. Sans e-mail, ni lien de connexion ni invitation. Vérifier SPF/DKIM de
   `byj6n.fr` pour ne pas finir dans les indésirables.
2. **Nom de domaine et HTTPS** : un sous-domaine (ex. `partitions.j6n.fr`) pointant vers le NAS,
   et dans DSM *Portail de connexion → Proxy inversé* : `https://partitions…:443` →
   `http://127.0.0.1:8088`, avec l'en-tête `X-Forwarded-Proto` et un certificat Let's Encrypt. Le
   nginx de l'interface ne retient de `X-Forwarded-For` que l'adresse ajoutée par ce proxy : un
   visiteur ne peut pas contourner les limites par adresse IP en écrivant le sien.
   Mettre la même adresse dans `APP_BASE_URL`.
3. **Dossiers et droits** : créer `DATA_DIR` et `DB_DIR` (`/volume1/docker/partitions/data` et
   `…/db` par défaut) sur un volume sauvegardé, propriété de `NAS_UID:NAS_GID` (1026:100 relevés
   sur le NAS) ; `DB_PASSWORD` long, aléatoire et en
   hexadécimal (`openssl rand -hex 32`, il entre dans une URL) ;
   `ADMIN_EMAIL` = premier administrateur, créé au premier démarrage.
4. **Images** : celles que la CI publie sur GHCR depuis `main` (réglage par défaut de
   `docker/.env`), puis `docker compose pull && docker compose up -d --no-build` ; paquets
   privés : `docker login ghcr.io` avec un jeton `read:packages` sur le NAS. Le NAS ne peut pas
   les construire (voir plus haut). Le worker est `linux/amd64` uniquement (Audiveris), ce qui
   convient au DS220+ ; compter ~1,2 Go pour son image.
5. **Premier essai réel** : se connecter avec `ADMIN_EMAIL`, déposer 2 ou 3 vraies parties de la
   BAZ (un PDF, une photo), vérifier la durée de traitement sur le Celeron J4025 et la
   mémoire réelle du worker (3 Go prévus, seulement mesuré à 1–2 Go sur pages synthétiques).
6. **Valider la gravure sur papier** : imprimer quelques A5, les essayer sur une lyre en marchant,
   puis régler portée mini/maxi (6–9 mm), en-tête et marges dans `worker/pipeline/config.py`.

**Important**

7. **Sauvegardes** : Hyper Backup (ou équivalent) de `DATA_DIR` et un `pg_dump` planifié de la
   base ; tester une restauration.
8. **Droits d'auteur** : vérifier que la BAZ a signé la convention SEAM « sociétés
   musicales » et ce qu'elle couvre pour la diffusion numérique entre membres. Le catalogue
   n'est jamais public ; une partie peut être retirée par un administrateur.
9. **Licences** : le dépôt est sous licence MIT, mais l'image du worker embarque Audiveris
    (AGPL-3.0), appelé comme programme séparé : en cas de redistribution de l'image, fournir
    aussi les sources d'Audiveris.

**Plus tard**

- Notifications en direct (`LISTEN processing_job_done` → SSE) au lieu du rafraîchissement
  toutes les 3 s ; e-mail au déposant quand sa partie est prête.
- Regravure sans reconnaissance : corriger titre / instrument / pupitre d'une partie publiée en
  relançant seulement `metadata` → `render_pdf` sur le MusicXML existant.
- Réimport d'un MusicXML corrigé dans MuseScore (l'API n'accepte aujourd'hui que PDF et images).
- Plusieurs photos pour une même partie (aujourd'hui : un PDF multipage ou une photo par dépôt).
- Correction de perspective des photos prises de biais (feuille non à plat).
- Génération des parties de tout un pupitre, export MIDI pour travailler sa partie.

### Vérifié dans l'environnement de développement de cette branche

- Worker : 196 tests unitaires (couverture 97 %), ruff, pyright strict ; 19 tests d'intégration
  avec **Audiveris 5.11 réel et PostgreSQL** ;
- interface : 82 tests unitaires, ESLint (accessibilité comprise), build de production ;
- parcours complet filmé avec l'interface réelle, le worker réel et Audiveris : lien magique,
  invitation, dépôt d'une photo inclinée et ombrée, transposition Ut → Sib, PDF A5, publication ;
- `docker compose config` valide.

Non vérifiable dans cet environnement (Maven Central et Docker Hub inaccessibles) :
`./mvnw verify` de l'API et la construction des images `api.Dockerfile` et `web.Dockerfile`.
C'est la CI qui les couvre.
