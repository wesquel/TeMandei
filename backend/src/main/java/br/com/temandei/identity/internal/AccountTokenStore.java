package br.com.temandei.identity.internal;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Acesso a {@code token_conta} (redefinicao de senha e confirmacao de e-mail). O isolamento vem do RLS. */
@Repository
class AccountTokenStore {

    static final String RESET = "REDEFINIR_SENHA";
    static final String VERIFY = "VERIFICAR_EMAIL";
    static final String CHANGE_EMAIL = "TROCAR_EMAIL";

    record TokenRecord(UUID id, UUID escritorioId, UUID usuarioId, String tipo, Instant expiraEm, Instant usadoEm,
                       String novoEmail) {

        boolean validAt(Instant now) {
            return usadoEm == null && expiraEm.isAfter(now);
        }
    }

    private final JdbcClient jdbc;

    AccountTokenStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    void insert(UUID officeId, UUID userId, String type, String tokenHash, Instant createdAt, Instant expiresAt) {
        insert(officeId, userId, type, tokenHash, createdAt, expiresAt, null);
    }

    void insert(UUID officeId, UUID userId, String type, String tokenHash, Instant createdAt, Instant expiresAt, String newEmail) {
        jdbc.sql("""
                        insert into token_conta (id, escritorio_id, usuario_id, tipo, token_hash, expira_em, criado_em, novo_email)
                        values (:id, :e, :u, :tipo, :hash, :expira, :criado, :novo)""")
                .param("id", UUID.randomUUID()).param("e", officeId).param("u", userId).param("tipo", type)
                .param("hash", tokenHash).param("expira", odt(expiresAt)).param("criado", odt(createdAt))
                .param("novo", newEmail, java.sql.Types.VARCHAR).update();
    }

    /** Exige o escopo de busca por hash ({@code Scope.ofLookup}) ou o do proprio escritorio. */
    Optional<TokenRecord> findByHash(String tokenHash) {
        return jdbc.sql("select * from token_conta where token_hash = :hash").param("hash", tokenHash)
                .query((rs, n) -> new TokenRecord(rs.getObject("id", UUID.class), rs.getObject("escritorio_id", UUID.class),
                        rs.getObject("usuario_id", UUID.class), rs.getString("tipo"),
                        rs.getObject("expira_em", OffsetDateTime.class).toInstant(),
                        instant(rs.getObject("usado_em", OffsetDateTime.class)), rs.getString("novo_email")))
                .optional();
    }

    /** Marca como usado so se ainda valia: dois usos ao mesmo tempo nao passam os dois. */
    boolean markUsed(UUID officeId, UUID id, Instant now) {
        return jdbc.sql("""
                        update token_conta set usado_em = :agora
                        where id = :id and escritorio_id = :e and usado_em is null and expira_em > :agora""")
                .param("agora", odt(now)).param("id", id).param("e", officeId).update() > 0;
    }

    /** Os pedidos anteriores ainda abertos deixam de valer quando um novo e emitido ou o token e usado. */
    void closeOpen(UUID officeId, UUID userId, String type, Instant now) {
        jdbc.sql("""
                        update token_conta set usado_em = :agora
                        where escritorio_id = :e and usuario_id = :u and tipo = :tipo and usado_em is null""")
                .param("agora", odt(now)).param("e", officeId).param("u", userId).param("tipo", type).update();
    }

    Instant lastCreatedAt(UUID officeId, UUID userId, String type) {
        return jdbc.sql("select max(criado_em) from token_conta where escritorio_id = :e and usuario_id = :u and tipo = :tipo")
                .param("e", officeId).param("u", userId).param("tipo", type)
                .query((rs, n) -> instant(rs.getObject(1, OffsetDateTime.class))).optional().orElse(null);
    }

    long countSince(UUID officeId, UUID userId, String type, Instant since) {
        return jdbc.sql("""
                        select count(*) from token_conta
                        where escritorio_id = :e and usuario_id = :u and tipo = :tipo and criado_em > :desde""")
                .param("e", officeId).param("u", userId).param("tipo", type).param("desde", odt(since))
                .query(Long.class).single();
    }

    private static OffsetDateTime odt(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }

    private static Instant instant(OffsetDateTime value) {
        return value == null ? null : value.toInstant();
    }
}
