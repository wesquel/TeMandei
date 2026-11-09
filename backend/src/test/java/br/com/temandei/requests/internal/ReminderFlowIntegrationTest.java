package br.com.temandei.requests.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.notifications.EmailSender.EmailMessage;
import br.com.temandei.support.ApiClient;
import br.com.temandei.support.MutableClock;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.RecordingEmailConfig;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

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
 * Semana 5 de ponta a ponta com RELOGIO ACELERADO: o teste decide que dia e e hora sao e chama o motor de notificacoes, sem
 * esperar nada. Cobre a sequencia inteira, a parada ao completar, a reavaliacao no momento do envio (pausa, contato recusou,
 * fora do horario, limite semanal), o resumo das 8h, o bounce/reclamacao por webhook e a recorrencia mensal.
 * <p>
 * Linha do tempo: segunda 19/10/2026, 12h em Sao Paulo (15h UTC); prazo na segunda 26/10. Com a sequencia padrao os
 * lembretes caem em 19/10 (agora), 21/10, 23/10 (a vespera, domingo, recua para a sexta), 26/10, 27/10 e 29/10, as 9h.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "temandei.mail.webhook-secret=segredo-do-webhook-de-teste")
@Import({RecordingEmailConfig.class, ReminderFlowIntegrationTest.TestClock.class})
class ReminderFlowIntegrationTest extends PostgresTestBase {

    private static final Instant T0 = Instant.parse("2026-10-19T15:00:00Z");
    private static final String WEBHOOK_SECRET = "segredo-do-webhook-de-teste";
    private static final JsonMapper JSON = JsonMapper.builder().build();

    @TestConfiguration
    static class TestClock {
        @Bean
        @Primary
        MutableClock testClock() {
            return new MutableClock(T0);
        }
    }

    @LocalServerPort
    int port;

    @Autowired
    MutableClock clock;

    @Autowired
    NotificationEngine engine;

    @BeforeEach
    void backToMonday() {
        clock.set(T0);
    }

    // ------------------------------------------------------------------------------ montagem

    private record Scenario(Office office, UUID officeId, String requestId, String link, String clientEmail, String clientId,
                            String templateId, String contactId, Map<String, String> itemIds) {
        String token() {
            return link.substring(link.lastIndexOf('/') + 1);
        }
    }

    private Scenario scenario() {
        Office office = TestOffices.newOffice(port);
        String templateId = createTemplate(office);
        String email = "cliente-" + UUID.randomUUID() + "@teste.com";
        ApiClient.Response client = office.api().post("/api/clientes", Map.of("nome", "Padaria " + UUID.randomUUID(),
                "etiquetas", List.of("mensal"), "contatos", List.of(Map.of("nome", "Sr. João", "email", email))));
        assertThat(client.status()).as(client.raw()).isEqualTo(201);
        String clientId = client.text("id");
        String contactId = client.body().path("contatos").get(0).path("id").asString("");
        return newRequest(office, templateId, clientId, email, contactId);
    }

    private String createTemplate(Office office) {
        List<Map<String, Object>> items = List.of(
                Map.of("titulo", "Regime", "instrucao", "Qual o regime", "tipo", "TEXTO", "obrigatorio", true),
                Map.of("titulo", "Faturamento", "instrucao", "Quanto faturou", "tipo", "TEXTO", "obrigatorio", true));
        ApiClient.Response template = office.api().post("/api/modelos", Map.of("nome", "Modelo " + UUID.randomUUID(),
                "categoria", "OUTRO", "prazoPadraoDias", 7, "itens", items));
        assertThat(template.status()).as(template.raw()).isEqualTo(201);
        return template.text("id");
    }

    private Scenario newRequest(Office office, String templateId, String clientId, String email, String contactId) {
        ApiClient.Response created = office.api().post("/api/solicitacoes", Map.of("clienteId", clientId,
                "modeloId", templateId, "prazo", "2026-10-26"));
        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        // os ids dos itens sao lidos agora, com o relogio no inicio: depois de "pular dias" a sessao do escritorio expira
        Map<String, String> itemIds = new LinkedHashMap<>();
        created.body().path("solicitacao").path("itens").forEach(i -> itemIds.put(i.path("titulo").asString(""), i.path("id").asString("")));
        return new Scenario(office, officeId(office.officeName()), created.body().path("solicitacao").path("id").asString(""),
                created.text("link"), email, clientId, templateId, contactId, itemIds);
    }

    private ApiClient.Response answer(Scenario s, String itemTitle, String text) {
        return new ApiClient(port).put("/api/public/r/" + s.token() + "/itens/" + s.itemIds().get(itemTitle) + "/resposta",
                Map.of("texto", text));
    }

