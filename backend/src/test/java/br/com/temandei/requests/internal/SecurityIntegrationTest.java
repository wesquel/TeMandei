package br.com.temandei.requests.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.MutableClock;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.TestFiles;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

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
 * Semana 8: o que um atacante tentaria. Link expirado, URLs assinadas adulteradas ou vencidas, chaves fora da pasta e os
 * cabecalhos de TODAS as rotas que entregam arquivo (a revisao manual de cada uma esta em docs/revisao-rotas-de-arquivo.md).
 * Link invalido, revogado, tipo falso e limite de requisicoes ja tem teste proprio ({@code RequestsIntegrationTest},
 * {@code ReviewIntegrationTest}, {@code RateLimitIntegrationTest}); aqui entram as lacunas.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(SecurityIntegrationTest.TestClock.class)
class SecurityIntegrationTest extends PostgresTestBase {

    private static final Instant T0 = Instant.parse("2026-10-19T15:00:00Z");

    @TestConfiguration
    static class TestClock {
        @Bean
        @Primary
        MutableClock securityClock() {
            return new MutableClock(T0);
        }
    }

    @LocalServerPort
    int port;
    @Autowired
    MutableClock clock;

    @BeforeEach
    void backToMonday() {
        clock.set(T0);
    }

    // ------------------------------------------------------------------------------------------ montagem

    private record Scenario(Office office, String requestId, String token, String fileItemId, String textItemId, String fileId,
                            String fileName) {
        String publicPath() {
            return "/api/public/r/" + token;
        }
    }

