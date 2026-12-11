package fr.byj6n.partitions.storage;

import org.springframework.core.convert.converter.Converter;
import org.springframework.stereotype.Component;

/** {@code ?orientation=landscape} : paramètre de requête en minuscules. */
@Component
class OrientationConverter implements Converter<String, Orientation> {

    @Override
    public Orientation convert(String value) {
        return Orientation.fromValue(value);
    }
}
