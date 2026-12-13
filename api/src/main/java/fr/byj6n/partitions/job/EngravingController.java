package fr.byj6n.partitions.job;

import fr.byj6n.partitions.config.ApiPaths;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Règles de mise en page, pour l'éditeur et l'aperçu de l'interface : ouvertes aux essais sans compte. */
@RestController
class EngravingController {

    private final EngravingRules rules;

    EngravingController(EngravingRules rules) {
        this.rules = rules;
    }

    @GetMapping(ApiPaths.ENGRAVING)
    EngravingRules rules() {
        return rules;
    }

    @Configuration(proxyBeanMethods = false)
    static class Rules {

        @Bean
        EngravingRules engravingRules(WorkerJson json) {
            return EngravingRules.load(json);
        }
    }
}
