package br.com.temandei.billing.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.billing.PaymentGateway.EventTypes;
import br.com.temandei.notifications.EmailSender.EmailMessage;
import br.com.temandei.support.ApiClient;
import br.com.temandei.support.AsaasStub;
import br.com.temandei.support.MutableClock;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.RecordingEmailConfig;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * Assinatura, Asaas e limites por plano, de ponta a ponta. O Asaas e o {@link AsaasStub} (um servidor HTTP local que fala a API v3),
 * entao o adaptador real conversa pela rede; os webhooks sao entregues por HTTP ao endpoint real, no formato do Asaas, e o tempo e
 * controlado por {@link MutableClock}.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import({RecordingEmailConfig.class, BillingIntegrationTest.TestClock.class})
class BillingIntegrationTest extends PostgresTestBase {

    private static final Instant T0 = Instant.parse("2026-10-19T15:00:00Z");
    private static final String TEST_PLAN = "TESTE10";
    /** CNPJ com digitos verificadores corretos (o do exemplo classico). */
    private static final String CNPJ = "11.222.333/0001-81";
    private static final AsaasStub ASAAS = AsaasStub.instance();

    @TestConfiguration
    static class TestClock {
        @Bean
        @Primary
        MutableClock billingClock() {
            return new MutableClock(T0);
        }
    }

    @DynamicPropertySource
    static void asaas(DynamicPropertyRegistry registry) {
        registry.add("temandei.billing.asaas.api-key", () -> AsaasStub.API_KEY);
        registry.add("temandei.billing.asaas.base-url", ASAAS::baseUrl);
        registry.add("temandei.billing.asaas.webhook-token", () -> AsaasStub.WEBHOOK_TOKEN);
        // estes testes exercitam os limites de usuarios e armazenamento por plano (ADR 0040: desligados por padrao)
        registry.add("temandei.billing.limit-users-and-storage", () -> "true");
    }

    @LocalServerPort
    int port;

    @Autowired
    MutableClock clock;

    @Autowired
    GatewayProcessor processor;

    @BeforeEach
    void reset() {
        clock.set(T0);
        ASAAS.clearFailures();
    }

