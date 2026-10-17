package br.com.coleta.requests.internal;

import java.math.BigDecimal;
import java.sql.Types;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Acesso a solicitacao, itens, links, arquivos e eventos. O isolamento entre escritorios vem do RLS. */
@Repository
class RequestStore {

    record RequestRow(UUID id, UUID clienteId, UUID contatoId, UUID modeloId, String titulo, String clienteNome,
                      String contatoNome, LocalDate prazo, String status, Instant criadoEm, Instant completaEm) {
    }

    record ItemRow(UUID id, int ordem, String titulo, String instrucao, String tipo, boolean obrigatorio,
                   boolean sensivel, boolean pedeArquivoSeSim, String status, String respostaTexto,
                   BigDecimal respostaValor, LocalDate respostaData, Boolean respostaSimNao, String motivoNaoSeAplica,
                   String motivoCorrecao) {
    }

    record FileRow(UUID id, UUID itemId, String chave, String nome, String tipo, long tamanho, String sha256,
                   String status, Instant criadoEm, Instant concluidoEm) {
    }

    record LinkRow(UUID id, UUID escritorioId, UUID solicitacaoId, Instant expiraEm, Instant revogadoEm) {
    }

    record SummaryRow(UUID id, String titulo, String clienteNome, LocalDate prazo, String status,
                      int obrigatoriosConcluidos, int obrigatoriosTotal, Instant criadoEm) {
    }

    record EventRow(String tipo, String ator, Instant criadoEm, String detalhesJson) {
    }

    private static final RowMapper<RequestRow> REQUEST = (rs, n) -> new RequestRow(
            rs.getObject("id", UUID.class), rs.getObject("cliente_id", UUID.class), rs.getObject("contato_id", UUID.class),
            rs.getObject("modelo_id", UUID.class), rs.getString("titulo"), rs.getString("cliente_nome"),
            rs.getString("contato_nome"), rs.getObject("prazo", LocalDate.class), rs.getString("status"),
            instant(rs.getObject("criado_em", OffsetDateTime.class)), instant(rs.getObject("completa_em", OffsetDateTime.class)));

    private static final RowMapper<ItemRow> ITEM = (rs, n) -> new ItemRow(
            rs.getObject("id", UUID.class), rs.getInt("ordem"), rs.getString("titulo"), rs.getString("instrucao"),
            rs.getString("tipo"), rs.getBoolean("obrigatorio"), rs.getBoolean("sensivel"),
            rs.getBoolean("pede_arquivo_se_sim"), rs.getString("status"), rs.getString("resposta_texto"),
            rs.getBigDecimal("resposta_valor"), rs.getObject("resposta_data", LocalDate.class),
            (Boolean) rs.getObject("resposta_sim_nao"), rs.getString("motivo_nao_se_aplica"),
            rs.getString("motivo_correcao"));

    private static final RowMapper<FileRow> FILE = (rs, n) -> new FileRow(
            rs.getObject("id", UUID.class), rs.getObject("item_id", UUID.class), rs.getString("chave"),
            rs.getString("nome_original"), rs.getString("tipo"), rs.getLong("tamanho"), rs.getString("sha256"),
            rs.getString("status"), instant(rs.getObject("criado_em", OffsetDateTime.class)),
            instant(rs.getObject("concluido_em", OffsetDateTime.class)));

    private static final RowMapper<LinkRow> LINK = (rs, n) -> new LinkRow(
            rs.getObject("id", UUID.class), rs.getObject("escritorio_id", UUID.class),
            rs.getObject("solicitacao_id", UUID.class), rs.getObject("expira_em", OffsetDateTime.class).toInstant(),
            instant(rs.getObject("revogado_em", OffsetDateTime.class)));

    private static final String SUMMARY_SELECT = """
            select s.id, s.titulo, s.cliente_nome, s.prazo, s.status, s.criado_em,
                   (select count(*) from solicitacao_item i where i.solicitacao_id = s.id and i.obrigatorio
                      and i.status in ('ENVIADO', 'ACEITO', 'NAO_SE_APLICA')) as obrigatorios_concluidos,
                   (select count(*) from solicitacao_item i where i.solicitacao_id = s.id and i.obrigatorio) as obrigatorios_total
            from solicitacao s""";

