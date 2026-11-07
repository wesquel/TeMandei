package br.com.temandei.billing.internal;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import br.com.temandei.shared.tenant.SystemJdbc;
import br.com.temandei.shared.tenant.SystemScope;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Repository;

/**
 * Tudo o que o gateway de pagamento mexe e atravessa escritorios por natureza: o webhook chega sem usuario nem escritorio, so
 * com o id da assinatura. Por isso usa o papel de sistema (BYPASSRLS), sempre dentro de {@link SystemJdbc#inTransaction}, e
 * cada metodo e marcado {@link SystemScope}. Nada aqui devolve conteudo de cliente final.
 */
@Repository
class GatewayStore {

    record Inbox(String eventId, String tipo, String assinaturaGateway, Instant ocorridoEm, int tentativas) {
    }

    private final ObjectProvider<SystemJdbc> system;

    GatewayStore(ObjectProvider<SystemJdbc> system) {
        this.system = system;
    }

    SystemJdbc db() {
        SystemJdbc db = system.getIfAvailable();
        if (db == null) {
            throw new IllegalStateException("temandei.system-db nao esta configurado: o gateway de pagamento precisa do papel de sistema");
        }
        return db;
    }

    // -------------------------------------------------------------------------- caixa de entrada

    /** Grava o evento; devolve falso se ja existia (o gateway reenviou). Idempotente pelo id do evento. */
    @SystemScope
    boolean record(String eventId, String type, String gatewaySubscription, Instant occurredAt, String body) {
        boolean inserted = db().client().sql("""
                        insert into evento_gateway (evento_id, tipo, gateway_assinatura_id, ocorrido_em, corpo)
                        values (:id, :tipo, :sub, :quando, :corpo) on conflict (evento_id) do nothing""")
                .param("id", eventId).param("tipo", type).param("sub", gatewaySubscription, java.sql.Types.VARCHAR)
                .param("quando", utc(occurredAt)).param("corpo", body).update() > 0;
        if (!inserted) {
            db().client().sql("update evento_gateway set repeticoes = repeticoes + 1 where evento_id = :id").param("id", eventId).update();
        }
        return inserted;
    }

    /** Pega os pendentes mais antigos travando as linhas; deve rodar dentro de {@code inTransaction}. */
    @SystemScope
    List<Inbox> lockPending(int limit, Instant retryBefore) {
        return db().client().sql("""
                        select evento_id, tipo, gateway_assinatura_id, ocorrido_em, tentativas from evento_gateway
                        where status = 'RECEBIDO' and (processado_em is null or processado_em < :antes)
                        order by ocorrido_em, recebido_em limit :n for update skip locked""")
                .param("n", limit).param("antes", utc(retryBefore))
                .query((rs, n) -> new Inbox(rs.getString(1), rs.getString(2), rs.getString(3),
                        rs.getObject(4, OffsetDateTime.class).toInstant(), rs.getInt(5)))
                .list();
    }

    @SystemScope
    void finishEvent(String eventId, String status, String error, Instant now) {
        db().client().sql("""
                        update evento_gateway set status = :s, erro = :erro, processado_em = :agora, tentativas = tentativas + 1
                        where evento_id = :id""")
                .param("s", status).param("erro", error, java.sql.Types.VARCHAR).param("agora", utc(now)).param("id", eventId).update();
    }

    // ------------------------------------------------------------------------------ assinatura

    @SystemScope
    Optional<BillingStore.Sub> findByGateway(String gatewaySubscriptionId) {
        return db().client().sql("select * from assinatura where gateway_assinatura_id = :g").param("g", gatewaySubscriptionId)
                .query(BillingStore.SUB).optional();
    }

    @SystemScope
    Optional<BillingStore.Sub> findByOffice(UUID office) {
        return db().client().sql("select * from assinatura where escritorio_id = :e").param("e", office)
                .query(BillingStore.SUB).optional();
    }

    /** Aplica a decisao: novo estado (se houver), instante e tipo do evento que o definiu, e uma linha no historico. */
    @SystemScope
    void apply(BillingStore.Sub sub, SubscriptionRules.Decision decision, String eventType, Instant occurredAt, Instant now) {
        if (decision.updatesClock()) {
            db().client().sql("""
                            update assinatura set status = :s, estado_ocorrido_em = :quando, estado_evento = :tipo, atualizado_em = :agora,
                                                  cancelada_em = case when :s = 'CANCELADA' then :agora else cancelada_em end
                            where id = :id""")
                    .param("s", decision.newStatus() == null ? sub.status() : decision.newStatus()).param("quando", utc(occurredAt)).param("tipo", eventType)
                    .param("agora", utc(now)).param("id", sub.id()).update();
        }
        db().client().sql("""
                        insert into assinatura_evento (id, escritorio_id, assinatura_id, tipo, ocorrido_em, resultado)
                        values (:id, :e, :a, :tipo, :quando, :res)""")
                .param("id", UUID.randomUUID()).param("e", sub.escritorioId()).param("a", sub.id()).param("tipo", eventType)
                .param("quando", utc(occurredAt)).param("res", decision.result()).update();
    }

    @SystemScope
    void setGateway(UUID subscriptionId, String gatewayId, String customerId) {
        db().client().sql("update assinatura set gateway_assinatura_id = :g, gateway_cliente_id = :c, atualizado_em = now() where id = :id")
                .param("g", gatewayId).param("c", customerId).param("id", subscriptionId).update();
    }

