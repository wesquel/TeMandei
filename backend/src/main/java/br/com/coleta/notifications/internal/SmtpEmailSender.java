package br.com.coleta.notifications.internal;

import java.io.UnsupportedEncodingException;

import br.com.coleta.notifications.EmailSender;

import jakarta.mail.MessagingException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

/**
 * Envio de e-mail por SMTP: o Mailpit no ambiente local (caixa de teste em http://localhost:8025).
 * Na Fase B este adaptador e trocado pelo do Amazon SES, sem mexer em quem envia.
 */
@Component
class SmtpEmailSender implements EmailSender {

    private final JavaMailSender mailSender;
    private final String from;

    SmtpEmailSender(JavaMailSender mailSender, @Value("${coleta.mail.from}") String from) {
        this.mailSender = mailSender;
        this.from = from;
    }

    @Override
    public String send(EmailMessage message) {
        try {
            MimeMessage mime = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(mime, message.htmlBody() != null, "UTF-8");
            helper.setFrom(parseFrom(from));
            helper.setTo(message.to());
            helper.setSubject(message.subject());
            if (message.htmlBody() != null) {
                helper.setText(message.textBody(), message.htmlBody());
            } else {
                helper.setText(message.textBody(), false);
            }
            if (message.headers() != null) {
                for (var header : message.headers().entrySet()) {
                    mime.addHeader(header.getKey(), header.getValue());
                }
            }
            mailSender.send(mime);
            return mime.getMessageID();
        } catch (MessagingException | UnsupportedEncodingException e) {
            throw new MailSendException("Nao foi possivel montar o e-mail para " + message.to(), e);
        }
    }

    /** Aceita "Nome <endereco>" ou so o endereco. */
    private static InternetAddress parseFrom(String value) throws UnsupportedEncodingException, MessagingException {
        InternetAddress[] parsed = InternetAddress.parse(value);
        InternetAddress address = parsed[0];
        if (address.getPersonal() != null) {
            return new InternetAddress(address.getAddress(), address.getPersonal(), "UTF-8");
        }
        return address;
    }
}