    /** A sessao do escritorio vale 12h no relogio do servidor; ao pular dias o teste entra de novo. */
    private void login(Office office) {
        ApiClient.Response response = office.api().post("/api/auth/login",
                Map.of("email", office.email(), "senha", TestOffices.PASSWORD));
        assertThat(response.status()).as(response.raw()).isEqualTo(200);
    }

    private void at(String instant) {
        clock.set(Instant.parse(instant));
    }

    private void run(Scenario s) {
        engine.processOffice(s.officeId());
    }

    private static List<EmailMessage> mailTo(String address) {
        // os e-mails de onboarding (boas-vindas e dicas) tem teste proprio (OnboardingIntegrationTest)
        return RecordingEmailConfig.SENT.stream().filter(m -> m.to().equalsIgnoreCase(address))
                .filter(m -> !m.textBody().contains("Dicas de início") && !m.subject().contains("Confirme o seu e-mail")).toList();
    }

    // ------------------------------------------------------------------ banco (papel do sistema, ignora o RLS)

    private <T> T query(String sql, SqlReader<T> reader, Object... args) {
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

    private void execute(String sql, Object... args) {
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

    private UUID officeId(String name) {
        return query("select id from escritorio where nome = ?", rs -> {
            rs.next();
            return rs.getObject(1, UUID.class);
        }, name);
    }

    /** "1:ENVIADO,2:PENDENTE,3:PULADO:PAUSADA": um item por passo da sequencia. */
    private String states(Scenario s) {
        return query("""
                select string_agg(ordem || ':' || status || coalesce(':' || motivo, ''), ',' order by ordem)
                from lembrete where solicitacao_id = ?""", rs -> {
            rs.next();
            return rs.getString(1);
        }, UUID.fromString(s.requestId()));
    }

    private int count(String sql, Object... args) {
        return query(sql, rs -> {
            rs.next();
            return rs.getInt(1);
        }, args);
    }

    private Instant scheduledAt(Scenario s, int order) {
        return query("select programado_para from lembrete where solicitacao_id = ? and ordem = ?", rs -> {
            rs.next();
            return rs.getTimestamp(1).toInstant();
        }, UUID.fromString(s.requestId()), order);
    }

    // ------------------------------------------------------------------ a sequencia inteira

    @Test
    void generatesOneReminderPerStepOnBusinessDaysAtNine() {
        Scenario s = scenario();

        assertThat(states(s)).isEqualTo("1:PENDENTE,2:PENDENTE,3:PENDENTE,4:PENDENTE,5:PENDENTE,6:PENDENTE");
        assertThat(scheduledAt(s, 1)).as("dia 0 sai agora").isEqualTo(T0);
        assertThat(scheduledAt(s, 2)).as("+2 dias, 9h em Sao Paulo").isEqualTo(Instant.parse("2026-10-21T12:00:00Z"));
        assertThat(scheduledAt(s, 3)).as("vespera cai no domingo 25/10: recua para a sexta").isEqualTo(Instant.parse("2026-10-23T12:00:00Z"));
        assertThat(scheduledAt(s, 4)).isEqualTo(Instant.parse("2026-10-26T12:00:00Z"));
        assertThat(scheduledAt(s, 5)).isEqualTo(Instant.parse("2026-10-27T12:00:00Z"));
        assertThat(scheduledAt(s, 6)).isEqualTo(Instant.parse("2026-10-29T12:00:00Z"));
    }

    @Test
    void theWholeSequenceRunsWithAcceleratedTimeSendingOnlyWhatIsMissing() {
        Scenario s = scenario();

        // 19/10: o job descobre o escritorio sozinho (consulta do sistema) e manda o primeiro aviso, com o mesmo link da tela
        engine.runOnce();
        List<EmailMessage> mails = mailTo(s.clientEmail());
        assertThat(mails).hasSize(1);
        EmailMessage first = mails.get(0);
        assertThat(first.subject()).contains("documentos para enviar até 26/10/2026");
        assertThat(first.textBody()).contains("Regime", "Faturamento").contains(s.link()).contains("Prazo: 26/10/2026.");
        assertThat(first.textBody()).as("o primeiro aviso diz que e automatico").contains("mensagem automática do escritório " + s.office().officeName());
        assertThat(first.htmlBody()).as("o mesmo aviso tambem vai em HTML, com o botao para o mesmo link")
                .contains(s.office().officeName(), ">Enviar meus documentos</a>", "href=\"" + s.link() + "\"");
        assertThat(first.fromName()).as("nome do remetente = o escritorio").isEqualTo(s.office().officeName());
        assertThat(first.replyTo()).as("respostas vao para quem criou").isEqualTo(s.office().email());
        assertThat(first.headers().get("List-Unsubscribe")).as("cancelar inscricao escreve para o escritorio")
                .startsWith("<mailto:" + s.office().email() + "?subject=").endsWith(">");
        assertThat(states(s)).startsWith("1:ENVIADO,2:PENDENTE");

        // rodar de novo no mesmo minuto nao repete
        run(s);
        assertThat(mailTo(s.clientEmail())).hasSize(1);

        // 21/10: segundo lembrete, com os dois itens
        at("2026-10-21T12:00:00Z");
        run(s);
        assertThat(mailTo(s.clientEmail())).hasSize(2);
        assertThat(mailTo(s.clientEmail()).get(1).subject()).contains("lembrete, faltam 2 itens");

        // o cliente envia o regime: os proximos lembretes falam so do que falta
        assertThat(answer(s, "Regime", "Simples Nacional").status()).isEqualTo(200);
        at("2026-10-23T12:00:00Z");
        run(s);
        EmailMessage third = mailTo(s.clientEmail()).get(2);
        assertThat(third.subject()).contains("lembrete, falta 1 item");
        assertThat(third.textBody()).contains("Faturamento").doesNotContain("Regime")
                .as("o lembrete diz que e automatico").contains("lembrete automático do escritório " + s.office().officeName());

        at("2026-10-26T12:00:00Z");
        run(s);
        assertThat(mailTo(s.clientEmail()).get(3).subject()).contains("o prazo é hoje");

        at("2026-10-27T12:00:00Z");
        run(s);
        assertThat(mailTo(s.clientEmail()).get(4).subject()).contains("o prazo passou");

        // 29/10: ultimo passo; alem do lembrete, o contador e avisado de que o cliente nao respondeu
        at("2026-10-29T12:00:00Z");
        run(s);
        assertThat(mailTo(s.clientEmail())).hasSize(6);
        assertThat(states(s)).isEqualTo("1:ENVIADO,2:ENVIADO,3:ENVIADO,4:ENVIADO,5:ENVIADO,6:ENVIADO");
        List<EmailMessage> alerts = mailTo(s.office().email()).stream().filter(m -> m.subject().contains("ainda não respondeu")).toList();
        assertThat(alerts).hasSize(1);
        assertThat(alerts.get(0).textBody()).contains("/solicitacoes/" + s.requestId());

        // tudo ficou na trilha, sem vazar nada alem do necessario
        assertThat(count("select count(*) from evento where solicitacao_id = ? and tipo = 'LEMBRETE_ENVIADO'",
                UUID.fromString(s.requestId()))).isEqualTo(6);
    }

    @Test
    void everythingStopsWhenTheClientCompletesAndTheOfficeIsToldRightAway() {
        Scenario s = scenario();
        run(s);
        assertThat(mailTo(s.clientEmail())).hasSize(1);

        assertThat(answer(s, "Regime", "MEI").status()).isEqualTo(200);
        assertThat(answer(s, "Faturamento", "R$ 8.000").status()).isEqualTo(200);
        assertThat(states(s)).as("os passos que faltavam foram cancelados na hora")
                .isEqualTo("1:ENVIADO,2:CANCELADO:COMPLETA,3:CANCELADO:COMPLETA,4:CANCELADO:COMPLETA,5:CANCELADO:COMPLETA,"
                        + "6:CANCELADO:COMPLETA");

        run(s);
        List<EmailMessage> toOffice = mailTo(s.office().email());
        assertThat(toOffice).hasSize(1);
        assertThat(toOffice.get(0).subject()).contains("terminou de enviar");
        assertThat(toOffice.get(0).textBody()).contains("/solicitacoes/" + s.requestId());

        // dias depois, nenhum lembrete a mais
        at("2026-10-29T12:00:00Z");
        run(s);
        assertThat(mailTo(s.clientEmail())).hasSize(1);
        assertThat(mailTo(s.office().email()).stream().filter(m -> m.subject().contains("ainda não respondeu"))).isEmpty();
    }

    @Test
    void theOfficeCanTurnOffTheCompletionNotice() {
        Scenario s = scenario();
        ApiClient.Response prefs = s.office().api().put("/api/conta/notificacoes", Map.of("avisarConclusao", false, "resumoDiario", true));
        assertThat(prefs.status()).as(prefs.raw()).isEqualTo(200);
        assertThat(s.office().api().get("/api/conta/notificacoes").body().path("avisarConclusao").asBoolean(true)).isFalse();

        answer(s, "Regime", "MEI");
        answer(s, "Faturamento", "R$ 1");
        run(s);

        assertThat(mailTo(s.office().email()).stream().filter(m -> m.subject().contains("terminou de enviar"))).isEmpty();
    }

    // ------------------------------------------------------------------ reavaliacao no momento do envio

    @Test
    void aPausedRequestSkipsTheStepsThatFallDueAndResumesWhenAsked() {
        Scenario s = scenario();
        ApiClient.Response paused = s.office().api().post("/api/solicitacoes/" + s.requestId() + "/lembretes/pausa",
                Map.of("pausados", true));
        assertThat(paused.status()).as(paused.raw()).isEqualTo(200);
        assertThat(paused.body().path("lembretesPausados").asBoolean(false)).isTrue();

        run(s);
        assertThat(mailTo(s.clientEmail())).isEmpty();
        assertThat(states(s)).startsWith("1:PULADO:PAUSADA,2:PENDENTE");

        s.office().api().post("/api/solicitacoes/" + s.requestId() + "/lembretes/pausa", Map.of("pausados", false));
        at("2026-10-21T12:00:00Z");
        run(s);
        assertThat(mailTo(s.clientEmail())).hasSize(1);
    }

    @Test
    void aContactWhoAskedToStopNeverReceivesTheReminder() {
        Scenario s = scenario();
        execute("update contato set recusou_mensagens = true where id = ?", UUID.fromString(s.contactId()));

        run(s);

        assertThat(mailTo(s.clientEmail())).isEmpty();
        assertThat(states(s)).startsWith("1:PULADO:CONTATO_RECUSOU");
    }

    @Test
    void outsideBusinessHoursTheStepWaitsForTheNextBusinessMorning() {
        Scenario s = scenario();

        // terca 20/10 as 20h30 em Sao Paulo (23h30 UTC): fora do horario, nada sai e o passo vai para quarta as 9h
        at("2026-10-20T23:30:00Z");
        run(s);
        assertThat(mailTo(s.clientEmail())).isEmpty();
        assertThat(states(s)).startsWith("1:PENDENTE:FORA_DA_JANELA");
        assertThat(scheduledAt(s, 1)).isEqualTo(Instant.parse("2026-10-21T12:00:00Z"));

        // sabado 24/10: a vespera (sexta) venceu durante a semana mas o dia nao e util; segunda 9h
        at("2026-10-24T15:00:00Z");
        run(s);
        assertThat(mailTo(s.clientEmail())).isEmpty();
        assertThat(scheduledAt(s, 3)).isEqualTo(Instant.parse("2026-10-26T12:00:00Z"));

        // segunda 26/10 as 9h: venceram juntos o passo da vespera e o do prazo; vai so o mais recente
        at("2026-10-26T12:00:00Z");
        run(s);
        assertThat(mailTo(s.clientEmail())).hasSize(1);
        assertThat(mailTo(s.clientEmail()).get(0).subject()).contains("o prazo é hoje");
        assertThat(states(s)).isEqualTo(
                "1:PULADO:SUBSTITUIDO,2:PULADO:SUBSTITUIDO,3:PULADO:SUBSTITUIDO,4:ENVIADO,5:PENDENTE,6:PENDENTE");
    }

    @Test
    void theWeeklyLimitPerContactDefersTheExtraReminder() {
        Scenario first = scenario();
        List<Scenario> all = new ArrayList<>(List.of(first));
        for (int i = 0; i < 5; i++) {
            all.add(newRequest(first.office(), first.templateId(), first.clientId(), first.clientEmail(), first.contactId()));
        }

        run(first);

        assertThat(mailTo(first.clientEmail())).as("o limite padrao e 5 por semana por contato").hasSize(5);
        long deferred = all.stream().filter(s -> states(s).startsWith("1:PENDENTE:LIMITE_SEMANAL")).count();
        assertThat(deferred).isEqualTo(1);
    }

    @Test
    void aLateSubscriptionStopsTheRemindersButNotThePendingOnesFromComingBackWhenItIsPaid() {
        Scenario s = scenario();
        execute("update assinatura set status = 'ATRASADA' where escritorio_id = ?", s.officeId());

        run(s);
        assertThat(mailTo(s.clientEmail())).as("nenhum lembrete sai com a assinatura atrasada").isEmpty();
        assertThat(states(s)).startsWith("1:PENDENTE");

        // pagou: o proximo passo vencido sai
        execute("update assinatura set status = 'ATIVA' where escritorio_id = ?", s.officeId());
        run(s);
        assertThat(mailTo(s.clientEmail())).hasSize(1);
    }

    // ------------------------------------------------------------------------------- resumo diario

    @Test
    void theDailySummaryGoesOutOncePerBusinessDayAfterEightWithWhatNeedsAttention() {
        Scenario s = scenario();

        // terca 27/10 as 8h30 em Sao Paulo: a solicitacao venceu ontem
        at("2026-10-27T11:30:00Z");
        run(s);
        List<EmailMessage> summaries = mailTo(s.office().email()).stream().filter(m -> m.subject().startsWith("Resumo do dia")).toList();
        assertThat(summaries).hasSize(1);
        assertThat(summaries.get(0).subject()).contains("27/10/2026");
        assertThat(summaries.get(0).textBody()).contains("1 solicitação com prazo vencido").contains("/hoje");

        // rodar de novo no mesmo dia nao repete
        run(s);
        run(s);
        assertThat(mailTo(s.office().email()).stream().filter(m -> m.subject().startsWith("Resumo do dia"))).hasSize(1);

        // sabado: nada; terca 03/11 (segunda 02/11 e Finados): outro resumo
        at("2026-10-31T12:00:00Z");
        run(s);
        assertThat(mailTo(s.office().email()).stream().filter(m -> m.subject().startsWith("Resumo do dia"))).hasSize(1);
        at("2026-11-03T12:00:00Z");
        run(s);
        assertThat(mailTo(s.office().email()).stream().filter(m -> m.subject().startsWith("Resumo do dia"))).hasSize(2);
    }

    @Test
    void aStalledRequestIsLeftOutOfTheDailySummaryUntilTheThresholdGrows() {
        Scenario s = scenario(); // prazo 26/10

        // quarta 04/11: atrasada ha 9 dias, ainda e urgencia
        at("2026-11-04T12:00:00Z");
        run(s);
        assertThat(mailTo(s.office().email()).stream().filter(m -> m.subject().startsWith("Resumo do dia"))).hasSize(1);

        // quarta 09/12: atrasada ha 44 dias (a partir de 30 e "parada"): nao ha mais o que pedir atencao, e o e-mail nao sai
        at("2026-12-09T12:00:00Z");
        run(s);
        assertThat(mailTo(s.office().email()).stream().filter(m -> m.subject().startsWith("Resumo do dia")))
                .as("a parada sai do resumo").hasSize(1);

        // com o limite em 365 dias a mesma solicitacao volta a ser urgencia
        execute("update escritorio set dias_parada = 365 where id = ?", s.officeId());
        at("2026-12-10T12:00:00Z");
        run(s);
        assertThat(mailTo(s.office().email()).stream().filter(m -> m.subject().startsWith("Resumo do dia"))).hasSize(2);
    }

    @Test
    void noSummaryBeforeEightAndNoneWhenThereIsNothingToReport() {
        Scenario s = scenario();
        answer(s, "Regime", "MEI");
        answer(s, "Faturamento", "R$ 1");
        // completa e ainda nao revisada: aparece como "para conferir"; depois de concluida, nada pede atencao
        s.office().api().post("/api/solicitacoes/" + s.requestId() + "/aceitar-todos", Map.of());
        assertThat(s.office().api().post("/api/solicitacoes/" + s.requestId() + "/concluir", Map.of()).status()).isEqualTo(200);

        at("2026-10-20T09:30:00Z"); // 6h30 em Sao Paulo
        run(s);
        at("2026-10-20T12:00:00Z"); // 9h
        run(s);

        assertThat(mailTo(s.office().email()).stream().filter(m -> m.subject().startsWith("Resumo do dia"))).isEmpty();
    }

    // ------------------------------------------------------------------------- bounce e reclamacao

    private String fixture(String name, String address, String messageId) throws IOException {
        try (var in = getClass().getResourceAsStream("/email-feedback/" + name + ".json")) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8).replace("__ADDRESS__", address)
                    .replace("__MESSAGE_ID__", messageId);
        }
    }

