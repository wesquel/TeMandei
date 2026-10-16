package br.com.coleta.notifications;

import java.util.Map;

/**
 * Porta de envio de e-mail. Fase A: SMTP para o Mailpit. Fase B: Amazon SES.
 */
public interface EmailSender {

    /** @return identificador da mensagem no provedor, usado para casar bounces e reclamacoes. */
    String send(EmailMessage message);

    record EmailMessage(String to, String subject, String textBody, String htmlBody, Map<String, String> headers) {
    }
}
