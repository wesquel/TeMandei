package br.com.temandei.requests.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import tools.jackson.databind.JsonNode;

import org.junit.jupiter.api.Test;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

/** Semana 9: a previa das datas dos lembretes usa o mesmo planejador da criacao de verdade, sem gravar nada. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ReminderPreviewIntegrationTest extends PostgresTestBase {

    @LocalServerPort
    int port;

    private static Map<String, Object> step(String ref, int days, boolean alert) {
        return Map.of("ref", ref, "dias", days, "alertaContador", alert);
    }

    private static final List<Map<String, Object>> DEFAULT_SEQUENCE = List.of(step("INICIO", 0, false), step("INICIO", 2, false),
            step("PRAZO", -1, false), step("PRAZO", 0, false), step("PRAZO", 1, false), step("PRAZO", 3, true));

    @Test
    void theDefaultSequenceCreatedOnAMondayLandsOnTheSameDatesTheRealPlannerUses() {
        Office o = TestOffices.newOffice(port);
        ApiClient.Response response = o.api().post("/api/lembretes/previa", Map.of("prazoDias", 7, "sequencia", DEFAULT_SEQUENCE, "criadaEm", "2026-10-19"));
        assertThat(response.status()).as(response.raw()).isEqualTo(200);
        assertThat(response.text("prazo")).isEqualTo("2026-10-26");
        assertThat(response.body().path("janelaInicio").asInt()).isEqualTo(8);
        assertThat(response.body().path("janelaFim").asInt()).isEqualTo(20);

        List<String> days = response.body().path("passos").valueStream().map(p -> p.path("data").asString("")).toList();
        // segunda 19, quarta 21, a vespera (domingo 25) recua para a sexta 23, segunda 26, terca 27 e quinta 29
        assertThat(days).containsExactly("2026-10-19", "2026-10-21", "2026-10-23", "2026-10-26", "2026-10-27", "2026-10-29");
        JsonNode eve = response.body().path("passos").get(2);
        assertThat(eve.path("ajuste").asString("")).isEqualTo("DIA_UTIL_ANTERIOR");
        assertThat(response.body().path("passos").get(0).path("ajuste").asString("")).isEqualTo("NENHUM");
        assertThat(response.body().path("passos").get(5).path("alertaContador").asBoolean()).isTrue();
        assertThat(response.body().path("passos").get(1).path("hora").asInt()).as("o envio das 9h").isEqualTo(9);
    }

    @Test
    void aWeekendCreationMovesTheFirstReminderToMondayAndTwoStepsOnTheSameDayCountOnce() {
        Office o = TestOffices.newOffice(port);
        JsonNode steps = o.api().post("/api/lembretes/previa", Map.of("prazoDias", 10,
                "sequencia", List.of(step("INICIO", 0, false), step("INICIO", 1, false), step("PRAZO", 0, false)), "criadaEm", "2026-10-24"))
                .body().path("passos");
        assertThat(steps.get(0).path("data").asString("")).isEqualTo("2026-10-26");
        assertThat(steps.get(0).path("ajuste").asString("")).isEqualTo("DIA_UTIL_SEGUINTE");
        // sabado + 1 = domingo, que tambem vira segunda: o segundo passo cai no mesmo dia e e pulado (no maximo um por dia)
        assertThat(steps.get(1).path("pulado").asString("")).isEqualTo("MESMO_DIA");
        assertThat(steps.get(2).path("pulado").isNull() || steps.get(2).path("pulado").isMissingNode()).isTrue();
    }

    @Test
    void theOfficesOwnWindowAndTheDefaultDateAreUsed() {
        Office o = TestOffices.newOffice(port);
        assertThat(o.api().put("/api/escritorio", Map.of("nome", "Teste", "fuso", "America/Sao_Paulo", "diasRetencao", 90,
                "lembreteInicio", 11, "lembreteFim", 16)).status()).isEqualTo(200);
        ApiClient.Response response = o.api().post("/api/lembretes/previa", Map.of("prazoDias", 5, "sequencia", List.of(step("INICIO", 1, false))));
        assertThat(response.body().path("janelaInicio").asInt()).isEqualTo(11);
        assertThat(response.body().path("passos").get(0).path("hora").asInt()).as("9h cabe ajustada para dentro da janela").isEqualTo(11);
        assertThat(response.text("criadaEm")).as("sem data, vale hoje").isNotBlank();
    }

    @Test
    void invalidInputIsRefusedAndTheRouteNeedsLogin() {
        Office o = TestOffices.newOffice(port);
        assertThat(o.api().post("/api/lembretes/previa", Map.of("prazoDias", 0, "sequencia", DEFAULT_SEQUENCE)).status()).isEqualTo(400);
        assertThat(o.api().post("/api/lembretes/previa", Map.of("prazoDias", 5, "sequencia", List.of(step("DEPOIS", 0, false)))).status()).isEqualTo(400);
        assertThat(o.api().post("/api/lembretes/previa", Map.of("prazoDias", 5, "sequencia", List.of(step("PRAZO", -99, false)))).status()).isEqualTo(400);
        assertThat(new ApiClient(port).post("/api/lembretes/previa", Map.of("prazoDias", 5, "sequencia", List.of())).status()).isEqualTo(401);
        assertThat(o.api().post("/api/lembretes/previa", Map.of("prazoDias", 5, "sequencia", List.of())).status())
                .as("sem lembretes e valido: a previa vem vazia").isEqualTo(200);
    }
}
