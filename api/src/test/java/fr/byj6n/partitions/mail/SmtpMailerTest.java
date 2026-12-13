package fr.byj6n.partitions.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import fr.byj6n.partitions.support.TestProperties;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;

class SmtpMailerTest {

    @Test
    void le_message_part_de_l_adresse_de_l_application() {
        JavaMailSender sender = mock(JavaMailSender.class);

        new SmtpMailer(sender, TestProperties.defaults()).send(new Mail("lea@fanfare.test", "Sujet", "Texte"));

        ArgumentCaptor<SimpleMailMessage> sent = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(sender).send(sent.capture());
        assertThat(sent.getValue().getFrom()).isEqualTo("partitions@fanfare.test");
        assertThat(sent.getValue().getTo()).containsExactly("lea@fanfare.test");
        assertThat(sent.getValue().getSubject()).isEqualTo("Sujet");
        assertThat(sent.getValue().getText()).isEqualTo("Texte");
    }
}
