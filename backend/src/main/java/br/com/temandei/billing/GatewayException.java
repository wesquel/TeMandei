package br.com.temandei.billing;

/** Falha ao falar com o gateway de pagamento. Nunca carrega a chave de API nem dados de cartao. */
public class GatewayException extends RuntimeException {

    public enum Kind {
        /** Rede, tempo esgotado, 5xx ou limite de requisicoes: vale tentar de novo daqui a pouco. */
        UNAVAILABLE,
        /** O gateway recusou os dados (por exemplo CPF/CNPJ invalido); {@link #getMessage()} tem o texto dele, em portugues. */
        REJECTED,
        /** O gateway nao conhece o que foi pedido (por exemplo, assinatura apagada la). */
        NOT_FOUND,
        /** Este ambiente nao tem chave de API do gateway. */
        NOT_CONFIGURED
    }

    private final Kind kind;

    public GatewayException(Kind kind, String message) {
        super(message);
        this.kind = kind;
    }

    public GatewayException(Kind kind, String message, Throwable cause) {
        super(message, cause);
        this.kind = kind;
    }

    public Kind kind() {
        return kind;
    }
}
