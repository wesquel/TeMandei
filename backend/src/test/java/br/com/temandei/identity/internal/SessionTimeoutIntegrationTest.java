package br.com.temandei.identity.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.UUID;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;

import org.junit.jupiter.api.Test;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

/** O tempo maximo absoluto encerra a sessao mesmo que o usuario continue ativo. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "temandei.identity.session-max-age=2s")
class SessionTimeoutIntegrationTest extends PostgresTestBase {

    @LocalServerPort
    int port;

    @Test
    void sessionExpiresAfterTheAbsoluteMaximumAge() throws InterruptedException {
        ApiClient api = new ApiClient(port);
        api.post("/api/auth/register", Map.of("nomeEscritorio", "Escritório", "nome", "Ana",
                "email", "t-" + UUID.randomUUID() + "@teste.com", "senha", "Cafe-com-leite-2026"));
        assertThat(api.get("/api/auth/me").status()).isEqualTo(200);

        Thread.sleep(2_500);

        assertThat(api.get("/api/auth/me").status()).isEqualTo(401);
    }
}
