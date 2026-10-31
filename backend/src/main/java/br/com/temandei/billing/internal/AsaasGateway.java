package br.com.temandei.billing.internal;

import java.io.IOException;
import java.math.BigDecimal;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import br.com.temandei.billing.GatewayException;
import br.com.temandei.billing.GatewayException.Kind;
import br.com.temandei.billing.InvalidWebhookException;
import br.com.temandei.billing.InvalidWebhookException.Reason;
import br.com.temandei.billing.PaymentGateway;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;

/**
 * Adaptador do Asaas (API v3). O que ele faz, e por que:
 * <ul>
 *   <li><b>Cobranca por fatura</b>: a assinatura e mensal com {@code billingType=UNDEFINED}; o escritorio paga a fatura que o Asaas
 *       envia por e-mail (e que a tela Assinatura abre) por Pix, boleto ou cartao. O TeMandei nunca ve nem guarda dado de cartao.</li>
 *   <li><b>Teste gratis</b>: o Asaas nao tem trial; o primeiro vencimento e o ultimo dia do teste.</li>
 *   <li><b>Webhook</b>: autenticado pelo cabecalho {@code asaas-access-token} (o token que voce cadastra no painel do Asaas);
 *       o {@code id} do evento e a chave de idempotencia e o horario do evento ({@code dateCreated}) vem no fuso de Brasilia.</li>
 *   <li><b>Reconciliacao</b>: o estado da assinatura sai das cobrancas dela (alguma atrasada, alguma paga) e nao so do status da
 *       assinatura, que continua "ativa" mesmo com fatura vencida.</li>
 * </ul>
 * Sem chave de API ({@code temandei.billing.asaas.api-key}) o bean existe, mas {@link #configured()} e falso e toda chamada falha com
 * {@code NOT_CONFIGURED}: o escritorio usa o teste gratis e a tela avisa que assinar nao esta disponivel neste ambiente.
 */
@Component
class AsaasGateway implements PaymentGateway {

    static final String TOKEN_HEADER = "asaas-access-token";
    static final String SANDBOX_URL = "https://api-sandbox.asaas.com/v3";
    private static final Logger LOG = LoggerFactory.getLogger(AsaasGateway.class);
    private static final ZoneId ASAAS_ZONE = ZoneId.of("America/Sao_Paulo");
    private static final DateTimeFormatter ASAAS_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final int PAGE = 100;

    private final JsonMapper json;
    private final String apiKey;
    private final String webhookToken;
    private final RestClient http;

