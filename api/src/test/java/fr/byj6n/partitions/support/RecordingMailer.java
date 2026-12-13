package fr.byj6n.partitions.support;

import static org.assertj.core.api.Assertions.assertThat;

import fr.byj6n.partitions.mail.Mail;
import fr.byj6n.partitions.mail.Mailer;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.mail.MailSendException;

/** Remplace l'envoi SMTP : garde les e-mails, ou échoue sur demande. */
public class RecordingMailer implements Mailer {

    private static final Pattern TOKEN = Pattern.compile("[?&]token=([A-Za-z0-9_-]+)");

    private final List<Mail> sent = new ArrayList<>();
    private boolean failing;

    @Override
    public synchronized void send(Mail mail) {
        if (failing) {
            throw new MailSendException("serveur SMTP injoignable");
        }
        sent.add(mail);
    }

    public synchronized List<Mail> sent() {
        return List.copyOf(sent);
    }

    /** Le seul e-mail envoyé, à cette adresse. */
    public synchronized Mail single(String to) {
        assertThat(sent).hasSize(1);
        Mail mail = sent.getFirst();
        assertThat(mail.to()).isEqualTo(to);
        return mail;
    }

    /** Retire et renvoie le dernier e-mail envoyé à cette adresse. */
    public synchronized Mail take(String to) {
        for (int index = sent.size() - 1; index >= 0; index--) {
            if (sent.get(index).to().equals(to)) {
                return sent.remove(index);
            }
        }
        throw new AssertionError("aucun e-mail pour " + to + " parmi " + sent);
    }

    public synchronized void reset() {
        sent.clear();
        failing = false;
    }

    public synchronized void failNext() {
        failing = true;
    }

    /** Jeton du lien contenu dans l'e-mail. */
    public static String token(Mail mail) {
        Matcher matcher = TOKEN.matcher(mail.body());
        assertThat(matcher.find()).as("lien avec jeton dans : %s", mail.body()).isTrue();
        return matcher.group(1);
    }
}
