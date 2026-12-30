# Partitions A5 pour les lyres de la BAZ

Site privé de la BAZ, un orchestre de rue : un musicien dépose une partition (PDF ou photo prise au
téléphone), l'application **reconnaît la musique**, la **contrôle**, la **regrave au format A5**, en
vertical et en horizontal, en occupant au mieux la page (en-tête sur une ligne : titre, compositeur,
instrument et pupitre),
peut la **transposer** pour un autre instrument, puis la range dans un **catalogue réservé aux
membres** : la liste des morceaux, puis pour chacun ses parties rangées par instrument et par
voix, celles de son propre instrument d'abord, où chacun télécharge le sens qui convient à sa lyre
(une partie, toutes les voix d'un instrument ou le morceau entier en ZIP), ou le MusicXML pour l'ouvrir dans
MuseScore, avec le titre, les auteurs et l'instrument de l'en-tête. On peut **ajuster la mise en page** (tout sur une seule page,
ou taille de la musique, espace entre les lignes, mesures par ligne) avec un aperçu fidèle dans le
navigateur, et **corriger l'en-tête**, avant comme après la publication. Accès par invitation et
connexion par lien magique, sans mot de passe. Sans compte, on peut aussi **essayer** sur une partition :
le résultat se télécharge par un lien secret pendant 24 h, puis il est effacé, sans rien ajouter
au catalogue.

Un **programme de concert** aligne des morceaux du catalogue dans l'ordre où ils sont joués : chaque
musicien en tire un seul PDF avec toutes ses parties, un signet par morceau.
« Garder hors ligne » copie une partie ou un programme sur le téléphone : le site s'ouvre ensuite sans
réseau sur les partitions gardées.

```
 photo / PDF ──► ingest ► preprocess ► omr (Audiveris) ► split ► validate ► collate ► metadata ► transpose ► layout (Verovio) ► render_pdf ──► PDF A5 vertical + horizontal
```

Un fichier qui enchaîne plusieurs parties (une par instrument ou pupitre, éventuellement
imprimées deux fois par feuille) est découpé : chaque partie devient un dépôt à part, et les
exemplaires d'une même partie se complètent mesure par mesure. Un conducteur (plusieurs
instruments par système) donne de même une partie par instrument. Depuis l'une des parties, on peut
les publier toutes d'un coup, télécharger leurs PDF en une archive ZIP ou supprimer le fichier
entier.
La page de relecture compare en plein écran la gravure et l'original (redressé, découpé à la
partie), côte à côte ; Échap ou « Quitter » ramène à la page. « Voir sur l'original », à côté d'une
anomalie, y ouvre la page où se trouve la mesure signalée, encadrée (place des mesures lue dans le
projet Audiveris ; rien n'est encadré quand elle n'est pas certaine).
L'aperçu des notes reconnues s'écoute (Web Audio, au tempo écrit ou plus lent) : la mesure jouée
est surlignée, et un appui sur une mesure fait écouter à partir d'elle. Une fausse note ou un
rythme faux s'entend plus vite qu'il ne se voit.
Quand la reconnaissance reste fautive, le membre corrige les notes sur le site : « Corriger les
notes » (ou « Corriger » à côté d'une anomalie, sur sa mesure) ouvre en plein écran la gravure à
côté de l'original. On touche une note, puis on change son nom (do → ré), son octave, son
altération ou sa figure (blanche → ronde, pointée ou non), on la retire d'un accord ou on la
remplace par un silence, ou on ajoute à côté une note, un silence (avant ou après, de la même
figure), une note à l'accord ou une mesure vide ; au clavier, les touches de MuseScore (flèches,
7 ronde… 2 triple croche, point, + note après, 0 silence après, Suppr, Ctrl+Z). Chaque correction regrave la partie dans le navigateur, les mesures dont la
durée ne tombe pas juste restent en rouge, et la mesure de la note est encadrée sur l'original.
Pour le reste (voix, liaisons, nuances…), il corrige le MusicXML téléchargé dans MuseScore
et le renvoie (« Remplacer par un MusicXML corrigé », `.musicxml` ou `.mxl`). Dans les deux cas, la
partie est contrôlée et regravée avec le même en-tête et les mêmes réglages, sans nouvelle
reconnaissance. Une partie déjà publiée se corrige de même : le catalogue garde l'ancienne jusqu'à
ce que la nouvelle soit gravée. « Corriger l'en-tête » change le titre, les auteurs, l'instrument ou
le pupitre d'une partie, publiée ou non : elle est regravée et, au catalogue, rejoint le morceau que
désigne son nouveau titre.
Le membre qui dépose peut demander un courriel à la fin du traitement : il ferme la page et
revient par le lien quand la partition est prête (ou que le traitement a échoué).
À côté de chaque PDF, un bouton de partage le confie au menu de partage du téléphone ou de
l'ordinateur (WhatsApp, courriel…) : c'est le fichier qui part, pas un lien réservé aux membres.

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
| Mailpit   | http://localhost:8025       | e-mails capturés (connexion, invitations, fins de traitement) |
| API       | http://localhost:8080       | pour `cd web && npm start` : interface rechargée à chaud sur :4200 |
| base      | localhost:5432              | base et utilisateur `partitions`, mot de passe `DB_PASSWORD` |

Ports publiés sur 127.0.0.1 seulement, modifiables par `LOCAL_WEB_PORT`, `LOCAL_MAIL_PORT`,
`LOCAL_API_PORT` et `LOCAL_DB_PORT`. Conteneurs lancés avec l'utilisateur courant, données dans
`docker/volumes/` (ignoré par git), cookies sans HTTPS. Les cookies valent pour `localhost`
quel que soit le port : une connexion sur :8088 vaut aussi pour :4200.

