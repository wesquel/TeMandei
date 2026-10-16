package br.com.coleta.support;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.UUID;

/** Cria escritorios de teste isolados (um por chamada), ja logados como administrador. */
public final class TestOffices {

    public static final String PASSWORD = "Cafe-com-leite-2026";

    private TestOffices() {
    }

    public record Office(ApiClient api, String email, String officeName) {
    }

    public static Office newOffice(int port) {
        ApiClient api = new ApiClient(port);
        String email = "adm-" + UUID.randomUUID() + "@teste.com";
        String name = "Escritório " + UUID.randomUUID().toString().substring(0, 8);
        ApiClient.Response response = api.post("/api/auth/register", Map.of(
                "nomeEscritorio", name, "nome", "Ana Admin", "email", email, "senha", PASSWORD));
        assertThat(response.status()).as(response.raw()).isEqualTo(201);
        return new Office(api, email, name);
    }
}
