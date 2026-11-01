package br.com.temandei.shared.tenant;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.TestFiles;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/**
 * Acesso cruzado: o escritorio B (logado, administrador) tenta ler, alterar e apagar tudo o que e do escritorio A, rota por
 * rota. Em toda rota que recebe o identificador de um recurso a resposta tem que ser 404 (nunca 403, que confirmaria a existencia)
 * e o recurso de A tem que continuar intacto. Um teste de cobertura garante que NENHUMA rota nova passa sem entrar aqui ou numa
 * lista de excecoes justificada.
 * <p>
 * A mesma suite roda duas vezes: normal e com o filtro de escritorio do codigo desligado ({@link NoCodeTenantFilter}), para provar
 * que o RLS do banco sozinho segura o isolamento.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
abstract class CrossAccessSuite extends PostgresTestBase {

    @LocalServerPort
    int port;
    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    RequestMappingHandlerMapping mappings;

    private Fixture fixture;

    // ------------------------------------------------------------------------------------------ montagem

    record Fixture(Office a, ApiClient colabA, Office b, String sentinel, String clientId, String contactId, String templateId,
                   String requestId, String token, String fileItemId, String textItemId, String fileId, String recurrenceId,
                   String inviteId, String bTemplateId, String bClientId, String bToken, String bItemId, String bFileId,
                   String aEmail, String colabId, String sessionHandle, String ownItemId) {
    }

    record Probe(String method, String pattern, String path, Object body) {
        String key() {
            return method + " " + pattern;
        }
    }

    private static Map<String, Object> item(String titulo, String tipo) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("titulo", titulo);
        item.put("instrucao", "Instrução de " + titulo);
        item.put("tipo", tipo);
        item.put("obrigatorio", true);
        return item;
    }

    private static Map<String, Object> template(String name, List<Map<String, Object>> items) {
        return Map.of("nome", name, "categoria", "OUTRO", "prazoPadraoDias", 7, "itens", items);
    }

    private String uploadAndConclude(String token, String itemId) {
        ApiClient visitor = new ApiClient(port);
        byte[] content = TestFiles.pdf("sigiloso-" + UUID.randomUUID());
        ApiClient.Response started = visitor.post("/api/public/r/" + token + "/itens/" + itemId + "/envios",
                Map.of("nome", "extrato.pdf", "tamanho", content.length));
        assertThat(started.status()).as(started.raw()).isEqualTo(201);
        String fileId = started.body().path("arquivoId").asString("");
        ApiClient.Response put = visitor.putBytes(started.body().path("upload").path("url").asString(""), content,
                started.body().path("upload").path("cabecalhos").path("Content-Type").asString(""));
        assertThat(put.status()).as(put.raw()).isIn(200, 201, 204);
        ApiClient.Response done = visitor.post("/api/public/r/" + token + "/itens/" + itemId + "/envios/" + fileId + "/concluir", null);
        assertThat(done.status()).as(done.raw()).isEqualTo(200);
        return fileId;
    }

    private Fixture fixture() {
        if (fixture != null) {
            return fixture;
        }
        String sentinel = "SENTINELA" + UUID.randomUUID().toString().substring(0, 8);
        Office a = TestOffices.newOffice(port);
        ApiClient.Response client = a.api().post("/api/clientes", Map.of("nome", "Cliente " + sentinel,
                "etiquetas", List.of("tag" + sentinel), "contatos", List.of(Map.of("nome", "Contato " + sentinel,
                        "email", "contato-" + sentinel + "@cliente.com"))));
        assertThat(client.status()).as(client.raw()).isEqualTo(201);
        String clientId = client.text("id");
        String contactId = client.body().path("contatos").get(0).path("id").asString("");
        ApiClient.Response template = a.api().post("/api/modelos",
                template("Modelo " + sentinel, List.of(item("Extrato", "ARQUIVO"), item("Regime", "TEXTO"))));
        assertThat(template.status()).as(template.raw()).isEqualTo(201);
        String templateId = template.text("id");
        ApiClient.Response request = a.api().post("/api/solicitacoes", Map.of("clienteId", clientId, "modeloId", templateId));
        assertThat(request.status()).as(request.raw()).isEqualTo(201);
        String link = request.text("link");
        String token = link.substring(link.lastIndexOf('/') + 1);
        var items = request.body().path("solicitacao").path("itens");
        String fileItem = items.get(0).path("id").asString("");
        String textItem = items.get(1).path("id").asString("");
        String fileId = uploadAndConclude(token, fileItem);

        ApiClient.Response recurrence = a.api().post("/api/recorrencias", Map.of("nome", "Recorrência " + sentinel,
                "modeloId", templateId, "diaDoMes", 5, "prazoDias", 7, "ativa", false));
        assertThat(recurrence.status()).as(recurrence.raw()).isEqualTo(201);
        // O plano Essencial so tem 2 usuarios; o teste convida dois (um pendente e um colaborador).
        assertThat(a.api().post("/api/assinatura/plano", Map.of("plano", "PROFISSIONAL")).status()).isEqualTo(200);
        ApiClient.Response invite = a.api().post("/api/usuarios/convites",
                Map.of("email", "convidado-" + sentinel + "@teste.com", "papel", "COLAB"));
        assertThat(invite.status()).as(invite.raw()).isEqualTo(201);

        // Um colaborador do escritorio A, para provar os papeis.
        String colabEmail = "colab-" + sentinel + "@teste.com";
        ApiClient.Response colabInvite = a.api().post("/api/usuarios/convites", Map.of("email", colabEmail, "papel", "COLAB"));
        String colabToken = colabInvite.text("link").substring(colabInvite.text("link").lastIndexOf('/') + 1);
        ApiClient colab = new ApiClient(port);
        ApiClient.Response accepted = colab.post("/api/convites/" + colabToken + "/aceitar",
                Map.of("nome", "Caio Colab", "senha", TestOffices.PASSWORD));
        assertThat(accepted.status()).as(accepted.raw()).isEqualTo(201);

        Office b = TestOffices.newOffice(port);
        ApiClient.Response bClient = b.api().post("/api/clientes", Map.of("nome", "Cliente do B", "etiquetas", List.of(),
                "contatos", List.of(Map.of("nome", "Contato B", "email", "b@cliente.com"))));
        String bClientId = bClient.text("id");
        ApiClient.Response bTemplate = b.api().post("/api/modelos",
                template("Modelo do B", List.of(item("Extrato do B", "ARQUIVO"), item("Regime do B", "TEXTO"))));
        String bTemplateId = bTemplate.text("id");
        ApiClient.Response bRequest = b.api().post("/api/solicitacoes", Map.of("clienteId", bClientId, "modeloId", bTemplateId));
        assertThat(bRequest.status()).as(bRequest.raw()).isEqualTo(201);
        String bLink = bRequest.text("link");
        String bToken = bLink.substring(bLink.lastIndexOf('/') + 1);
        String bItem = bRequest.body().path("solicitacao").path("itens").get(0).path("id").asString("");
        String bFile = uploadAndConclude(bToken, bItem);

        String colabId = a.api().get("/api/usuarios").body().path("usuarios").valueStream()
                .filter(u -> u.path("email").asString("").equalsIgnoreCase(colabEmail)).findFirst().orElseThrow().path("id").asString("");
        String sessionHandle = a.api().get("/api/auth/sessoes").body().get(0).path("id").asString("");
        ApiClient.Response ownItem = a.api().post("/api/modelos/itens-base/proprios", Map.of("titulo", "Item guardado " + sentinel,
                "tipo", "TEXTO", "instrucao", "Passo"));
        assertThat(ownItem.status()).as(ownItem.raw()).isEqualTo(201);

        fixture = new Fixture(a, colab, b, sentinel, clientId, contactId, templateId,
                request.body().path("solicitacao").path("id").asString(""), token, fileItem, textItem, fileId,
                recurrence.text("id"), invite.text("id"), bTemplateId, bClientId, bToken, bItem, bFile,
                a.email(), colabId, sessionHandle, ownItem.text("id"));
        return fixture;
    }

    /** Todas as rotas privadas (de escritorio) que carregam o identificador de um recurso de A. */
    private List<Probe> probes(Fixture f) {
        List<Probe> list = new ArrayList<>();
        String c = "/api/clientes/" + f.clientId();
        String s = "/api/solicitacoes/" + f.requestId();
        String m = "/api/modelos/" + f.templateId();
        Map<String, Object> newContact = Map.of("nome", "Invasor", "email", "invasor@teste.com");
        Map<String, Object> modelBody = template("Invadido", List.of(item("X", "TEXTO")));

        list.add(new Probe("GET", "/api/clientes/{id}", c, null));
        list.add(new Probe("PUT", "/api/clientes/{id}", c, Map.of("nome", "Invadido", "etiquetas", List.of())));
        list.add(new Probe("POST", "/api/clientes/{id}/arquivar", c + "/arquivar", null));
        list.add(new Probe("POST", "/api/clientes/{id}/restaurar", c + "/restaurar", null));
        list.add(new Probe("POST", "/api/clientes/{id}/contatos", c + "/contatos", newContact));
        list.add(new Probe("PUT", "/api/clientes/{id}/contatos/{contactId}", c + "/contatos/" + f.contactId(), newContact));
        list.add(new Probe("DELETE", "/api/clientes/{id}/contatos/{contactId}", c + "/contatos/" + f.contactId(), null));

        list.add(new Probe("GET", "/api/modelos/{id}", m, null));
        list.add(new Probe("PUT", "/api/modelos/{id}", m, modelBody));
        list.add(new Probe("POST", "/api/modelos/{id}/duplicar", m + "/duplicar", null));
        list.add(new Probe("POST", "/api/modelos/{id}/arquivar", m + "/arquivar", null));
        list.add(new Probe("POST", "/api/modelos/{id}/restaurar", m + "/restaurar", null));

        list.add(new Probe("PUT", "/api/recorrencias/{id}", "/api/recorrencias/" + f.recurrenceId(),
                Map.of("nome", "Invadida", "modeloId", f.bTemplateId(), "diaDoMes", 9, "prazoDias", 5, "ativa", true)));
        list.add(new Probe("DELETE", "/api/recorrencias/{id}", "/api/recorrencias/" + f.recurrenceId(), null));

        // Criar uma solicitacao com o cliente de A (e o modelo do proprio B) ou com o modelo de A (e o cliente do proprio B).
        list.add(new Probe("POST", "/api/solicitacoes", "/api/solicitacoes",
                Map.of("clienteId", f.clientId(), "modeloId", f.bTemplateId())));
        list.add(new Probe("GET", "/api/solicitacoes/{id}", s, null));
        list.add(new Probe("GET", "/api/solicitacoes/{id}/link", s + "/link", null));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/link/renovar", s + "/link/renovar", null));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/link/revogar", s + "/link/revogar", null));
        String itemPath = s + "/itens/" + f.fileItemId();
        list.add(new Probe("POST", "/api/solicitacoes/{id}/itens/{itemId}/aceitar", itemPath + "/aceitar", null));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/itens/{itemId}/corrigir", itemPath + "/corrigir", Map.of("motivo", "Foto cortada")));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/itens/{itemId}/reabrir", itemPath + "/reabrir", null));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/itens/{itemId}/solicitar", itemPath + "/solicitar", null));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/itens/{itemId}/obrigatorio", itemPath + "/obrigatorio", null));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/avisos", s + "/avisos", Map.of("novoLink", true)));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/lembretes/pausa", s + "/lembretes/pausa", Map.of("pausados", true)));
        list.add(new Probe("GET", "/api/solicitacoes/{id}/wa-link", s + "/wa-link", null));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/aceitar-todos", s + "/aceitar-todos", null));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/concluir", s + "/concluir", null));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/prazo", s + "/prazo", Map.of("prazo", "2099-01-01")));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/encerrar", s + "/encerrar", Map.of("motivo", "Sem retorno do cliente")));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/reabrir", s + "/reabrir", null));
        list.add(new Probe("GET", "/api/solicitacoes/{id}/zip", s + "/zip", null));
        list.add(new Probe("GET", "/api/solicitacoes/{id}/protocolo.pdf", s + "/protocolo.pdf", null));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/arquivos/{fileId}/baixar", s + "/arquivos/" + f.fileId() + "/baixar", null));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/arquivos/{fileId}/visualizar", s + "/arquivos/" + f.fileId() + "/visualizar", null));
        list.add(new Probe("POST", "/api/solicitacoes/{id}/visualizada", s + "/visualizada", null));

        list.add(new Probe("DELETE", "/api/usuarios/convites/{id}", "/api/usuarios/convites/" + f.inviteId(), null));
        list.add(new Probe("POST", "/api/usuarios/{id}/desativar", "/api/usuarios/" + f.colabId() + "/desativar", null));
        list.add(new Probe("POST", "/api/usuarios/{id}/reativar", "/api/usuarios/" + f.colabId() + "/reativar", null));
        list.add(new Probe("DELETE", "/api/modelos/itens-base/proprios/{id}", "/api/modelos/itens-base/proprios/" + f.ownItemId(), null));
        list.add(new Probe("DELETE", "/api/auth/sessoes/{id}", "/api/auth/sessoes/" + f.sessionHandle(), null));
        return list;
    }

    /**
     * Rotas privadas SEM identificador de recurso: devolvem so o que e do proprio escritorio (conferido por {@link #listings}) ou
     * agem sobre o proprio escritorio da sessao.
     */
    private static final Set<String> OWN_ONLY = Set.of(
            "GET /api/clientes", "GET /api/clientes/etiquetas", "POST /api/clientes", "POST /api/clientes/importacao/previa",
            "POST /api/clientes/importacao", "GET /api/modelos", "GET /api/modelos/biblioteca", "POST /api/modelos", "GET /api/modelos/itens-base",
            "POST /api/modelos/itens-base/proprios", "POST /api/lembretes/previa",
            "GET /api/recorrencias", "POST /api/recorrencias", "GET /api/solicitacoes", "GET /api/painel/hoje",
            "GET /api/usuarios", "POST /api/usuarios/convites", "GET /api/onboarding", "POST /api/auth/senha/alterar",
            "POST /api/auth/email/reenviar", "GET /api/conta/perfil", "PUT /api/conta/perfil", "POST /api/conta/email", "GET /api/auth/sessoes", "POST /api/auth/sessoes/encerrar-outras", "GET /api/escritorio", "PUT /api/escritorio",
            "GET /api/escritorio/logo", "POST /api/escritorio/logo", "DELETE /api/escritorio/logo",
            "POST /api/escritorio/cancelamento", "POST /api/escritorio/reativacao", "GET /api/conta/notificacoes",
            "PUT /api/conta/notificacoes", "GET /api/assinatura", "POST /api/assinatura/plano", "POST /api/assinatura/reativar",
            "PUT /api/assinatura/dados-de-cobranca", "POST /api/assinatura/assinar", "GET /api/assinatura/fatura",
            "POST /api/assinatura/atualizar", "GET /api/auth/me", "GET /api/auth/2fa/status",
            "POST /api/auth/2fa/setup", "POST /api/auth/2fa/confirm", "POST /api/auth/2fa/disable", "POST /api/auth/logout");

    /** Rotas publicas ou com credencial propria (nao usam a sessao do escritorio); cada uma tem o seu teste. */
    private static final Set<String> NOT_OFFICE_ROUTES = Set.of(
            "GET /api/auth/csrf", "GET /api/public/cadastro", "GET /api/public/planos", "POST /api/auth/register", "POST /api/auth/login", "POST /api/auth/2fa/verify",
            "POST /api/auth/senha/esqueci", "GET /api/auth/senha/redefinir/{token}", "POST /api/auth/senha/redefinir/{token}",
            "POST /api/auth/email/verificar/{token}", "POST /api/auth/email/trocar/{token}",
            "GET /api/convites/{token}", "POST /api/convites/{token}/aceitar",
            "GET /api/public/r/{token}", "GET /api/public/r/{token}/logo", "POST /api/public/r/{token}/itens/{itemId}/envios",
            "POST /api/public/r/{token}/itens/{itemId}/envios/{fileId}/concluir",
            "DELETE /api/public/r/{token}/itens/{itemId}/envios/{fileId}", "PUT /api/public/r/{token}/itens/{itemId}/resposta",
            "POST /api/public/r/{token}/itens/{itemId}/nao-se-aplica", "POST /api/public/lista-de-espera",
            "PUT /api/storage/object", "GET /api/storage/object", "POST /api/webhooks/email", "POST /api/webhooks/gateway",
            "GET /api/operador/resumo", "GET /api/operador/escritorios", "GET /api/operador/erros", "GET /api/operador/funil");

    // --------------------------------------------------------------------------------------------- testes

    @Test
    void everyApiRouteIsInTheCatalogueOrExplicitlyListed() {
        Set<String> known = new TreeSet<>();
        probes(fixture()).forEach(p -> known.add(p.key()));
        known.addAll(OWN_ONLY);
        known.addAll(NOT_OFFICE_ROUTES);

        Set<String> actual = new TreeSet<>();
        for (RequestMappingInfo info : mappings.getHandlerMethods().keySet()) {
            if (info.getPathPatternsCondition() == null) {
                continue;
            }
            for (String pattern : info.getPathPatternsCondition().getPatternValues()) {
                if (!pattern.startsWith("/api/")) {
                    continue;
                }
                for (RequestMethod method : info.getMethodsCondition().getMethods()) {
                    actual.add(method.name() + " " + pattern);
                }
            }
        }
        assertThat(actual).as("rotas novas precisam entrar no catalogo do acesso cruzado (probes) ou nas listas de excecao").isSubsetOf(known);
        assertThat(known).as("entradas do catalogo que nao existem mais").isSubsetOf(actual);
    }

    @Test
    void officeBGetsNotFoundOnEveryRouteThatNamesAResourceOfOfficeA() {
        Fixture f = fixture();
        List<String> wrong = new ArrayList<>();
        for (Probe p : probes(f)) {
            ApiClient.Response response = send(f.b().api(), p);
            if (response.status() != 404) {
                wrong.add(p.key() + " -> " + response.status() + " " + abbreviate(response.raw()));
            }
        }
        assertThat(wrong).as("rotas em que B nao recebeu 404").isEmpty();
    }

    @Test
    void officeAIsUntouchedAfterTheAttemptsAndStillAllowedEverywhere() {
        Fixture f = fixture();
        String before = snapshot(f);
        for (Probe p : probes(f)) {
            send(f.b().api(), p);
        }
        assertThat(snapshot(f)).as("o escritório A mudou depois das tentativas de B").isEqualTo(before);
        assertThat(f.a().api().get("/api/clientes/" + f.clientId()).status()).isEqualTo(200);
        assertThat(f.a().api().get("/api/solicitacoes/" + f.requestId()).status()).isEqualTo(200);
        assertThat(f.a().api().get("/api/recorrencias").raw()).contains(f.recurrenceId());
    }

    @Test
    void officeBGetsNotFoundForResourcesCombinedAcrossOffices() {
        Fixture f = fixture();
        ApiClient b = f.b().api();
        // modelo de A com cliente do proprio B
        assertThat(b.post("/api/solicitacoes", Map.of("clienteId", f.bClientId(), "modeloId", f.templateId())).status()).isEqualTo(404);
        // item e arquivo de A dentro de uma solicitacao do proprio B (identificadores trocados)
        ApiClient.Response own = b.get("/api/solicitacoes");
        assertThat(own.status()).isEqualTo(200);
        String bRequestId = firstId(own);
        assertThat(b.post("/api/solicitacoes/" + bRequestId + "/itens/" + f.fileItemId() + "/aceitar", null).status()).isEqualTo(404);
        assertThat(b.post("/api/solicitacoes/" + bRequestId + "/arquivos/" + f.fileId() + "/baixar", null).status()).isEqualTo(404);
        assertThat(b.post("/api/solicitacoes/" + bRequestId + "/arquivos/" + f.fileId() + "/visualizar", null).status()).isEqualTo(404);
        // contato de A num cliente do proprio B
        assertThat(b.put("/api/clientes/" + f.bClientId() + "/contatos/" + f.contactId(),
                Map.of("nome", "X", "email", "x@x.com")).status()).isEqualTo(404);
        assertThat(b.delete("/api/clientes/" + f.bClientId() + "/contatos/" + f.contactId()).status()).isEqualTo(404);
        // recorrencia propria de B apontando para o modelo de A
        assertThat(b.post("/api/recorrencias", Map.of("nome", "Cruzada", "modeloId", f.templateId(), "diaDoMes", 3, "prazoDias", 4,
                "ativa", false)).status()).isEqualTo(404);
        // e A continua intacto
        assertThat(f.a().api().get("/api/clientes/" + f.clientId()).body().path("contatos").size()).isEqualTo(1);
    }

    @Test
    void listingsOfOfficeBNeverContainAnythingFromOfficeA() {
        Fixture f = fixture();
        ApiClient b = f.b().api();
        List<String> paths = List.of("/api/clientes", "/api/clientes?busca=" + f.sentinel(), "/api/clientes?incluirArquivados=true",
                "/api/clientes/etiquetas", "/api/modelos", "/api/modelos?busca=" + f.sentinel(), "/api/recorrencias",
                "/api/solicitacoes", "/api/painel/hoje", "/api/usuarios", "/api/escritorio", "/api/assinatura",
                "/api/conta/notificacoes", "/api/auth/me");
        for (String path : paths) {
            ApiClient.Response response = b.get(path);
            assertThat(response.status()).as(path).isEqualTo(200);
            assertThat(response.raw()).as(path).doesNotContain(f.sentinel()).doesNotContain(f.aEmail())
                    .doesNotContain(f.a().officeName()).doesNotContain(f.clientId()).doesNotContain(f.requestId());
        }
        // e a lista de A mostra o que e dele (a prova de que o teste enxerga alguma coisa)
        assertThat(f.a().api().get("/api/clientes").raw()).contains(f.sentinel());
        assertThat(f.a().api().get("/api/solicitacoes").raw()).contains(f.requestId());
    }

    @Test
    void anonymousVisitorsGetUnauthorizedOnEveryPrivateRoute() {
        Fixture f = fixture();
        List<String> wrong = new ArrayList<>();
        for (Probe p : probes(f)) {
            ApiClient.Response response = send(new ApiClient(port), p);
            if (response.status() != 401) {
                wrong.add(p.key() + " -> " + response.status());
            }
        }
        for (String own : List.of("GET /api/clientes", "GET /api/modelos", "GET /api/recorrencias", "GET /api/solicitacoes",
                "GET /api/painel/hoje", "GET /api/usuarios", "GET /api/escritorio", "GET /api/assinatura",
                "GET /api/conta/notificacoes", "GET /api/auth/me", "GET /api/clientes/etiquetas", "GET /api/assinatura/fatura")) {
            ApiClient.Response response = new ApiClient(port).get(own.substring(4));
            if (response.status() != 401) {
                wrong.add(own + " -> " + response.status());
            }
        }
        assertThat(wrong).as("rotas privadas que responderam sem login").isEmpty();
    }

    @Test
    void collaboratorsAreKeptOutOfAdministratorRoutesButCanWorkOnTheirOwnOffice() {
        Fixture f = fixture();
        ApiClient colab = f.colabA();
        assertThat(colab.get("/api/usuarios").status()).isEqualTo(403);
        assertThat(colab.post("/api/usuarios/convites", Map.of("email", "x" + f.sentinel() + "@teste.com", "papel", "COLAB")).status()).isEqualTo(403);
        assertThat(colab.delete("/api/usuarios/convites/" + f.inviteId()).status()).isEqualTo(403);
        assertThat(colab.post("/api/usuarios/" + f.colabId() + "/desativar", null).status()).isEqualTo(403);
        assertThat(colab.post("/api/usuarios/" + f.colabId() + "/reativar", null).status()).isEqualTo(403);
        assertThat(colab.put("/api/escritorio", Map.of("nome", "Invadido", "fuso", "America/Sao_Paulo", "diasRetencao", 90,
                "lembreteInicio", 8, "lembreteFim", 18)).status()).isEqualTo(403);
        assertThat(colab.delete("/api/escritorio/logo").status()).isEqualTo(403);
        assertThat(colab.post("/api/escritorio/cancelamento", Map.of("senha", TestOffices.PASSWORD)).status()).isEqualTo(403);
        assertThat(colab.post("/api/escritorio/reativacao", null).status()).isEqualTo(403);
        assertThat(colab.post("/api/assinatura/plano", Map.of("plano", "PROFISSIONAL")).status()).isEqualTo(403);
        assertThat(colab.post("/api/assinatura/reativar", null).status()).isEqualTo(403);
        assertThat(colab.put("/api/assinatura/dados-de-cobranca", Map.of("documento", "11222333000181")).status()).isEqualTo(403);
        assertThat(colab.post("/api/assinatura/assinar", Map.of("plano", "PROFISSIONAL")).status()).isEqualTo(403);
        assertThat(colab.get("/api/assinatura/fatura").status()).isEqualTo(403);
        assertThat(colab.post("/api/assinatura/atualizar", null).status()).isEqualTo(403);
        // o que o colaborador pode: trabalhar nos dados do proprio escritorio
        assertThat(colab.get("/api/clientes/" + f.clientId()).status()).isEqualTo(200);
        assertThat(colab.get("/api/solicitacoes/" + f.requestId()).status()).isEqualTo(200);
        assertThat(colab.get("/api/escritorio").status()).isEqualTo(200);
        assertThat(colab.get("/api/assinatura").status()).isEqualTo(200);
    }

    @Test
    void anOfficeSessionDoesNotOpenTheOperatorPanel() {
        Fixture f = fixture();
        for (String path : List.of("/api/operador/resumo", "/api/operador/escritorios", "/api/operador/erros", "/api/operador/funil")) {
            ApiClient.Response response = f.a().api().get(path);
            assertThat(response.status()).as(path).isEqualTo(401);
            assertThat(response.raw()).doesNotContain(f.sentinel()).doesNotContain(f.a().officeName());
        }
    }

    @Test
    void aLinkOfOneOfficeNeverOpensItemsOrFilesOfAnother() {
        Fixture f = fixture();
        ApiClient visitor = new ApiClient(port);
        String publicA = "/api/public/r/" + f.token();
        String publicB = "/api/public/r/" + f.bToken();
        // o link de A com itens e arquivos de B
        assertThat(visitor.post(publicA + "/itens/" + f.bItemId() + "/envios", Map.of("nome", "a.pdf", "tamanho", 10)).status()).isEqualTo(404);
        assertThat(visitor.put(publicA + "/itens/" + f.bItemId() + "/resposta", Map.of("texto", "x")).status()).isEqualTo(404);
        assertThat(visitor.post(publicA + "/itens/" + f.bItemId() + "/nao-se-aplica", Map.of("motivo", "não tenho")).status()).isEqualTo(404);
        assertThat(visitor.delete(publicA + "/itens/" + f.bItemId() + "/envios/" + f.bFileId()).status()).isEqualTo(404);
        assertThat(visitor.delete(publicA + "/itens/" + f.fileItemId() + "/envios/" + f.bFileId()).status()).isEqualTo(404);
        // o link de B com itens e arquivos de A
        assertThat(visitor.post(publicB + "/itens/" + f.fileItemId() + "/envios", Map.of("nome", "a.pdf", "tamanho", 10)).status()).isEqualTo(404);
        assertThat(visitor.delete(publicB + "/itens/" + f.bItemId() + "/envios/" + f.fileId()).status()).isEqualTo(404);
        // e o link de A continua entregando so o de A
        ApiClient.Response own = visitor.get(publicA);
        assertThat(own.status()).isEqualTo(200);
        assertThat(own.raw()).doesNotContain("Extrato do B").doesNotContain("Cliente do B");
    }

    // ---------------------------------------------------------------------------------------- utilidades

    private ApiClient.Response send(ApiClient client, Probe p) {
        return switch (p.method()) {
            case "GET" -> client.get(p.path());
            case "POST" -> client.post(p.path(), p.body());
            case "PUT" -> client.put(p.path(), p.body());
            case "DELETE" -> client.delete(p.path());
            default -> throw new IllegalArgumentException(p.method());
        };
    }

    /** O estado de A visto por A: se alguma tentativa de B mexeu em algo, isto muda. */
    private String snapshot(Fixture f) {
        ApiClient a = f.a().api();
        return a.get("/api/clientes/" + f.clientId()).raw() + a.get("/api/solicitacoes/" + f.requestId()).raw()
                + a.get("/api/modelos/" + f.templateId()).raw() + a.get("/api/recorrencias").raw() + a.get("/api/usuarios").raw()
                + a.get("/api/clientes?incluirArquivados=true").raw();
    }

    private static String firstId(ApiClient.Response list) {
        var body = list.body();
        var items = body.isArray() ? body : body.path("itens");
        return items.get(0).path("id").asString("");
    }

    private static String abbreviate(String text) {
        return text == null ? "" : text.length() > 160 ? text.substring(0, 160) + "..." : text;
    }
}
