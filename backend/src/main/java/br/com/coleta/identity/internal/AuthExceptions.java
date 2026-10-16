package br.com.coleta.identity.internal;

import java.time.Duration;

import org.springframework.http.HttpStatus;

/** Erros de autenticacao. Cada um sabe seu status HTTP, um codigo estavel e a mensagem em portugues. */
abstract class AuthException extends RuntimeException {

    private final HttpStatus status;
    private final String code;

    AuthException(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }

    HttpStatus status() {
        return status;
    }

    String code() {
        return code;
    }
}

final class InvalidCredentialsException extends AuthException {
    InvalidCredentialsException() {
        super(HttpStatus.UNAUTHORIZED, "CREDENCIAIS_INVALIDAS", "E-mail ou senha incorretos.");
    }
}

/** Senha errada numa confirmacao de senha (usuario ja logado), onde nao cabe falar em e-mail. */
final class IncorrectPasswordException extends AuthException {
    IncorrectPasswordException() {
        super(HttpStatus.UNAUTHORIZED, "SENHA_INCORRETA", "Senha incorreta.");
    }
}

final class AccountLockedException extends AuthException {

    private final Duration retryAfter;

    AccountLockedException(Duration retryAfter) {
        super(HttpStatus.TOO_MANY_REQUESTS, "CONTA_BLOQUEADA",
                "Muitas tentativas. Tente novamente em " + humanize(retryAfter) + ".");
        this.retryAfter = retryAfter;
    }

    Duration retryAfter() {
        return retryAfter;
    }

    private static String humanize(Duration duration) {
        long seconds = Math.max(1, duration.toSeconds());
        if (seconds < 90) {
            return seconds + " segundos";
        }
        return ((seconds + 59) / 60) + " minutos";
    }
}

final class InvalidCodeException extends AuthException {
    InvalidCodeException() {
        super(HttpStatus.UNAUTHORIZED, "CODIGO_INVALIDO", "Código inválido ou expirado.");
    }
}

final class EmailAlreadyRegisteredException extends AuthException {
    EmailAlreadyRegisteredException() {
        super(HttpStatus.CONFLICT, "EMAIL_JA_CADASTRADO", "Já existe uma conta com este e-mail.");
    }
}

final class WeakPasswordException extends AuthException {
    WeakPasswordException(String message) {
        super(HttpStatus.BAD_REQUEST, "SENHA_FRACA", message);
    }
}

final class TwoFactorStateException extends AuthException {
    TwoFactorStateException(String code, String message) {
        super(HttpStatus.CONFLICT, code, message);
    }
}