    private final JdbcClient jdbc;

    RequestStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    // ------------------------------------------------------------------ escritorio

    String officeName(UUID office) {
        return jdbc.sql("select nome from escritorio where id = :id").param("id", office)
                .query(String.class).optional().orElse("");
    }

    ZoneId officeZone(UUID office) {
        String zone = jdbc.sql("select fuso from escritorio where id = :id").param("id", office)
                .query(String.class).optional().orElse("America/Sao_Paulo");
        return ZoneId.of(zone);
    }

    // ------------------------------------------------------------------ solicitacao

    void insertRequest(UUID office, UUID id, UUID clientId, UUID contactId, UUID templateId, String title,
                       String clientName, String contactName, LocalDate deadline, String sequenceJson, UUID createdBy) {
        jdbc.sql("""
                        insert into solicitacao (id, escritorio_id, cliente_id, contato_id, modelo_id, titulo, cliente_nome,
                                                 contato_nome, prazo, sequencia_lembretes, criado_por)
                        values (:id, :e, :cliente, :contato, :modelo, :titulo, :cnome, :ctnome, :prazo,
                                cast(:seq as jsonb), :por)""")
                .param("id", id).param("e", office).param("cliente", clientId).param("contato", contactId, Types.OTHER)
                .param("modelo", templateId, Types.OTHER).param("titulo", title).param("cnome", clientName)
                .param("ctnome", contactName).param("prazo", deadline).param("seq", sequenceJson)
                .param("por", createdBy, Types.OTHER)
                .update();
    }

    void insertItem(UUID office, UUID requestId, int order, String title, String instruction, String type,
                    boolean required, boolean sensitive, boolean askFileIfYes) {
        jdbc.sql("""
                        insert into solicitacao_item (id, escritorio_id, solicitacao_id, ordem, titulo, instrucao, tipo,
                                                      obrigatorio, sensivel, pede_arquivo_se_sim)
                        values (:id, :e, :s, :ordem, :titulo, :instrucao, :tipo, :obrig, :sens, :pede)""")
                .param("id", UUID.randomUUID()).param("e", office).param("s", requestId).param("ordem", order)
                .param("titulo", title).param("instrucao", instruction, Types.VARCHAR).param("tipo", type)
                .param("obrig", required).param("sens", sensitive).param("pede", askFileIfYes)
                .update();
    }

    Optional<RequestRow> findRequest(UUID office, UUID id) {
        return jdbc.sql("select * from solicitacao where id = :id and escritorio_id = :e")
                .param("id", id).param("e", office).query(REQUEST).optional();
    }

    /** Trava a linha ate o fim da transacao: serializa alteracoes simultaneas da mesma solicitacao. */
    Optional<RequestRow> findRequestLocked(UUID office, UUID id) {
        return jdbc.sql("select * from solicitacao where id = :id and escritorio_id = :e for update")
                .param("id", id).param("e", office).query(REQUEST).optional();
    }

    void updateStatus(UUID office, UUID id, String status, Instant completedAt) {
        jdbc.sql("""
                        update solicitacao set status = :status, atualizado_em = now(),
                               completa_em = coalesce(:completa, completa_em)
                        where id = :id and escritorio_id = :e""")
                .param("status", status)
                .param("completa", completedAt == null ? null : OffsetDateTime.ofInstant(completedAt, ZoneOffset.UTC),
                        Types.TIMESTAMP_WITH_TIMEZONE)
                .param("id", id).param("e", office).update();
    }

    List<SummaryRow> list(UUID office, String status, UUID clientId, int limit, int offset) {
        return jdbc.sql(SUMMARY_SELECT + " where s.escritorio_id = :e"
                        + (status != null ? " and s.status = :status" : "")
                        + (clientId != null ? " and s.cliente_id = :cliente" : "")
                        + " order by s.criado_em desc limit :lim offset :off")
                .params(filterParams(office, status, clientId)).param("lim", limit).param("off", offset)
                .query((rs, n) -> new SummaryRow(rs.getObject("id", UUID.class), rs.getString("titulo"),
                        rs.getString("cliente_nome"), rs.getObject("prazo", LocalDate.class), rs.getString("status"),
                        rs.getInt("obrigatorios_concluidos"), rs.getInt("obrigatorios_total"),
                        instant(rs.getObject("criado_em", OffsetDateTime.class))))
                .list();
    }

