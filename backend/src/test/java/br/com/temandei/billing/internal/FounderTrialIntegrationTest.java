package br.com.temandei.billing.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.MutableClock;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.RecordingEmailConfig;
import br.com.temandei.support.TestOffices;

import org.junit.jupiter.api.Test;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;

/** Teste gratis de 14 dias no cadastro comum e de 30 dias com codigo de fundador (uso unico, por escritorio). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "temandei.billing.founder-codes=FUND-AAAA-1111, fund-bbbb-2222")
@Import({RecordingEmailConfig.class, FounderTrialIntegrationTest.TestClock.class})
class FounderTrialIntegrationTest extends PostgresTestBase {

    private static final Instant T0 = Instant.parse("2026-10-19T15:00:00Z");

    @TestConfiguration
    static class TestClock {
        @Bean
        @Primary
        MutableClock founderClock() {
            return new MutableClock(T0);
        }
    }

    @LocalServerPort
    int port;

    @Autowired
    MutableClock clock;

    private ApiClient.Response register(ApiClient api, String email, String code) {
        Map<String, Object> body = new java.util.HashMap<>(Map.of(
                "nomeEscritorio", "Escritório " + UUID.randomUUID().toString().substring(0, 8), "nome", "Ana Admin",
                "email", email, "senha", TestOffices.PASSWORD));
        if (code != null) {
            body.put("codigoFundador", code);
        }
        return api.post("/api/auth/register", body);
    }

    private static String email() {
        return "adm-" + UUID.randomUUID() + "@teste.com";
    }

    private long trialDays(ApiClient api, String email) {
        TestOffices.confirmEmail(email);
        ApiClient.Response login = api.post("/api/auth/login", Map.of("email", email, "senha", TestOffices.PASSWORD));
        assertThat(login.status()).as(login.raw()).isEqualTo(200);
        ApiClient.Response view = api.get("/api/assinatura");
        assertThat(view.status()).as(view.raw()).isEqualTo(200);
        return view.body().get("diasDeTrial").asLong();
    }

    private boolean isFounderFlag(ApiClient api) {
        return api.get("/api/assinatura").body().get("fundador").asBoolean();
    }

    @Test
    void oCadastroDosTestesFicaAbertoEOStatusPublicoDiz() {
        ApiClient.Response status = new ApiClient(port).get("/api/public/cadastro");

        assertThat(status.status()).isEqualTo(200);
        assertThat(status.body().path("exigeCodigoFundador").asBoolean(true)).isFalse();
    }

    @Test
    void cadastroComumTemQuatorzeDiasEHSemSeloDeFundador() {
        ApiClient api = new ApiClient(port);
        String email = email();
        assertThat(register(api, email, null).status()).isEqualTo(201);
        assertThat(trialDays(api, email)).isEqualTo(14);
        assertThat(isFounderFlag(api)).isFalse();
    }

    @Test
    void codigoDeFundadorDaTrintaDiasEFicaGravadoComoUsado() {
        ApiClient api = new ApiClient(port);
        String email = email();
        // maiusculas/minusculas e espacos nas pontas nao importam
        ApiClient.Response response = register(api, email, "  fund-aaaa-1111 ");
        assertThat(response.status()).as(response.raw()).isEqualTo(201);
        assertThat(trialDays(api, email)).isEqualTo(30);
        assertThat(isFounderFlag(api)).isTrue();
        assertThat(usedBy("FUND-AAAA-1111")).isEqualTo(1);
        // o fundador ja nasce com o desconto de 50% por 12 meses (o relogio so comeca na primeira cobranca)
        var discount = api.get("/api/assinatura").body().path("desconto");
        assertThat(discount.path("percentual").asInt()).isEqualTo(50);
        assertThat(discount.path("vigente").asBoolean()).isTrue();
        assertThat(discount.path("ate").isNull()).isTrue();
    }

    @Test
    void cadastroComumNaoTemDesconto() {
        ApiClient api = new ApiClient(port);
        String email = email();
        assertThat(register(api, email, null).status()).isEqualTo(201);
        trialDays(api, email);
        assertThat(api.get("/api/assinatura").body().path("desconto").isNull()).isTrue();
    }

    @Test
    void cadaCodigoVaiParaUmEscritorioSo() {
        ApiClient first = new ApiClient(port);
        assertThat(register(first, email(), "FUND-BBBB-2222").status()).isEqualTo(201);

        ApiClient second = new ApiClient(port);
        String email = email();
        ApiClient.Response reused = register(second, email, "FUND-BBBB-2222");
        assertThat(reused.status()).isEqualTo(400);
        assertThat(reused.text("code")).isEqualTo("CODIGO_FUNDADOR_INVALIDO");
        // o cadastro nem comecou: nada de usuario nem de escritorio para quem foi recusado
        assertThat(count("select count(*) from usuario where lower(email) = lower(?)", email)).isZero();
        assertThat(usedBy("FUND-BBBB-2222")).isEqualTo(1);
    }

    @Test
    void codigoDesconhecidoRecusaOCadastroComAMesmaMensagemDoJaUsado() {
        ApiClient.Response unknown = register(new ApiClient(port), email(), "NAO-EXISTE-9999");
        assertThat(unknown.status()).isEqualTo(400);
        assertThat(unknown.text("code")).isEqualTo("CODIGO_FUNDADOR_INVALIDO");
        assertThat(unknown.text("detail")).contains("não é válido ou já foi usado");
    }

    @Test
    void codigoEmBrancoEhIgnoradoECadastroSeguePeloCaminhoComum() {
        ApiClient api = new ApiClient(port);
        String email = email();
        assertThat(register(api, email, "   ").status()).isEqualTo(201);
        assertThat(trialDays(api, email)).isEqualTo(14);
    }

    private int usedBy(String code) {
        return count("select count(*) from fundador where codigo = ?", code);
    }

    private static int count(String sql, Object arg) {
        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD); PreparedStatement ps = db.prepareStatement(sql)) {
            ps.setObject(1, arg);
            try (ResultSet rs = ps.executeQuery()) {
                rs.next();
                return rs.getInt(1);
            }
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }
}
