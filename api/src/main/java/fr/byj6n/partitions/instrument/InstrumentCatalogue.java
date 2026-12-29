package fr.byj6n.partitions.instrument;

import fr.byj6n.partitions.common.ApiException;
import fr.byj6n.partitions.common.Texts;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * Catalogue des instruments de l'orchestre, des aigus aux percussions. La source
 * est le worker ({@code pipeline/instruments.py}), exportée dans {@code contracts/instruments.json}.
 */
@Component
public class InstrumentCatalogue {

    public static final String UNKNOWN = "Instrument inconnu : %s.";

    static final String RESOURCE = "contracts/instruments.json";

    private final List<Instrument> instruments;
    private final Map<String, Instrument> byKey;
    private final Map<String, Integer> positions;

    InstrumentCatalogue(JsonMapper json) {
        try (InputStream input = new ClassPathResource(RESOURCE).getInputStream()) {
            this.instruments = List.copyOf(json.readValue(input, new TypeReference<List<Instrument>>() {}));
        } catch (IOException exception) {
            throw new UncheckedIOException("catalogue d'instruments illisible : " + RESOURCE, exception);
        }
        this.byKey = instruments.stream().collect(Collectors.toUnmodifiableMap(Instrument::key, Function.identity()));
        this.positions =
                instruments.stream().collect(Collectors.toUnmodifiableMap(Instrument::key, instruments::indexOf));
    }

    public List<Instrument> all() {
        return instruments;
    }

    public Optional<Instrument> find(@Nullable String key) {
        return Optional.ofNullable(key).map(byKey::get);
    }

    /** Instrument saisi par un utilisateur, ou rien s'il est vide ; refusé s'il n'est pas au catalogue. */
    public @Nullable Instrument known(@Nullable String key) {
        String cleaned = Texts.clean(key);
        if (cleaned == null) {
            return null;
        }
        return find(cleaned).orElseThrow(() -> ApiException.badRequest(UNKNOWN.formatted(cleaned)));
    }

    /** Rang dans l'orchestre, pour trier les parties ; les instruments inconnus vont à la fin. */
    public int position(@Nullable String key) {
        return key == null ? Integer.MAX_VALUE : positions.getOrDefault(key, Integer.MAX_VALUE);
    }
}
