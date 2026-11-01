package br.com.temandei.requests.internal;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import br.com.temandei.shared.tenant.SystemJdbc;
import br.com.temandei.shared.tenant.SystemScope;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/**
 * Retencao dos arquivos e exclusao total de escritorios cancelados. Como em {@link ReminderStore}: o que roda por escritorio usa o
 * RLS; so os metodos {@link SystemScope} atravessam escritorios (e a exclusao total, que usa a funcao do banco).
 */
@Repository
class RetentionStore {

    /** Solicitacao com arquivos a avisar ou a apagar. */
    record Due(UUID id, String titulo, String clienteNome, Instant apagarEm, UUID criadoPor) {
    }

    /** Arquivo guardado no armazenamento. */
    record Stored(UUID id, String chave) {
    }

    private final JdbcClient jdbc;
    private final ObjectProvider<SystemJdbc> system;

    RetentionStore(JdbcClient jdbc, ObjectProvider<SystemJdbc> system) {
        this.jdbc = jdbc;
        this.system = system;
    }

    private static Due due(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new Due(rs.getObject("id", UUID.class), rs.getString("titulo"), rs.getString("cliente_nome"),
                rs.getObject("apagar_em", OffsetDateTime.class).toInstant(), rs.getObject("criado_por", UUID.class));
    }

    // ----------------------------------------------------------------------------- data de exclusao

    /** Conclusao ou encerramento (ou o prazo, enquanto nao acaba) mais os dias de retencao do escritorio. Zera o aviso de 7 dias. */
    void applyRetention(UUID office, UUID requestId) {
        jdbc.sql("""
                        update solicitacao s
                        set apagar_em = coalesce(s.concluida_em, s.encerrada_em, s.prazo::timestamptz) + e.dias_retencao * interval '1 day',
                            aviso_retencao_em = null
                        from escritorio e
                        where e.id = s.escritorio_id and s.id = :s and s.escritorio_id = :e and s.arquivos_apagados_em is null""")
                .param("s", requestId).param("e", office).update();
    }

    /** Depois de mudar os dias de retencao nas configuracoes. */
    void applyRetentionToAll(UUID office) {
        jdbc.sql("""
                        update solicitacao s
                        set apagar_em = coalesce(s.concluida_em, s.encerrada_em, s.prazo::timestamptz) + e.dias_retencao * interval '1 day',
                            aviso_retencao_em = null
                        from escritorio e
                        where e.id = s.escritorio_id and s.escritorio_id = :e and s.arquivos_apagados_em is null""")
                .param("e", office).update();
    }

    record Lifecycle(Instant concluidaEm, Instant apagarEm, Instant arquivosApagadosEm) {
    }

    Lifecycle lifecycle(UUID office, UUID requestId) {
        return jdbc.sql("select concluida_em, apagar_em, arquivos_apagados_em from solicitacao where id = :s and escritorio_id = :e")
                .param("s", requestId).param("e", office)
                .query((rs, n) -> new Lifecycle(at(rs, 1), at(rs, 2), at(rs, 3))).single();
    }

    private static Instant at(java.sql.ResultSet rs, int column) throws java.sql.SQLException {
        OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }

    // -------------------------------------------------------------------------- por escritorio

