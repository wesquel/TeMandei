package br.com.temandei.requests.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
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
 * Onboarding (semana 8): o checklist de 3 passos calculado do que o escritorio fez e os e-mails dos dias 0, 1, 3, 7 e 12, com
 * relogio acelerado. Os e-mails sao decididos na hora de enviar: o lembrete do dia 1 e 3 some quando os 3 passos ja foram feitos,
 * os do teste gratis (7 e 12) somem para quem ja assinou, e quem desligou as dicas nao recebe nada.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import({RecordingEmailConfig.class, OnboardingIntegrationTest.TestClock.class})
class OnboardingIntegrationTest extends PostgresTestBase {

    private static final ZoneId SAO_PAULO = ZoneId.of("America/Sao_Paulo");

    @TestConfiguration
    static class TestClock {
        @Bean
        @Primary
        MutableClock onboardingClock() {
            return new MutableClock(Instant.now());
        }
    }

    @LocalServerPort
    int port;
    @Autowired
    MutableClock clock;
    @Autowired
    NotificationEngine engine;

    @BeforeEach
    void realNow() {
        clock.set(Instant.now());
    }

    // ------------------------------------------------------------------------------------------ montagem

    private record Scenario(Office office, UUID officeId, Instant created) {
    }

    private Scenario signUp() {
        Office office = TestOffices.newOffice(port);
        UUID id = query("select id from escritorio where nome = ?", office.officeName(), UUID.class);
        Instant created = query("select criado_em from escritorio where id = ?", id, java.time.OffsetDateTime.class).toInstant();
        return new Scenario(office, id, created);
    }

    /** O instante "{dias} dias depois do cadastro, ao meio-dia em Sao Paulo" (dentro do horario de envio e do prazo de 2 dias). */
    private Instant noonOfDay(Scenario s, int days) {
        ZonedDateTime noon = s.created().plus(Duration.ofDays(days)).atZone(SAO_PAULO).withHour(12).withMinute(0).withSecond(0).withNano(0);
        return noon.toInstant().isBefore(s.created().plus(Duration.ofDays(days))) ? noon.plusDays(1).toInstant() : noon.toInstant();
    }

    private void login(Scenario s) {
        ApiClient.Response response = s.office().api().post("/api/auth/login", Map.of("email", s.office().email(), "senha", TestOffices.PASSWORD));
        assertThat(response.status()).as(response.raw()).isEqualTo(200);
    }

    private List<EmailMessage> emailsTo(Scenario s) {
        return RecordingEmailConfig.SENT.stream().filter(m -> m.to().equalsIgnoreCase(s.office().email())
                && m.subject() != null).toList();
    }

    private List<EmailMessage> onboardingEmails(Scenario s) {
        return emailsTo(s).stream().filter(m -> m.textBody().contains("Dicas de início")).toList();
    }

    private String shipments(Scenario s) {
        return query("select coalesce(string_agg(passo || ':' || status, ',' order by passo), '') from notificacao_envio "
                + "where escritorio_id = ? and tipo = 'ONBOARDING'", s.officeId(), String.class);
    }

    private void createClientWithContact(Scenario s) {
        ApiClient.Response client = s.office().api().post("/api/clientes", Map.of("nome", "Padaria " + UUID.randomUUID(), "etiquetas", List.of(),
                "contatos", List.of(Map.of("nome", "Sr. João", "email", "joao-" + UUID.randomUUID() + "@cliente.com"))));
        assertThat(client.status()).as(client.raw()).isEqualTo(201);
        clientId = client.text("id");
    }

    private String clientId;

    private ApiClient.Response createRequest(Scenario s) {
        ApiClient.Response template = s.office().api().post("/api/modelos", Map.of("nome", "Modelo " + UUID.randomUUID(), "categoria", "OUTRO",
                "prazoPadraoDias", 7, "itens", List.of(Map.of("titulo", "Regime", "instrucao", "Qual o regime", "tipo", "TEXTO", "obrigatorio", true))));
        assertThat(template.status()).as(template.raw()).isEqualTo(201);
        ApiClient.Response request = s.office().api().post("/api/solicitacoes", Map.of("clienteId", clientId, "modeloId", template.text("id"),
                "lembretesAutomaticos", false));
        assertThat(request.status()).as(request.raw()).isEqualTo(201);
        return request;
    }

