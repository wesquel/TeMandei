package br.com.temandei.shared.web;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.UUID;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;

import org.junit.jupiter.api.Test;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

/** Contexto proprio, com o limite de requisicoes ligado e valores baixos (os demais testes o desligam). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "temandei.rate-limit.enabled=true",
        "temandei.rate-limit.public-per-ip-per-minute=1000",
        "temandei.rate-limit.public-per-token-per-minute=5",
        "temandei.rate-limit.uploads-per-token-per-minute=2",
        "temandei.rate-limit.auth-per-ip-per-minute=4"})
class RateLimitIntegrationTest extends PostgresTestBase {

    @LocalServerPort
    int port;

    private static String token() {
        return UUID.randomUUID() + "-" + UUID.randomUUID();
    }

    @Test
    void tooManyRequestsToTheSameLinkGetA429WithRetryAfter() {
        ApiClient client = new ApiClient(port);
        String path = "/api/public/r/" + token();

        for (int i = 0; i < 5; i++) {
            assertThat(client.get(path).status()).as("tentativa " + i).isEqualTo(404);
        }
        ApiClient.Response blocked = client.get(path);

        assertThat(blocked.status()).isEqualTo(429);
        assertThat(blocked.text("code")).isEqualTo("MUITAS_REQUISICOES");
        assertThat(blocked.headers().firstValue("Retry-After")).isPresent();
    }

    @Test
    void theLimitOfOneLinkDoesNotBlockAnotherLink() {
        ApiClient client = new ApiClient(port);
        String first = "/api/public/r/" + token();
        for (int i = 0; i < 6; i++) {
            client.get(first);
        }

        assertThat(client.get(first).status()).isEqualTo(429);
        assertThat(client.get("/api/public/r/" + token()).status()).isEqualTo(404);
    }

    @Test
    void startingUploadsHasItsOwnStricterLimitPerLink() {
        ApiClient client = new ApiClient(port);
        String path = "/api/public/r/" + token() + "/itens/" + UUID.randomUUID() + "/envios";
        Map<String, Object> body = Map.of("nome", "a.pdf", "tamanho", 10);

        assertThat(client.post(path, body, null).status()).isEqualTo(404);
        assertThat(client.post(path, body, null).status()).isEqualTo(404);

        assertThat(client.post(path, body, null).status()).isEqualTo(429);
    }

    @Test
    void repeatedLoginAttemptsFromOneIpAreThrottled() {
        ApiClient client = new ApiClient(port);
        Map<String, Object> wrong = Map.of("email", "ninguem@teste.com", "senha", "senha-errada-123");

        int blocked = 0;
        for (int i = 0; i < 8; i++) {
            if (client.post("/api/auth/login", wrong).status() == 429) {
                blocked++;
            }
        }

        assertThat(blocked).as("as primeiras 4 passam, o resto e barrado").isEqualTo(4);
    }
}