    /** A 7 dias ou menos de apagar e ainda sem aviso. */
    List<Due> dueForWarning(UUID office, Instant now) {
        return jdbc.sql("""
                        select id, titulo, cliente_nome, apagar_em, criado_por from solicitacao
                        where escritorio_id = :e and arquivos_apagados_em is null and aviso_retencao_em is null
                          and apagar_em is not null and apagar_em > :agora and apagar_em <= :agora + interval '7 days'
                          and exists (select 1 from arquivo a where a.solicitacao_id = solicitacao.id and a.status = 'CONCLUIDO')
                        order by apagar_em limit 50""")
                .param("e", office).param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC))
                .query((rs, n) -> due(rs)).list();
    }

    void markWarned(UUID office, UUID requestId, Instant now) {
        jdbc.sql("update solicitacao set aviso_retencao_em = :agora where id = :s and escritorio_id = :e")
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).param("s", requestId).param("e", office).update();
    }

    /** Vencidas, travadas para que duas passadas nunca apaguem a mesma solicitacao ao mesmo tempo. */
    List<Due> lockDueForDeletion(UUID office, Instant now, int limit) {
        return jdbc.sql("""
                        select id, titulo, cliente_nome, apagar_em, criado_por from solicitacao
                        where escritorio_id = :e and arquivos_apagados_em is null and apagar_em is not null and apagar_em <= :agora
                        order by apagar_em limit :lim for update skip locked""")
                .param("e", office).param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).param("lim", limit)
                .query((rs, n) -> due(rs)).list();
    }

    /** Arquivos que ainda ocupam espaco: enviados com sucesso ou no meio do envio. */
    List<Stored> storedFiles(UUID office, UUID requestId) {
        return jdbc.sql("""
                        select id, chave from arquivo where solicitacao_id = :s and escritorio_id = :e and apagado_em is null
                          and status in ('CONCLUIDO', 'ENVIANDO')""")
                .param("s", requestId).param("e", office)
                .query((rs, n) -> new Stored(rs.getObject("id", UUID.class), rs.getString("chave"))).list();
    }

    /** Marca os arquivos como apagados (o nome, o tamanho e o hash ficam para o protocolo) e a solicitacao como limpa. */
    void markFilesDeleted(UUID office, UUID requestId, Instant now) {
        OffsetDateTime when = OffsetDateTime.ofInstant(now, ZoneOffset.UTC);
        jdbc.sql("""
                        update arquivo set status = 'REMOVIDO', apagado_em = :agora
                        where solicitacao_id = :s and escritorio_id = :e and apagado_em is null and status in ('CONCLUIDO', 'ENVIANDO')""")
                .param("agora", when).param("s", requestId).param("e", office).update();
        jdbc.sql("update solicitacao set arquivos_apagados_em = :agora where id = :s and escritorio_id = :e")
                .param("agora", when).param("s", requestId).param("e", office).update();
    }

    /** Envios que nunca terminaram (a pessoa fechou a pagina no meio). */
    List<Stored> staleUploads(UUID office, Instant before, int limit) {
        return jdbc.sql("""
                        select id, chave from arquivo where escritorio_id = :e and status = 'ENVIANDO' and criado_em < :antes
                        order by criado_em limit :lim""")
                .param("e", office).param("antes", OffsetDateTime.ofInstant(before, ZoneOffset.UTC)).param("lim", limit)
                .query((rs, n) -> new Stored(rs.getObject("id", UUID.class), rs.getString("chave"))).list();
    }

    void markUploadAbandoned(UUID office, UUID fileId, Instant now) {
        jdbc.sql("""
                        update arquivo set status = 'REMOVIDO', apagado_em = :agora, motivo_rejeicao = 'ENVIO_ABANDONADO'
                        where id = :id and escritorio_id = :e and status = 'ENVIANDO'""")
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).param("id", fileId).param("e", office).update();
    }

    // ------------------------------------------------------------------- cancelamento (por escritorio)

    record Cancellation(Instant canceladoEm, Instant exclusaoEm, Instant avisoExclusaoEm) {
    }

    java.util.Optional<Cancellation> cancellation(UUID office) {
        return jdbc.sql("select cancelado_em, exclusao_em, aviso_exclusao_em from escritorio where id = :e").param("e", office)
                .query((rs, n) -> rs.getObject("cancelado_em", OffsetDateTime.class) == null ? null
                        : new Cancellation(rs.getObject("cancelado_em", OffsetDateTime.class).toInstant(),
                                rs.getObject("exclusao_em", OffsetDateTime.class).toInstant(),
                                rs.getObject("aviso_exclusao_em", OffsetDateTime.class) == null ? null
                                        : rs.getObject("aviso_exclusao_em", OffsetDateTime.class).toInstant()))
                .optional();
    }

    void markDeletionWarned(UUID office, Instant now) {
        jdbc.sql("update escritorio set aviso_exclusao_em = :agora where id = :e")
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).param("e", office).update();
    }

    // ---------------------------------------------------------------- entre escritorios (papel de sistema)

    /** Escritorios com algo de retencao ou de cancelamento para fazer agora. So ids. */
    @SystemScope
    List<UUID> officesWithRetentionWork(Instant now) {
        SystemJdbc db = system.getIfAvailable();
        if (db == null) {
            return List.of();
        }
        return db.client().sql("""
                        select escritorio_id from solicitacao
                        where arquivos_apagados_em is null and apagar_em is not null
                          and (apagar_em <= :agora or (aviso_retencao_em is null and apagar_em <= :agora + interval '7 days'))
                        union
                        select escritorio_id from arquivo where status = 'ENVIANDO' and criado_em < :agora - interval '1 day'
                        union
                        select id from escritorio
                        where cancelado_em is not null and aviso_exclusao_em is null
                          and exclusao_em <= :agora + interval '7 days'""")
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC))
                .query(UUID.class).list();
    }

    /** Escritorios cancelados cujo prazo de 30 dias acabou. */
    @SystemScope
    List<UUID> officesToPurge(Instant now) {
        SystemJdbc db = system.getIfAvailable();
        if (db == null) {
            return List.of();
        }
        return db.client().sql("select id from escritorio where exclusao_em is not null and exclusao_em <= :agora")
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).query(UUID.class).list();
    }

    /** Chaves de tudo o que o escritorio guarda no armazenamento: arquivos dos clientes e o logo. */
    @SystemScope
    List<String> storageKeysOf(UUID office) {
        SystemJdbc db = system.getIfAvailable();
        if (db == null) {
            return List.of();
        }
        return db.client().sql("""
                        select chave from arquivo where escritorio_id = :e and apagado_em is null
                        union all
                        select logo_chave from escritorio where id = :e and logo_chave is not null""")
                .param("e", office).query(String.class).list();
    }

    /** Apaga o escritorio e tudo o que e dele, inclusive a trilha de eventos (funcao do banco, so o papel de sistema chama). */
    @SystemScope
    void purge(UUID office) {
        SystemJdbc db = system.getIfAvailable();
        if (db == null) {
            throw new IllegalStateException("Papel de sistema nao configurado");
        }
        db.client().sql("select excluir_escritorio_definitivo(:e)").param("e", office).query((rs, n) -> 1).single();
    }
}