    private <T> T query(String sql, Object arg, Class<T> type) {
        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD); PreparedStatement ps = db.prepareStatement(sql)) {
            ps.setObject(1, arg);
            try (ResultSet rs = ps.executeQuery()) {
                rs.next();
                return rs.getObject(1, type);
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

    // --------------------------------------------------------------------------------------------- testes

    @Test
    void theChecklistFollowsWhatTheOfficeActuallyDid() {
        Scenario s = signUp();
        ApiClient api = s.office().api();

        ApiClient.Response empty = api.get("/api/onboarding");
        assertThat(empty.status()).isEqualTo(200);
        assertThat(empty.body().path("passos").valueStream().map(p -> p.path("feito").asBoolean())).containsExactly(false, false, false);
        assertThat(empty.body().path("completo").asBoolean()).isFalse();
        assertThat(empty.body().path("proximoPasso").asInt()).isEqualTo(1);

        // um cliente sem contato ainda nao conta: nao ha para quem mandar o link
        assertThat(api.post("/api/clientes", Map.of("nome", "Sem contato", "etiquetas", List.of(), "contatos", List.of())).status()).isEqualTo(201);
        assertThat(api.get("/api/onboarding").body().path("passos").get(0).path("feito").asBoolean()).isFalse();

        createClientWithContact(s);
        ApiClient.Response afterClient = api.get("/api/onboarding");
        assertThat(afterClient.body().path("passos").get(0).path("feito").asBoolean()).isTrue();
        assertThat(afterClient.body().path("proximoPasso").asInt()).isEqualTo(2);

        ApiClient.Response request = createRequest(s);
        assertThat(api.get("/api/onboarding").body().path("passos").get(1).path("feito").asBoolean()).isTrue();
        assertThat(api.get("/api/onboarding").body().path("proximoPasso").asInt()).isEqualTo(3);

        // o passo 3 so vale quando o cliente final faz alguma coisa
        String link = request.text("link");
        String itemId = request.body().path("solicitacao").path("itens").get(0).path("id").asString("");
        assertThat(new ApiClient(port).put("/api/public/r/" + link.substring(link.lastIndexOf('/') + 1) + "/itens/" + itemId + "/resposta",
                Map.of("texto", "Simples Nacional")).status()).isEqualTo(200);
        ApiClient.Response done = api.get("/api/onboarding");
        assertThat(done.body().path("completo").asBoolean()).isTrue();
        assertThat(done.body().path("proximoPasso").asInt()).isZero();
    }

    @Test
    void thereIsAnOnboardingChecklistPerOfficeAndItNeedsLogin() {
        Scenario a = signUp();
        Scenario b = signUp();
        createClientWithContact(a);
        assertThat(a.office().api().get("/api/onboarding").body().path("passos").get(0).path("feito").asBoolean()).isTrue();
        assertThat(b.office().api().get("/api/onboarding").body().path("passos").get(0).path("feito").asBoolean()).isFalse();
        assertThat(new ApiClient(port).get("/api/onboarding").status()).isEqualTo(401);
    }

    @Test
    void theWelcomeEmailLeavesRightAfterSignUpAndOnlyOnce() {
        Scenario s = signUp();
        clock.set(s.created().plusSeconds(60));
        engine.processOffice(s.officeId());
        engine.processOffice(s.officeId());

        List<EmailMessage> mails = onboardingEmails(s);
        assertThat(mails).hasSize(1);
        EmailMessage welcome = mails.get(0);
        assertThat(welcome.subject()).isEqualTo("Bem-vindo(a) ao TeMandei: comece em 3 passos");
        assertThat(welcome.textBody()).contains("Olá, Ana Admin!").contains(s.office().officeName())
                .contains(" [ ] Cadastrar o primeiro cliente, com um contato")
                .contains(" [ ] Pedir os documentos").contains(" [ ] Acompanhar o envio")
                .contains("/hoje").contains("14 dias").contains("Dicas de início");
        assertThat(shipments(s)).isEqualTo("0:ENVIADO");
    }

    @Test
    void dayOneAndThreeNudgeTowardsTheNextStepAndStayQuietOnceEverythingIsDone() {
        Scenario s = signUp();
        clock.set(s.created().plusSeconds(60));
        engine.processOffice(s.officeId());

        createClientWithContact(s);
        clock.set(noonOfDay(s, 1));
        engine.processOffice(s.officeId());
        EmailMessage dayOne = onboardingEmails(s).getLast();
        assertThat(dayOne.subject()).isEqualTo("Falta pouco: pedir os primeiros documentos");
        assertThat(dayOne.textBody()).contains(" [x] Cadastrar o primeiro cliente").contains(" [ ] Pedir os documentos");

        // no dia 3 o escritorio ja pediu e o cliente ja respondeu: nao ha o que lembrar
        login(s);
        ApiClient.Response request = createRequest(s);
        String link = request.text("link");
        new ApiClient(port).put("/api/public/r/" + link.substring(link.lastIndexOf('/') + 1) + "/itens/"
                + request.body().path("solicitacao").path("itens").get(0).path("id").asString("") + "/resposta", Map.of("texto", "x"));
        int before = onboardingEmails(s).size();
        clock.set(noonOfDay(s, 3));
        engine.processOffice(s.officeId());
        assertThat(onboardingEmails(s)).hasSize(before);
        assertThat(shipments(s)).isEqualTo("0:ENVIADO,1:ENVIADO,3:IGNORADO");
    }

    @Test
    void dayThreeAddsTheTipAboutRemindersWhenThereIsStillSomethingToDo() {
        Scenario s = signUp();
        clock.set(noonOfDay(s, 3));
        engine.processOffice(s.officeId());
        EmailMessage dayThree = onboardingEmails(s).getLast();
        assertThat(dayThree.subject()).isEqualTo("Que tal cadastrar o primeiro cliente? O TeMandei cobra por você");
        assertThat(dayThree.textBody()).contains("os lembretes seguem sozinhos por e-mail").contains("botão do WhatsApp");
    }

    @Test
    void daySevenAndTwelveTalkAboutTheTrialAndStopOnceTheOfficePays() {
        Scenario s = signUp();
        createClientWithContact(s);
        createRequest(s);

        clock.set(noonOfDay(s, 7));
        engine.processOffice(s.officeId());
        EmailMessage dayHalf = onboardingEmails(s).getLast();
        assertThat(dayHalf.subject()).isEqualTo("Metade do seu teste grátis: veja o que já aconteceu");
        assertThat(dayHalf.textBody()).contains("1 cliente(s) cadastrado(s)").contains("1 solicitação(ões) criada(s)")
                .contains("0 envio(s)").contains("Faltam 7 dias").contains("ver o primeiro cliente enviar");

        clock.set(noonOfDay(s, 12));
        engine.processOffice(s.officeId());
        EmailMessage last = onboardingEmails(s).getLast();
        assertThat(last.subject()).isEqualTo("Seu teste grátis termina em 2 dia(s)");
        assertThat(last.textBody()).contains("/assinatura").contains("consultar e exportar");
        assertThat(shipments(s)).isEqualTo("7:ENVIADO,12:ENVIADO");

        // quem ja assinou nao recebe o aviso do fim do teste
        Scenario paying = signUp();
        execute("update assinatura set status = 'ATIVA' where escritorio_id = ?", paying.officeId());
        clock.set(noonOfDay(paying, 7));
        engine.processOffice(paying.officeId());
        clock.set(noonOfDay(paying, 12));
        engine.processOffice(paying.officeId());
        assertThat(shipments(paying)).isEqualTo("7:IGNORADO,12:IGNORADO");
        assertThat(onboardingEmails(paying)).isEmpty();
    }

    @Test
    void platformNoticesWaitUntilTheEmailIsConfirmed() {
        Office office = TestOffices.newUnverifiedOffice(port);
        UUID id = query("select id from escritorio where nome = ?", office.officeName(), UUID.class);
        Instant created = query("select criado_em from escritorio where id = ?", id, java.time.OffsetDateTime.class).toInstant();
        clock.set(created.plusSeconds(60));
        engine.processOffice(id);
        assertThat(query("select count(*) from notificacao_envio where escritorio_id = ? and tipo = 'ONBOARDING'", id, Long.class))
                .as("endereco nao confirmado: nada da plataforma sai para ele").isZero();

        TestOffices.confirmEmail(office.email());
        engine.processOffice(id);
        assertThat(query("select count(*) from notificacao_envio where escritorio_id = ? and tipo = 'ONBOARDING'", id, Long.class)).isEqualTo(1L);
    }

    @Test
    void theOwnerCanTurnTheTipsOffBeforeOrAfterTheyAreQueued() {
        Scenario off = signUp();
        assertThat(off.office().api().put("/api/conta/notificacoes", Map.of("avisarConclusao", true, "resumoDiario", false, "dicasInicio", false)).status())
                .isEqualTo(200);
        assertThat(off.office().api().get("/api/conta/notificacoes").body().path("dicasInicio").asBoolean(true)).isFalse();
        clock.set(off.created().plusSeconds(60));
        engine.processOffice(off.officeId());
        assertThat(shipments(off)).isEmpty();
        assertThat(onboardingEmails(off)).isEmpty();

        // ligado na hora de entrar na fila, desligado antes de sair: a mensagem e descartada
        Scenario late = signUp();
        execute("insert into notificacao_envio (id, escritorio_id, tipo, usuario_id, destinatario, passo, status) "
                + "select gen_random_uuid(), escritorio_id, 'ONBOARDING', id, email, 0, 'PENDENTE' from usuario where escritorio_id = ?",
                late.officeId());
        execute("update usuario set dicas_inicio = false where escritorio_id = ?", late.officeId());
        clock.set(late.created().plusSeconds(60));
        engine.processOffice(late.officeId());
        assertThat(shipments(late)).isEqualTo("0:IGNORADO");
        assertThat(onboardingEmails(late)).isEmpty();

        // a preferencia antiga (sem o campo novo) nao muda a das dicas
        Scenario keep = signUp();
        assertThat(keep.office().api().put("/api/conta/notificacoes", Map.of("avisarConclusao", false, "resumoDiario", false)).status()).isEqualTo(200);
        assertThat(keep.office().api().get("/api/conta/notificacoes").body().path("dicasInicio").asBoolean(false)).isTrue();
    }

    @Test
    void dismissingTheChecklistIsPerUserOnTheServerAndDoesNotTouchTheTipEmails() {
        Scenario s = signUp();
        assertThat(s.office().api().get("/api/conta/notificacoes").body().path("checklistDispensado").asBoolean(true)).isFalse();

        assertThat(s.office().api().put("/api/conta/notificacoes", Map.of("avisarConclusao", true, "resumoDiario", true, "dicasInicio", true,
                "checklistDispensado", true)).status()).isEqualTo(200);
        JsonNode saved = s.office().api().get("/api/conta/notificacoes").body();
        assertThat(saved.path("checklistDispensado").asBoolean()).isTrue();
        assertThat(saved.path("dicasInicio").asBoolean()).as("esconder o checklist não desliga os e-mails").isTrue();

        // quem manda a preferência antiga (sem o campo) não desfaz a dispensa
        assertThat(s.office().api().put("/api/conta/notificacoes", Map.of("avisarConclusao", false, "resumoDiario", false)).status()).isEqualTo(200);
        assertThat(s.office().api().get("/api/conta/notificacoes").body().path("checklistDispensado").asBoolean()).isTrue();

        // a dispensa fica na linha do usuário que pediu (um colega do escritório continuaria vendo o checklist)
        assertThat(query("select count(*) from usuario where escritorio_id = ? and checklist_dispensado", s.officeId(), Long.class)).isEqualTo(1L);
    }

    @Test
    void emailsOutsideTheSendingHoursWaitForTheNextMorningAndOldOfficesGetNothing() {
        Scenario s = signUp();
        // dia 1, 23h30 em Sao Paulo: fora do horario (8h as 18h), o e-mail espera
        ZonedDateTime night = s.created().plus(Duration.ofDays(1)).atZone(SAO_PAULO).withHour(23).withMinute(30);
        Instant nightInstant = night.toInstant().isBefore(s.created().plus(Duration.ofDays(1))) ? night.plusDays(1).toInstant() : night.toInstant();
        clock.set(s.created().plusSeconds(60));
        engine.processOffice(s.officeId()); // dia 0
        clock.set(nightInstant);
        engine.processOffice(s.officeId());
        assertThat(shipments(s)).isEqualTo("0:ENVIADO");

        clock.set(nightInstant.atZone(SAO_PAULO).plusDays(1).withHour(10).toInstant()); // 10h do dia seguinte: ainda dentro dos 2 dias do passo 1
        engine.processOffice(s.officeId());
        assertThat(shipments(s)).isEqualTo("0:ENVIADO,1:ENVIADO");

        // uma conta de 30 dias nao recebe a sequencia de uma vez
        Scenario old = signUp();
        clock.set(old.created().plus(Duration.ofDays(30)));
        engine.processOffice(old.officeId());
        assertThat(shipments(old)).isEmpty();
        assertThat(onboardingEmails(old)).isEmpty();
    }
}
