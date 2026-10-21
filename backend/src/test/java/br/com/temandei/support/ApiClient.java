package br.com.temandei.support;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.CookieManager;
import java.net.HttpCookie;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Cliente HTTP de teste que se comporta como o navegador: guarda os cookies (SESSION, XSRF-TOKEN) e
 * devolve o token CSRF no cabecalho X-XSRF-TOKEN nas requisicoes que alteram dados.
 */
public final class ApiClient {

    public record Response(int status, JsonNode body, String raw, java.net.http.HttpHeaders headers) {
        public String text(String field) {
            return body.path(field).asString("");
        }
    }

    private final String baseUrl;
    private final CookieManager cookies = new CookieManager();
    private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies)
            .connectTimeout(Duration.ofSeconds(5)).build();
    private final JsonMapper json = JsonMapper.builder().build();
    private volatile String userAgent;

    public ApiClient(int port) {
        this.baseUrl = "http://localhost:" + port;
    }

    /** Passa a se apresentar com este User-Agent (para a tela de sessoes mostrar "Chrome em Windows"). */
    public ApiClient withUserAgent(String value) {
        this.userAgent = value;
        return this;
    }

    public Response get(String path) {
        return send(HttpRequest.newBuilder(URI.create(baseUrl + path)).GET());
    }

    /** GET com cabecalhos a escolha (por exemplo o token do operador). */
    public Response getWithHeaders(String path, Map<String, String> headers) {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(baseUrl + path)).GET();
        headers.forEach(request::header);
        return send(request);
    }

    public Response post(String path, Object body) {
        ensureCsrfCookie();
        return post(path, body, cookie("XSRF-TOKEN"));
    }

    /** POST com o token CSRF informado (nulo = sem cabecalho), para testar a protecao. */
    public Response post(String path, Object body, String csrfHeader) {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(baseUrl + path))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body == null ? "{}" : json.writeValueAsString(body)));
        if (csrfHeader != null) {
            request.header("X-XSRF-TOKEN", csrfHeader);
        }
        return send(request);
    }

    /** POST com o corpo exatamente como esta e cabecalhos a escolha, sem CSRF (webhooks de terceiros). */
    public Response postRaw(String path, String rawBody, Map<String, String> headers) {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(baseUrl + path))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(rawBody));
        headers.forEach(request::header);
        return send(request);
    }

    public Response put(String path, Object body) {
        ensureCsrfCookie();
        return send(withCsrf(HttpRequest.newBuilder(URI.create(baseUrl + path))
                .header("Content-Type", "application/json")
                .PUT(HttpRequest.BodyPublishers.ofString(body == null ? "{}" : json.writeValueAsString(body)))));
    }

    public Response delete(String path) {
        ensureCsrfCookie();
        return send(withCsrf(HttpRequest.newBuilder(URI.create(baseUrl + path)).DELETE()));
    }

    /** Envia um formulario multipart com campos de texto e um arquivo (importacao de planilhas). */
    public Response postMultipart(String path, Map<String, String> fields, String fileField, String filename,
                                  byte[] content) {
        ensureCsrfCookie();
        String boundary = "----temandei" + System.nanoTime();
        String crlf = "\r\n";
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        try {
            for (Map.Entry<String, String> field : fields.entrySet()) {
                body.write(("--" + boundary + crlf
                        + "Content-Disposition: form-data; name=\"" + field.getKey() + "\"" + crlf + crlf
                        + field.getValue() + crlf).getBytes(StandardCharsets.UTF_8));
            }
            body.write(("--" + boundary + crlf
                    + "Content-Disposition: form-data; name=\"" + fileField + "\"; filename=\"" + filename + "\"" + crlf
                    + "Content-Type: text/csv" + crlf + crlf).getBytes(StandardCharsets.UTF_8));
            body.write(content);
            body.write((crlf + "--" + boundary + "--" + crlf).getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        return send(withCsrf(HttpRequest.newBuilder(URI.create(baseUrl + path))
                .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .POST(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray()))));
    }

    /** Envia bytes crus (por exemplo para uma URL assinada de upload), sem CSRF. */
    public Response putBytes(String pathOrUrl, byte[] content, String contentType) {
        String url = pathOrUrl.startsWith("http") ? pathOrUrl : baseUrl + pathOrUrl;
        return send(HttpRequest.newBuilder(URI.create(url)).header("Content-Type", contentType)
                .PUT(HttpRequest.BodyPublishers.ofByteArray(content)));
    }

    /** GET sem tratar o corpo como JSON, para baixar arquivos. */
    public HttpResponse<byte[]> getBytes(String pathOrUrl) {
        String url = pathOrUrl.startsWith("http") ? pathOrUrl : baseUrl + pathOrUrl;
        try {
            return http.send(HttpRequest.newBuilder(URI.create(url)).GET().build(),
                    HttpResponse.BodyHandlers.ofByteArray());
        } catch (IOException e) {
            throw new IllegalStateException(e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }

    /** GET que devolve o corpo como fluxo, para ler respostas grandes (ZIP) sem carregar tudo na memoria do teste. */
    public HttpResponse<java.io.InputStream> getStream(String path) {
        try {
            return http.send(HttpRequest.newBuilder(URI.create(baseUrl + path)).GET().build(),
                    HttpResponse.BodyHandlers.ofInputStream());
        } catch (IOException e) {
            throw new IllegalStateException(e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }

    public String cookie(String name) {
        return cookies.getCookieStore().getCookies().stream()
                .filter(c -> c.getName().equals(name)).map(HttpCookie::getValue).findFirst().orElse(null);
    }

    private HttpRequest.Builder withCsrf(HttpRequest.Builder request) {
        String token = cookie("XSRF-TOKEN");
        if (token != null) {
            request.header("X-XSRF-TOKEN", token);
        }
        return request;
    }

    private void ensureCsrfCookie() {
        if (cookie("XSRF-TOKEN") == null) {
            get("/api/auth/csrf");
        }
    }

    /** Corpo que nao e JSON (pagina de erro, por exemplo) vira objeto vazio; o texto fica em {@code raw}. */
    private JsonNode parseOrEmpty(String body) {
        if (body == null || body.isBlank()) {
            return json.createObjectNode();
        }
        try {
            return json.readTree(body);
        } catch (RuntimeException e) {
            return json.createObjectNode();
        }
    }

    private Response send(HttpRequest.Builder request) {
        if (userAgent != null) {
            request.header("User-Agent", userAgent);
        }
        try {
            HttpResponse<String> response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
            return new Response(response.statusCode(), parseOrEmpty(response.body()), response.body(),
                    response.headers());
        } catch (IOException e) {
            throw new IllegalStateException(e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }
}
