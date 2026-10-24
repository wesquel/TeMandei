package br.com.temandei.identity.internal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.OptionalLong;
import java.util.UUID;
import java.util.function.Supplier;

import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.identity.FounderCodes;
import br.com.temandei.identity.Papel;
import br.com.temandei.shared.tenant.TenantContext;
import br.com.temandei.shared.web.ApiException;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Cadastro, login e 2FA. Esta classe NAO e transacional: cada bloco abre sua propria transacao
 * depois de definir o contexto do tenant (o contexto nao pode mudar dentro de uma transacao).
 * Erros sao lancados fora da transacao, para nao desfazer o registro de tentativas falhas.
 */
@Service
class AuthService {

    private final UserStore store;
    private final PasswordHasher hasher;
    private final SecretCipher cipher;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final IdentityProperties properties;
    private final org.springframework.context.ApplicationEventPublisher events;
    private final ObjectProvider<FounderCodes> founders;
    private final SignupPolicy signup;

    AuthService(UserStore store, PasswordHasher hasher, SecretCipher cipher, PlatformTransactionManager txManager,
                Clock clock, IdentityProperties properties, org.springframework.context.ApplicationEventPublisher events,
                ObjectProvider<FounderCodes> founders, SignupPolicy signup) {
        this.events = events;
        this.founders = founders;
        this.signup = signup;
        this.store = store;
        this.hasher = hasher;
        this.cipher = cipher;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
        this.properties = properties;
    }

    record Outcome(AuthenticatedUser user, AuthStage stage) {
    }

    record TwoFactorSetup(String secret, String otpauthUri) {
    }

    record TwoFactorConfirmation(List<String> recoveryCodes) {
    }

    record TwoFactorStatus(boolean active, int recoveryCodesLeft) {
    }

    // ---------------------------------------------------------------- cadastro

    /**
     * @param founderCode codigo de fundador: se vier, precisa ser valido e estar livre, senao o cadastro nem comeca. Com o cadastro
     *                    fechado ({@link SignupPolicy}) ele e obrigatorio.
     */
    Outcome register(String officeName, String name, String email, String password, String founderCode) {
        String code = founderCode == null ? "" : founderCode.trim();
        if (code.isEmpty() && signup.requiresFounderCode()) {
            throw ApiException.forbidden("CADASTRO_FECHADO",
                    "Por enquanto o cadastro é só para quem recebeu um código de fundador. Quer entrar? Peça o seu pela lista de espera.");
        }
        if (!code.isEmpty()) {
            FounderCodes policy = founders.getIfAvailable();
            if (policy == null) {
                throw ApiException.badRequest("CODIGO_FUNDADOR_INVALIDO", "Este código de fundador não é válido ou já foi usado.");
            }
            policy.check(code);
        }
        String normalizedEmail = normalize(email);
        PasswordPolicy.check(password, normalizedEmail).ifPresent(message -> {
            throw new WeakPasswordException(message);
        });
        String hash = hasher.hash(password);
        UUID officeId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        try {
            // Enxerga so a linha com este e-mail (para detectar duplicidade) e grava no escritorio novo.
            Outcome outcome = inScope(new TenantContext.Scope(officeId, normalizedEmail), () -> tx.execute(status -> {
                if (store.findByEmail(normalizedEmail).isPresent()) {
                    throw new EmailAlreadyRegisteredException();
                }
                store.insertEscritorio(officeId, officeName.trim());
                store.insertUsuario(userId, officeId, name.trim(), normalizedEmail, hash, Papel.ADMIN);
                return new Outcome(new AuthenticatedUser(userId, officeId, name.trim(), normalizedEmail, Papel.ADMIN),
                        AuthStage.FULL);
            }));
            events.publishEvent(new br.com.temandei.identity.OfficeEvents.OfficeCreated(officeId, code.isEmpty() ? null : code)); // a cobranca abre o trial
            return outcome;
        } catch (DuplicateKeyException e) {
            throw new EmailAlreadyRegisteredException();
        }
    }

    // ------------------------------------------------------------------- login