    AsaasGateway(JsonMapper json,
                 @Value("${temandei.billing.asaas.api-key:}") String apiKey,
                 @Value("${temandei.billing.asaas.base-url:" + SANDBOX_URL + "}") String baseUrl,
                 @Value("${temandei.billing.asaas.webhook-token:}") String webhookToken) {
        this.json = json;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.webhookToken = webhookToken == null ? "" : webhookToken.trim();
        if (this.apiKey.isEmpty()) {
            LOG.warn("Asaas sem chave de API (temandei.billing.asaas.api-key): os escritorios usam o teste gratis, mas nao conseguem assinar");
        } else {
            checkEnvironment(this.apiKey, baseUrl);
            if (this.webhookToken.length() < 32) {
                LOG.warn("temandei.billing.asaas.webhook-token ausente ou curto (minimo 32): os webhooks do Asaas serao recusados e o estado "
                        + "das assinaturas so se atualiza pela reconciliacao");
            }
        }
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build());
        factory.setReadTimeout(Duration.ofSeconds(15));
        this.http = RestClient.builder().baseUrl(baseUrl).requestFactory(factory)
                .defaultHeader("access_token", this.apiKey)
                .defaultHeader("User-Agent", "TeMandei/1.0 (temandei.com.br)")
                .build();
    }

    /** Chave de producao com endereco de teste (ou o contrario) e erro de configuracao: melhor falhar na subida do que cobrar errado. */
    static void checkEnvironment(String apiKey, String baseUrl) {
        boolean sandboxUrl = baseUrl.contains("sandbox");
        boolean prodKey = apiKey.startsWith("$aact_prod_");
        boolean sandboxKey = apiKey.startsWith("$aact_hmlg_");
        if (!prodKey && !sandboxKey) {
            throw new IllegalStateException("temandei.billing.asaas.api-key nao parece uma chave do Asaas ($aact_prod_... ou $aact_hmlg_...)");
        }
        if (!baseUrl.contains("asaas.com")) {
            return; // endereco proprio (um proxy, um servidor de teste): nao ha o que comparar
        }
        if (prodKey && sandboxUrl || sandboxKey && !sandboxUrl) {
            throw new IllegalStateException("A chave do Asaas e o endereco (temandei.billing.asaas.base-url) sao de ambientes diferentes: "
                    + "chave $aact_hmlg_ com " + SANDBOX_URL + ", chave $aact_prod_ com https://api.asaas.com/v3");
        }
    }

    @Override
    public boolean configured() {
        return !apiKey.isEmpty();
    }

    // ---------------------------------------------------------------------------------- cliente e assinatura

    @Override
    public String findOrCreateCustomer(NewCustomer customer) {
        JsonNode found = get("/customers?externalReference=" + enc(customer.externalReference()) + "&limit=1");
        for (JsonNode existing : found.path("data")) {
            if (!existing.path("deleted").asBoolean(false) && !existing.path("id").asString("").isBlank()) {
                return existing.path("id").asString();
            }
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("name", customer.name());
        body.put("cpfCnpj", customer.document());
        body.put("email", customer.email());
        body.put("externalReference", customer.externalReference());
        return idOf(send(HttpMethod.POST, "/customers", body));
    }

    @Override
    public String createSubscription(NewSubscription request) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("customer", request.customerId());
        body.put("billingType", "UNDEFINED");
        body.put("value", BigDecimal.valueOf(request.valueCents(), 2));
        body.put("nextDueDate", request.firstDueDate().toString());
        body.put("cycle", "MONTHLY");
        body.put("description", request.description());
        body.put("externalReference", request.externalReference());
        return idOf(send(HttpMethod.POST, "/subscriptions", body));
    }

    @Override
    public void changePlan(String subscriptionId, int valueCents, String description) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("value", BigDecimal.valueOf(valueCents, 2));
        body.put("description", description);
        body.put("updatePendingPayments", false);
        send(HttpMethod.PUT, "/subscriptions/" + enc(subscriptionId), body);
    }

    @Override
    public void cancelSubscription(String subscriptionId) {
        try {
            send(HttpMethod.DELETE, "/subscriptions/" + enc(subscriptionId), null);
        } catch (GatewayException e) {
            if (e.kind() != Kind.NOT_FOUND) {
                throw e;
            }
        }
    }

    // ------------------------------------------------------------------------------------------- consulta

    @Override
    public SubscriptionSnapshot fetchSubscription(String subscriptionId) {
        JsonNode sub;
        try {
            sub = get("/subscriptions/" + enc(subscriptionId));
        } catch (GatewayException e) {
            if (e.kind() == Kind.NOT_FOUND) {
                return new SubscriptionSnapshot(subscriptionId, SubscriptionState.CANCELED, null);
            }
            throw e;
        }
        List<PaymentInfo> charges = new ArrayList<>();
        for (JsonNode payment : payments(subscriptionId)) {
            charges.add(new PaymentInfo(payment.path("status").asString(""), payment.path("dueDate").asString("")));
        }
        SubscriptionState state = stateOf(sub.path("deleted").asBoolean(false), sub.path("status").asString(""), charges);
        String next = sub.path("nextDueDate").asString("");
        Instant nextDue = next.isBlank() ? null : LocalDate.parse(next).atStartOfDay(ASAAS_ZONE).toInstant();
        return new SubscriptionSnapshot(subscriptionId, state, nextDue);
    }

    /** Uma cobranca da assinatura: o status do Asaas e o vencimento (aaaa-mm-dd). */
    record PaymentInfo(String status, String dueDate) {
    }

    private static final java.util.Set<String> PAID = java.util.Set.of("RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH");
    /** O dinheiro voltou ou esta voltando: estorno (pedido ou em andamento), chargeback e a espera de reversao dele. */
    private static final java.util.Set<String> REVERSED = java.util.Set.of("REFUNDED", "REFUND_REQUESTED", "REFUND_IN_PROGRESS",
            "CHARGEBACK_REQUESTED", "CHARGEBACK_DISPUTE", "AWAITING_CHARGEBACK_REVERSAL");

    /**
     * O estado do dominio a partir do que o Asaas informa. Fatura atrasada vence tudo; senao vale a cobranca MAIS RECENTE que ja foi
     * decidida: paga (e a assinatura ativa) = ativa; estornada ou contestada = atrasada (so leitura). Assim um estorno antigo nao derruba
     * quem ja pagou depois, e um chargeback revertido a favor volta a "paga" e reativa. Sem nenhuma decidida, ainda e o periodo de teste
     * (so ha fatura em aberto). Assinatura apagada e o unico caso que cancela: inativa ou expirada fica como atrasada (so leitura),
     * porque cancelar inicia a exclusao do escritorio.
     */
    static SubscriptionState stateOf(boolean deleted, String subscriptionStatus, List<PaymentInfo> payments) {
        if (deleted) {
            return SubscriptionState.CANCELED;
        }
        if (payments.stream().anyMatch(p -> p.status().equals("OVERDUE"))) {
            return SubscriptionState.PAST_DUE;
        }
        PaymentInfo latest = payments.stream().filter(p -> PAID.contains(p.status()) || REVERSED.contains(p.status()))
                .max(Comparator.comparing(PaymentInfo::dueDate)).orElse(null);
        if (latest != null) {
            if (REVERSED.contains(latest.status())) {
                return SubscriptionState.PAST_DUE;
            }
            return "ACTIVE".equals(subscriptionStatus) || subscriptionStatus.isEmpty() ? SubscriptionState.ACTIVE : SubscriptionState.PAST_DUE;
        }
        return "INACTIVE".equals(subscriptionStatus) || "EXPIRED".equals(subscriptionStatus) ? SubscriptionState.PAST_DUE : SubscriptionState.TRIAL;
    }

    @Override
    public Optional<String> openInvoiceUrl(String subscriptionId) {
        return payments(subscriptionId).stream()
                .filter(p -> p.path("status").asString("").equals("OVERDUE") || p.path("status").asString("").equals("PENDING"))
                .filter(p -> !p.path("invoiceUrl").asString("").isBlank())
                .min(Comparator.comparing((JsonNode p) -> p.path("status").asString("").equals("OVERDUE") ? 0 : 1)
                        .thenComparing(p -> p.path("dueDate").asString("")))
                .map(p -> p.path("invoiceUrl").asString());
    }

    private List<JsonNode> payments(String subscriptionId) {
        JsonNode list = get("/subscriptions/" + enc(subscriptionId) + "/payments?limit=" + PAGE);
        List<JsonNode> out = new ArrayList<>();
        list.path("data").forEach(out::add);
        return out;
    }

    // ----------------------------------------------------------------------------------------------- webhook

    @Override
    public GatewayEvent parseWebhook(String rawBody, Map<String, String> headers) {
        String received = headers.entrySet().stream().filter(e -> e.getKey().equalsIgnoreCase(TOKEN_HEADER))
                .map(Map.Entry::getValue).findFirst().orElse("");
        boolean valid = webhookToken.length() >= 32
                && MessageDigest.isEqual(webhookToken.getBytes(StandardCharsets.UTF_8), received.getBytes(StandardCharsets.UTF_8));
        if (!valid) {
            throw new InvalidWebhookException(Reason.BAD_SIGNATURE, "Token do webhook invalido");
        }
        JsonNode root;
        try {
            root = json.readTree(rawBody);
        } catch (RuntimeException e) {
            throw new InvalidWebhookException(Reason.BAD_PAYLOAD, "Corpo do webhook ilegivel");
        }
        String id = root.path("id").asString("");
        String type = root.path("event").asString("");
        String subscription = firstNonBlank(root.path("payment").path("subscription").asString(""),
                root.path("subscription").path("id").asString(""));
        String created = root.path("dateCreated").asString("");
        if (id.isBlank() || type.isBlank() || created.isBlank()) {
            throw new InvalidWebhookException(Reason.BAD_PAYLOAD, "Webhook sem id, evento ou data");
        }
        try {
            return new GatewayEvent(id, type, subscription.isBlank() ? null : subscription, parseTime(created));
        } catch (RuntimeException e) {
            throw new InvalidWebhookException(Reason.BAD_PAYLOAD, "Data do webhook invalida");
        }
    }

    /** O Asaas manda {@code yyyy-MM-dd HH:mm:ss} no horario de Brasilia; aceita tambem ISO-8601 com fuso. */
    static Instant parseTime(String text) {
        if (text.contains("T")) {
            return Instant.parse(text);
        }
        return LocalDateTime.parse(text, ASAAS_TIME).atZone(ASAAS_ZONE).toInstant();
    }

    // ------------------------------------------------------------------------------------------------ HTTP

    private JsonNode get(String path) {
        return send(HttpMethod.GET, path, null);
    }

    private JsonNode send(HttpMethod method, String path, Object body) {
        if (!configured()) {
            throw new GatewayException(Kind.NOT_CONFIGURED, "O Asaas nao esta configurado neste ambiente");
        }
        try {
            RestClient.RequestBodySpec spec = http.method(method).uri(path).accept(MediaType.APPLICATION_JSON);
            if (body != null) {
                spec = spec.contentType(MediaType.APPLICATION_JSON).body(json.writeValueAsString(body));
            }
            return spec.exchange((request, response) -> {
                int status = response.getStatusCode().value();
                String text = new String(response.getBody().readAllBytes(), StandardCharsets.UTF_8);
                if (status >= 200 && status < 300) {
                    return text.isBlank() ? json.createObjectNode() : json.readTree(text);
                }
                throw failure(status, text);
            });
        } catch (ResourceAccessException e) {
            throw new GatewayException(Kind.UNAVAILABLE, "Asaas fora do ar ou sem resposta", e);
        } catch (GatewayException e) {
            throw e;
        } catch (RuntimeException e) {
            if (e.getCause() instanceof IOException) {
                throw new GatewayException(Kind.UNAVAILABLE, "Asaas fora do ar ou sem resposta", e);
            }
            throw e;
        }
    }

    /**
     * 400 com {@code errors[].description} e recusa de dados (o texto do Asaas ja vem em portugues); 401/403 e erro nosso de
     * configuracao (chave errada); 404 e "nao existe"; 429 e 5xx valem uma nova tentativa depois. Nada da resposta alem da descricao
     * dos erros e registrado, e a chave de API nunca.
     */
    private GatewayException failure(int status, String body) {
        if (status == 429 || status >= 500) {
            return new GatewayException(Kind.UNAVAILABLE, "Asaas respondeu " + status);
        }
        if (status == 401 || status == 403) {
            LOG.error("O Asaas recusou a chave de API ({}). Confira temandei.billing.asaas.api-key e o ambiente (sandbox ou producao).", status);
            return new GatewayException(Kind.UNAVAILABLE, "Asaas recusou a chave de API (" + status + ")");
        }
        if (status == 404) {
            return new GatewayException(Kind.NOT_FOUND, "Asaas nao encontrou o que foi pedido");
        }
        String description = descriptions(body);
        return new GatewayException(Kind.REJECTED, description.isBlank() ? "O Asaas recusou os dados enviados." : description);
    }

    private String descriptions(String body) {
        try {
            List<String> out = new ArrayList<>();
            json.readTree(body).path("errors").forEach(e -> {
                String text = e.path("description").asString("");
                if (!text.isBlank()) {
                    out.add(text);
                }
            });
            return String.join(" ", out);
        } catch (RuntimeException e) {
            return "";
        }
    }

    private static String idOf(JsonNode node) {
        String id = node.path("id").asString("");
        if (id.isBlank()) {
            throw new GatewayException(Kind.UNAVAILABLE, "Resposta do Asaas sem id");
        }
        return id;
    }

    private static String enc(String value) {
        return java.net.URLEncoder.encode(value, StandardCharsets.UTF_8);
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