    private ApiClient.Response webhook(String body, String secret) {
        Map<String, String> headers = secret == null ? Map.of() : Map.of("X-Webhook-Secret", secret);
        return new ApiClient(port).postRaw("/api/webhooks/email", body, headers);
    }

    private String providerIdOfFirstReminder(Scenario s) {
        return query("select provider_message_id from notificacao_envio where solicitacao_id = ? and tipo = 'LEMBRETE' "
                + "and status = 'ENVIADO' order by enviado_em limit 1", rs -> {
            rs.next();
            return rs.getString(1);
        }, UUID.fromString(s.requestId()));
    }

    private boolean emailMarkedInvalid(Scenario s) {
        return count("select count(*) from contato where id = ? and email_invalido_em is not null",
                UUID.fromString(s.contactId())) == 1;
    }

    @Test
    void aPermanentBounceMarksTheEmailInvalidAndTheNextRemindersAreSkipped() throws IOException {
        Scenario s = scenario();
        run(s);
        String messageId = providerIdOfFirstReminder(s);

        // sem segredo ou com segredo errado: recusado
        assertThat(webhook(fixture("bounce-permanent", s.clientEmail(), messageId), null).status()).isEqualTo(401);
        assertThat(webhook(fixture("bounce-permanent", s.clientEmail(), messageId), "errado").status()).isEqualTo(401);
        assertThat(emailMarkedInvalid(s)).isFalse();

        // entrega e falha passageira nao mudam nada
        assertThat(webhook(fixture("delivery", s.clientEmail(), messageId), WEBHOOK_SECRET).status()).isEqualTo(204);
        assertThat(webhook(fixture("bounce-transient", s.clientEmail(), messageId), WEBHOOK_SECRET).status()).isEqualTo(204);
        assertThat(emailMarkedInvalid(s)).isFalse();

        // mensagem desconhecida: aceita e ignorada
        assertThat(webhook(fixture("bounce-permanent", s.clientEmail(), "id-que-nao-existe"), WEBHOOK_SECRET).status()).isEqualTo(204);
        assertThat(emailMarkedInvalid(s)).isFalse();

        // bounce permanente, no formato do SNS (envelope com a mensagem dentro)
        String envelope = JSON.writeValueAsString(Map.of("Type", "Notification",
                "Message", fixture("bounce-permanent", s.clientEmail(), messageId)));
        assertThat(webhook(envelope, WEBHOOK_SECRET).status()).isEqualTo(204);
        assertThat(emailMarkedInvalid(s)).isTrue();
        assertThat(count("select count(*) from evento where solicitacao_id = ? and tipo = 'EMAIL_DEVOLVIDO'",
                UUID.fromString(s.requestId()))).isEqualTo(1);

        // o proximo lembrete e pulado, e a tela do contato mostra o problema
        at("2026-10-21T12:00:00Z");
        run(s);
        assertThat(mailTo(s.clientEmail())).hasSize(1);
        assertThat(states(s)).startsWith("1:ENVIADO,2:PULADO:EMAIL_INVALIDO");
        login(s.office());
        JsonNode contact = s.office().api().get("/api/clientes/" + s.clientId()).body().path("contatos").get(0);
        assertThat(contact.path("emailInvalido").asBoolean(false)).isTrue();

        // o escritorio corrige o endereco: os lembretes voltam
        ApiClient.Response fixed = s.office().api().put("/api/clientes/" + s.clientId() + "/contatos/" + s.contactId(),
                Map.of("nome", "Sr. João", "email", "novo-" + s.clientEmail()));
        assertThat(fixed.status()).as(fixed.raw()).isEqualTo(200);
        assertThat(emailMarkedInvalid(s)).isFalse();
        at("2026-10-23T12:00:00Z");
        run(s);
        assertThat(mailTo("novo-" + s.clientEmail())).hasSize(1);
    }

