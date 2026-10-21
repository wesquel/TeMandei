package br.com.temandei.notifications;

import java.util.Map;

/**
 * Porta de envio de e-mail. Fase A: SMTP para o Mailpit. Fase B: Amazon SES.
 */
public interface EmailSender {

    /** @return identificador da mensagem no provedor, usado para casar bounces e reclamacoes. */
    String send(EmailMessage message);

    /**
     * @param fromName nome que aparece como remetente (o endereco e sempre o da plataforma, de dominio verificado); nulo = padrao
     * @param replyTo  para onde vao as respostas (normalmente o contador responsavel); nulo = nao define
     */
    record EmailMessage(String to, String subject, String textBody, String htmlBody, Map<String, String> headers,
                        String fromName, String replyTo) {

        public EmailMessage(String to, String subject, String textBody, String htmlBody, Map<String, String> headers) {
            this(to, subject, textBody, htmlBody, headers, null, null);
        }

        public EmailMessage withSender(String name, String replyToAddress) {
            return new EmailMessage(to, subject, textBody, htmlBody, headers, name, replyToAddress);
        }
    }
}
