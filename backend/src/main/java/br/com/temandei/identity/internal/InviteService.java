package br.com.temandei.identity.internal;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import br.com.temandei.identity.AuthenticatedUser;
import br.com.temandei.identity.Papel;
import br.com.temandei.notifications.EmailSender;
import br.com.temandei.shared.config.PublicUrls;
import br.com.temandei.shared.tenant.TenantContext;
import br.com.temandei.shared.web.ApiException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.MessageSource;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.mail.MailException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Convite de usuarios para o escritorio. O token (32 bytes aleatorios) vai so no link enviado por e-mail;
 * no banco fica apenas o SHA-256. Cada convite vale 7 dias e so pode ser aceito uma vez.
 * O 2FA e opcional (ADR 0012), entao o aceite so define nome e senha; o convidado ativa o 2FA depois, se quiser.
 */
@Service
class InviteService {

    private static final Logger LOG = LoggerFactory.getLogger(InviteService.class);
    private static final Duration VALIDITY = Duration.ofDays(7);
    private static final Locale PT_BR = Locale.forLanguageTag("pt-BR");
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy")
            .withZone(ZoneId.of("America/Sao_Paulo"));
    private static final SecureRandom RANDOM = new SecureRandom();

    private final InviteStore invites;
    private final UserStore users;
    private final PasswordHasher hasher;
    private final EmailSender emailSender;
    private final MessageSource messages;
    private final PublicUrls urls;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final org.springframework.beans.factory.ObjectProvider<br.com.temandei.identity.InvitePolicy> policy;

    InviteService(InviteStore invites, UserStore users, PasswordHasher hasher, EmailSender emailSender,
                  MessageSource messages, PublicUrls urls, PlatformTransactionManager txManager, Clock clock,
                  org.springframework.beans.factory.ObjectProvider<br.com.temandei.identity.InvitePolicy> policy) {
        this.policy = policy;
        this.invites = invites;
        this.users = users;
        this.hasher = hasher;
        this.emailSender = emailSender;
        this.messages = messages;
        this.urls = urls;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
    }

    record Created(UUID id, String email, Papel papel, Instant expiraEm, String link, boolean emailEnviado) {
    }

    record Directory(List<UserStore.UserSummary> users, List<InviteStore.PendingInvite> invites) {
    }

    record Info(String escritorioNome, String email, Papel papel) {
    }

    // -------------------------------------------------------------- administrador

    Directory directory(AuthenticatedUser admin) {
        Instant now = clock.instant();
        return inOffice(admin.escritorioId(), () -> tx.execute(status -> new Directory(
                users.listByOffice(admin.escritorioId()), invites.listPending(admin.escritorioId(), now))));
    }

    Created invite(AuthenticatedUser admin, String email, Papel papel) {
        // o plano limita os usuarios (inclusive convites pendentes); sem modulo de cobranca, nao ha o que perguntar
        policy.ifAvailable(p -> TenantContext.runAs(br.com.temandei.shared.tenant.EscritorioId.of(admin.escritorioId()),
                () -> tx.executeWithoutResult(status -> p.checkCanInvite(br.com.temandei.shared.tenant.EscritorioId.of(admin.escritorioId()),
                        email.trim().toLowerCase(Locale.ROOT)))));
        String normalized = email.trim().toLowerCase(Locale.ROOT);
        Instant now = clock.instant();
        Instant expiresAt = now.plus(VALIDITY);
        String token = newToken();
        UUID id = UUID.randomUUID();

        // Enxerga o escritorio do administrador e a linha com este e-mail (qualquer escritorio), para recusar
        // quem ja tem conta.
        String officeName = TenantContext.callWith(new TenantContext.Scope(admin.escritorioId(), normalized),
                () -> tx.execute(status -> {
                    if (users.findByEmail(normalized).isPresent()) {
                        throw new EmailAlreadyRegisteredException();
                    }
                    invites.revokePendingByEmail(admin.escritorioId(), normalized, now);
                    invites.insert(id, admin.escritorioId(), normalized, papel, hash(token), expiresAt, admin.userId());
                    return invites.officeName(admin.escritorioId()).orElse("");
                }));

        String link = urls.inviteLink(token);
        boolean sent = sendEmail(admin, normalized, papel, officeName, expiresAt, link);
        return new Created(id, normalized, papel, expiresAt, link, sent);
    }