    Outcome login(String email, String password) {
        String normalizedEmail = normalize(email);
        UserRecord user = inScope(TenantContext.Scope.ofLogin(normalizedEmail),
                () -> tx.execute(status -> store.findByEmail(normalizedEmail))).orElse(null);
        if (user == null) {
            hasher.burn(password);
            throw new InvalidCredentialsException();
        }
        Instant now = clock.instant();
        if (user.lockedAt(now)) {
            throw new AccountLockedException(Duration.between(now, user.bloqueadoAte()));
        }
        if (!hasher.matches(password, user.senhaHash())) {
            throw failedAttempt(user, now, new InvalidCredentialsException());
        }

        if (!user.active()) {
            throw new AccountDisabledException(); // so depois de acertar a senha: quem erra nao descobre que a conta existe
        }
        // O 2FA e opcional (ADR 0012): so quem ativou passa pela etapa do codigo.
        AuthStage stage = user.totpConfirmado() ? AuthStage.MFA_REQUIRED : AuthStage.FULL;
        // Com 2FA, o contador de falhas so zera quando o codigo tambem estiver correto.
        if (stage != AuthStage.MFA_REQUIRED) {
            inOffice(user.escritorioId(), () -> tx.execute(status -> {
                store.registerSuccess(user.escritorioId(), user.id(), now);
                return null;
            }));
        }
        return new Outcome(user.toPrincipal(), stage);
    }

    // --------------------------------------------------------------------- 2FA

    /** Valida o codigo do aplicativo autenticador ou um codigo de recuperacao e conclui o login. */
    void verifyTwoFactor(AuthenticatedUser principal, String code) {
        Instant now = clock.instant();
        UserRecord user = loadUser(principal);
        if (user.lockedAt(now)) {
            throw new AccountLockedException(Duration.between(now, user.bloqueadoAte()));
        }
        if (!user.totpConfirmado()) {
            throw new TwoFactorStateException("DOIS_FATORES_NAO_ATIVO", "A verificação em duas etapas não está ativa.");
        }
        boolean ok = checkSecondFactor(user, code, now);
        if (!ok) {
            throw failedAttempt(user, now, new InvalidCodeException());
        }
        inOffice(user.escritorioId(), () -> tx.execute(status -> {
            store.registerSuccess(user.escritorioId(), user.id(), now);
            return null;
        }));
    }

    /** Estado do 2FA da conta, para a tela de Seguranca. */
    TwoFactorStatus twoFactorStatus(AuthenticatedUser principal) {
        UserRecord user = loadUser(principal);
        int remaining = user.totpConfirmado()
                ? inOffice(user.escritorioId(), () -> tx.execute(status ->
                        store.countUnusedRecoveryCodes(user.escritorioId(), user.id())))
                : 0;
        return new TwoFactorStatus(user.totpConfirmado(), remaining);
    }

    /**
     * Desativa o 2FA. Exige a senha E um segundo fator valido (codigo do aplicativo ou de recuperacao),
     * para que uma sessao esquecida aberta nao consiga enfraquecer a conta.
     */
    /** Confirma a senha de quem esta logado antes de uma acao grave (por exemplo, cancelar o escritorio). Conta nos bloqueios. */
    void requirePassword(AuthenticatedUser principal, String password) {
        Instant now = clock.instant();
        UserRecord user = loadUser(principal);
        if (user.lockedAt(now)) {
            throw new AccountLockedException(Duration.between(now, user.bloqueadoAte()));
        }
        if (!hasher.matches(password, user.senhaHash())) {
            throw failedAttempt(user, now, new IncorrectPasswordException());
        }
    }

    void disableTwoFactor(AuthenticatedUser principal, String password, String code) {
        Instant now = clock.instant();
        UserRecord user = loadUser(principal);
        if (!user.totpConfirmado()) {
            throw new TwoFactorStateException("DOIS_FATORES_NAO_ATIVO", "A verificação em duas etapas não está ativa.");
        }
        if (user.lockedAt(now)) {
            throw new AccountLockedException(Duration.between(now, user.bloqueadoAte()));
        }
        if (!hasher.matches(password, user.senhaHash())) {
            throw failedAttempt(user, now, new IncorrectPasswordException());
        }
        if (!checkSecondFactor(user, code, now)) {
            throw failedAttempt(user, now, new InvalidCodeException());
        }
        inOffice(user.escritorioId(), () -> tx.execute(status -> {
            store.disableTotp(user.escritorioId(), user.id());
            store.registerSuccess(user.escritorioId(), user.id(), now);
            return null;
        }));
    }

    TwoFactorSetup beginTwoFactorSetup(AuthenticatedUser principal) {
        UserRecord user = loadUser(principal);
        if (user.totpConfirmado()) {
            throw new TwoFactorStateException("DOIS_FATORES_JA_ATIVO",
                    "A verificação em duas etapas já está ativa nesta conta.");
        }
        // Enquanto nao for confirmado, o segredo e estavel: recarregar a tela nao invalida o QR ja lido.
        if (user.segredo2fa() != null) {
            String existing = Base32.encode(cipher.decrypt(user.segredo2fa()));
            return new TwoFactorSetup(existing, Totp.otpauthUri(properties.totpIssuer(), user.email(), existing));
        }
        String secret = Totp.newSecret();
        String encrypted = cipher.encrypt(Base32.decode(secret));
        inOffice(user.escritorioId(), () -> tx.execute(status -> {
            store.saveUnconfirmedTotpSecret(user.escritorioId(), user.id(), encrypted);
            return null;
        }));
        return new TwoFactorSetup(secret, Totp.otpauthUri(properties.totpIssuer(), user.email(), secret));
    }

