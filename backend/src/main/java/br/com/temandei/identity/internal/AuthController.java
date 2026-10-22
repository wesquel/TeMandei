package br.com.temandei.identity.internal;

import br.com.temandei.identity.AuthenticatedUser;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
class AuthController {

    private final AuthService auth;
    private final SessionAuth sessions;
    private final AccountService accounts;

    AuthController(AuthService auth, SessionAuth sessions, AccountService accounts) {
        this.auth = auth;
        this.sessions = sessions;
        this.accounts = accounts;
    }

    /** Chamado pelo front antes do primeiro POST: o filtro grava o cookie XSRF-TOKEN. */
    @GetMapping("/csrf")
    ResponseEntity<Void> csrf() {
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/register")
    ResponseEntity<SessionResponse> register(@Valid @RequestBody RegisterRequest body, HttpServletRequest request,
                                             HttpServletResponse response) {
        AuthService.Outcome outcome = auth.register(body.nomeEscritorio(), body.nome(), body.email(), body.senha(), body.codigoFundador());
        sessions.establish(request, response, outcome.user(), outcome.stage());
        // o link de confirmacao vai para o e-mail digitado; ate la, os avisos da plataforma nao saem para ele
        accounts.sendVerification(outcome.user().escritorioId(), outcome.user().userId(), outcome.user().email(), outcome.user().nome());
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(new SessionResponse(outcome.stage().apiStatus(), UserView.of(outcome.user(), false)));
    }

    @PostMapping("/login")
    SessionResponse login(@Valid @RequestBody LoginRequest body, HttpServletRequest request,
                          HttpServletResponse response) {
        AuthService.Outcome outcome = auth.login(body.email(), body.senha());
        sessions.establish(request, response, outcome.user(), outcome.stage());
        return new SessionResponse(outcome.stage().apiStatus(), UserView.of(outcome.user(), accounts.isEmailVerified(outcome.user())));
    }

    @PostMapping("/2fa/verify")
    SessionResponse verify(@AuthenticationPrincipal AuthenticatedUser user, @Valid @RequestBody CodeRequest body,
                           HttpServletRequest request, HttpServletResponse response) {
        auth.verifyTwoFactor(user, body.codigo());
        sessions.establish(request, response, user, AuthStage.FULL);
        return new SessionResponse(AuthStage.FULL.apiStatus(), UserView.of(user, accounts.isEmailVerified(user)));
    }

    @GetMapping("/2fa/status")
    TwoFactorStatusResponse twoFactorStatus(@AuthenticationPrincipal AuthenticatedUser user) {
        AuthService.TwoFactorStatus status = auth.twoFactorStatus(user);
        return new TwoFactorStatusResponse(status.active(), status.recoveryCodesLeft());
    }

    @PostMapping("/2fa/setup")
    TwoFactorSetupResponse setup(@AuthenticationPrincipal AuthenticatedUser user) {
        AuthService.TwoFactorSetup setup = auth.beginTwoFactorSetup(user);
        return new TwoFactorSetupResponse(setup.secret(), setup.otpauthUri());
    }

    @PostMapping("/2fa/confirm")
    TwoFactorConfirmResponse confirm(@AuthenticationPrincipal AuthenticatedUser user,
                                     @Valid @RequestBody CodeRequest body, HttpServletRequest request,
                                     HttpServletResponse response) {
        AuthService.TwoFactorConfirmation confirmation = auth.confirmTwoFactor(user, body.codigo());
        sessions.establish(request, response, user, AuthStage.FULL);
        return new TwoFactorConfirmResponse(AuthStage.FULL.apiStatus(), confirmation.recoveryCodes());
    }

    @PostMapping("/2fa/disable")
    TwoFactorStatusResponse disable(@AuthenticationPrincipal AuthenticatedUser user,
                                    @Valid @RequestBody DisableTwoFactorRequest body, HttpServletRequest request,
                                    HttpServletResponse response) {
        auth.disableTwoFactor(user, body.senha(), body.codigo());
        sessions.establish(request, response, user, AuthStage.FULL);
        return new TwoFactorStatusResponse(false, 0);
    }

    @GetMapping("/me")
    SessionResponse me(@AuthenticationPrincipal AuthenticatedUser user, Authentication authentication) {
        AuthStage stage = AuthStage.fromAuthorities(authentication.getAuthorities());
        return new SessionResponse(stage.apiStatus(), UserView.of(user, accounts.isEmailVerified(user)));
    }

    @PostMapping("/logout")
    ResponseEntity<Void> logout(HttpServletRequest request) {
        sessions.terminate(request);
        return ResponseEntity.noContent().build();
    }
}
