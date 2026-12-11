package fr.byj6n.partitions.mail;

import java.util.concurrent.Executor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** Envoi sans attendre : l'appelant ne voit ni la durée ni l'échec de l'envoi. */
public class MailDispatcher {

    private static final Logger log = LoggerFactory.getLogger(MailDispatcher.class);

    private final Mailer mailer;
    private final Executor executor;

    MailDispatcher(Mailer mailer, Executor executor) {
        this.mailer = mailer;
        this.executor = executor;
    }

    public void dispatch(Mail mail) {
        executor.execute(() -> {
            try {
                mailer.send(mail);
            } catch (RuntimeException exception) {
                log.error("e-mail « {} » non envoyé à {}", mail.subject(), mail.to(), exception);
            }
        });
    }
}
