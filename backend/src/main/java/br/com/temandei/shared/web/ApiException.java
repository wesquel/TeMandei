package br.com.temandei.shared.web;

import java.util.Map;

import org.springframework.http.HttpStatus;

/**
 * Erro de negocio devolvido como ProblemDetail: {@code detail} em portugues, para exibir ao usuario, e
 * {@code code} estavel, para o front decidir o que fazer. Os modulos usam as fabricas abaixo ou criam
 * subclasses proprias.
 */
public class ApiException extends RuntimeException {

    private final HttpStatus status;
    private final String code;

    protected ApiException(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }

    public HttpStatus status() {
        return status;
    }

    public String code() {
        return code;
    }

    /** Cabecalhos extras da resposta (por exemplo Retry-After). */
    public Map<String, String> headers() {
        return Map.of();
    }

    public static ApiException badRequest(String code, String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, code, message);
    }

    public static ApiException notFound(String code, String message) {
        return new ApiException(HttpStatus.NOT_FOUND, code, message);
    }

    public static ApiException conflict(String code, String message) {
        return new ApiException(HttpStatus.CONFLICT, code, message);
    }

    public static ApiException forbidden(String code, String message) {
        return new ApiException(HttpStatus.FORBIDDEN, code, message);
    }

    public static ApiException unprocessable(String code, String message) {
        return new ApiException(HttpStatus.UNPROCESSABLE_CONTENT, code, message);
    }

    public static ApiException payloadTooLarge(String code, String message) {
        return new ApiException(HttpStatus.CONTENT_TOO_LARGE, code, message);
    }

    public static ApiException serviceUnavailable(String code, String message) {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, code, message);
    }

    public static ApiException tooManyRequests(String message, long retryAfterSeconds) {
        return new ApiException(HttpStatus.TOO_MANY_REQUESTS, "MUITAS_REQUISICOES", message) {
            @Override
            public Map<String, String> headers() {
                return Map.of("Retry-After", String.valueOf(Math.max(1, retryAfterSeconds)));
            }
        };
    }
}
