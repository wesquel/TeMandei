package br.com.temandei.notifications.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Properties;

import br.com.temandei.notifications.EmailSender.EmailMessage;

import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;

import org.junit.jupiter.api.Test;
import org.springframework.mail.javamail.JavaMailSenderImpl;

class SmtpEmailSenderTest {

    private final List<MimeMessage> sent = new ArrayList<>();
    private final JavaMailSenderImpl mailSender = new JavaMailSenderImpl() {
        @Override
        public void send(MimeMessage mimeMessage) {
            try {
                mimeMessage.saveChanges(); // o envio de verdade finaliza a mensagem assim; so entao o Content-Type vai para o cabecalho
            } catch (jakarta.mail.MessagingException e) {
                throw new IllegalStateException(e);
            }
            sent.add(mimeMessage);
        }
    };
    private final SmtpEmailSender sender;

    SmtpEmailSenderTest() {
        mailSender.setSession(Session.getInstance(new Properties()));
        sender = new SmtpEmailSender(mailSender, "TeMandei <nao-responda@temandei.com.br>", "", "contato@temandei.com.br");
    }

    @Test
    void emailDaPlataformaSemReplyToResponderAoContatoHumano() throws Exception {
        sender.send(new EmailMessage("ana@ana.com.br", "Confirme o seu e-mail", "texto", "<p>html</p>", null));
        assertThat(sent.get(0).getReplyTo()).extracting(Object::toString).containsExactly("contato@temandei.com.br");
    }

    @Test
    void emailDoClienteContinuaRespondendoAoContador() throws Exception {
        sender.send(new EmailMessage("maria@paoquente.com.br", "Lembrete", "texto", "<p>html</p>", Map.of())
                .withSender("Ana Contabilidade", "ana@anacontabilidade.com.br"));
        assertThat(sent.get(0).getReplyTo()).extracting(Object::toString).containsExactly("ana@anacontabilidade.com.br");
    }

    @Test
    void semContatoConfiguradoNaoDefineReplyTo() throws Exception {
        SmtpEmailSender noContact = new SmtpEmailSender(mailSender, "TeMandei <nao-responda@temandei.com.br>", "", "");
        noContact.send(new EmailMessage("ana@ana.com.br", "Assunto", "texto", null, Map.of()));
        assertThat(sent.get(0).getReplyTo()).extracting(Object::toString).containsExactly("TeMandei <nao-responda@temandei.com.br>");
    }

    private static String raw(MimeMessage message) throws Exception {
        message.saveChanges();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        message.writeTo(out);
        return out.toString(StandardCharsets.UTF_8);
    }

    @Test
    void comHtmlVaiComoMultipartAlternativeDiretoComTextoPrimeiroEHtmlPorUltimo() throws Exception {
        sender.send(new EmailMessage("maria@paoquente.com.br", "Assunto com acentuação: não", "Olá, Maria!\nAbra: https://temandei.com.br/r/x",
                "<html><body><p>Olá, Maria!</p></body></html>", Map.of("List-Unsubscribe", "<mailto:ana@x.com>")));
        MimeMessage message = sent.get(0);
        assertThat(message.getContentType()).startsWith("multipart/alternative");
        MimeMultipart parts = (MimeMultipart) message.getContent();
        assertThat(parts.getCount()).isEqualTo(2);
        assertThat(parts.getBodyPart(0).getContentType()).startsWith("text/plain").containsIgnoringCase("UTF-8");
        assertThat(parts.getBodyPart(1).getContentType()).startsWith("text/html").containsIgnoringCase("UTF-8");
        assertThat(parts.getBodyPart(0).getContent()).isEqualTo("Olá, Maria!\nAbra: https://temandei.com.br/r/x");
        assertThat(parts.getBodyPart(1).getContent()).isEqualTo("<html><body><p>Olá, Maria!</p></body></html>");
        assertThat(message.getHeader("List-Unsubscribe")).containsExactly("<mailto:ana@x.com>");
        assertThat(raw(message)).doesNotContain("multipart/mixed", "multipart/related");
    }

    @Test
    void semHtmlContinuaSendoTextoPuro() throws Exception {
        sender.send(new EmailMessage("a@b.com", "Assunto", "Só texto", null, Map.of()));
        MimeMessage message = sent.get(0);
        assertThat(message.getContentType()).startsWith("text/plain");
        assertThat(message.getContent()).isEqualTo("Só texto");
    }
}
