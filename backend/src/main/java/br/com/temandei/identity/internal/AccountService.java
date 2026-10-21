package br.com.temandei.identity.internal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.UUID;
import java.util.function.Supplier;

import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.shared.tenant.TenantContext;
import br.com.temandei.shared.web.ApiException;

import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Recuperacao e manutencao da conta: esqueci a senha, trocar a senha, confirmar o e-mail. Como o {@link AuthService}, nao e
 * transacional: cada bloco abre a sua transacao depois de definir o contexto do escritorio.
 * <ul>
 *   <li>"Esqueci a senha" responde igual exista a conta ou nao, e limita os pedidos por conta (um por minuto, cinco por hora).</li>
 *   <li>Redefinir ou trocar a senha encerra as outras sessoes e avisa o dono por e-mail. O 2FA continua valendo: a senha nova
 *       nao dispensa o codigo.</li>
 *   <li>Quem redefine a senha pelo link provou ser dono do e-mail, entao o e-mail passa a confirmado.</li>
 * </ul>
 */
@Service
class AccountService {

    static final Duration RESET_VALIDITY = Duration.ofHours(1);
    static final Duration VERIFY_VALIDITY = Duration.ofDays(3);
    private static final Duration MIN_GAP = Duration.ofMinutes(1);
    private static final int RESETS_PER_HOUR = 5;

    private final UserStore users;
    private final AccountTokenStore tokens;
    private final AuthService auth;
    private final PasswordHasher hasher;
    private final SessionService sessions;
    private final AccountMailer mailer;
    private final TransactionTemplate tx;
    private final Clock clock;

    AccountService(UserStore users, AccountTokenStore tokens, AuthService auth, PasswordHasher hasher, SessionService sessions,
                   AccountMailer mailer, PlatformTransactionManager txManager, Clock clock) {
        this.users = users;
        this.tokens = tokens;
        this.auth = auth;
        this.hasher = hasher;
        this.sessions = sessions;
        this.mailer = mailer;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
    }

    // ------------------------------------------------------------------------------ esqueci a senha

    /** Nunca diz se a conta existe. */
    void requestPasswordReset(String email) {
        String normalized = email.trim().toLowerCase(Locale.ROOT);
        UserRecord user = inScope(TenantContext.Scope.ofLogin(normalized), () -> tx.execute(status -> users.findByEmail(normalized)))
                .orElse(null);
        if (user == null || !user.active()) {
            return;
        }
        Instant now = clock.instant();
        String token = Tokens.newToken();
        boolean issued = inOffice(user.escritorioId(), () -> tx.execute(status -> {
            Instant last = tokens.lastCreatedAt(user.escritorioId(), user.id(), AccountTokenStore.RESET);
            if (last != null && last.isAfter(now.minus(MIN_GAP))) {
                return false;
            }
            if (tokens.countSince(user.escritorioId(), user.id(), AccountTokenStore.RESET, now.minus(Duration.ofHours(1))) >= RESETS_PER_HOUR) {
                return false;
            }
            tokens.closeOpen(user.escritorioId(), user.id(), AccountTokenStore.RESET, now);
            tokens.insert(user.escritorioId(), user.id(), AccountTokenStore.RESET, Tokens.hash(token), now, now.plus(RESET_VALIDITY));
            return true;
        }));
        if (issued) {
            mailer.sendPasswordReset(user.email(), user.nome(), token, (int) RESET_VALIDITY.toMinutes());
        }
    }

    /** O link ainda vale? (a tela de redefinicao pergunta antes de mostrar o formulario) */
    void checkResetToken(String token) {
        validToken(token, AccountTokenStore.RESET);
    }

    void resetPassword(String token, String newPassword) {
        AccountTokenStore.TokenRecord record = validToken(token, AccountTokenStore.RESET);
        UserRecord user = inOffice(record.escritorioId(), () -> tx.execute(status ->
                users.findById(record.escritorioId(), record.usuarioId()))).filter(UserRecord::active)
                .orElseThrow(AccountService::invalidLink);
        PasswordPolicy.check(newPassword, user.email()).ifPresent(message -> {
            throw new WeakPasswordException(message); // antes de gastar o token: dá para tentar de novo com outra senha
        });
        String hash = hasher.hash(newPassword);
        Instant now = clock.instant();
        inOffice(user.escritorioId(), () -> tx.execute(status -> {
            if (!tokens.markUsed(user.escritorioId(), record.id(), now)) {
                throw invalidLink();
            }
            users.updatePassword(user.escritorioId(), user.id(), hash);
            users.markEmailVerified(user.escritorioId(), user.id(), now);
            tokens.closeOpen(user.escritorioId(), user.id(), AccountTokenStore.RESET, now);
            return null;
        }));
        sessions.revokeAllExcept(user.id(), null);
        mailer.sendPasswordChanged(user.email(), user.nome());
    }

