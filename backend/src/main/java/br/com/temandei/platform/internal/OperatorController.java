package br.com.temandei.platform.internal;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.shared.tenant.SystemJdbc;
import br.com.temandei.shared.tenant.SystemScope;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Painel do operador (quem opera o servico, nao quem usa). Fora do login dos escritorios: a credencial e um token proprio
 * ({@code temandei.operator.token}, cabecalho {@code X-Operator-Token}); sem token configurado a rota responde 404. Usa o papel de
 * sistema, mas SO devolve numeros e metadados: escritorios (nome, plano, estado, contagens), assinaturas, uso, erros e funil.
 * <b>Nunca</b> consulta nem devolve clientes finais, solicitacoes (titulos), nomes ou conteudo de arquivos, respostas, e-mails ou
 * telefones. O teste do painel confere isso procurando valores sentinela nas respostas.
 */
@RestController
@RequestMapping("/api/operador")
class OperatorController {

    private final ObjectProvider<SystemJdbc> system;
    private final byte[] token;

    OperatorController(ObjectProvider<SystemJdbc> system, @Value("${temandei.operator.token:}") String token) {
        this.system = system;
        this.token = token.getBytes(StandardCharsets.UTF_8);
    }

    record OfficeRow(UUID id, String nome, OffsetDateTime criadoEm, String plano, String assinatura, boolean cancelado,
                     long usuarios, long clientesAtivosNoMes, long armazenamentoBytes, long solicitacoes, OffsetDateTime ultimaAtividade) {
    }

    record Summary(long escritorios, long cancelados, Map<String, Long> porAssinatura, Map<String, Long> porPlano, long trialsVencendoEm3Dias,
                   long mrrCentavos, long armazenamentoTotalBytes) {
    }

    record ErrorRow(String origem, String tipo, String detalhe, OffsetDateTime quando) {
    }

    record Errors(long eventosDoGatewayComErro, long webhooksNaFila, Long idadeDoMaisAntigoSegundos, long envios7DiasComFalha,
                  long lembretesComFalha, List<ErrorRow> recentes) {
    }

    record Funnel(long listaDeEspera, long cadastros, long comCliente, long comSolicitacao, long comClienteQueCompletou,
                  long comSolicitacaoConcluida, long pagantes) {
    }

    @GetMapping("/resumo")
    ResponseEntity<Summary> summary(@RequestHeader(name = "X-Operator-Token", required = false) String provided) {
        return guarded(provided, () -> {
            var db = db().client();
            Map<String, Long> bySubscription = counts(db.sql("select status, count(*) from assinatura group by 1"));
            Map<String, Long> byPlan = counts(db.sql("select plano_codigo, count(*) from assinatura where status <> 'CANCELADA' group by 1"));
            return new Summary(
                    db.sql("select count(*) from escritorio").query(Long.class).single(),
                    db.sql("select count(*) from escritorio where cancelado_em is not null").query(Long.class).single(),
                    bySubscription, byPlan,
                    db.sql("select count(*) from assinatura where status = 'TRIAL' and trial_ate <= now() + interval '3 days'").query(Long.class).single(),
                    db.sql("select coalesce(sum(p.preco_centavos), 0) from assinatura a join plano p on p.codigo = a.plano_codigo where a.status = 'ATIVA'")
                            .query(Long.class).single(),
                    db.sql("select coalesce(sum(tamanho), 0) from arquivo where apagado_em is null and status in ('CONCLUIDO', 'ENVIANDO')")
                            .query(Long.class).single());
        });
    }

    @GetMapping("/escritorios")
    ResponseEntity<List<OfficeRow>> offices(@RequestHeader(name = "X-Operator-Token", required = false) String provided) {
        return guarded(provided, () -> db().client().sql("""
                        select e.id, e.nome, e.criado_em, coalesce(a.plano_codigo, e.plano) as plano, coalesce(a.status, 'SEM_ASSINATURA') as assinatura,
                               e.cancelado_em is not null as cancelado,
                               (select count(*) from usuario u where u.escritorio_id = e.id and u.desativado_em is null) as usuarios,
                               (select count(*) from cliente_ativo_mes c where c.escritorio_id = e.id
                                  and c.competencia = to_char(now() at time zone e.fuso, 'YYYY-MM')) as clientes_ativos,
                               (select coalesce(sum(f.tamanho), 0) from arquivo f where f.escritorio_id = e.id and f.apagado_em is null
                                  and f.status in ('CONCLUIDO', 'ENVIANDO')) as armazenamento,
                               (select count(*) from solicitacao s where s.escritorio_id = e.id) as solicitacoes,
                               (select max(v.criado_em) from evento v where v.escritorio_id = e.id) as ultima
                        from escritorio e left join assinatura a on a.escritorio_id = e.id
                        order by e.criado_em desc limit 200""")
                .query((rs, n) -> new OfficeRow(rs.getObject("id", UUID.class), rs.getString("nome"),
                        rs.getObject("criado_em", OffsetDateTime.class), rs.getString("plano"), rs.getString("assinatura"),
                        rs.getBoolean("cancelado"), rs.getLong("usuarios"), rs.getLong("clientes_ativos"), rs.getLong("armazenamento"),
                        rs.getLong("solicitacoes"), rs.getObject("ultima", OffsetDateTime.class)))
                .list());
    }

