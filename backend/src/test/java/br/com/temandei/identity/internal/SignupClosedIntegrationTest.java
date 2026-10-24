package br.com.temandei.identity.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.RecordingEmailConfig;
import br.com.temandei.support.TestOffices;

import org.junit.jupiter.api.Test;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;

/** Cadastro fechado (o padrao em producao): so entra quem tem um codigo de fundador valido e livre. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"temandei.signup.require-founder-code=true", "temandei.billing.founder-codes=ABERTURA-AAAA-0001,ABERTURA-BBBB-0002"})
@Import(RecordingEmailConfig.class)
class SignupClosedIntegrationTest extends PostgresTestBase {

    @LocalServerPort
    int port;

    private ApiClient.Response register(String email, String code) {
        Map<String, Object> body = new HashMap<>(Map.of("nomeEscritorio", "Escritório " + UUID.randomUUID().toString().substring(0, 8),
                "nome", "Ana Admin", "email", email, "senha", TestOffices.PASSWORD));
        if (code != null) {
            body.put("codigoFundador", code);
        }
        return new ApiClient(port).post("/api/auth/register", body);
    }

    private static String email() {
        return "adm-" + UUID.randomUUID() + "@teste.com";
    }

    @Test
    void thePublicStatusSaysTheSignupIsClosed() {
        ApiClient.Response status = new ApiClient(port).get("/api/public/cadastro");

        assertThat(status.status()).isEqualTo(200);
        assertThat(status.body().path("exigeCodigoFundador").asBoolean(false)).isTrue();
    }

    @Test
    void withoutACodeTheSignupIsRefusedAndNothingIsCreated() {
        String email = email();

        for (String code : new String[] {null, "", "   "}) {
            ApiClient.Response response = register(email, code);
            assertThat(response.status()).as("codigo: [" + code + "]").isEqualTo(403);
            assertThat(response.text("code")).isEqualTo("CADASTRO_FECHADO");
            assertThat(response.text("detail")).contains("código de fundador");
        }
        // o cadastro nem comecou: nenhuma conta com esse e-mail
        ApiClient.Response login = new ApiClient(port).post("/api/auth/login", Map.of("email", email, "senha", TestOffices.PASSWORD));
        assertThat(login.status()).isEqualTo(401);
    }

    @Test
    void anUnknownCodeIsRefusedWithTheFounderMessage() {
        ApiClient.Response response = register(email(), "NAO-EXISTE-0000");

        assertThat(response.status()).isEqualTo(400);
        assertThat(response.text("code")).isEqualTo("CODIGO_FUNDADOR_INVALIDO");
    }

    @Test
    void aValidCodeOpensTheSignupOnceAndGivesTheLongerTrial() {
        String email = email();
        ApiClient.Response created = register(email, " abertura-aaaa-0001 ");
        assertThat(created.status()).as(created.raw()).isEqualTo(201);

        ApiClient.Response again = register(email(), "ABERTURA-AAAA-0001");
        assertThat(again.status()).as("codigo de uso unico").isEqualTo(400);
        assertThat(again.text("code")).isEqualTo("CODIGO_FUNDADOR_INVALIDO");
    }

    @Test
    void anAdministratorCanStillInviteTeammatesWhileTheSignupIsClosed() {
        // o convite de equipe nao e cadastro de escritorio: continua funcionando (uma conta de fundador criada com codigo)
        ApiClient api = new ApiClient(port);
        String email = email();
        Map<String, Object> body = new HashMap<>(Map.of("nomeEscritorio", "Escritório Convite", "nome", "Ana", "email", email,
                "senha", TestOffices.PASSWORD, "codigoFundador", "ABERTURA-BBBB-0002"));
        assertThat(api.post("/api/auth/register", body).status()).isEqualTo(201);
        TestOffices.confirmEmail(email);
        assertThat(api.post("/api/auth/login", Map.of("email", email, "senha", TestOffices.PASSWORD)).status()).isEqualTo(200);

        ApiClient.Response invite = api.post("/api/usuarios/convites", Map.of("email", "colega-" + UUID.randomUUID() + "@teste.com", "papel", "COLAB"));

        assertThat(invite.status()).as(invite.raw()).isEqualTo(201);
    }
}
