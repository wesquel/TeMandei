package br.com.temandei.billing.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.billing.PaymentGateway.EventTypes;
import br.com.temandei.notifications.EmailSender.EmailMessage;
import br.com.temandei.support.ApiClient;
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

/**
 * Semana 7: assinatura, gateway simulado e limites por plano, de ponta a ponta. Os webhooks sao assinados e entregues por HTTP
 * ao endpoint real; o tempo e controlado por {@link MutableClock}.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import({RecordingEmailConfig.class, BillingIntegrationTest.TestClock.class})
class BillingIntegrationTest extends PostgresTestBase {

    private static final Instant T0 = Instant.parse("2026-10-19T15:00:00Z");
    private static final String TEST_PLAN = "TESTE10";

    @TestConfiguration
    static class TestClock {
        @Bean
        @Primary
        MutableClock billingClock() {
            return new MutableClock(T0);
        }
    }

    @LocalServerPort
    int port;

    @Autowired
    MutableClock clock;

    @Autowired
    FakeGatewayControl control;

    @Autowired
    FakeGateway fakeGateway;

    @Autowired
    GatewayProcessor processor;

    @Autowired
    SubscriptionService subscriptions;

    @BeforeEach
    void reset() {
        clock.set(T0);
        control.setBehavior(false, false, 0);
        control.resume();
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

    private record Tenant(Office office, UUID officeId, String gatewayId) {
    }

    private Tenant tenant() {
        Office office = TestOffices.newOffice(port);
        UUID id = query("select id from escritorio where nome = ?", rs -> {
            rs.next();
            return rs.getObject(1, UUID.class);
        }, office.officeName());
        String gateway = query("select gateway_assinatura_id from assinatura where escritorio_id = ?", rs -> {
            rs.next();
            return rs.getString(1);
        }, id);
        return new Tenant(office, id, gateway);
    }

    private String url() {
        return "http://localhost:" + port + "/api/webhooks/gateway";
    }

    /** Entrega o que o gateway tem na fila (assinado, por HTTP) e processa o que chegou. */
    private void sync() {
        control.deliverPending(url());
        processor.processPending();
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

    // ===================================================================================== trial e ciclo

    @Test
    void aNewOfficeStartsAFourteenDayTrialWithItsSubscriptionAlreadyAtTheGateway() {
        Tenant t = tenant();

        assertThat(t.gatewayId()).startsWith("sub_");
        JsonView view = view(t);
        assertThat(view.status()).isEqualTo("TRIAL");
        assertThat(view.body().path("liberada").asBoolean(false)).isTrue();
        assertThat(view.body().path("diasDeTrial").asInt()).isEqualTo(14);
        assertThat(view.body().path("plano").path("codigo").asString("")).isEqualTo("ESSENCIAL");
        assertThat(view.body().path("planos").size()).isGreaterThanOrEqualTo(3);
        assertThat(view.body().path("uso").path("usuarios").path("usado").asInt()).isEqualTo(1);
        assertThat(view.body().path("uso").path("clientes").path("limite").asInt()).isEqualTo(50);
        assertThat(control.stateOf(t.gatewayId())).isEqualTo("TRIAL");
    }

    @Test
    void payLateAndPayAgainChangesAccessAndWritesAreBlockedWhileLate() {
        Tenant t = tenant();
        String template = template(t.office());
        String clientId = newClient(t.office(), "Cliente A");
        assertThat(request(t.office(), clientId, template).status()).as("no trial pode criar").isEqualTo(201);

        // pagamento confirmado: ativa
        control.emit(t.gatewayId(), EventTypes.PAYMENT_CONFIRMED);
        sync();
        assertThat(status(t)).isEqualTo("ATIVA");

        // atraso: so le e exporta; o cliente final continua conseguindo enviar
        clock.advance(java.time.Duration.ofMinutes(5));
        control.emit(t.gatewayId(), EventTypes.PAYMENT_OVERDUE);
        sync();
        assertThat(status(t)).isEqualTo("ATRASADA");
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().contains("em atraso"))).hasSize(1);
        login(t.office());
        ApiClient.Response blocked = request(t.office(), clientId, template);
        assertThat(blocked.status()).isEqualTo(409);
        assertThat(blocked.text("code")).isEqualTo("ASSINATURA_ATRASADA");
        assertThat(t.office().api().get("/api/solicitacoes").status()).as("ler continua").isEqualTo(200);
        assertThat(view(t).body().path("liberada").asBoolean(true)).isFalse();

        // pagou: volta na hora
        clock.advance(java.time.Duration.ofMinutes(5));
        control.emit(t.gatewayId(), EventTypes.PAYMENT_CONFIRMED);
        sync();
        assertThat(status(t)).isEqualTo("ATIVA");
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().contains("acesso foi restabelecido"))).hasSize(1);
        login(t.office());
        assertThat(request(t.office(), clientId, template).status()).isEqualTo(201);
    }

    @Test
    void cancellingAtTheGatewayStartsTheThirtyDaysToExportAndNothingReopensIt() {
        Tenant t = tenant();
        control.emit(t.gatewayId(), EventTypes.PAYMENT_CONFIRMED);
        clock.advance(java.time.Duration.ofMinutes(1));
        control.emit(t.gatewayId(), EventTypes.SUBSCRIPTION_DELETED);
        sync();

        assertThat(status(t)).isEqualTo("CANCELADA");
        assertThat(count("select count(*) from escritorio where id = ? and cancelado_em is not null and exclusao_em > cancelado_em + interval '29 days'", t.officeId()))
                .as("o cancelamento do escritorio comeca junto").isEqualTo(1);
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().equals("Assinatura cancelada"))).hasSize(1);
        assertThat(mailTo(t.office().email()).stream().filter(m -> m.subject().startsWith("Cancelamento do escritório"))).isEmpty(); // so depois do job

        // um pagamento "atrasado" nao reabre
        clock.advance(java.time.Duration.ofMinutes(1));
        control.emit(t.gatewayId(), EventTypes.PAYMENT_CONFIRMED);
        sync();
        assertThat(status(t)).isEqualTo("CANCELADA");
    }

    @Test
    void cancellingTheOfficeCancelsTheSubscriptionAtTheGatewayAndSubscribingAgainBringsItBack() {
        Tenant t = tenant();
        String template = template(t.office());
        String clientId = newClient(t.office(), "Cliente volta");
        ApiClient.Response cancelled = t.office().api().post("/api/escritorio/cancelamento", Map.of("senha", TestOffices.PASSWORD));
        assertThat(cancelled.status()).as(cancelled.raw()).isEqualTo(200);
        assertThat(control.pendingCount()).isPositive();
        sync();
        assertThat(status(t)).isEqualTo("CANCELADA");
        assertThat(control.stateOf(t.gatewayId())).isEqualTo("CANCELED");

        // trocar de plano com a assinatura cancelada nao vale
        login(t.office());
        assertThat(t.office().api().post("/api/assinatura/plano", Map.of("plano", "PROFISSIONAL")).status()).isEqualTo(409);
        // assinar de novo: aguarda o pagamento (atrasada), desfaz o cancelamento do escritorio e passa a ativa quando paga
        ApiClient.Response again = t.office().api().post("/api/assinatura/reativar", Map.of("plano", "PROFISSIONAL"));
        assertThat(again.status()).as(again.raw()).isEqualTo(200);
        assertThat(again.text("status")).isEqualTo("ATRASADA");
        assertThat(again.body().path("plano").path("codigo").asString("")).isEqualTo("PROFISSIONAL");
        assertThat(count("select count(*) from escritorio where id = ? and cancelado_em is null", t.officeId())).isEqualTo(1);
        String newGatewayId = query("select gateway_assinatura_id from assinatura where escritorio_id = ?", rs -> {
            rs.next();
            return rs.getString(1);
        }, t.officeId());
        assertThat(newGatewayId).isNotEqualTo(t.gatewayId());
        clock.advance(java.time.Duration.ofMinutes(1));
        control.emit(newGatewayId, EventTypes.PAYMENT_CONFIRMED);
        sync();
        assertThat(status(t)).isEqualTo("ATIVA");
        login(t.office());
        assertThat(request(t.office(), clientId, template).status()).isEqualTo(201);
    }

    @Test
    void anUnpaidTrialBecomesLateByReconciliationEvenWithoutAnyWebhook() {
        Tenant t = tenant();
        clock.advance(java.time.Duration.ofDays(16)); // trial de 14 dias + 1 dia de graca
        assertThat(status(t)).isEqualTo("TRIAL");

        int fixed = processor.reconcile(java.time.Duration.ZERO);

        assertThat(fixed).isGreaterThanOrEqualTo(1);
        assertThat(status(t)).isEqualTo("ATRASADA");
        assertThat(count("select count(*) from assinatura_evento where escritorio_id = ? and tipo = 'RECONCILIACAO'", t.officeId())).isEqualTo(1);
    }

    // ============================================================================ webhooks

    private ApiClient.Response post(String body, String signature) {
        return new ApiClient(port).postRaw("/api/webhooks/gateway", body, signature == null ? Map.of() : Map.of(FakeGateway.SIGNATURE_HEADER, signature));
    }

    private String eventBody(String id, String type, String subscription, Instant at) {
        return "{\"id\":\"" + id + "\",\"event\":\"" + type + "\",\"dateCreated\":\"" + at + "\",\"payment\":{\"subscription\":\"" + subscription
                + "\"},\"campoQueNaoConhecemos\":{\"a\":[1,2,3]}}";
    }

    @Test
    void theWebhookChecksTheSignatureAnswersFastAndToleratesUnknownFieldsAndTypes() {
        Tenant t = tenant();
        Instant now = clock.instant();
        String body = eventBody("evt_teste_" + UUID.randomUUID(), EventTypes.PAYMENT_CONFIRMED, t.gatewayId(), now);

        assertThat(post(body, null).status()).as("sem assinatura").isEqualTo(401);
        assertThat(post(body, "t=1,v1=abc").status()).as("assinatura errada").isEqualTo(401);
        assertThat(post(body, fakeGateway.sign(body + " ", now)).status()).as("corpo adulterado").isEqualTo(401);
        assertThat(post(body, fakeGateway.sign(body, now.minusSeconds(3600))).status()).as("mensagem velha demais").isEqualTo(401);
        assertThat(post("isto nao e json", fakeGateway.sign("isto nao e json", now)).status()).isEqualTo(400);
        String noId = "{\"event\":\"PAYMENT_CONFIRMED\"}";
        assertThat(post(noId, fakeGateway.sign(noId, now)).status()).isEqualTo(400);
        assertThat(status(t)).as("nada disso mexeu no estado").isEqualTo("TRIAL");

        // valido: responde 200 e so grava; quem muda o estado e o processamento
        assertThat(post(body, fakeGateway.sign(body, now)).status()).isEqualTo(200);
        assertThat(status(t)).isEqualTo("TRIAL");
        processor.processPending();
        assertThat(status(t)).isEqualTo("ATIVA");

        // tipo que nao conhecemos: gravado e ignorado
        String unknown = eventBody("evt_novo_" + UUID.randomUUID(), "PAYMENT_ALGO_NOVO_DO_GATEWAY", t.gatewayId(), now.plusSeconds(5));
        assertThat(post(unknown, fakeGateway.sign(unknown, now)).status()).isEqualTo(200);
        processor.processPending();
        assertThat(status(t)).isEqualTo("ATIVA");
        assertThat(count("select count(*) from evento_gateway where gateway_assinatura_id = ? and status = 'IGNORADO'", t.gatewayId())).isEqualTo(1);
    }

    @Test
    void theApplicationRoleCannotReadTheGatewayInboxOrTheSimulatorState() throws SQLException {
        try (Connection db = connectAs("temandei_app", APP_PASSWORD); PreparedStatement ps = db.prepareStatement("select count(*) from evento_gateway")) {
            org.assertj.core.api.Assertions.assertThatThrownBy(ps::executeQuery).hasMessageContaining("permission denied");
        }
        try (Connection db = connectAs("temandei_app", APP_PASSWORD); PreparedStatement ps = db.prepareStatement("select count(*) from fake_assinatura")) {
            org.assertj.core.api.Assertions.assertThatThrownBy(ps::executeQuery).hasMessageContaining("permission denied");
        }
    }

    @Test
    void aRepeatedEventIsProcessedOnlyOnce() {
        Tenant t = tenant();
        control.setBehavior(true, false, 0); // o proximo evento sera entregue duas vezes
        control.emit(t.gatewayId(), EventTypes.PAYMENT_CONFIRMED);

        sync();

        assertThat(status(t)).isEqualTo("ATIVA");
        assertThat(count("select count(*) from evento_gateway where gateway_assinatura_id = ? and repeticoes = 1", t.gatewayId())).as("o gateway reenviou uma vez").isEqualTo(1);
        assertThat(count("select count(*) from assinatura_evento where escritorio_id = ? and tipo = 'PAYMENT_CONFIRMED'", t.officeId())).isEqualTo(1);
        // e entregar o mesmo corpo de novo, na mao, tambem nao muda nada
        sync();
        assertThat(count("select count(*) from assinatura_evento where escritorio_id = ? and tipo = 'PAYMENT_CONFIRMED'", t.officeId())).isEqualTo(1);
    }

    @Test
    void shuffledDeliveryEndsInTheStateOfTheLatestOccurredEvent() {
        Tenant t = tenant();
        Instant base = clock.instant();
        control.setBehavior(false, true, 0); // entrega do mais novo para o mais antigo
        control.emitAt(t.gatewayId(), EventTypes.PAYMENT_CONFIRMED, base.plusSeconds(10));
        control.emitAt(t.gatewayId(), EventTypes.PAYMENT_OVERDUE, base.plusSeconds(20));
        control.emitAt(t.gatewayId(), EventTypes.PAYMENT_CONFIRMED, base.plusSeconds(30));
        control.emitAt(t.gatewayId(), EventTypes.INVOICE_AUTHORIZED, base.plusSeconds(31));
        control.emitAt(t.gatewayId(), EventTypes.INVOICE_ERROR, base.plusSeconds(32));

        sync();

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
        Tenant t = tenant();
        Instant base = clock.instant();
        String newer = eventBody("evt_novo_" + UUID.randomUUID(), EventTypes.PAYMENT_CONFIRMED, t.gatewayId(), base.plusSeconds(30));
        String older = eventBody("evt_velho_" + UUID.randomUUID(), EventTypes.PAYMENT_OVERDUE, t.gatewayId(), base.plusSeconds(20));

        assertThat(post(newer, fakeGateway.sign(newer, base)).status()).isEqualTo(200);
        processor.processPending();
        assertThat(status(t)).isEqualTo("ATIVA");
        assertThat(post(older, fakeGateway.sign(older, base)).status()).isEqualTo(200);
        processor.processPending();

        assertThat(status(t)).as("o atraso de antes da confirmacao nao desfaz a confirmacao").isEqualTo("ATIVA");
        assertThat(count("select count(*) from assinatura_evento where escritorio_id = ? and resultado = 'IGNORADO_FORA_DE_ORDEM'", t.officeId())).isEqualTo(1);
    }

    @Test
    void anEventThatArrivesBeforeTheSubscriptionIsRecordedIsRetriedAndThenGivenUp() {
        Instant now = clock.instant();
        String body = eventBody("evt_orfao_" + UUID.randomUUID(), EventTypes.PAYMENT_CONFIRMED, "sub_que_nao_existe", now);
        assertThat(post(body, fakeGateway.sign(body, now)).status()).isEqualTo(200);

        processor.processPending();
        assertThat(count("select count(*) from evento_gateway where gateway_assinatura_id = 'sub_que_nao_existe' and status = 'RECEBIDO' and tentativas = 1")).isEqualTo(1);
        for (int i = 0; i < 6; i++) {
            clock.advance(java.time.Duration.ofMinutes(1));
            processor.processPending();
        }
        assertThat(count("select count(*) from evento_gateway where gateway_assinatura_id = 'sub_que_nao_existe' and status = 'IGNORADO'")).isEqualTo(1);
    }

    @Test
    void afterConsecutiveFailuresTheGatewayPausesItsQueueAndReconciliationRecoversTheState() {
        Tenant t = tenant();
        control.emit(t.gatewayId(), EventTypes.PAYMENT_CONFIRMED);
        control.setBehavior(false, false, 50); // a aplicacao "nao responde": todas as entregas falham

        FakeGatewayControl.Result first = control.deliverPending(url());

        assertThat(first.failed()).isEqualTo(1);
        for (int i = 0; i < 4; i++) {
            control.emit(t.gatewayId(), EventTypes.INVOICE_AUTHORIZED);
        }
        FakeGatewayControl.Result second = control.deliverPending(url());
        assertThat(second.paused()).as("depois de falhas seguidas a fila pausa").isTrue();
        FakeGatewayControl.Result paused = control.deliverPending(url());
        assertThat(paused.delivered()).isZero();
        processor.processPending();
        assertThat(status(t)).as("nenhum webhook chegou").isEqualTo("TRIAL");

        // a reconciliacao pergunta ao gateway e corrige sem webhook
        processor.reconcile(java.time.Duration.ZERO);
        assertThat(status(t)).isEqualTo("ATIVA");

        // retomada a fila, os eventos atrasados chegam e nada se corrompe
        control.setBehavior(false, false, 0);
        control.resume();
        sync();
        assertThat(status(t)).isEqualTo("ATIVA");
        assertThat(control.pendingCount()).isZero();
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

    @Test
    void storageBeyondThePlanBlocksNewUploadsButNotTheClientOfALateSubscription() {
        ensureTestPlan();
        Tenant t = tenant();
        usePlan(t, TEST_PLAN); // 1 MB (limite duro de ~1,1 MB)
        ApiClient.Response template = t.office().api().post("/api/modelos", Map.of("nome", "Modelo " + UUID.randomUUID(), "categoria", "OUTRO",
                "prazoPadraoDias", 7, "itens", List.of(Map.of("titulo", "Arquivo", "instrucao", "x", "tipo", "ARQUIVO", "obrigatorio", true))));
        String clientId = newClient(t.office(), "Cliente espaco");
        ApiClient.Response request = t.office().api().post("/api/solicitacoes", Map.of("clienteId", clientId, "modeloId", template.text("id"), "lembretesAutomaticos", false));
        String token = request.text("link").substring(request.text("link").lastIndexOf('/') + 1);
        String itemId = request.body().path("solicitacao").path("itens").get(0).path("id").asString("");
        ApiClient publicClient = new ApiClient(port);

        // assinatura atrasada: o cliente final ainda consegue enviar (so o escritorio fica limitado)
        control.emit(t.gatewayId(), EventTypes.PAYMENT_OVERDUE);
        sync();
        assertThat(status(t)).isEqualTo("ATRASADA");
        ApiClient.Response small = publicClient.post("/api/public/r/" + token + "/itens/" + itemId + "/envios", Map.of("nome", "a.pdf", "tamanho", 1000));
        assertThat(small.status()).as(small.raw()).isEqualTo(201);

        // maior do que o espaco do plano: recusado
        ApiClient.Response big = publicClient.post("/api/public/r/" + token + "/itens/" + itemId + "/envios", Map.of("nome", "b.pdf", "tamanho", 2 * 1024 * 1024));
        assertThat(big.status()).isEqualTo(409);
        assertThat(big.text("code")).isEqualTo("LIMITE_DE_ARMAZENAMENTO");
    }

    @Test
    void changingPlanUpdatesTheGatewayAndRefusesAPlanTheCurrentUsageDoesNotFit() {
        ensureTestPlan();
        Tenant t = tenant();
        login(t.office());
        ApiClient.Response up = t.office().api().post("/api/assinatura/plano", Map.of("plano", "PROFISSIONAL"));
        assertThat(up.status()).as(up.raw()).isEqualTo(200);
        assertThat(up.body().path("plano").path("codigo").asString("")).isEqualTo("PROFISSIONAL");
        String atGateway = BillingIntegrationTest.<String>query("select plano_codigo from fake_assinatura where id = ?", rs -> {
            rs.next();
            return rs.getString(1);
        }, t.gatewayId());
        String onOffice = BillingIntegrationTest.<String>query("select plano from escritorio where id = ?", rs -> {
            rs.next();
            return rs.getString(1);
        }, t.officeId());
        assertThat(atGateway).isEqualTo("PROFISSIONAL");
        assertThat(onOffice).isEqualTo("PROFISSIONAL");

        // 4 usuarios (convites) nao cabem no plano de teste (3)
        for (int i = 0; i < 4; i++) {
            assertThat(t.office().api().post("/api/usuarios/convites", Map.of("email", "u-" + UUID.randomUUID() + "@teste.com", "papel", "COLAB")).status()).isEqualTo(201);
        }
        ApiClient.Response down = t.office().api().post("/api/assinatura/plano", Map.of("plano", TEST_PLAN));
        assertThat(down.status()).isEqualTo(409);
        assertThat(down.text("code")).isEqualTo("USO_ACIMA_DO_PLANO");
        assertThat(t.office().api().post("/api/assinatura/plano", Map.of("plano", "NAO_EXISTE")).status()).isEqualTo(400);
    }

    @Test
    void eachOfficeOnlySeesItsOwnSubscription() {
        Tenant a = tenant();
        Tenant b = tenant();
        control.emit(a.gatewayId(), EventTypes.PAYMENT_CONFIRMED);
        sync();

        assertThat(view(a).status()).isEqualTo("ATIVA");
        assertThat(view(b).status()).isEqualTo("TRIAL");
        assertThat(b.office().api().get("/api/simulacao/gateway").body().path("assinaturaGateway").asString("")).isEqualTo(b.gatewayId());
    }
}