    // ------------------------------------------------------------------------------ trocar a senha

    void changePassword(AuthenticatedUser principal, String currentPassword, String newPassword, String currentSessionId) {
        auth.requirePassword(principal, currentPassword); // conta nos bloqueios, como as outras confirmacoes de senha
        PasswordPolicy.check(newPassword, principal.email()).ifPresent(message -> {
            throw new WeakPasswordException(message);
        });
        if (newPassword.equals(currentPassword)) {
            throw new WeakPasswordException("A senha nova precisa ser diferente da atual.");
        }
        String hash = hasher.hash(newPassword);
        inOffice(principal.escritorioId(), () -> tx.execute(status -> {
            users.updatePassword(principal.escritorioId(), principal.userId(), hash);
            return null;
        }));
        sessions.revokeAllExcept(principal.userId(), currentSessionId);
        mailer.sendPasswordChanged(principal.email(), principal.nome());
    }

    // ---------------------------------------------------------------------------- confirmar o e-mail

    /** Emite e envia o link de confirmacao. Usado no cadastro e no "reenviar". */
    void sendVerification(UUID officeId, UUID userId, String email, String name) {
        Instant now = clock.instant();
        String token = Tokens.newToken();
        inOffice(officeId, () -> tx.execute(status -> {
            tokens.closeOpen(officeId, userId, AccountTokenStore.VERIFY, now);
            tokens.insert(officeId, userId, AccountTokenStore.VERIFY, Tokens.hash(token), now, now.plus(VERIFY_VALIDITY));
            return null;
        }));
        mailer.sendEmailVerification(email, name, token);
    }

    /** "Reenviar e-mail de confirmacao": no maximo um por minuto. Falso quando o e-mail ja estava confirmado. */
    boolean resendVerification(AuthenticatedUser principal) {
        Instant now = clock.instant();
        boolean verified = inOffice(principal.escritorioId(), () -> tx.execute(status ->
                users.emailVerified(principal.escritorioId(), principal.userId())));
        if (verified) {
            return false;
        }
        Instant last = inOffice(principal.escritorioId(), () -> tx.execute(status ->
                tokens.lastCreatedAt(principal.escritorioId(), principal.userId(), AccountTokenStore.VERIFY)));
        if (last != null && last.isAfter(now.minus(MIN_GAP))) {
            throw ApiException.tooManyRequests("Aguarde um minuto para pedir outro e-mail.",
                    Math.max(1, Duration.between(now, last.plus(MIN_GAP)).toSeconds()));
        }
        sendVerification(principal.escritorioId(), principal.userId(), principal.email(), principal.nome());
        return true;
    }

    void verifyEmail(String token) {
        AccountTokenStore.TokenRecord record = validToken(token, AccountTokenStore.VERIFY);
        Instant now = clock.instant();
        inOffice(record.escritorioId(), () -> tx.execute(status -> {
            if (!tokens.markUsed(record.escritorioId(), record.id(), now)) {
                throw invalidLink();
            }
            users.markEmailVerified(record.escritorioId(), record.usuarioId(), now);
            return null;
        }));
    }

    // ------------------------------------------------------------------------------- perfil e troca de e-mail

    record Profile(String nome, String email, boolean emailVerificado, String papel, String novoEmail) {
    }

    Profile profile(AuthenticatedUser principal) {
        UserRecord user = inOffice(principal.escritorioId(), () -> tx.execute(status ->
                users.findById(principal.escritorioId(), principal.userId()))).orElseThrow(InvalidCredentialsException::new);
        return new Profile(user.nome(), user.email(), user.emailVerified(), user.papel().name(), null);
    }

    AuthenticatedUser updateName(AuthenticatedUser principal, String name) {
        String trimmed = name.trim();
        inOffice(principal.escritorioId(), () -> tx.execute(status -> {
            users.updateName(principal.escritorioId(), principal.userId(), trimmed);
            return null;
        }));
        return new AuthenticatedUser(principal.userId(), principal.escritorioId(), trimmed, principal.email(), principal.papel());
    }