    @Test
    void aSpamComplaintStopsAllMessagesToTheContact() throws IOException {
        Scenario s = scenario();
        run(s);
        String messageId = providerIdOfFirstReminder(s);

        assertThat(webhook(fixture("complaint", s.clientEmail(), messageId), WEBHOOK_SECRET).status()).isEqualTo(204);

        assertThat(count("select count(*) from contato where id = ? and recusou_mensagens", UUID.fromString(s.contactId())))
                .isEqualTo(1);
        at("2026-10-21T12:00:00Z");
        run(s);
        assertThat(mailTo(s.clientEmail())).hasSize(1);
        assertThat(states(s)).startsWith("1:ENVIADO,2:PULADO:CONTATO_RECUSOU");
    }

    // --------------------------------------------------------------------------- recorrencia mensal

    @Test
    void theMonthlyRecurrenceCreatesOneRequestPerClientPerMonthEvenIfTheJobRunsManyTimes() {
        Office office = TestOffices.newOffice(port);
        String templateId = createTemplate(office);
        List<String> emails = new ArrayList<>();
        for (int i = 0; i < 2; i++) {
            String email = "mensal-" + UUID.randomUUID() + "@teste.com";
            emails.add(email);
            assertThat(office.api().post("/api/clientes", Map.of("nome", "Cliente " + UUID.randomUUID(), "etiquetas", List.of("mensal"),
                    "contatos", List.of(Map.of("nome", "Contato", "email", email)))).status()).isEqualTo(201);
        }
        // um terceiro cliente fora da etiqueta nao entra
        assertThat(office.api().post("/api/clientes", Map.of("nome", "Outro " + UUID.randomUUID(), "etiquetas", List.of("anual"),
                "contatos", List.of(Map.of("nome", "Contato", "email", "anual-" + UUID.randomUUID() + "@teste.com")))).status())
                .isEqualTo(201);

        Map<String, Object> input = new LinkedHashMap<>();
        input.put("nome", "Fechamento");
        input.put("modeloId", templateId);
        input.put("etiqueta", "mensal");
        input.put("diaDoMes", 19);
        input.put("prazoDias", 7);
        ApiClient.Response created = office.api().post("/api/recorrencias", input);
        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        assertThat(created.body().path("modeloNome").asString("")).startsWith("Modelo ");
        UUID officeId = officeId(office.officeName());

        engine.processOffice(officeId);
        engine.processOffice(officeId);
        engine.processOffice(officeId);
        assertThat(count("select count(*) from solicitacao where escritorio_id = ?", officeId)).isEqualTo(2);
        assertThat(count("select count(*) from solicitacao where escritorio_id = ? and titulo like 'Fechamento — %(10/2026)'",
                officeId)).isEqualTo(2);
        emails.forEach(email -> assertThat(mailTo(email)).as("o primeiro aviso de cada solicitacao sai logo").hasSize(1));
        assertThat(office.api().get("/api/recorrencias").body().get(0).path("ultimaCompetencia").asString("")).isEqualTo("2026-10");

        // mesmo se a marca do mes se perder (queda no meio do job), cada cliente continua com uma so solicitacao
        execute("update recorrencia set ultima_competencia = null where escritorio_id = ?", officeId);
        engine.processOffice(officeId);
        assertThat(count("select count(*) from solicitacao where escritorio_id = ?", officeId)).isEqualTo(2);

        // mes seguinte, no dia 19: mais uma rodada
        at("2026-11-19T15:00:00Z");
        engine.processOffice(officeId);
        assertThat(count("select count(*) from solicitacao where escritorio_id = ?", officeId)).isEqualTo(4);
        assertThat(count("select count(*) from solicitacao where escritorio_id = ? and titulo like 'Fechamento — %(11/2026)'",
                officeId)).isEqualTo(2);
    }

