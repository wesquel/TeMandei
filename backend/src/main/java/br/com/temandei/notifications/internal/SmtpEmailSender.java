package br.com.temandei.notifications.internal;

import java.io.UnsupportedEncodingException;

import br.com.temandei.notifications.EmailSender;

import jakarta.mail.MessagingException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

/**
 * Envio de e-mail por SMTP: o Mailpit no ambiente local (caixa de teste em http://localhost:8025) ou, com o perfil
 * {@code smtp-real}, um servidor de verdade. Na Fase B este adaptador e trocado pelo do Amazon SES, sem mexer em quem envia.
 * <p>
 * {@code temandei.mail.redirect-to}: quando preenchido, TODA mensagem vai para esse endereco (com o destinatario original no
 * assunto). E a trava para testar com um servidor real sem escrever para clientes de verdade.
 */
@Component
class SmtpEmailSender implements EmailSender {

    private final JavaMailSender mailSender;
    private final String from;
    private final String redirectTo;

    SmtpEmailSender(JavaMailSender mailSender, @Value("${temandei.mail.from}") String from,
                    @Value("${temandei.mail.redirect-to:}") String redirectTo) {
        this.mailSender = mailSender;
        this.from = from;
        this.redirectTo = redirectTo == null ? "" : redirectTo.trim();
    }

    @Override
    public String send(EmailMessage message) {
        try {
            MimeMessage mime = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(mime, message.htmlBody() != null, "UTF-8");
            InternetAddress sender = parseFrom(from);
            if (message.fromName() != null && !message.fromName().isBlank()) {
                sender = new InternetAddress(sender.getAddress(), cleanName(message.fromName()), "UTF-8");
            }
            helper.setFrom(sender);
            boolean redirected = !redirectTo.isEmpty();
            helper.setTo(redirected ? redirectTo : message.to());
            helper.setSubject(redirected ? "[para " + message.to() + "] " + message.subject() : message.subject());
            if (message.replyTo() != null && !message.replyTo().isBlank()) {
                helper.setReplyTo(message.replyTo());
            }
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

    /** O nome vira parte do cabecalho: sem quebra de linha nem aspas soltas. */
    private static String cleanName(String name) {
        return name.replaceAll("[\r\n\"<>]", " ").trim();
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
