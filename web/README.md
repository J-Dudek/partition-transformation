# Interface

Angular 22 (composants autonomes, signals, sans zone.js), design system
[design-j6n](https://www.npmjs.com/package/design-j6n), aperçu des notes avec Verovio (WebAssembly,
chargé seulement quand on ouvre un aperçu).

```bash
npm ci
npm start                 # http://localhost:4200, /api relayé vers http://localhost:8080
npm test                  # tests unitaires (Vitest)
npm run lint              # ESLint (angular-eslint, accessibilité des gabarits)
npm run format:check      # Prettier
npm run build             # dist/web/browser
```

`npm start` suppose l'API lancée à côté (`cd ../api && ./mvnw spring-boot:test-run`).

## Pages

| Adresse            | Accès   | Rôle                                                          |
| ------------------ | ------- | ------------------------------------------------------------- |
| `/connexion`       | public  | demande du lien magique ; `?token=` ouvre la session          |
| `/invitation`      | public  | `?token=` : création du compte depuis une invitation          |
| `/essai`           | public  | essai sans compte : même formulaire de dépôt, sans catalogue  |
| `/essai/:token`    | public  | suivi de l'essai, PDF et mise en page par le lien secret, effacé après 24 h |
| `/catalogue`       | membre  | morceaux publiés, recherche                                   |
| `/catalogue/:id`   | membre  | parties : PDF (deux sens), MusicXML, ZIP, aperçu, modification, retrait (admin) |
| `/programmes`      | membre  | programmes de concert                                         |
| `/programmes/nouveau`, `/programmes/:id/modifier` | membre, auteur ou admin | nom, date, morceaux et leur ordre |
| `/programmes/:id`  | membre  | morceaux dans l'ordre, toutes ses parties en un seul PDF      |
| `/depots`          | membre  | mes dépôts (tous pour un admin), suivi en direct, suppression |
| `/depots/nouveau`  | membre  | dépôt d'un PDF ou d'une photo, saisie, transposition          |
| `/depots/:id`      | membre  | avancement, anomalies, PDF, notes, en-tête, mise en page, publication, suppression |
| `/profil`          | membre  | instrument et voix du membre, ses parties d'abord             |
| `/admin`           | admin   | invitations, rôles, désactivation des membres                 |

`/connexion` et `/invitation` sont les pages vers lesquelles pointent les e-mails de l'API
(`FrontPages` côté Java).

Icônes (onglet, écran d'accueil, application installée, `manifest.webmanifest`) : générées dans
`public/` depuis le logo par `uv run scripts/icons.py chemin/vers/logo.jpeg`.

## Organisation

- `core/` : modèles de l'API, services HTTP, session (lien magique), gardes, intercepteur
  (session expirée → connexion), libellés, suivi périodique des traitements ;
- `pages/` : une page par route, chargée à la demande ;
- `shared/` : aperçu Verovio. Le SVG est affiché dans des `<img>` (aucun script possible) et
  les mesures signalées par le worker y sont colorées. « Ajuster la mise en page » (taille de la
  musique, espace entre les lignes, mesures par ligne) grave l'aperçu A5 avec les options du
  worker (`/api/engraving`) et la même préparation de la partie (`core/engraving.ts`, double de
  `engraving_source` dans `worker/pipeline/layout.py`), puis demande la regravure des PDF.

Les appels qui modifient quelque chose portent le jeton CSRF : `HttpClient` recopie le cookie
`XSRF-TOKEN` de l'API dans l'en-tête `X-XSRF-TOKEN`. En production, nginx sert l'interface et
relaie `/api` (même origine) : voir `docker/web/nginx.conf`.
