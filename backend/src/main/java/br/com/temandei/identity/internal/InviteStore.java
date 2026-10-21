package br.com.temandei.identity.internal;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import br.com.temandei.identity.Papel;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Acesso a tabela {@code convite}. O isolamento vem do RLS; ver TenantAwareTransactionManager. */
@Repository
class InviteStore {

    record InviteRecord(UUID id, UUID escritorioId, String email, Papel papel, Instant expiraEm, Instant aceitoEm,
                        Instant revogadoEm) {

        boolean pendingAt(Instant now) {
            return aceitoEm == null && revogadoEm == null && expiraEm.isAfter(now);
        }
    }

    record PendingInvite(UUID id, String email, Papel papel, Instant expiraEm, Instant criadoEm) {
    }

    private final JdbcClient jdbc;

    InviteStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    void insert(UUID id, UUID officeId, String email, Papel papel, String tokenHash, Instant expiresAt, UUID createdBy) {
        jdbc.sql("""
                        insert into convite (id, escritorio_id, email, papel, token_hash, expira_em, criado_por)
                        values (:id, :e, :email, :papel, :hash, :expira, :por)""")
                .param("id", id).param("e", officeId).param("email", email).param("papel", papel.name())
                .param("hash", tokenHash).param("expira", odt(expiresAt)).param("por", createdBy)
                .update();
    }

    /** Reenviar um convite invalida o anterior para o mesmo e-mail. */
    void revokePendingByEmail(UUID officeId, String email, Instant now) {
        jdbc.sql("""
                        update convite set revogado_em = :agora
                        where escritorio_id = :e and lower(email) = :email and aceito_em is null and revogado_em is null""")
                .param("agora", odt(now)).param("e", officeId).param("email", email)
                .update();
    }

    /** Exige o escopo de busca por hash (Scope.ofLookup) ou o do proprio escritorio. */
    Optional<InviteRecord> findByHash(String tokenHash) {
        return jdbc.sql("select * from convite where token_hash = :hash")
                .param("hash", tokenHash)
                .query((rs, rowNum) -> new InviteRecord(
                        rs.getObject("id", UUID.class), rs.getObject("escritorio_id", UUID.class),
                        rs.getString("email"), Papel.valueOf(rs.getString("papel")),
                        rs.getObject("expira_em", OffsetDateTime.class).toInstant(),
                        instant(rs.getObject("aceito_em", OffsetDateTime.class)),
                        instant(rs.getObject("revogado_em", OffsetDateTime.class))))
                .optional();
    }

    List<PendingInvite> listPending(UUID officeId, Instant now) {
        return jdbc.sql("""
                        select id, email, papel, expira_em, criado_em from convite
                        where escritorio_id = :e and aceito_em is null and revogado_em is null and expira_em > :agora
                        order by criado_em desc""")
                .param("e", officeId).param("agora", odt(now))
                .query((rs, rowNum) -> new PendingInvite(
                        rs.getObject("id", UUID.class), rs.getString("email"), Papel.valueOf(rs.getString("papel")),
                        rs.getObject("expira_em", OffsetDateTime.class).toInstant(),
                        rs.getObject("criado_em", OffsetDateTime.class).toInstant()))
                .list();
    }

    boolean revoke(UUID officeId, UUID id, Instant now) {
        return jdbc.sql("""
                        update convite set revogado_em = :agora
                        where id = :id and escritorio_id = :e and aceito_em is null and revogado_em is null""")
                .param("agora", odt(now)).param("id", id).param("e", officeId)
                .update() > 0;
    }

    /** Marca como aceito so se ainda estiver pendente: dois aceites simultaneos nao passam os dois. */
    boolean markAccepted(UUID officeId, UUID id, Instant now) {
        return jdbc.sql("""
                        update convite set aceito_em = :agora
                        where id = :id and escritorio_id = :e and aceito_em is null and revogado_em is null
                          and expira_em > :agora""")
                .param("agora", odt(now)).param("id", id).param("e", officeId)
                .update() > 0;
    }

    Optional<String> officeName(UUID officeId) {
        return jdbc.sql("select nome from escritorio where id = :id").param("id", officeId)
                .query(String.class).optional();
    }

    private static OffsetDateTime odt(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }

    private static Instant instant(OffsetDateTime value) {
        return value == null ? null : value.toInstant();
    }
}