    void revoke(AuthenticatedUser admin, UUID inviteId) {
        boolean revoked = inOffice(admin.escritorioId(), () -> tx.execute(status ->
                invites.revoke(admin.escritorioId(), inviteId, clock.instant())));
        if (!revoked) {
            throw ApiException.notFound("CONVITE_NAO_ENCONTRADO", "Convite não encontrado.");
        }
    }

    // ------------------------------------------------------------------- convidado

    Info describe(String token) {
        InviteStore.InviteRecord invite = pendingInvite(token);
        String officeName = inOffice(invite.escritorioId(), () -> tx.execute(status ->
                invites.officeName(invite.escritorioId()).orElse("")));
        return new Info(officeName, invite.email(), invite.papel());
    }

    AuthService.Outcome accept(String token, String name, String password) {
        InviteStore.InviteRecord invite = pendingInvite(token);
        PasswordPolicy.check(password, invite.email()).ifPresent(message -> {
            throw new WeakPasswordException(message);
        });
        String passwordHash = hasher.hash(password);
        UUID userId = UUID.randomUUID();
        Instant now = clock.instant();
        try {
            inOffice(invite.escritorioId(), () -> tx.execute(status -> {
                if (!invites.markAccepted(invite.escritorioId(), invite.id(), now)) {
                    throw invalidInvite();
                }
                users.insertUsuario(userId, invite.escritorioId(), name.trim(), invite.email(), passwordHash,
                        invite.papel());
                users.markEmailVerified(invite.escritorioId(), userId, now); // o convite chegou por esse e-mail
                return null;
            }));
        } catch (DuplicateKeyException e) {
            throw new EmailAlreadyRegisteredException();
        }
        return new AuthService.Outcome(
                new AuthenticatedUser(userId, invite.escritorioId(), name.trim(), invite.email(), invite.papel()),
                AuthStage.FULL);
    }

    // ----------------------------------------------------------------------- apoio

    private InviteStore.InviteRecord pendingInvite(String token) {
        if (token == null || token.length() < 20 || token.length() > 100) {
            throw invalidInvite();
        }
        Instant now = clock.instant();
        return TenantContext.callWith(TenantContext.Scope.ofLookup(hash(token)),
                        () -> tx.execute(status -> invites.findByHash(hash(token))))
                .filter(invite -> invite.pendingAt(now))
                .orElseThrow(InviteService::invalidInvite);
    }

    private boolean sendEmail(AuthenticatedUser admin, String to, Papel papel, String officeName, Instant expiresAt,
                              String link) {
        try {
            String role = messages.getMessage("email.papel." + papel.name(), null, PT_BR);
            String subject = messages.getMessage("email.convite.assunto", new Object[] {admin.nome()}, PT_BR);
            String body = messages.getMessage("email.convite.corpo",
                    new Object[] {admin.nome(), role, officeName, DATE.format(expiresAt), link}, PT_BR);
            emailSender.send(new EmailSender.EmailMessage(to, subject, body, null, null));
            return true;
        } catch (MailException e) {
            // O convite existe e o link volta na resposta; o administrador pode reenviar.
            // So a classe do erro: a mensagem do SMTP costuma trazer o endereco do destinatario, que e dado pessoal.
            LOG.warn("Nao foi possivel enviar o e-mail de convite: {}", e.getClass().getSimpleName());
            return false;
        }
    }

    private static ApiException invalidInvite() {
        return ApiException.notFound("CONVITE_INVALIDO", "Convite inválido ou expirado.");
    }

    private <T> T inOffice(UUID officeId, java.util.function.Supplier<T> action) {
        return TenantContext.callWith(TenantContext.Scope.ofEscritorio(officeId), action);
    }

    private static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