    @Test
    void recurrenceRulesAreValidatedAndOnlyForTheOwnOffice() {
        Office office = TestOffices.newOffice(port);
        Office other = TestOffices.newOffice(port);
        String templateId = createTemplate(office);

        ApiClient.Response badDay = office.api().post("/api/recorrencias",
                Map.of("modeloId", templateId, "diaDoMes", 31, "prazoDias", 5));
        assertThat(badDay.status()).isEqualTo(400);
        ApiClient.Response foreignTemplate = other.api().post("/api/recorrencias",
                Map.of("modeloId", templateId, "diaDoMes", 5, "prazoDias", 5));
        assertThat(foreignTemplate.status()).as("o modelo de outro escritorio nao existe para este").isEqualTo(404);

        ApiClient.Response created = office.api().post("/api/recorrencias", Map.of("modeloId", templateId, "diaDoMes", 5, "prazoDias", 5));
        assertThat(created.status()).isEqualTo(201);
        String id = created.text("id");
        assertThat(other.api().get("/api/recorrencias").body().size()).isZero();
        assertThat(other.api().delete("/api/recorrencias/" + id).status()).isEqualTo(404);

        ApiClient.Response off = office.api().put("/api/recorrencias/" + id,
                Map.of("modeloId", templateId, "diaDoMes", 6, "prazoDias", 4, "ativa", false));
        assertThat(off.status()).as(off.raw()).isEqualTo(200);
        assertThat(off.body().path("ativa").asBoolean(true)).isFalse();
        assertThat(office.api().delete("/api/recorrencias/" + id).status()).isEqualTo(204);
    }

