package br.com.temandei.identity.internal;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.identity.Papel;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

record InviteRequest(
        @NotBlank(message = "Informe o e-mail.") @Email(message = "Informe um e-mail válido.")
        @Size(max = 200, message = "O e-mail é longo demais.") String email,
        @NotNull(message = "Escolha o papel.") Papel papel) {
}

record AcceptInviteRequest(
        @NotBlank(message = "Informe o seu nome.") @Size(max = 120, message = "O nome é longo demais.") String nome,
        @NotBlank(message = "Informe a senha.") @Size(max = 128, message = "A senha pode ter no máximo 128 caracteres.")
        String senha) {
}

record InviteCreatedResponse(UUID id, String email, String papel, Instant expiraEm, String link, boolean emailEnviado) {
}

record TeamMemberView(UUID id, String nome, String email, String papel, boolean doisFatoresAtivo, Instant ultimoAcesso,
                      boolean ativo, boolean emailVerificado) {
}

record PendingInviteView(UUID id, String email, String papel, Instant expiraEm, Instant criadoEm) {
}

record TeamResponse(List<TeamMemberView> usuarios, List<PendingInviteView> convites) {
}

record InviteInfoResponse(String escritorioNome, String email, String papel) {
}

/** Equipe do escritorio: so administradores (ver SecurityConfig). */
@RestController
@RequestMapping("/api/usuarios")
class InviteController {

    private final InviteService service;
    private final UserAdminService userAdmin;

    InviteController(InviteService service, UserAdminService userAdmin) {
        this.service = service;
        this.userAdmin = userAdmin;
    }

    @GetMapping
    TeamResponse team(@AuthenticationPrincipal AuthenticatedUser admin) {
        InviteService.Directory directory = service.directory(admin);
        return new TeamResponse(
                directory.users().stream().map(u -> new TeamMemberView(u.id(), u.nome(), u.email(), u.papel().name(),
                        u.doisFatoresAtivo(), u.ultimoAcesso(), u.ativo(), u.emailVerificado())).toList(),
                directory.invites().stream().map(i -> new PendingInviteView(i.id(), i.email(), i.papel().name(),
                        i.expiraEm(), i.criadoEm())).toList());
    }

    @PostMapping("/convites")
    ResponseEntity<InviteCreatedResponse> invite(@AuthenticationPrincipal AuthenticatedUser admin,
                                                 @Valid @RequestBody InviteRequest body) {
        InviteService.Created created = service.invite(admin, body.email(), body.papel());
        return ResponseEntity.status(HttpStatus.CREATED).body(new InviteCreatedResponse(created.id(), created.email(),
                created.papel().name(), created.expiraEm(), created.link(), created.emailEnviado()));
    }

    @PostMapping("/{id}/desativar")
    ResponseEntity<Void> deactivate(@AuthenticationPrincipal AuthenticatedUser admin, @PathVariable UUID id) {
        userAdmin.deactivate(admin, id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/reativar")
    ResponseEntity<Void> reactivate(@AuthenticationPrincipal AuthenticatedUser admin, @PathVariable UUID id) {
        userAdmin.reactivate(admin, id);
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/convites/{id}")
    ResponseEntity<Void> revoke(@AuthenticationPrincipal AuthenticatedUser admin, @PathVariable UUID id) {
        service.revoke(admin, id);
        return ResponseEntity.noContent().build();
    }
}

/** Pagina publica do convite: a unica credencial e o token do link. */
@RestController
@RequestMapping("/api/convites")
class PublicInviteController {

    private final InviteService service;
    private final SessionAuth sessions;

    PublicInviteController(InviteService service, SessionAuth sessions) {
        this.service = service;
        this.sessions = sessions;
    }

    @GetMapping("/{token}")
    InviteInfoResponse info(@PathVariable String token) {
        InviteService.Info info = service.describe(token);
        return new InviteInfoResponse(info.escritorioNome(), info.email(), info.papel().name());
    }

    @PostMapping("/{token}/aceitar")
    ResponseEntity<SessionResponse> accept(@PathVariable String token, @Valid @RequestBody AcceptInviteRequest body,
                                           HttpServletRequest request, HttpServletResponse response) {
        AuthService.Outcome outcome = service.accept(token, body.nome(), body.senha());
        sessions.establish(request, response, outcome.user(), outcome.stage());
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(new SessionResponse(outcome.stage().apiStatus(), UserView.of(outcome.user(), true)));
    }
}
