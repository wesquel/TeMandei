package br.com.temandei.requests.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.TestFiles;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import tools.jackson.databind.JsonNode;

import org.junit.jupiter.api.Test;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

/**
 * Solicitacao atrasada ha muito tempo: novo prazo, encerrar sem concluir (e reabrir) e o grupo "paradas", que tira a atrasada
 * antiga do topo do painel sem esconde-la.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ClosingAndStalledIntegrationTest extends PostgresTestBase {

    private static final String TODAY = "(now() at time zone 'America/Sao_Paulo')::date";

    @LocalServerPort
    int port;

    private record Created(Office office, String requestId, String token) {
    }

    // ------------------------------------------------------------------ montagem

    private static Map<String, Object> item(String titulo, String tipo, boolean obrigatorio) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("titulo", titulo);
        item.put("instrucao", "Instrução de " + titulo);
        item.put("tipo", tipo);
        item.put("obrigatorio", obrigatorio);
        return item;
    }

    private String createClient(Office o) {
        ApiClient.Response created = o.api().post("/api/clientes", Map.of("nome", "Cliente " + UUID.randomUUID(), "etiquetas", List.of(),
                "contatos", List.of(Map.of("nome", "Sr. João", "email", "joao@cliente.com"))));
        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        return created.text("id");
    }

    /** Item 0 = Extrato (arquivo, obrigatorio), item 1 = Regime (texto, obrigatorio). */
    private String createTemplate(Office o) {
        ApiClient.Response created = o.api().post("/api/modelos", Map.of("nome", "Modelo " + UUID.randomUUID(), "categoria", "OUTRO",
                "prazoPadraoDias", 7, "itens", List.of(item("Extrato", "ARQUIVO", true), item("Regime", "TEXTO", true))));
        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        return created.text("id");
    }

    private Created request(Office o, String client, String template) {
        ApiClient.Response created = o.api().post("/api/solicitacoes", Map.of("clienteId", client, "modeloId", template));
        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        String link = created.text("link");
        return new Created(o, created.body().path("solicitacao").path("id").asString(""), link.substring(link.lastIndexOf('/') + 1));
    }

    private Created newRequest(Office o) {
        return request(o, createClient(o), createTemplate(o));
    }

    /** Atrasada ha {@code days} dias. */
    private Created lateBy(Office o, String client, String template, int days) throws SQLException {
        Created c = request(o, client, template);
        sql("update solicitacao set prazo = " + TODAY + " - " + days + " where id = '" + c.requestId() + "'");
        return c;
    }

    private JsonNode view(Created c) {
        ApiClient.Response response = c.office().api().get("/api/solicitacoes/" + c.requestId());
        assertThat(response.status()).as(response.raw()).isEqualTo(200);
        return response.body();
    }

    private String itemId(Created c, int index) {
        return view(c).path("itens").get(index).path("id").asString("");
    }

    private String publicPath(Created c) {
        return "/api/public/r/" + c.token();
    }

    private ApiClient.Response post(Created c, String action, Object body) {
        return c.office().api().post("/api/solicitacoes/" + c.requestId() + "/" + action, body);
    }

    private ApiClient.Response sendFile(Created c, String itemId, byte[] content) {
        ApiClient client = new ApiClient(port);
        ApiClient.Response started = client.post(publicPath(c) + "/itens/" + itemId + "/envios",
                Map.of("nome", "extrato.pdf", "tamanho", content.length));
        assertThat(started.status()).as(started.raw()).isEqualTo(201);
        String contentType = started.body().path("upload").path("cabecalhos").path("Content-Type").asString("");
        assertThat(client.putBytes(started.body().path("upload").path("url").asString(""), content, contentType).status())
                .isIn(200, 201, 204);
        return client.post(publicPath(c) + "/itens/" + itemId + "/envios/" + started.body().path("arquivoId").asString("")
                + "/concluir", null);
    }

    private List<String> eventTypes(Created c) {
        return view(c).path("eventos").valueStream().map(e -> e.path("tipo").asString("")).toList();
    }

    private static List<String> ids(JsonNode page) {
        return page.path("itens").valueStream().map(i -> i.path("id").asString("")).toList();
    }

    private void sql(String statement) throws SQLException {
        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD); Statement s = db.createStatement()) {
            s.executeUpdate(statement);
        }
    }

    private String sqlString(String query) throws SQLException {
        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD); Statement s = db.createStatement();
             ResultSet rows = s.executeQuery(query)) {
            return rows.next() ? rows.getString(1) : null;
        }
    }

    private static Map<String, Object> settings(Integer stalledDays) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("nome", "Escritório de Teste");
        body.put("fuso", "America/Sao_Paulo");
        body.put("diasRetencao", 90);
        body.put("lembreteInicio", 8);
        body.put("lembreteFim", 20);
        if (stalledDays != null) {
            body.put("diasParada", stalledDays);
        }
        return body;
    }

    // ===================================================================================== D. paradas

    @Test
    void aRequestLateForManyDaysLeavesTheLateGroupAndTheTodayListButStaysVisible() throws SQLException {
        Office o = TestOffices.newOffice(port);
        String client = createClient(o);
        String template = createTemplate(o);
        Created recent = lateBy(o, client, template, 2);
        Created stalled = lateBy(o, client, template, 100);
        Created fresh = request(o, client, template);

        JsonNode today = o.api().get("/api/painel/hoje").body();
        assertThat(today.path("contagem").path("atrasadas").asInt()).as("so a recente").isEqualTo(1);
        assertThat(today.path("contagem").path("paradas").asInt()).isEqualTo(1);
        assertThat(today.path("contagem").path("emAndamento").asInt()).as("a parada ainda esta em andamento").isEqualTo(3);
        List<String> attention = today.path("precisaDeVoce").valueStream().map(i -> i.path("id").asString("")).toList();
        assertThat(attention).containsExactly(recent.requestId());
        assertThat(attention).doesNotContain(stalled.requestId(), fresh.requestId());

        assertThat(ids(o.api().get("/api/solicitacoes?situacao=ATRASADAS").body())).containsExactly(recent.requestId());
        JsonNode stalledList = o.api().get("/api/solicitacoes?situacao=PARADAS").body();
        assertThat(ids(stalledList)).containsExactly(stalled.requestId());
        assertThat(stalledList.path("itens").get(0).path("parada").asBoolean()).isTrue();
        assertThat(stalledList.path("itens").get(0).path("atrasada").asBoolean()).as("continua atrasada").isTrue();
        assertThat(ids(o.api().get("/api/solicitacoes?situacao=EM_ANDAMENTO").body())).hasSize(3);
        assertThat(ids(o.api().get("/api/solicitacoes").body())).contains(stalled.requestId());

        assertThat(view(stalled).path("parada").asBoolean()).isTrue();
        assertThat(view(stalled).path("atrasada").asBoolean()).isTrue();
        assertThat(view(recent).path("parada").asBoolean()).isFalse();
        assertThat(view(recent).path("atrasada").asBoolean()).isTrue();
        assertThat(view(fresh).path("parada").asBoolean()).isFalse();
    }

    @Test
    void theThresholdIsPerOfficeAndBoundedAndAnUnsetValueKeepsTheCurrentOne() throws SQLException {
        Office o = TestOffices.newOffice(port);
        assertThat(o.api().get("/api/escritorio").body().path("diasParada").asInt()).as("padrao").isEqualTo(30);
        Created twelve = lateBy(o, createClient(o), createTemplate(o), 12);
        assertThat(view(twelve).path("parada").asBoolean()).isFalse();

        ApiClient.Response changed = o.api().put("/api/escritorio", settings(10));
        assertThat(changed.status()).as(changed.raw()).isEqualTo(200);
        assertThat(changed.body().path("diasParada").asInt()).isEqualTo(10);
        assertThat(view(twelve).path("parada").asBoolean()).as("12 dias >= 10").isTrue();

        assertThat(o.api().put("/api/escritorio", settings(6)).status()).as("minimo de 7").isEqualTo(400);
        assertThat(o.api().put("/api/escritorio", settings(366)).status()).as("maximo de 365").isEqualTo(400);
        ApiClient.Response untouched = o.api().put("/api/escritorio", settings(null));
        assertThat(untouched.status()).as(untouched.raw()).isEqualTo(200);
        assertThat(untouched.body().path("diasParada").asInt()).as("sem valor, mantem").isEqualTo(10);
    }

    @Test
    void theBoundaryDayCountsAsStalledAndTheDayBeforeDoesNot() throws SQLException {
        Office o = TestOffices.newOffice(port);
        String client = createClient(o);
        String template = createTemplate(o);
        Created before = lateBy(o, client, template, 29);
        Created onTheDay = lateBy(o, client, template, 30);

        assertThat(view(before).path("parada").asBoolean()).isFalse();
        assertThat(view(onTheDay).path("parada").asBoolean()).as("30 dias de atraso = parada com o padrao de 30").isTrue();
    }

    // ================================================================================ A. novo prazo

    @Test
    void anotherDeadlineBringsTheRemindersBackReopensTheLinkAndLeavesATrace() throws SQLException {
        Office o = TestOffices.newOffice(port);
        Created c = lateBy(o, createClient(o), createTemplate(o), 100);
        sql("update link_acesso set expira_em = now() - interval '10 days' where solicitacao_id = '" + c.requestId() + "'");
        sql("update lembrete set status = 'ENVIADO', enviado_em = now() - interval '90 days', programado_para = now() - interval '90 days'"
                + " where solicitacao_id = '" + c.requestId() + "'");
        assertThat(view(c).path("linkAtivo").asBoolean()).as("o link venceu junto com o prazo").isFalse();
        String newDeadline = sqlString("select (" + TODAY + " + 10)::text");

        ApiClient.Response changed = post(c, "prazo", Map.of("prazo", newDeadline, "motivo", "Cliente pediu mais tempo"));

        assertThat(changed.status()).as(changed.raw()).isEqualTo(200);
        JsonNode after = changed.body();
        assertThat(after.path("prazo").asString("")).isEqualTo(newDeadline);
        assertThat(after.path("atrasada").asBoolean()).isFalse();
        assertThat(after.path("parada").asBoolean()).isFalse();
        assertThat(after.path("linkAtivo").asBoolean()).as("o mesmo link volta a valer").isTrue();
        List<JsonNode> deadlineSteps = after.path("lembretes").valueStream().filter(r -> r.path("referencia").asString("").equals("PRAZO")).toList();
        assertThat(deadlineSteps).hasSize(4);
        assertThat(deadlineSteps).as("os passos do prazo voltam a valer, com datas futuras")
                .anySatisfy(r -> {
                    assertThat(r.path("status").asString("")).isEqualTo("PENDENTE");
                    assertThat(Instant.parse(r.path("programadoPara").asString(""))).isAfter(Instant.now());
                });
        assertThat(after.path("lembretes").valueStream().filter(r -> r.path("referencia").asString("").equals("INICIO"))
                .map(r -> r.path("status").asString("")).toList()).as("os passos do inicio nao mudam").containsOnly("ENVIADO");
        JsonNode event = after.path("eventos").valueStream().filter(e -> e.path("tipo").asString("").equals("PRAZO_ALTERADO")).findFirst().orElseThrow();
        assertThat(event.path("detalhes").path("novo").asString("")).isEqualTo(newDeadline);
        assertThat(event.path("detalhes").path("motivo").asString("")).isEqualTo("Cliente pediu mais tempo");
        assertThat(event.path("detalhes").path("anterior").asString("")).isNotEqualTo(newDeadline);
        assertThat(new ApiClient(port).get(publicPath(c)).status()).as("o cliente abre o link de novo").isEqualTo(200);
    }

    @Test
    void theNewDeadlineMustBeTodayOrLaterWithinAYearAndDifferentFromTheCurrentOne() throws SQLException {
        Office o = TestOffices.newOffice(port);
        Created c = newRequest(o);
        String current = view(c).path("prazo").asString("");

        ApiClient.Response past = post(c, "prazo", Map.of("prazo", sqlString("select (" + TODAY + " - 1)::text")));
        assertThat(past.status()).isEqualTo(400);
        assertThat(past.text("code")).isEqualTo("PRAZO_PASSADO");
        ApiClient.Response far = post(c, "prazo", Map.of("prazo", sqlString("select (" + TODAY + " + 366)::text")));
        assertThat(far.status()).isEqualTo(400);
        assertThat(far.text("code")).isEqualTo("PRAZO_LONGE");
        ApiClient.Response same = post(c, "prazo", Map.of("prazo", current));
        assertThat(same.status()).isEqualTo(409);
        assertThat(same.text("code")).isEqualTo("PRAZO_IGUAL");
        assertThat(post(c, "prazo", Map.of()).status()).as("sem prazo").isEqualTo(400);
        assertThat(view(c).path("prazo").asString("")).as("nada mudou").isEqualTo(current);

        assertThat(post(c, "prazo", Map.of("prazo", sqlString("select (" + TODAY + " + 365)::text"))).status()).as("um ano exato").isEqualTo(200);
        assertThat(post(c, "prazo", Map.of("prazo", sqlString("select (" + TODAY + " + 3)::text"))).status()).as("tambem antecipa").isEqualTo(200);
    }

    @Test
    void anotherDeadlineMovesTheDateTheFilesAreDeleted() throws SQLException {
        Office o = TestOffices.newOffice(port);
        Created c = newRequest(o);
        String before = view(c).path("apagarEm").asString("");

        assertThat(post(c, "prazo", Map.of("prazo", sqlString("select (" + TODAY + " + 60)::text"))).status()).isEqualTo(200);

        Instant moved = Instant.parse(view(c).path("apagarEm").asString(""));
        assertThat(Duration.between(Instant.parse(before), moved).toDays()).as("a retencao conta do prazo novo").isBetween(50L, 60L);
    }

    // ============================================================================= B. encerrar e reabrir

    @Test
    void closingStopsTheRequestKeepsTheFilesAndTellsTheClientAndReopeningBringsItBack() throws SQLException {
        Office o = TestOffices.newOffice(port);
        Created c = lateBy(o, createClient(o), createTemplate(o), 100);
        assertThat(sendFile(c, itemId(c, 0), TestFiles.pdf("encerrar")).status()).isEqualTo(200);
        assertThat(view(c).path("status").asString("")).isEqualTo("PARCIAL");
        String fileId = view(c).path("itens").get(0).path("arquivos").get(0).path("id").asString("");

        ApiClient.Response closed = post(c, "encerrar", Map.of("motivo", "O cliente mudou de contador"));

        assertThat(closed.status()).as(closed.raw()).isEqualTo(200);
        JsonNode after = closed.body();
        assertThat(after.path("status").asString("")).isEqualTo("ENCERRADA");
        assertThat(after.path("encerradaMotivo").asString("")).isEqualTo("O cliente mudou de contador");
        assertThat(after.path("encerradaEm").asString("")).isNotEmpty();
        assertThat(after.path("atrasada").asBoolean()).as("encerrada nao e atrasada").isFalse();
        assertThat(after.path("parada").asBoolean()).isFalse();
        assertThat(after.path("lembretes").valueStream().map(r -> r.path("status").asString("")).toList())
                .as("nenhum lembrete fica pendente").doesNotContain("PENDENTE");
        JsonNode event = after.path("eventos").valueStream().filter(e -> e.path("tipo").asString("").equals("ENCERRADA")).findFirst().orElseThrow();
        assertThat(event.path("detalhes").path("motivo").asString("")).isEqualTo("O cliente mudou de contador");
        assertThat(event.path("detalhes").path("statusAnterior").asString("")).isEqualTo("PARCIAL");

        // sai de tudo o que pede atencao, mas continua na lista e filtravel
        JsonNode today = o.api().get("/api/painel/hoje").body();
        assertThat(today.path("contagem").path("atrasadas").asInt()).isZero();
        assertThat(today.path("contagem").path("paradas").asInt()).isZero();
        assertThat(today.path("contagem").path("emAndamento").asInt()).isZero();
        assertThat(today.path("precisaDeVoce")).isEmpty();
        assertThat(ids(o.api().get("/api/solicitacoes?status=ENCERRADA").body())).containsExactly(c.requestId());
        assertThat(ids(o.api().get("/api/solicitacoes").body())).contains(c.requestId());

        // o que ja foi enviado continua disponivel; o resto fica travado
        assertThat(post(c, "arquivos/" + fileId + "/baixar", null).status()).as("o arquivo continua baixavel").isEqualTo(200);
        assertThat(c.office().api().get("/api/solicitacoes/" + c.requestId() + "/protocolo.pdf").status()).isEqualTo(200);
        ApiClient.Response accept = post(c, "itens/" + itemId(c, 0) + "/aceitar", null);
        assertThat(accept.status()).isEqualTo(409);
        assertThat(accept.text("code")).isEqualTo("SOLICITACAO_ENCERRADA");
        assertThat(post(c, "prazo", Map.of("prazo", sqlString("select (" + TODAY + " + 5)::text"))).status()).isEqualTo(409);
        assertThat(post(c, "encerrar", Map.of("motivo", "de novo")).status()).as("ja encerrada").isEqualTo(409);

        // o cliente ve que foi encerrada e nao consegue enviar
        JsonNode publicView = new ApiClient(port).get(publicPath(c)).body();
        assertThat(publicView.path("status").asString("")).isEqualTo("ENCERRADA");
        ApiClient.Response upload = new ApiClient(port).put(publicPath(c) + "/itens/" + itemId(c, 1) + "/resposta", Map.of("texto", "tarde demais"));
        assertThat(upload.status()).isEqualTo(409);
        assertThat(upload.text("code")).isEqualTo("SOLICITACAO_ENCERRADA");

        // a retencao passa a contar do encerramento
        long days = Duration.between(Instant.now(), Instant.parse(after.path("apagarEm").asString(""))).toDays();
        assertThat(days).as("90 dias a partir de agora, nao do prazo de 100 dias atras").isBetween(88L, 90L);

        // reabrir: o prazo velho nao serve, e precisa de um novo
        ApiClient.Response noDeadline = post(c, "reabrir", null);
        assertThat(noDeadline.status()).isEqualTo(400);
        assertThat(noDeadline.text("code")).isEqualTo("PRAZO_PASSADO");
        String newDeadline = sqlString("select (" + TODAY + " + 7)::text");
        ApiClient.Response reopened = post(c, "reabrir", Map.of("prazo", newDeadline));
        assertThat(reopened.status()).as(reopened.raw()).isEqualTo(200);
        JsonNode back = reopened.body();
        assertThat(back.path("status").asString("")).as("volta ao que os itens mandam").isEqualTo("PARCIAL");
        assertThat(back.path("prazo").asString("")).isEqualTo(newDeadline);
        assertThat(back.path("encerradaEm").isNull() || back.path("encerradaEm").isMissingNode()).isTrue();
        assertThat(back.path("encerradaMotivo").isNull() || back.path("encerradaMotivo").isMissingNode()).isTrue();
        assertThat(back.path("lembretes").valueStream().filter(r -> r.path("referencia").asString("").equals("PRAZO"))
                .map(r -> r.path("status").asString("")).toList()).as("os lembretes do prazo voltam").contains("PENDENTE");
        assertThat(eventTypes(c)).contains("ENCERRADA", "REABERTA");
        assertThat(new ApiClient(port).put(publicPath(c) + "/itens/" + itemId(c, 1) + "/resposta", Map.of("texto", "Simples Nacional")).status())
                .as("o cliente volta a poder enviar").isEqualTo(200);
        assertThat(post(c, "reabrir", null).status()).as("so reabre o que esta encerrado").isEqualTo(409);
    }

    @Test
    void reopeningKeepsTheDeadlineWhenItHasNotPassedAndNeedsAReason() throws SQLException {
        Office o = TestOffices.newOffice(port);
        Created c = newRequest(o);
        String deadline = view(c).path("prazo").asString("");

        assertThat(post(c, "encerrar", Map.of()).status()).as("motivo obrigatorio").isEqualTo(400);
        assertThat(post(c, "encerrar", Map.of("motivo", "  ")).status()).isEqualTo(400);
        assertThat(post(c, "encerrar", Map.of("motivo", "ab")).status()).as("curto demais").isEqualTo(400);
        assertThat(view(c).path("status").asString("")).isEqualTo("ABERTA");

        assertThat(post(c, "encerrar", Map.of("motivo", "Enviado por engano")).status()).isEqualTo(200);
        ApiClient.Response reopened = post(c, "reabrir", null);

        assertThat(reopened.status()).as(reopened.raw()).isEqualTo(200);
        assertThat(reopened.body().path("status").asString("")).isEqualTo("ABERTA");
        assertThat(reopened.body().path("prazo").asString("")).isEqualTo(deadline);
    }

    @Test
    void aConcludedRequestCannotBeClosedOrGetANewDeadline() throws SQLException {
        Office o = TestOffices.newOffice(port);
        Created c = newRequest(o);
        assertThat(sendFile(c, itemId(c, 0), TestFiles.pdf("concluir")).status()).isEqualTo(200);
        assertThat(new ApiClient(port).put(publicPath(c) + "/itens/" + itemId(c, 1) + "/resposta", Map.of("texto", "MEI")).status()).isEqualTo(200);
        assertThat(post(c, "aceitar-todos", null).status()).isEqualTo(200);
        assertThat(post(c, "concluir", null).status()).isEqualTo(200);

        assertThat(post(c, "encerrar", Map.of("motivo", "Depois de concluir")).status()).isEqualTo(409);
        assertThat(post(c, "prazo", Map.of("prazo", sqlString("select (" + TODAY + " + 5)::text"))).status()).isEqualTo(409);
        assertThat(post(c, "reabrir", null).status()).isEqualTo(409);
        assertThat(view(c).path("status").asString("")).isEqualTo("CONCLUIDA");
    }

    @Test
    void onceTheRetentionDeletedTheFilesThereIsNothingToResume() throws SQLException {
        Office o = TestOffices.newOffice(port);
        Created open = newRequest(o);
        Created closed = newRequest(o);
        assertThat(post(closed, "encerrar", Map.of("motivo", "Sem retorno do cliente")).status()).isEqualTo(200);
        sql("update solicitacao set arquivos_apagados_em = now() where id in ('" + open.requestId() + "', '" + closed.requestId() + "')");
        String later = sqlString("select (" + TODAY + " + 5)::text");

        ApiClient.Response deadline = post(open, "prazo", Map.of("prazo", later));
        ApiClient.Response reopen = post(closed, "reabrir", Map.of("prazo", later));

        assertThat(deadline.status()).isEqualTo(409);
        assertThat(deadline.text("code")).isEqualTo("ARQUIVOS_APAGADOS");
        assertThat(reopen.status()).isEqualTo(409);
        assertThat(reopen.text("code")).isEqualTo("ARQUIVOS_APAGADOS");
        assertThat(view(closed).path("status").asString("")).isEqualTo("ENCERRADA");
    }

    @Test
    void anotherOfficeCannotTouchTheRequest() throws SQLException {
        Created mine = newRequest(TestOffices.newOffice(port));
        Office stranger = TestOffices.newOffice(port);

        ApiClient.Response deadline = stranger.api().post("/api/solicitacoes/" + mine.requestId() + "/prazo",
                Map.of("prazo", sqlString("select (" + TODAY + " + 5)::text")));
        ApiClient.Response close = stranger.api().post("/api/solicitacoes/" + mine.requestId() + "/encerrar", Map.of("motivo", "Invasão"));
        ApiClient.Response reopen = stranger.api().post("/api/solicitacoes/" + mine.requestId() + "/reabrir", null);

        assertThat(List.of(deadline.status(), close.status(), reopen.status())).containsOnly(404);
        assertThat(view(mine).path("status").asString("")).isEqualTo("ABERTA");
    }
}