    @SystemScope
    Discount discountOf(UUID office) {
        return db().client().sql("select desconto_percentual, desconto_ate from assinatura where escritorio_id = :e").param("e", office)
                .query((rs, n) -> new Discount(rs.getInt("desconto_percentual"), BillingStore.instant(rs, "desconto_ate"))).optional()
                .orElse(Discount.NONE);
    }

    /** Comeca a contar os meses de desconto (so na primeira vez: se ja tem data, ela vale; ao assinar de novo o relogio nao reinicia). */
    @SystemScope
    void startDiscount(UUID subscriptionId, Instant until) {
        db().client().sql("update assinatura set desconto_ate = :u where id = :id and desconto_percentual > 0 and desconto_ate is null")
                .param("u", utc(until)).param("id", subscriptionId).update();
    }

    /** Nova assinatura depois de cancelada: volta como "aguardando pagamento" (atrasada) ate o gateway confirmar o pagamento. */
    @SystemScope
    void resubscribe(UUID subscriptionId, String planCode, String gatewayId, String customerId, Instant now) {
        db().client().sql("""
                        update assinatura set plano_codigo = :p, gateway_assinatura_id = :g, gateway_cliente_id = :c, status = 'ATRASADA',
                                              estado_ocorrido_em = :agora, estado_evento = null, cancelada_em = null,
                                              proximo_vencimento = :agora, atualizado_em = :agora
                        where id = :id""")
                .param("p", planCode).param("g", gatewayId).param("c", customerId).param("agora", utc(now)).param("id", subscriptionId).update();
    }

    /** Assinar de novo durante os 30 dias de graca tambem desfaz o cancelamento do escritorio. */
    @SystemScope
    void clearOfficeCancellation(UUID office) {
        db().client().sql("update escritorio set cancelado_em = null, exclusao_em = null, aviso_exclusao_em = null where id = :e")
                .param("e", office).update();
        db().client().sql("update escritorio set plano = (select plano_codigo from assinatura where escritorio_id = :e) where id = :e")
                .param("e", office).update();
    }

    @SystemScope
    void setNextDue(UUID subscriptionId, Instant nextDue) {
        db().client().sql("update assinatura set proximo_vencimento = :p, atualizado_em = now() where id = :id")
                .param("p", nextDue == null ? null : utc(nextDue), java.sql.Types.TIMESTAMP_WITH_TIMEZONE).param("id", subscriptionId).update();
    }

    @SystemScope
    void markSynced(UUID subscriptionId, Instant now) {
        db().client().sql("update assinatura set ultima_sincronizacao = :agora where id = :id")
                .param("agora", utc(now)).param("id", subscriptionId).update();
    }

    /** Assinaturas vivas que faz tempo nao sao conferidas com o gateway e sem evento esperando processamento. */
    @SystemScope
    List<BillingStore.Sub> dueForReconciliation(Instant olderThan, int limit) {
        return db().client().sql("""
                        select * from assinatura where gateway_assinatura_id is not null and status <> 'CANCELADA'
                          and (ultima_sincronizacao is null or ultima_sincronizacao < :antes)
                          and not exists (select 1 from evento_gateway g where g.gateway_assinatura_id = assinatura.gateway_assinatura_id
                                          and g.status = 'RECEBIDO')
                        order by ultima_sincronizacao nulls first limit :n""")
                .param("antes", utc(olderThan)).param("n", limit).query(BillingStore.SUB).list();
    }

    /** Testes gratis que passaram do fim sem nenhuma assinatura no gateway (a cobranca do gateway nunca vai chegar para eles). */
    @SystemScope
    List<BillingStore.Sub> expiredTrialsWithoutGateway(Instant endedBefore, int limit) {
        return db().client().sql("""
                        select * from assinatura where status = 'TRIAL' and gateway_assinatura_id is null and trial_ate < :antes
                        order by trial_ate limit :n""")
                .param("antes", utc(endedBefore)).param("n", limit).query(BillingStore.SUB).list();
    }

    /** A linha da assinatura travada ate o fim da transacao: serializa quem tenta assinar ao mesmo tempo. */
    @SystemScope
    Optional<BillingStore.Sub> lockByOffice(UUID office) {
        return db().client().sql("select * from assinatura where escritorio_id = :e for update").param("e", office)
                .query(BillingStore.SUB).optional();
    }

    @SystemScope
    Optional<String> documentOf(UUID office) {
        return db().client().sql("select documento_cobranca from escritorio where id = :e").param("e", office)
                .query(String.class).optional();
    }

    /** Dados do cliente para criar a assinatura no gateway: nome do escritorio e e-mail do primeiro administrador. */
    @SystemScope
    Optional<String[]> customerOf(UUID office) {
        return db().client().sql("""
                        select e.nome, (select u.email from usuario u where u.escritorio_id = e.id and u.papel = 'ADMIN'
                                        order by u.criado_em limit 1) from escritorio e where e.id = :e""")
                .param("e", office).query((rs, n) -> new String[] {rs.getString(1), rs.getString(2)}).optional();
    }

    /** Cancelamento do gateway vira cancelamento do escritorio (30 dias para exportar). Devolve verdadeiro se iniciou agora. */
    @SystemScope
    boolean startOfficeCancellation(UUID office, Instant now, Instant deleteAt) {
        return db().client().sql("""
                        update escritorio set cancelado_em = :agora, exclusao_em = :exclusao, aviso_exclusao_em = null
                        where id = :e and cancelado_em is null""")
                .param("agora", utc(now)).param("exclusao", utc(deleteAt)).param("e", office).update() > 0;
    }

    private static OffsetDateTime utc(Instant instant) {
        return OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }
}
