package fr.byj6n.partitions.security;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * Jeton secret d'un lien : envoyé par e-mail (lien magique, invitation) ou donné au visiteur d'un
 * essai sans compte. Seule son empreinte SHA-256 est stockée : 256 bits aléatoires rendent un
 * sel inutile.
 */
public final class SecretToken {

    private static final int BYTES = 32;
    private static final SecureRandom RANDOM = new SecureRandom();

    private final String value;
    private final byte[] hash;

    private SecretToken(String value) {
        this.value = value;
        this.hash = hash(value);
    }

    public static SecretToken generate() {
        byte[] bytes = new byte[BYTES];
        RANDOM.nextBytes(bytes);
        return new SecretToken(Base64.getUrlEncoder().withoutPadding().encodeToString(bytes));
    }

    public static byte[] hash(String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 est requis par toute JVM", exception);
        }
    }

    /** Valeur à transmettre dans le lien, jamais stockée. */
    public String value() {
        return value;
    }

    /** Empreinte à stocker. */
    public byte[] hash() {
        return hash.clone();
    }
}
