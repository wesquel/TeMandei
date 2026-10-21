package br.com.temandei.templates.internal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;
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

/** Semana 9: o catalogo de itens prontos (base, guardados pelo escritorio e ja usados por ele) para montar modelos sem digitar tudo. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ItemBaseIntegrationTest extends PostgresTestBase {

    @LocalServerPort
    int port;

    private static Map<String, Object> item(String title, String type) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("titulo", title);
        item.put("instrucao", "Passo 1\nPasso 2");
        item.put("porQue", "Porque sim");
        item.put("exemplo", "Ex.: assim");
        item.put("opcoesNaoSeAplica", List.of("Não tenho"));
        item.put("tipo", type);
        item.put("obrigatorio", false);
        item.put("sensivel", true);
        return item;
    }

    private static List<String> titles(JsonNode list) {
        return list.valueStream().map(i -> i.path("titulo").asString("")).toList();
    }

    @Test
    void theBaseCatalogHasTheLibraryItemsPlusNewOnesWithEverythingFilledIn() {
        Office o = TestOffices.newOffice(port);
        ApiClient.Response all = o.api().get("/api/modelos/itens-base");
        assertThat(all.status()).as(all.raw()).isEqualTo(200);
        assertThat(all.body().size()).isGreaterThanOrEqualTo(60);
        assertThat(all.body().valueStream().map(i -> i.path("origem").asString("")).distinct()).containsOnly("BASE");
        assertThat(all.body().valueStream().map(i -> i.path("categoria").asString("")).distinct())
                .contains("IRPF", "FECHAMENTO_MENSAL", "ADMISSAO", "ABERTURA_EMPRESA", "GERAL");
        // cada item vem completo: instrucao, "por que", tipo e a marca de que falta revisao de contador
        for (JsonNode i : all.body()) {
            assertThat(i.path("instrucao").asString("")).as(i.path("titulo").asString()).isNotBlank();
            assertThat(i.path("porQue").asString("")).as(i.path("titulo").asString()).isNotBlank();
            assertThat(i.path("revisadoPorContador").asBoolean()).isFalse();
        }
        assertThat(titles(all.body())).doesNotHaveDuplicates();
    }

    @Test
    void eachCategoryBringsItsOwnSuggestedListAndTheOtherCategoriesAreNotMixedIn() {
        Office o = TestOffices.newOffice(port);
        for (String category : List.of("IRPF", "FECHAMENTO_MENSAL", "ADMISSAO", "ABERTURA_EMPRESA")) {
            JsonNode suggested = o.api().get("/api/modelos/itens-base?categoria=" + category + "&sugeridos=true").body();
            assertThat(suggested.size()).as(category).isGreaterThanOrEqualTo(7);
            assertThat(suggested.valueStream().map(i -> i.path("categoria").asString("")).distinct()).as(category).containsOnly(category);
            assertThat(suggested.valueStream().allMatch(i -> i.path("sugerido").asBoolean())).isTrue();
        }
        assertThat(o.api().get("/api/modelos/itens-base?categoria=OUTRO&sugeridos=true").body().size()).isZero();

        // sem "sugeridos", a categoria vem primeiro e o resto depois
        JsonNode irpf = o.api().get("/api/modelos/itens-base?categoria=IRPF").body();
        assertThat(irpf.get(0).path("categoria").asString("")).isEqualTo("IRPF");
        assertThat(irpf.size()).isGreaterThan(o.api().get("/api/modelos/itens-base?categoria=IRPF&sugeridos=true").body().size());
    }

    @Test
    void searchIgnoresAccentsAndCaseAndLooksAtTheInstructionToo() {
        Office o = TestOffices.newOffice(port);
        assertThat(titles(o.api().get("/api/modelos/itens-base?busca=COMPROVANTE%20RESIDENCIA").body()))
                .anyMatch(t -> t.startsWith("Comprovante de residência"));
        assertThat(titles(o.api().get("/api/modelos/itens-base?busca=extratos").body())).contains("Extratos de todas as contas");
        assertThat(titles(o.api().get("/api/modelos/itens-base?busca=meu%20inss").body())).as("so na instrucao").isNotEmpty();
        assertThat(o.api().get("/api/modelos/itens-base?busca=zzzxyz").body().size()).isZero();
    }

    @Test
    void anOfficeSavesItsOwnItemsAndTheyComeFirstWithoutDuplicatingTheBaseOnes() {
        Office o = TestOffices.newOffice(port);
        ApiClient.Response saved = o.api().post("/api/modelos/itens-base/proprios", item("Extratos de todas as contas", "TEXTO"));
        assertThat(saved.status()).as(saved.raw()).isEqualTo(201);
        assertThat(saved.text("origem")).isEqualTo("PROPRIO");
        assertThat(saved.body().path("opcoesNaoSeAplica").get(0).asString("")).isEqualTo("Não tenho");
        assertThat(o.api().post("/api/modelos/itens-base/proprios", item("EXTRATOS DE TODAS AS CONTAS", "TEXTO")).status())
                .as("o mesmo titulo nao se guarda duas vezes").isEqualTo(409);

        JsonNode list = o.api().get("/api/modelos/itens-base?busca=extratos").body();
        assertThat(list.get(0).path("origem").asString("")).isEqualTo("PROPRIO");
        assertThat(titles(list).stream().filter(t -> t.equalsIgnoreCase("Extratos de todas as contas")).count())
                .as("o item guardado substitui o da base de mesmo titulo").isEqualTo(1);

        assertThat(o.api().delete("/api/modelos/itens-base/proprios/" + saved.text("id")).status()).isEqualTo(204);
        assertThat(o.api().delete("/api/modelos/itens-base/proprios/" + saved.text("id")).status()).isEqualTo(404);
        assertThat(o.api().get("/api/modelos/itens-base?busca=extratos").body().get(0).path("origem").asString("")).isEqualTo("BASE");
        assertThat(o.api().post("/api/modelos/itens-base/proprios", Map.of("titulo", "  ", "tipo", "TEXTO")).status()).isEqualTo(400);
    }

    @Test
    void itemsAlreadyUsedInTheOfficesOwnModelsAreOfferedForReuse() {
        Office o = TestOffices.newOffice(port);
        String title = "Item exclusivo " + UUID.randomUUID().toString().substring(0, 8);
        assertThat(o.api().post("/api/modelos", Map.of("nome", "Meu modelo", "categoria", "OUTRO", "prazoPadraoDias", 5,
                "itens", List.of(item(title, "VALOR")))).status()).isEqualTo(201);

        JsonNode found = o.api().get("/api/modelos/itens-base?busca=" + title.replace(" ", "%20")).body();
        assertThat(found.size()).isEqualTo(1);
        assertThat(found.get(0).path("origem").asString("")).isEqualTo("USADO");
        assertThat(found.get(0).path("tipo").asString("")).isEqualTo("VALOR");
        assertThat(found.get(0).path("instrucao").asString("")).contains("Passo 1");
    }

    @Test
    void anotherOfficeNeverSeesOrDeletesTheItemsOfThisOne() {
        Office a = TestOffices.newOffice(port);
        Office b = TestOffices.newOffice(port);
        String title = "Segredo do A " + UUID.randomUUID().toString().substring(0, 8);
        ApiClient.Response saved = a.api().post("/api/modelos/itens-base/proprios", item(title, "TEXTO"));
        a.api().post("/api/modelos", Map.of("nome", "Modelo A", "categoria", "OUTRO", "prazoPadraoDias", 5, "itens", List.of(item(title + " usado", "TEXTO"))));

        assertThat(b.api().get("/api/modelos/itens-base?busca=segredo").raw()).doesNotContain(title);
        assertThat(b.api().delete("/api/modelos/itens-base/proprios/" + saved.text("id")).status()).isEqualTo(404);
        assertThat(a.api().get("/api/modelos/itens-base?busca=segredo").raw()).contains(title);
        assertThat(new ApiClient(port).get("/api/modelos/itens-base").status()).isEqualTo(401);
    }

    @Test
    void theBaseCatalogIsReadOnlyForTheApplicationRoles() throws SQLException {
        for (String role : List.of("temandei_app", "temandei_system")) {
            String password = role.equals("temandei_app") ? APP_PASSWORD : SYSTEM_PASSWORD;
            try (Connection db = connectAs(role, password); Statement s = db.createStatement()) {
                assertThat(s.executeQuery("select count(*) from item_base").next()).isTrue();
                assertThatThrownBy(() -> s.executeUpdate("update item_base set titulo = 'x'")).as(role).hasMessageContaining("permission denied");
                assertThatThrownBy(() -> s.executeUpdate("delete from item_base")).as(role).hasMessageContaining("permission denied");
            }
        }
    }
}
