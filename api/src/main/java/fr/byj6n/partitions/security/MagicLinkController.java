package fr.byj6n.partitions.security;

import fr.byj6n.partitions.common.ApiException;
import fr.byj6n.partitions.config.ApiPaths;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Les demandes de lien sont traitées par le filtre de Spring Security ; cette route n'est atteinte
 * que lorsque {@link MagicLinkRequestResolver} n'a trouvé aucune adresse.
 */
@RestController
class MagicLinkController {

    static final String MISSING_EMAIL = "Indiquez votre adresse e-mail.";

    @PostMapping(ApiPaths.MAGIC_LINK)
    void missingEmail() {
        throw ApiException.badRequest(MISSING_EMAIL);
    }
}