`up` vérifie d'abord que les conteneurs joignent la base. Après un redémarrage du poste, le
réseau Docker de la stack peut avoir perdu ses règles de pare-feu (ufw) : l'API ne trouve plus
la base. Le script arrête alors la stack et recrée le réseau.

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

En SSH sur le NAS, en tant que propriétaire du dossier partagé (pas en root ; le script appelle
Docker avec `sudo` si besoin) :

```bash
git clone https://github.com/J-Dudek/partition-transformation.git /volume1/docker/partitions/app
cd /volume1/docker/partitions/app
scripts/nas.sh install     # docker/.env (demande ce qui manque), dossiers, images, démarrage
scripts/nas.sh update      # après une fusion dans main : sauvegarde, git pull, images, vérifications
scripts/nas.sh rollback    # version d'avant la dernière mise à jour, base restaurée si besoin
scripts/nas.sh status      # aussi backup, restore, logs, psql et compose <arguments>
```

La pile tourne à la version du commit extrait : le script règle `TAG=sha-<commit>` dans
`docker/.env` et attend que la CI ait publié les images de ce commit (quelques minutes après une
fusion). Il les installe, puis vérifie que les trois services tournent sur ce commit et que
l'interface et l'API répondent. Avant chaque mise à jour, il exporte la base dans
`../sauvegardes` (gardée 30 jours) et note la version en service, pour le retour arrière. Restent
à régler dans DSM : le proxy inversé, la tâche planifiée de sauvegarde et Hyper Backup (points 2
et 7 ci-dessous).

Le NAS ne construit pas les images : DSM 7.2 tourne sur un noyau Linux 4.4, et le `tar`
d'Ubuntu 24.04, base des images, a besoin de l'appel `openat2` (Linux 5.6). Il récupère celles
que la CI publie sur GHCR (`REGISTRY=ghcr.io/j-dudek/` dans `docker/.env.example`). Les images,
elles, tournent sur ce noyau : la pile a été testée en refusant aux conteneurs tous les appels
système postérieurs à Linux 4.4.

`compose.yml` démarre PostgreSQL 18, l'API, un worker et l'interface ; seule l'interface publie
un port (`WEB_PORT`, `127.0.0.1:8088` par défaut : on n'y entre que par le proxy inverse du NAS).
Les fichiers (dépôts, PDF, MusicXML) et la base vivent dans `DATA_DIR` et `DB_DIR`. Plafonds
mémoire ≈ 10 Go (base 768 Mo, API 1 Go, worker 8 Go, nginx 128 Mo) ; le worker a utilisé 1 Go
sur un A4 de deux feuilles. Un seul worker, car Audiveris occupe à lui seul les deux cœurs du
DS220+ : l'API et l'interface passent devant lui (`cpu_shares`). Les journaux de chaque service
sont bornés à 3 × 10 Mo.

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
3. **Dossiers et droits** : `scripts/nas.sh install` crée `DATA_DIR` et `DB_DIR`
   (`/volume1/docker/partitions/data` et `…/db` par défaut, sur un volume sauvegardé), au nom de
   l'utilisateur qui le lance (`NAS_UID:NAS_GID`, 1026:100 sur le NAS), et génère `DB_PASSWORD`
   (hexadécimal : il entre dans une URL). `ADMIN_EMAIL` = premier administrateur, créé au
   premier démarrage.
4. **Images** : celles que la CI publie sur GHCR depuis `main`, installées par
   `scripts/nas.sh` ; paquets privés : `sudo docker login ghcr.io` avec un jeton
   `read:packages` sur le NAS. Le NAS ne peut pas les construire (voir plus haut). Le worker est
   `linux/amd64` uniquement (Audiveris), ce qui convient au DS220+ ; compter ~1,2 Go pour son
   image.
5. **Premier essai réel** : se connecter avec `ADMIN_EMAIL`, déposer 2 ou 3 vraies parties de la
   BAZ (un PDF, une photo), vérifier la durée de traitement sur le Celeron J4025, la
   mémoire réelle du worker (8 Go prévus, 1 Go mesuré sur un A4 de deux feuilles) et que
   `docker compose up` n'avertit pas que `cpu_shares` est ignoré.
6. **Valider la gravure sur papier** : imprimer quelques A5, les essayer sur une lyre en marchant,
   puis régler portée mini/maxi (6–9 mm), en-tête et marges dans `worker/pipeline/config.py`.

**Important**

7. **Sauvegardes** : tâche planifiée de DSM, chaque jour, en root :
   `bash /volume1/docker/partitions/app/scripts/nas.sh backup` (export de la base dans
   `sauvegardes/`, gardé 30 jours) ; Hyper Backup de `DATA_DIR`, `sauvegardes/` et
   `docker/.env` (chiffré) ; tester une restauration (`scripts/nas.sh restore`).
8. **Droits d'auteur** : vérifier que la BAZ a signé la convention SEAM « sociétés
   musicales » et ce qu'elle couvre pour la diffusion numérique entre membres. Le catalogue
   n'est jamais public ; une partie peut être retirée par un administrateur.
9. **Licences** : le dépôt est sous licence MIT, mais l'image du worker embarque Audiveris
    (AGPL-3.0), appelé comme programme séparé : en cas de redistribution de l'image, fournir
    aussi les sources d'Audiveris.

**Plus tard**

- Notifications en direct (`LISTEN processing_job_done` → SSE) au lieu du rafraîchissement
  toutes les 3 s.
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
