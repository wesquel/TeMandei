package br.com.temandei.templates.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import tools.jackson.databind.JsonNode;

import org.junit.jupiter.api.Test;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class TemplatesIntegrationTest extends PostgresTestBase {

    @LocalServerPort
    int port;

    private Office office() {
        return TestOffices.newOffice(port);
    }

    private static Map<String, Object> item(String titulo, String tipo, boolean obrigatorio) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("titulo", titulo);
        item.put("instrucao", "Instrução de " + titulo);
        item.put("tipo", tipo);
        item.put("obrigatorio", obrigatorio);
        return item;
    }

    private static Map<String, Object> model(String nome, List<Map<String, Object>> items) {
        Map<String, Object> model = new LinkedHashMap<>();
        model.put("nome", nome);
        model.put("categoria", "OUTRO");
        model.put("prazoPadraoDias", 7);
        model.put("itens", items);
        return model;
    }

    private static List<String> titles(JsonNode itens) {
        List<String> titles = new ArrayList<>();
        itens.forEach(i -> titles.add(i.path("titulo").asString("")));
        return titles;
    }

    private JsonNode libraryEntry(Office o, String name) {
        for (JsonNode entry : o.api().get("/api/modelos/biblioteca").body()) {
            if (entry.path("nome").asString("").startsWith(name)) {
                return entry;
            }
        }
        throw new AssertionError("Modelo da biblioteca nao encontrado: " + name);
    }

    @Test
    void libraryHasTheFourStarterModelsReadOnlyAndMarkedForAccountantReview() {
        Office o = office();

        ApiClient.Response library = o.api().get("/api/modelos/biblioteca");

        assertThat(library.status()).isEqualTo(200);
        assertThat(library.body().size()).isGreaterThanOrEqualTo(4);
        Map<String, Integer> expectedItems = Map.of("IRPF 2027", 12, "Fechamento mensal", 8, "Admissão", 7, "Abertura de empresa", 8);
        expectedItems.forEach((name, count) -> {
            JsonNode entry = libraryEntry(o, name);
            assertThat(entry.path("totalItens").asInt()).as(name).isEqualTo(count);
            assertThat(entry.path("somenteLeitura").asBoolean()).isTrue();
            assertThat(entry.path("revisadoPorContador").asBoolean()).as("a biblioteca ja foi revisada por contador (V25)").isTrue();
        });
        assertThat(o.api().get("/api/modelos").body().size()).as("o escritorio novo nao tem modelos proprios").isZero();
    }

    @Test
    void libraryModelDetailKeepsOrderTypesAndSensitiveFlags() {
        Office o = office();
        String id = libraryEntry(o, "Fechamento mensal").path("id").asString("");

        ApiClient.Response detail = o.api().get("/api/modelos/" + id);

        assertThat(detail.status()).isEqualTo(200);
        assertThat(titles(detail.body().path("itens"))).startsWith("Extratos de todas as contas", "Maquininhas e contas de pagamento");
        assertThat(detail.body().path("itens").get(4).path("tipo").asString("")).isEqualTo("SIM_NAO");
        assertThat(detail.body().path("itens").get(4).path("pedeArquivoSeSim").asBoolean()).isTrue();
        assertThat(detail.body().path("sequenciaLembretes").size()).isEqualTo(6);
        assertThat(detail.body().path("prazoPadraoDias").asInt()).isEqualTo(5);

        String admission = libraryEntry(o, "Admissão").path("id").asString("");
        JsonNode aso = o.api().get("/api/modelos/" + admission).body().path("itens").get(5);
        assertThat(aso.path("titulo").asString("")).contains("ASO");
        assertThat(aso.path("sensivel").asBoolean()).as("dado de saude e sensivel").isTrue();
    }

    @Test
    void libraryModelsCannotBeChangedButCanBeCopied() {
        Office o = office();
        String libraryId = libraryEntry(o, "Admissão").path("id").asString("");

        ApiClient.Response edit = o.api().put("/api/modelos/" + libraryId, model("Invadido", List.of(item("X", "TEXTO", true))));
        assertThat(edit.status()).isEqualTo(403);
        assertThat(edit.text("code")).isEqualTo("MODELO_SOMENTE_LEITURA");
        assertThat(o.api().post("/api/modelos/" + libraryId + "/arquivar", null).status()).isEqualTo(403);

        ApiClient.Response copy = o.api().post("/api/modelos/" + libraryId + "/duplicar", null);
        assertThat(copy.status()).isEqualTo(201);
        assertThat(copy.body().path("somenteLeitura").asBoolean()).isFalse();
        assertThat(copy.text("origemId")).isEqualTo(libraryId);
        assertThat(copy.body().path("itens").size()).isEqualTo(7);
        assertThat(copy.text("nome")).isEqualTo("Admissão de funcionário");

        assertThat(o.api().get("/api/modelos").body().size()).isEqualTo(1);
        // A copia e editavel.
        ApiClient.Response renamed = o.api().put("/api/modelos/" + copy.text("id"),
                model("Admissão da minha loja", List.of(item("Só o essencial", "ARQUIVO", true))));
        assertThat(renamed.status()).as(renamed.raw()).isEqualTo(200);
        assertThat(renamed.body().path("itens").size()).isEqualTo(1);
        // A biblioteca continua intacta.
        assertThat(o.api().get("/api/modelos/" + libraryId).body().path("itens").size()).isEqualTo(7);
    }

    @Test
    void createsAModelWithOrderedItemsAndReordersOnUpdate() {
        Office o = office();

        ApiClient.Response created = o.api().post("/api/modelos", model("Meu modelo", List.of(
                item("Primeiro", "ARQUIVO", true), item("Segundo", "TEXTO", false), item("Terceiro", "DATA", true))));

        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        assertThat(titles(created.body().path("itens"))).containsExactly("Primeiro", "Segundo", "Terceiro");
        assertThat(created.body().path("itens").get(1).path("obrigatorio").asBoolean()).isFalse();
        assertThat(created.body().path("sequenciaLembretes").size()).as("sequencia padrao").isEqualTo(6);

        ApiClient.Response reordered = o.api().put("/api/modelos/" + created.text("id"), model("Meu modelo", List.of(
                item("Terceiro", "DATA", true), item("Primeiro", "ARQUIVO", true), item("Novo", "VALOR", true))));
        assertThat(titles(reordered.body().path("itens"))).containsExactly("Terceiro", "Primeiro", "Novo");
        assertThat(reordered.body().path("itens").get(0).path("ordem").asInt()).isEqualTo(1);
        assertThat(reordered.body().path("itens").get(2).path("tipo").asString("")).isEqualTo("VALOR");
    }

    @Test
    void validatesModelData() {
        Office o = office();

        assertThat(o.api().post("/api/modelos", model("Sem itens", List.of())).status()).isEqualTo(400);
        assertThat(o.api().post("/api/modelos", model(" ", List.of(item("X", "TEXTO", true)))).status()).isEqualTo(400);
        assertThat(o.api().post("/api/modelos", model("Tipo ruim", List.of(item("X", "VIDEO", true)))).status()).isEqualTo(400);

        Map<String, Object> badDeadline = model("Prazo", List.of(item("X", "TEXTO", true)));
        badDeadline.put("prazoPadraoDias", 0);
        assertThat(o.api().post("/api/modelos", badDeadline).status()).isEqualTo(400);

        Map<String, Object> badCategory = model("Categoria", List.of(item("X", "TEXTO", true)));
        badCategory.put("categoria", "NAO_EXISTE");
        assertThat(o.api().post("/api/modelos", badCategory).text("code")).isEqualTo("CATEGORIA_INVALIDA");

        Map<String, Object> fileOnText = item("Texto pedindo arquivo", "TEXTO", true);
        fileOnText.put("pedeArquivoSeSim", true);
        ApiClient.Response invalidItem = o.api().post("/api/modelos", model("Item", List.of(fileOnText)));
        assertThat(invalidItem.text("code")).isEqualTo("ITEM_INVALIDO");

        Map<String, Object> negativeStart = model("Lembrete", List.of(item("X", "TEXTO", true)));
        negativeStart.put("sequenciaLembretes", List.of(Map.of("ref", "INICIO", "dias", -2, "alertaContador", false)));
        assertThat(o.api().post("/api/modelos", negativeStart).text("code")).isEqualTo("LEMBRETE_INVALIDO");
    }

    @Test
    void customReminderSequenceIsStoredAndReturned() {
        Office o = office();
        Map<String, Object> custom = model("Com lembretes", List.of(item("X", "TEXTO", true)));
        custom.put("sequenciaLembretes", List.of(
                Map.of("ref", "INICIO", "dias", 1, "alertaContador", false),
                Map.of("ref", "PRAZO", "dias", -2, "alertaContador", false),
                Map.of("ref", "PRAZO", "dias", 2, "alertaContador", true)));

        ApiClient.Response created = o.api().post("/api/modelos", custom);

        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        JsonNode steps = created.body().path("sequenciaLembretes");
        assertThat(steps.size()).isEqualTo(3);
        assertThat(steps.get(1).path("ref").asString("")).isEqualTo("PRAZO");
        assertThat(steps.get(1).path("dias").asInt()).isEqualTo(-2);
        assertThat(steps.get(2).path("alertaContador").asBoolean()).isTrue();
    }

    @Test
    void archivedModelsLeaveTheDefaultListAndCanBeRestored() {
        Office o = office();
        String id = o.api().post("/api/modelos", model("Temporário", List.of(item("X", "TEXTO", true)))).text("id");

        assertThat(o.api().post("/api/modelos/" + id + "/arquivar", null).body().path("arquivado").asBoolean()).isTrue();
        assertThat(o.api().get("/api/modelos").body().size()).isZero();
        assertThat(o.api().get("/api/modelos?arquivados=true").body().size()).isEqualTo(1);

        assertThat(o.api().post("/api/modelos/" + id + "/restaurar", null).body().path("arquivado").asBoolean()).isFalse();
        assertThat(o.api().get("/api/modelos").body().size()).isEqualTo(1);
    }

    private static List<String> options(JsonNode item) {
        return item.path("opcoesNaoSeAplica").valueStream().map(o -> o.asString("")).toList();
    }

    @Test
    void everyLibraryItemExplainsWhereToFindItAndWhyItIsAsked() {
        Office o = office();

        for (String name : List.of("IRPF 2027", "Fechamento mensal", "Admissão", "Abertura de empresa")) {
            String id = libraryEntry(o, name).path("id").asString("");
            for (JsonNode item : o.api().get("/api/modelos/" + id).body().path("itens")) {
                String title = item.path("titulo").asString("");
                assertThat(item.path("instrucao").asString("")).as(name + " / " + title + ": instrução").isNotBlank();
                assertThat(item.path("instrucao").asString("").length()).as(title).isLessThanOrEqualTo(1500);
                assertThat(item.path("porQue").asString("")).as(name + " / " + title + ": por que pedimos").isNotBlank();
                assertThat(item.path("porQue").asString("").length()).as(title).isLessThanOrEqualTo(300);
                assertThat(item.path("exemplo").asString("").length()).as(title).isLessThanOrEqualTo(300);
                options(item).forEach(option -> assertThat(option.length()).as(title + ": " + option).isBetween(3, 80));
            }
        }
    }

    @Test
    void theIrpfLibraryModelBringsStepByStepHelpAndReadyMadeNotApplicableOptions() {
        Office o = office();
        String id = libraryEntry(o, "IRPF 2027").path("id").asString("");
        JsonNode items = o.api().get("/api/modelos/" + id).body().path("itens");

        JsonNode inss = items.get(3);
        assertThat(inss.path("titulo").asString("")).contains("INSS");
        assertThat(inss.path("instrucao").asString("").split("\n")).as("um passo por linha").hasSizeGreaterThanOrEqualTo(3);
        assertThat(options(inss)).contains("Não sou aposentado nem pensionista");
        JsonNode health = items.get(5);
        assertThat(health.path("titulo").asString("")).isEqualTo("Plano de saúde");
        assertThat(options(health)).contains("Não tenho plano de saúde");
        assertThat(options(items.get(7))).contains("Não tenho dependentes");
    }

    @Test
    void explanationAndNotApplicableOptionsAreCleanedStoredAndCopied() {
        Office o = office();
        Map<String, Object> item = item("Plano de saúde", "ARQUIVO", false);
        item.put("instrucao", "Entre no site da operadora.\nBaixe o informe.\nEnvie o PDF.");
        item.put("porQue", "  Pode ser abatido do imposto.  ");
        item.put("exemplo", "PDF do informe de pagamentos");
        item.put("opcoesNaoSeAplica", java.util.Arrays.asList("  Não tenho   plano de saúde ", "não tenho plano de saúde", "", null,
                "O plano é da empresa"));

        ApiClient.Response created = o.api().post("/api/modelos", model("Com explicações", List.of(item)));

        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        JsonNode saved = created.body().path("itens").get(0);
        assertThat(saved.path("porQue").asString("")).isEqualTo("Pode ser abatido do imposto.");
        assertThat(saved.path("exemplo").asString("")).isEqualTo("PDF do informe de pagamentos");
        assertThat(options(saved)).as("sem espaços, sem repetidas, sem vazias").containsExactly("Não tenho plano de saúde", "O plano é da empresa");

        ApiClient.Response copy = o.api().post("/api/modelos/" + created.text("id") + "/duplicar", null);
        assertThat(options(copy.body().path("itens").get(0))).containsExactly("Não tenho plano de saúde", "O plano é da empresa");
        assertThat(copy.body().path("itens").get(0).path("porQue").asString("")).isEqualTo("Pode ser abatido do imposto.");

        Map<String, Object> bare = item("Sem nada extra", "TEXTO", true);
        JsonNode plain = o.api().post("/api/modelos", model("Simples", List.of(bare))).body().path("itens").get(0);
        assertThat(plain.path("porQue").isNull() || plain.path("porQue").asString("").isEmpty()).isTrue();
        assertThat(options(plain)).isEmpty();
    }

    @Test
    void validatesTheExplanationAndTheNotApplicableOptions() {
        Office o = office();

        Map<String, Object> tooMany = item("Muitas opções", "TEXTO", false);
        tooMany.put("opcoesNaoSeAplica", List.of("Opção um", "Opção dois", "Opção três", "Opção quatro", "Opção cinco", "Opção seis", "Opção sete"));
        assertThat(o.api().post("/api/modelos", model("Muitas", List.of(tooMany))).status()).isEqualTo(400);

        Map<String, Object> tooShort = item("Opção curta", "TEXTO", false);
        tooShort.put("opcoesNaoSeAplica", List.of("ok"));
        ApiClient.Response shortOption = o.api().post("/api/modelos", model("Curta", List.of(tooShort)));
        assertThat(shortOption.status()).isEqualTo(400);
        assertThat(shortOption.text("code")).isEqualTo("OPCAO_INVALIDA");

        Map<String, Object> tooLong = item("Opção longa", "TEXTO", false);
        tooLong.put("opcoesNaoSeAplica", List.of("x".repeat(81)));
        assertThat(o.api().post("/api/modelos", model("Longa", List.of(tooLong))).text("code")).isEqualTo("OPCAO_INVALIDA");

        Map<String, Object> longWhy = item("Por que longo", "TEXTO", false);
        longWhy.put("porQue", "x".repeat(301));
        assertThat(o.api().post("/api/modelos", model("Por que", List.of(longWhy))).status()).isEqualTo(400);
    }

    @Test
    void anOfficeNeverSeesOrChangesAnotherOfficesModels() {
        Office a = office();
        Office b = office();
        String id = a.api().post("/api/modelos", model("Segredo de A", List.of(item("X", "TEXTO", true)))).text("id");

        assertThat(b.api().get("/api/modelos/" + id).status()).isEqualTo(404);
        assertThat(b.api().put("/api/modelos/" + id, model("Invadido", List.of(item("Y", "TEXTO", true)))).status()).isEqualTo(404);
        assertThat(b.api().post("/api/modelos/" + id + "/duplicar", null).status()).isEqualTo(404);
        assertThat(b.api().post("/api/modelos/" + id + "/arquivar", null).status()).isEqualTo(404);
        assertThat(b.api().get("/api/modelos").body().size()).isZero();
        assertThat(b.api().get("/api/modelos/" + UUID.randomUUID()).status()).isEqualTo(404);
        assertThat(a.api().get("/api/modelos/" + id).text("nome")).isEqualTo("Segredo de A");
        // Os dois escritorios enxergam a mesma biblioteca.
        assertThat(a.api().get("/api/modelos/biblioteca").body().size()).isEqualTo(b.api().get("/api/modelos/biblioteca").body().size());
    }
}