    long count(UUID office, String status, UUID clientId) {
        return jdbc.sql("select count(*) from solicitacao s where s.escritorio_id = :e"
                        + (status != null ? " and s.status = :status" : "")
                        + (clientId != null ? " and s.cliente_id = :cliente" : ""))
                .params(filterParams(office, status, clientId)).query(Long.class).single();
    }

    private static java.util.Map<String, Object> filterParams(UUID office, String status, UUID clientId) {
        java.util.Map<String, Object> params = new java.util.HashMap<>();
        params.put("e", office);
        if (status != null) {
            params.put("status", status);
        }
        if (clientId != null) {
            params.put("cliente", clientId);
        }
        return params;
    }

    // ------------------------------------------------------------------------ itens

    List<ItemRow> items(UUID office, UUID requestId) {
        return jdbc.sql("select * from solicitacao_item where solicitacao_id = :s and escritorio_id = :e order by ordem")
                .param("s", requestId).param("e", office).query(ITEM).list();
    }

    Optional<ItemRow> findItem(UUID office, UUID requestId, UUID itemId) {
        return jdbc.sql("select * from solicitacao_item where id = :id and solicitacao_id = :s and escritorio_id = :e")
                .param("id", itemId).param("s", requestId).param("e", office).query(ITEM).optional();
    }

    void setItemStatus(UUID office, UUID itemId, String status) {
        jdbc.sql("update solicitacao_item set status = :status, atualizado_em = now() where id = :id and escritorio_id = :e")
                .param("status", status).param("id", itemId).param("e", office).update();
    }

    /** Grava a resposta do tipo do item e limpa o motivo de "nao se aplica". */
    void setAnswer(UUID office, UUID itemId, String text, BigDecimal value, LocalDate date, Boolean yesNo) {
        jdbc.sql("""
                        update solicitacao_item set resposta_texto = :texto, resposta_valor = :valor, resposta_data = :data,
                               resposta_sim_nao = :sn, motivo_nao_se_aplica = null, atualizado_em = now()
                        where id = :id and escritorio_id = :e""")
                .param("texto", text, Types.VARCHAR).param("valor", value, Types.NUMERIC)
                .param("data", date, Types.DATE).param("sn", yesNo, Types.BOOLEAN)
                .param("id", itemId).param("e", office).update();
    }

    void setNotApplicable(UUID office, UUID itemId, String reason) {
        jdbc.sql("""
                        update solicitacao_item set status = 'NAO_SE_APLICA', motivo_nao_se_aplica = :motivo,
                               atualizado_em = now()
                        where id = :id and escritorio_id = :e""")
                .param("motivo", reason).param("id", itemId).param("e", office).update();
    }

    // --------------------------------------------------------------------- arquivos

    void insertFile(UUID office, UUID requestId, UUID itemId, UUID id, String key, String name, String type, long size) {
        jdbc.sql("""
                        insert into arquivo (id, escritorio_id, solicitacao_id, item_id, chave, nome_original, tipo, tamanho)
                        values (:id, :e, :s, :item, :chave, :nome, :tipo, :tamanho)""")
                .param("id", id).param("e", office).param("s", requestId).param("item", itemId).param("chave", key)
                .param("nome", name).param("tipo", type).param("tamanho", size).update();
    }

    Optional<FileRow> findFile(UUID office, UUID itemId, UUID fileId) {
        return jdbc.sql("select * from arquivo where id = :id and item_id = :item and escritorio_id = :e")
                .param("id", fileId).param("item", itemId).param("e", office).query(FILE).optional();
    }

    List<FileRow> files(UUID office, UUID requestId) {
        return jdbc.sql("""
                        select * from arquivo where solicitacao_id = :s and escritorio_id = :e and status = 'CONCLUIDO'
                        order by concluido_em, criado_em""")
                .param("s", requestId).param("e", office).query(FILE).list();
    }

    int countFiles(UUID office, UUID itemId, String status) {
        return jdbc.sql("select count(*) from arquivo where item_id = :item and escritorio_id = :e and status = :st")
                .param("item", itemId).param("e", office).param("st", status).query(Integer.class).single();
    }

