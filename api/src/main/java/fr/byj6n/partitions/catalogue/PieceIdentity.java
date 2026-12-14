package fr.byj6n.partitions.catalogue;

import java.text.Normalizer;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.function.Function;
import org.jspecify.annotations.Nullable;

/**
 * Reconnaît le morceau d'une partie parmi ceux qui portent le même titre. Le compositeur est lu sur
 * la partition, et la lecture se trompe parfois d'une lettre (« Nadir », « Nadlr ») : deux
 * compositeurs proches désignent le même morceau, sans tenir compte de la casse, des accents ni de la
 * ponctuation. Une partie dont le compositeur n'a pas été lu rejoint le seul morceau de ce titre, et
 * inversement.
 */
final class PieceIdentity {

    /** Au plus une lettre différente sur cinq. */
    private static final int LETTERS_PER_ERROR = 5;

    private PieceIdentity() {}

    /**
     * @param sameTitle morceaux qui portent le titre de la partie, du plus ancien au plus récent
     * @param composerOf compositeur d'un de ces morceaux
     * @param composer compositeur lu sur la partie
     * @return le morceau de la partie, le plus proche (puis le plus ancien) s'il y en a plusieurs ; rien
     *     s'il faut en créer un
     */
    static <T> Optional<T> find(
            List<T> sameTitle, Function<T, @Nullable String> composerOf, @Nullable String composer) {
        String wanted = normalize(composer);
        Optional<T> closest = sameTitle.stream()
                .filter(piece -> close(normalize(composerOf.apply(piece)), wanted))
                .min(Comparator.comparingInt(piece -> distance(normalize(composerOf.apply(piece)), wanted)));
        if (closest.isPresent() || sameTitle.size() != 1) {
            return closest;
        }
        T only = sameTitle.getFirst();
        boolean oneUnread =
                wanted.isEmpty() || normalize(composerOf.apply(only)).isEmpty();
        return oneUnread ? Optional.of(only) : Optional.empty();
    }

    /** Minuscules sans accents ; ponctuation et espaces réduits à une espace. */
    static String normalize(@Nullable String text) {
        if (text == null) {
            return "";
        }
        String withoutAccents = Normalizer.normalize(text, Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        return withoutAccents
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^\\p{L}\\p{N}]+", " ")
                .strip();
    }

    /** Deux compositeurs lus (déjà normalisés) qui désignent la même personne. */
    private static boolean close(String first, String second) {
        if (first.isEmpty() || second.isEmpty()) {
            return first.equals(second);
        }
        return distance(first, second) * LETTERS_PER_ERROR <= Math.max(first.length(), second.length());
    }

    /** Distance de Levenshtein : lettres à ajouter, retirer ou remplacer pour passer de l'un à l'autre. */
    static int distance(String first, String second) {
        int[] previous = new int[second.length() + 1];
        int[] current = new int[second.length() + 1];
        for (int column = 0; column <= second.length(); column++) {
            previous[column] = column;
        }
        for (int row = 1; row <= first.length(); row++) {
            current[0] = row;
            for (int column = 1; column <= second.length(); column++) {
                int replace = first.charAt(row - 1) == second.charAt(column - 1) ? 0 : 1;
                current[column] =
                        Math.min(previous[column - 1] + replace, Math.min(previous[column], current[column - 1]) + 1);
            }
            int[] swap = previous;
            previous = current;
            current = swap;
        }
        return previous[second.length()];
    }
}
