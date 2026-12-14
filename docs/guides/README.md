# Guides PDF

Deux modes d'emploi illustrés, régénérés à partir de l'interface réelle :

- `out/guide-musicien.pdf` : catalogue, dépôt, relecture, correction des notes, publication ;
- `out/guide-administrateur.pdf` : invitations, membres (rôle, accès, suppression), catalogue.

Les captures montrent des membres et des adresses fictifs (`exemple.test`) et un morceau du
domaine public, *When the Saints Go Marching In* : aucune donnée de l'orchestre ne sort du site.

## Régénérer

```bash
docs/guides/generer.sh          # tout : partition, captures, mise en page (une minute environ)
docs/guides/generer.sh a06      # ne refait que les captures dont le nom contient « a06 »
```

Prérequis : l'environnement du worker (`cd worker && uv sync`), Node et npm, Google Chrome ou
Chromium (sinon son chemin dans `CHROME`), `pdftoppm` (poppler-utils). Le script installe au besoin
`puppeteer-core` ici et les dépendances de `web/`. Le serveur de développement Angular démarre le
temps des captures, sur le port 4300 (`PORT` pour un autre).

Les fichiers produits (`data/`, `shots/`, `out/`) ne sont pas versionnés.

## Étapes

| Script | Rôle |
|---|---|
| `make_score.py` | Partie de clarinette du morceau, juste et telle qu'une reconnaissance fautive la lirait, gravée en A5 par le pipeline du worker |
| `make_original.py` | « Photo » de l'original : la partie juste imprimée par un autre éditeur, avec grain et lumière inégale |
| `measures.cjs` | Cadres des mesures sur cet original, pour l'encadrement pendant la relecture |
| `mock.cjs` | Maquette de l'API : l'interface tourne sans base ni worker, sur des données fixes |
| `shots.cjs` | Captures de chaque écran (bureau et téléphone), avec la position des repères numérotés |
| `build.cjs` | Textes des guides, mise en page A4 et impression par Chrome |
| `merge.py` | Couverture et corps réunis, métadonnées du PDF |

Une capture se règle dans `shots.cjs` (scène nommée, repères `[sélecteur, début du texte]`), son texte
et sa légende dans `build.cjs` (`fig(nom, légende, { legend: [...] })`). Quand un écran change,
relancer le script avec le nom de sa capture, puis relire les pages concernées.
