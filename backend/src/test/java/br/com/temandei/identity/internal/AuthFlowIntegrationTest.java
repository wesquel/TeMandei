package br.com.temandei.identity.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;

import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

/**
 * Fluxo real de autenticacao por HTTP (cookies + CSRF) contra a aplicacao inteira e um Postgres real.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class AuthFlowIntegrationTest extends PostgresTestBase {

    private static final String PASSWORD = "Cafe-com-leite-2026";

    @LocalServerPort
    int port;
    @Autowired
    PasswordHasher hasher;

    private ApiClient client() {
        return new ApiClient(port);
    }

    private static String newEmail() {
        return "usuario-" + UUID.randomUUID() + "@teste.com";
    }

    private ApiClient.Response register(ApiClient api, String email) {
        return api.post("/api/auth/register", Map.of(
                "nomeEscritorio", "Escritório Teste", "nome", "Ana Souza", "email", email, "senha", PASSWORD));
    }

    /** Cadastra, ativa o 2FA e devolve (segredo base32, codigos de recuperacao, passo usado na confirmacao). */
    private record Enrolled(String email, String secret, List<String> recoveryCodes, long confirmStep) {
    }

    private Enrolled registerAndEnrollTwoFactor(ApiClient api) {
        String email = newEmail();
        assertThat(register(api, email).status()).isEqualTo(201);
        String secret = api.post("/api/auth/2fa/setup", null).text("segredo");
        long step = Totp.stepAt(Instant.now());
        ApiClient.Response confirm = api.post("/api/auth/2fa/confirm",
                Map.of("codigo", Totp.code(Base32.decode(secret), step)));
        assertThat(confirm.status()).as(confirm.raw()).isEqualTo(200);
        List<String> codes = confirm.body().path("codigosRecuperacao").valueStream().map(n -> n.asString("")).toList();
        return new Enrolled(email, secret, codes, step);
    }

    private static String currentCode(String secret, long stepOffset) {
        return Totp.code(Base32.decode(secret), Totp.stepAt(Instant.now()) + stepOffset);
    }

    // ------------------------------------------------------------ protecoes

    @Test
    void anonymousAccessIsRejectedWith401() {
        ApiClient api = client();
        assertThat(api.get("/api/auth/me").status()).isEqualTo(401);
        assertThat(api.get("/api/qualquer-coisa").status()).isEqualTo(401);
    }

    @Test
    void postWithoutCsrfTokenIsForbidden() {
        ApiClient api = client();
        api.get("/api/auth/csrf");
        ApiClient.Response response = api.post("/api/auth/login",
                Map.of("email", "a@b.com", "senha", "qualquer"), null);
        assertThat(response.status()).isEqualTo(403);
    }

    @Test
    void sessionCookieIsHttpOnlySameSiteAndCsrfCookieIsReadableByTheFrontend() {
        ApiClient api = client();
        ApiClient.Response response = register(api, newEmail());

        List<String> setCookies = response.headers().allValues("Set-Cookie");
        assertThat(setCookies).anySatisfy(c -> assertThat(c).startsWith("SESSION=").contains("HttpOnly").containsIgnoringCase("SameSite=Lax"));
        assertThat(api.cookie("XSRF-TOKEN")).isNotBlank();
    }

    // ------------------------------------------------------------- cadastro

    @Test
    void registerCreatesAdminWithArgon2idHashAndLogsInWithoutForcingTwoFactor() throws SQLException {
        ApiClient api = client();
        String email = newEmail();

        ApiClient.Response response = register(api, email);

        assertThat(response.status()).isEqualTo(201);
        assertThat(response.text("status")).isEqualTo("OK");
        assertThat(response.body().path("usuario").path("papel").asString("")).isEqualTo("ADMIN");
        assertThat(response.body().path("usuario").has("senhaHash")).isFalse();
        assertThat(api.get("/api/auth/me").text("status")).isEqualTo("OK");
        // Login completo desde o cadastro: o 2FA e opcional (ADR 0012).
        assertThat(api.get("/api/qualquer-coisa").status()).as("autorizado: so nao existe a rota").isEqualTo(404);
        assertThat(api.get("/api/auth/2fa/status").body().path("ativo").asBoolean()).isFalse();

        assertThat(systemQuery("select senha_hash from usuario where email = ?", email)).startsWith("$argon2id$");
    }

    @Test
    void adminLogsInStraightAwayUntilTheyEnableTwoFactor() {
        String email = newEmail();
        register(client(), email);

        ApiClient api = client();
        ApiClient.Response login = api.post("/api/auth/login", Map.of("email", email, "senha", PASSWORD));

        assertThat(login.status()).isEqualTo(200);
        assertThat(login.text("status")).isEqualTo("OK");
        assertThat(api.get("/api/qualquer-coisa").status()).isEqualTo(404);
    }

    @Test
    void registerRejectsWeakPasswordDuplicateEmailAndInvalidData() {
        ApiClient api = client();
        String email = newEmail();

        ApiClient.Response weak = api.post("/api/auth/register", Map.of(
                "nomeEscritorio", "X", "nome", "Y", "email", email, "senha", "curta"));
        assertThat(weak.status()).isEqualTo(400);
        assertThat(weak.text("code")).isEqualTo("SENHA_FRACA");

        assertThat(register(client(), email).status()).isEqualTo(201);
        ApiClient.Response duplicate = register(client(), email.toUpperCase());
        assertThat(duplicate.status()).isEqualTo(409);
        assertThat(duplicate.text("code")).isEqualTo("EMAIL_JA_CADASTRADO");

        ApiClient.Response invalid = api.post("/api/auth/register", Map.of(
                "nomeEscritorio", "", "nome", "Y", "email", "nao-e-email", "senha", PASSWORD));
        assertThat(invalid.status()).isEqualTo(400);
        assertThat(invalid.text("code")).isEqualTo("DADOS_INVALIDOS");
        assertThat(invalid.body().path("campos").has("email")).isTrue();
    }

    // --------------------------------------------------------------- 2FA

    @Test
    void twoFactorEnrollmentStoresTheSecretEncryptedAndRotatesTheSession() throws SQLException {
        ApiClient api = client();
        String sessionAfterRegister;
        {
            String email = newEmail();
            register(api, email);
            sessionAfterRegister = api.cookie("SESSION");
            String secret = api.post("/api/auth/2fa/setup", null).text("segredo");

            ApiClient.Response wrong = api.post("/api/auth/2fa/confirm", Map.of("codigo", "000000"));
            assertThat(wrong.status()).isEqualTo(401);
            assertThat(wrong.text("code")).isEqualTo("CODIGO_INVALIDO");

            ApiClient.Response ok = api.post("/api/auth/2fa/confirm", Map.of("codigo", currentCode(secret, 0)));
            assertThat(ok.status()).isEqualTo(200);
            assertThat(ok.text("status")).isEqualTo("OK");
            assertThat(ok.body().path("codigosRecuperacao").size()).isEqualTo(8);

            assertThat(api.cookie("SESSION")).as("a sessao e trocada ao subir de nivel").isNotEqualTo(sessionAfterRegister);
            assertThat(api.get("/api/auth/me").text("status")).isEqualTo("OK");
            assertThat(api.get("/api/qualquer-coisa").status()).as("autorizado: so nao existe a rota").isEqualTo(404);

            String stored = systemQuery("select segredo_2fa from usuario where email = ?", email);
            assertThat(stored).isNotBlank().doesNotContain(secret);
            assertThat(systemQuery("select codigo_hash from codigo_recuperacao cr join usuario u on u.id = cr.usuario_id where u.email = ? limit 1", email))
                    .hasSize(64);
        }
    }

    @Test
    void setupKeepsTheSameSecretUntilItIsConfirmed() {
        ApiClient api = client();
        register(api, newEmail());

        String first = api.post("/api/auth/2fa/setup", null).text("segredo");
        String second = api.post("/api/auth/2fa/setup", null).text("segredo");

        assertThat(first).isNotBlank().isEqualTo(second);
        // Depois de confirmado, nao se gera outro segredo por cima.
        api.post("/api/auth/2fa/confirm", Map.of("codigo", currentCode(first, 0)));
        ApiClient.Response again = api.post("/api/auth/2fa/setup", null);
        assertThat(again.status()).isEqualTo(409);
        assertThat(again.text("code")).isEqualTo("DOIS_FATORES_JA_ATIVO");
    }

    @Test
    void loginWithTwoFactorRejectsReplayedCodesAndWorksWithTheNextOne() {
        Enrolled user = registerAndEnrollTwoFactor(client());

        ApiClient api = client();
        ApiClient.Response login = api.post("/api/auth/login", Map.of("email", user.email(), "senha", PASSWORD));
        assertThat(login.status()).isEqualTo(200);
        assertThat(login.text("status")).isEqualTo("MFA_REQUIRED");
        assertThat(api.get("/api/qualquer-coisa").status()).isEqualTo(403);

        // O codigo usado na confirmacao nao pode ser reutilizado.
        String replay = Totp.code(Base32.decode(user.secret()), user.confirmStep());
        assertThat(api.post("/api/auth/2fa/verify", Map.of("codigo", replay)).status()).isEqualTo(401);

        ApiClient.Response ok = api.post("/api/auth/2fa/verify", Map.of("codigo", currentCode(user.secret(), 1)));
        assertThat(ok.status()).as(ok.raw()).isEqualTo(200);
        assertThat(api.get("/api/auth/me").text("status")).isEqualTo("OK");
        assertThat(api.get("/api/qualquer-coisa").status()).isEqualTo(404);
    }

    @Test
    void recoveryCodeWorksOnceAndOnlyOnce() {
        Enrolled user = registerAndEnrollTwoFactor(client());
        String recovery = user.recoveryCodes().getFirst();

        ApiClient first = client();
        first.post("/api/auth/login", Map.of("email", user.email(), "senha", PASSWORD));
        assertThat(first.post("/api/auth/2fa/verify", Map.of("codigo", recovery)).status()).isEqualTo(200);

        ApiClient second = client();
        second.post("/api/auth/login", Map.of("email", user.email(), "senha", PASSWORD));
        assertThat(second.post("/api/auth/2fa/verify", Map.of("codigo", recovery)).status()).isEqualTo(401);
        // Outro codigo de recuperacao continua valendo.
        assertThat(second.post("/api/auth/2fa/verify", Map.of("codigo", user.recoveryCodes().get(1).toLowerCase())).status())
                .isEqualTo(200);
    }

    @Test
    void verifyIsOnlyAvailableToSessionsWaitingForTheCode() {
        ApiClient api = client();
        registerAndEnrollTwoFactor(api); // sessao completa
        assertThat(api.post("/api/auth/2fa/verify", Map.of("codigo", "123456")).status()).isEqualTo(403);
        assertThat(client().post("/api/auth/2fa/verify", Map.of("codigo", "123456")).status()).isEqualTo(401);
    }

    // ------------------------------------------------------------- login

    @Test
    void wrongPasswordAndUnknownEmailLookIdentical() {
        String email = newEmail();
        register(client(), email);

        ApiClient.Response wrongPassword = client().post("/api/auth/login", Map.of("email", email, "senha", "errada-errada"));
        ApiClient.Response unknownEmail = client().post("/api/auth/login", Map.of("email", newEmail(), "senha", "errada-errada"));

        assertThat(wrongPassword.status()).isEqualTo(401);
        assertThat(unknownEmail.status()).isEqualTo(401);
        assertThat(wrongPassword.text("detail")).isEqualTo(unknownEmail.text("detail")).isEqualTo("E-mail ou senha incorretos.");
        assertThat(wrongPassword.text("code")).isEqualTo(unknownEmail.text("code"));
    }

    @Test
    void repeatedFailuresLockTheAccountProgressively() throws SQLException {
        String email = newEmail();
        register(client(), email);

        for (int attempt = 1; attempt <= 4; attempt++) {
            assertThat(client().post("/api/auth/login", Map.of("email", email, "senha", "errada-errada")).status())
                    .as("tentativa " + attempt).isEqualTo(401);
        }
        ApiClient.Response fifth = client().post("/api/auth/login", Map.of("email", email, "senha", "errada-errada"));
        assertThat(fifth.status()).isEqualTo(429);
        assertThat(fifth.text("code")).isEqualTo("CONTA_BLOQUEADA");
        assertThat(fifth.headers().firstValue("Retry-After")).isPresent();

        // Mesmo com a senha certa, a conta continua bloqueada.
        ApiClient.Response correct = client().post("/api/auth/login", Map.of("email", email, "senha", PASSWORD));
        assertThat(correct.status()).isEqualTo(429);
        assertThat(systemQuery("select bloqueado_ate is not null from usuario where email = ?", email)).isEqualTo("t");
    }

    @Test
    void logoutEndsTheSession() {
        ApiClient api = client();
        registerAndEnrollTwoFactor(api);
        assertThat(api.get("/api/auth/me").status()).isEqualTo(200);

        assertThat(api.post("/api/auth/logout", null).status()).isEqualTo(204);
        assertThat(api.get("/api/auth/me").status()).isEqualTo(401);
    }

    @Test
    void collaboratorWithoutTwoFactorLogsInFullyAndCanEnableItOptionally() throws SQLException {
        // Cria um COLAB direto no banco (o convite de usuarios e da semana 2).
        ApiClient admin = client();
        String adminEmail = newEmail();
        register(admin, adminEmail);
        String colabEmail = newEmail();
        String hash = hasher.hash(PASSWORD);
        try (Connection c = connectAs("temandei_system", SYSTEM_PASSWORD);
             PreparedStatement ps = c.prepareStatement("""
                     insert into usuario (id, escritorio_id, nome, email, senha_hash, papel)
                     select ?, escritorio_id, 'Colaborador', ?, ?, 'COLAB' from usuario where email = ?""")) {
            ps.setObject(1, UUID.randomUUID());
            ps.setString(2, colabEmail);
            ps.setString(3, hash);
            ps.setString(4, adminEmail);
            assertThat(ps.executeUpdate()).isEqualTo(1);
        }

        ApiClient api = client();
        ApiClient.Response login = api.post("/api/auth/login", Map.of("email", colabEmail, "senha", PASSWORD));
        assertThat(login.status()).isEqualTo(200);
        assertThat(login.text("status")).isEqualTo("OK");
        assertThat(login.body().path("usuario").path("papel").asString("")).isEqualTo("COLAB");
        assertThat(api.get("/api/qualquer-coisa").status()).isEqualTo(404);
        assertThat(api.post("/api/auth/2fa/setup", null).status()).isEqualTo(200);
    }

    @Test
    void twoOfficesNeverShareASession() {
        ApiClient a = client();
        ApiClient b = client();
        Enrolled userA = registerAndEnrollTwoFactor(a);
        Enrolled userB = registerAndEnrollTwoFactor(b);

        String officeA = a.get("/api/auth/me").body().path("usuario").path("escritorioId").asString("");
        String officeB = b.get("/api/auth/me").body().path("usuario").path("escritorioId").asString("");
        assertThat(officeA).isNotBlank().isNotEqualTo(officeB);
        assertThat(a.get("/api/auth/me").body().path("usuario").path("email").asString("")).isEqualTo(userA.email());
        assertThat(b.get("/api/auth/me").body().path("usuario").path("email").asString("")).isEqualTo(userB.email());
    }

    @Test
    void twoFactorStatusReportsStateAndRemainingRecoveryCodes() {
        ApiClient api = client();
        Enrolled user = registerAndEnrollTwoFactor(api);

        ApiClient.Response before = api.get("/api/auth/2fa/status");
        assertThat(before.body().path("ativo").asBoolean()).isTrue();
        assertThat(before.body().path("codigosRecuperacaoRestantes").asInt()).isEqualTo(8);

        ApiClient other = client();
        other.post("/api/auth/login", Map.of("email", user.email(), "senha", PASSWORD));
        other.post("/api/auth/2fa/verify", Map.of("codigo", user.recoveryCodes().getFirst()));
        assertThat(other.get("/api/auth/2fa/status").body().path("codigosRecuperacaoRestantes").asInt()).isEqualTo(7);
    }

    @Test
    void disablingTwoFactorRequiresPasswordAndCodeAndWipesEverything() throws SQLException {
        ApiClient api = client();
        Enrolled user = registerAndEnrollTwoFactor(api);

        ApiClient.Response wrongPassword = api.post("/api/auth/2fa/disable",
                Map.of("senha", "senha-errada-123", "codigo", currentCode(user.secret(), 1)));
        assertThat(wrongPassword.status()).isEqualTo(401);
        assertThat(wrongPassword.text("code")).isEqualTo("SENHA_INCORRETA");
        assertThat(wrongPassword.text("detail")).isEqualTo("Senha incorreta.");

        ApiClient.Response wrongCode = api.post("/api/auth/2fa/disable", Map.of("senha", PASSWORD, "codigo", "000000"));
        assertThat(wrongCode.status()).isEqualTo(401);
        assertThat(wrongCode.text("code")).isEqualTo("CODIGO_INVALIDO");
        assertThat(api.get("/api/auth/2fa/status").body().path("ativo").asBoolean()).as("ainda ativo").isTrue();

        ApiClient.Response ok = api.post("/api/auth/2fa/disable",
                Map.of("senha", PASSWORD, "codigo", currentCode(user.secret(), 1)));
        assertThat(ok.status()).as(ok.raw()).isEqualTo(200);
        assertThat(ok.body().path("ativo").asBoolean()).isFalse();

        ApiClient.Response status = api.get("/api/auth/2fa/status");
        assertThat(status.body().path("ativo").asBoolean()).isFalse();
        assertThat(status.body().path("codigosRecuperacaoRestantes").asInt()).isZero();
        assertThat(systemQuery("select segredo_2fa is null from usuario where email = ?", user.email())).isEqualTo("t");
        assertThat(systemQuery("select count(*) from codigo_recuperacao cr join usuario u on u.id = cr.usuario_id where u.email = ?", user.email()))
                .isEqualTo("0");

        // Sem 2FA, o login volta a ser direto, e desativar de novo e recusado.
        ApiClient again = client();
        assertThat(again.post("/api/auth/login", Map.of("email", user.email(), "senha", PASSWORD)).text("status")).isEqualTo("OK");
        assertThat(again.post("/api/auth/2fa/disable", Map.of("senha", PASSWORD, "codigo", "123456")).status()).isEqualTo(409);

        // Ativar de novo gera um segredo novo; o antigo nao vale mais.
        String newSecret = again.post("/api/auth/2fa/setup", null).text("segredo");
        assertThat(newSecret).isNotEqualTo(user.secret());
    }

    @Test
    void disableCanBeDoneWithARecoveryCodeWhenThePhoneIsLost() {
        ApiClient api = client();
        Enrolled user = registerAndEnrollTwoFactor(api);

        ApiClient.Response ok = api.post("/api/auth/2fa/disable",
                Map.of("senha", PASSWORD, "codigo", user.recoveryCodes().getFirst()));

        assertThat(ok.status()).isEqualTo(200);
        assertThat(api.get("/api/auth/2fa/status").body().path("ativo").asBoolean()).isFalse();
    }

    @Test
    void securityEndpointsAreClosedToSessionsWaitingForTheCode() {
        Enrolled user = registerAndEnrollTwoFactor(client());

        ApiClient api = client();
        api.post("/api/auth/login", Map.of("email", user.email(), "senha", PASSWORD));

        assertThat(api.get("/api/auth/2fa/status").status()).isEqualTo(403);
        assertThat(api.post("/api/auth/2fa/disable", Map.of("senha", PASSWORD, "codigo", user.recoveryCodes().get(2))).status())
                .isEqualTo(403);
        assertThat(api.post("/api/auth/2fa/setup", null).status()).isEqualTo(403);
    }

    /** Consulta como temandei_system (ignora o RLS): so para o teste conferir o que ficou gravado. */
    private static String systemQuery(String sql, String email) throws SQLException {
        try (Connection c = connectAs("temandei_system", SYSTEM_PASSWORD); PreparedStatement ps = c.prepareStatement(sql)) {
            ps.setString(1, email);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() ? rs.getString(1) : null;
            }
        }
    }
}
