package fr.byj6n.partitions.programme;

import fr.byj6n.partitions.catalogue.PartDto;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * @param editable le membre connecté peut le modifier et le supprimer
 * @param authorName membre qui l'a créé
 * @param pieces morceaux dans l'ordre du concert
 */
public record ProgrammeDto(
        UUID id,
        String name,
        @Nullable LocalDate date,
        boolean editable,
        @Nullable String authorName,
        List<Entry> pieces) {

    /** @param part partie choisie pour l'instrument demandé ; absente si le morceau n'en a pas */
    public record Entry(
            UUID id,
            String title,
            @Nullable String composer,
            @Nullable String arranger,
            @Nullable PartDto part) {}
}
