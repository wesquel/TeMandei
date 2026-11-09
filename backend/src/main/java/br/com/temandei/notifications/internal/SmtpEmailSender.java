package br.com.temandei.notifications.internal;

import java.io.UnsupportedEncodingException;

import br.com.temandei.notifications.EmailSender;

import jakarta.mail.MessagingException;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeBodyPart;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;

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
    private final String contactEmail;

    /** {@code contactEmail}: Reply-To padrao dos e-mails que nao trazem o seu (os da plataforma); os do cliente final respondem ao contador. */
    SmtpEmailSender(JavaMailSender mailSender, @Value("${temandei.mail.from}") String from,
                    @Value("${temandei.mail.redirect-to:}") String redirectTo,
                    @Value("${temandei.public.contact-email:}") String contactEmail) {
        this.mailSender = mailSender;
        this.from = from;
        this.redirectTo = redirectTo == null ? "" : redirectTo.trim();
        this.contactEmail = contactEmail == null ? "" : contactEmail.trim();
    }

    @Override
    public String send(EmailMessage message) {
        try {
            MimeMessage mime = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(mime, "UTF-8");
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
            } else if (!contactEmail.isEmpty()) {
                helper.setReplyTo(contactEmail); // e-mail da plataforma (conta, cobranca, boas-vindas): quem responder fala com uma pessoa
            }
            if (message.htmlBody() != null) {
                // multipart/alternative direto (sem os embrulhos mixed/related do Spring, que so servem para anexos e imagens): o texto
                // primeiro e o HTML por ultimo, que e a parte que os programas de e-mail preferem mostrar
                MimeMultipart alternative = new MimeMultipart("alternative");
                MimeBodyPart plain = new MimeBodyPart();
                plain.setText(message.textBody(), "UTF-8");
                MimeBodyPart html = new MimeBodyPart();
                html.setContent(message.htmlBody(), "text/html; charset=UTF-8");
                alternative.addBodyPart(plain);
                alternative.addBodyPart(html);
                mime.setContent(alternative);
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
