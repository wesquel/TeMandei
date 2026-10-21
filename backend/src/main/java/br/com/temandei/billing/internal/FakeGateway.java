package br.com.temandei.billing.internal;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import br.com.temandei.billing.InvalidWebhookException;
import br.com.temandei.billing.InvalidWebhookException.Reason;
import br.com.temandei.billing.PaymentGateway;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * O gateway de pagamento de mentira da Fase A. Guarda o estado "do lado de la" em tabelas proprias ({@code fake_*}, fora do alcance
 * da aplicacao comum) e se comporta como o Asaas descrito na documentacao: trial de 14 dias modelado como primeira cobranca com
 * vencimento em 14 dias, webhooks assinados, entrega "pelo menos uma vez", eventos fora de ordem e fila que pausa depois de falhas
 * seguidas (ver {@link FakeGatewayControl}). A Fase B troca esta classe pelo adaptador do Asaas, com os mesmos eventos.
 */
@Component
@ConditionalOnProperty(name = "temandei.billing.gateway", havingValue = "fake", matchIfMissing = true)
class FakeGateway implements PaymentGateway {

    static final String SIGNATURE_HEADER = "X-Fake-Signature";
    private static final Duration TOLERANCE = Duration.ofMinutes(5);
    /** Quanto depois do fim do trial a cobranca nao paga vira atraso (o gateway real avisa sozinho no dia seguinte). */
    private static final Duration GRACE_AFTER_TRIAL = Duration.ofDays(1);

    private final GatewayStore store;
    private final Clock clock;
    private final JsonMapper json;
    private final byte[] secret;

    FakeGateway(GatewayStore store, Clock clock, JsonMapper json, @Value("${temandei.billing.webhook-secret}") String secret) {
        if (secret == null || secret.length() < 16) {
            throw new IllegalStateException("temandei.billing.webhook-secret precisa ter pelo menos 16 caracteres");
        }
        this.store = store;
        this.clock = clock;
        this.json = json;
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
    }

    // ------------------------------------------------------------------------------ porta

    @Override
    public SubscriptionRef createSubscription(NewSubscription request) {
        Instant now = clock.instant();
        String id = "sub_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        String customer = "cus_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        Instant trialEnds = now.plus(Duration.ofDays(request.trialDays()));
        store.db().client().sql("""
                        insert into fake_assinatura (id, cliente_id, cliente_nome, cliente_email, plano_codigo, estado, trial_ate,
                                                     proximo_vencimento)
                        values (:id, :cus, :nome, :email, :plano, :estado, :trial, :trial)""")
                .param("id", id).param("cus", customer).param("nome", request.customerName()).param("email", request.customerEmail())
                .param("plano", request.planCode()).param("estado", request.trialDays() > 0 ? "TRIAL" : "PAST_DUE")
                .param("trial", OffsetDateTime.ofInstant(trialEnds, ZoneOffset.UTC)).update();
        return new SubscriptionRef(id, customer);
    }

    @Override
    public void changePlan(String subscriptionId, String planCode) {
        store.db().client().sql("update fake_assinatura set plano_codigo = :p where id = :id")
                .param("p", planCode).param("id", subscriptionId).update();
    }

    @Override
    public void cancelSubscription(String subscriptionId) {
        // como o Asaas: remove a assinatura e AVISA por webhook (a aplicacao nao assume o cancelamento so por ter pedido)
        FakeGatewayControl.emit(store, clock, json, subscriptionId, EventTypes.SUBSCRIPTION_DELETED, clock.instant());
    }

