package br.com.temandei.identity.internal;

import java.sql.Types;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import br.com.temandei.identity.Papel;

import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * Acesso as tabelas de identidade. O isolamento entre escritorios vem do RLS do banco: todas as
 * consultas rodam dentro de uma transacao com o contexto do tenant (ver TenantAwareTransactionManager).
 * Estas consultas tambem filtram por escritorio quando isso e natural, como segunda barreira.
 */
@Repository
class UserStore {

    private static final RowMapper<UserRecord> MAPPER = (rs, rowNum) -> new UserRecord(
            rs.getObject("id", UUID.class),
            rs.getObject("escritorio_id", UUID.class),
            rs.getString("nome"),
            rs.getString("email"),
            rs.getString("senha_hash"),
            Papel.valueOf(rs.getString("papel")),
            rs.getString("segredo_2fa"),
            rs.getBoolean("totp_confirmado"),
            (Long) rs.getObject("ultimo_passo_totp"),
            rs.getInt("tentativas_falhas"),
            toInstant(rs.getObject("bloqueado_ate", OffsetDateTime.class)),
            toInstant(rs.getObject("email_verificado_em", OffsetDateTime.class)),
            toInstant(rs.getObject("desativado_em", OffsetDateTime.class)));

    private final JdbcClient jdbc;

    UserStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Exige o contexto de login (e-mail) ou do escritorio, senao o RLS devolve vazio. */
    Optional<UserRecord> findByEmail(String email) {
        return jdbc.sql("select * from usuario where lower(email) = :email")
                .param("email", email.toLowerCase())
                .query(MAPPER).optional();
    }

    Optional<UserRecord> findById(UUID escritorioId, UUID userId) {
        return jdbc.sql("select * from usuario where id = :id and escritorio_id = :escritorio")
                .param("id", userId)
                .param("escritorio", escritorioId)
                .query(MAPPER).optional();
    }

    record UserSummary(UUID id, String nome, String email, Papel papel, boolean doisFatoresAtivo,
                       Instant ultimoAcesso, boolean ativo, boolean emailVerificado) {
    }

    List<UserSummary> listByOffice(UUID escritorioId) {
        return jdbc.sql("select * from usuario where escritorio_id = :e order by lower(nome)")
                .param("e", escritorioId)
                .query((rs, rowNum) -> new UserSummary(
                        rs.getObject("id", UUID.class), rs.getString("nome"), rs.getString("email"),
                        Papel.valueOf(rs.getString("papel")), rs.getBoolean("totp_confirmado"),
                        toInstant(rs.getObject("ultimo_acesso", OffsetDateTime.class)),
                        rs.getObject("desativado_em") == null, rs.getObject("email_verificado_em") != null))
                .list();
    }

    /** Nova senha: tambem destrava a conta (as tentativas erradas deixam de valer) e zera o contador. */
    void updatePassword(UUID escritorioId, UUID userId, String senhaHash) {
        jdbc.sql("""
                        update usuario set senha_hash = :hash, tentativas_falhas = 0, bloqueado_ate = null
                        where id = :id and escritorio_id = :escritorio""")
                .param("hash", senhaHash).param("id", userId).param("escritorio", escritorioId).update();
    }