    @GetMapping("/erros")
    ResponseEntity<Errors> errors(@RequestHeader(name = "X-Operator-Token", required = false) String provided) {
        return guarded(provided, () -> {
            var db = db().client();
            List<ErrorRow> recent = new java.util.ArrayList<>(db.sql("""
                            select 'GATEWAY' as origem, tipo, coalesce(erro, 'erro') as detalhe, coalesce(processado_em, recebido_em) as quando
                            from evento_gateway where status = 'ERRO'
                            union all
                            select 'EMAIL', tipo, coalesce(erro, 'falha'), coalesce(enviado_em, criado_em)
                            from notificacao_envio where status = 'FALHOU' and criado_em > now() - interval '7 days'
                            union all
                            select 'LEMBRETE', 'LEMBRETE', coalesce(motivo, 'falhou'), atualizado_em from lembrete where status = 'FALHOU'
                            order by quando desc limit 30""")
                    .query((rs, n) -> new ErrorRow(rs.getString(1), rs.getString(2), rs.getString(3), rs.getObject(4, OffsetDateTime.class)))
                    .list());
            return new Errors(
                    db.sql("select count(*) from evento_gateway where status = 'ERRO'").query(Long.class).single(),
                    db.sql("select count(*) from evento_gateway where status = 'RECEBIDO'").query(Long.class).single(),
                    db.sql("select extract(epoch from now() - min(recebido_em))::bigint from evento_gateway where status = 'RECEBIDO'")
                            .query((rs, n) -> rs.getObject(1) == null ? null : rs.getLong(1)).optional().orElse(null),
                    db.sql("select count(*) from notificacao_envio where status = 'FALHOU' and criado_em > now() - interval '7 days'")
                            .query(Long.class).single(),
                    db.sql("select count(*) from lembrete where status = 'FALHOU'").query(Long.class).single(),
                    recent);
        });
    }

    @GetMapping("/funil")
    ResponseEntity<Funnel> funnel(@RequestHeader(name = "X-Operator-Token", required = false) String provided) {
        return guarded(provided, () -> {
            var db = db().client();
            return new Funnel(
                    db.sql("select count(*) from lista_espera").query(Long.class).single(),
                    db.sql("select count(*) from escritorio").query(Long.class).single(),
                    db.sql("select count(distinct escritorio_id) from cliente").query(Long.class).single(),
                    db.sql("select count(distinct escritorio_id) from solicitacao").query(Long.class).single(),
                    db.sql("select count(distinct escritorio_id) from solicitacao where completa_em is not null").query(Long.class).single(),
                    db.sql("select count(distinct escritorio_id) from solicitacao where concluida_em is not null").query(Long.class).single(),
                    db.sql("select count(*) from assinatura where status = 'ATIVA'").query(Long.class).single());
        });
    }

    // ----------------------------------------------------------------------------------------- apoio

    @SystemScope
    private SystemJdbc db() {
        SystemJdbc db = system.getIfAvailable();
        if (db == null) {
            throw new IllegalStateException("temandei.system-db nao esta configurado");
        }
        return db;
    }

    private static Map<String, Long> counts(org.springframework.jdbc.core.simple.JdbcClient.StatementSpec spec) {
        Map<String, Long> out = new java.util.LinkedHashMap<>();
        spec.query((rs, n) -> out.put(rs.getString(1), rs.getLong(2))).list();
        return out;
    }

    /** 404 sem token configurado, 401 com token errado ou ausente; so entao executa a consulta. */
    private <T> ResponseEntity<T> guarded(String provided, java.util.function.Supplier<T> query) {
        if (token.length == 0) {
            return ResponseEntity.notFound().build();
        }
        if (provided == null || !MessageDigest.isEqual(token, provided.getBytes(StandardCharsets.UTF_8))) {
            return ResponseEntity.status(401).build();
        }
        return ResponseEntity.ok(query.get());
    }
}
