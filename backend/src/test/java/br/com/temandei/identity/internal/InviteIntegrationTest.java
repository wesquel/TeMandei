package br.com.temandei.identity.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.RecordingEmailConfig;

import org.junit.jupiter.api.Test;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(RecordingEmailConfig.class)
class InviteIntegrationTest extends PostgresTestBase {

    private static final String PASSWORD = "Cafe-com-leite-2026";

    @LocalServerPort
    int port;

    private ApiClient client() {
        return new ApiClient(port);
    }

    private static String newEmail() {
        return "u-" + UUID.randomUUID() + "@teste.com";
    }

    private record Admin(ApiClient api, String email) {
    }

    private Admin newAdmin() {
        ApiClient api = client();
        String email = newEmail();
        ApiClient.Response response = api.post("/api/auth/register", Map.of(
                "nomeEscritorio", "Escritório Convites", "nome", "Ana Admin", "email", email, "senha", PASSWORD));
        assertThat(response.status()).isEqualTo(201);
        return new Admin(api, email);
    }

    private ApiClient.Response invite(Admin admin, String email, String papel) {
        return admin.api().post("/api/usuarios/convites", Map.of("email", email, "papel", papel));
    }

    private static String tokenOf(ApiClient.Response created) {
        String link = created.text("link");
        return link.substring(link.lastIndexOf('/') + 1);
    }

    /** Convida e aceita; devolve o cliente HTTP ja logado como o convidado. */
    private ApiClient acceptedCollaborator(Admin admin, String email) {
        String token = tokenOf(invite(admin, email, "COLAB"));
        ApiClient guest = client();
        ApiClient.Response accepted = guest.post("/api/convites/" + token + "/aceitar",
                Map.of("nome", "Caio Colaborador", "senha", PASSWORD));
        assertThat(accepted.status()).as(accepted.raw()).isEqualTo(201);
        return guest;
    }

    @Test
    void adminInvitesAndTheEmailCarriesTheLinkButTheDatabaseOnlyKeepsTheHash() throws SQLException {
        Admin admin = newAdmin();
        String guestEmail = newEmail();

        ApiClient.Response created = invite(admin, guestEmail, "COLAB");

        assertThat(created.status()).as(created.raw()).isEqualTo(201);
        assertThat(created.text("link")).startsWith("http://localhost:4200/convite/");
        assertThat(created.body().path("emailEnviado").asBoolean()).isTrue();
        var email = RecordingEmailConfig.lastTo(guestEmail);
        assertThat(email).isNotNull();
        assertThat(email.subject()).contains("convidou você para o TeMandei");
        assertThat(email.textBody()).contains(created.text("link")).contains("colaborador").contains("Escritório Convites");
        assertThat(email.htmlBody()).as("o convite tambem vai em HTML, com o botao para o mesmo link")
                .contains("href=\"" + created.text("link") + "\"", ">Criar a minha senha</a>", ">colaborador</td>", ">Escritório Convites</td>");

        String token = tokenOf(created);
        String stored = systemQuery("select token_hash from convite where email = ?", guestEmail);
        assertThat(stored).hasSize(64).isNotEqualTo(token).doesNotContain(token);
    }

    @Test
    void teamListShowsUsersAndPendingInvites() {
        Admin admin = newAdmin();
        String guestEmail = newEmail();
        invite(admin, guestEmail, "ADMIN");

        ApiClient.Response team = admin.api().get("/api/usuarios");

        assertThat(team.status()).isEqualTo(200);
        assertThat(team.body().path("usuarios").size()).isEqualTo(1);
        assertThat(team.body().path("usuarios").get(0).path("email").asString("")).isEqualTo(admin.email());
        assertThat(team.body().path("convites").size()).isEqualTo(1);
        assertThat(team.body().path("convites").get(0).path("email").asString("")).isEqualTo(guestEmail);
        assertThat(team.raw()).doesNotContain("senha").doesNotContain("token");
    }

    @Test
    void acceptingCreatesTheUserWithAFullSessionAndTheInviteIsSingleUse() {
        Admin admin = newAdmin();
        String guestEmail = newEmail();
        String token = tokenOf(invite(admin, guestEmail, "COLAB"));

        ApiClient guest = client();
        ApiClient.Response info = guest.get("/api/convites/" + token);
        assertThat(info.status()).isEqualTo(200);
        assertThat(info.text("escritorioNome")).isEqualTo("Escritório Convites");
        assertThat(info.text("email")).isEqualTo(guestEmail);

        ApiClient.Response accepted = guest.post("/api/convites/" + token + "/aceitar",
                Map.of("nome", "Caio Colaborador", "senha", PASSWORD));
        assertThat(accepted.status()).isEqualTo(201);
        assertThat(accepted.text("status")).isEqualTo("OK");
        assertThat(accepted.body().path("usuario").path("papel").asString("")).isEqualTo("COLAB");
        assertThat(guest.get("/api/auth/me").status()).isEqualTo(200);

        // Depois do aceite o convidado entra normalmente, e o mesmo link deixa de valer.
        assertThat(client().post("/api/auth/login", Map.of("email", guestEmail, "senha", PASSWORD)).text("status"))
                .isEqualTo("OK");
        ApiClient.Response again = client().post("/api/convites/" + token + "/aceitar",
                Map.of("nome", "Outro", "senha", PASSWORD));
        assertThat(again.status()).isEqualTo(404);
        assertThat(again.text("code")).isEqualTo("CONVITE_INVALIDO");
        assertThat(client().get("/api/convites/" + token).status()).isEqualTo(404);
    }

