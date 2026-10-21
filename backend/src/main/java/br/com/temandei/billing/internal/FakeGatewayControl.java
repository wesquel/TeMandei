package br.com.temandei.billing.internal;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.billing.PaymentGateway.EventTypes;

import tools.jackson.databind.json.JsonMapper;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * Os "botoes" do gateway de mentira: gera eventos (pagamento confirmado, recusado, atraso, cancelamento, nota fiscal) e os ENTREGA
 * por HTTP, assinados, no endpoint de webhook da aplicacao, imitando o que o Asaas faz:
 * <ul>
 *   <li>entrega "pelo menos uma vez": um evento pode ser entregue duas vezes ({@code duplicar_proximo});</li>
 *   <li>sem ordem garantida: a fila pendente pode ser entregue do mais novo para o mais antigo ({@code embaralhar});</li>
 *   <li>se a aplicacao nao responde 2xx, a entrega e repetida depois; depois de {@code pauseAfter} falhas seguidas a fila
 *       PAUSA e nada mais e entregue ate alguem retomar (o job de reconciliacao e quem recupera o estado nesse meio tempo).</li>
 * </ul>
 * Tambem e usado pela tela de simulacao e pelos testes. Existe so quando o gateway ativo e o fake.
 */
@Component
@ConditionalOnProperty(name = "temandei.billing.gateway", havingValue = "fake", matchIfMissing = true)
class FakeGatewayControl {

    record Result(int delivered, int failed, boolean paused, long pending) {
    }

    record Config(boolean duplicateNext, boolean shuffle, int failNext, int consecutiveFailures, boolean paused) {
    }

    record Pending(String eventId, String type, String subscriptionId, Instant occurredAt, int deliveries, String status) {
    }

    private final GatewayStore store;
    private final FakeGateway gateway;
    private final Clock clock;
    private final JsonMapper json;
    private final int pauseAfter;

    FakeGatewayControl(GatewayStore store, FakeGateway gateway, Clock clock, JsonMapper json,
                       @Value("${temandei.billing.fake.pause-after-failures:5}") int pauseAfter) {
        this.store = store;
        this.gateway = gateway;
        this.clock = clock;
        this.json = json;
        this.pauseAfter = pauseAfter;
    }

    // ----------------------------------------------------------------------------------------- eventos

    /** Gera o evento agora e atualiza o estado do lado do gateway. Devolve o id do evento. */
    String emit(String subscriptionId, String type) {
        return emit(store, clock, json, subscriptionId, type, clock.instant());
    }

    /** Como {@link #emit(String, String)}, mas com o instante em que o evento "ocorreu" (para provar a ordem). */
    String emitAt(String subscriptionId, String type, Instant occurredAt) {
        return emit(store, clock, json, subscriptionId, type, occurredAt);
    }

    static String emit(GatewayStore store, Clock clock, JsonMapper json, String subscriptionId, String type, Instant occurredAt) {
        String eventId = "evt_" + UUID.randomUUID().toString().replace("-", "").substring(0, 20);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("id", eventId);
        body.put("event", type);
        body.put("dateCreated", occurredAt.toString());
        if (type.startsWith("INVOICE_")) {
            body.put("invoice", Map.of("id", "inv_" + eventId.substring(4, 12), "subscription", subscriptionId,
                    "status", type.equals(EventTypes.INVOICE_AUTHORIZED) ? "AUTHORIZED" : "ERROR"));
        } else {
            body.put("payment", Map.of("id", "pay_" + eventId.substring(4, 12), "subscription", subscriptionId,
                    "value", 99.0, "status", type));
        }
        body.put("campoNovoDoGateway", Map.of("ignorado", true)); // campos desconhecidos tem que ser tolerados
        store.db().client().sql("""
                        insert into fake_entrega (evento_id, tipo, assinatura_id, ocorrido_em, corpo)
                        values (:id, :tipo, :sub, :quando, :corpo)""")
                .param("id", eventId).param("tipo", type).param("sub", subscriptionId)
                .param("quando", OffsetDateTime.ofInstant(occurredAt, ZoneOffset.UTC)).param("corpo", json.writeValueAsString(body))
                .update();
        String state = switch (type) {
            case EventTypes.PAYMENT_CONFIRMED, EventTypes.PAYMENT_RECEIVED -> "ACTIVE";
            case EventTypes.PAYMENT_OVERDUE, EventTypes.PAYMENT_REFUSED -> "PAST_DUE";
            case EventTypes.SUBSCRIPTION_DELETED -> "CANCELED";
            default -> null;
        };
        if (state != null) {
            store.db().client().sql("""
                            update fake_assinatura set estado = :s,
                                   proximo_vencimento = case when :s = 'ACTIVE' then :proximo else proximo_vencimento end
                            where id = :id and estado <> 'CANCELED'""")
                    .param("s", state).param("proximo", OffsetDateTime.ofInstant(clock.instant().plus(Duration.ofDays(30)), ZoneOffset.UTC))
                    .param("id", subscriptionId).update();
        }
        return eventId;
    }

    // --------------------------------------------------------------------------------------- entrega

