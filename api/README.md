# API

Spring Boot 4 (Java 25) : membres invités, connexion par lien magique, dépôts de partitions mis
en file pour le worker, catalogue privé des parties gravées.

```bash
./mvnw verify                # compilation stricte (-Werror), tests, format (Spotless)
./mvnw spotless:apply        # formate le code (palantir-java-format)
./mvnw spring-boot:test-run  # API de développement sur un PostgreSQL jetable (Docker requis)
```

Les tests d'intégration démarrent un PostgreSQL 18 avec Testcontainers : Docker doit tourner.

## Organisation

Un paquet par domaine sous `fr.byj6n.partitions`, en couches `web` → `service` → `repository`.
Les contrôleurs n'exposent que des `record` (DTO), jamais d'entité JPA.

| Paquet       | Rôle                                                                        |
| ------------ | --------------------------------------------------------------------------- |
| `security`   | lien magique (One-Time Token Login), sessions, CSRF, limitation des demandes |
| `member`     | membres, rôles, désactivation, premier administrateur                       |
| `invitation` | invitations par e-mail, création du compte                                  |
| `mail`       | gabarits des e-mails et envoi SMTP                                          |
| `storage`    | volume partagé avec le worker, téléchargements                              |
| `instrument` | catalogue des instruments (fourni par le worker)                            |
| `job`        | dépôts et traitements (`processing_job`), lecture du résultat du worker     |
| `catalogue`  | morceaux et parties publiés                                                 |

Le schéma n'évolue que par les migrations Flyway de `src/main/resources/db/migration`
(Hibernate en `validate`). Le worker applique ces mêmes migrations dans ses tests.

Les fichiers de `../contracts` sont partagés avec le worker et vérifiés des deux côtés :
`instruments.json` et `engraving.json` (bornes des réglages de mise en page, options de Verovio)
sont générés depuis le worker (`cd worker && uv run python -m jobs.contracts ../contracts`),
`job-result.example.json` décrit la colonne `processing_job.result`.

## Points d'entrée

Tout est sous `/api` et exige une session, sauf mention contraire. Les erreurs sont des
`application/problem+json` (RFC 9457) avec un `detail` en français, et un objet `errors` champ
par champ pour les saisies invalides.

| Méthode | Chemin                             | Accès   | Rôle                                         |
| ------- | ---------------------------------- | ------- | -------------------------------------------- |
| POST    | `/api/auth/magic-link`             | public  | `email` → lien par e-mail (toujours 202)     |
| POST    | `/api/auth/login`                  | public  | `token` → session ; renvoie le membre        |
| POST    | `/api/auth/logout`                 |         | ferme la session (204)                       |
| GET     | `/api/invitations/preview?token=`  | public  | adresse de l'invitation                      |
| POST    | `/api/invitations/accept`          | public  | `{token, displayName}` → compte et session   |
| GET     | `/api/me`                          |         | membre connecté                              |
| PUT     | `/api/me/instrument`               |         | `{instrument, pupitre}` : ce que joue le membre |
| GET     | `/api/instruments`                 | public  | instruments, des aigus aux percussions       |
| GET     | `/api/engraving`                   | public  | règles de mise en page (bornes, options de Verovio) |
| POST    | `/api/jobs`                        |         | dépôt multipart (`file` + saisie facultative) |
| GET     | `/api/jobs`, `/api/jobs/{id}`      |         | mes dépôts et leur état                      |
| GET     | `/api/jobs/{id}/pdf`, `…/musicxml` |         | résultat avant publication (voir ci-dessous) |
| GET     | `/api/jobs/{id}/original/{page}`   |         | page de l'original (JPEG, de 1 à `result.originalPages`), à comparer avec la gravure ; `result.measures` y cadre chaque mesure (fractions de la page) |
| DELETE  | `/api/jobs/{id}`                   |         | supprime un dépôt et ses fichiers (409 en traitement ou publié) |
| PUT     | `/api/jobs/{id}/header`            |         | corrige l'en-tête et regrave (202, voir ci-dessous) |
| POST    | `/api/jobs/{id}/engraving`         |         | regrave avec d'autres réglages (202, voir ci-dessous) |
| POST    | `/api/jobs/{id}/musicxml`          |         | remplace la lecture par un MusicXML corrigé (multipart `file`, 202, voir ci-dessous) |
| POST    | `/api/jobs/{id}/publication`       |         | publie la partie au catalogue                |
| GET     | `/api/jobs/{id}/file/archive`      |         | PDF (deux sens) de chaque partie prête du même fichier, en ZIP |
| POST    | `/api/jobs/{id}/file/publication`  |         | publie les parties prêtes du fichier (409 si une est en cours) |
| DELETE  | `/api/jobs/{id}/file`              |         | supprime toutes les parties du fichier et le fichier, tout ou rien (409 si une est publiée ou en traitement) |
| POST    | `/api/public/jobs`                 | public  | essai sans compte (multipart) → `{token}`, 201 |
| GET     | `/api/public/jobs/{token}`         | public  | état de l'essai et `expiresAt`               |
| GET     | `/api/public/jobs/{token}/pdf`, `…/musicxml`, `…/original/{page}`, `…/file/archive` | public | fichiers de l'essai (`?part=N`), jusqu'à `expiresAt` |
| POST    | `/api/public/jobs/{token}/engraving` | public | regrave l'essai (202)                       |
| GET     | `/api/pieces?q=`, `/api/pieces/{id}` |       | morceaux et leurs parties                    |
| GET     | `/api/pieces/{id}/archive`         |         | PDF du morceau en ZIP (`?instrument=` et `?orientation=` facultatifs) |
| GET     | `/api/parts/{id}/pdf`, `…/musicxml` |        | fichiers d'une partie publiée                |
| GET, POST | `/api/programmes`                |         | programmes de concert ; création `{name, date, pieceIds}` (201) |
| GET     | `/api/programmes/{id}`             |         | morceaux dans l'ordre, avec la partie de chacun pour `?instrument=&pupitre=` |
| PUT, DELETE | `/api/programmes/{id}`         | auteur, admin | modifie ou supprime le programme       |
| GET     | `/api/programmes/{id}/pdf`         |         | un seul PDF des parties d'un musicien (`?instrument=&pupitre=&orientation=`) |
| DELETE  | `/api/parts/{id}`                  | admin   | retire une partie                            |
| GET     | `/api/members`                     | admin   | membres                                      |
| PATCH   | `/api/members/{id}`                | admin   | `{role, active}` ; ferme ses sessions        |
| POST    | `/api/invitations`                 | admin   | `{email, role}` → e-mail d'invitation        |
| GET     | `/api/invitations`                 | admin   | invitations en attente                       |
| DELETE  | `/api/invitations/{id}`            | admin   | retire une invitation                        |
| GET     | `/actuator/health`                 | public  | santé (base de données)                      |

