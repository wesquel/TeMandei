package br.com.temandei.platform.internal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;

import org.junit.jupiter.api.Test;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

/** Lista de espera da landing: publica, sem login, sem revelar quem ja se inscreveu e so de insercao para a aplicacao. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class WaitlistIntegrationTest extends PostgresTestBase {

    @LocalServerPort
    int port;

    private static Map<String, Object> lead(String email) {
        Map<String, Object> body = new HashMap<>();
        body.put("nome", "Ana Souza");
        body.put("email", email);
        body.put("whatsapp", "(11) 91234-5678");
        body.put("equipe", "DE_2_A_5");
        body.put("clientes", "DE_51_A_150");
        body.put("comoCobra", List.of("WHATSAPP", "PLANILHA"));
        body.put("ferramenta", "Planilha e WhatsApp");
        body.put("consentimento", true);
        return body;
    }

    private static String email() {
        return "lead-" + UUID.randomUUID() + "@escritorio.com";
    }

    private String sqlString(String query) throws SQLException {
        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD); Statement s = db.createStatement();
             ResultSet rows = s.executeQuery(query)) {
            return rows.next() ? rows.getString(1) : null;
        }
    }

    @Test
    void anyoneCanJoinWithoutLoginAndTheAnswersAreStoredForSegmentation() throws SQLException {
        String email = email();

        ApiClient.Response response = new ApiClient(port).post("/api/public/lista-de-espera", lead(email), null);

        assertThat(response.status()).as(response.raw()).isEqualTo(201);
        assertThat(sqlString("select tamanho_equipe || '|' || faixa_clientes || '|' || array_to_string(como_cobra, ',') "
                + "from lista_espera where email = '" + email + "'")).isEqualTo("DE_2_A_5|DE_51_A_150|WHATSAPP,PLANILHA");
        assertThat(sqlString("select consentimento_em is not null from lista_espera where email = '" + email + "'"))
                .isEqualTo("t");
    }

    @Test
    void theShortFormWithOnlyNameEmailWhatsappAndConsentIsAcceptedAndTheOptionalAnswersStayEmpty() throws SQLException {
        String email = email();
        Map<String, Object> short_ = new HashMap<>();
        short_.put("nome", "Beatriz Lima");
        short_.put("email", email);
        short_.put("whatsapp", "(11) 90000-0000");
        short_.put("consentimento", true);

        ApiClient.Response response = new ApiClient(port).post("/api/public/lista-de-espera", short_, null);

        assertThat(response.status()).as(response.raw()).isEqualTo(201);
        assertThat(sqlString("select tamanho_equipe is null and faixa_clientes is null and ferramenta is null "
                + "from lista_espera where email = '" + email + "'")).isEqualTo("t");
        assertThat(sqlString("select whatsapp from lista_espera where email = '" + email + "'")).isEqualTo("(11) 90000-0000");
    }

    @Test
    void joiningTwiceWithTheSameEmailAnswersTheSameAndKeepsOneRow() throws SQLException {
        String email = email();
        ApiClient client = new ApiClient(port);

        ApiClient.Response first = client.post("/api/public/lista-de-espera", lead(email), null);
        Map<String, Object> again = lead(email.toUpperCase());
        ApiClient.Response second = client.post("/api/public/lista-de-espera", again, null);

        assertThat(first.status()).isEqualTo(201);
        assertThat(second.status()).as("não revela quem já se inscreveu").isEqualTo(201);
        assertThat(sqlString("select count(*) from lista_espera where lower(email) = '" + email + "'")).isEqualTo("1");
    }

    @Test
    void invalidInputIsRefusedWithClearMessages() {
        ApiClient client = new ApiClient(port);

        Map<String, Object> badEmail = lead("isto-nao-e-email");
        ApiClient.Response noEmail = client.post("/api/public/lista-de-espera", badEmail, null);
        Map<String, Object> noConsent = lead(email());
        noConsent.put("consentimento", false);
        ApiClient.Response noConsentResponse = client.post("/api/public/lista-de-espera", noConsent, null);
        Map<String, Object> badTeam = lead(email());
        badTeam.put("equipe", "QUALQUER_COISA");
        ApiClient.Response badTeamResponse = client.post("/api/public/lista-de-espera", badTeam, null);

        assertThat(noEmail.status()).isEqualTo(400);
        assertThat(noConsentResponse.status()).isEqualTo(400);
        assertThat(noConsentResponse.raw()).contains("aceite que usemos seus dados");
        assertThat(badTeamResponse.status()).isEqualTo(400);
    }

    @Test
    void aFilledHiddenFieldMeansARobotAndNothingIsStored() throws SQLException {
        String email = email();
        Map<String, Object> robot = lead(email);
        robot.put("website", "http://spam.example");

        ApiClient.Response response = new ApiClient(port).post("/api/public/lista-de-espera", robot, null);

        assertThat(response.status()).as("o robô não descobre que foi barrado").isEqualTo(201);
        assertThat(sqlString("select count(*) from lista_espera where email = '" + email + "'")).isEqualTo("0");
    }

    @Test
    void theApplicationRoleCanOnlyInsertLeadsNeverReadOrChangeThem() throws SQLException {
        try (Connection db = connectAs("temandei_app", APP_PASSWORD); Statement s = db.createStatement()) {
            assertThatThrownBy(() -> s.executeQuery("select * from lista_espera")).isInstanceOf(SQLException.class)
                    .hasMessageContaining("permission denied");
            assertThatThrownBy(() -> s.executeUpdate("delete from lista_espera")).isInstanceOf(SQLException.class)
                    .hasMessageContaining("permission denied");
            assertThatThrownBy(() -> s.executeUpdate("update lista_espera set nome = 'x'")).isInstanceOf(SQLException.class)
                    .hasMessageContaining("permission denied");
        }
    }
}
