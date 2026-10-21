package br.com.temandei.platform.internal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.TestFiles;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.ResponseEntity;

/**
 * Painel do operador: protegido por token proprio, devolve numeros e metadados e NUNCA conteudo. A prova do "nunca": cria um cliente,
 * uma solicitacao, um arquivo e respostas com valores sentinela e confere que nenhuma resposta do painel os contem.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class OperatorIntegrationTest extends PostgresTestBase {

    private static final String SENTINEL = "SENTINELA" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);

    @LocalServerPort
    int port;

    private ApiClient.Response get(String path, String token) {
        return new ApiClient(port).getWithHeaders(path, token == null ? Map.of() : Map.of("X-Operator-Token", token));
    }

    @Test
    void theOperatorPanelNeedsItsOwnToken() {
        for (String path : List.of("/api/operador/resumo", "/api/operador/escritorios", "/api/operador/erros", "/api/operador/funil")) {
            assertThat(get(path, null).status()).as(path + " sem token").isEqualTo(401);
            assertThat(get(path, "token-errado").status()).as(path + " token errado").isEqualTo(401);
            assertThat(get(path, TEST_OPERATOR_TOKEN).status()).as(path + " token certo").isEqualTo(200);
        }
        // um usuario de escritorio logado nao e operador
        Office office = TestOffices.newOffice(port);
        assertThat(office.api().getWithHeaders("/api/operador/resumo", Map.of()).status()).isEqualTo(401);
    }

    @Test
    @SuppressWarnings("unchecked")
    void withoutAConfiguredTokenThePanelDoesNotExist() {
        OperatorController controller = new OperatorController(mock(ObjectProvider.class), "");
        ResponseEntity<?> response = controller.summary("qualquer-coisa");
        assertThat(response.getStatusCode().value()).isEqualTo(404);
    }

    @Test
    void thePanelShowsOfficesSubscriptionsUsageErrorsAndTheFunnelWithoutAnyContent() {
        Office office = TestOffices.newOffice(port);
        ApiClient.Response template = office.api().post("/api/modelos", Map.of("nome", "Modelo " + SENTINEL, "categoria", "OUTRO", "prazoPadraoDias", 7,
                "itens", List.of(Map.of("titulo", "Item " + SENTINEL, "instrucao", "Instrucao " + SENTINEL, "tipo", "ARQUIVO", "obrigatorio", true),
                        Map.of("titulo", "Texto " + SENTINEL, "instrucao", "x", "tipo", "TEXTO", "obrigatorio", true))));
        ApiClient.Response client = office.api().post("/api/clientes", Map.of("nome", "Cliente " + SENTINEL, "etiquetas", List.of("etiqueta-" + SENTINEL),
                "contatos", List.of(Map.of("nome", "Contato " + SENTINEL, "email", SENTINEL.toLowerCase() + "@cliente.com", "telefone", "+5511999990000"))));
        ApiClient.Response request = office.api().post("/api/solicitacoes", Map.of("clienteId", client.text("id"), "modeloId", template.text("id"),
                "titulo", "Titulo " + SENTINEL, "lembretesAutomaticos", false));
        assertThat(request.status()).as(request.raw()).isEqualTo(201);
        String token = request.text("link").substring(request.text("link").lastIndexOf('/') + 1);
        String fileItem = request.body().path("solicitacao").path("itens").get(0).path("id").asString("");
        String textItem = request.body().path("solicitacao").path("itens").get(1).path("id").asString("");
        ApiClient anonymous = new ApiClient(port);
        byte[] pdf = TestFiles.pdf(SENTINEL);
        ApiClient.Response started = anonymous.post("/api/public/r/" + token + "/itens/" + fileItem + "/envios", Map.of("nome", "arquivo-" + SENTINEL + ".pdf", "tamanho", pdf.length));
        anonymous.putBytes(started.body().path("upload").path("url").asString(""), pdf, started.body().path("upload").path("cabecalhos").path("Content-Type").asString(""));
        anonymous.post("/api/public/r/" + token + "/itens/" + fileItem + "/envios/" + started.body().path("arquivoId").asString("") + "/concluir", null);
        anonymous.put("/api/public/r/" + token + "/itens/" + textItem + "/resposta", Map.of("texto", "Resposta " + SENTINEL));

        StringBuilder everything = new StringBuilder();
        for (String path : List.of("/api/operador/resumo", "/api/operador/escritorios", "/api/operador/erros", "/api/operador/funil")) {
            ApiClient.Response response = get(path, TEST_OPERATOR_TOKEN);
            assertThat(response.status()).as(path).isEqualTo(200);
            everything.append(response.raw()).append('\n');
        }

        // o que o painel PODE mostrar
        ApiClient.Response offices = get("/api/operador/escritorios", TEST_OPERATOR_TOKEN);
        tools.jackson.databind.JsonNode row = offices.body().valueStream().filter(o -> o.path("nome").asString("").equals(office.officeName())).findFirst().orElseThrow();
        assertThat(row.path("assinatura").asString("")).isEqualTo("TRIAL");
        assertThat(row.path("plano").asString("")).isEqualTo("ESSENCIAL");
        assertThat(row.path("usuarios").asInt()).isEqualTo(1);
        assertThat(row.path("clientesAtivosNoMes").asInt()).isEqualTo(1);
        assertThat(row.path("solicitacoes").asInt()).isEqualTo(1);
        assertThat(row.path("armazenamentoBytes").asLong()).isEqualTo(pdf.length);
        ApiClient.Response summary = get("/api/operador/resumo", TEST_OPERATOR_TOKEN);
        assertThat(summary.body().path("escritorios").asInt()).isPositive();
        assertThat(summary.body().path("porAssinatura").path("TRIAL").asInt()).isPositive();
        ApiClient.Response funnel = get("/api/operador/funil", TEST_OPERATOR_TOKEN);
        assertThat(funnel.body().path("cadastros").asInt()).isGreaterThanOrEqualTo(funnel.body().path("comCliente").asInt());
        assertThat(funnel.body().path("comCliente").asInt()).isGreaterThanOrEqualTo(funnel.body().path("comSolicitacao").asInt());
        assertThat(funnel.body().path("comSolicitacao").asInt()).isPositive();

        // e o que NUNCA aparece: cliente, titulo, item, arquivo, resposta, e-mail e telefone do cliente final
        String text = everything.toString();
        assertThat(text).doesNotContain(SENTINEL).doesNotContain(SENTINEL.toLowerCase()).doesNotContain("+5511999990000")
                .doesNotContain("@cliente.com").doesNotContain(office.email());
        assertThat(text.getBytes(StandardCharsets.UTF_8).length).isPositive();
    }
}
