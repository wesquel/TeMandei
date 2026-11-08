package br.com.temandei.requests.internal;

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
                      String contatoNome, LocalDate prazo, String status, Instant criadoEm, Instant completaEm,
                      Instant encerradaEm, String encerradaMotivo) {
    }

    record ItemRow(UUID id, int ordem, String titulo, String instrucao, String porQue, String exemplo,
                   String opcoesJson, String tipo, boolean obrigatorio, boolean solicitado, boolean sensivel, boolean pedeArquivoSeSim, String status, String respostaTexto,
                   BigDecimal respostaValor, LocalDate respostaData, Boolean respostaSimNao, String motivoNaoSeAplica,
                   String motivoCorrecao, Instant decididoEm, UUID decididoPor) {
    }

    record FileRow(UUID id, UUID itemId, String chave, String nome, String tipo, long tamanho, String sha256,
                   String status, Instant criadoEm, Instant concluidoEm, UUID duplicadoDe) {
    }

    record LinkRow(UUID id, UUID escritorioId, UUID solicitacaoId, Instant expiraEm, Instant revogadoEm) {
    }

    record SummaryRow(UUID id, String titulo, String clienteNome, LocalDate prazo, String status, boolean atrasada,
                      boolean parada, int obrigatoriosConcluidos, int obrigatoriosTotal, Instant criadoEm) {
    }

    /** Filtros da lista; {@code today} e o dia no fuso do escritorio (define "atrasada" e "vence hoje"). */
    record Filter(String status, UUID clientId, String situation, String search, LocalDate today) {
    }

    record TodayRow(UUID id, String titulo, String clienteNome, LocalDate prazo, String status, int urgency, int days,
                    int requiredDone, int requiredTotal) {
    }

    record EventRow(String tipo, String ator, Instant criadoEm, String detalhesJson) {
    }

    private static final RowMapper<RequestRow> REQUEST = (rs, n) -> new RequestRow(
            rs.getObject("id", UUID.class), rs.getObject("cliente_id", UUID.class), rs.getObject("contato_id", UUID.class),
            rs.getObject("modelo_id", UUID.class), rs.getString("titulo"), rs.getString("cliente_nome"),
            rs.getString("contato_nome"), rs.getObject("prazo", LocalDate.class), rs.getString("status"),
            instant(rs.getObject("criado_em", OffsetDateTime.class)), instant(rs.getObject("completa_em", OffsetDateTime.class)),
            instant(rs.getObject("encerrada_em", OffsetDateTime.class)), rs.getString("encerrada_motivo"));

    private static final RowMapper<ItemRow> ITEM = (rs, n) -> new ItemRow(
            rs.getObject("id", UUID.class), rs.getInt("ordem"), rs.getString("titulo"), rs.getString("instrucao"),
            rs.getString("por_que"), rs.getString("exemplo"), rs.getString("opcoes_nao_se_aplica"),
            rs.getString("tipo"), rs.getBoolean("obrigatorio"), rs.getBoolean("solicitado"), rs.getBoolean("sensivel"),
            rs.getBoolean("pede_arquivo_se_sim"), rs.getString("status"), rs.getString("resposta_texto"),
            rs.getBigDecimal("resposta_valor"), rs.getObject("resposta_data", LocalDate.class),
            (Boolean) rs.getObject("resposta_sim_nao"), rs.getString("motivo_nao_se_aplica"),
            rs.getString("motivo_correcao"), instant(rs.getObject("decidido_em", OffsetDateTime.class)),
            rs.getObject("decidido_por", UUID.class));

    private static final RowMapper<FileRow> FILE = (rs, n) -> new FileRow(
            rs.getObject("id", UUID.class), rs.getObject("item_id", UUID.class), rs.getString("chave"),
            rs.getString("nome_original"), rs.getString("tipo"), rs.getLong("tamanho"), rs.getString("sha256"),
            rs.getString("status"), instant(rs.getObject("criado_em", OffsetDateTime.class)),
            instant(rs.getObject("concluido_em", OffsetDateTime.class)), rs.getObject("duplicado_de", UUID.class));

    private static final RowMapper<LinkRow> LINK = (rs, n) -> new LinkRow(
            rs.getObject("id", UUID.class), rs.getObject("escritorio_id", UUID.class),
            rs.getObject("solicitacao_id", UUID.class), rs.getObject("expira_em", OffsetDateTime.class).toInstant(),
            instant(rs.getObject("revogado_em", OffsetDateTime.class)));

    /** Dias de atraso a partir dos quais uma solicitacao deixa de ser "atrasada" e vira "parada" (configuracao do escritorio). */
    private static final String STALL_DAYS = "(select e.dias_parada from escritorio e where e.id = s.escritorio_id)";

    private static final String SUMMARY_SELECT = """
            select s.id, s.titulo, s.cliente_nome, s.prazo, s.status, s.criado_em,
                   (s.status in ('ABERTA', 'PARCIAL') and s.prazo < :hoje) as atrasada,
                   (s.status in ('ABERTA', 'PARCIAL') and s.prazo <= :hoje - (select e.dias_parada from escritorio e
                      where e.id = s.escritorio_id)) as parada,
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

    /** Arquivo para o protocolo: tambem os que a retencao ja apagou (ficam o nome, o tamanho e o hash). */
    record ProtocolFile(UUID itemId, String nome, String tipo, long tamanho, String sha256, Instant concluidoEm,
                        Instant apagadoEm, UUID duplicadoDe) {
    }

    List<ProtocolFile> protocolFiles(UUID office, UUID requestId) {
        return jdbc.sql("""
                        select item_id, nome_original, tipo, tamanho, sha256, concluido_em, apagado_em, duplicado_de from arquivo
                        where solicitacao_id = :s and escritorio_id = :e and concluido_em is not null
                        order by concluido_em, criado_em""")
                .param("s", requestId).param("e", office)
                .query((rs, n) -> new ProtocolFile(rs.getObject("item_id", UUID.class), rs.getString("nome_original"),
                        rs.getString("tipo"), rs.getLong("tamanho"), rs.getString("sha256"),
                        instant(rs.getObject("concluido_em", OffsetDateTime.class)),
                        instant(rs.getObject("apagado_em", OffsetDateTime.class)), rs.getObject("duplicado_de", UUID.class)))
                .list();
    }

    /** {chave, tipo} do logo, ou nulo se o escritorio nao tem. */
    String[] logoInfo(UUID office) {
        return jdbc.sql("select logo_chave, logo_tipo from escritorio where id = :e and logo_chave is not null").param("e", office)
                .query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).optional().orElse(null);
    }

    String logoKey(UUID office) {
        return jdbc.sql("select logo_chave from escritorio where id = :e").param("e", office).query(String.class).optional()
                .orElse(null);
    }

    int retentionDays(UUID office) {
        return jdbc.sql("select dias_retencao from escritorio where id = :id").param("id", office)
                .query(Integer.class).optional().orElse(90);
    }

    Instant retentionDate(UUID office, UUID requestId) {
        return jdbc.sql("select apagar_em from solicitacao where id = :s and escritorio_id = :e")
                .param("s", requestId).param("e", office)
                .query((rs, n) -> instant(rs.getObject(1, OffsetDateTime.class))).optional().orElse(null);
    }

    ZoneId officeZone(UUID office) {
        String zone = jdbc.sql("select fuso from escritorio where id = :id").param("id", office)
                .query(String.class).optional().orElse("America/Sao_Paulo");
        return ZoneId.of(zone);
    }

    // ------------------------------------------------------------------ solicitacao

    void insertRequest(UUID office, UUID id, UUID clientId, UUID contactId, UUID templateId, String title,
                       String clientName, String contactName, LocalDate deadline, String sequenceJson, UUID createdBy,
                       Instant createdAt) {
        // criado_em vem do relogio da aplicacao (o mesmo que planeja os lembretes), nao do default do banco
        jdbc.sql("""
                        insert into solicitacao (id, escritorio_id, cliente_id, contato_id, modelo_id, titulo, cliente_nome,
                                                 contato_nome, prazo, sequencia_lembretes, criado_por, criado_em)
                        values (:id, :e, :cliente, :contato, :modelo, :titulo, :cnome, :ctnome, :prazo,
                                cast(:seq as jsonb), :por, :criadoEm)""")
                .param("criadoEm", OffsetDateTime.ofInstant(createdAt, ZoneOffset.UTC))
                .param("id", id).param("e", office).param("cliente", clientId).param("contato", contactId, Types.OTHER)
                .param("modelo", templateId, Types.OTHER).param("titulo", title).param("cnome", clientName)
                .param("ctnome", contactName).param("prazo", deadline).param("seq", sequenceJson)
                .param("por", createdBy, Types.OTHER)
                .update();
    }

    void insertItem(UUID office, UUID requestId, int order, String title, String instruction, String why, String example,
                    String optionsJson, String type, boolean required, boolean requested, boolean sensitive,
                    boolean askFileIfYes) {
        jdbc.sql("""
                        insert into solicitacao_item (id, escritorio_id, solicitacao_id, ordem, titulo, instrucao, por_que,
                                                      exemplo, opcoes_nao_se_aplica, tipo, obrigatorio, solicitado, sensivel,
                                                      pede_arquivo_se_sim)
                        values (:id, :e, :s, :ordem, :titulo, :instrucao, :porQue, :exemplo, cast(:opcoes as jsonb), :tipo,
                                :obrig, :solic, :sens, :pede)""")
                .param("id", UUID.randomUUID()).param("e", office).param("s", requestId).param("ordem", order)
                .param("titulo", title).param("instrucao", instruction, Types.VARCHAR).param("porQue", why, Types.VARCHAR)
                .param("exemplo", example, Types.VARCHAR).param("opcoes", optionsJson).param("tipo", type)
                .param("obrig", required).param("solic", requested).param("sens", sensitive).param("pede", askFileIfYes)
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

    List<SummaryRow> list(UUID office, Filter filter, int limit, int offset) {
        return jdbc.sql(SUMMARY_SELECT + " where s.escritorio_id = :e" + conditions(filter)
                        + " order by s.criado_em desc limit :lim offset :off")
                .params(filterParams(office, filter)).param("lim", limit).param("off", offset)
                .query((rs, n) -> new SummaryRow(rs.getObject("id", UUID.class), rs.getString("titulo"),
                        rs.getString("cliente_nome"), rs.getObject("prazo", LocalDate.class), rs.getString("status"),
                        rs.getBoolean("atrasada"), rs.getBoolean("parada"), rs.getInt("obrigatorios_concluidos"),
                        rs.getInt("obrigatorios_total"),
                        instant(rs.getObject("criado_em", OffsetDateTime.class))))
                .list();
    }

    long count(UUID office, Filter filter) {
        return jdbc.sql("select count(*) from solicitacao s where s.escritorio_id = :e" + conditions(filter))
                .params(filterParams(office, filter)).query(Long.class).single();
    }

    private static String conditions(Filter f) {
        StringBuilder sql = new StringBuilder();
        if (f.status() != null) {
            sql.append(" and s.status = :status");
        }
        if (f.clientId() != null) {
            sql.append(" and s.cliente_id = :cliente");
        }
        if (f.search() != null) {
            sql.append(" and (s.titulo ilike :q escape '\\' or s.cliente_nome ilike :q escape '\\')");
        }
        if (f.situation() != null) {
            sql.append(switch (f.situation()) {
                // atrasada recente; a que passou de dias_parada dias aparece so em "Paradas"
                case "ATRASADAS" -> " and s.status in ('ABERTA', 'PARCIAL') and s.prazo < :hoje and s.prazo > :hoje - " + STALL_DAYS;
                case "PARADAS" -> " and s.status in ('ABERTA', 'PARCIAL') and s.prazo <= :hoje - " + STALL_DAYS;
                case "ENCERRADAS" -> " and s.status = 'ENCERRADA'";
                case "VENCEM_HOJE" -> " and s.status in ('ABERTA', 'PARCIAL') and s.prazo = :hoje";
                case "PARA_REVISAR" -> " and s.status = 'COMPLETA'";
                case "EM_ANDAMENTO" -> " and s.status in ('ABERTA', 'PARCIAL')";
                default -> "";
            });
        }
        return sql.toString();
    }

    private static java.util.Map<String, Object> filterParams(UUID office, Filter f) {
        java.util.Map<String, Object> params = new java.util.HashMap<>();
        params.put("e", office);
        params.put("hoje", f.today());
        if (f.status() != null) {
            params.put("status", f.status());
        }
        if (f.clientId() != null) {
            params.put("cliente", f.clientId());
        }
        if (f.search() != null) {
            String escaped = f.search().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
            params.put("q", "%" + escaped + "%");
        }
        return params;
    }

    /** Quanto o cliente final ja fez (enviou arquivo, respondeu ou marcou "nao se aplica"): o terceiro passo do onboarding. */
    long clientActivityCount(UUID office) {
        return jdbc.sql("""
                        select count(*) from evento where escritorio_id = :e and ator = 'CLIENTE'
                          and tipo in ('ARQUIVO_ENVIADO', 'RESPOSTA_ENVIADA', 'ITEM_NAO_SE_APLICA')""")
                .param("e", office).query(Long.class).single();
    }

    Instant officeCreatedAt(UUID office) {
        return jdbc.sql("select criado_em from escritorio where id = :id").param("id", office)
                .query((rs, n) -> rs.getObject(1, OffsetDateTime.class).toInstant()).single();
    }

    long countAll(UUID office) {
        return jdbc.sql("select count(*) from solicitacao where escritorio_id = :e").param("e", office)
                .query(Long.class).single();
    }

    /**
     * Contagens do painel "Hoje": vencem hoje, atrasadas (recentes), para revisar, em andamento e paradas. Uma parada (atrasada ha
     * {@code dias_parada} dias ou mais) conta so em "paradas" e em "em andamento".
     */
    int[] todayCounts(UUID office, LocalDate today) {
        return jdbc.sql("""
                        select count(*) filter (where s.status in ('ABERTA', 'PARCIAL') and s.prazo = :hoje),
                               count(*) filter (where s.status in ('ABERTA', 'PARCIAL') and s.prazo < :hoje
                                                  and s.prazo > :hoje - e.dias_parada),
                               count(*) filter (where s.status = 'COMPLETA'),
                               count(*) filter (where s.status in ('ABERTA', 'PARCIAL')),
                               count(*) filter (where s.status in ('ABERTA', 'PARCIAL') and s.prazo <= :hoje - e.dias_parada)
                        from solicitacao s join escritorio e on e.id = s.escritorio_id where s.escritorio_id = :e""")
                .param("e", office).param("hoje", today)
                .query((rs, n) -> new int[] {rs.getInt(1), rs.getInt(2), rs.getInt(3), rs.getInt(4), rs.getInt(5)}).single();
    }

    int stalledDays(UUID office) {
        return jdbc.sql("select dias_parada from escritorio where id = :id").param("id", office)
                .query(Integer.class).optional().orElse(30);
    }

    /**
     * O que pede acao do escritorio, do mais urgente ao menos: atrasadas (0), completas para revisar (1), vencem hoje (2)
     * e vencem em ate 3 dias (3). As paradas (atrasadas ha {@code dias_parada} dias ou mais) e as encerradas ficam de fora.
     */
    List<TodayRow> needsAttention(UUID office, LocalDate today, int limit) {
        return jdbc.sql("""
                        select * from (
                          select s.id, s.titulo, s.cliente_nome, s.prazo, s.status, (s.prazo - :hoje) as dias,
                                 case when s.status in ('ABERTA', 'PARCIAL') and s.prazo <= :hoje - e.dias_parada then 4
                                      when s.status in ('ABERTA', 'PARCIAL') and s.prazo < :hoje then 0
                                      when s.status = 'COMPLETA' then 1
                                      when s.status in ('ABERTA', 'PARCIAL') and s.prazo = :hoje then 2
                                      when s.status in ('ABERTA', 'PARCIAL') and s.prazo <= :hoje + 3 then 3
                                      else 4 end as urgencia,
                                 (select count(*) from solicitacao_item i where i.solicitacao_id = s.id and i.obrigatorio
                                    and i.status in ('ENVIADO', 'ACEITO', 'NAO_SE_APLICA')) as feitos,
                                 (select count(*) from solicitacao_item i where i.solicitacao_id = s.id and i.obrigatorio) as total
                          from solicitacao s join escritorio e on e.id = s.escritorio_id
                          where s.escritorio_id = :e and s.status not in ('CONCLUIDA', 'ENCERRADA')) x
                        where urgencia < 4 order by urgencia, prazo, titulo limit :lim""")
                .param("e", office).param("hoje", today).param("lim", limit)
                .query((rs, n) -> new TodayRow(rs.getObject("id", UUID.class), rs.getString("titulo"),
                        rs.getString("cliente_nome"), rs.getObject("prazo", LocalDate.class), rs.getString("status"),
                        rs.getInt("urgencia"), rs.getInt("dias"), rs.getInt("feitos"), rs.getInt("total")))
                .list();
    }

    /** Decisao do escritorio (aceitar, pedir correcao ou reabrir): grava status, motivo e quem decidiu. */
    void decideItem(UUID office, UUID itemId, String status, String correctionReason, UUID decidedBy) {
        jdbc.sql("""
                        update solicitacao_item set status = :status, motivo_correcao = :motivo,
                               decidido_em = now(), decidido_por = :por, atualizado_em = now()
                        where id = :id and escritorio_id = :e""")
                .param("status", status).param("motivo", correctionReason, Types.VARCHAR).param("por", decidedBy, Types.OTHER)
                .param("id", itemId).param("e", office).update();
    }

    void concludeRequest(UUID office, UUID id, Instant now) {
        jdbc.sql("""
                        update solicitacao set status = 'CONCLUIDA', concluida_em = :agora, atualizado_em = now()
                        where id = :id and escritorio_id = :e""")
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).param("id", id).param("e", office).update();
    }

    /** O escritorio desiste de cobrar: estado final reversivel, com o motivo. A retencao passa a contar daqui. */
    void closeRequest(UUID office, UUID id, Instant now, String reason) {
        jdbc.sql("""
                        update solicitacao set status = 'ENCERRADA', encerrada_em = :agora, encerrada_motivo = :motivo,
                               atualizado_em = now()
                        where id = :id and escritorio_id = :e""")
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).param("motivo", reason)
                .param("id", id).param("e", office).update();
    }

    /** Volta de encerrada para o status que os itens mandam (aberta, parcial ou completa). */
    void reopenRequest(UUID office, UUID id, String status, Instant completedAt) {
        jdbc.sql("""
                        update solicitacao set status = :status, encerrada_em = null, encerrada_motivo = null,
                               atualizado_em = now(), completa_em = coalesce(:completa, completa_em)
                        where id = :id and escritorio_id = :e""")
                .param("status", status)
                .param("completa", completedAt == null ? null : OffsetDateTime.ofInstant(completedAt, ZoneOffset.UTC),
                        Types.TIMESTAMP_WITH_TIMEZONE)
                .param("id", id).param("e", office).update();
    }

    void updateDeadline(UUID office, UUID id, LocalDate deadline) {
        jdbc.sql("update solicitacao set prazo = :prazo, atualizado_em = now() where id = :id and escritorio_id = :e")
                .param("prazo", deadline).param("id", id).param("e", office).update();
    }

    Optional<FileRow> findFileInRequest(UUID office, UUID requestId, UUID fileId) {
        return jdbc.sql("""
                        select * from arquivo where id = :id and solicitacao_id = :s and escritorio_id = :e
                          and status = 'CONCLUIDO'""")
                .param("id", fileId).param("s", requestId).param("e", office).query(FILE).optional();
    }

    /** Ja existe um evento deste tipo, por este ator, nesta solicitacao, depois de {@code since}? */
    boolean hasRecentEvent(UUID office, UUID requestId, String type, String actor, Instant since) {
        return jdbc.sql("""
                        select exists(select 1 from evento where solicitacao_id = :s and escritorio_id = :e
                          and tipo = :tipo and ator = :ator and criado_em > :desde)""")
                .param("s", requestId).param("e", office).param("tipo", type).param("ator", actor)
                .param("desde", OffsetDateTime.ofInstant(since, ZoneOffset.UTC)).query(Boolean.class).single();
    }

    /** Este ator ja avisou o cliente sobre o mesmo alvo (um item, ou "tudo" quando {@code itemId} e nulo) depois de {@code since}? */
    boolean hasRecentNotice(UUID office, UUID requestId, String actor, UUID itemId, Instant since) {
        return jdbc.sql("""
                        select exists(select 1 from evento where solicitacao_id = :s and escritorio_id = :e
                          and tipo = 'AVISO_ENVIADO' and ator = :ator and criado_em > :desde
                          and coalesce(detalhes->>'itemId', '') = :item)""")
                .param("s", requestId).param("e", office).param("ator", actor)
                .param("desde", OffsetDateTime.ofInstant(since, ZoneOffset.UTC))
                .param("item", itemId == null ? "" : itemId.toString()).query(Boolean.class).single();
    }

    // ------------------------------------------------------------------------ itens

    /** Itens pedidos ao cliente. Os opcionais ainda nao solicitados ficam de fora: nao entram no andamento nem na tela do cliente. */
    List<ItemRow> items(UUID office, UUID requestId) {
        return jdbc.sql("""
                        select * from solicitacao_item where solicitacao_id = :s and escritorio_id = :e and solicitado
                        order by ordem""")
                .param("s", requestId).param("e", office).query(ITEM).list();
    }

    /** Todos os itens, inclusive os opcionais ainda nao solicitados: so a tela do escritorio enxerga. */
    List<ItemRow> allItems(UUID office, UUID requestId) {
        return jdbc.sql("select * from solicitacao_item where solicitacao_id = :s and escritorio_id = :e order by ordem")
                .param("s", requestId).param("e", office).query(ITEM).list();
    }

    /** Item pedido ao cliente (nunca devolve um opcional nao solicitado: o cliente nao pode nem responder a ele). */
    Optional<ItemRow> findItem(UUID office, UUID requestId, UUID itemId) {
        return jdbc.sql("""
                        select * from solicitacao_item
                        where id = :id and solicitacao_id = :s and escritorio_id = :e and solicitado""")
                .param("id", itemId).param("s", requestId).param("e", office).query(ITEM).optional();
    }

    /** Nomes dos usuarios do escritorio (para mostrar quem conferiu cada item). */
    java.util.Map<UUID, String> userNames(UUID office, java.util.Collection<UUID> ids) {
        java.util.Map<UUID, String> names = new java.util.HashMap<>();
        if (ids.isEmpty()) {
            return names;
        }
        jdbc.sql("select id, nome from usuario where escritorio_id = :e and id in (:ids)")
                .param("e", office).param("ids", ids)
                .query((rs, n) -> names.put(rs.getObject("id", UUID.class), rs.getString("nome"))).list();
        return names;
    }

    Optional<ItemRow> findAnyItem(UUID office, UUID requestId, UUID itemId) {
        return jdbc.sql("select * from solicitacao_item where id = :id and solicitacao_id = :s and escritorio_id = :e")
                .param("id", itemId).param("s", requestId).param("e", office).query(ITEM).optional();
    }

    void setRequested(UUID office, UUID itemId) {
        jdbc.sql("update solicitacao_item set solicitado = true, atualizado_em = now() where id = :id and escritorio_id = :e")
                .param("id", itemId).param("e", office).update();
    }

    void setRequired(UUID office, UUID itemId) {
        jdbc.sql("update solicitacao_item set obrigatorio = true, atualizado_em = now() where id = :id and escritorio_id = :e")
                .param("id", itemId).param("e", office).update();
    }

    /** O hash e o de um link ainda valido desta solicitacao? (usado para conferir o link que vai num aviso) */
    boolean isActiveToken(UUID office, UUID requestId, String tokenHash, Instant now) {
        return jdbc.sql("""
                        select exists(select 1 from link_acesso where solicitacao_id = :s and escritorio_id = :e
                          and token_hash = :h and revogado_em is null and expira_em > :agora)""")
                .param("s", requestId).param("e", office).param("h", tokenHash)
                .param("agora", OffsetDateTime.ofInstant(now, ZoneOffset.UTC)).query(Boolean.class).single();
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

    /** Grava o que ficou no armazenamento (tamanho e hash podem ter mudado se a imagem foi recodificada). */
    void completeFile(UUID office, UUID id, String sha256, long size, UUID duplicateOf) {
        jdbc.sql("""
                        update arquivo set status = 'CONCLUIDO', sha256 = :sha, tamanho = :tamanho, concluido_em = now(),
                               duplicado_de = :dup
                        where id = :id and escritorio_id = :e""")
                .param("sha", sha256).param("tamanho", size).param("dup", duplicateOf, Types.OTHER)
                .param("id", id).param("e", office).update();
    }

    void rejectFile(UUID office, UUID id, String reason) {
        jdbc.sql("""
                        update arquivo set status = 'REJEITADO', motivo_rejeicao = :motivo, apagado_em = now()
                        where id = :id and escritorio_id = :e""")
                .param("motivo", reason).param("id", id).param("e", office).update();
    }

    /** Arquivos concluidos da solicitacao com o mesmo conteudo (hash), do mais antigo ao mais novo. */
    List<FileRow> completedWithHash(UUID office, UUID requestId, String sha256) {
        return jdbc.sql("""
                        select * from arquivo where solicitacao_id = :s and escritorio_id = :e and status = 'CONCLUIDO'
                          and sha256 = :sha order by concluido_em""")
                .param("s", requestId).param("e", office).param("sha", sha256).query(FILE).list();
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

    /** Novo prazo: os links ainda nao revogados passam a valer ate {@code expiresAt} (ate o que ja venceu volta a funcionar). */
    void extendLinks(UUID office, UUID requestId, Instant expiresAt) {
        jdbc.sql("""
                        update link_acesso set expira_em = greatest(expira_em, :expira)
                        where solicitacao_id = :s and escritorio_id = :e and revogado_em is null""")
                .param("expira", OffsetDateTime.ofInstant(expiresAt, ZoneOffset.UTC)).param("s", requestId).param("e", office)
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
