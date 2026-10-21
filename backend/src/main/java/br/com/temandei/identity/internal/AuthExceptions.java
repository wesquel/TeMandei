package br.com.temandei.identity.internal;

import java.time.Duration;
import java.util.Map;

import br.com.temandei.shared.web.ApiException;

import org.springframework.http.HttpStatus;

/** Erros de autenticacao: cada um tem status HTTP, codigo estavel e mensagem em portugues. */
abstract class AuthException extends ApiException {

    AuthException(HttpStatus status, String code, String message) {
        super(status, code, message);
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

/** A senha estava certa, mas o administrador do escritorio desativou esta conta. */
final class AccountDisabledException extends AuthException {
    AccountDisabledException() {
        super(HttpStatus.FORBIDDEN, "CONTA_DESATIVADA",
                "Esta conta foi desativada pelo administrador do escritório. Fale com ele para voltar a entrar.");
    }
}

final class AccountLockedException extends AuthException {

    private final Duration retryAfter;

    AccountLockedException(Duration retryAfter) {
        super(HttpStatus.TOO_MANY_REQUESTS, "CONTA_BLOQUEADA",
                "Muitas tentativas. Tente novamente em " + humanize(retryAfter) + ".");
        this.retryAfter = retryAfter;
    }

    @Override
    public Map<String, String> headers() {
        return Map.of("Retry-After", String.valueOf(Math.max(1, retryAfter.toSeconds())));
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