Dans un programme, chaque musicien reçoit la partie de son instrument et de sa voix ou, à défaut, la
voix la plus proche (`PartChoice`). Le PDF met ces parties bout à bout (PDFBox), avec un signet par
morceau ; un morceau sans partie pour l'instrument est sauté. Un morceau retiré du catalogue quitte
les programmes ; s'il en rejoint un autre après une correction d'en-tête, les programmes le suivent.

Chaque partie est gravée en A5 vertical et en A5 horizontal : `…/pdf?orientation=portrait`
(par défaut) ou `?orientation=landscape`, servis sous « Titre - Partie (vertical).pdf » ou
« (horizontal) ». Une partie publiée donne son nombre de pages dans chaque sens (`pageCounts`),
lu dans le dernier résultat de son traitement : il suit une correction faite après la publication ;
`jobId` mène à son dépôt, pour le membre qui l'a déposée et les administrateurs.

Les requêtes qui modifient quelque chose portent le jeton CSRF : cookie `XSRF-TOKEN`, renvoyé
dans l'en-tête `X-XSRF-TOKEN`, ce que fait Angular de lui-même.

Champs du dépôt : `title`, `composer`, `arranger`, `instrument` et `targetInstrument` (clés de
`/api/instruments`), `pupitre` (1 à 9), `octaveShift` (−2 à 2). Tous sont facultatifs : le
worker lit ce qui manque dans la partition. `notifyByEmail` (`true`, membres seulement) demande un
e-mail à la fin du traitement : l'API cherche les traitements terminés toutes les 15 s
(`app.mail.finished-jobs-every`) et annonce chacun une fois, avec les parties tirées du fichier
ou le message d'échec.

### MusicXML servi

Le document rangé par le worker garde ce qu'Audiveris a lu. À chaque téléchargement, l'API y écrit
l'en-tête de la partie (titre, compositeur, arrangeur, nom de la partie ; `MusicXmlHeader`) et retire
les textes lus en haut de la page : MuseScore l'ouvre sous le même titre que le PDF. Les notes ne
changent pas, et le fichier du volume non plus.

### Regravure

Le musicien règle la mise en page de chaque sens de page :
`{"portrait": {"staffHeightMm": 7.2, "systemSpacing": null, "measuresPerSystem": 4},
"landscape": {"singlePage": true}}` ; un réglage `null` ou absent reste automatique. `singlePage`
met tout sur une page (taille et espacements calculés, autres réglages ignorés) ; une partie qui
n'y tient pas garde la gravure automatique, sur plusieurs pages. Les bornes viennent de
`engraving.json` (400 au-delà). Le job repasse en file (`kind = 'ENGRAVE'`, `reengraving` vrai
dans sa réponse) et le worker ne refait que la gravure et les PDF, en quelques secondes, avant
les autres traitements ; `result` décrit la gravure précédente jusque-là. Si la regravure
échoue, le job redevient `SUCCEEDED` avec l'ancienne gravure et `errorMessage`. Refusé (409)
tant que la partition n'est pas prête. Une partie publiée se regrave aussi : le catalogue sert les
fichiers du job, regravés sur place, et garde les précédents jusqu'à la fin. La date de fin, donc
l'expiration d'un essai, ne change pas.

