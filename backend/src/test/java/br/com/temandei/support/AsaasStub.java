package br.com.temandei.support;

import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ConcurrentHashMap;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * O Asaas, so para testes: um servidor HTTP local que fala o suficiente da API v3 (clientes, assinaturas, cobrancas da assinatura) para
 * exercitar o {@code AsaasGateway} de verdade, pela rede, sem tocar no sandbox. NAO e um gateway de mentira da aplicacao: a aplicacao
 * so conhece o Asaas; isto vive na pasta de testes.
 * <p>
 * Confere a chave ({@code access_token}) e o {@code User-Agent}, valida o minimo que o Asaas valida (nome e CPF/CNPJ do cliente) e
 * guarda tudo o que recebeu em {@link #requests()}. Os testes mexem no estado do "outro lado" com {@link #pay}, {@link #markOverdue}
 * e {@link #fail}, e montam webhooks no formato do Asaas com {@link #webhook}.
 */
public final class AsaasStub {

    public static final String API_KEY = "$aact_hmlg_chave-de-teste-0000000000000000";
    public static final String WEBHOOK_TOKEN = "token-de-teste-do-webhook-do-asaas-0123456789";
    private static final ZoneId BRASILIA = ZoneId.of("America/Sao_Paulo");
    private static final DateTimeFormatter ASAAS_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final AsaasStub INSTANCE = new AsaasStub();

    public record Customer(String id, String name, String cpfCnpj, String email, String externalReference) {
    }

    public static final class Subscription {
        public final String id;
        public final String customer;
        public volatile BigDecimal value;
        public final String nextDueDate;
        public final String billingType;
        public final String cycle;
        public volatile String description;
        public final String externalReference;
        public volatile boolean deleted;
        public volatile Boolean lastUpdatePending;

        Subscription(String id, String customer, BigDecimal value, String nextDueDate, String billingType, String cycle, String description,
                     String externalReference) {
            this.id = id;
            this.customer = customer;
            this.value = value;
            this.nextDueDate = nextDueDate;
            this.billingType = billingType;
            this.cycle = cycle;
            this.description = description;
            this.externalReference = externalReference;
        }
    }

    public static final class Payment {
        public final String id;
        public final String subscription;
        public volatile String status;
        public final String dueDate;

        Payment(String id, String subscription, String status, String dueDate) {
            this.id = id;
            this.subscription = subscription;
            this.status = status;
            this.dueDate = dueDate;
        }
    }

    public record Request(String method, String path, String body) {
    }

    private record Failure(String method, String pathContains, int status, String body, int[] remaining) {
    }

    private final JsonMapper json = JsonMapper.builder().build();
    private final Map<String, Customer> customers = new ConcurrentHashMap<>();
    private final Map<String, Subscription> subscriptions = new ConcurrentHashMap<>();
    private final Map<String, Payment> payments = new ConcurrentHashMap<>();
    private final List<Request> requests = new CopyOnWriteArrayList<>();
    private final List<Failure> failures = new CopyOnWriteArrayList<>();
    private final HttpServer server;

    private AsaasStub() {
        try {
            server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        server.createContext("/v3", this::handle);
        server.setExecutor(java.util.concurrent.Executors.newCachedThreadPool(r -> {
            Thread t = new Thread(r, "asaas-stub");
            t.setDaemon(true);
            return t;
        }));
        server.start();
    }

    public static AsaasStub instance() {
        return INSTANCE;
    }

    public String baseUrl() {
        return "http://127.0.0.1:" + server.getAddress().getPort() + "/v3";
    }

    // ---------------------------------------------------------------------------------------- controle

    public List<Request> requests() {
        return List.copyOf(requests);
    }

    /** Pedidos feitos ate agora com este metodo cujo caminho contem o trecho. */
    public List<Request> requests(String method, String pathContains) {
        return requests.stream().filter(r -> r.method().equals(method) && r.path().contains(pathContains)).toList();
    }

    public Subscription subscription(String id) {
        return subscriptions.get(id);
    }

    public Customer customer(String id) {
        return customers.get(id);
    }

    public List<Customer> customersOf(String externalReference) {
        return customers.values().stream().filter(c -> externalReference.equals(c.externalReference())).toList();
    }

    public List<Payment> paymentsOf(String subscriptionId) {
        return payments.values().stream().filter(p -> p.subscription.equals(subscriptionId)).toList();
    }

    /** O cliente pagou: as cobrancas em aberto da assinatura ficam recebidas. */
    public void pay(String subscriptionId) {
        paymentsOf(subscriptionId).stream().filter(p -> p.status.equals("PENDING") || p.status.equals("OVERDUE")).forEach(p -> p.status = "RECEIVED");
    }

    /** O dinheiro voltou: as cobrancas pagas da assinatura ficam estornadas. */
    public void markRefunded(String subscriptionId) {
        paymentsOf(subscriptionId).stream().filter(p -> p.status.equals("RECEIVED")).forEach(p -> p.status = "REFUNDED");
    }

    /** O estorno ou a contestacao foi revertido a favor de quem cobrou: a cobranca volta a recebida. */
    public void undoReversal(String subscriptionId) {
        paymentsOf(subscriptionId).stream().filter(p -> p.status.equals("REFUNDED") || p.status.equals("CHARGEBACK_REQUESTED"))
                .forEach(p -> p.status = "RECEIVED");
    }

    /** O banco do pagador contestou a compra. */
    public void markChargeback(String subscriptionId) {
        paymentsOf(subscriptionId).stream().filter(p -> p.status.equals("RECEIVED")).forEach(p -> p.status = "CHARGEBACK_REQUESTED");
    }

    /** Passou do vencimento sem pagar. */
    public void markOverdue(String subscriptionId) {
        paymentsOf(subscriptionId).stream().filter(p -> p.status.equals("PENDING")).forEach(p -> p.status = "OVERDUE");
    }

    /** As proximas {@code times} chamadas com este metodo e caminho respondem {@code status} com este corpo. */
    public void fail(String method, String pathContains, int status, String body, int times) {
        failures.add(new Failure(method, pathContains, status, body, new int[] {times}));
    }

    public void clearFailures() {
        failures.clear();
    }

    // -------------------------------------------------------------------------------------- webhooks

    /** Corpo de webhook de cobranca no formato do Asaas ({@code dateCreated} no horario de Brasilia). */
    public String paymentWebhook(String eventId, String event, String subscriptionId, Instant at) {
        return "{\"id\":\"" + eventId + "\",\"event\":\"" + event + "\",\"dateCreated\":\"" + ASAAS_TIME.format(at.atZone(BRASILIA))
                + "\",\"account\":{\"id\":\"conta\",\"ownerId\":null},\"payment\":{\"object\":\"payment\",\"id\":\"pay_" + UUID.randomUUID()
                + "\",\"subscription\":\"" + subscriptionId + "\",\"status\":\"RECEIVED\",\"campoQueNaoConhecemos\":{\"a\":[1,2,3]}}}";
    }

    /** Corpo de webhook de assinatura (SUBSCRIPTION_DELETED etc.). */
    public String subscriptionWebhook(String eventId, String event, String subscriptionId, Instant at) {
        return "{\"id\":\"" + eventId + "\",\"event\":\"" + event + "\",\"dateCreated\":\"" + ASAAS_TIME.format(at.atZone(BRASILIA))
                + "\",\"account\":{\"id\":\"conta\"},\"subscription\":{\"object\":\"subscription\",\"id\":\"" + subscriptionId + "\",\"deleted\":true}}";
    }

    // ------------------------------------------------------------------------------------------- HTTP

    private void handle(HttpExchange exchange) throws IOException {
        String method = exchange.getRequestMethod();
        String path = exchange.getRequestURI().getRawPath().substring("/v3".length());
        String query = exchange.getRequestURI().getRawQuery();
        String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        requests.add(new Request(method, path + (query == null ? "" : "?" + query), body));
        try {
            if (!API_KEY.equals(exchange.getRequestHeaders().getFirst("access_token"))) {
                reply(exchange, 401, error("invalid_access_token", "A chave de API fornecida é inválida"));
                return;
            }
            if (exchange.getRequestHeaders().getFirst("User-Agent") == null) {
                reply(exchange, 400, error("invalid_action", "O User-Agent é obrigatório"));
                return;
            }
            for (Failure f : failures) {
                if (f.method().equals(method) && path.contains(f.pathContains()) && f.remaining()[0] > 0) {
                    f.remaining()[0]--;
                    reply(exchange, f.status(), f.body());
                    return;
                }
            }
            route(exchange, method, path, query, body);
        } catch (RuntimeException e) {
            reply(exchange, 500, "{\"errors\":[{\"code\":\"stub\",\"description\":\"" + e + "\"}]}");
        }
    }

    private void route(HttpExchange exchange, String method, String path, String query, String body) throws IOException {
        String[] parts = path.substring(1).split("/");
        if (parts[0].equals("customers")) {
            if (parts.length == 1 && method.equals("GET")) {
                String ref = param(query, "externalReference");
                List<Object> data = new ArrayList<>();
                customers.values().stream().filter(c -> ref == null || ref.equals(c.externalReference())).forEach(c -> data.add(customerJson(c)));
                reply(exchange, 200, list(data));
                return;
            }
            if (parts.length == 1 && method.equals("POST")) {
                createCustomer(exchange, json.readTree(body));
                return;
            }
        } else if (parts[0].equals("subscriptions")) {
            if (parts.length == 1 && method.equals("POST")) {
                createSubscription(exchange, json.readTree(body));
                return;
            }
            Subscription sub = parts.length >= 2 ? subscriptions.get(parts[1]) : null;
            if (parts.length >= 2 && sub == null) {
                reply(exchange, 404, error("invalid_action", "Registro não encontrado"));
                return;
            }
            if (parts.length == 2 && method.equals("GET")) {
                reply(exchange, 200, json.writeValueAsString(subscriptionJson(sub)));
                return;
            }
            if (parts.length == 2 && method.equals("PUT")) {
                JsonNode in = json.readTree(body);
                if (in.has("value")) {
                    sub.value = new BigDecimal(in.path("value").asString());
                }
                if (in.has("description")) {
                    sub.description = in.path("description").asString();
                }
                if (in.has("updatePendingPayments")) {
                    sub.lastUpdatePending = in.path("updatePendingPayments").asBoolean();
                }
                reply(exchange, 200, json.writeValueAsString(subscriptionJson(sub)));
                return;
            }
            if (parts.length == 2 && method.equals("DELETE")) {
                sub.deleted = true;
                paymentsOf(sub.id).stream().filter(p -> !p.status.equals("RECEIVED")).forEach(p -> p.status = "DELETED");
                reply(exchange, 200, "{\"deleted\":true,\"id\":\"" + sub.id + "\"}");
                return;
            }
            if (parts.length == 3 && parts[2].equals("payments") && method.equals("GET")) {
                List<Object> data = new ArrayList<>();
                paymentsOf(sub.id).stream().filter(p -> !p.status.equals("DELETED")).forEach(p -> data.add(paymentJson(p)));
                reply(exchange, 200, list(data));
                return;
            }
        }
        reply(exchange, 404, error("invalid_action", "Rota desconhecida no stub: " + method + " " + path));
    }

    private void createCustomer(HttpExchange exchange, JsonNode in) throws IOException {
        String name = in.path("name").asString("");
        String document = in.path("cpfCnpj").asString("");
        if (name.isBlank()) {
            reply(exchange, 400, error("invalid_object", "O campo name é obrigatório."));
            return;
        }
        if (document.isBlank()) {
            reply(exchange, 400, error("invalid_object", "O campo cpfCnpj é obrigatório."));
            return;
        }
        if (document.chars().distinct().count() == 1) {
            reply(exchange, 400, error("invalid_object", "O CPF/CNPJ informado é inválido."));
            return;
        }
        String id = "cus_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        Customer customer = new Customer(id, name, document, in.path("email").asString(""), in.path("externalReference").asString(""));
        customers.put(id, customer);
        reply(exchange, 200, json.writeValueAsString(customerJson(customer)));
    }

    private void createSubscription(HttpExchange exchange, JsonNode in) throws IOException {
        String customer = in.path("customer").asString("");
        if (!customers.containsKey(customer)) {
            reply(exchange, 400, error("invalid_customer", "Cliente inválido ou não encontrado."));
            return;
        }
        for (String required : List.of("billingType", "value", "nextDueDate", "cycle")) {
            if (!in.has(required)) {
                reply(exchange, 400, error("invalid_object", "O campo " + required + " é obrigatório."));
                return;
            }
        }
        String id = "sub_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        Subscription sub = new Subscription(id, customer, new BigDecimal(in.path("value").asString()), in.path("nextDueDate").asString(),
                in.path("billingType").asString(), in.path("cycle").asString(), in.path("description").asString(""),
                in.path("externalReference").asString(""));
        subscriptions.put(id, sub);
        // como o Asaas: a primeira cobranca ja existe (gerada ate 40 dias antes do vencimento) e fica pendente
        Payment first = new Payment("pay_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12), id, "PENDING", sub.nextDueDate);
        payments.put(first.id, first);
        reply(exchange, 200, json.writeValueAsString(subscriptionJson(sub)));
    }

    private Map<String, Object> customerJson(Customer c) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("object", "customer");
        out.put("id", c.id());
        out.put("name", c.name());
        out.put("cpfCnpj", c.cpfCnpj());
        out.put("email", c.email());
        out.put("externalReference", c.externalReference());
        out.put("deleted", false);
        return out;
    }

    private Map<String, Object> subscriptionJson(Subscription s) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("object", "subscription");
        out.put("id", s.id);
        out.put("customer", s.customer);
        out.put("value", s.value);
        out.put("nextDueDate", s.nextDueDate);
        out.put("cycle", s.cycle);
        out.put("billingType", s.billingType);
        out.put("description", s.description);
        out.put("status", "ACTIVE");
        out.put("deleted", s.deleted);
        out.put("externalReference", s.externalReference);
        return out;
    }

    private Map<String, Object> paymentJson(Payment p) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("object", "payment");
        out.put("id", p.id);
        out.put("subscription", p.subscription);
        out.put("status", p.status);
        out.put("dueDate", p.dueDate);
        out.put("invoiceUrl", "https://sandbox.asaas.com/i/" + p.id.substring(4));
        return out;
    }

    private String list(List<Object> data) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("object", "list");
        out.put("hasMore", false);
        out.put("totalCount", data.size());
        out.put("limit", 100);
        out.put("offset", 0);
        out.put("data", data);
        return json.writeValueAsString(out);
    }

    private static String error(String code, String description) {
        return "{\"errors\":[{\"code\":\"" + code + "\",\"description\":\"" + description + "\"}]}";
    }

    private static String param(String query, String name) {
        if (query == null) {
            return null;
        }
        for (String pair : query.split("&")) {
            String[] kv = pair.split("=", 2);
            if (kv[0].equals(name) && kv.length == 2) {
                return URLDecoder.decode(kv[1], StandardCharsets.UTF_8);
            }
        }
        return null;
    }

    private static void reply(HttpExchange exchange, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        try (var out = exchange.getResponseBody()) {
            out.write(bytes);
        }
    }
}
