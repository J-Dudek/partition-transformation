package fr.byj6n.partitions.config;

/** Pages de l'interface Angular vers lesquelles pointent les liens envoyés par e-mail. */
public final class FrontPages {

    /** Reçoit le lien magique ({@code ?token=…}) et le soumet à {@link ApiPaths#LOGIN}. */
    public static final String LOGIN = "/connexion";

    /** Reçoit le lien d'invitation ({@code ?token=…}). */
    public static final String INVITATION = "/invitation";

    /** Page d'un dépôt : {@code /depots/{id}}. */
    public static final String DEPOSITS = "/depots/";

    private FrontPages() {}
}
