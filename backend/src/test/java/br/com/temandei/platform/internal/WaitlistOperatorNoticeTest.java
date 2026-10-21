package br.com.temandei.platform.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.notifications.EmailSender;
import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.RecordingEmailConfig;

import org.junit.jupiter.api.Test;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;

/** Semana 9: cada pessoa nova na lista de espera avisa o operador; repetida ou robo nao avisam, e a resposta e a mesma. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(RecordingEmailConfig.class)
@TestPropertySource(properties = "temandei.operator.email=operador@teste.com")
class WaitlistOperatorNoticeTest extends PostgresTestBase {

    @LocalServerPort
    int port;

    private static Map<String, Object> lead(String email) {
        Map<String, Object> body = new HashMap<>();
        body.put("nome", "Beatriz Lima");
        body.put("email", email);
        body.put("equipe", "DE_6_A_10");
        body.put("clientes", "DE_151_A_300");
        body.put("comoCobra", List.of("EMAIL"));
        body.put("consentimento", true);
        return body;
    }

    private static List<EmailSender.EmailMessage> noticesAbout(String email) {
        return RecordingEmailConfig.SENT.stream().filter(m -> m.to().equals("operador@teste.com") && m.textBody().contains(email)).toList();
    }

    @Test
    void aNewPersonOnTheListNotifiesTheOperatorOnceAndARepeatOrRobotDoesNot() {
        String email = "lead-" + UUID.randomUUID() + "@escritorio.com";
        ApiClient client = new ApiClient(port);

        assertThat(client.post("/api/public/lista-de-espera", lead(email), null).status()).isEqualTo(201);
        assertThat(noticesAbout(email)).hasSize(1);
        EmailSender.EmailMessage notice = noticesAbout(email).get(0);
        assertThat(notice.subject()).contains("lista de espera");
        assertThat(notice.textBody()).contains("Beatriz Lima", "DE_6_A_10", "DE_151_A_300", "EMAIL");

        assertThat(client.post("/api/public/lista-de-espera", lead(email.toUpperCase()), null).status()).as("mesma resposta").isEqualTo(201);
        assertThat(noticesAbout(email)).as("quem já estava na lista não avisa de novo").hasSize(1);

        String robotEmail = "robo-" + UUID.randomUUID() + "@escritorio.com";
        Map<String, Object> robot = lead(robotEmail);
        robot.put("website", "http://spam.example");
        assertThat(client.post("/api/public/lista-de-espera", robot, null).status()).isEqualTo(201);
        assertThat(noticesAbout(robotEmail)).as("o robô não gera aviso").isEmpty();
    }
}
