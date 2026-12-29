package fr.byj6n.partitions.job;

import org.jspecify.annotations.Nullable;

/**
 * Réglages de mise en page d'un sens de page laissés au musicien ; un réglage absent reste
 * automatique. Mêmes champs que {@code LayoutSettings} dans worker/pipeline/layout.py.
 *
 * @param staffHeightMm hauteur de portée imposée, sinon la plus grande qui ne coûte pas de page
 * @param systemSpacing espace entre deux lignes de musique, en demi-interlignes
 * @param measuresPerSystem mesures par ligne, sinon coupures automatiques
 * @param singlePage tout sur une seule page : le worker calcule ensemble taille, espacements et
 *     coupures, sans tenir compte des autres réglages ; absent (réglage plus ancien) = non
 */
public record LayoutSettings(
        @Nullable Double staffHeightMm,
        @Nullable Integer systemSpacing,
        @Nullable Integer measuresPerSystem,
        @Nullable Boolean singlePage) {

    public LayoutSettings {
        singlePage = Boolean.TRUE.equals(singlePage);
    }
}