    TwoFactorConfirmation confirmTwoFactor(AuthenticatedUser principal, String code) {
        Instant now = clock.instant();
        UserRecord user = loadUser(principal);
        if (user.totpConfirmado()) {
            throw new TwoFactorStateException("DOIS_FATORES_JA_ATIVO",
                    "A verificação em duas etapas já está ativa nesta conta.");
        }
        if (user.segredo2fa() == null) {
            throw new TwoFactorStateException("DOIS_FATORES_SEM_CONFIGURACAO",
                    "Gere o código QR antes de confirmar.");
        }
        if (user.lockedAt(now)) {
            throw new AccountLockedException(Duration.between(now, user.bloqueadoAte()));
        }
        OptionalLong step = Totp.verify(cipher.decrypt(user.segredo2fa()), code.trim(), now, user.ultimoPassoTotp());
        if (step.isEmpty()) {
            throw failedAttempt(user, now, new InvalidCodeException());
        }
        List<String> codes = RecoveryCodes.generate();
        List<String> hashes = codes.stream().map(RecoveryCodes::hash).toList();
        inOffice(user.escritorioId(), () -> tx.execute(status -> {
            store.confirmTotp(user.escritorioId(), user.id(), step.getAsLong());
            store.replaceRecoveryCodes(user.escritorioId(), user.id(), hashes);
            store.registerSuccess(user.escritorioId(), user.id(), now);
            return null;
        }));
        return new TwoFactorConfirmation(codes);
    }

    // ----------------------------------------------------------------- apoio

    /** Confere o codigo do aplicativo (6 digitos) ou um codigo de recuperacao; ja registra o uso. */
    private boolean checkSecondFactor(UserRecord user, String code, Instant now) {
        String trimmed = code.trim();
        boolean ok;
        if (trimmed.matches("\\d{6}")) {
            OptionalLong step = Totp.verify(cipher.decrypt(user.segredo2fa()), trimmed, now, user.ultimoPassoTotp());
            ok = step.isPresent();
            if (ok) {
                inOffice(user.escritorioId(), () -> tx.execute(status -> {
                    store.saveLastTotpStep(user.escritorioId(), user.id(), step.getAsLong());
                    return null;
                }));
            }
        } else if (RecoveryCodes.looksLikeRecoveryCode(trimmed)) {
            ok = inOffice(user.escritorioId(), () -> tx.execute(status ->
                    store.consumeRecoveryCode(user.escritorioId(), user.id(), RecoveryCodes.hash(trimmed))));
        } else {
            ok = false;
        }
        return ok;
    }

    private UserRecord loadUser(AuthenticatedUser principal) {
        return inOffice(principal.escritorioId(), () -> tx.execute(status ->
                store.findById(principal.escritorioId(), principal.userId())))
                .orElseThrow(InvalidCredentialsException::new);
    }

    /** Registra a falha (com bloqueio progressivo) e devolve a excecao a lancar. */
    private AuthException failedAttempt(UserRecord user, Instant now, AuthException invalid) {
        int attempts = user.tentativasFalhas() + 1;
        Instant lockedUntil = null;
        if (attempts >= properties.lockoutThreshold()) {
            long exponent = Math.min(attempts - properties.lockoutThreshold(), 20);
            Duration lock = Duration.ofMinutes(1).multipliedBy(1L << exponent);
            if (lock.compareTo(properties.lockoutMax()) > 0) {
                lock = properties.lockoutMax();
            }
            lockedUntil = now.plus(lock);
        }
        Instant until = lockedUntil;
        inOffice(user.escritorioId(), () -> tx.execute(status -> {
            store.registerFailure(user.escritorioId(), user.id(), attempts, until);
            return null;
        }));
        return until == null ? invalid : new AccountLockedException(Duration.between(now, until));
    }

    private <T> T inOffice(UUID officeId, Supplier<T> action) {
        return inScope(TenantContext.Scope.ofEscritorio(officeId), action);
    }

    private <T> T inScope(TenantContext.Scope scope, Supplier<T> action) {
        return TenantContext.callWith(scope, action);
    }

    private static String normalize(String email) {
        return email.trim().toLowerCase(Locale.ROOT);
    }
}