    // ------------------------------------------------------------------ o link atual do cliente

    @Test
    void theCurrentLinkIsRebuiltFromTheServerSecretWithoutInvalidatingAnything() {
        Scenario s = scenario();

        ApiClient.Response current = s.office().api().get("/api/solicitacoes/" + s.requestId() + "/link");
        assertThat(current.status()).as(current.raw()).isEqualTo(200);
        assertThat(current.text("link")).as("o mesmo link que o cliente recebeu na criacao").isEqualTo(s.link());
        assertThat(new ApiClient(port).get("/api/public/r/" + s.token()).status()).isEqualTo(200);
        assertThat(count("select count(*) from link_acesso where solicitacao_id = ? and revogado_em is null",
                UUID.fromString(s.requestId()))).as("nada foi trocado").isEqualTo(1);

        // gerar um novo link troca o atual; revogar deixa sem link
        String renewed = s.office().api().post("/api/solicitacoes/" + s.requestId() + "/link/renovar", Map.of()).text("link");
        assertThat(renewed).isNotEqualTo(s.link());
        assertThat(s.office().api().get("/api/solicitacoes/" + s.requestId() + "/link").text("link")).isEqualTo(renewed);
        s.office().api().post("/api/solicitacoes/" + s.requestId() + "/link/revogar", Map.of());
        ApiClient.Response revoked = s.office().api().get("/api/solicitacoes/" + s.requestId() + "/link");
        assertThat(revoked.status()).isEqualTo(409);
        assertThat(revoked.text("code")).isEqualTo("LINK_INATIVO");
    }