    /** Entrega a fila pendente a {@code webhookUrl}, respeitando o comportamento configurado. */
    Result deliverPending(String webhookUrl) {
        Config config = config();
        if (config.paused()) {
            return new Result(0, 0, true, pendingCount());
        }
        List<Object[]> rows = store.db().client().sql("select id, evento_id, corpo from fake_entrega where status = 'PENDENTE' order by id "
                        + (config.shuffle() ? "desc" : "asc"))
                .query((rs, n) -> new Object[] {rs.getLong(1), rs.getString(2), rs.getString(3)}).list();
        int delivered = 0;
        int failed = 0;
        // Um cliente por rodada (HTTP/1.1, sem reaproveitar conexao): reaproveitar uma conexao que o Tomcat ja fechou deixava a entrega
        // seguinte esperando o tempo limite inteiro.
        HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(3)).build();
        try {
        for (Object[] row : rows) {
            long id = (Long) row[0];
            String body = (String) row[2];
            Config current = config();
            boolean ok;
            if (current.failNext() > 0) {
                store.db().client().sql("update fake_config set falhar_proximos = falhar_proximos - 1 where id = 1").update();
                ok = false;
            } else {
                ok = post(http, webhookUrl, body);
                if (ok && current.duplicateNext()) {
                    post(http, webhookUrl, body); // "pelo menos uma vez": o mesmo evento chega de novo
                    store.db().client().sql("update fake_config set duplicar_proximo = false where id = 1").update();
                }
            }
            if (ok) {
                delivered++;
                store.db().client().sql("update fake_entrega set status = 'ENTREGUE', entregas = entregas + 1 where id = :id").param("id", id).update();
                store.db().client().sql("update fake_config set falhas_seguidas = 0 where id = 1").update();
            } else {
                failed++;
                store.db().client().sql("update fake_entrega set entregas = entregas + 1 where id = :id").param("id", id).update();
                int streak = store.db().client().sql("update fake_config set falhas_seguidas = falhas_seguidas + 1 where id = 1 returning falhas_seguidas")
                        .query(Integer.class).single();
                if (streak >= pauseAfter) {
                    store.db().client().sql("update fake_config set fila_pausada = true where id = 1").update();
                    break;
                }
            }
        }
        } finally {
            http.shutdownNow(); // close() esperaria as conexoes ociosas expirarem (quase 20 s)
        }
        return new Result(delivered, failed, config().paused(), pendingCount());
    }

    private boolean post(HttpClient http, String url, String body) {
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(5))
                    .header("Content-Type", "application/json").header(FakeGateway.SIGNATURE_HEADER, gateway.sign(body, clock.instant()))
                    .POST(HttpRequest.BodyPublishers.ofString(body)).build();
            HttpResponse<Void> response = http.send(request, HttpResponse.BodyHandlers.discarding());
            return response.statusCode() / 100 == 2;
        } catch (java.io.IOException e) {
            return false;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    // ---------------------------------------------------------------------------------- comportamento

    Config config() {
        return store.db().client().sql("select duplicar_proximo, embaralhar, falhar_proximos, falhas_seguidas, fila_pausada from fake_config where id = 1")
                .query((rs, n) -> new Config(rs.getBoolean(1), rs.getBoolean(2), rs.getInt(3), rs.getInt(4), rs.getBoolean(5))).single();
    }

    void setBehavior(boolean duplicateNext, boolean shuffle, int failNext) {
        store.db().client().sql("update fake_config set duplicar_proximo = :d, embaralhar = :s, falhar_proximos = :f where id = 1")
                .param("d", duplicateNext).param("s", shuffle).param("f", Math.max(0, failNext)).update();
    }

    /** Retoma a fila pausada (no Asaas, quem faz isso e a pessoa, no painel do gateway). */
    void resume() {
        store.db().client().sql("update fake_config set fila_pausada = false, falhas_seguidas = 0, falhar_proximos = 0 where id = 1").update();
    }

    long pendingCount() {
        return store.db().client().sql("select count(*) from fake_entrega where status = 'PENDENTE'").query(Long.class).single();
    }

    /** Os ultimos eventos de uma assinatura, do lado do gateway. */
    List<Pending> recent(String subscriptionId, int limit) {
        List<Pending> out = new ArrayList<>();
        store.db().client().sql("select evento_id, tipo, assinatura_id, ocorrido_em, entregas, status from fake_entrega "
                        + "where assinatura_id = :s order by id desc limit :n")
                .param("s", subscriptionId).param("n", limit)
                .query((rs, n) -> new Pending(rs.getString(1), rs.getString(2), rs.getString(3),
                        rs.getObject(4, OffsetDateTime.class).toInstant(), rs.getInt(5), rs.getString(6)))
                .list().forEach(out::add);
        return out;
    }

    /** Estado da assinatura do lado do gateway (a verdade que a reconciliacao consulta). */
    String stateOf(String subscriptionId) {
        return store.db().client().sql("select estado from fake_assinatura where id = :id").param("id", subscriptionId)
                .query(String.class).optional().orElse("CANCELED");
    }
}
