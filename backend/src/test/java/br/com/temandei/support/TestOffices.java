package br.com.temandei.support;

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
        confirmEmail(email);
        return new Office(api, email, name);
    }

    /** Um escritorio cujo administrador ainda nao confirmou o e-mail (para testar o que muda ate la). */
    public static Office newUnverifiedOffice(int port) {
        ApiClient api = new ApiClient(port);
        String email = "adm-" + UUID.randomUUID() + "@teste.com";
        String name = "Escritório " + UUID.randomUUID().toString().substring(0, 8);
        ApiClient.Response response = api.post("/api/auth/register", Map.of(
                "nomeEscritorio", name, "nome", "Ana Admin", "email", email, "senha", PASSWORD));
        assertThat(response.status()).as(response.raw()).isEqualTo(201);
        return new Office(api, email, name);
    }

    /** Marca o e-mail como confirmado direto no banco (papel do sistema); o caminho real pelo link tem teste proprio. */
    public static void confirmEmail(String email) {
        try (java.sql.Connection db = PostgresTestBase.connectAs("temandei_system", PostgresTestBase.SYSTEM_PASSWORD);
             java.sql.PreparedStatement ps = db.prepareStatement(
                     "update usuario set email_verificado_em = now() where lower(email) = lower(?) and email_verificado_em is null")) {
            ps.setString(1, email);
            ps.executeUpdate();
        } catch (java.sql.SQLException e) {
            throw new IllegalStateException(e);
        }
    }
}
