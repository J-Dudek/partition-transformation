package fr.byj6n.partitions.config;

/** Routes de l'API, partagées par les contrôleurs et la configuration de sécurité. */
public final class ApiPaths {

    public static final String MAGIC_LINK = "/api/auth/magic-link";
    public static final String LOGIN = "/api/auth/login";
    public static final String LOGOUT = "/api/auth/logout";
    public static final String ME = "/api/me";
    public static final String MEMBERS = "/api/members";
    public static final String INVITATIONS = "/api/invitations";
    public static final String INVITATION_PREVIEW = INVITATIONS + "/preview";
    public static final String INVITATION_ACCEPT = INVITATIONS + "/accept";
    public static final String INSTRUMENTS = "/api/instruments";
    /** Règles de mise en page (bornes des réglages, options de Verovio) pour l'éditeur de l'interface. */
    public static final String ENGRAVING = "/api/engraving";

    public static final String JOBS = "/api/jobs";
    public static final String PIECES = "/api/pieces";
    public static final String PARTS = "/api/parts";
    public static final String PROGRAMMES = "/api/programmes";
    /** Essai sans compte : on y accède par le jeton secret du lien, pas par une session. */
    public static final String PUBLIC_JOBS = "/api/public/jobs";

    private ApiPaths() {}
}
