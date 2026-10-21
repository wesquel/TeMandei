package br.com.temandei.files.internal;

/** Arquivo recusado pela inspecao: {@code reason} e o codigo estavel; a mensagem e para o cliente final. */
final class Rejection extends Exception {

    private final String reason;

    Rejection(String reason, String message) {
        super(message, null, false, false);
        this.reason = reason;
    }

    String reason() {
        return reason;
    }
}
