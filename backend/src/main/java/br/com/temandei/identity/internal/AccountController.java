package br.com.temandei.identity.internal;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.shared.web.ApiException;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

record ForgotPasswordRequest(
        @NotBlank(message = "Informe o e-mail.") @Email(message = "Informe um e-mail válido.")
        @Size(max = 200, message = "O e-mail é longo demais.") String email) {
}

record ResetPasswordRequest(
        @NotBlank(message = "Informe a senha nova.") @Size(max = 128, message = "A senha pode ter no máximo 128 caracteres.")
        String senha) {
}

record ChangePasswordRequest(
        @NotBlank(message = "Informe a senha atual.") @Size(max = 128) String senhaAtual,
        @NotBlank(message = "Informe a senha nova.") @Size(max = 128, message = "A senha pode ter no máximo 128 caracteres.")
        String senhaNova) {
}

record SessionView(String id, String dispositivo, String ip, Instant iniciadaEm, Instant ultimoAcesso, boolean atual) {
}

/**
 * Recuperacao e manutencao da conta. As rotas de "esqueci a senha" e de confirmacao de e-mail nao tem login: a credencial e o
 * token do link (SecurityConfig). As demais exigem login completo e agem sempre sobre o proprio usuario.
 */
@RestController
@RequestMapping("/api/auth")
class AccountController {

    private final AccountService accounts;
    private final SessionService sessions;

    AccountController(AccountService accounts, SessionService sessions) {
        this.accounts = accounts;
        this.sessions = sessions;
    }

    /** Responde 202 sempre, exista a conta ou nao. */
    @PostMapping("/senha/esqueci")
    ResponseEntity<Void> forgot(@Valid @RequestBody ForgotPasswordRequest body) {
        accounts.requestPasswordReset(body.email());
        return ResponseEntity.accepted().build();
    }

    @GetMapping("/senha/redefinir/{token}")
    ResponseEntity<Void> checkReset(@PathVariable String token) {
        accounts.checkResetToken(token);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/senha/redefinir/{token}")
    ResponseEntity<Void> reset(@PathVariable String token, @Valid @RequestBody ResetPasswordRequest body) {
        accounts.resetPassword(token, body.senha());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/senha/alterar")
    ResponseEntity<Void> change(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody ChangePasswordRequest body,
                                HttpServletRequest request) {
        accounts.changePassword(user, body.senhaAtual(), body.senhaNova(), request.getSession().getId());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/email/verificar/{token}")
    ResponseEntity<Void> verify(@PathVariable String token) {
        accounts.verifyEmail(token);
        return ResponseEntity.noContent().build();
    }

    /** A credencial e o token do link (enviado ao endereco NOVO). */
    @PostMapping("/email/trocar/{token}")
    ResponseEntity<Void> confirmEmailChange(@PathVariable String token) {
        accounts.confirmEmailChange(token);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/email/reenviar")
    ResponseEntity<Void> resend(@AuthenticationPrincipal AuthenticatedUser user) {
        accounts.resendVerification(user);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/sessoes")
    List<SessionView> sessions(@AuthenticationPrincipal AuthenticatedUser user, HttpServletRequest request) {
        return sessions.list(user.userId(), request.getSession().getId()).stream()
                .map(s -> new SessionView(s.handle(), s.device(), s.ip(), s.startedAt(), s.lastAccess(), s.current())).toList();
    }

    /** Encerra uma sessao do proprio usuario. A atual sai por /logout. */
    @DeleteMapping("/sessoes/{id}")
    ResponseEntity<Void> endSession(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable String id,
                                    HttpServletRequest request) {
        if (!sessions.revoke(user.userId(), id, request.getSession().getId())) {
            throw ApiException.notFound("SESSAO_NAO_ENCONTRADA", "Sessão não encontrada.");
        }
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/sessoes/encerrar-outras")
    Map<String, Integer> endOthers(@AuthenticationPrincipal AuthenticatedUser user, HttpServletRequest request) {
        return Map.of("encerradas", sessions.revokeAllExcept(user.userId(), request.getSession().getId()));
    }
}
