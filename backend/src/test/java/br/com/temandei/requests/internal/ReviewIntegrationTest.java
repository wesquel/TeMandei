package br.com.temandei.requests.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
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

/** Semana 4: validacao do conteudo dos arquivos, revisao pelo escritorio, painel "Hoje" e auditoria de acesso. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ReviewIntegrationTest extends PostgresTestBase {

    @LocalServerPort
    int port;

    private record Created(Office office, String clientId, String templateId, String requestId, String token) {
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

    private String createClient(Office o, String name) {
        ApiClient.Response created = o.api().post("/api/clientes", Map.of("nome", name, "etiquetas", List.of(),
                "contatos", List.of(Map.of("nome", "Sr. João", "email", "joao@cliente.com"))));
        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        return created.text("id");
    }

    private String createTemplate(Office o) {
        ApiClient.Response created = o.api().post("/api/modelos", Map.of("nome", "Modelo " + UUID.randomUUID(),
                "categoria", "OUTRO", "prazoPadraoDias", 7, "itens", List.of(item("Extrato", "ARQUIVO", true),
                        item("Regime", "TEXTO", true), item("Foto do balcão", "ARQUIVO", false))));
        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        return created.text("id");
    }

    private Created request(Office o, String client, String template) {
        ApiClient.Response created = o.api().post("/api/solicitacoes", Map.of("clienteId", client, "modeloId", template));
        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        String link = created.text("link");
        return new Created(o, client, template, created.body().path("solicitacao").path("id").asString(""),
                link.substring(link.lastIndexOf('/') + 1));
    }

    /** Pedido novo num escritorio novo: 0 = Extrato (arquivo, obrigatorio), 1 = Regime (texto, obrigatorio), 2 = Foto. */
    private Created newRequest() {
        Office o = TestOffices.newOffice(port);
        return request(o, createClient(o, "Padaria Pão Nosso"), createTemplate(o));
    }

    private String publicPath(Created c) {
        return "/api/public/r/" + c.token();
    }

    private JsonNode officeView(Created c) {
        ApiClient.Response response = c.office().api().get("/api/solicitacoes/" + c.requestId());
        assertThat(response.status()).as(response.raw()).isEqualTo(200);
        return response.body();
    }

    private String itemId(Created c, int index) {
        return officeView(c).path("itens").get(index).path("id").asString("");
    }

    private List<String> eventTypes(Created c) {
        return officeView(c).path("eventos").valueStream().map(e -> e.path("tipo").asString("")).toList();
    }

    private ApiClient.Response sendFile(Created c, String itemId, String name, byte[] content) {
        ApiClient client = new ApiClient(port);
        ApiClient.Response started = client.post(publicPath(c) + "/itens/" + itemId + "/envios",
                Map.of("nome", name, "tamanho", content.length));
        assertThat(started.status()).as(started.raw()).isEqualTo(201);
        String contentType = started.body().path("upload").path("cabecalhos").path("Content-Type").asString("");
        assertThat(client.putBytes(started.body().path("upload").path("url").asString(""), content, contentType).status())
                .isIn(200, 201, 204);
        return client.post(publicPath(c) + "/itens/" + itemId + "/envios/" + started.body().path("arquivoId").asString("")
                + "/concluir", null);
    }

    private ApiClient.Response answerText(Created c, String itemId, String text) {
        return new ApiClient(port).put(publicPath(c) + "/itens/" + itemId + "/resposta", Map.of("texto", text));
    }

    /** Deixa os dois itens obrigatorios enviados: a solicitacao fica completa. */
    private void completeRequiredItems(Created c, String seed) {
        assertThat(sendFile(c, itemId(c, 0), "extrato.pdf", TestFiles.pdf(seed)).status()).isEqualTo(200);
        assertThat(answerText(c, itemId(c, 1), "Simples Nacional").status()).isEqualTo(200);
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

    // ------------------------------------------------------------ validacao dos arquivos

    private void assertRejected(String name, byte[] content, String code, String messagePart) throws SQLException {
        Created c = newRequest();
        String item = itemId(c, 0);

        ApiClient.Response response = sendFile(c, item, name, content);

        assertThat(response.status()).as(response.raw()).isEqualTo(422);
        assertThat(response.text("code")).isEqualTo("ARQUIVO_REJEITADO");
        assertThat(response.text("detail")).contains(messagePart);
        JsonNode view = officeView(c);
        assertThat(view.path("itens").get(0).path("status").asString("")).isEqualTo("PENDENTE");
        assertThat(view.path("itens").get(0).path("arquivos").size()).isZero();
        JsonNode rejection = view.path("eventos").valueStream()
                .filter(e -> e.path("tipo").asString("").equals("ARQUIVO_REJEITADO")).findFirst().orElseThrow();
        assertThat(rejection.path("detalhes").path("motivo").asString("")).isEqualTo(code);
        String key = sqlString("select chave from arquivo where solicitacao_id = '" + c.requestId() + "'");
        assertThat(Files.exists(STORAGE_ROOT.resolve(key))).as("o arquivo recusado e apagado do armazenamento").isFalse();
        assertThat(sqlString("select status from arquivo where solicitacao_id = '" + c.requestId() + "'"))
                .isEqualTo("REJEITADO");
    }

    @Test
    void anExecutableDisguisedAsPdfIsRejectedAndErased() throws SQLException {
        assertRejected("extrato.pdf", "MZ programa de windows".getBytes(StandardCharsets.ISO_8859_1), "CONTEUDO_DIFERENTE",
                "PDF de verdade");
    }

    @Test
    void aPdfWithJavaScriptIsRejected() throws SQLException {
        assertRejected("extrato.pdf", TestFiles.pdfWithJavaScript(), "PDF_ATIVO", "scripts ou arquivos embutidos");
    }

    @Test
    void aPasswordProtectedPdfIsRejected() throws SQLException {
        assertRejected("extrato.pdf", TestFiles.pdfWithPassword(), "PDF_COM_SENHA", "protegido por senha");
    }

    @Test
    void aSpreadsheetWithMacrosIsRejected() throws SQLException {
        assertRejected("planilha.xlsx", TestFiles.xlsxWithMacro(), "XLSX_COM_MACRO", "macros");
    }

    @Test
    void aZipBombIsRejected() throws SQLException {
        assertRejected("planilha.xlsx", TestFiles.zipBomb(), "XLSX_ZIP_BOMB", "grande demais depois de aberta");
    }

    @Test
    void aRejectedFileDoesNotBlockSendingAGoodOneToTheSameItem() {
        Created c = newRequest();
        String item = itemId(c, 0);
        assertThat(sendFile(c, item, "extrato.pdf", TestFiles.pdfWithJavaScript()).status()).isEqualTo(422);

        ApiClient.Response ok = sendFile(c, item, "extrato.pdf", TestFiles.pdf("bom"));

        assertThat(ok.status()).as(ok.raw()).isEqualTo(200);
        assertThat(ok.body().path("itens").get(0).path("status").asString("")).isEqualTo("ENVIADO");
        assertThat(ok.body().path("itens").get(0).path("arquivos").size()).isEqualTo(1);
    }

    @Test
    void photosAreRecodedWithoutExifAndTheOfficeDownloadsTheCleanFileAsAttachment() {
        Created c = newRequest();
        byte[] original = TestFiles.jpegWithExif(60, 30, 1);

        ApiClient.Response done = sendFile(c, itemId(c, 2), "foto.jpg", original);

        assertThat(done.status()).as(done.raw()).isEqualTo(200);
        JsonNode file = officeView(c).path("itens").get(2).path("arquivos").get(0);
        assertThat(file.path("tamanho").asLong()).as("o tamanho guardado e o do arquivo recodificado")
                .isNotEqualTo(original.length);
        ApiClient.Response link = c.office().api().post("/api/solicitacoes/" + c.requestId() + "/arquivos/"
                + file.path("id").asString("") + "/baixar", null);
        assertThat(link.status()).as(link.raw()).isEqualTo(200);
        HttpResponse<byte[]> download = c.office().api().getBytes(link.text("url"));
        assertThat(download.statusCode()).isEqualTo(200);
        assertThat(download.headers().firstValue("Content-Disposition").orElse("")).startsWith("attachment");
        assertThat(new String(download.body(), StandardCharsets.ISO_8859_1)).doesNotContain("GPS-SECRETO");
        assertThat(download.body().length).isEqualTo((int) file.path("tamanho").asLong());
    }

    @Test
    void theSameFileTwiceInOneItemIsRefusedAndInAnotherItemIsFlagged() {
        Created c = newRequest();
        byte[] pdf = TestFiles.pdf("repetido");
        assertThat(sendFile(c, itemId(c, 0), "extrato.pdf", pdf).status()).isEqualTo(200);

        ApiClient.Response sameItem = sendFile(c, itemId(c, 0), "extrato-de-novo.pdf", pdf);
        ApiClient.Response otherItem = sendFile(c, itemId(c, 2), "o-mesmo.pdf", pdf);

        assertThat(sameItem.status()).isEqualTo(422);
        assertThat(sameItem.text("detail")).contains("já enviou este arquivo neste item");
        assertThat(otherItem.status()).as(otherItem.raw()).isEqualTo(200);
        JsonNode flagged = officeView(c).path("itens").get(2).path("arquivos").get(0);
        assertThat(flagged.path("duplicadoDeItem").asString("")).isEqualTo("Extrato");
        assertThat(officeView(c).path("itens").get(0).path("arquivos").get(0).path("duplicadoDeItem").isNull()).isTrue();
    }

    // ------------------------------------------------------------ aceitar, corrigir e concluir

    @Test
    void theOfficeRequestsACorrectionThenTheClientFixesItAndTheOfficeAccepts() {
        Created c = newRequest();
        completeRequiredItems(c, "v1");
        assertThat(officeView(c).path("status").asString("")).isEqualTo("COMPLETA");
        String extrato = itemId(c, 0);

        ApiClient.Response corrected = c.office().api().post("/api/solicitacoes/" + c.requestId() + "/itens/" + extrato
                + "/corrigir", Map.of("motivo", "O extrato é de agosto"));

        assertThat(corrected.status()).as(corrected.raw()).isEqualTo(200);
        assertThat(corrected.body().path("itens").get(0).path("status").asString("")).isEqualTo("CORRECAO_PEDIDA");
        assertThat(corrected.text("status")).as("pedir correção reabre o andamento").isEqualTo("PARCIAL");
        JsonNode seenByClient = new ApiClient(port).get(publicPath(c)).body();
        assertThat(seenByClient.path("itens").get(0).path("status").asString("")).isEqualTo("CORRECAO_PEDIDA");
        assertThat(seenByClient.path("itens").get(0).path("motivoCorrecao").asString("")).isEqualTo("O extrato é de agosto");

        ApiClient.Response resent = sendFile(c, extrato, "extrato-setembro.pdf", TestFiles.pdf("v2"));
        assertThat(resent.status()).isEqualTo(200);
        assertThat(resent.body().path("itens").get(0).path("status").asString("")).isEqualTo("ENVIADO");
        assertThat(resent.text("status")).isEqualTo("COMPLETA");

        ApiClient.Response accepted = c.office().api().post("/api/solicitacoes/" + c.requestId() + "/itens/" + extrato
                + "/aceitar", null);
        assertThat(accepted.body().path("itens").get(0).path("status").asString("")).isEqualTo("ACEITO");
        assertThat(eventTypes(c)).contains("CORRECAO_PEDIDA", "ITEM_ACEITO");
    }

    @Test
    void aCorrectionOnAnOptionalItemReopensTheRequestSoTheClientDoesNotMissIt() {
        Created c = newRequest();
        completeRequiredItems(c, "opcional");
        String photo = itemId(c, 2);
        assertThat(sendFile(c, photo, "foto.jpg", TestFiles.jpeg(40, 30)).status()).isEqualTo(200);
        assertThat(officeView(c).path("status").asString("")).isEqualTo("COMPLETA");

        ApiClient.Response corrected = c.office().api().post("/api/solicitacoes/" + c.requestId() + "/itens/" + photo
                + "/corrigir", Map.of("motivo", "A foto está escura"));

        assertThat(corrected.status()).as(corrected.raw()).isEqualTo(200);
        assertThat(corrected.text("status")).as("opcional com correção também reabre o pedido").isEqualTo("PARCIAL");
        JsonNode seenByClient = new ApiClient(port).get(publicPath(c)).body();
        assertThat(seenByClient.path("status").asString("")).isEqualTo("PARCIAL");
        assertThat(seenByClient.path("itens").get(2).path("status").asString("")).isEqualTo("CORRECAO_PEDIDA");
        assertThat(seenByClient.path("itens").get(2).path("motivoCorrecao").asString("")).isEqualTo("A foto está escura");
        c.office().api().post("/api/solicitacoes/" + c.requestId() + "/aceitar-todos", null);
        assertThat(c.office().api().post("/api/solicitacoes/" + c.requestId() + "/concluir", null).status())
                .as("não conclui com correção pendente").isEqualTo(409);

        ApiClient.Response resent = sendFile(c, photo, "foto-clara.jpg", TestFiles.jpeg(41, 31));
        assertThat(resent.status()).isEqualTo(200);
        assertThat(resent.text("status")).as("corrigido, volta a completa").isEqualTo("COMPLETA");
    }

    @Test
    void anAcceptedItemIsLockedForTheClientUntilTheOfficeReopensIt() {
        Created c = newRequest();
        completeRequiredItems(c, "aceite");
        String regime = itemId(c, 1);
        c.office().api().post("/api/solicitacoes/" + c.requestId() + "/itens/" + regime + "/aceitar", null);

        ApiClient.Response locked = answerText(c, regime, "Lucro Presumido");
        assertThat(locked.status()).isEqualTo(409);
        assertThat(locked.text("code")).isEqualTo("ITEM_ACEITO");

        c.office().api().post("/api/solicitacoes/" + c.requestId() + "/itens/" + regime + "/reabrir", null);
        assertThat(answerText(c, regime, "Lucro Presumido").status()).isEqualTo(200);
    }

    @Test
    void decisionsFollowTheStateMachine() {
        Created c = newRequest();
        String extrato = itemId(c, 0);

        ApiClient.Response pending = c.office().api().post("/api/solicitacoes/" + c.requestId() + "/itens/" + extrato
                + "/aceitar", null);
        assertThat(pending.status()).as("nada foi enviado ainda").isEqualTo(409);
        assertThat(pending.text("code")).isEqualTo("TRANSICAO_INVALIDA");

        sendFile(c, extrato, "extrato.pdf", TestFiles.pdf("sm"));
        assertThat(c.office().api().post("/api/solicitacoes/" + c.requestId() + "/itens/" + extrato + "/corrigir",
                Map.of("motivo", "  ")).status()).as("motivo obrigatório").isEqualTo(400);
        assertThat(c.office().api().post("/api/solicitacoes/" + c.requestId() + "/itens/" + UUID.randomUUID()
                + "/aceitar", null).status()).isEqualTo(404);
    }

    @Test
    void concludingNeedsEverythingAcceptedAndFreezesTheRequestForTheClient() {
        Created c = newRequest();
        String base = "/api/solicitacoes/" + c.requestId();
        assertThat(c.office().api().post(base + "/concluir", null).status()).as("ainda aberta").isEqualTo(409);
        completeRequiredItems(c, "concluir");

        ApiClient.Response early = c.office().api().post(base + "/concluir", null);
        assertThat(early.status()).as("itens sem revisão").isEqualTo(409);
        assertThat(early.text("code")).isEqualTo("ITENS_SEM_REVISAO");

        ApiClient.Response all = c.office().api().post(base + "/aceitar-todos", null);
        assertThat(all.body().path("itens").valueStream().filter(i -> i.path("status").asString("").equals("ACEITO")).count())
                .isEqualTo(2);
        ApiClient.Response done = c.office().api().post(base + "/concluir", null);

        assertThat(done.status()).as(done.raw()).isEqualTo(200);
        assertThat(done.text("status")).isEqualTo("CONCLUIDA");
        assertThat(eventTypes(c)).contains("ITENS_ACEITOS", "CONCLUIDA");
        JsonNode client = new ApiClient(port).get(publicPath(c)).body();
        assertThat(client.path("status").asString("")).as("o cliente ainda ve o pedido, concluído").isEqualTo("CONCLUIDA");
        ApiClient.Response afterwards = answerText(c, itemId(c, 1), "mudei de ideia");
        assertThat(afterwards.status()).isEqualTo(409);
        assertThat(afterwards.text("code")).isEqualTo("SOLICITACAO_ENCERRADA");
        assertThat(c.office().api().post(base + "/concluir", null).status()).isEqualTo(409);
    }

    @Test
    void anotherOfficeCannotDecideDownloadOrMarkViews() {
        Created c = newRequest();
        completeRequiredItems(c, "isolamento");
        Office intruder = TestOffices.newOffice(port);
        String base = "/api/solicitacoes/" + c.requestId();
        String fileId = officeView(c).path("itens").get(0).path("arquivos").get(0).path("id").asString("");

        assertThat(intruder.api().post(base + "/itens/" + itemId(c, 0) + "/aceitar", null).status()).isEqualTo(404);
        assertThat(intruder.api().post(base + "/itens/" + itemId(c, 0) + "/corrigir", Map.of("motivo", "xxx")).status())
                .isEqualTo(404);
        assertThat(intruder.api().post(base + "/aceitar-todos", null).status()).isEqualTo(404);
        assertThat(intruder.api().post(base + "/concluir", null).status()).isEqualTo(404);
        assertThat(intruder.api().post(base + "/arquivos/" + fileId + "/baixar", null).status()).isEqualTo(404);
        assertThat(intruder.api().post(base + "/visualizada", null).status()).isEqualTo(404);
    }

    // --------------------------------------------------------------- auditoria de acesso

    @Test
    void everyDownloadIsRecordedWithWhoDownloadedAndViewsAreRecordedOncePerTenMinutes() {
        Created c = newRequest();
        completeRequiredItems(c, "auditoria");
        String base = "/api/solicitacoes/" + c.requestId();
        String fileId = officeView(c).path("itens").get(0).path("arquivos").get(0).path("id").asString("");

        assertThat(c.office().api().post(base + "/visualizada", null).status()).isEqualTo(204);
        assertThat(c.office().api().post(base + "/visualizada", null).status()).isEqualTo(204);
        c.office().api().post(base + "/arquivos/" + fileId + "/baixar", null);
        c.office().api().post(base + "/arquivos/" + fileId + "/baixar", null);

        List<String> types = eventTypes(c);
        assertThat(types.stream().filter("SOLICITACAO_VISUALIZADA"::equals).count()).isEqualTo(1);
        assertThat(types.stream().filter("ARQUIVO_BAIXADO"::equals).count()).isEqualTo(2);
        JsonNode download = officeView(c).path("eventos").valueStream()
                .filter(e -> e.path("tipo").asString("").equals("ARQUIVO_BAIXADO")).findFirst().orElseThrow();
        assertThat(download.path("ator").asString("")).startsWith("USUARIO:");
        assertThat(download.path("detalhes").path("nome").asString("")).isEqualTo("extrato.pdf");
    }

    @Test
    void eachCheckedItemShowsWhoAcceptedOrAskedForCorrectionAndWhen() {
        Created c = newRequest();
        completeRequiredItems(c, "quem");
        String base = "/api/solicitacoes/" + c.requestId();
        assertThat(officeView(c).path("itens").get(0).path("decididoPor").isNull()).as("nada decidido ainda").isTrue();

        assertThat(c.office().api().post(base + "/itens/" + itemId(c, 0) + "/aceitar", null).status()).isEqualTo(200);
        JsonNode accepted = officeView(c).path("itens").get(0);
        assertThat(accepted.path("decididoPor").asString("")).isNotBlank();
        assertThat(accepted.path("decididoEm").asString("")).isNotBlank();

        assertThat(c.office().api().post(base + "/aceitar-todos", null).status()).isEqualTo(200);
        assertThat(officeView(c).path("itens").get(1).path("decididoPor").asString("")).as("aceitar todos também registra").isEqualTo(accepted.path("decididoPor").asString(""));

        assertThat(c.office().api().post(base + "/itens/" + itemId(c, 0) + "/reabrir", null).status()).isEqualTo(200);
        assertThat(officeView(c).path("itens").get(0).path("decididoPor").isNull()).as("aceite desfeito não mostra ninguém").isTrue();

        assertThat(c.office().api().post(base + "/itens/" + itemId(c, 0) + "/corrigir", Map.of("motivo", "mais nítido")).status()).isEqualTo(200);
        assertThat(officeView(c).path("itens").get(0).path("decididoPor").asString("")).as("correção também").isNotBlank();
    }

    private String fileIdByName(Created c, String name) {
        return officeView(c).path("itens").valueStream().flatMap(i -> i.path("arquivos").valueStream())
                .filter(f -> f.path("nome").asString("").equals(name)).findFirst().orElseThrow().path("id").asString("");
    }

    @Test
    void aPdfOrImageCanBeViewedInlineWithoutDownloadingAndEveryViewIsAudited() {
        Created c = newRequest();
        completeRequiredItems(c, "ver");
        assertThat(sendFile(c, itemId(c, 2), "foto.jpg", TestFiles.jpeg(64, 48)).status()).isEqualTo(200);
        String base = "/api/solicitacoes/" + c.requestId();

        ApiClient.Response pdfLink = c.office().api().post(base + "/arquivos/" + fileIdByName(c, "extrato.pdf") + "/visualizar", null);
        assertThat(pdfLink.status()).as(pdfLink.raw()).isEqualTo(200);
        HttpResponse<byte[]> pdf = c.office().api().getBytes(pdfLink.text("url"));
        assertThat(pdf.statusCode()).isEqualTo(200);
        assertThat(pdf.headers().firstValue("Content-Disposition").orElse("")).startsWith("inline");
        assertThat(pdf.headers().firstValue("Content-Type").orElse("")).isEqualTo("application/pdf");
        assertThat(pdf.headers().firstValue("X-Content-Type-Options").orElse("")).isEqualToIgnoringCase("nosniff");
        assertThat(pdf.headers().allValues("X-Frame-Options")).as("o painel embute o arquivo, so do mesmo site").containsExactly("SAMEORIGIN");
        assertThat(pdf.headers().firstValue("Content-Security-Policy").orElse("")).contains("frame-ancestors 'self'");
        assertThat(new String(pdf.body(), StandardCharsets.ISO_8859_1)).startsWith("%PDF");

        ApiClient.Response photoLink = c.office().api().post(base + "/arquivos/" + fileIdByName(c, "foto.jpg") + "/visualizar", null);
        HttpResponse<byte[]> photo = c.office().api().getBytes(photoLink.text("url"));
        assertThat(photo.headers().firstValue("Content-Type").orElse("")).isEqualTo("image/jpeg");
        assertThat(photo.headers().firstValue("Content-Disposition").orElse("")).startsWith("inline");

        List<String> types = eventTypes(c);
        assertThat(types.stream().filter("ARQUIVO_VISUALIZADO"::equals).count()).isEqualTo(2);
        assertThat(types).as("ver nao e baixar").doesNotContain("ARQUIVO_BAIXADO");
        JsonNode event = officeView(c).path("eventos").valueStream()
                .filter(e -> e.path("tipo").asString("").equals("ARQUIVO_VISUALIZADO")).findFirst().orElseThrow();
        assertThat(event.path("ator").asString("")).startsWith("USUARIO:");
        assertThat(event.path("detalhes").path("nome").asString("")).isEqualTo("extrato.pdf");
    }

    @Test
    void onlyPdfAndImagesCanBeViewedAndOnlyByTheOwningOffice() {
        Created c = newRequest();
        completeRequiredItems(c, "tipos");
        assertThat(sendFile(c, itemId(c, 0), "planilha.xlsx", TestFiles.xlsx()).status()).isEqualTo(200);
        String base = "/api/solicitacoes/" + c.requestId();

        ApiClient.Response sheet = c.office().api().post(base + "/arquivos/" + fileIdByName(c, "planilha.xlsx") + "/visualizar", null);
        assertThat(sheet.status()).isEqualTo(409);
        assertThat(sheet.text("code")).isEqualTo("PREVISAO_INDISPONIVEL");
        assertThat(eventTypes(c)).as("recusar nao deixa registro de visualizacao").doesNotContain("ARQUIVO_VISUALIZADO");
        // e o mesmo arquivo continua podendo ser baixado
        assertThat(c.office().api().post(base + "/arquivos/" + fileIdByName(c, "planilha.xlsx") + "/baixar", null).status()).isEqualTo(200);

        String pdfId = fileIdByName(c, "extrato.pdf");
        Office intruder = TestOffices.newOffice(port);
        assertThat(intruder.api().post(base + "/arquivos/" + pdfId + "/visualizar", null).status()).isEqualTo(404);
        assertThat(new ApiClient(port).post(base + "/arquivos/" + pdfId + "/visualizar", null).status()).isIn(401, 403);
    }

    @Test
    void theDownloadLinkExpiresQuicklyAndTheClientCannotAskForOne() {
        Created c = newRequest();
        completeRequiredItems(c, "curto");
        String fileId = officeView(c).path("itens").get(0).path("arquivos").get(0).path("id").asString("");

        ApiClient.Response link = c.office().api().post("/api/solicitacoes/" + c.requestId() + "/arquivos/" + fileId
                + "/baixar", null);

        long seconds = java.time.Duration.between(java.time.Instant.now(),
                java.time.Instant.parse(link.text("expiraEm"))).toSeconds();
        assertThat(seconds).isBetween(60L, 130L);
        assertThat(new ApiClient(port).post("/api/solicitacoes/" + c.requestId() + "/arquivos/" + fileId + "/baixar", null)
                .status()).as("sem sessão").isIn(401, 403);
    }

    // ------------------------------------------------------------------- painel "Hoje"

    @Test
    void todayShowsLateDueTodayAndReadyToReviewInOrderOfUrgency() throws SQLException {
        Office o = TestOffices.newOffice(port);
        String client = createClient(o, "Cliente do Hoje");
        String template = createTemplate(o);
        Created late = request(o, client, template);
        Created dueToday = request(o, client, template);
        Created ready = request(o, client, template);
        Created quiet = request(o, client, template);
        String today = "(now() at time zone 'America/Sao_Paulo')::date";
        sql("update solicitacao set prazo = " + today + " - 2 where id = '" + late.requestId() + "'");
        sql("update solicitacao set prazo = " + today + " where id = '" + dueToday.requestId() + "'");
        completeRequiredItems(ready, "hoje");

        JsonNode view = o.api().get("/api/painel/hoje").body();

        assertThat(view.path("contagem").path("atrasadas").asInt()).isEqualTo(1);
        assertThat(view.path("contagem").path("venceHoje").asInt()).isEqualTo(1);
        assertThat(view.path("contagem").path("paraRevisar").asInt()).isEqualTo(1);
        assertThat(view.path("contagem").path("emAndamento").asInt()).isEqualTo(3);
        assertThat(view.path("totalSolicitacoes").asInt()).isEqualTo(4);
        List<String> order = view.path("precisaDeVoce").valueStream().map(i -> i.path("id").asString("")).toList();
        assertThat(order).containsExactly(late.requestId(), ready.requestId(), dueToday.requestId());
        assertThat(view.path("precisaDeVoce").get(0).path("urgencia").asString("")).isEqualTo("ATRASADA");
        assertThat(view.path("precisaDeVoce").get(0).path("dias").asInt()).isEqualTo(-2);
        assertThat(view.path("precisaDeVoce").get(1).path("urgencia").asString("")).isEqualTo("REVISAR");
        assertThat(order).doesNotContain(quiet.requestId());
    }

    @Test
    void theListFiltersBySituationAndSearchAndFlagsLateRequests() throws SQLException {
        Office o = TestOffices.newOffice(port);
        String padaria = createClient(o, "Padaria Aurora");
        String oficina = createClient(o, "Oficina Beta");
        String template = createTemplate(o);
        Created late = request(o, padaria, template);
        Created other = request(o, oficina, template);
        sql("update solicitacao set prazo = (now() at time zone 'America/Sao_Paulo')::date - 3 where id = '"
                + late.requestId() + "'");

        JsonNode lateOnly = o.api().get("/api/solicitacoes?situacao=ATRASADAS").body();
        JsonNode search = o.api().get("/api/solicitacoes?busca=beta").body();
        JsonNode all = o.api().get("/api/solicitacoes").body();

        assertThat(lateOnly.path("total").asInt()).isEqualTo(1);
        assertThat(lateOnly.path("itens").get(0).path("id").asString("")).isEqualTo(late.requestId());
        assertThat(lateOnly.path("itens").get(0).path("atrasada").asBoolean()).isTrue();
        assertThat(search.path("total").asInt()).isEqualTo(1);
        assertThat(search.path("itens").get(0).path("id").asString("")).isEqualTo(other.requestId());
        assertThat(all.path("itens").valueStream().filter(i -> i.path("atrasada").asBoolean()).count()).isEqualTo(1);
        assertThat(o.api().get("/api/solicitacoes?busca=%25").body().path("total").asInt())
                .as("o curinga % é texto comum").isZero();
        assertThat(officeViewOf(o, late).path("atrasada").asBoolean()).isTrue();
        assertThat(officeViewOf(o, other).path("atrasada").asBoolean()).isFalse();
    }

    private JsonNode officeViewOf(Office o, Created c) {
        return o.api().get("/api/solicitacoes/" + c.requestId()).body();
    }
}