### Correction de l'en-tête

`PUT /api/jobs/{id}/header` reçoit `{"title", "composer", "arranger", "instrument", "pupitre"}`, le
titre seul étant obligatoire ; un auteur absent disparaît de l'en-tête. L'API écrit l'en-tête dans
`result.metadata`, que lit le worker, et demande une regravure avec les derniers réglages. Une partie
publiée suit au catalogue dans la même transaction (`PieceRegistry`) : elle rejoint le morceau que
désignent son titre et son compositeur, ou renomme le sien si elle y est seule ; un morceau vidé
disparaît. Si la regravure échoue, le nouvel en-tête reste acquis et les PDF gardent l'ancien jusqu'à
la prochaine.

### Correction par un MusicXML

Un membre peut remplacer la lecture d'Audiveris par le MusicXML corrigé dans MuseScore
(`.musicxml`, `.xml` ou `.mxl`, 400 sinon). L'API le range à `results/<id>/correction` et remet le
job en file (`kind = 'CORRECT'`, `reengraving` vrai) ; le worker le contrôle et le grave avec
l'en-tête et les derniers réglages, puis `result.corrected` passe à vrai. Une partie publiée se
corrige aussi : le catalogue sert les fichiers du job, regravés sur place, et garde la partie
précédente jusqu'à la fin de la correction. Sinon mêmes conditions (409) et même repli en cas
d'échec que la regravure ; `kind` dit laquelle des deux a échoué.

### Essai sans compte

Un visiteur dépose une partition comme un membre (mêmes champs, mêmes contrôles) et reçoit un
jeton secret, seul moyen de suivre l'essai et d'en télécharger les PDF. L'essai n'appartient à
personne : il n'apparaît dans aucune liste, ne se publie pas au catalogue et n'est visible
d'aucun membre, administrateurs compris. Il reste disponible 24 h après la fin du traitement
(`expiresAt`), puis le lien répond 404 et une purge horaire efface la ligne et les fichiers. Le
worker traite les dépôts des membres avant les essais.

## Sécurité

- Lien magique valable 15 minutes et à usage unique ; seule l'empreinte SHA-256 du jeton est
  stockée, et seulement pour un membre actif. Une adresse inconnue reçoit la même réponse.
- Au plus 5 demandes de lien par adresse e-mail et 30 par adresse IP, par quart d'heure.
- Invitations valables 7 jours, réservées aux administrateurs ; empreinte seule en base.
- Session en base (Spring Session JDBC) pendant 30 jours ; cookie `HttpOnly`, `SameSite=Lax`,
  `Secure` en production. Aucune session n'est ouverte pour un visiteur anonyme.
- Le catalogue et les fichiers des membres ne sont jamais servis sans session.
- Essai sans compte : 10 dépôts et 30 regravures par adresse IP et par jour, refus (503) au-delà
  de 5 essais en attente ; jeton de 256 bits dont seule l'empreinte SHA-256 est stockée.

## Configuration

| Variable            | Défaut                                    | Rôle                                         |
| ------------------- | ----------------------------------------- | -------------------------------------------- |
| `DATABASE_URL`      | `jdbc:postgresql://localhost:5432/partitions` | base partagée avec le worker            |
| `DATABASE_USER`     | `partitions`                              |                                              |
| `DATABASE_PASSWORD` | vide                                      |                                              |
| `STORAGE_ROOT`      | `/data`                                   | volume partagé avec le worker                |
| `APP_BASE_URL`      | `http://localhost:4200`                   | adresse de l'interface, pour les liens       |
| `ADMIN_EMAIL`       | vide                                      | premier administrateur, créé au démarrage    |
| `PUBLIC_JOBS_PER_DAY` | `10`                                    | essais sans compte par IP et par jour ; `0` ferme l'essai |
| `PUBLIC_JOBS_WAITING` | `5`                                     | essais en attente au-delà desquels l'essai est refusé |
| `PUBLIC_ENGRAVINGS_PER_DAY` | `30`                              | regravures d'essais par IP et par jour       |
| `MAIL_FROM`         | `partitions@localhost`                    | expéditeur des e-mails                       |
| `SMTP_HOST`, `SMTP_PORT` | `localhost`, `587`                   | serveur d'envoi                              |
| `SMTP_USER`, `SMTP_PASSWORD` | vides                            |                                              |
| `SMTP_AUTH`, `SMTP_STARTTLS` | `true`, `true`                   | STARTTLS : chiffrement négocié (port 587)    |
| `SMTP_SSL`          | `false`                                   | SSL dès la connexion (port 465, ex. OVH)     |
| `COOKIE_SECURE`     | `true`                                    | `false` seulement en développement sans HTTPS |

Les durées et plafonds (`app.magic-link.*`, `app.invitation.ttl`, `app.public-jobs.*`) se règlent dans
`application.yml` ou par variables `APP_MAGIC_LINK_TTL`, etc.
