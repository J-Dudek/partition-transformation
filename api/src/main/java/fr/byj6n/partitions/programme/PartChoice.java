package fr.byj6n.partitions.programme;

import fr.byj6n.partitions.catalogue.PartDto;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/**
 * Partie d'un morceau que joue un musicien : celle de son instrument et de sa voix ou, si elle n'existe
 * pas, la voix la plus proche (la plus haute à égalité). Une partie ou un musicien sans pupitre
 * comptent pour la 1re voix.
 */
final class PartChoice {

    private PartChoice() {}

    static Optional<PartDto> choose(List<PartDto> parts, @Nullable String instrument, @Nullable Integer pupitre) {
        int wanted = voice(pupitre);
        return parts.stream()
                .filter(part -> instrument != null && instrument.equals(part.instrument()))
                .min(Comparator.comparingInt((PartDto part) -> Math.abs(voice(part.pupitre()) - wanted))
                        .thenComparingInt(part -> voice(part.pupitre())));
    }

    private static int voice(@Nullable Integer pupitre) {
        return Objects.requireNonNullElse(pupitre, 1);
    }
}
