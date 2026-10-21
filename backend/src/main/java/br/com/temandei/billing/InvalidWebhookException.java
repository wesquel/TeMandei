package br.com.temandei.billing;

/** Webhook que nao deve ser aceito: assinatura invalida ou corpo ilegivel. */
public class InvalidWebhookException extends RuntimeException {

    public enum Reason {
        BAD_SIGNATURE,
        BAD_PAYLOAD
    }

    private final Reason reason;

    public InvalidWebhookException(Reason reason, String message) {
        super(message);
        this.reason = reason;
    }

    public Reason reason() {
        return reason;
    }
}
