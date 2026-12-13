package fr.byj6n.partitions.job;

import org.springframework.stereotype.Component;
import tools.jackson.databind.PropertyNamingStrategies;
import tools.jackson.databind.json.JsonMapper;

/** JSON échangé avec le worker : clés en snake_case, comme en Python. */
@Component
class WorkerJson {

    private final JsonMapper snakeCase;

    WorkerJson(JsonMapper json) {
        this.snakeCase = json.rebuild()
                .propertyNamingStrategy(PropertyNamingStrategies.SNAKE_CASE)
                .build();
    }

    <T> T read(String json, Class<T> type) {
        return snakeCase.readValue(json, type);
    }

    String write(Object value) {
        return snakeCase.writeValueAsString(value);
    }
}
