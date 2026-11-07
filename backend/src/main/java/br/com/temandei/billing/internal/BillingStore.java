package br.com.temandei.billing.internal;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Planos, assinatura e uso do escritorio da transacao (RLS). O que atravessa escritorios fica em {@link GatewayStore}. */
@Repository
class BillingStore {

    record Plan(String codigo, String nome, int precoCentavos, int clientesAtivos, int usuarios, int armazenamentoMb, int ordem) {

        long storageBytes() {
            return armazenamentoMb * 1024L * 1024L;
        }
    }

    record Sub(UUID id, UUID escritorioId, String planoCodigo, String status, String gatewayId, String gatewayClienteId,
               Instant trialAte, Instant proximoVencimento, Instant estadoOcorridoEm, String estadoEvento, Instant canceladaEm) {
    }

    record SubEvent(String tipo, Instant ocorridoEm, String resultado) {
    }

    static final RowMapper<Plan> PLAN = (rs, n) -> new Plan(rs.getString("codigo"), rs.getString("nome"),
            rs.getInt("preco_centavos"), rs.getInt("clientes_ativos"), rs.getInt("usuarios"), rs.getInt("armazenamento_mb"),
            rs.getInt("ordem"));

    static final RowMapper<Sub> SUB = (rs, n) -> new Sub(rs.getObject("id", UUID.class), rs.getObject("escritorio_id", UUID.class),
            rs.getString("plano_codigo"), rs.getString("status"), rs.getString("gateway_assinatura_id"),
            rs.getString("gateway_cliente_id"), instant(rs, "trial_ate"), instant(rs, "proximo_vencimento"),
            instant(rs, "estado_ocorrido_em"), rs.getString("estado_evento"), instant(rs, "cancelada_em"));

    private final JdbcClient jdbc;

    BillingStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    static Instant instant(java.sql.ResultSet rs, String column) throws java.sql.SQLException {
        OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }

    // ---------------------------------------------------------------------------------------- planos

    List<Plan> plans() {
        return jdbc.sql("select * from plano order by ordem").query(PLAN).list();
    }

    Optional<Plan> plan(String code) {
        return jdbc.sql("select * from plano where codigo = :c").param("c", code).query(PLAN).optional();
    }

    String zone(UUID office) {
        return jdbc.sql("select fuso from escritorio where id = :e").param("e", office).query(String.class).optional()
                .orElse("America/Sao_Paulo");
    }

    // ------------------------------------------------------------------------------------ assinatura

    Optional<Sub> subscription(UUID office) {
        return jdbc.sql("select * from assinatura where escritorio_id = :e").param("e", office).query(SUB).optional();
    }

    void insertSubscription(UUID id, UUID office, String planCode, Instant trialUntil, Instant now) {
        jdbc.sql("""
                        insert into assinatura (id, escritorio_id, plano_codigo, status, trial_ate, proximo_vencimento,
                                                estado_ocorrido_em)
                        values (:id, :e, :plano, 'TRIAL', :trial, :trial, :agora)
                        on conflict (escritorio_id) do nothing""")
                .param("id", id).param("e", office).param("plano", planCode).param("trial", utc(trialUntil))
                .param("agora", utc(now)).update();
    }

    /** Este escritorio entrou por um codigo de fundador? (A tabela e global; sempre se filtra pelo escritorio.) */
    boolean isFounder(UUID office) {
        return jdbc.sql("select exists (select 1 from fundador where escritorio_fundador_id = :e)").param("e", office)
                .query(Boolean.class).single();
    }

    Discount discount(UUID office) {
        return jdbc.sql("select desconto_percentual, desconto_ate from assinatura where escritorio_id = :e").param("e", office)
                .query((rs, n) -> new Discount(rs.getInt("desconto_percentual"), instant(rs, "desconto_ate"))).optional()
                .orElse(Discount.NONE);
    }

    /** O escritorio fundador ganha o percentual no cadastro (o relogio dos meses ainda nao comecou). */
    void setDiscount(UUID office, int percent) {
        jdbc.sql("update assinatura set desconto_percentual = :p, desconto_ate = null, atualizado_em = now() where escritorio_id = :e")
                .param("p", percent).param("e", office).update();
    }

