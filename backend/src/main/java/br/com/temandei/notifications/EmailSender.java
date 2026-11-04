package br.com.temandei.notifications;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Porta de envio de e-mail. Fase A: SMTP para o Mailpit. Fase B: Amazon SES.
 */
public interface EmailSender {

    String LIST_UNSUBSCRIBE = "List-Unsubscribe";
    /** Assunto que o e-mail de "cancelar inscricao" ja chega preenchido. */
    String UNSUBSCRIBE_SUBJECT = "Não quero mais receber estes e-mails";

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

        /**
         * Acrescenta o cabecalho {@code List-Unsubscribe} (RFC 2369) com um {@code mailto:} para o endereco que trata o pedido: o
         * programa de e-mail do destinatario mostra "cancelar inscricao" e, ao tocar, escreve para esse endereco (aqui, o contador
         * responsavel, que marca o contato como "recusou mensagens"). Endereco ausente ou com cara errada nao gera cabecalho.
         */
        public EmailMessage withListUnsubscribe(String address) {
            if (address == null || !address.strip().matches("[^\\s<>,;\"?&%]+@[^\\s<>,;\"?&%]+")) {
                return this;
            }
            Map<String, String> merged = new LinkedHashMap<>(headers == null ? Map.of() : headers);
            merged.put(LIST_UNSUBSCRIBE, "<mailto:" + address.strip() + "?subject="
                    + URLEncoder.encode(UNSUBSCRIBE_SUBJECT, StandardCharsets.UTF_8).replace("+", "%20") + ">");
            return new EmailMessage(to, subject, textBody, htmlBody, Map.copyOf(merged), fromName, replyTo);
        }
    }
}
