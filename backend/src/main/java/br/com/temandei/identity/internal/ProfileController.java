package br.com.temandei.identity.internal;

import br.com.temandei.identity.AuthenticatedUser;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

record ProfileView(String nome, String email, boolean emailVerificado, String papel) {
}

record UpdateProfileRequest(
        @NotBlank(message = "Informe o seu nome.") @Size(max = 120, message = "O nome é longo demais.") String nome) {
}

record ChangeEmailRequest(
        @NotBlank(message = "Informe o e-mail novo.") @Email(message = "Informe um e-mail válido.")
        @Size(max = 200, message = "O e-mail é longo demais.") String novoEmail,
        @NotBlank(message = "Informe a sua senha.") @Size(max = 128) String senha) {
}

/** O perfil de quem esta logado (nome e e-mail). Sempre age sobre o proprio usuario. */
@RestController
@RequestMapping("/api/conta")
class ProfileController {

    private final AccountService accounts;
    private final SessionAuth sessions;

    ProfileController(AccountService accounts, SessionAuth sessions) {
        this.accounts = accounts;
        this.sessions = sessions;
    }

    @GetMapping("/perfil")
    ProfileView get(@AuthenticationPrincipal AuthenticatedUser user) {
        AccountService.Profile profile = accounts.profile(user);
        return new ProfileView(profile.nome(), profile.email(), profile.emailVerificado(), profile.papel());
    }

    /** Muda o nome e atualiza a sessao em uso, para o menu mostrar o nome novo sem sair e entrar. */
    @PutMapping("/perfil")
    ProfileView update(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody UpdateProfileRequest body,
                       HttpServletRequest request, HttpServletResponse response) {
        AuthenticatedUser updated = accounts.updateName(user, body.nome());
        sessions.establish(request, response, updated, AuthStage.FULL);
        return get(updated);
    }

    /** O link de confirmacao vai para o endereco novo; o e-mail da conta so muda quando ele for aberto. */
    @PostMapping("/email")
    ResponseEntity<Void> changeEmail(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody ChangeEmailRequest body) {
        accounts.requestEmailChange(user, body.novoEmail(), body.senha());
        return ResponseEntity.accepted().build();
    }
}
