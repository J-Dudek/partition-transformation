package fr.byj6n.partitions.instrument;

import fr.byj6n.partitions.config.ApiPaths;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class InstrumentController {

    private final InstrumentCatalogue catalogue;

    InstrumentController(InstrumentCatalogue catalogue) {
        this.catalogue = catalogue;
    }

    @GetMapping(ApiPaths.INSTRUMENTS)
    List<Instrument> all() {
        return catalogue.all();
    }
}