    @AfterAll
    static void dropTestPlan() throws SQLException {
        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD); PreparedStatement ps = db.prepareStatement(
                "delete from plano where codigo = ? and not exists (select 1 from assinatura where plano_codigo = ?)")) {
            ps.setString(1, TEST_PLAN);
            ps.setString(2, TEST_PLAN);
            ps.executeUpdate();
        }
    }

    // ------------------------------------------------------------------------------------ montagem

    /** {@code gatewayId} e nulo enquanto o escritorio nao assinou (so teste gratis). */
    private record Tenant(Office office, UUID officeId, String gatewayId) {
    }

    private Tenant tenant() {
        Office office = TestOffices.newOffice(port);
        UUID id = query("select id from escritorio where nome = ?", rs -> {
            rs.next();
            return rs.getObject(1, UUID.class);
        }, office.officeName());
        return new Tenant(office, id, null);
    }

    /** Um escritorio que ja informou o CNPJ e assinou o plano Essencial (a assinatura existe no Asaas, ainda no teste gratis). */
    private Tenant subscribed() {
        Tenant t = tenant();
        login(t.office());
        assertThat(t.office().api().put("/api/assinatura/dados-de-cobranca", Map.of("documento", CNPJ)).status()).isEqualTo(200);
        ApiClient.Response created = t.office().api().post("/api/assinatura/assinar", Map.of("plano", "ESSENCIAL"));
        assertThat(created.status()).as(created.raw()).isEqualTo(200);
        return new Tenant(t.office(), t.officeId(), gatewayIdOf(t.officeId()));
    }

    private static String gatewayIdOf(UUID officeId) {
        return query("select gateway_assinatura_id from assinatura where escritorio_id = ?", rs -> {
            rs.next();
            return rs.getString(1);
        }, officeId);
    }

    private String url() {
        return "/api/webhooks/gateway";
    }

    private ApiClient.Response post(String body, String token) {
        return new ApiClient(port).postRaw(url(), body, token == null ? Map.of() : Map.of("asaas-access-token", token));
    }

    /** O Asaas avisa (assinado com o token) e a aplicacao processa a fila. */
    private void emit(Tenant t, String type, Instant at) {
        String body = EventTypes.SUBSCRIPTION_DELETED.equals(type)
                ? ASAAS.subscriptionWebhook("evt_" + UUID.randomUUID(), type, t.gatewayId(), at)
                : ASAAS.paymentWebhook("evt_" + UUID.randomUUID(), type, t.gatewayId(), at);
        assertThat(post(body, AsaasStub.WEBHOOK_TOKEN).status()).isEqualTo(200);
        processor.processPending();
    }

    private void emit(Tenant t, String type) {
        emit(t, type, clock.instant());
    }

    private String status(Tenant t) {
        return query("select status from assinatura where escritorio_id = ?", rs -> {
            rs.next();
            return rs.getString(1);
        }, t.officeId());
    }

    private JsonView view(Tenant t) {
        login(t.office());
        ApiClient.Response response = t.office().api().get("/api/assinatura");
        assertThat(response.status()).as(response.raw()).isEqualTo(200);
        return new JsonView(response.body());
    }

    private record JsonView(tools.jackson.databind.JsonNode body) {
        String status() {
            return body.path("status").asString("");
        }
    }

    private void login(Office office) {
        assertThat(office.api().post("/api/auth/login", Map.of("email", office.email(), "senha", TestOffices.PASSWORD)).status()).isEqualTo(200);
    }

    private Map<String, Object> client(String name) {
        return Map.of("nome", name, "etiquetas", List.of(), "contatos", List.of(Map.of("nome", "Contato", "email", "c-" + UUID.randomUUID() + "@teste.com")));
    }

    private String template(Office office) {
        ApiClient.Response created = office.api().post("/api/modelos", Map.of("nome", "Modelo " + UUID.randomUUID(), "categoria", "OUTRO",
                "prazoPadraoDias", 7, "itens", List.of(Map.of("titulo", "Extrato", "instrucao", "Baixe", "tipo", "TEXTO", "obrigatorio", true))));
        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        return created.text("id");
    }

    private ApiClient.Response request(Office office, String clientId, String templateId) {
        return office.api().post("/api/solicitacoes", Map.of("clienteId", clientId, "modeloId", templateId, "lembretesAutomaticos", false));
    }

    private String newClient(Office office, String name) {
        ApiClient.Response created = office.api().post("/api/clientes", client(name));
        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        return created.text("id");
    }

    private static List<EmailMessage> mailTo(String address) {
        return RecordingEmailConfig.SENT.stream().filter(m -> m.to().equalsIgnoreCase(address)).toList();
    }

    private void usePlan(Tenant t, String plan) {
        execute("update assinatura set plano_codigo = ? where escritorio_id = ?", plan, t.officeId());
    }

    private static void ensureTestPlan() {
        execute("insert into plano (codigo, nome, preco_centavos, clientes_ativos, usuarios, armazenamento_mb, ordem) "
                + "values (?, 'Teste', 100, 10, 3, 1, 99) on conflict do nothing", TEST_PLAN);
    }

    // ------------------------------------------------------------------------------ banco (sistema)

    private static <T> T query(String sql, SqlReader<T> reader, Object... args) {
        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD); PreparedStatement ps = db.prepareStatement(sql)) {
            for (int i = 0; i < args.length; i++) {
                ps.setObject(i + 1, args[i]);
            }
            try (ResultSet rs = ps.executeQuery()) {
                return reader.read(rs);
            }
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    private static void execute(String sql, Object... args) {
        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD); PreparedStatement ps = db.prepareStatement(sql)) {
            for (int i = 0; i < args.length; i++) {
                ps.setObject(i + 1, args[i]);
            }
            ps.executeUpdate();
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    private interface SqlReader<T> {
        T read(ResultSet rs) throws SQLException;
    }

    private static int count(String sql, Object... args) {
        return query(sql, rs -> {
            rs.next();
            return rs.getInt(1);
        }, args);
    }

    // ================================================================================= teste e assinar

    @Test
    void aNewOfficeStartsAFourteenDayTrialWithNothingCreatedAtAsaasYet() {
        Tenant t = tenant();

        JsonView view = view(t);
        assertThat(view.status()).isEqualTo("TRIAL");
        assertThat(view.body().path("liberada").asBoolean(false)).isTrue();
        assertThat(view.body().path("diasDeTrial").asInt()).isEqualTo(14);
        assertThat(view.body().path("plano").path("codigo").asString("")).isEqualTo("ESSENCIAL");
        assertThat(view.body().path("planos").size()).isGreaterThanOrEqualTo(3);
        assertThat(view.body().path("uso").path("usuarios").path("usado").asInt()).isEqualTo(1);
        assertThat(view.body().path("uso").path("clientes").path("limite").asInt()).isEqualTo(50);
        assertThat(view.body().path("temGateway").asBoolean(true)).isFalse();
        assertThat(view.body().path("pagamentoDisponivel").asBoolean(false)).isTrue();
        assertThat(view.body().path("documentoCobranca").isNull()).isTrue();
        assertThat(ASAAS.customersOf(t.officeId().toString())).as("nenhum cliente no Asaas antes de assinar").isEmpty();
        assertThat(gatewayIdOf(t.officeId())).isNull();
    }

    @Test
    void subscribingNeedsAValidTaxIdAndCreatesTheCustomerAndTheMonthlySubscriptionDueOnTheLastTrialDay() {
        Tenant t = tenant();
        login(t.office());

        ApiClient.Response noDocument = t.office().api().post("/api/assinatura/assinar", Map.of("plano", "ESSENCIAL"));
        assertThat(noDocument.status()).isEqualTo(409);
        assertThat(noDocument.text("code")).isEqualTo("DADOS_DE_COBRANCA_PENDENTES");
        ApiClient.Response invalid = t.office().api().put("/api/assinatura/dados-de-cobranca", Map.of("documento", "11.222.333/0001-82"));
        assertThat(invalid.status()).isEqualTo(400);
        assertThat(invalid.text("code")).isEqualTo("DOCUMENTO_INVALIDO");
        ApiClient.Response saved = t.office().api().put("/api/assinatura/dados-de-cobranca", Map.of("documento", CNPJ));
        assertThat(saved.status()).as(saved.raw()).isEqualTo(200);
        assertThat(saved.text("documentoCobranca")).isEqualTo(CNPJ);

        ApiClient.Response created = t.office().api().post("/api/assinatura/assinar", Map.of("plano", "ESSENCIAL"));
        assertThat(created.status()).as(created.raw()).isEqualTo(200);
        assertThat(created.text("status")).as("continua no teste gratis").isEqualTo("TRIAL");
        assertThat(created.body().path("temGateway").asBoolean(false)).isTrue();

        String gatewayId = gatewayIdOf(t.officeId());
        AsaasStub.Subscription sub = ASAAS.subscription(gatewayId);
        assertThat(sub.billingType).as("o cliente escolhe Pix, boleto ou cartao na fatura").isEqualTo("UNDEFINED");
        assertThat(sub.cycle).isEqualTo("MONTHLY");
        assertThat(sub.value).isEqualByComparingTo("49.00");
        assertThat(sub.nextDueDate).as("o 1o vencimento e o ultimo dia do teste (14 dias a partir de 19/10)").isEqualTo("2026-11-02");
        assertThat(sub.externalReference).isEqualTo(t.officeId().toString());
        AsaasStub.Customer customer = ASAAS.customer(sub.customer);
        assertThat(customer.cpfCnpj()).as("so letras e numeros").isEqualTo("11222333000181");
        assertThat(customer.email()).isEqualTo(t.office().email());
        assertThat(customer.externalReference()).isEqualTo(t.officeId().toString());
        assertThat(ASAAS.requests().stream().filter(r -> r.method().equals("POST") && r.path().equals("/subscriptions")).findFirst().orElseThrow().body())
                .as("nada de cartao na chamada").doesNotContain("creditCard");

        // assinar de novo nao cria outra, e o documento deixa de mudar por aqui
        ApiClient.Response again = t.office().api().post("/api/assinatura/assinar", Map.of("plano", "ESSENCIAL"));
        assertThat(again.status()).isEqualTo(409);
        assertThat(again.text("code")).isEqualTo("ASSINATURA_JA_CRIADA");
        assertThat(t.office().api().put("/api/assinatura/dados-de-cobranca", Map.of("documento", "529.982.247-25")).text("code")).isEqualTo("DOCUMENTO_TRAVADO");
        assertThat(ASAAS.customersOf(t.officeId().toString())).hasSize(1);
    }

    @Test
    void aFounderDiscountIsWhatAsaasChargesAndTheTwelveMonthsStartAtTheFirstCharge() {
        Tenant t = tenant();
        execute("update assinatura set desconto_percentual = 50 where escritorio_id = ?", t.officeId());
        login(t.office());

        // antes de assinar: a tela mostra o preco com desconto e o relogio ainda nao comecou
        JsonView before = view(t);
        assertThat(before.body().path("desconto").path("percentual").asInt()).isEqualTo(50);
        assertThat(before.body().path("desconto").path("meses").asInt()).isEqualTo(12);
        assertThat(before.body().path("desconto").path("vigente").asBoolean()).isTrue();
        assertThat(before.body().path("desconto").path("ate").isNull()).isTrue();
        assertThat(before.body().path("plano").path("precoCentavos").asInt()).as("a tabela nao muda").isEqualTo(4900);
        assertThat(before.body().path("plano").path("precoComDescontoCentavos").asInt()).isEqualTo(2450);

        t.office().api().put("/api/assinatura/dados-de-cobranca", Map.of("documento", CNPJ));
        assertThat(t.office().api().post("/api/assinatura/assinar", Map.of("plano", "ESSENCIAL")).status()).isEqualTo(200);
        String gatewayId = gatewayIdOf(t.officeId());
        assertThat(ASAAS.subscription(gatewayId).value).as("o Asaas cobra o valor com desconto").isEqualByComparingTo("24.50");
        // primeiro vencimento 02/11/2026 (fim do teste de 14 dias) + 12 meses
        JsonView after = view(t);
        assertThat(after.body().path("desconto").path("ate").asString("")).startsWith("2027-11-02");

        // trocar de plano mantem o desconto, tanto na tela quanto no valor da assinatura no Asaas
        assertThat(t.office().api().post("/api/assinatura/plano", Map.of("plano", "PROFISSIONAL")).status()).isEqualTo(200);
        assertThat(ASAAS.subscription(gatewayId).value).isEqualByComparingTo("49.50");

        // depois da data o desconto nao vale mais: a tela volta ao preco de tabela
        clock.set(Instant.parse("2027-11-03T12:00:00Z"));
        JsonView expired = view(t);
        assertThat(expired.body().path("desconto").path("vigente").asBoolean(true)).isFalse();
        assertThat(expired.body().path("plano").path("precoComDescontoCentavos").isNull()).isTrue();
    }

    @Test
    void anOfficeWithoutADiscountSeesNoneAndPaysTheTable() {
        Tenant t = tenant();
        JsonView view = view(t);
        assertThat(view.body().path("desconto").isNull()).isTrue();
        assertThat(view.body().path("plano").path("precoComDescontoCentavos").isNull()).isTrue();
    }

    @Test
    void subscribingToAnotherPlanChargesThatPlanAndAsaasFailuresAreReportedWithoutLeavingHalfASubscription() {
        Tenant t = tenant();
        login(t.office());
        t.office().api().put("/api/assinatura/dados-de-cobranca", Map.of("documento", CNPJ));

        // o Asaas fora do ar: 503 para a pessoa, nada gravado, e o cliente nao fica duplicado na nova tentativa
        ASAAS.fail("POST", "/subscriptions", 500, "{}", 1);
        ApiClient.Response down = t.office().api().post("/api/assinatura/assinar", Map.of("plano", "PROFISSIONAL"));
        assertThat(down.status()).isEqualTo(503);
        assertThat(down.text("code")).isEqualTo("PAGAMENTO_INDISPONIVEL");
        assertThat(gatewayIdOf(t.officeId())).isNull();

        ApiClient.Response ok = t.office().api().post("/api/assinatura/assinar", Map.of("plano", "PROFISSIONAL"));
        assertThat(ok.status()).as(ok.raw()).isEqualTo(200);
        assertThat(ASAAS.subscription(gatewayIdOf(t.officeId())).value).isEqualByComparingTo("99.00");
        assertThat(ok.body().path("plano").path("codigo").asString("")).isEqualTo("PROFISSIONAL");
        assertThat(ASAAS.customersOf(t.officeId().toString())).as("o cliente foi reaproveitado").hasSize(1);
    }

    @Test
    void whenAsaasRefusesTheDataThePersonSeesTheReasonAndAnExpiredKeyIsReportedAsUnavailable() {
        Tenant t = tenant();
        login(t.office());
        t.office().api().put("/api/assinatura/dados-de-cobranca", Map.of("documento", CNPJ));

        ASAAS.fail("POST", "/customers", 400, "{\"errors\":[{\"code\":\"invalid_object\",\"description\":\"O CPF/CNPJ informado não existe na Receita.\"}]}", 1);
        ApiClient.Response refused = t.office().api().post("/api/assinatura/assinar", Map.of("plano", "ESSENCIAL"));
        assertThat(refused.status()).isEqualTo(400);
        assertThat(refused.text("code")).isEqualTo("COBRANCA_RECUSADA");
        assertThat(refused.text("detail")).contains("não existe na Receita");

        ASAAS.fail("POST", "/customers", 401, "{\"errors\":[{\"code\":\"invalid_access_token\",\"description\":\"chave\"}]}", 1);
        ApiClient.Response badKey = t.office().api().post("/api/assinatura/assinar", Map.of("plano", "ESSENCIAL"));
        assertThat(badKey.status()).isEqualTo(503);
        assertThat(badKey.text("code")).isEqualTo("PAGAMENTO_INDISPONIVEL");
        assertThat(badKey.raw()).as("a chave nunca aparece na resposta").doesNotContain("aact");
        assertThat(gatewayIdOf(t.officeId())).isNull();
    }

    @Test
    void theInvoiceLinkComesFromAsaasPrefersTheOverdueOneAndTheRefreshButtonPullsThePaymentWithoutAWebhook() {
        Tenant t = tenant();
        login(t.office());
        assertThat(t.office().api().get("/api/assinatura/fatura").text("code")).isEqualTo("SEM_ASSINATURA_NO_GATEWAY");
        t = subscribed(t);

        ApiClient.Response invoice = t.office().api().get("/api/assinatura/fatura");
        assertThat(invoice.status()).as(invoice.raw()).isEqualTo(200);
        assertThat(invoice.text("url")).startsWith("https://sandbox.asaas.com/i/");

        // venceu sem pagar: o Asaas marca atrasada; a reconciliacao pega sem webhook
        ASAAS.markOverdue(t.gatewayId());
        ApiClient.Response refreshed = t.office().api().post("/api/assinatura/atualizar", null);
        assertThat(refreshed.status()).as(refreshed.raw()).isEqualTo(200);
        assertThat(refreshed.text("status")).isEqualTo("ATRASADA");
        assertThat(t.office().api().get("/api/assinatura/fatura").text("url")).isEqualTo(invoice.text("url"));

        // "ja paguei": o escritorio paga no Asaas e toca em atualizar
        clock.advance(Duration.ofMinutes(1));
        ASAAS.pay(t.gatewayId());
        assertThat(t.office().api().post("/api/assinatura/atualizar", null).text("status")).isEqualTo("ATIVA");
        ApiClient.Response none = t.office().api().get("/api/assinatura/fatura");
        assertThat(none.status()).isEqualTo(404);
        assertThat(none.text("code")).isEqualTo("SEM_FATURA_ABERTA");
    }

    private Tenant subscribed(Tenant t) {
        assertThat(t.office().api().put("/api/assinatura/dados-de-cobranca", Map.of("documento", CNPJ)).status()).isEqualTo(200);
        assertThat(t.office().api().post("/api/assinatura/assinar", Map.of("plano", "ESSENCIAL")).status()).isEqualTo(200);
        return new Tenant(t.office(), t.officeId(), gatewayIdOf(t.officeId()));
    }

    // ===================================================================================== ciclo

    @Test
    void payLateAndPayAgainChangesAccessAndWritesAreBlockedWhileLate() {
        Tenant t = subscribed();
        String template = template(t.office());
        String clientId = newClient(t.office(), "Cliente A");
        assertThat(request(t.office(), clientId, template).status()).as("no teste pode criar").isEqualTo(201);

        // pagamento confirmado: ativa
        emit(t, EventTypes.PAYMENT_CONFIRMED);
        assertThat(status(t)).isEqualTo("ATIVA");

        // atraso: so le e exporta; o cliente final continua conseguindo enviar
        clock.advance(Duration.ofMinutes(5));
        emit(t, EventTypes.PAYMENT_OVERDUE);
        assertThat(status(t)).isEqualTo("ATRASADA");
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().contains("em atraso"))).hasSize(1);
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().contains("em atraso")).findFirst().orElseThrow().htmlBody())
                .as("o aviso de atraso tambem vai em HTML, com o botao para a assinatura").contains(">Ver a assinatura</a>", "/assinatura", ">Só consulta e exportação</td>");
        login(t.office());
        ApiClient.Response blocked = request(t.office(), clientId, template);
        assertThat(blocked.status()).isEqualTo(409);
        assertThat(blocked.text("code")).isEqualTo("ASSINATURA_ATRASADA");
        assertThat(t.office().api().get("/api/solicitacoes").status()).as("ler continua").isEqualTo(200);
        assertThat(view(t).body().path("liberada").asBoolean(true)).isFalse();

        // pagou: volta na hora
        clock.advance(Duration.ofMinutes(5));
        emit(t, EventTypes.PAYMENT_RECEIVED);
        assertThat(status(t)).isEqualTo("ATIVA");
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().contains("acesso foi restabelecido"))).hasSize(1);
        login(t.office());
        assertThat(request(t.office(), clientId, template).status()).isEqualTo(201);
    }

    @Test
    void cancellingAtTheGatewayStartsTheThirtyDaysToExportAndNothingReopensIt() {
        Tenant t = subscribed();
        emit(t, EventTypes.PAYMENT_CONFIRMED);
        clock.advance(Duration.ofMinutes(1));
        emit(t, EventTypes.SUBSCRIPTION_DELETED);

        assertThat(status(t)).isEqualTo("CANCELADA");
        assertThat(count("select count(*) from escritorio where id = ? and cancelado_em is not null and exclusao_em > cancelado_em + interval '29 days'", t.officeId()))
                .as("o cancelamento do escritorio comeca junto").isEqualTo(1);
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().equals("Assinatura cancelada"))).hasSize(1);
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().equals("Assinatura cancelada")).findFirst().orElseThrow().htmlBody())
                .contains(">Assinar de novo</a>", ">30 dias</td>");
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().startsWith("Cancelamento do escritório"))).isEmpty(); // so depois do job

        // um pagamento "atrasado" nao reabre
        clock.advance(Duration.ofMinutes(1));
        emit(t, EventTypes.PAYMENT_CONFIRMED);
        assertThat(status(t)).isEqualTo("CANCELADA");
    }

    @Test
    void cancellingTheOfficeDeletesTheSubscriptionAtAsaasAndSubscribingAgainReusesTheCustomer() {
        Tenant t = subscribed();
        String template = template(t.office());
        String clientId = newClient(t.office(), "Cliente volta");
        ApiClient.Response cancelled = t.office().api().post("/api/escritorio/cancelamento", Map.of("senha", TestOffices.PASSWORD));
        assertThat(cancelled.status()).as(cancelled.raw()).isEqualTo(200);
        assertThat(ASAAS.subscription(t.gatewayId()).deleted).as("a aplicacao pediu a remocao ao Asaas").isTrue();
        assertThat(status(t)).as("quem cancela de verdade e o aviso do Asaas, nao o pedido").isNotEqualTo("CANCELADA");
        emit(t, EventTypes.SUBSCRIPTION_DELETED);
        assertThat(status(t)).isEqualTo("CANCELADA");

        // trocar de plano com a assinatura cancelada nao vale
        login(t.office());
        assertThat(t.office().api().post("/api/assinatura/plano", Map.of("plano", "PROFISSIONAL")).status()).isEqualTo(409);
        // assinar de novo: aguarda o pagamento (atrasada), desfaz o cancelamento do escritorio e passa a ativa quando paga
        ApiClient.Response again = t.office().api().post("/api/assinatura/reativar", Map.of("plano", "PROFISSIONAL"));
        assertThat(again.status()).as(again.raw()).isEqualTo(200);
        assertThat(again.text("status")).isEqualTo("ATRASADA");
        assertThat(again.body().path("plano").path("codigo").asString("")).isEqualTo("PROFISSIONAL");
        assertThat(count("select count(*) from escritorio where id = ? and cancelado_em is null", t.officeId())).isEqualTo(1);
        String newGatewayId = gatewayIdOf(t.officeId());
        assertThat(newGatewayId).isNotEqualTo(t.gatewayId());
        assertThat(ASAAS.subscription(newGatewayId).nextDueDate).as("sem teste gratis: cobra ja").isEqualTo("2026-10-19");
        assertThat(ASAAS.customersOf(t.officeId().toString())).as("o mesmo cliente do Asaas").hasSize(1);
        clock.advance(Duration.ofMinutes(1));
        Tenant renewed = new Tenant(t.office(), t.officeId(), newGatewayId);
        emit(renewed, EventTypes.PAYMENT_CONFIRMED);
        assertThat(status(t)).isEqualTo("ATIVA");
        login(t.office());
        assertThat(request(t.office(), clientId, template).status()).isEqualTo(201);
    }

    @Test
    void aTrialThatEndsWithoutASubscriptionBecomesReadOnlyWithItsOwnNotice() {
        Tenant t = tenant();
        String template = template(t.office());
        String clientId = newClient(t.office(), "Cliente do teste");
        clock.advance(Duration.ofDays(14).plusHours(12)); // o teste acabou mas ainda esta na folga de 1 dia
        processor.expireTrials();
        assertThat(status(t)).isEqualTo("TRIAL");

        clock.advance(Duration.ofDays(2).plusHours(6));
        assertThat(processor.expireTrials()).isGreaterThanOrEqualTo(1);

        assertThat(status(t)).isEqualTo("ATRASADA");
        assertThat(count("select count(*) from assinatura_evento where escritorio_id = ? and tipo = 'TRIAL_EXPIRADO'", t.officeId())).isEqualTo(1);
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().equals("O teste grátis terminou"))).hasSize(1);
        login(t.office());
        assertThat(request(t.office(), clientId, template).text("code")).isEqualTo("ASSINATURA_ATRASADA");
        // e ele ainda pode assinar: a 1a cobranca vence hoje
        assertThat(t.office().api().put("/api/assinatura/dados-de-cobranca", Map.of("documento", CNPJ)).status()).isEqualTo(200);
        ApiClient.Response created = t.office().api().post("/api/assinatura/assinar", Map.of("plano", "ESSENCIAL"));
        assertThat(created.status()).as(created.raw()).isEqualTo(200);
        assertThat(ASAAS.subscription(gatewayIdOf(t.officeId())).nextDueDate).isEqualTo("2026-11-05");
    }

    @Test
    void aSubscriptionPaidBeforeTheEndOfTheTrialIsNotExpiredWhenTheTrialDaysPass() {
        Tenant paid = subscribed();
        emit(paid, EventTypes.PAYMENT_CONFIRMED);
        clock.advance(Duration.ofDays(30));
        processor.expireTrials();
        assertThat(status(paid)).isEqualTo("ATIVA");
    }

    @Test
    void anUnpaidSubscriptionBecomesLateByReconciliationEvenWithoutAnyWebhook() {
        Tenant t = subscribed();
        clock.advance(Duration.ofDays(16));
        ASAAS.markOverdue(t.gatewayId()); // o Asaas marca a cobranca vencida no dia seguinte ao vencimento
        assertThat(status(t)).isEqualTo("TRIAL");

        int fixed = processor.reconcile(Duration.ZERO);

        assertThat(fixed).isGreaterThanOrEqualTo(1);
        assertThat(status(t)).isEqualTo("ATRASADA");
        assertThat(count("select count(*) from assinatura_evento where escritorio_id = ? and tipo = 'RECONCILIACAO'", t.officeId())).isEqualTo(1);
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().equals("O teste grátis terminou"))).hasSize(1);
    }

    @Test
    void aSubscriptionDeletedDirectlyAtAsaasIsCaughtByReconciliation() {
        Tenant t = subscribed();
        emit(t, EventTypes.PAYMENT_CONFIRMED);
        ASAAS.subscription(t.gatewayId()).deleted = true;

        processor.reconcile(Duration.ZERO);

        assertThat(status(t)).isEqualTo("CANCELADA");
    }

    @Test
    void changingPlanUpdatesTheValueAtAsaasOnlyForFutureChargesAndAFailureLeavesThePlanAlone() {
        ensureTestPlan();
        Tenant t = subscribed();
        login(t.office());

        ASAAS.fail("PUT", "/subscriptions", 500, "{}", 1);
        ApiClient.Response down = t.office().api().post("/api/assinatura/plano", Map.of("plano", "PROFISSIONAL"));
        assertThat(down.status()).isEqualTo(503);
        assertThat(view(t).body().path("plano").path("codigo").asString("")).as("o plano nao mudou").isEqualTo("ESSENCIAL");
        assertThat(ASAAS.subscription(t.gatewayId()).value).isEqualByComparingTo("49.00");

        ApiClient.Response up = t.office().api().post("/api/assinatura/plano", Map.of("plano", "PROFISSIONAL"));
        assertThat(up.status()).as(up.raw()).isEqualTo(200);
        assertThat(up.body().path("plano").path("codigo").asString("")).isEqualTo("PROFISSIONAL");
        AsaasStub.Subscription sub = ASAAS.subscription(t.gatewayId());
        assertThat(sub.value).isEqualByComparingTo("99.00");
        assertThat(sub.lastUpdatePending).as("a cobranca ja gerada continua no valor antigo").isFalse();
        assertThat(count("select count(*) from escritorio where id = ? and plano = 'PROFISSIONAL'", t.officeId())).isEqualTo(1);

        // 4 usuarios (convites) nao cabem no plano de teste (3)
        for (int i = 0; i < 4; i++) {
            assertThat(t.office().api().post("/api/usuarios/convites", Map.of("email", "u-" + UUID.randomUUID() + "@teste.com", "papel", "COLAB")).status()).isEqualTo(201);
        }
        ApiClient.Response down2 = t.office().api().post("/api/assinatura/plano", Map.of("plano", TEST_PLAN));
        assertThat(down2.status()).isEqualTo(409);
        assertThat(down2.text("code")).isEqualTo("USO_ACIMA_DO_PLANO");
        assertThat(t.office().api().post("/api/assinatura/plano", Map.of("plano", "NAO_EXISTE")).status()).isEqualTo(400);
    }

    @Test
    void aFullRefundSuspendsTheAccountWithItsOwnNoticeAndAnotherPaymentBringsItBack() {
        Tenant t = subscribed();
        emit(t, EventTypes.PAYMENT_CONFIRMED);
        assertThat(status(t)).isEqualTo("ATIVA");

        clock.advance(Duration.ofMinutes(5));
        emit(t, EventTypes.PAYMENT_REFUNDED);

        assertThat(status(t)).as("estorno total suspende (so leitura), nao cancela").isEqualTo("ATRASADA");
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().contains("estornado ou contestado"))).hasSize(1);
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().contains("em atraso"))).isEmpty();
        assertThat(count("select count(*) from escritorio where id = ? and cancelado_em is not null", t.officeId())).as("nenhum cancelamento do escritorio").isZero();
        assertThat(view(t).body().path("liberada").asBoolean(true)).isFalse();

        clock.advance(Duration.ofMinutes(5));
        emit(t, EventTypes.PAYMENT_RECEIVED);
        assertThat(status(t)).isEqualTo("ATIVA");
    }

    @Test
    void aChargebackSuspendsAndAPartialRefundOnlyLeavesATraceInTheHistory() {
        Tenant a = subscribed();
        emit(a, EventTypes.PAYMENT_CONFIRMED);
        clock.advance(Duration.ofMinutes(5));
        emit(a, EventTypes.PAYMENT_CHARGEBACK_REQUESTED);
        assertThat(status(a)).isEqualTo("ATRASADA");

        Tenant b = subscribed();
        emit(b, EventTypes.PAYMENT_CONFIRMED);
        clock.advance(Duration.ofMinutes(5));
        emit(b, EventTypes.PAYMENT_PARTIALLY_REFUNDED);
        assertThat(status(b)).as("estorno parcial nao muda o acesso").isEqualTo("ATIVA");
        assertThat(count("select count(*) from assinatura_evento where escritorio_id = ? and tipo = 'PAYMENT_PARTIALLY_REFUNDED' and resultado = 'ESTORNO_PARCIAL'", b.officeId()))
                .isEqualTo(1);
    }

    @Test
    void reconciliationNoticesARefundOrChargebackEvenWithoutAWebhook() {
        Tenant t = subscribed();
        ASAAS.pay(t.gatewayId());
        processor.reconcile(Duration.ZERO);
        assertThat(status(t)).isEqualTo("ATIVA");

        clock.advance(Duration.ofMinutes(20));
        ASAAS.markRefunded(t.gatewayId());
        processor.reconcile(Duration.ZERO);
        assertThat(status(t)).as("o estorno foi visto na conferencia, sem webhook").isEqualTo("ATRASADA");

        // chargeback revertido a favor da gente: a cobranca volta a recebida e a conta reativa
        clock.advance(Duration.ofMinutes(20));
        ASAAS.undoReversal(t.gatewayId());
        processor.reconcile(Duration.ZERO);
        assertThat(status(t)).isEqualTo("ATIVA");
    }

    // ============================================================================ webhooks

    private String body(String id, String type, String subscription, Instant at) {
        return ASAAS.paymentWebhook(id, type, subscription, at);
    }

    @Test
    void theWebhookChecksTheTokenAnswersFastAndToleratesUnknownFieldsAndTypes() {
        Tenant t = subscribed();
        Instant now = clock.instant();
        String body = body("evt_teste_" + UUID.randomUUID(), EventTypes.PAYMENT_CONFIRMED, t.gatewayId(), now);

        assertThat(post(body, null).status()).as("sem token").isEqualTo(401);
        assertThat(post(body, "token-errado-token-errado-token-errado-0000").status()).as("token errado").isEqualTo(401);
        assertThat(post(body, AsaasStub.WEBHOOK_TOKEN + "x").status()).as("token com sobra").isEqualTo(401);
        assertThat(post("isto nao e json", AsaasStub.WEBHOOK_TOKEN).status()).isEqualTo(400);
        assertThat(post("{\"event\":\"PAYMENT_CONFIRMED\"}", AsaasStub.WEBHOOK_TOKEN).status()).isEqualTo(400);
        assertThat(post("{\"id\":\"x\",\"event\":\"PAYMENT_CONFIRMED\",\"dateCreated\":\"ontem\"}", AsaasStub.WEBHOOK_TOKEN).status()).isEqualTo(400);
        assertThat(status(t)).as("nada disso mexeu no estado").isEqualTo("TRIAL");

        // valido: responde 200 e so grava; quem muda o estado e o processamento
        assertThat(post(body, AsaasStub.WEBHOOK_TOKEN).status()).isEqualTo(200);
        assertThat(status(t)).isEqualTo("TRIAL");
        processor.processPending();
        assertThat(status(t)).isEqualTo("ATIVA");

        // tipos que nao conhecemos (o Asaas tem dezenas): gravados e ignorados
        for (String type : List.of("PAYMENT_ALGO_NOVO_DO_GATEWAY", "PAYMENT_CREATED", "PAYMENT_UPDATED", "PAYMENT_DELETED", "PAYMENT_CHECKOUT_VIEWED")) {
            String unknown = body("evt_novo_" + UUID.randomUUID(), type, t.gatewayId(), now.plusSeconds(5));
            assertThat(post(unknown, AsaasStub.WEBHOOK_TOKEN).status()).isEqualTo(200);
        }
        processor.processPending();
        assertThat(status(t)).isEqualTo("ATIVA");
        assertThat(count("select count(*) from evento_gateway where gateway_assinatura_id = ? and status = 'IGNORADO'", t.gatewayId())).isEqualTo(5);
    }

    @Test
    void theEventTimeIsReadInBrasiliaTime() {
        Tenant t = subscribed();
        Instant at = Instant.parse("2026-10-19T15:00:00Z"); // 12:00 em Brasilia
        String body = body("evt_fuso_" + UUID.randomUUID(), EventTypes.PAYMENT_CONFIRMED, t.gatewayId(), at);
        assertThat(body).contains("\"dateCreated\":\"2026-10-19 12:00:00\"");

        assertThat(post(body, AsaasStub.WEBHOOK_TOKEN).status()).isEqualTo(200);

        assertThat(count("select count(*) from evento_gateway where gateway_assinatura_id = ? and ocorrido_em = ?::timestamptz", t.gatewayId(), "2026-10-19T15:00:00Z"))
                .isEqualTo(1);
    }

    @Test
    void theApplicationRoleCannotReadTheGatewayInboxAndTheSimulatorTablesAreGone() throws SQLException {
        try (Connection db = connectAs("temandei_app", APP_PASSWORD); PreparedStatement ps = db.prepareStatement("select count(*) from evento_gateway")) {
            org.assertj.core.api.Assertions.assertThatThrownBy(ps::executeQuery).hasMessageContaining("permission denied");
        }
        assertThat(count("select count(*) from information_schema.tables where table_name like 'fake\\_%'")).isZero();
    }

    @Test
    void aRepeatedEventIsProcessedOnlyOnce() {
        Tenant t = subscribed();
        String body = body("evt_repetido_" + UUID.randomUUID(), EventTypes.PAYMENT_CONFIRMED, t.gatewayId(), clock.instant());
        assertThat(post(body, AsaasStub.WEBHOOK_TOKEN).status()).isEqualTo(200);
        assertThat(post(body, AsaasStub.WEBHOOK_TOKEN).status()).as("o Asaas entrega pelo menos uma vez").isEqualTo(200);
        processor.processPending();

        assertThat(status(t)).isEqualTo("ATIVA");
        assertThat(count("select count(*) from evento_gateway where gateway_assinatura_id = ? and repeticoes = 1", t.gatewayId())).as("reenviado uma vez").isEqualTo(1);
        assertThat(count("select count(*) from assinatura_evento where escritorio_id = ? and tipo = 'PAYMENT_CONFIRMED'", t.officeId())).isEqualTo(1);
        // e entregar o mesmo corpo de novo, depois de processado, tambem nao muda nada
        assertThat(post(body, AsaasStub.WEBHOOK_TOKEN).status()).isEqualTo(200);
        processor.processPending();
        assertThat(count("select count(*) from assinatura_evento where escritorio_id = ? and tipo = 'PAYMENT_CONFIRMED'", t.officeId())).isEqualTo(1);
    }

    @Test
    void shuffledDeliveryEndsInTheStateOfTheLatestOccurredEvent() {
        Tenant t = subscribed();
        Instant base = clock.instant();
        // chegam do mais novo para o mais antigo
        for (Object[] e : List.of(new Object[] {EventTypes.INVOICE_ERROR, 32}, new Object[] {EventTypes.INVOICE_AUTHORIZED, 31},
                new Object[] {EventTypes.PAYMENT_CONFIRMED, 30}, new Object[] {EventTypes.PAYMENT_OVERDUE, 20},
                new Object[] {EventTypes.PAYMENT_CONFIRMED, 10})) {
            String body = body("evt_" + UUID.randomUUID(), (String) e[0], t.gatewayId(), base.plusSeconds((Integer) e[1]));
            assertThat(post(body, AsaasStub.WEBHOOK_TOKEN).status()).isEqualTo(200);
        }

        processor.processPending();

        assertThat(status(t)).isEqualTo("ATIVA");
        List<String> results = query("select resultado from assinatura_evento where escritorio_id = ? order by ocorrido_em", rs -> {
            List<String> out = new ArrayList<>();
            while (rs.next()) {
                out.add(rs.getString(1));
            }
            return out;
        }, t.officeId());
        assertThat(results).contains("NOTA_EMITIDA", "ERRO_NOTA").hasSize(5);
        login(t.office());
        assertThat(t.office().api().get("/api/assinatura").body().path("eventos").size()).isEqualTo(5);
    }

    @Test
    void anOlderEventArrivingAfterANewerOneIsRecordedButIgnored() {
        Tenant t = subscribed();
        Instant base = clock.instant();
        String newer = body("evt_novo_" + UUID.randomUUID(), EventTypes.PAYMENT_CONFIRMED, t.gatewayId(), base.plusSeconds(30));
        String older = body("evt_velho_" + UUID.randomUUID(), EventTypes.PAYMENT_OVERDUE, t.gatewayId(), base.plusSeconds(20));

        assertThat(post(newer, AsaasStub.WEBHOOK_TOKEN).status()).isEqualTo(200);
        processor.processPending();
        assertThat(status(t)).isEqualTo("ATIVA");
        assertThat(post(older, AsaasStub.WEBHOOK_TOKEN).status()).isEqualTo(200);
        processor.processPending();

        assertThat(status(t)).as("o atraso de antes da confirmacao nao desfaz a confirmacao").isEqualTo("ATIVA");
        assertThat(count("select count(*) from assinatura_evento where escritorio_id = ? and resultado = 'IGNORADO_FORA_DE_ORDEM'", t.officeId())).isEqualTo(1);
    }

    @Test
    void anEventThatArrivesBeforeTheSubscriptionIsRecordedIsRetriedAndThenGivenUp() {
        Instant now = clock.instant();
        String body = body("evt_orfao_" + UUID.randomUUID(), EventTypes.PAYMENT_CONFIRMED, "sub_que_nao_existe", now);
        assertThat(post(body, AsaasStub.WEBHOOK_TOKEN).status()).isEqualTo(200);

        processor.processPending();
        assertThat(count("select count(*) from evento_gateway where gateway_assinatura_id = 'sub_que_nao_existe' and status = 'RECEBIDO' and tentativas = 1")).isEqualTo(1);
        for (int i = 0; i < 6; i++) {
            clock.advance(Duration.ofMinutes(1));
            processor.processPending();
        }
        assertThat(count("select count(*) from evento_gateway where gateway_assinatura_id = 'sub_que_nao_existe' and status = 'IGNORADO'")).isEqualTo(1);
    }

    @Test
    void whenNoWebhookEverArrivesReconciliationRecoversThePaymentAndLaterWebhooksCorruptNothing() {
        Tenant t = subscribed();
        ASAAS.pay(t.gatewayId());
        assertThat(status(t)).as("nenhum webhook chegou").isEqualTo("TRIAL");

        processor.reconcile(Duration.ZERO);
        assertThat(status(t)).isEqualTo("ATIVA");

        // o webhook atrasado chega depois e nao estraga nada
        emit(t, EventTypes.PAYMENT_CONFIRMED, clock.instant().minusSeconds(60));
        assertThat(status(t)).isEqualTo("ATIVA");
    }

    // ==================================================================================== limites

    @Test
    void activeClientsWarnAtEightyAndOneHundredPercentAndOnlyNewClientsAreBlockedPastTheTolerance() {
        ensureTestPlan();
        Tenant t = tenant();
        usePlan(t, TEST_PLAN); // 10 clientes ativos no mes; 80% = 8; 100% = 10; bloqueio a partir de 11 (tolerancia de 10%)
        String template = template(t.office());
        List<String> clients = new ArrayList<>();
        for (int i = 1; i <= 11; i++) {
            clients.add(newClient(t.office(), "Cliente " + i));
        }

        for (int i = 0; i < 7; i++) {
            assertThat(request(t.office(), clients.get(i), template).status()).isEqualTo(201);
        }
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().startsWith("Você chegou a 80%"))).isEmpty();
        assertThat(request(t.office(), clients.get(7), template).status()).isEqualTo(201); // 8o cliente: 80%
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().startsWith("Você chegou a 80%"))).hasSize(1);
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().startsWith("Você chegou a 80%")).findFirst().orElseThrow().htmlBody())
                .contains(">Ver o uso e trocar de plano</a>", "80% do limite do plano");
        assertThat(request(t.office(), clients.get(8), template).status()).isEqualTo(201);
        assertThat(request(t.office(), clients.get(9), template).status()).isEqualTo(201); // 10o: 100%
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().startsWith("Você chegou a 100%"))).hasSize(1);
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().startsWith("Você chegou a 80%"))).as("sem repetir").hasSize(1);

        // passou do limite mas dentro da tolerancia de 10%: libera mais um novo
        ApiClient.Response extra = request(t.office(), clients.get(10), template);
        assertThat(extra.status()).as(extra.raw()).isEqualTo(201); // 11o cliente (10 * 1,10)
        String twelfth = newClient(t.office(), "Cliente 12");
        ApiClient.Response blocked = request(t.office(), twelfth, template);
        assertThat(blocked.status()).isEqualTo(409);
        assertThat(blocked.text("code")).isEqualTo("LIMITE_DE_CLIENTES");

        // quem ja contou no mes continua liberado, mesmo acima do limite
        assertThat(request(t.office(), clients.get(0), template).status()).isEqualTo(201);
        assertThat(view(t).body().path("uso").path("clientes").path("nivel").asString("")).isEqualTo("NO_LIMITE");
    }

    @Test
    void usersAndPendingInvitesCountAgainstThePlan() {
        ensureTestPlan();
        Tenant t = tenant();
        usePlan(t, TEST_PLAN); // 3 usuarios
        for (int i = 0; i < 2; i++) {
            ApiClient.Response invite = t.office().api().post("/api/usuarios/convites", Map.of("email", "novo-" + UUID.randomUUID() + "@teste.com", "papel", "COLAB"));
            assertThat(invite.status()).as(invite.raw()).isEqualTo(201); // 1 + 2 convites pendentes = 3
        }
        ApiClient.Response third = t.office().api().post("/api/usuarios/convites", Map.of("email", "outro-" + UUID.randomUUID() + "@teste.com", "papel", "COLAB"));
        assertThat(third.status()).isEqualTo(409);
        assertThat(third.text("code")).isEqualTo("LIMITE_DE_USUARIOS");
    }

    /**
     * A validade do convite e gravada com o relogio da aplicacao, entao e o mesmo relogio que decide se ele ainda ocupa vaga (o
     * teste de cima prova o outro lado: com o relogio do banco, ja em outro dia, os convites deixariam de contar).
     */
    @Test
    void anInviteThatExpiredByTheApplicationClockNoLongerTakesASeat() {
        ensureTestPlan();
        Tenant t = tenant();
        usePlan(t, TEST_PLAN); // 3 usuarios
        for (int i = 0; i < 2; i++) {
            assertThat(t.office().api().post("/api/usuarios/convites", Map.of("email", "venc-" + UUID.randomUUID() + "@teste.com", "papel", "COLAB")).status()).isEqualTo(201);
        }
        assertThat(view(t).body().path("uso").path("usuarios").path("usado").asInt()).isEqualTo(3);

        clock.advance(Duration.ofDays(30)); // os convites valem por bem menos que isso
        assertThat(view(t).body().path("uso").path("usuarios").path("usado").asInt()).isEqualTo(1);
        ApiClient.Response again = t.office().api().post("/api/usuarios/convites", Map.of("email", "depois-" + UUID.randomUUID() + "@teste.com", "papel", "COLAB"));
        assertThat(again.status()).as(again.raw()).isEqualTo(201);
    }

    @Test
    void storageIsASoftLimitTheClientIsNeverBlockedAndTheOfficeCannotCreateNewRequestsFarAboveIt() {
        ensureTestPlan();
        Tenant t = subscribed();
        usePlan(t, TEST_PLAN); // 1 MB (limite duro de ~1,1 MB)
        ApiClient.Response template = t.office().api().post("/api/modelos", Map.of("nome", "Modelo " + UUID.randomUUID(), "categoria", "OUTRO",
                "prazoPadraoDias", 7, "itens", List.of(Map.of("titulo", "Arquivo", "instrucao", "x", "tipo", "ARQUIVO", "obrigatorio", true))));
        String clientId = newClient(t.office(), "Cliente espaco");
        ApiClient.Response request = t.office().api().post("/api/solicitacoes", Map.of("clienteId", clientId, "modeloId", template.text("id"), "lembretesAutomaticos", false));
        String token = request.text("link").substring(request.text("link").lastIndexOf('/') + 1);
        String itemId = request.body().path("solicitacao").path("itens").get(0).path("id").asString("");
        ApiClient publicClient = new ApiClient(port);

        // assinatura atrasada: o cliente final ainda consegue enviar (so o escritorio fica limitado)
        emit(t, EventTypes.PAYMENT_OVERDUE);
        assertThat(status(t)).isEqualTo("ATRASADA");
        ApiClient.Response small = publicClient.post("/api/public/r/" + token + "/itens/" + itemId + "/envios", Map.of("nome", "a.pdf", "tamanho", 1000));
        assertThat(small.status()).as(small.raw()).isEqualTo(201);

        // maior do que o espaco do plano (limite "mole", ADR 0039): o cliente final NUNCA e barrado
        ApiClient.Response big = publicClient.post("/api/public/r/" + token + "/itens/" + itemId + "/envios", Map.of("nome", "b.pdf", "tamanho", 2 * 1024 * 1024));
        assertThat(big.status()).as(big.raw()).isEqualTo(201);
        // e a assinatura em dia de novo: quem trava, passando de 150% do plano, e a criacao de solicitacao nova pelo escritorio
        emit(t, EventTypes.PAYMENT_CONFIRMED);
        assertThat(status(t)).isEqualTo("ATIVA");
        ApiClient.Response blocked = t.office().api().post("/api/solicitacoes",
                Map.of("clienteId", clientId, "modeloId", template.text("id"), "lembretesAutomaticos", false));
        assertThat(blocked.status()).isEqualTo(409);
        assertThat(blocked.text("code")).isEqualTo("LIMITE_DE_ARMAZENAMENTO");
        assertThat(blocked.text("detail")).contains("Os clientes continuam enviando");
        // o cliente que ja estava enviando continua podendo enviar
        ApiClient.Response again = publicClient.post("/api/public/r/" + token + "/itens/" + itemId + "/envios", Map.of("nome", "c.pdf", "tamanho", 3000));
        assertThat(again.status()).as(again.raw()).isEqualTo(201);
    }

    @Test
    void eachOfficeOnlySeesItsOwnSubscription() {
        Tenant a = subscribed();
        Tenant b = subscribed();
        ASAAS.pay(a.gatewayId());
        emit(a, EventTypes.PAYMENT_CONFIRMED);

        assertThat(view(a).status()).isEqualTo("ATIVA");
        assertThat(view(b).status()).isEqualTo("TRIAL");
        // a fatura de um nao e a do outro
        assertThat(a.office().api().get("/api/assinatura/fatura").status()).isEqualTo(404);
        assertThat(b.office().api().get("/api/assinatura/fatura").status()).isEqualTo(200);
    }
}