    private static Map<String, Object> item(String title, String type) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("titulo", title);
        item.put("instrucao", "Instrução de " + title);
        item.put("tipo", type);
        item.put("obrigatorio", true);
        return item;
    }

    private Scenario scenario(boolean withConcludedFile) {
        Office o = TestOffices.newOffice(port);
        ApiClient.Response template = o.api().post("/api/modelos", Map.of("nome", "Modelo " + UUID.randomUUID(), "categoria", "OUTRO",
                "prazoPadraoDias", 7, "itens", List.of(item("Extrato", "ARQUIVO"), item("Regime", "TEXTO"))));
        ApiClient.Response client = o.api().post("/api/clientes", Map.of("nome", "Padaria Segura", "etiquetas", List.of(),
                "contatos", List.of(Map.of("nome", "Sr. João", "email", "joao@cliente.com"))));
        ApiClient.Response request = o.api().post("/api/solicitacoes",
                Map.of("clienteId", client.text("id"), "modeloId", template.text("id"), "lembretesAutomaticos", false));
        assertThat(request.status()).as(request.raw()).isEqualTo(201);
        String link = request.text("link");
        String token = link.substring(link.lastIndexOf('/') + 1);
        var items = request.body().path("solicitacao").path("itens");
        String fileItem = items.get(0).path("id").asString("");
        String fileId = "";
        if (withConcludedFile) {
            fileId = uploadPdf(token, fileItem, "extrato-março.pdf");
        }
        return new Scenario(o, request.body().path("solicitacao").path("id").asString(""), token, fileItem,
                items.get(1).path("id").asString(""), fileId, "extrato-março.pdf");
    }

    private String uploadPdf(String token, String itemId, String name) {
        ApiClient visitor = new ApiClient(port);
        byte[] content = TestFiles.pdf("seguranca-" + UUID.randomUUID());
        ApiClient.Response started = visitor.post("/api/public/r/" + token + "/itens/" + itemId + "/envios",
                Map.of("nome", name, "tamanho", content.length));
        assertThat(started.status()).as(started.raw()).isEqualTo(201);
        String fileId = started.body().path("arquivoId").asString("");
        assertThat(visitor.putBytes(started.body().path("upload").path("url").asString(""), content,
                started.body().path("upload").path("cabecalhos").path("Content-Type").asString("")).status()).isIn(200, 201, 204);
        ApiClient.Response done = visitor.post("/api/public/r/" + token + "/itens/" + itemId + "/envios/" + fileId + "/concluir", null);
        assertThat(done.status()).as(done.raw()).isEqualTo(200);
        return fileId;
    }

    // ----------------------------------------------------------------------------------- link expirado

    @Test
    void anExpiredLinkAnswersExactlyLikeAnyInvalidLinkAndAcceptsNothing() {
        Scenario s = scenario(false);
        ApiClient visitor = new ApiClient(port);
        assertThat(visitor.get(s.publicPath()).status()).isEqualTo(200);
        ApiClient.Response invalid = visitor.get("/api/public/r/" + UUID.randomUUID() + UUID.randomUUID());

        // prazo de 7 dias + 30 dias de folga: no 38o dia o link morreu
        clock.advance(Duration.ofDays(38));

        ApiClient.Response expired = visitor.get(s.publicPath());
        assertThat(expired.status()).isEqualTo(404);
        assertThat(expired.text("code")).isEqualTo(invalid.text("code"));
        assertThat(expired.text("detail")).isEqualTo(invalid.text("detail"));
        assertThat(visitor.post(s.publicPath() + "/itens/" + s.fileItemId() + "/envios", Map.of("nome", "a.pdf", "tamanho", 10)).status()).isEqualTo(404);
        assertThat(visitor.put(s.publicPath() + "/itens/" + s.textItemId() + "/resposta", Map.of("texto", "x")).status()).isEqualTo(404);
        assertThat(visitor.get(s.publicPath() + "/logo").status()).isEqualTo(404);
    }

    // ------------------------------------------------------------------------------- URLs assinadas

    private static String param(String url, String name) {
        Matcher m = Pattern.compile("[?&]" + name + "=([^&]*)").matcher(url);
        assertThat(m.find()).as(name + " em " + url).isTrue();
        return m.group(1);
    }

    private static String with(String url, String name, String value) {
        return url.replaceFirst("([?&]" + name + "=)[^&]*", "$1" + Matcher.quoteReplacement(value));
    }

    @Test
    void everyTamperedPartOfASignedUploadUrlIsRefusedAndWritesNothing() {
        Scenario s = scenario(false);
        ApiClient visitor = new ApiClient(port);
        byte[] content = TestFiles.pdf("adulteracao");
        ApiClient.Response started = visitor.post(s.publicPath() + "/itens/" + s.fileItemId() + "/envios",
                Map.of("nome", "extrato.pdf", "tamanho", content.length));
        String url = started.body().path("upload").path("url").asString("");

        String otherKey = "ab/cd/" + UUID.randomUUID();
        List<String> tampered = List.of(
                with(url, "sig", "A".repeat(param(url, "sig").length())),
                with(url, "size", String.valueOf(content.length + 1)),
                with(url, "ct", "text%2Fhtml"),
                with(url, "exp", String.valueOf(Long.parseLong(param(url, "exp")) + 3600)),
                with(url, "key", otherKey.replace("/", "%2F")),
                with(url, "key", "..%2F..%2F..%2Fetc%2Fpasswd"),
                with(url, "op", "GET"),
                url.replaceFirst("[?&]sig=[^&]*", ""));
        for (String bad : tampered) {
            ApiClient.Response response = visitor.putBytes(bad, content, "application/pdf");
            assertThat(response.status()).as(bad).isIn(400, 403);
        }
        // nada foi gravado: o envio original ainda funciona, uma unica vez
        assertThat(visitor.putBytes(url, content, "application/pdf").status()).isIn(200, 201, 204);
        assertThat(visitor.putBytes(url, content, "application/pdf").status()).isEqualTo(409);
    }

    @Test
    void anUploadUrlStopsWorkingWhenItExpires() {
        Scenario s = scenario(false);
        ApiClient visitor = new ApiClient(port);
        byte[] content = TestFiles.pdf("vencida");
        ApiClient.Response started = visitor.post(s.publicPath() + "/itens/" + s.fileItemId() + "/envios",
                Map.of("nome", "extrato.pdf", "tamanho", content.length));
        clock.advance(Duration.ofHours(2));
        ApiClient.Response late = visitor.putBytes(started.body().path("upload").path("url").asString(""), content, "application/pdf");
        assertThat(late.status()).isEqualTo(403);
        assertThat(late.text("code")).isEqualTo("URL_INVALIDA");
    }

    @Test
    void downloadAndViewUrlsAreTiedToTheirFileTheirOperationAndTheirDeadline() {
        Scenario s = scenario(true);
        ApiClient admin = s.office().api();
        ApiClient anyone = new ApiClient(port);
        String base = "/api/solicitacoes/" + s.requestId() + "/arquivos/" + s.fileId();
        String download = admin.post(base + "/baixar", null).text("url");
        String view = admin.post(base + "/visualizar", null).text("url");

        // sem login, so a URL: funciona (e a regra de uma URL assinada), mas so como foi assinada
        assertThat(anyone.getBytes(download).statusCode()).isEqualTo(200);
        assertThat(anyone.getBytes(with(download, "name", "outro.pdf")).statusCode()).isEqualTo(403);
        assertThat(anyone.getBytes(with(download, "key", "ab%2Fcd%2F" + UUID.randomUUID())).statusCode()).isEqualTo(403);
        assertThat(anyone.getBytes(with(download, "op", "VIEW") + "&ct=text%2Fhtml").statusCode()).isEqualTo(403);
        assertThat(anyone.getBytes(with(view, "ct", "text%2Fhtml")).statusCode()).isEqualTo(403);
        assertThat(anyone.getBytes(with(view, "op", "GET")).statusCode()).isEqualTo(403);
        assertThat(anyone.getBytes(with(download, "key", "..%2F..%2Fapplication.yml")).statusCode()).isEqualTo(403);

        // vencimento: o download vale 2 minutos, a visualizacao 10
        clock.advance(Duration.ofMinutes(3));
        assertThat(anyone.getBytes(download).statusCode()).as("download vencido").isEqualTo(403);
        assertThat(anyone.getBytes(view).statusCode()).as("visualizacao ainda valida").isEqualTo(200);
        clock.advance(Duration.ofMinutes(8));
        assertThat(anyone.getBytes(view).statusCode()).as("visualizacao vencida").isEqualTo(403);
    }

    // ------------------------------------------------------------------------ cabecalhos dos arquivos

    private static String header(HttpResponse<?> response, String name) {
        return response.headers().firstValue(name).orElse("");
    }

    @Test
    void everyRouteThatReturnsAFileSendsTheHeadersThatKeepItFromBeingExecutedOrCached() {
        Scenario s = scenario(true);
        ApiClient admin = s.office().api();
        ApiClient anyone = new ApiClient(port);
        String base = "/api/solicitacoes/" + s.requestId();

        // ZIP e protocolo em PDF: anexo, sem adivinhar tipo, sem cache
        for (String path : List.of(base + "/zip", base + "/protocolo.pdf")) {
            HttpResponse<byte[]> response = admin.getBytes(path);
            assertThat(response.statusCode()).as(path).isEqualTo(200);
            assertThat(header(response, "Content-Disposition")).as(path).startsWith("attachment;");
            assertThat(header(response, "X-Content-Type-Options")).as(path).isEqualTo("nosniff");
            assertThat(header(response, "Cache-Control")).as(path).contains("no-store");
        }
        assertThat(header(admin.getBytes(base + "/zip"), "Content-Type")).isEqualTo("application/zip");

        // download pela URL assinada: sempre anexo e binario generico, mesmo sendo PDF
        String download = admin.post(base + "/arquivos/" + s.fileId() + "/baixar", null).text("url");
        HttpResponse<byte[]> downloaded = anyone.getBytes(download);
        assertThat(header(downloaded, "Content-Disposition")).startsWith("attachment;");
        assertThat(header(downloaded, "Content-Type")).isEqualTo("application/octet-stream");
        assertThat(header(downloaded, "X-Content-Type-Options")).isEqualTo("nosniff");
        assertThat(header(downloaded, "Cache-Control")).contains("no-store");

        // visualizacao: inline so de PDF/imagem, tipo vindo da assinatura, embutivel apenas pelo proprio site
        String view = admin.post(base + "/arquivos/" + s.fileId() + "/visualizar", null).text("url");
        HttpResponse<byte[]> viewed = anyone.getBytes(view);
        assertThat(header(viewed, "Content-Type")).isEqualTo("application/pdf");
        assertThat(header(viewed, "Content-Disposition")).startsWith("inline;");
        assertThat(header(viewed, "X-Content-Type-Options")).isEqualTo("nosniff");
        assertThat(header(viewed, "Content-Security-Policy")).contains("frame-ancestors 'self'");
        assertThat(header(viewed, "Cache-Control")).contains("no-store");

        // o nome com acento e espaco nao quebra o cabecalho e nao injeta nada
        assertThat(header(downloaded, "Content-Disposition")).doesNotContain("\n").doesNotContain("\r");
    }
}
