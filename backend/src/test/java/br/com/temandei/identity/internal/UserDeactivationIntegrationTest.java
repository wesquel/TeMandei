package br.com.temandei.identity.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.RecordingEmailConfig;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import org.junit.jupiter.api.Test;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;

/**
 * Semana 9: desativar e reativar usuarios da equipe. Desativar encerra as sessoes na hora, impede o login (so depois de acertar a
 * senha), libera a vaga do plano e some das listas de avisos; reativar confere a vaga de novo.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "temandei.billing.limit-users-and-storage=true") // ADR 0040: aqui o plano limita usuarios
@Import(RecordingEmailConfig.class)
class UserDeactivationIntegrationTest extends PostgresTestBase {

    @LocalServerPort
    int port;

    private record Member(ApiClient api, String email, String id) {
    }

    private Member addMember(Office office, String role) {
        String email = "membro-" + UUID.randomUUID() + "@teste.com";
        ApiClient.Response invite = office.api().post("/api/usuarios/convites", Map.of("email", email, "papel", role));
        assertThat(invite.status()).as(invite.raw()).isEqualTo(201);
        String link = invite.text("link");
        ApiClient guest = new ApiClient(port);
        ApiClient.Response accepted = guest.post("/api/convites/" + link.substring(link.lastIndexOf('/') + 1) + "/aceitar",
                Map.of("nome", "Caio Colab", "senha", TestOffices.PASSWORD));
        assertThat(accepted.status()).as(accepted.raw()).isEqualTo(201);
        return new Member(guest, email, accepted.body().path("usuario").path("id").asString(""));
    }

    private static boolean activeInTeam(Office office, String id) {
        return office.api().get("/api/usuarios").body().path("usuarios").valueStream()
                .filter(u -> u.path("id").asString("").equals(id)).findFirst().orElseThrow().path("ativo").asBoolean();
    }

    @Test
    void deactivatingEndsTheSessionsBlocksTheLoginAndFreesTheSeat() {
        Office office = TestOffices.newOffice(port);
        Member member = addMember(office, "COLAB");
        assertThat(member.api().get("/api/auth/me").status()).isEqualTo(200);
        // o plano Essencial tem 2 usuarios: o escritorio esta cheio
        assertThat(office.api().post("/api/usuarios/convites", Map.of("email", "outro-" + UUID.randomUUID() + "@teste.com", "papel", "COLAB"))
                .status()).isEqualTo(409);

        assertThat(office.api().post("/api/usuarios/" + member.id() + "/desativar", null).status()).isEqualTo(204);

        assertThat(member.api().get("/api/auth/me").status()).as("a sessao dele caiu na hora").isEqualTo(401);
        ApiClient.Response rightPassword = new ApiClient(port).post("/api/auth/login", Map.of("email", member.email(), "senha", TestOffices.PASSWORD));
        assertThat(rightPassword.status()).isEqualTo(403);
        assertThat(rightPassword.text("code")).isEqualTo("CONTA_DESATIVADA");
        ApiClient.Response wrongPassword = new ApiClient(port).post("/api/auth/login", Map.of("email", member.email(), "senha", "senha-errada-123"));
        assertThat(wrongPassword.status()).as("quem erra a senha nao descobre que a conta esta desativada").isEqualTo(401);
        assertThat(wrongPassword.text("code")).isEqualTo("CREDENCIAIS_INVALIDAS");
        assertThat(new ApiClient(port).post("/api/auth/senha/esqueci", Map.of("email", member.email())).status()).isEqualTo(202);
        assertThat(RecordingEmailConfig.SENT.stream().filter(m -> m.to().equalsIgnoreCase(member.email()) && m.subject().contains("Redefinir")))
                .as("conta desativada nao recebe link de redefinicao").isEmpty();

        assertThat(activeInTeam(office, member.id())).isFalse();
        assertThat(office.api().post("/api/usuarios/convites", Map.of("email", "outro-" + UUID.randomUUID() + "@teste.com", "papel", "COLAB"))
                .status()).as("a vaga voltou").isEqualTo(201);
    }

    @Test
    void reactivatingNeedsASeatAndBringsTheAccessBack() {
        Office office = TestOffices.newOffice(port);
        Member member = addMember(office, "COLAB");
        office.api().post("/api/usuarios/" + member.id() + "/desativar", null);
        // outro convite ocupa a vaga liberada
        assertThat(office.api().post("/api/usuarios/convites", Map.of("email", "outro-" + UUID.randomUUID() + "@teste.com", "papel", "COLAB"))
                .status()).isEqualTo(201);

        ApiClient.Response full = office.api().post("/api/usuarios/" + member.id() + "/reativar", null);
        assertThat(full.status()).isEqualTo(409);
        assertThat(full.text("code")).isEqualTo("LIMITE_DE_USUARIOS");
        assertThat(activeInTeam(office, member.id())).isFalse();

        // com o plano maior, cabe
        assertThat(office.api().post("/api/assinatura/plano", Map.of("plano", "PROFISSIONAL")).status()).isEqualTo(200);
        assertThat(office.api().post("/api/usuarios/" + member.id() + "/reativar", null).status()).isEqualTo(204);
        assertThat(activeInTeam(office, member.id())).isTrue();
        assertThat(new ApiClient(port).post("/api/auth/login", Map.of("email", member.email(), "senha", TestOffices.PASSWORD)).status()).isEqualTo(200);
        // repetir nao muda nada
        assertThat(office.api().post("/api/usuarios/" + member.id() + "/reativar", null).status()).isEqualTo(204);
    }

    @Test
    void nobodyDeactivatesThemselvesAndCollaboratorsCannotDeactivateAnyone() {
        Office office = TestOffices.newOffice(port);
        Member member = addMember(office, "COLAB");
        String adminId = office.api().get("/api/auth/me").body().path("usuario").path("id").asString("");

        ApiClient.Response self = office.api().post("/api/usuarios/" + adminId + "/desativar", null);
        assertThat(self.status()).isEqualTo(409);
        assertThat(self.text("code")).isEqualTo("NAO_DESATIVAR_A_SI_MESMO");
        assertThat(member.api().post("/api/usuarios/" + adminId + "/desativar", null).status()).isEqualTo(403);
        assertThat(member.api().post("/api/usuarios/" + member.id() + "/desativar", null).status()).isEqualTo(403);
        assertThat(office.api().get("/api/auth/me").status()).isEqualTo(200);
    }

    private long activeAdmins(String someMemberEmail) throws SQLException {
        try (Connection db = connectAs("temandei_system", SYSTEM_PASSWORD); Statement s = db.createStatement();
             ResultSet rows = s.executeQuery("select count(*) from usuario where papel = 'ADMIN' and desativado_em is null and escritorio_id = "
                     + "(select escritorio_id from usuario where lower(email) = lower('" + someMemberEmail + "'))")) {
            rows.next();
            return rows.getLong(1);
        }
    }

    /** O guarda do "ultimo administrador ativo" so e alcancavel quando dois administradores se desativam ao mesmo tempo. */
    @Test
    void twoAdministratorsDeactivatingEachOtherAtTheSameTimeNeverLeaveTheOfficeWithoutOne() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            for (int round = 0; round < 6; round++) {
                Office office = TestOffices.newOffice(port);
                assertThat(office.api().post("/api/assinatura/plano", Map.of("plano", "PROFISSIONAL")).status()).isEqualTo(200);
                Member second = addMember(office, "ADMIN");
                String firstId = office.api().get("/api/auth/me").body().path("usuario").path("id").asString("");
                CountDownLatch go = new CountDownLatch(1);
                Future<Integer> firstOnSecond = pool.submit(() -> {
                    go.await();
                    return office.api().post("/api/usuarios/" + second.id() + "/desativar", null).status();
                });
                Future<ApiClient.Response> secondOnFirst = pool.submit(() -> {
                    go.await();
                    return second.api().post("/api/usuarios/" + firstId + "/desativar", null);
                });
                go.countDown();
                int a = firstOnSecond.get();
                ApiClient.Response b = secondOnFirst.get();

                assertThat(List.of(a, b.status())).as("round " + round + ": nunca os dois dão certo").isNotEqualTo(List.of(204, 204));
                assertThat(activeAdmins(office.email())).as("round " + round + ": sobra pelo menos um administrador").isGreaterThanOrEqualTo(1);
                if (b.status() == 409) {
                    assertThat(b.text("code")).isEqualTo("ULTIMO_ADMINISTRADOR");
                }
            }
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void anAdministratorCanBeDeactivatedWhileAnotherRemainsAndTheOtherOfficeCannotTouchAnyone() {
        Office office = TestOffices.newOffice(port);
        assertThat(office.api().post("/api/assinatura/plano", Map.of("plano", "PROFISSIONAL")).status()).isEqualTo(200);
        Member second = addMember(office, "ADMIN");
        Office stranger = TestOffices.newOffice(port);

        assertThat(stranger.api().post("/api/usuarios/" + second.id() + "/desativar", null).status()).isEqualTo(404);
        assertThat(stranger.api().post("/api/usuarios/" + second.id() + "/reativar", null).status()).isEqualTo(404);
        assertThat(stranger.api().post("/api/usuarios/" + UUID.randomUUID() + "/desativar", null).status()).isEqualTo(404);
        assertThat(activeInTeam(office, second.id())).isTrue();

        // o segundo administrador desativa o primeiro: sobra ele
        assertThat(second.api().post("/api/usuarios/" + office.api().get("/api/auth/me").body().path("usuario").path("id").asString("")
                + "/desativar", null).status()).isEqualTo(204);
        assertThat(office.api().get("/api/auth/me").status()).isEqualTo(401);
        assertThat(second.api().get("/api/usuarios").status()).isEqualTo(200);
    }
}