    /** Arquivos que ocupam espaco na solicitacao: os concluidos e os que estao sendo enviados. */
    long usedBytes(UUID office, UUID requestId) {
        return jdbc.sql("""
                        select coalesce(sum(tamanho), 0) from arquivo
                        where solicitacao_id = :s and escritorio_id = :e and status in ('ENVIANDO', 'CONCLUIDO')""")
                .param("s", requestId).param("e", office).query(Long.class).single();
    }

    int openFilesOfItem(UUID office, UUID itemId) {
        return jdbc.sql("""
                        select count(*) from arquivo where item_id = :item and escritorio_id = :e
                        and status in ('ENVIANDO', 'CONCLUIDO')""")
                .param("item", itemId).param("e", office).query(Integer.class).single();
    }

    void completeFile(UUID office, UUID id, String sha256) {
        jdbc.sql("""
                        update arquivo set status = 'CONCLUIDO', sha256 = :sha, concluido_em = now()
                        where id = :id and escritorio_id = :e""")
                .param("sha", sha256).param("id", id).param("e", office).update();
    }

    void removeFile(UUID office, UUID id) {
        jdbc.sql("update arquivo set status = 'REMOVIDO', apagado_em = now() where id = :id and escritorio_id = :e")
                .param("id", id).param("e", office).update();
    }

    // -------------------------------------------------------------------- links

    void insertLink(UUID office, UUID id, UUID requestId, String tokenHash, Instant expiresAt) {
        jdbc.sql("""
                        insert into link_acesso (id, escritorio_id, solicitacao_id, token_hash, expira_em)
                        values (:id, :e, :s, :hash, :expira)""")
                .param("id", id).param("e", office).param("s", requestId).param("hash", tokenHash)
                .param("expira", OffsetDateTime.ofInstant(expiresAt, ZoneOffset.UTC)).update();
    }

    void revokeLinks(UUID office, UUID requestId, Instant now) {
        jdbc.sql("""
                        update link_acesso set revogado_em = :agora
                        where solicitacao_id = :s and escritorio_id = :e and revogado_em is null""")
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).param("s", requestId).param("e", office)
                .update();
    }

    /** Exige o escopo de busca por hash (Scope.ofLookup). */
    Optional<LinkRow> findLinkByHash(String tokenHash) {
        return jdbc.sql("select * from link_acesso where token_hash = :hash").param("hash", tokenHash)
                .query(LINK).optional();
    }

    Optional<LinkRow> activeLink(UUID office, UUID requestId, Instant now) {
        return jdbc.sql("""
                        select * from link_acesso where solicitacao_id = :s and escritorio_id = :e
                          and revogado_em is null and expira_em > :agora order by criado_em desc limit 1""")
                .param("s", requestId).param("e", office)
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).query(LINK).optional();
    }

    // -------------------------------------------------------------------- eventos

    void insertEvent(UUID office, UUID requestId, String type, String actor, String ip, String detailsJson) {
        jdbc.sql("""
                        insert into evento (id, escritorio_id, solicitacao_id, tipo, ator, ip, detalhes)
                        values (:id, :e, :s, :tipo, :ator, :ip, cast(:det as jsonb))""")
                .param("id", UUID.randomUUID()).param("e", office).param("s", requestId, Types.OTHER)
                .param("tipo", type).param("ator", actor).param("ip", ip, Types.VARCHAR)
                .param("det", detailsJson == null ? "{}" : detailsJson).update();
    }

    List<EventRow> events(UUID office, UUID requestId) {
        return jdbc.sql("""
                        select tipo, ator, criado_em, detalhes::text as detalhes from evento
                        where solicitacao_id = :s and escritorio_id = :e order by criado_em, id""")
                .param("s", requestId).param("e", office)
                .query((rs, n) -> new EventRow(rs.getString("tipo"), rs.getString("ator"),
                        instant(rs.getObject("criado_em", OffsetDateTime.class)), rs.getString("detalhes")))
                .list();
    }

    private static Instant instant(OffsetDateTime value) {
        return value == null ? null : value.toInstant();
    }
}