    @Override
    public SubscriptionSnapshot fetchSubscription(String subscriptionId) {
        return store.db().client().sql("select estado, trial_ate, proximo_vencimento from fake_assinatura where id = :id")
                .param("id", subscriptionId)
                .query((rs, n) -> {
                    SubscriptionState state = SubscriptionState.valueOf(rs.getString(1));
                    OffsetDateTime trialUntil = rs.getObject(2, OffsetDateTime.class);
                    // trial vencido e nao pago: o gateway real ja teria avisado o atraso (a reconciliacao pega mesmo sem o webhook)
                    if (state == SubscriptionState.TRIAL && trialUntil != null
                            && clock.instant().isAfter(trialUntil.toInstant().plus(GRACE_AFTER_TRIAL))) {
                        state = SubscriptionState.PAST_DUE;
                    }
                    OffsetDateTime due = rs.getObject(3, OffsetDateTime.class);
                    return new SubscriptionSnapshot(subscriptionId, state, due == null ? null : due.toInstant());
                }).optional()
                .orElse(new SubscriptionSnapshot(subscriptionId, SubscriptionState.CANCELED, null));
    }

    @Override
    public GatewayEvent parseWebhook(String rawBody, Map<String, String> headers) {
        verify(rawBody, headers);
        JsonNode root;
        try {
            root = json.readTree(rawBody);
        } catch (RuntimeException e) {
            throw new InvalidWebhookException(Reason.BAD_PAYLOAD, "Corpo do webhook ilegivel");
        }
        String id = root.path("id").asString("");
        String type = root.path("event").asString("");
        String subscription = firstNonBlank(root.path("payment").path("subscription").asString(""),
                root.path("invoice").path("subscription").asString(""), root.path("subscription").path("id").asString(""));
        String created = root.path("dateCreated").asString("");
        if (id.isBlank() || type.isBlank() || created.isBlank()) {
            throw new InvalidWebhookException(Reason.BAD_PAYLOAD, "Webhook sem id, evento ou data");
        }
        try {
            return new GatewayEvent(id, type, subscription.isBlank() ? null : subscription, Instant.parse(created));
        } catch (RuntimeException e) {
            throw new InvalidWebhookException(Reason.BAD_PAYLOAD, "Data do webhook invalida");
        }
    }

    // ------------------------------------------------------------------------------- assinatura

    /** Cabecalho {@code t=<epoch>,v1=<hmac-sha256(segredo, t + "." + corpo)>}; recusa assinatura errada e mensagem velha demais. */
    String sign(String body, Instant at) {
        long t = at.getEpochSecond();
        return "t=" + t + ",v1=" + hmac(t + "." + body);
    }

    private void verify(String body, Map<String, String> headers) {
        String header = headers.entrySet().stream().filter(e -> e.getKey().equalsIgnoreCase(SIGNATURE_HEADER))
                .map(Map.Entry::getValue).findFirst().orElse("");
        String t = null;
        String v1 = null;
        for (String part : header.split(",")) {
            String[] pair = part.trim().split("=", 2);
            if (pair.length == 2 && pair[0].equals("t")) {
                t = pair[1];
            } else if (pair.length == 2 && pair[0].equals("v1")) {
                v1 = pair[1];
            }
        }
        if (t == null || v1 == null) {
            throw new InvalidWebhookException(Reason.BAD_SIGNATURE, "Webhook sem assinatura");
        }
        long seconds;
        try {
            seconds = Long.parseLong(t);
        } catch (NumberFormatException e) {
            throw new InvalidWebhookException(Reason.BAD_SIGNATURE, "Assinatura invalida");
        }
        boolean fresh = Duration.between(Instant.ofEpochSecond(seconds), clock.instant()).abs().compareTo(TOLERANCE) <= 0;
        boolean valid = MessageDigest.isEqual(hmac(t + "." + body).getBytes(StandardCharsets.UTF_8), v1.getBytes(StandardCharsets.UTF_8));
        if (!valid || !fresh) {
            throw new InvalidWebhookException(Reason.BAD_SIGNATURE, "Assinatura invalida ou mensagem velha demais");
        }
    }

    private String hmac(String text) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(text.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String firstNonBlank(String... values) {
        for (String value : values) {
            if (value != null && !value.isBlank()) {
                return value;
            }
        }
        return "";
    }
}
