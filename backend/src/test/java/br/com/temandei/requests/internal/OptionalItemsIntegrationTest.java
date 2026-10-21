package br.com.temandei.requests.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.notifications.EmailSender.EmailMessage;
import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.RecordingEmailConfig;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import tools.jackson.databind.JsonNode;

import org.junit.jupiter.api.Test;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;

/**
 * Opcionais: escolher quais entram ao criar, solicitar depois o que ficou de fora, tornar um pendente obrigatorio e avisar o
 * cliente por e-mail (so o item, so o que falta, com ou sem link).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(RecordingEmailConfig.class)
class OptionalItemsIntegrationTest extends PostgresTestBase {

    @LocalServerPort
    int port;

    /** O pedido criado: o escritorio, o modelo (com os ids dos itens), o link do cliente e a solicitacao. */
    private record Created(Office office, JsonNode template, String requestId, String token, String link, String email) {
        String templateItemId(String title) {
            return template.path("itens").valueStream().filter(i -> i.path("titulo").asString("").equals(title))
                    .findFirst().orElseThrow().path("id").asString("");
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

    private JsonNode createTemplate(Office o, List<Map<String, Object>> items) {
        ApiClient.Response created = o.api().post("/api/modelos", Map.of("nome", "Modelo " + UUID.randomUUID(),
                "categoria", "OUTRO", "prazoPadraoDias", 7, "itens", items));
        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        return created.body();
    }

    private String createClient(Office o, String email, Map<String, Object> extraContact) {
        Map<String, Object> contact = new LinkedHashMap<>(Map.of("nome", "Sr. João"));
        if (email != null) {
            contact.put("email", email);
        }
        contact.putAll(extraContact);
        ApiClient.Response created = o.api().post("/api/clientes", Map.of("nome", "Padaria " + UUID.randomUUID(),
                "etiquetas", List.of(), "contatos", List.of(contact)));
        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        return created.text("id");
    }

    /** {@code included} nulo = todos os opcionais (comportamento antigo); lista = so esses. */
    private Created create(List<Map<String, Object>> items, List<String> includedTitles) {
        Office o = TestOffices.newOffice(port);
        JsonNode template = createTemplate(o, items);
        String email = "cliente-" + UUID.randomUUID() + "@teste.com";
        return createFor(o, template, createClient(o, email, Map.of()), email, includedTitles);
    }

    private Created createFor(Office o, JsonNode template, String clientId, String email, List<String> includedTitles) {
        Map<String, Object> body = new LinkedHashMap<>(Map.of("clienteId", clientId, "modeloId", template.path("id").asString("")));
        if (includedTitles != null) {
            body.put("opcionaisIncluidos", includedTitles.stream().map(t -> template.path("itens").valueStream()
                    .filter(i -> i.path("titulo").asString("").equals(t)).findFirst().orElseThrow().path("id").asString("")).toList());
        }
        ApiClient.Response created = o.api().post("/api/solicitacoes", body);
        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        String link = created.text("link");
        return new Created(o, template, created.body().path("solicitacao").path("id").asString(""),
                link.substring(link.lastIndexOf('/') + 1), link, email);
    }

    private JsonNode officeView(Created c) {
        ApiClient.Response response = c.office().api().get("/api/solicitacoes/" + c.requestId());
        assertThat(response.status()).as(response.raw()).isEqualTo(200);
        return response.body();
    }

    private ApiClient.Response publicView(Created c) {
        return new ApiClient(port).get("/api/public/r/" + c.token());
    }

    private static String itemId(JsonNode view, String title) {
        return view.path("itens").valueStream().filter(i -> i.path("titulo").asString("").equals(title)).findFirst()
                .orElseThrow().path("id").asString("");
    }

    private static List<String> titles(JsonNode items) {
        List<String> titles = new ArrayList<>();
        items.forEach(i -> titles.add(i.path("titulo").asString("")));
        return titles;
    }

    private ApiClient.Response answer(Created c, String itemId, String text) {
        return new ApiClient(port).put("/api/public/r/" + c.token() + "/itens/" + itemId + "/resposta", Map.of("texto", text));
    }

    private ApiClient.Response post(Created c, String path, Object body) {
        return c.office().api().post("/api/solicitacoes/" + c.requestId() + path, body);
    }

    private static final List<Map<String, Object>> TWO_OPTIONALS = List.of(item("Regime", "TEXTO", true),
            item("Opcional A", "TEXTO", false), item("Opcional B", "TEXTO", false));

    // ------------------------------------------------------------------ escolher os opcionais ao criar

    @Test
    void onlyTheChosenOptionalsAreAskedAndTheRestStayAvailableToTheOffice() {
        Created c = create(TWO_OPTIONALS, List.of("Opcional A"));

        JsonNode office = officeView(c);
        assertThat(titles(office.path("itens"))).as("o escritório vê tudo").containsExactly("Regime", "Opcional A", "Opcional B");
        assertThat(office.path("itens").valueStream().map(i -> i.path("solicitado").asBoolean()).toList())
                .containsExactly(true, true, false);
        assertThat(office.path("progresso").path("itensTotal").asInt()).as("o que não foi pedido não entra no andamento").isEqualTo(2);
        assertThat(office.path("eventos").get(0).path("detalhes").path("opcionaisDisponiveis").asInt()).isEqualTo(1);

        ApiClient.Response client = publicView(c);
        assertThat(titles(client.body().path("itens"))).as("o cliente só vê o que foi pedido").containsExactly("Regime", "Opcional A");
        assertThat(client.body().path("progresso").path("itensTotal").asInt()).isEqualTo(2);
        assertThat(answer(c, itemId(office, "Opcional B"), "tentando").status()).as("nem responder ao que não foi pedido").isEqualTo(404);
    }

    @Test
    void omittingTheChoiceAsksEveryOptionalAndAnEmptyChoiceAsksNone() {
        Created all = create(TWO_OPTIONALS, null);
        assertThat(titles(publicView(all).body().path("itens"))).containsExactly("Regime", "Opcional A", "Opcional B");

        Created none = create(TWO_OPTIONALS, List.of());
        assertThat(titles(publicView(none).body().path("itens"))).containsExactly("Regime");
        assertThat(officeView(none).path("itens").size()).isEqualTo(3);
    }

    @Test
    void invalidChoicesAreRefused() {
        Office o = TestOffices.newOffice(port);
        JsonNode template = createTemplate(o, TWO_OPTIONALS);
        String clientId = createClient(o, "x-" + UUID.randomUUID() + "@teste.com", Map.of());
        String requiredId = template.path("itens").get(0).path("id").asString("");

        for (String bad : List.of(requiredId, UUID.randomUUID().toString())) {
            ApiClient.Response refused = o.api().post("/api/solicitacoes", Map.of("clienteId", clientId,
                    "modeloId", template.path("id").asString(""), "opcionaisIncluidos", List.of(bad)));
            assertThat(refused.status()).isEqualTo(400);
            assertThat(refused.text("code")).isEqualTo("ITEM_INVALIDO");
        }

        JsonNode onlyOptionals = createTemplate(o, List.of(item("Só opcional", "TEXTO", false)));
        ApiClient.Response empty = o.api().post("/api/solicitacoes", Map.of("clienteId", clientId,
                "modeloId", onlyOptionals.path("id").asString(""), "opcionaisIncluidos", List.of()));
        assertThat(empty.status()).isEqualTo(400);
        assertThat(empty.text("code")).isEqualTo("SOLICITACAO_VAZIA");
    }

    // ------------------------------------------------------------------ solicitar depois

    @Test
    void requestingALeftOutOptionalMakesItVisibleToTheClient() {
        Created c = create(TWO_OPTIONALS, List.of());
        String itemId = itemId(officeView(c), "Opcional B");

        ApiClient.Response requested = post(c, "/itens/" + itemId + "/solicitar", null);

        assertThat(requested.status()).as(requested.raw()).isEqualTo(200);
        assertThat(requested.body().path("itens").get(2).path("solicitado").asBoolean()).isTrue();
        assertThat(requested.body().path("progresso").path("itensTotal").asInt()).isEqualTo(2);
        assertThat(titles(publicView(c).body().path("itens"))).containsExactly("Regime", "Opcional B");
        assertThat(answer(c, itemId, "agora sim").status()).isEqualTo(200);
        assertThat(requested.body().path("eventos").valueStream().map(e -> e.path("tipo").asString("")))
                .contains("ITEM_SOLICITADO");

        ApiClient.Response again = post(c, "/itens/" + itemId + "/solicitar", null);
        assertThat(again.status()).isEqualTo(409);
        assertThat(again.text("code")).isEqualTo("ITEM_JA_SOLICITADO");
    }

    @Test
    void anotherOfficeCannotRequestMakeRequiredOrNotify() {
        Created c = create(TWO_OPTIONALS, List.of());
        String itemId = itemId(officeView(c), "Opcional A");
        Office intruder = TestOffices.newOffice(port);
        String base = "/api/solicitacoes/" + c.requestId();

        assertThat(intruder.api().post(base + "/itens/" + itemId + "/solicitar", null).status()).isEqualTo(404);
        assertThat(intruder.api().post(base + "/itens/" + itemId + "/obrigatorio", null).status()).isEqualTo(404);
        assertThat(intruder.api().post(base + "/avisos", Map.of()).status()).isEqualTo(404);
        assertThat(new ApiClient(port).post(base + "/avisos", Map.of()).status()).isIn(401, 403);
    }

    // ------------------------------------------------------------------ tornar obrigatorio

    @Test
    void makingAPendingOptionalRequiredReopensACompleteRequestUntilTheClientAnswers() {
        Created c = create(List.of(item("Regime", "TEXTO", true), item("Opcional A", "TEXTO", false)), null);
        JsonNode view = officeView(c);
        String regime = itemId(view, "Regime");
        String optional = itemId(view, "Opcional A");
        assertThat(answer(c, regime, "Simples").status()).isEqualTo(200);
        assertThat(officeView(c).path("status").asString("")).isEqualTo("COMPLETA");

        ApiClient.Response required = post(c, "/itens/" + optional + "/obrigatorio", null);

        assertThat(required.status()).as(required.raw()).isEqualTo(200);
        assertThat(required.body().path("itens").get(1).path("obrigatorio").asBoolean()).isTrue();
        assertThat(required.body().path("status").asString("")).as("voltou a faltar algo").isEqualTo("PARCIAL");
        assertThat(required.body().path("progresso").path("obrigatoriosTotal").asInt()).isEqualTo(2);
        assertThat(required.body().path("eventos").valueStream().map(e -> e.path("tipo").asString("")))
                .contains("ITEM_TORNADO_OBRIGATORIO");

        assertThat(answer(c, optional, "pronto").status()).isEqualTo(200);
        assertThat(officeView(c).path("status").asString("")).isEqualTo("COMPLETA");
    }

    @Test
    void onlyAPendingRequestedOptionalCanBecomeRequired() {
        Created c = create(List.of(item("Regime", "TEXTO", true), item("Opcional A", "TEXTO", false),
                item("Opcional B", "TEXTO", false)), List.of("Opcional A"));
        JsonNode view = officeView(c);

        ApiClient.Response alreadyRequired = post(c, "/itens/" + itemId(view, "Regime") + "/obrigatorio", null);
        assertThat(alreadyRequired.text("code")).isEqualTo("ITEM_JA_OBRIGATORIO");

        ApiClient.Response notRequested = post(c, "/itens/" + itemId(view, "Opcional B") + "/obrigatorio", null);
        assertThat(notRequested.status()).isEqualTo(409);
        assertThat(notRequested.text("code")).isEqualTo("ITEM_NAO_SOLICITADO");

        assertThat(answer(c, itemId(view, "Opcional A"), "já respondi").status()).isEqualTo(200);
        ApiClient.Response answered = post(c, "/itens/" + itemId(view, "Opcional A") + "/obrigatorio", null);
        assertThat(answered.status()).isEqualTo(409);
        assertThat(answered.text("code")).isEqualTo("ITEM_JA_RESPONDIDO");
    }

    // ------------------------------------------------------------------ avisar o cliente

    @Test
    void anItemNoticeGoesByEmailWithOnlyThatItemAndTheSameLinkTheClientAlreadyHas() {
        Created c = create(TWO_OPTIONALS, null);
        String optional = itemId(officeView(c), "Opcional A");

        ApiClient.Response sent = post(c, "/avisos", Map.of("itemId", optional));

        assertThat(sent.status()).as(sent.raw()).isEqualTo(200);
        assertThat(sent.body().path("link").isNull() || sent.body().path("link").isMissingNode()).as("sem link novo, nada a mostrar").isTrue();
        EmailMessage email = RecordingEmailConfig.lastTo(c.email());
        assertThat(email).isNotNull();
        assertThat(email.subject()).contains("Opcional A");
        assertThat(email.textBody()).contains("Olá, Sr. João!").contains("Opcional A (opcional)").doesNotContain("Opcional B")
                .doesNotContain("Regime").contains("mesmo link").doesNotContain("/r/");
        JsonNode event = officeView(c).path("eventos").valueStream()
                .filter(e -> e.path("tipo").asString("").equals("AVISO_ENVIADO")).findFirst().orElseThrow();
        assertThat(event.path("ator").asString("")).startsWith("USUARIO:");
        assertThat(event.path("detalhes").path("canal").asString("")).isEqualTo("EMAIL");
        assertThat(event.path("detalhes").path("titulo").asString("")).isEqualTo("Opcional A");

        ApiClient.Response again = post(c, "/avisos", Map.of("itemId", optional));
        assertThat(again.status()).isEqualTo(409);
        assertThat(again.text("code")).as("sem repetir o aviso a cada clique").isEqualTo("AVISO_RECENTE");
        assertThat(post(c, "/avisos", Map.of("itemId", itemId(officeView(c), "Opcional B"))).status())
                .as("outro item pode ser avisado em seguida").isEqualTo(200);
        assertThat(post(c, "/avisos", Map.of()).status()).as("e o aviso de tudo é outro alvo").isEqualTo(200);
        assertThat(post(c, "/avisos", Map.of()).text("code")).isEqualTo("AVISO_RECENTE");
    }

    @Test
    void aNoticeWithoutAnItemListsEverythingThatIsWaitingForTheClient() {
        Created c = create(TWO_OPTIONALS, List.of("Opcional A"));
        assertThat(answer(c, itemId(officeView(c), "Regime"), "Simples").status()).isEqualTo(200);

        ApiClient.Response sent = post(c, "/avisos", Map.of());

        assertThat(sent.status()).as(sent.raw()).isEqualTo(200);
        EmailMessage email = RecordingEmailConfig.lastTo(c.email());
        assertThat(email.textBody()).contains("Opcional A (opcional)").doesNotContain("Regime").doesNotContain("Opcional B");
    }

    @Test
    void theNoticeCanCarryTheCurrentLinkOrANewOneButNeverAnArbitraryAddress() {
        // link atual: confere com o hash guardado e vai no e-mail sem trocar nada
        Created current = create(TWO_OPTIONALS, null);
        ApiClient.Response forged = post(current, "/avisos", Map.of("link", "https://golpe.example/r/" + "x".repeat(43)));
        assertThat(forged.status()).isEqualTo(400);
        assertThat(forged.text("code")).isEqualTo("LINK_INVALIDO");
        assertThat(post(current, "/avisos", Map.of("link", current.link())).status()).isEqualTo(200);
        assertThat(RecordingEmailConfig.lastTo(current.email()).textBody()).contains(current.link());
        assertThat(publicView(current).status()).as("o link atual continua valendo").isEqualTo(200);

        // link novo: invalida o anterior e vai no e-mail
        Created fresh = create(TWO_OPTIONALS, null);
        ApiClient.Response sent = post(fresh, "/avisos", Map.of("novoLink", true));
        assertThat(sent.status()).as(sent.raw()).isEqualTo(200);
        String newLink = sent.text("link");
        assertThat(newLink).startsWith("http://localhost:4201/r/").isNotEqualTo(fresh.link());
        assertThat(RecordingEmailConfig.lastTo(fresh.email()).textBody()).contains(newLink);
        assertThat(publicView(fresh).status()).as("o link antigo parou de funcionar").isIn(404, 410);
        assertThat(new ApiClient(port).get("/api/public/r/" + newLink.substring(newLink.lastIndexOf('/') + 1)).status()).isEqualTo(200);
    }

    @Test
    void noticesRespectTheContactAndWhatIsActuallyPending() {
        Office o = TestOffices.newOffice(port);
        JsonNode template = createTemplate(o, TWO_OPTIONALS);

        String optedOutEmail = "recusou-" + UUID.randomUUID() + "@teste.com";
        Created optedOut = createFor(o, template, createClient(o, optedOutEmail, Map.of("recusouMensagens", true)), optedOutEmail, null);
        ApiClient.Response refused = post(optedOut, "/avisos", Map.of());
        assertThat(refused.status()).isEqualTo(409);
        assertThat(refused.text("code")).isEqualTo("CONTATO_RECUSOU");
        assertThat(RecordingEmailConfig.lastTo(optedOutEmail)).as("nada foi enviado").isNull();

        Created noEmail = createFor(o, template, createClient(o, null, Map.of("telefone", "(11) 91234-5678")), "-", null);
        ApiClient.Response none = post(noEmail, "/avisos", Map.of());
        assertThat(none.status()).isEqualTo(409);
        assertThat(none.text("code")).isEqualTo("CONTATO_SEM_EMAIL");

        Created c = create(TWO_OPTIONALS, null);
        JsonNode view = officeView(c);
        assertThat(answer(c, itemId(view, "Regime"), "x").status()).isEqualTo(200);
        assertThat(answer(c, itemId(view, "Opcional A"), "x").status()).isEqualTo(200);
        ApiClient.Response answered = post(c, "/avisos", Map.of("itemId", itemId(view, "Opcional A")));
        assertThat(answered.text("code")).isEqualTo("ITEM_NAO_PENDENTE");
        assertThat(answer(c, itemId(view, "Opcional B"), "x").status()).isEqualTo(200);
        assertThat(post(c, "/avisos", Map.of()).text("code")).isEqualTo("NADA_PENDENTE");
    }

    @Test
    void aCorrectionNoticeCarriesTheReason() {
        Created c = create(TWO_OPTIONALS, null);
        JsonNode view = officeView(c);
        String optional = itemId(view, "Opcional A");
        assertThat(answer(c, optional, "curto").status()).isEqualTo(200);
        assertThat(post(c, "/itens/" + optional + "/corrigir", Map.of("motivo", "Conte um pouco mais")).status()).isEqualTo(200);

        assertThat(post(c, "/avisos", Map.of("itemId", optional)).status()).isEqualTo(200);

        EmailMessage email = RecordingEmailConfig.lastTo(c.email());
        assertThat(email.subject()).contains("precisa corrigir");
        assertThat(email.textBody()).contains("precisa de correção: Conte um pouco mais");
    }
}
