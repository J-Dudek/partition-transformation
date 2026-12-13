/*
 * Applique l'apparence mémorisée avant le premier affichage, pour éviter un éclair de l'autre
 * thème au chargement. Même format et mêmes attributs que src/app/core/appearance.ts, qui écrit
 * ce choix et l'applique de nouveau au démarrage de l'application.
 */
(function () {
  try {
    var saved = JSON.parse(localStorage.getItem('apparence') || '{}');
    var root = document.documentElement;
    if (saved.theme === 'moderne') root.setAttribute('data-j6n-theme', 'moderne');
    if (saved.mode === 'light' || saved.mode === 'dark')
      root.setAttribute('data-theme', saved.mode);
  } catch (e) {
    // Stockage refusé ou choix illisible : apparence par défaut.
  }
})();
