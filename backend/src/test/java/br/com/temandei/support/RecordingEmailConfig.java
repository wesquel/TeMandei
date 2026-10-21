package br.com.temandei.support;

import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import br.com.temandei.notifications.EmailSender;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;

/**
 * Troca o envio por SMTP por um gravador em memoria: os testes leem o que "foi enviado" sem precisar de
 * servidor de e-mail. O SMTP real (Mailpit) e coberto pelo fluxo de navegador (make e2e).
 */
@TestConfiguration
public class RecordingEmailConfig {

    public static final List<EmailSender.EmailMessage> SENT = new CopyOnWriteArrayList<>();

    @Bean
    @Primary
    EmailSender recordingEmailSender() {
        return message -> {
            SENT.add(message);
            return "teste-" + SENT.size();
        };
    }

    public static EmailSender.EmailMessage lastTo(String address) {
        return SENT.reversed().stream().filter(m -> m.to().equalsIgnoreCase(address)).findFirst().orElse(null);
    }
}