    /** So grava se ainda nao estava confirmado. */
    void markEmailVerified(UUID escritorioId, UUID userId, Instant now) {
        jdbc.sql("""
                        update usuario set email_verificado_em = :agora
                        where id = :id and escritorio_id = :escritorio and email_verificado_em is null""")
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC))
                .param("id", userId).param("escritorio", escritorioId).update();
    }

    /** Desativa (quando {@code now} vem) ou reativa (nulo). Falso se o usuario nao e deste escritorio. */
    boolean setDeactivated(UUID escritorioId, UUID userId, Instant now) {
        return jdbc.sql("update usuario set desativado_em = :agora where id = :id and escritorio_id = :escritorio")
                .param("agora", now == null ? null : OffsetDateTime.ofInstant(now, ZoneOffset.UTC), Types.TIMESTAMP_WITH_TIMEZONE)
                .param("id", userId).param("escritorio", escritorioId).update() > 0;
    }

    void updateName(UUID escritorioId, UUID userId, String nome) {
        jdbc.sql("update usuario set nome = :nome where id = :id and escritorio_id = :escritorio")
                .param("nome", nome).param("id", userId).param("escritorio", escritorioId).update();
    }

    /** Muda o e-mail da conta (ja confirmado: quem abriu o link do endereco novo e dono dele). */
    void updateEmail(UUID escritorioId, UUID userId, String email, Instant now) {
        jdbc.sql("""
                        update usuario set email = :email, email_verificado_em = :agora
                        where id = :id and escritorio_id = :escritorio""")
                .param("email", email).param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC))
                .param("id", userId).param("escritorio", escritorioId).update();
    }

    /**
     * Quantos administradores ativos o escritorio tem, TRAVANDO as linhas deles ate o fim da transacao: dois administradores que se
     * desativam ao mesmo tempo (cada um ve "ainda ha outro") esperam um pelo outro e o segundo ja encontra um so, entao nunca sobra
     * escritorio sem administrador.
     */
    int countActiveAdmins(UUID escritorioId) {
        return jdbc.sql("select id from usuario where escritorio_id = :e and papel = 'ADMIN' and desativado_em is null for update")
                .param("e", escritorioId).query(UUID.class).list().size();
    }

    boolean emailVerified(UUID escritorioId, UUID userId) {
        return jdbc.sql("select email_verificado_em is not null from usuario where id = :id and escritorio_id = :e")
                .param("id", userId).param("e", escritorioId).query(Boolean.class).optional().orElse(false);
    }

    void insertEscritorio(UUID id, String nome) {
        jdbc.sql("insert into escritorio (id, nome) values (:id, :nome)")
                .param("id", id).param("nome", nome).update();
    }

    void insertUsuario(UUID id, UUID escritorioId, String nome, String email, String senhaHash, Papel papel) {
        jdbc.sql("""
                        insert into usuario (id, escritorio_id, nome, email, senha_hash, papel)
                        values (:id, :escritorio, :nome, :email, :senha, :papel)""")
                .param("id", id).param("escritorio", escritorioId).param("nome", nome)
                .param("email", email).param("senha", senhaHash).param("papel", papel.name())
                .update();
    }

    void registerFailure(UUID escritorioId, UUID userId, int attempts, Instant lockedUntil) {
        jdbc.sql("""
                        update usuario set tentativas_falhas = :tentativas, bloqueado_ate = :ate
                        where id = :id and escritorio_id = :escritorio""")
                .param("tentativas", attempts)
                .param("ate", lockedUntil == null ? null : OffsetDateTime.ofInstant(lockedUntil, ZoneOffset.UTC),
                        Types.TIMESTAMP_WITH_TIMEZONE)
                .param("id", userId).param("escritorio", escritorioId)
                .update();
    }

    void registerSuccess(UUID escritorioId, UUID userId, Instant now) {
        jdbc.sql("""
                        update usuario set tentativas_falhas = 0, bloqueado_ate = null, ultimo_acesso = :agora
                        where id = :id and escritorio_id = :escritorio""")
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC))
                .param("id", userId).param("escritorio", escritorioId)
                .update();
    }

    void saveUnconfirmedTotpSecret(UUID escritorioId, UUID userId, String encryptedSecret) {
        jdbc.sql("""
                        update usuario set segredo_2fa = :segredo, totp_confirmado = false, ultimo_passo_totp = null
                        where id = :id and escritorio_id = :escritorio""")
                .param("segredo", encryptedSecret)
                .param("id", userId).param("escritorio", escritorioId)
                .update();
    }

    void confirmTotp(UUID escritorioId, UUID userId, long step) {
        jdbc.sql("""
                        update usuario set totp_confirmado = true, ultimo_passo_totp = :passo
                        where id = :id and escritorio_id = :escritorio""")
                .param("passo", step)
                .param("id", userId).param("escritorio", escritorioId)
                .update();
    }

    /** Desativa o 2FA: apaga o segredo, o passo usado e todos os codigos de recuperacao. */
    void disableTotp(UUID escritorioId, UUID userId) {
        jdbc.sql("""
                        update usuario set segredo_2fa = null, totp_confirmado = false, ultimo_passo_totp = null
                        where id = :id and escritorio_id = :escritorio""")
                .param("id", userId).param("escritorio", escritorioId)
                .update();
        jdbc.sql("delete from codigo_recuperacao where usuario_id = :u and escritorio_id = :e")
                .param("u", userId).param("e", escritorioId).update();
    }

    int countUnusedRecoveryCodes(UUID escritorioId, UUID userId) {
        return jdbc.sql("""
                        select count(*) from codigo_recuperacao
                        where usuario_id = :u and escritorio_id = :e and usado_em is null""")
                .param("u", userId).param("e", escritorioId)
                .query(Integer.class).single();
    }

    void saveLastTotpStep(UUID escritorioId, UUID userId, long step) {
        jdbc.sql("update usuario set ultimo_passo_totp = :passo where id = :id and escritorio_id = :escritorio")
                .param("passo", step)
                .param("id", userId).param("escritorio", escritorioId)
                .update();
    }

    void replaceRecoveryCodes(UUID escritorioId, UUID userId, List<String> hashes) {
        jdbc.sql("delete from codigo_recuperacao where usuario_id = :u and escritorio_id = :e")
                .param("u", userId).param("e", escritorioId).update();
        for (String hash : hashes) {
            jdbc.sql("""
                            insert into codigo_recuperacao (id, usuario_id, escritorio_id, codigo_hash)
                            values (:id, :u, :e, :h)""")
                    .param("id", UUID.randomUUID()).param("u", userId).param("e", escritorioId).param("h", hash)
                    .update();
        }
    }

    /** @return true se havia um codigo valido (ainda nao usado), que agora foi consumido */
    boolean consumeRecoveryCode(UUID escritorioId, UUID userId, String hash) {
        return jdbc.sql("""
                        update codigo_recuperacao set usado_em = now()
                        where usuario_id = :u and escritorio_id = :e and codigo_hash = :h and usado_em is null""")
                .param("u", userId).param("e", escritorioId).param("h", hash)
                .update() > 0;
    }

    private static Instant toInstant(OffsetDateTime value) {
        return value == null ? null : value.toInstant();
    }
}
