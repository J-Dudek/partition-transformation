package fr.byj6n.partitions.mail;

/** Envoi d'un e-mail ; lève une {@code MailException} en cas d'échec. */
public interface Mailer {

    void send(Mail mail);
}