    /** Pede a troca: o link vai para o endereco NOVO e o atual recebe um aviso. Exige a senha. */
    void requestEmailChange(AuthenticatedUser principal, String newEmail, String password) {
        String normalized = newEmail.trim().toLowerCase(Locale.ROOT);
        auth.requirePassword(principal, password);
        if (normalized.equalsIgnoreCase(principal.email())) {
            throw ApiException.conflict("EMAIL_IGUAL", "Este já é o e-mail da sua conta.");
        }
        boolean taken = inScope(TenantContext.Scope.ofLogin(normalized), () -> tx.execute(status ->
                users.findByEmail(normalized).isPresent()));
        if (taken) {
            throw new EmailAlreadyRegisteredException();
        }
        Instant now = clock.instant();
        Instant last = inOffice(principal.escritorioId(), () -> tx.execute(status ->
                tokens.lastCreatedAt(principal.escritorioId(), principal.userId(), AccountTokenStore.CHANGE_EMAIL)));
        if (last != null && last.isAfter(now.minus(MIN_GAP))) {
            throw ApiException.tooManyRequests("Aguarde um minuto para pedir outra troca.",
                    Math.max(1, Duration.between(now, last.plus(MIN_GAP)).toSeconds()));
        }
        String token = Tokens.newToken();
        inOffice(principal.escritorioId(), () -> tx.execute(status -> {
            tokens.closeOpen(principal.escritorioId(), principal.userId(), AccountTokenStore.CHANGE_EMAIL, now);
            tokens.insert(principal.escritorioId(), principal.userId(), AccountTokenStore.CHANGE_EMAIL, Tokens.hash(token), now,
                    now.plus(VERIFY_VALIDITY), normalized);
            return null;
        }));
        mailer.sendEmailChange(normalized, principal.nome(), token);
        mailer.sendEmailChangeNotice(principal.email(), principal.nome(), normalized);
    }

    /** Abriu o link do endereco novo: a conta passa a usar o endereco novo, ja confirmado, e todas as sessoes caem. */
    void confirmEmailChange(String token) {
        AccountTokenStore.TokenRecord record = validToken(token, AccountTokenStore.CHANGE_EMAIL);
        if (record.novoEmail() == null) {
            throw invalidLink();
        }
        Instant now = clock.instant();
        UserRecord user = inOffice(record.escritorioId(), () -> tx.execute(status ->
                users.findById(record.escritorioId(), record.usuarioId()))).filter(UserRecord::active)
                .orElseThrow(AccountService::invalidLink);
        try {
            inOffice(record.escritorioId(), () -> tx.execute(status -> {
                if (!tokens.markUsed(record.escritorioId(), record.id(), now)) {
                    throw invalidLink();
                }
                users.updateEmail(record.escritorioId(), record.usuarioId(), record.novoEmail(), now);
                tokens.closeOpen(record.escritorioId(), record.usuarioId(), AccountTokenStore.CHANGE_EMAIL, now);
                return null;
            }));
        } catch (org.springframework.dao.DuplicateKeyException e) {
            throw new EmailAlreadyRegisteredException(); // alguem cadastrou este endereco enquanto o link esperava
        }
        sessions.revokeAllExcept(user.id(), null);
        mailer.sendEmailChanged(user.email(), user.nome(), record.novoEmail());
    }

    boolean isEmailVerified(AuthenticatedUser principal) {
        return inOffice(principal.escritorioId(), () -> tx.execute(status ->
                users.emailVerified(principal.escritorioId(), principal.userId())));
    }

    // ----------------------------------------------------------------------------------------- apoio

    private AccountTokenStore.TokenRecord validToken(String token, String type) {
        if (!Tokens.plausible(token)) {
            throw invalidLink();
        }
        Instant now = clock.instant();
        String hash = Tokens.hash(token);
        return inScope(TenantContext.Scope.ofLookup(hash), () -> tx.execute(status -> tokens.findByHash(hash)))
                .filter(record -> record.tipo().equals(type) && record.validAt(now))
                .orElseThrow(AccountService::invalidLink);
    }

    private static ApiException invalidLink() {
        return ApiException.notFound("LINK_INVALIDO", "Este link é inválido ou já expirou. Peça um novo.");
    }

    private <T> T inOffice(UUID officeId, Supplier<T> action) {
        return inScope(TenantContext.Scope.ofEscritorio(officeId), action);
    }

    private <T> T inScope(TenantContext.Scope scope, Supplier<T> action) {
        return TenantContext.callWith(scope, action);
    }
}