    @Test
    void weakPasswordOnAcceptIsRefusedAndTheInviteRemainsValid() {
        Admin admin = newAdmin();
        String token = tokenOf(invite(admin, newEmail(), "COLAB"));

        ApiClient.Response weak = client().post("/api/convites/" + token + "/aceitar",
                Map.of("nome", "Caio", "senha", "1234567890"));

        assertThat(weak.status()).isEqualTo(400);
        assertThat(weak.text("code")).isEqualTo("SENHA_FRACA");
        assertThat(client().get("/api/convites/" + token).status()).isEqualTo(200);
    }

    @Test
    void collaboratorsCannotInviteOrSeeTheTeam() {
        Admin admin = newAdmin();
        ApiClient collaborator = acceptedCollaborator(admin, newEmail());

        assertThat(collaborator.get("/api/usuarios").status()).isEqualTo(403);
        assertThat(collaborator.post("/api/usuarios/convites", Map.of("email", newEmail(), "papel", "COLAB")).status())
                .isEqualTo(403);
    }

    @Test
    void revokedAndExpiredInvitesAreInvalid() throws SQLException {
        Admin admin = newAdmin();

        ApiClient.Response revoked = invite(admin, newEmail(), "COLAB");
        assertThat(admin.api().delete("/api/usuarios/convites/" + revoked.text("id")).status()).isEqualTo(204);
        assertThat(client().get("/api/convites/" + tokenOf(revoked)).status()).isEqualTo(404);

        String expiredEmail = newEmail();
        String expiredToken = tokenOf(invite(admin, expiredEmail, "COLAB"));
        systemExecute("update convite set expira_em = now() - interval '1 minute' where email = ?", expiredEmail);
        assertThat(client().get("/api/convites/" + expiredToken).status()).isEqualTo(404);
        assertThat(client().post("/api/convites/" + expiredToken + "/aceitar",
                Map.of("nome", "X", "senha", PASSWORD)).status()).isEqualTo(404);
    }

    @Test
    void resendingInvalidatesThePreviousLinkForTheSameEmail() {
        Admin admin = newAdmin();
        String guestEmail = newEmail();

        String first = tokenOf(invite(admin, guestEmail, "COLAB"));
        String second = tokenOf(invite(admin, guestEmail, "COLAB"));

        assertThat(first).isNotEqualTo(second);
        assertThat(client().get("/api/convites/" + first).status()).isEqualTo(404);
        assertThat(client().get("/api/convites/" + second).status()).isEqualTo(200);
        assertThat(admin.api().get("/api/usuarios").body().path("convites").size()).isEqualTo(1);
    }

    @Test
    void invitingSomeoneWhoAlreadyHasAnAccountIsRefused() {
        Admin first = newAdmin();
        Admin second = newAdmin();

        // Mesmo escritorio e escritorio diferente: o e-mail de uma conta existente nao pode ser convidado.
        ApiClient.Response sameOffice = invite(first, first.email(), "COLAB");
        ApiClient.Response otherOffice = invite(first, second.email(), "COLAB");

        assertThat(sameOffice.status()).isEqualTo(409);
        assertThat(otherOffice.status()).isEqualTo(409);
        assertThat(otherOffice.text("code")).isEqualTo("EMAIL_JA_CADASTRADO");
    }

    @Test
    void anOfficeCannotSeeOrRevokeAnotherOfficesInvites() {
        Admin a = newAdmin();
        Admin b = newAdmin();
        ApiClient.Response inviteOfA = invite(a, newEmail(), "COLAB");

        assertThat(b.api().delete("/api/usuarios/convites/" + inviteOfA.text("id")).status()).isEqualTo(404);
        assertThat(b.api().get("/api/usuarios").body().path("convites").size()).isZero();
        assertThat(client().get("/api/convites/" + tokenOf(inviteOfA)).status()).as("o convite de A continua valido").isEqualTo(200);
    }

    @Test
    void unknownOrMalformedTokensAreAlwaysNotFound() {
        assertThat(client().get("/api/convites/" + "x".repeat(43)).status()).isEqualTo(404);
        assertThat(client().get("/api/convites/curto").status()).isEqualTo(404);
        assertThat(client().post("/api/convites/" + "y".repeat(43) + "/aceitar",
                Map.of("nome", "X", "senha", PASSWORD)).status()).isEqualTo(404);
    }

    private static String systemQuery(String sql, String email) throws SQLException {
        try (Connection c = connectAs("temandei_system", SYSTEM_PASSWORD); PreparedStatement ps = c.prepareStatement(sql)) {
            ps.setString(1, email);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() ? rs.getString(1) : null;
            }
        }
    }

    private static void systemExecute(String sql, String email) throws SQLException {
        try (Connection c = connectAs("temandei_system", SYSTEM_PASSWORD); PreparedStatement ps = c.prepareStatement(sql)) {
            ps.setString(1, email);
            ps.executeUpdate();
        }
    }
}
