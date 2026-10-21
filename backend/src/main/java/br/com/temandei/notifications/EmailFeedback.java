package br.com.temandei.notifications;

import java.util.List;

/**
 * Retorno do provedor de e-mail sobre uma mensagem ja enviada: o endereco devolveu ({@code BOUNCE_PERMANENT}), houve falha
 * passageira ({@code BOUNCE_TRANSIENT}, ignorada) ou a pessoa marcou como spam ({@code COMPLAINT}). Publicado como evento do
 * Spring; quem enviou a mensagem (por exemplo, o modulo de solicitacoes) decide o que fazer com o contato.
 *
 * @param providerMessageId o mesmo valor devolvido por {@link EmailSender#send}
 */
public record EmailFeedback(String providerMessageId, Kind kind, List<String> addresses, String detail) {

    public enum Kind {
        BOUNCE_PERMANENT,
        BOUNCE_TRANSIENT,
        COMPLAINT
    }
}