    @Test
    void aLinkFromBeforeTheDerivedTokensCannotBeRebuiltAndTheReminderDoesNotInventOne() {
        Scenario s = scenario();
        // simula um link antigo (token sorteado, nao derivavel): troca o hash do link ativo
        execute("update link_acesso set token_hash = ? where solicitacao_id = ? and revogado_em is null",
                "ab".repeat(32), UUID.fromString(s.requestId()));

        ApiClient.Response legacy = s.office().api().get("/api/solicitacoes/" + s.requestId() + "/link");
        assertThat(legacy.status()).isEqualTo(409);
        assertThat(legacy.text("code")).isEqualTo("LINK_NAO_RECUPERAVEL");

        run(s);
        List<EmailMessage> mails = mailTo(s.clientEmail());
        assertThat(mails).hasSize(1);
        assertThat(mails.get(0).textBody()).contains("Use o mesmo link da solicitação que enviamos antes").doesNotContain("/r/");
    }

    @Test
    void theManualNoticeCarriesTheCurrentLinkAndIsBlockedForAnEmailThatBounced() {
        Scenario s = scenario();

        ApiClient.Response sent = s.office().api().post("/api/solicitacoes/" + s.requestId() + "/avisos",
                Map.of("link", s.link(), "novoLink", false));
        assertThat(sent.status()).as(sent.raw()).isEqualTo(200);
        assertThat(mailTo(s.clientEmail()).get(0).textBody()).contains(s.link());
        assertThat(mailTo(s.clientEmail()).get(0).replyTo()).isEqualTo(s.office().email());
        assertThat(mailTo(s.clientEmail()).get(0).headers().get("List-Unsubscribe")).startsWith("<mailto:" + s.office().email() + "?subject=");
        assertThat(count("select count(*) from notificacao_envio where solicitacao_id = ? and tipo = 'AVISO_MANUAL' and status = 'ENVIADO'",
                UUID.fromString(s.requestId()))).isEqualTo(1);

        execute("update contato set email_invalido_em = now() where id = ?", UUID.fromString(s.contactId()));
        clock.advance(java.time.Duration.ofMinutes(5));
        ApiClient.Response blocked = s.office().api().post("/api/solicitacoes/" + s.requestId() + "/avisos", Map.of());
        assertThat(blocked.status()).isEqualTo(409);
        assertThat(blocked.text("code")).isEqualTo("CONTATO_EMAIL_INVALIDO");
    }

