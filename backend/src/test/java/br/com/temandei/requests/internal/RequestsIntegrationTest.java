package br.com.temandei.requests.internal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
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

/** Solicitacoes de ponta a ponta: o escritorio cria o pedido e o cliente final responde pelo link, sem login. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class RequestsIntegrationTest extends PostgresTestBase {

    @LocalServerPort
    int port;

    private record Created(Office office, String clientId, String templateId, String requestId, String token,
                           JsonNode body) {
        List<String> itemIds() {
            return body.path("solicitacao").path("itens").valueStream().map(i -> i.path("id").asString("")).toList();
        }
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

    private String createTemplate(Office o, List<Map<String, Object>> items) {
        ApiClient.Response created = o.api().post("/api/modelos", Map.of("nome", "Modelo " + UUID.randomUUID(),
                "categoria", "OUTRO", "prazoPadraoDias", 7, "itens", items));
        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        return created.text("id");
    }

    /** Modelo com um item de cada tipo: 0 arquivo (obrigatorio), 1 texto, 2 valor, 3 data, 4 sim/nao + arquivo, 5 opcional. */
    private Created newRequest() {
        Office o = TestOffices.newOffice(port);
        String client = createClient(o, "Padaria Pão Nosso");
        Map<String, Object> yesNo = item("Tem funcionários?", "SIM_NAO", true);
        yesNo.put("pedeArquivoSeSim", true);
        String template = createTemplate(o, List.of(item("Extrato bancário", "ARQUIVO", true),
                item("Regime tributário", "TEXTO", true), item("Faturamento do mês", "VALOR", true),
                item("Data de abertura", "DATA", true), yesNo, item("Observações", "TEXTO", false)));
        return createRequest(o, client, template);
    }

    private Created createRequest(Office o, String client, String template) {
        ApiClient.Response created = o.api().post("/api/solicitacoes", Map.of("clienteId", client, "modeloId", template));
        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        String link = created.text("link");
        assertThat(link).startsWith("http://localhost:4201/r/");
        return new Created(o, client, template, created.body().path("solicitacao").path("id").asString(""),
                link.substring(link.lastIndexOf('/') + 1), created.body());
    }

    private String publicPath(Created c) {
        return "/api/public/r/" + c.token();
    }

    private ApiClient anonymous() {
        return new ApiClient(port);
    }

    private JsonNode officeView(Created c) {
        ApiClient.Response response = c.office().api().get("/api/solicitacoes/" + c.requestId());
        assertThat(response.status()).as(response.raw()).isEqualTo(200);
        return response.body();
    }

    /** Envia um arquivo pelo fluxo completo: pede a URL, envia os bytes direto ao armazenamento e conclui. */
    private ApiClient.Response upload(Created c, String itemId, String name, byte[] content) {
        ApiClient client = anonymous();
        ApiClient.Response started = client.post(publicPath(c) + "/itens/" + itemId + "/envios",
                Map.of("nome", name, "tamanho", content.length));
        assertThat(started.status()).as(started.raw()).isEqualTo(201);
        String url = started.body().path("upload").path("url").asString("");
        String contentType = started.body().path("upload").path("cabecalhos").path("Content-Type").asString("");
        ApiClient.Response put = client.putBytes(url, content, contentType);
        assertThat(put.status()).as(put.raw()).isIn(200, 201, 204);
        return client.post(publicPath(c) + "/itens/" + itemId + "/envios/"
                + started.body().path("arquivoId").asString("") + "/concluir", null);
    }

    private static JsonNode publicItem(ApiClient.Response view, int index) {
        return view.body().path("itens").get(index);
    }

    private static byte[] bytes(int size) {
        byte[] content = new byte[size];
        java.util.Arrays.fill(content, (byte) 'x');
        return content;
    }

    // ---------------------------------------------------------- lado do escritorio

    @Test
    void createsARequestFromATemplateCopyingItemsAndReturningTheLinkOnlyOnce() {
        Created c = newRequest();

        JsonNode request = c.body().path("solicitacao");
        assertThat(request.path("status").asString("")).isEqualTo("ABERTA");
        assertThat(request.path("clienteNome").asString("")).isEqualTo("Padaria Pão Nosso");
        assertThat(request.path("itens").size()).isEqualTo(6);
        assertThat(request.path("itens").get(0).path("titulo").asString("")).isEqualTo("Extrato bancário");
        assertThat(request.path("itens").valueStream().map(i -> i.path("status").asString(""))).containsOnly("PENDENTE");
        assertThat(request.path("progresso").path("obrigatoriosTotal").asInt()).isEqualTo(5);
        assertThat(request.path("progresso").path("obrigatoriosConcluidos").asInt()).isZero();
        assertThat(request.path("linkAtivo").asBoolean()).isTrue();
        assertThat(request.path("eventos").get(0).path("tipo").asString("")).isEqualTo("CRIADA");
        assertThat(c.token()).hasSizeGreaterThanOrEqualTo(40);

        // consultas posteriores nao devolvem o link: so existe o hash no banco
        assertThat(officeView(c).has("link")).isFalse();
        assertThat(officeView(c).toString()).doesNotContain(c.token());
    }

    @Test
    void storesOnlyTheHashOfTheTokenAndKeepsItemsIndependentOfLaterTemplateChanges() throws SQLException {
        Created c = newRequest();

        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD); Statement s = db.createStatement();
             ResultSet rows = s.executeQuery("select token_hash from link_acesso where solicitacao_id = '"
                     + c.requestId() + "'")) {
            assertThat(rows.next()).isTrue();
            assertThat(rows.getString(1)).isEqualTo(RequestService.hash(c.token())).isNotEqualTo(c.token());
        }

        // mexer no modelo depois nao altera os itens ja pedidos
        ApiClient.Response renamed = c.office().api().put("/api/modelos/" + c.templateId(), Map.of("nome", "Outro nome",
                "categoria", "OUTRO", "prazoPadraoDias", 7, "itens", List.of(item("Só um item", "TEXTO", true))));
        assertThat(renamed.status()).as(renamed.raw()).isEqualTo(200);
        assertThat(officeView(c).path("itens").size()).isEqualTo(6);
        assertThat(officeView(c).path("itens").get(0).path("titulo").asString("")).isEqualTo("Extrato bancário");
    }

    @Test
    void validatesTheCreationRequest() {
        Office o = TestOffices.newOffice(port);
        String client = createClient(o, "Cliente A");
        String template = createTemplate(o, List.of(item("Item", "TEXTO", true)));

        assertThat(o.api().post("/api/solicitacoes", Map.of("clienteId", UUID.randomUUID().toString(),
                "modeloId", template)).status()).isEqualTo(404);
        assertThat(o.api().post("/api/solicitacoes", Map.of("clienteId", client,
                "modeloId", UUID.randomUUID().toString())).status()).isEqualTo(404);
        assertThat(o.api().post("/api/solicitacoes", Map.of("clienteId", client)).status()).isEqualTo(400);
        ApiClient.Response past = o.api().post("/api/solicitacoes", Map.of("clienteId", client, "modeloId", template,
                "prazo", "2020-01-01"));
        assertThat(past.status()).isEqualTo(400);
        assertThat(past.text("code")).isEqualTo("PRAZO_PASSADO");

        ApiClient.Response noContact = o.api().post("/api/clientes", Map.of("nome", "Sem contato",
                "etiquetas", List.of(), "contatos", List.of()));
        assertThat(noContact.status()).as(noContact.raw()).isEqualTo(201);
        ApiClient.Response refused = o.api().post("/api/solicitacoes", Map.of("clienteId", noContact.text("id"),
                "modeloId", template));
        assertThat(refused.status()).isEqualTo(409);
        assertThat(refused.text("code")).isEqualTo("CLIENTE_SEM_CONTATO");
    }

    @Test
    void worksWithTheBuiltInLibraryTemplate() {
        Office o = TestOffices.newOffice(port);
        String client = createClient(o, "Cliente da biblioteca");
        String libraryId = null;
        for (JsonNode entry : o.api().get("/api/modelos/biblioteca").body()) {
            if (entry.path("nome").asString("").startsWith("Fechamento mensal")) {
                libraryId = entry.path("id").asString("");
            }
        }

        Created c = createRequest(o, client, libraryId);

        assertThat(c.body().path("solicitacao").path("itens").size()).isEqualTo(8);
    }

    @Test
    void anotherOfficeCannotSeeOrManageTheRequest() {
        Created c = newRequest();
        Office intruder = TestOffices.newOffice(port);

        assertThat(intruder.api().get("/api/solicitacoes/" + c.requestId()).status()).isEqualTo(404);
        assertThat(intruder.api().post("/api/solicitacoes/" + c.requestId() + "/link/revogar", null).status())
                .isEqualTo(404);
        assertThat(intruder.api().post("/api/solicitacoes/" + c.requestId() + "/link/renovar", null).status())
                .isEqualTo(404);
        assertThat(intruder.api().get("/api/solicitacoes").body().path("itens").size()).isZero();
        assertThat(intruder.api().post("/api/solicitacoes", Map.of("clienteId", c.clientId(),
                "modeloId", c.templateId())).status()).isEqualTo(404);
    }

    @Test
    void listsWithStatusFilterAndPagination() {
        Created c = newRequest();
        createRequest(c.office(), c.clientId(), c.templateId());

        ApiClient.Response all = c.office().api().get("/api/solicitacoes");
        assertThat(all.body().path("total").asInt()).isEqualTo(2);
        assertThat(all.body().path("itens").size()).isEqualTo(2);
        assertThat(all.body().path("itens").get(0).path("obrigatoriosTotal").asInt()).isEqualTo(5);
        assertThat(c.office().api().get("/api/solicitacoes?status=ABERTA").body().path("total").asInt()).isEqualTo(2);
        assertThat(c.office().api().get("/api/solicitacoes?status=COMPLETA").body().path("total").asInt()).isZero();
        assertThat(c.office().api().get("/api/solicitacoes?tamanho=1").body().path("itens").size()).isEqualTo(1);
        assertThat(c.office().api().get("/api/solicitacoes?clienteId=" + UUID.randomUUID()).body().path("total").asInt())
                .isZero();
    }

    @Test
    void creatingARequestRegistersTheClientAsActiveOncePerMonth() throws SQLException {
        Created c = newRequest();
        createRequest(c.office(), c.clientId(), c.templateId());

        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD); Statement s = db.createStatement();
             ResultSet rows = s.executeQuery("select count(*) from cliente_ativo_mes where cliente_id = '"
                     + c.clientId() + "'")) {
            assertThat(rows.next()).isTrue();
            assertThat(rows.getInt(1)).isEqualTo(1);
        }
    }

    @Test
    void renewingTheLinkInvalidatesTheOldOneAndRevokingStopsAllAccess() {
        Created c = newRequest();
        assertThat(anonymous().get(publicPath(c)).status()).isEqualTo(200);

        ApiClient.Response renewed = c.office().api().post("/api/solicitacoes/" + c.requestId() + "/link/renovar", null);
        assertThat(renewed.status()).as(renewed.raw()).isEqualTo(200);
        String newLink = renewed.text("link");
        String newToken = newLink.substring(newLink.lastIndexOf('/') + 1);

        assertThat(anonymous().get(publicPath(c)).status()).as("o link antigo morre").isEqualTo(404);
        assertThat(anonymous().get("/api/public/r/" + newToken).status()).isEqualTo(200);

        ApiClient.Response revoked = c.office().api().post("/api/solicitacoes/" + c.requestId() + "/link/revogar", null);
        assertThat(revoked.status()).isEqualTo(200);
        assertThat(revoked.body().path("linkAtivo").asBoolean()).isFalse();
        assertThat(anonymous().get("/api/public/r/" + newToken).status()).isEqualTo(404);
        assertThat(officeView(c).path("eventos").valueStream().map(e -> e.path("tipo").asString("")))
                .contains("LINK_RENOVADO", "LINK_REVOGADO");
    }

    @Test
    void theEventTrailCannotBeChangedOrErased() throws SQLException {
        Created c = newRequest();

        try (Connection db = connectAs("temandei_app", APP_PASSWORD); Statement s = db.createStatement()) {
            assertThatThrownBy(() -> s.executeUpdate("update evento set tipo = 'X'"))
                    .isInstanceOf(SQLException.class).hasMessageContaining("permission denied");
            assertThatThrownBy(() -> s.executeUpdate("delete from evento"))
                    .isInstanceOf(SQLException.class).hasMessageContaining("permission denied");
            assertThatThrownBy(() -> s.executeUpdate("truncate evento"))
                    .isInstanceOf(SQLException.class).hasMessageContaining("permission denied");
        }
        assertThat(officeView(c).path("eventos").size()).isGreaterThanOrEqualTo(1);
    }

    // ------------------------------------------------------ lado do cliente final

    @Test
    void publicViewShowsTheRequestWithoutAnyLoginAndLeaksNothingInternal() {
        Created c = newRequest();

        ApiClient.Response view = anonymous().get(publicPath(c));

        assertThat(view.status()).as(view.raw()).isEqualTo(200);
        assertThat(view.text("escritorioNome")).isEqualTo(c.office().officeName());
        assertThat(view.text("clienteNome")).isEqualTo("Padaria Pão Nosso");
        assertThat(view.body().path("itens").size()).isEqualTo(6);
        assertThat(view.body().path("limites").path("tamanhoMaximoBytes").asLong()).isEqualTo(25L * 1024 * 1024);
        assertThat(view.body().path("limites").path("extensoes").valueStream().map(n -> n.asString("")))
                .contains("pdf", "jpg", "png", "heic", "xlsx", "csv", "xml", "ofx");
        assertThat(view.raw()).doesNotContain("eventos", "escritorioId", "escritorio_id", "contatoId", "clienteId");
    }

    @Test
    void anyInvalidLinkGetsTheSameGenericAnswer() {
        Created c = newRequest();
        String wrongToken = c.token().substring(0, c.token().length() - 1) + (c.token().endsWith("A") ? "B" : "A");

        ApiClient.Response wrong = anonymous().get("/api/public/r/" + wrongToken);
        ApiClient.Response random = anonymous().get("/api/public/r/" + UUID.randomUUID() + UUID.randomUUID());
        ApiClient.Response tiny = anonymous().get("/api/public/r/abc");

        assertThat(wrong.status()).isEqualTo(404);
        assertThat(wrong.text("code")).isEqualTo("LINK_INVALIDO");
        assertThat(random.text("detail")).isEqualTo(wrong.text("detail"));
        assertThat(tiny.status()).isEqualTo(404);
        assertThat(tiny.text("detail")).isEqualTo(wrong.text("detail"));
    }

    @Test
    void uploadsAFileEndToEndThroughTheSignedUrlAndUpdatesProgress() {
        Created c = newRequest();
        byte[] content = TestFiles.pdf("extrato");

        ApiClient.Response done = upload(c, c.itemIds().get(0), "extrato.pdf", content);

        assertThat(done.status()).as(done.raw()).isEqualTo(200);
        JsonNode first = publicItem(done, 0);
        assertThat(first.path("status").asString("")).isEqualTo("ENVIADO");
        assertThat(first.path("arquivos").size()).isEqualTo(1);
        assertThat(first.path("arquivos").get(0).path("nome").asString("")).isEqualTo("extrato.pdf");
        assertThat(first.path("arquivos").get(0).path("tamanho").asLong()).isEqualTo(content.length);
        assertThat(done.body().path("progresso").path("obrigatoriosConcluidos").asInt()).isEqualTo(1);

        JsonNode office = officeView(c);
        assertThat(office.path("status").asString("")).isEqualTo("PARCIAL");
        assertThat(office.path("itens").get(0).path("arquivos").get(0).path("status").asString("")).isEqualTo("CONCLUIDO");
        assertThat(office.path("eventos").valueStream().map(e -> e.path("tipo").asString("")))
                .contains("ARQUIVO_ENVIADO");
    }

    @Test
    void rejectsUploadsTheClientShouldNotMake() {
        Created c = newRequest();
        String fileItem = c.itemIds().get(0);
        String textItem = c.itemIds().get(1);
        ApiClient client = anonymous();

        ApiClient.Response exe = client.post(publicPath(c) + "/itens/" + fileItem + "/envios",
                Map.of("nome", "virus.exe", "tamanho", 100));
        assertThat(exe.status()).isEqualTo(400);
        assertThat(exe.text("code")).isEqualTo("TIPO_NAO_PERMITIDO");
        assertThat(client.post(publicPath(c) + "/itens/" + fileItem + "/envios",
                Map.of("nome", "semextensao", "tamanho", 100)).status()).isEqualTo(400);
        assertThat(client.post(publicPath(c) + "/itens/" + fileItem + "/envios",
                Map.of("nome", "vazio.pdf", "tamanho", 0)).status()).isEqualTo(400);
        ApiClient.Response big = client.post(publicPath(c) + "/itens/" + fileItem + "/envios",
                Map.of("nome", "gigante.pdf", "tamanho", 26L * 1024 * 1024));
        assertThat(big.status()).isEqualTo(413);
        assertThat(big.text("code")).isEqualTo("ARQUIVO_GRANDE_DEMAIS");
        ApiClient.Response wrongItem = client.post(publicPath(c) + "/itens/" + textItem + "/envios",
                Map.of("nome", "a.pdf", "tamanho", 10));
        assertThat(wrongItem.status()).isEqualTo(409);
        assertThat(wrongItem.text("code")).isEqualTo("ITEM_SEM_ARQUIVO");
        assertThat(client.post(publicPath(c) + "/itens/" + UUID.randomUUID() + "/envios",
                Map.of("nome", "a.pdf", "tamanho", 10)).status()).isEqualTo(404);
        assertThat(officeView(c).path("itens").get(0).path("arquivos").size()).as("nada foi registrado").isZero();
    }

    @Test
    void storesTheCanonicalTypeOfTheExtensionAndSanitizesTheName() {
        Created c = newRequest();
        ApiClient client = anonymous();

        ApiClient.Response started = client.post(publicPath(c) + "/itens/" + c.itemIds().get(0) + "/envios",
                Map.of("nome", "..\\..\\pasta/extrato:bom?.PDF", "tamanho", TestFiles.pdf("nome-estranho").length));

        assertThat(started.status()).as(started.raw()).isEqualTo(201);
        assertThat(started.body().path("upload").path("cabecalhos").path("Content-Type").asString(""))
                .isEqualTo("application/pdf");
        String url = started.body().path("upload").path("url").asString("");
        assertThat(client.putBytes(url, TestFiles.pdf("nome-estranho"), "application/pdf").status()).isIn(200, 201, 204);
        client.post(publicPath(c) + "/itens/" + c.itemIds().get(0) + "/envios/" + started.body().path("arquivoId").asString("")
                + "/concluir", null);
        String name = officeView(c).path("itens").get(0).path("arquivos").get(0).path("nome").asString("");
        assertThat(name).doesNotContain("/", "\\", ":", "?").endsWith(".PDF");
    }

    @Test
    void refusesToCompleteWhenTheBytesNeverArrivedOrHaveAnotherSize() {
        Created c = newRequest();
        ApiClient client = anonymous();
        String item = c.itemIds().get(0);

        ApiClient.Response started = client.post(publicPath(c) + "/itens/" + item + "/envios",
                Map.of("nome", "extrato.pdf", "tamanho", 50));
        String fileId = started.body().path("arquivoId").asString("");
        ApiClient.Response early = client.post(publicPath(c) + "/itens/" + item + "/envios/" + fileId + "/concluir", null);

        assertThat(early.status()).isEqualTo(409);
        assertThat(early.text("code")).isEqualTo("UPLOAD_INCOMPLETO");
        assertThat(officeView(c).path("itens").get(0).path("status").asString("")).isEqualTo("PENDENTE");
    }

    @Test
    void theSignedUrlRefusesAnotherSizeAndCannotBeOverwritten() {
        Created c = newRequest();
        ApiClient client = anonymous();
        ApiClient.Response started = client.post(publicPath(c) + "/itens/" + c.itemIds().get(0) + "/envios",
                Map.of("nome", "extrato.pdf", "tamanho", 20));
        String url = started.body().path("upload").path("url").asString("");

        assertThat(client.putBytes(url, bytes(21), "application/pdf").status()).isEqualTo(400);
        assertThat(client.putBytes(url, bytes(20), "application/pdf").status()).isIn(200, 201, 204);
        assertThat(client.putBytes(url, bytes(20), "application/pdf").status()).isEqualTo(409);
    }

    @Test
    void removingAFileSendsTheItemBackToPending() {
        Created c = newRequest();
        String item = c.itemIds().get(0);
        ApiClient.Response done = upload(c, item, "extrato.pdf", TestFiles.pdf("remover"));
        String fileId = publicItem(done, 0).path("arquivos").get(0).path("id").asString("");

        ApiClient.Response removed = anonymous().delete(publicPath(c) + "/itens/" + item + "/envios/" + fileId);

        assertThat(removed.status()).as(removed.raw()).isEqualTo(200);
        assertThat(publicItem(removed, 0).path("status").asString("")).isEqualTo("PENDENTE");
        assertThat(publicItem(removed, 0).path("arquivos").size()).isZero();
        assertThat(anonymous().delete(publicPath(c) + "/itens/" + item + "/envios/" + fileId).status()).isEqualTo(404);
        assertThat(officeView(c).path("status").asString("")).isEqualTo("ABERTA");
    }

    @Test
    void limitsTheNumberOfFilesPerItem() {
        Created c = newRequest();
        String item = c.itemIds().get(0);
        ApiClient client = anonymous();
        for (int i = 0; i < 20; i++) {
            ApiClient.Response started = client.post(publicPath(c) + "/itens/" + item + "/envios",
                    Map.of("nome", "pagina" + i + ".pdf", "tamanho", 10));
            assertThat(started.status()).as("arquivo " + i).isEqualTo(201);
        }

        ApiClient.Response extra = client.post(publicPath(c) + "/itens/" + item + "/envios",
                Map.of("nome", "pagina21.pdf", "tamanho", 10));

        assertThat(extra.status()).isEqualTo(409);
        assertThat(extra.text("code")).isEqualTo("MUITOS_ARQUIVOS");
    }

    @Test
    void acceptsTextValueDateAndYesNoAnswersAndValidatesThem() {
        Created c = newRequest();
        List<String> ids = c.itemIds();
        ApiClient client = anonymous();
        String base = publicPath(c) + "/itens/";

        ApiClient.Response text = client.put(base + ids.get(1) + "/resposta", Map.of("texto", "  Simples Nacional "));
        assertThat(text.status()).as(text.raw()).isEqualTo(200);
        assertThat(publicItem(text, 1).path("respostaTexto").asString("")).isEqualTo("Simples Nacional");
        assertThat(publicItem(text, 1).path("status").asString("")).isEqualTo("ENVIADO");

        ApiClient.Response value = client.put(base + ids.get(2) + "/resposta", Map.of("valor", "1234.56"));
        assertThat(publicItem(value, 2).path("respostaValor").asDouble()).isEqualTo(1234.56);
        assertThat(publicItem(value, 2).path("status").asString("")).isEqualTo("ENVIADO");

        ApiClient.Response date = client.put(base + ids.get(3) + "/resposta", Map.of("data", "2019-03-05"));
        assertThat(publicItem(date, 3).path("respostaData").asString("")).isEqualTo("2019-03-05");

        // sim/nao com arquivo: "sim" so completa quando houver arquivo; "nao" completa de imediato
        ApiClient.Response yes = client.put(base + ids.get(4) + "/resposta", Map.of("simNao", true));
        assertThat(publicItem(yes, 4).path("status").asString("")).isEqualTo("PENDENTE");
        ApiClient.Response no = client.put(base + ids.get(4) + "/resposta", Map.of("simNao", false));
        assertThat(publicItem(no, 4).path("status").asString("")).isEqualTo("ENVIADO");

        assertThat(client.put(base + ids.get(1) + "/resposta", Map.of("texto", "   ")).status()).isEqualTo(400);
        assertThat(client.put(base + ids.get(2) + "/resposta", Map.of("valor", "-1")).status()).isEqualTo(400);
        assertThat(client.put(base + ids.get(2) + "/resposta", Map.of("valor", "1.234")).status()).isEqualTo(400);
        assertThat(client.put(base + ids.get(3) + "/resposta", Map.of("data", "1800-01-01")).status()).isEqualTo(400);
        assertThat(client.put(base + ids.get(0) + "/resposta", Map.of("texto", "oi")).status()).isEqualTo(409);
    }

    @Test
    void markingNotApplicableNeedsAReasonAndCountsAsDone() {
        Created c = newRequest();
        String item = c.itemIds().get(5);
        ApiClient client = anonymous();

        assertThat(client.post(publicPath(c) + "/itens/" + item + "/nao-se-aplica", Map.of("motivo", "  ")).status())
                .isEqualTo(400);
        ApiClient.Response ok = client.post(publicPath(c) + "/itens/" + item + "/nao-se-aplica",
                Map.of("motivo", "Não tenho observações"));

        assertThat(ok.status()).as(ok.raw()).isEqualTo(200);
        assertThat(publicItem(ok, 5).path("status").asString("")).isEqualTo("NAO_SE_APLICA");
        assertThat(publicItem(ok, 5).path("motivoNaoSeAplica").asString("")).isEqualTo("Não tenho observações");
    }

    @Test
    void itemsCarryTheExplanationAndTheReadyMadeNotApplicableOptionsToTheClientPage() {
        Office o = TestOffices.newOffice(port);
        String client = createClient(o, "Marcos Lima");
        Map<String, Object> inss = item("Aposentadoria ou pensão (INSS)", "ARQUIVO", false);
        inss.put("instrucao", "Abra o Meu INSS.\nBaixe o extrato.\nEnvie o PDF.");
        inss.put("porQue", "A Receita já recebeu esse valor.");
        inss.put("exemplo", "PDF do Meu INSS");
        inss.put("opcoesNaoSeAplica", List.of("Não sou aposentado nem pensionista", "Não recebi benefício no ano"));
        Created c = createRequest(o, client, createTemplate(o, List.of(inss, item("Observações", "TEXTO", false))));

        ApiClient.Response view = anonymous().get(publicPath(c));
        JsonNode first = publicItem(view, 0);
        assertThat(first.path("instrucao").asString("")).hasLineCount(3);
        assertThat(first.path("porQue").asString("")).isEqualTo("A Receita já recebeu esse valor.");
        assertThat(first.path("exemplo").asString("")).isEqualTo("PDF do Meu INSS");
        assertThat(first.path("opcoesNaoSeAplica").valueStream().map(n -> n.asString("")))
                .containsExactly("Não sou aposentado nem pensionista", "Não recebi benefício no ano");
        assertThat(publicItem(view, 1).path("opcoesNaoSeAplica").size()).as("sem opções, a página usa as genéricas").isZero();
        assertThat(officeView(c).path("itens").get(0).path("opcoesNaoSeAplica").size()).isEqualTo(2);

        // tocar numa opção grava o texto dela como motivo
        ApiClient.Response ok = anonymous().post(publicPath(c) + "/itens/" + c.itemIds().get(0) + "/nao-se-aplica",
                Map.of("motivo", "Não sou aposentado nem pensionista"));
        assertThat(ok.status()).as(ok.raw()).isEqualTo(200);
        assertThat(publicItem(ok, 0).path("status").asString("")).isEqualTo("NAO_SE_APLICA");
        assertThat(publicItem(ok, 0).path("motivoNaoSeAplica").asString("")).isEqualTo("Não sou aposentado nem pensionista");

        // mexer no modelo depois não altera o que a solicitação já copiou
        c.office().api().put("/api/modelos/" + c.templateId(), Map.of("nome", "Outro", "categoria", "OUTRO", "prazoPadraoDias", 7,
                "itens", List.of(item("Só um", "TEXTO", true))));
        assertThat(officeView(c).path("itens").get(0).path("porQue").asString("")).isEqualTo("A Receita já recebeu esse valor.");
    }

    @Test
    void uploadingAFileToANotApplicableItemBringsItBack() {
        Created c = newRequest();
        String item = c.itemIds().get(0);
        anonymous().post(publicPath(c) + "/itens/" + item + "/nao-se-aplica", Map.of("motivo", "Sem conta no banco"));

        ApiClient.Response done = upload(c, item, "extrato.pdf", TestFiles.pdf("reativar"));

        assertThat(publicItem(done, 0).path("status").asString("")).isEqualTo("ENVIADO");
    }

    @Test
    void cannotMarkNotApplicableWhileFilesAreAttached() {
        Created c = newRequest();
        String item = c.itemIds().get(0);
        upload(c, item, "extrato.pdf", TestFiles.pdf("com-arquivo"));

        ApiClient.Response refused = anonymous().post(publicPath(c) + "/itens/" + item + "/nao-se-aplica",
                Map.of("motivo", "mudei de ideia"));

        assertThat(refused.status()).isEqualTo(409);
        assertThat(refused.text("code")).isEqualTo("ITEM_COM_ARQUIVOS");
    }

    @Test
    void completingAllRequiredItemsMakesTheRequestComplete() {
        Created c = newRequest();
        List<String> ids = c.itemIds();
        ApiClient client = anonymous();
        String base = publicPath(c) + "/itens/";

        upload(c, ids.get(0), "extrato.pdf", TestFiles.pdf("completa"));
        client.put(base + ids.get(1) + "/resposta", Map.of("texto", "Simples"));
        client.put(base + ids.get(2) + "/resposta", Map.of("valor", "100"));
        client.put(base + ids.get(3) + "/resposta", Map.of("data", "2020-01-01"));
        ApiClient.Response last = client.put(base + ids.get(4) + "/resposta", Map.of("simNao", false));

        assertThat(last.text("status")).isEqualTo("COMPLETA");
        assertThat(last.body().path("progresso").path("obrigatoriosConcluidos").asInt()).isEqualTo(5);
        JsonNode office = officeView(c);
        assertThat(office.path("status").asString("")).isEqualTo("COMPLETA");
        assertThat(office.path("completaEm").isNull()).isFalse();
        assertThat(office.path("eventos").valueStream().map(e -> e.path("tipo").asString("")))
                .contains("SOLICITACAO_COMPLETA");

        // continua consultavel pelo cliente ate o escritorio concluir
        assertThat(anonymous().get(publicPath(c)).status()).isEqualTo(200);
    }

    @Test
    void aRequestWithOnlyOptionalItemsStaysOpenUntilTheClientDoesSomething() {
        Office o = TestOffices.newOffice(port);
        String client = createClient(o, "Cliente opcional");
        String template = createTemplate(o, List.of(item("Se quiser, observações", "TEXTO", false)));
        Created c = createRequest(o, client, template);

        assertThat(c.body().path("solicitacao").path("status").asString("")).isEqualTo("ABERTA");
        ApiClient.Response answered = anonymous().put(publicPath(c) + "/itens/" + c.itemIds().get(0) + "/resposta",
                Map.of("texto", "Tudo certo"));

        assertThat(answered.text("status")).isEqualTo("COMPLETA");
    }

    @Test
    void publicMutationsNeedNoSessionOrCsrfToken() {
        Created c = newRequest();

        // um cliente novo, sem cookie nem cabecalho CSRF
        ApiClient.Response response = anonymous().post(publicPath(c) + "/itens/" + c.itemIds().get(5) + "/nao-se-aplica",
                Map.of("motivo", "Não se aplica a mim"), null);

        assertThat(response.status()).as(response.raw()).isEqualTo(200);
    }

    @Test
    void anotherOfficesTokenNeverOpensThisRequest() {
        Created a = newRequest();
        Created b = newRequest();

        assertThat(anonymous().get(publicPath(a)).text("escritorioNome")).isEqualTo(a.office().officeName());
        assertThat(anonymous().get(publicPath(b)).text("escritorioNome")).isEqualTo(b.office().officeName());
        // o item de uma solicitacao nao existe na outra, mesmo com um token valido
        ApiClient.Response crossed = anonymous().post(publicPath(a) + "/itens/" + b.itemIds().get(0) + "/envios",
                Map.of("nome", "a.pdf", "tamanho", 10));
        assertThat(crossed.status()).isEqualTo(404);
    }
}
