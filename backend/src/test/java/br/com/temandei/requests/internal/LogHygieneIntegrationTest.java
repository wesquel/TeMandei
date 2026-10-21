package br.com.temandei.requests.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.notifications.EmailSender;
import br.com.temandei.support.ApiClient;
import br.com.temandei.support.MutableClock;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.IThrowableProxy;
import ch.qos.logback.core.read.ListAppender;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.mail.MailSendException;

/**
 * Semana 8: o que a aplicacao escreve no log nao pode conter dado pessoal nem segredo. O teste liga um gravador em TODOS os
 * loggers, faz as coisas que costumam gerar log (login errado, cadastro repetido, corpo invalido, link invalido, webhook com
 * assinatura errada, e-mail que falha ao enviar com o endereco dentro da mensagem de erro, lembrete e onboarding que falham) com
 * valores-sentinela, e confere que nenhum deles aparece em nenhuma linha, nem na mensagem de uma excecao ou no rastro dela.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import({LogHygieneIntegrationTest.FailingMail.class, LogHygieneIntegrationTest.TestClock.class})
class LogHygieneIntegrationTest extends PostgresTestBase {

    @TestConfiguration
    static class FailingMail {
        /** Imita o SMTP real: a mensagem de erro leva o endereco do destinatario. */
        @Bean
        @Primary
        EmailSender failingEmailSender() {
            return message -> {
                throw new MailSendException("Failed messages: jakarta.mail.SendFailedException: Invalid Addresses; "
                        + "nested exception is: 550 5.1.1 <" + message.to() + "> user unknown");
            };
        }
    }

    @TestConfiguration
    static class TestClock {
        @Bean
        @Primary
        MutableClock hygieneClock() {
            return new MutableClock(Instant.now());
        }
    }

    @LocalServerPort
    int port;
    @Autowired
    MutableClock clock;
    @Autowired
    NotificationEngine engine;

    private final ListAppender<ILoggingEvent> appender = new ListAppender<>();
    private Logger root;
    private Level previousLevel;

    @BeforeEach
    void capture() {
        root = (Logger) LoggerFactory.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME);
        previousLevel = root.getLevel();
        root.setLevel(Level.INFO); // o que vai para producao
        appender.start();
        root.addAppender(appender);
    }

    @AfterEach
    void release() {
        root.detachAppender(appender);
        root.setLevel(previousLevel);
    }

    /** Tudo o que cada linha do log mostraria: mensagem, argumentos, mensagem da excecao, causas e rastro. */
    private String everythingLogged() {
        StringBuilder all = new StringBuilder();
        for (ILoggingEvent event : new ArrayList<>(appender.list)) {
            all.append(event.getFormattedMessage()).append('\n');
            for (IThrowableProxy t = event.getThrowableProxy(); t != null; t = t.getCause()) {
                all.append(t.getClassName()).append(": ").append(t.getMessage()).append('\n');
                for (var frame : t.getStackTraceElementProxyArray()) {
                    all.append(frame.getSTEAsString()).append('\n');
                }
            }
        }
        return all.toString();
    }

    private UUID officeIdOf(String email) {
        try (java.sql.Connection db = connectAs("temandei_system", SYSTEM_PASSWORD);
             java.sql.PreparedStatement ps = db.prepareStatement("select escritorio_id from usuario where email = ?")) {
            ps.setString(1, email);
            try (java.sql.ResultSet rs = ps.executeQuery()) {
                rs.next();
                return rs.getObject(1, UUID.class);
            }
        } catch (java.sql.SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void nothingPersonalOrSecretReachesTheLogsWhenThingsGoWrong() {
        String stamp = UUID.randomUUID().toString().substring(0, 8);
        String adminEmail = "dono.sentinela." + stamp + "@escritorio.com";
        String guestEmail = "convidado.sentinela." + stamp + "@escritorio.com";
        String clientEmail = "cliente.sentinela." + stamp + "@cliente.com";
        String clientName = "Padaria Sentinela " + stamp;
        String contactName = "Contato Sentinela " + stamp;
        String phone = "+5511987" + stamp.replaceAll("[^0-9]", "1").substring(0, 4) + "55";
        String wrongPassword = "Senha-Errada-Sentinela-" + stamp;

        ApiClient api = new ApiClient(port);
        // cadastro, repetido, e login errado (o e-mail e a senha digitada nao podem ir para o log)
        assertThat(api.post("/api/auth/register", Map.of("nomeEscritorio", "Escritório Sentinela " + stamp, "nome", "Dono Sentinela",
                "email", adminEmail, "senha", TestOffices.PASSWORD)).status()).isEqualTo(201);
        new ApiClient(port).post("/api/auth/register", Map.of("nomeEscritorio", "Outro", "nome", "Outro", "email", adminEmail,
                "senha", TestOffices.PASSWORD));
        new ApiClient(port).post("/api/auth/login", Map.of("email", adminEmail, "senha", wrongPassword));
        new ApiClient(port).post("/api/auth/login", Map.of("email", "nao.existe." + stamp + "@escritorio.com", "senha", wrongPassword));

        TestOffices.confirmEmail(adminEmail); // para o onboarding tambem tentar enviar
        // esqueci a senha com o SMTP falhando (a mensagem de erro traz o endereco) e um link de redefinicao invalido
        new ApiClient(port).post("/api/auth/senha/esqueci", Map.of("email", adminEmail));
        new ApiClient(port).post("/api/auth/senha/redefinir/" + "t".repeat(43), Map.of("senha", wrongPassword));
        new ApiClient(port).post("/api/auth/email/verificar/" + "t".repeat(43), null);

        // corpo invalido: o valor errado e o nome do cliente nao podem aparecer
        api.post("/api/clientes", Map.of("nome", clientName, "etiquetas", "isto-nao-e-lista-" + stamp, "contatos", "x"));
        api.post("/api/modelos", Map.of("nome", clientName, "categoria", "CATEGORIA-INVALIDA-" + stamp, "prazoPadraoDias", "abc", "itens", List.of()));

        // cliente, contato e solicitacao
        ApiClient.Response client = api.post("/api/clientes", Map.of("nome", clientName, "etiquetas", List.of(),
                "contatos", List.of(Map.of("nome", contactName, "email", clientEmail, "telefone", phone))));
        assertThat(client.status()).as(client.raw()).isEqualTo(201);
        ApiClient.Response template = api.post("/api/modelos", Map.of("nome", "Modelo " + stamp, "categoria", "OUTRO", "prazoPadraoDias", 7,
                "itens", List.of(Map.of("titulo", "Regime", "instrucao", "Qual", "tipo", "TEXTO", "obrigatorio", true))));
        ApiClient.Response request = api.post("/api/solicitacoes", Map.of("clienteId", client.text("id"), "modeloId", template.text("id")));
        assertThat(request.status()).as(request.raw()).isEqualTo(201);
        String link = request.text("link");
        String token = link.substring(link.lastIndexOf('/') + 1);

        // link invalido, link certo com item errado, webhook com assinatura errada
        new ApiClient(port).get("/api/public/r/" + token.substring(0, token.length() - 3) + "abc");
        new ApiClient(port).put("/api/public/r/" + token + "/itens/" + UUID.randomUUID() + "/resposta", Map.of("texto", "x"));
        new ApiClient(port).postRaw("/api/webhooks/gateway", "{\"id\":\"evt_" + stamp + "\"}", Map.of("X-Fake-Signature", "t=1,v1=errada"));
        new ApiClient(port).postRaw("/api/webhooks/email", "{\"Message\":\"" + clientEmail + "\"}", Map.of("X-Webhook-Secret", "errado"));

        // convite cujo e-mail falha ao enviar: a excecao do SMTP traz o endereco na mensagem
        ApiClient.Response invite = api.post("/api/usuarios/convites", Map.of("email", guestEmail, "papel", "COLAB"));
        assertThat(invite.status()).as(invite.raw()).isEqualTo(201);
        assertThat(invite.body().path("emailEnviado").asBoolean(true)).isFalse();

        // lembrete e onboarding que falham ao enviar
        UUID officeId = officeIdOf(adminEmail);
        engine.processOffice(officeId);
        clock.advance(java.time.Duration.ofDays(1));
        engine.processOffice(officeId);

        String logged = everythingLogged();
        assertThat(logged).as("o gravador de log nao pegou nada: o teste estaria provando o vazio").isNotBlank();
        for (String forbidden : List.of(adminEmail, guestEmail, clientEmail, clientName, contactName, phone, wrongPassword,
                TestOffices.PASSWORD, token, link)) {
            assertThat(logged).as("log contem \"" + forbidden + "\"").doesNotContain(forbidden);
        }
    }
}