    // ----------------------------------------------------------------------------- WhatsApp um clique

    @Test
    void theWhatsAppLinkIsBuiltButNothingIsSent() {
        Office office = TestOffices.newOffice(port);
        String templateId = createTemplate(office);
        String email = "wa-" + UUID.randomUUID() + "@teste.com";
        ApiClient.Response client = office.api().post("/api/clientes", Map.of("nome", "Zé " + UUID.randomUUID(), "etiquetas", List.of(),
                "contatos", List.of(Map.of("nome", "Zé", "email", email, "telefone", "+5511912345678"))));
        Scenario s = newRequest(office, templateId, client.text("id"), email, client.body().path("contatos").get(0).path("id").asString(""));
        int before = RecordingEmailConfig.SENT.size();

        ApiClient.Response wa = office.api().get("/api/solicitacoes/" + s.requestId() + "/wa-link?link="
                + java.net.URLEncoder.encode(s.link(), StandardCharsets.UTF_8));

        assertThat(wa.status()).as(wa.raw()).isEqualTo(200);
        assertThat(wa.text("url")).startsWith("https://wa.me/5511912345678?text=").contains("Regime");
        assertThat(wa.text("mensagem")).contains("Regime", "Faturamento", s.link());
        assertThat(RecordingEmailConfig.SENT).as("nada e enviado automaticamente").hasSize(before);

        ApiClient.Response wrongLink = office.api().get("/api/solicitacoes/" + s.requestId() + "/wa-link?link=http://x/r/errado");
        assertThat(wrongLink.status()).isEqualTo(400);
    }
}
