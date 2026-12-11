package fr.byj6n.partitions.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

import fr.byj6n.partitions.support.RecordingMailer;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

class MailDispatcherTest {

    private static final Mail MAIL = new Mail("lea@fanfare.test", "Sujet", "Texte");

    private final RecordingMailer mailer = new RecordingMailer();

    @Test
    void l_envoi_passe_par_l_executeur() {
        List<Runnable> queued = new ArrayList<>();
        MailDispatcher dispatcher = new MailDispatcher(mailer, queued::add);

        dispatcher.dispatch(MAIL);

        assertThat(mailer.sent()).isEmpty();
        queued.forEach(Runnable::run);
        assertThat(mailer.sent()).containsExactly(MAIL);
    }

    @Test
    void un_echec_d_envoi_est_journalise_sans_interrompre_la_requete() {
        mailer.failNext();

        assertThatCode(() -> new MailDispatcher(mailer, Runnable::run).dispatch(MAIL))
                .doesNotThrowAnyException();
    }
}
