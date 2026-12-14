package fr.byj6n.partitions.catalogue;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;
import org.jspecify.annotations.Nullable;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.stereotype.Component;

/**
 * Regroupe les morceaux publiés en double avant que la publication ne tolère un compositeur mal lu
 * ({@link PieceIdentity}) : les parties d'un doublon rejoignent le morceau reconnu le plus ancien, puis
 * le doublon est effacé. Migration Java, déclarée comme composant (Spring Boot la confie à Flyway),
 * pour appliquer la même règle que la publication.
 */
@Component
class V12__morceaux_regroupes extends BaseJavaMigration {

    @Override
    public void migrate(Context context) {
        merge(JdbcClient.create(new SingleConnectionDataSource(context.getConnection(), true)));
    }

    /** @return nombre de doublons effacés */
    static int merge(JdbcClient jdbc) {
        List<StoredPiece> stored = jdbc.sql(
                        "SELECT id, lower(title) AS title, composer FROM piece ORDER BY created_at, id")
                .query(StoredPiece.class)
                .list();
        Map<String, List<StoredPiece>> kept = new HashMap<>();
        int merged = 0;
        for (StoredPiece piece : stored) {
            List<StoredPiece> sameTitle = kept.computeIfAbsent(piece.title(), title -> new ArrayList<>());
            Optional<StoredPiece> target = PieceIdentity.find(sameTitle, StoredPiece::composer, piece.composer());
            if (target.isPresent()) {
                jdbc.sql("UPDATE part SET piece_id = ? WHERE piece_id = ?")
                        .params(target.get().id(), piece.id())
                        .update();
                jdbc.sql("DELETE FROM piece WHERE id = ?").params(piece.id()).update();
                merged++;
            } else {
                sameTitle.add(piece);
            }
        }
        return merged;
    }

    record StoredPiece(UUID id, String title, @Nullable String composer) {}
}