    boolean founderCodeUsed(String code) {
        return jdbc.sql("select exists (select 1 from fundador where codigo = :c)").param("c", code).query(Boolean.class).single();
    }

    boolean reserveFounder(String code, UUID office) {
        return jdbc.sql("insert into fundador (codigo, escritorio_fundador_id) values (:c, :e) on conflict do nothing")
                .param("c", code).param("e", office).update() == 1;
    }

    void setGateway(UUID office, String gatewayId, String customerId) {
        jdbc.sql("""
                        update assinatura set gateway_assinatura_id = :g, gateway_cliente_id = :c, atualizado_em = now()
                        where escritorio_id = :e""")
                .param("g", gatewayId).param("c", customerId).param("e", office).update();
    }

    /** CPF ou CNPJ de cobranca (so letras e numeros), se ja foi informado. */
    Optional<String> billingDocument(UUID office) {
        return jdbc.sql("select documento_cobranca from escritorio where id = :e").param("e", office).query(String.class).optional();
    }

    void setBillingDocument(UUID office, String document) {
        jdbc.sql("update escritorio set documento_cobranca = :d where id = :e").param("d", document).param("e", office).update();
    }

    void setPlan(UUID office, String planCode) {
        jdbc.sql("update assinatura set plano_codigo = :p, atualizado_em = now() where escritorio_id = :e")
                .param("p", planCode).param("e", office).update();
        jdbc.sql("update escritorio set plano = :p where id = :e").param("p", planCode).param("e", office).update();
    }

    List<SubEvent> events(UUID office, int limit) {
        return jdbc.sql("select tipo, ocorrido_em, resultado from assinatura_evento where escritorio_id = :e "
                        + "order by ocorrido_em desc, criado_em desc limit :n")
                .param("e", office).param("n", limit)
                .query((rs, n) -> new SubEvent(rs.getString("tipo"), instant(rs, "ocorrido_em"), rs.getString("resultado")))
                .list();
    }

    // ------------------------------------------------------------------------------------------ uso

    long activeClients(UUID office, String month) {
        return jdbc.sql("select count(*) from cliente_ativo_mes where escritorio_id = :e and competencia = :m")
                .param("e", office).param("m", month).query(Long.class).single();
    }

    boolean isActiveClient(UUID office, String month, UUID clientId) {
        return jdbc.sql("select exists(select 1 from cliente_ativo_mes where escritorio_id = :e and competencia = :m and cliente_id = :c)")
                .param("e", office).param("m", month).param("c", clientId).query(Boolean.class).single();
    }

    long users(UUID office) {
        return jdbc.sql("select count(*) from usuario where escritorio_id = :e and desativado_em is null").param("e", office).query(Long.class).single();
    }

    /** Convites pendentes tambem ocupam vaga: senao um administrador convidaria acima do limite e todos aceitariam. */
    long pendingInvites(UUID office, String exceptEmail, Instant now) {
        return jdbc.sql("select count(*) from convite where escritorio_id = :e and aceito_em is null and revogado_em is null and expira_em > :now "
                        + "and (cast(:email as text) is null or lower(email) <> lower(cast(:email as text)))")
                .param("e", office).param("now", utc(now)).param("email", exceptEmail, java.sql.Types.VARCHAR).query(Long.class).single();
    }

    long storageBytes(UUID office) {
        return jdbc.sql("""
                        select coalesce(sum(tamanho), 0) from arquivo
                        where escritorio_id = :e and apagado_em is null and status in ('CONCLUIDO', 'ENVIANDO')""")
                .param("e", office).query(Long.class).single();
    }

    boolean markWarned(UUID office, String month, String resource, int level) {
        return jdbc.sql("""
                        insert into uso_aviso (escritorio_id, competencia, recurso, nivel) values (:e, :m, :r, :n)
                        on conflict do nothing""")
                .param("e", office).param("m", month).param("r", resource).param("n", level).update() > 0;
    }

    private static OffsetDateTime utc(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }
}
