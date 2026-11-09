package br.com.temandei.identity.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import br.com.temandei.notifications.EmailSender.EmailMessage;
import br.com.temandei.support.ApiClient;
import br.com.temandei.support.MutableClock;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.RecordingEmailConfig;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.beans.factory.annotation.Autowired;

/**
 * Semana 9: esqueci a senha, trocar a senha, confirmar o e-mail e as sessoes ativas. O relogio e controlado para provar a
 * validade dos links (1 hora) e o intervalo minimo entre pedidos.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import({RecordingEmailConfig.class, AccountIntegrationTest.TestClock.class})
class AccountIntegrationTest extends PostgresTestBase {

    private static final String NEW_PASSWORD = "Outra-senha-forte-2026";

    @TestConfiguration
    static class TestClock {
        @Bean
        @Primary
        MutableClock accountClock() {
            return new MutableClock(Instant.now());
        }
    }

    @LocalServerPort
    int port;
    @Autowired
    MutableClock clock;

    @BeforeEach
    void realNow() {
        clock.set(Instant.now());
    }

    // ------------------------------------------------------------------------------------------ apoio

    private ApiClient anonymous() {
        return new ApiClient(port);
    }

    private ApiClient.Response login(String email, String password) {
        return anonymous().post("/api/auth/login", Map.of("email", email, "senha", password));
    }

    private static List<EmailMessage> mailsTo(String address, String subjectPart) {
        return RecordingEmailConfig.SENT.stream()
                .filter(m -> m.to().equalsIgnoreCase(address) && m.subject().contains(subjectPart)).toList();
    }

    private static String tokenIn(EmailMessage mail, String path) {
        Matcher m = Pattern.compile(Pattern.quote(path) + "([\\w-]+)").matcher(mail.textBody());
        assertThat(m.find()).as(mail.textBody()).isTrue();
        return m.group(1);
    }

    private String requestReset(String email) {
        int before = mailsTo(email, "Redefinir a sua senha").size();
        assertThat(anonymous().post("/api/auth/senha/esqueci", Map.of("email", email)).status()).isEqualTo(202);
        List<EmailMessage> mails = mailsTo(email, "Redefinir a sua senha");
        assertThat(mails).hasSize(before + 1);
        return tokenIn(mails.getLast(), "/redefinir-senha/");
    }

    // ---------------------------------------------------------------------------------- esqueci a senha

    @Test
    void forgotPasswordAnswersTheSameForKnownAndUnknownAccountsAndOnlyMailsTheKnownOne() {
        Office office = TestOffices.newOffice(port);
        String stranger = "ninguem-" + UUID.randomUUID() + "@teste.com";

        ApiClient.Response known = anonymous().post("/api/auth/senha/esqueci", Map.of("email", office.email()));
        ApiClient.Response unknown = anonymous().post("/api/auth/senha/esqueci", Map.of("email", stranger));

        assertThat(known.status()).isEqualTo(202);
        assertThat(unknown.status()).isEqualTo(202);
        assertThat(known.raw()).isEqualTo(unknown.raw());
        assertThat(mailsTo(office.email(), "Redefinir a sua senha")).hasSize(1);
        assertThat(mailsTo(stranger, "")).isEmpty();
        EmailMessage mail = mailsTo(office.email(), "Redefinir a sua senha").getFirst();
        assertThat(mail.textBody()).contains("60 minutos").contains("só pode ser usado uma vez").contains("/redefinir-senha/");
        assertThat(mail.htmlBody()).as("o mesmo e-mail em HTML, com o botao").contains(">Escolher uma senha nova</a>", "/redefinir-senha/", "60 minutos");
        assertThat(anonymous().post("/api/auth/senha/esqueci", Map.of("email", "isto-nao-e-email")).status()).isEqualTo(400);
    }

    @Test
    void theResetLinkSetsANewPasswordOnceEndsOtherSessionsAndWarnsTheOwner() {
        Office office = TestOffices.newOffice(port);
        ApiClient stillLoggedIn = office.api();
        assertThat(stillLoggedIn.get("/api/auth/me").status()).isEqualTo(200);
        String token = requestReset(office.email());

        assertThat(anonymous().get("/api/auth/senha/redefinir/" + token).status()).isEqualTo(204);
        // senha fraca: recusa, e o link continua valendo para outra tentativa
        ApiClient.Response weak = anonymous().post("/api/auth/senha/redefinir/" + token, Map.of("senha", "12345"));
        assertThat(weak.status()).isEqualTo(400);
        assertThat(weak.text("code")).isEqualTo("SENHA_FRACA");
        assertThat(anonymous().get("/api/auth/senha/redefinir/" + token).status()).isEqualTo(204);

        assertThat(anonymous().post("/api/auth/senha/redefinir/" + token, Map.of("senha", NEW_PASSWORD)).status()).isEqualTo(204);

        assertThat(login(office.email(), TestOffices.PASSWORD).status()).as("a senha antiga morreu").isEqualTo(401);
        assertThat(login(office.email(), NEW_PASSWORD).status()).isEqualTo(200);
        assertThat(stillLoggedIn.get("/api/auth/me").status()).as("a sessao que ja existia foi encerrada").isEqualTo(401);
        ApiClient.Response again = anonymous().post("/api/auth/senha/redefinir/" + token, Map.of("senha", "Mais-uma-senha-2026"));
        assertThat(again.status()).isEqualTo(404);
        assertThat(again.text("code")).isEqualTo("LINK_INVALIDO");
        assertThat(anonymous().get("/api/auth/senha/redefinir/" + token).status()).isEqualTo(404);
        EmailMessage warning = mailsTo(office.email(), "foi alterada").getLast();
        assertThat(warning.textBody()).contains("todos os outros aparelhos foram desconectados").contains("/esqueci-senha");
        assertThat(warning.htmlBody()).contains(">Redefinir a senha</a>", "/esqueci-senha");
    }

    @Test
    void aResetAlsoUnlocksAnAccountThatWasLockedByWrongPasswords() {
        Office office = TestOffices.newOffice(port);
        ApiClient.Response last = null;
        for (int i = 0; i < 6; i++) {
            last = login(office.email(), "senha-errada-" + i);
        }
        assertThat(last.status()).isEqualTo(429);
        assertThat(login(office.email(), TestOffices.PASSWORD).status()).as("travada, ate com a senha certa").isEqualTo(429);

        String token = requestReset(office.email());
        assertThat(anonymous().post("/api/auth/senha/redefinir/" + token, Map.of("senha", NEW_PASSWORD)).status()).isEqualTo(204);

        assertThat(login(office.email(), NEW_PASSWORD).status()).isEqualTo(200);
    }

    @Test
    void theResetLinkExpiresAfterOneHourAndAnInvalidOneLooksLikeAnyOther() {
        Office office = TestOffices.newOffice(port);
        String token = requestReset(office.email());
        clock.advance(Duration.ofMinutes(61));

        ApiClient.Response expired = anonymous().get("/api/auth/senha/redefinir/" + token);
        ApiClient.Response garbage = anonymous().get("/api/auth/senha/redefinir/" + "x".repeat(43));
        assertThat(expired.status()).isEqualTo(404);
        assertThat(expired.text("code")).isEqualTo(garbage.text("code"));
        assertThat(expired.text("detail")).isEqualTo(garbage.text("detail"));
        assertThat(anonymous().post("/api/auth/senha/redefinir/" + token, Map.of("senha", NEW_PASSWORD)).status()).isEqualTo(404);
        assertThat(anonymous().get("/api/auth/senha/redefinir/curto").status()).isEqualTo(404);
        assertThat(login(office.email(), TestOffices.PASSWORD).status()).as("nada mudou").isEqualTo(200);
    }

    @Test
    void requestsAreThrottledPerAccountAndANewLinkKillsTheOldOne() {
        Office office = TestOffices.newOffice(port);
        String first = requestReset(office.email());

        // segundo pedido no mesmo minuto: resposta igual, nenhum e-mail novo
        assertThat(anonymous().post("/api/auth/senha/esqueci", Map.of("email", office.email())).status()).isEqualTo(202);
        assertThat(mailsTo(office.email(), "Redefinir a sua senha")).hasSize(1);

        clock.advance(Duration.ofSeconds(61));
        String second = requestReset(office.email());
        assertThat(second).isNotEqualTo(first);
        assertThat(anonymous().get("/api/auth/senha/redefinir/" + first).status()).as("o link anterior morreu").isEqualTo(404);
        assertThat(anonymous().get("/api/auth/senha/redefinir/" + second).status()).isEqualTo(204);

        // no maximo 5 por hora
        for (int i = 0; i < 6; i++) {
            clock.advance(Duration.ofSeconds(61));
            anonymous().post("/api/auth/senha/esqueci", Map.of("email", office.email()));
        }
        assertThat(mailsTo(office.email(), "Redefinir a sua senha").size()).isLessThanOrEqualTo(5);
    }

    @Test
    void aResetLinkAlsoProvesTheEmailBelongsToTheOwner() {
        Office office = TestOffices.newUnverifiedOffice(port);
        assertThat(office.api().get("/api/auth/me").body().path("usuario").path("emailVerificado").asBoolean()).isFalse();
        String token = requestReset(office.email());
        assertThat(anonymous().post("/api/auth/senha/redefinir/" + token, Map.of("senha", NEW_PASSWORD)).status()).isEqualTo(204);

        ApiClient session = anonymous();
        assertThat(session.post("/api/auth/login", Map.of("email", office.email(), "senha", NEW_PASSWORD)).body()
                .path("usuario").path("emailVerificado").asBoolean()).isTrue();
    }

    // ----------------------------------------------------------------------------------- trocar a senha

    @Test
    void changingThePasswordNeedsTheCurrentOneKeepsThisSessionAndEndsTheOthers() {
        Office office = TestOffices.newOffice(port);
        ApiClient other = anonymous();
        assertThat(other.post("/api/auth/login", Map.of("email", office.email(), "senha", TestOffices.PASSWORD)).status()).isEqualTo(200);

        ApiClient.Response wrong = office.api().post("/api/auth/senha/alterar", Map.of("senhaAtual", "errada-errada-1", "senhaNova", NEW_PASSWORD));
        assertThat(wrong.status()).isEqualTo(401);
        assertThat(wrong.text("code")).isEqualTo("SENHA_INCORRETA");
        assertThat(office.api().post("/api/auth/senha/alterar", Map.of("senhaAtual", TestOffices.PASSWORD, "senhaNova", "123")).text("code"))
                .isEqualTo("SENHA_FRACA");
        assertThat(office.api().post("/api/auth/senha/alterar", Map.of("senhaAtual", TestOffices.PASSWORD, "senhaNova", TestOffices.PASSWORD)).status())
                .as("a senha nova tem que ser outra").isEqualTo(400);

        assertThat(office.api().post("/api/auth/senha/alterar", Map.of("senhaAtual", TestOffices.PASSWORD, "senhaNova", NEW_PASSWORD)).status())
                .isEqualTo(204);

        assertThat(office.api().get("/api/auth/me").status()).as("esta sessao continua").isEqualTo(200);
        assertThat(other.get("/api/auth/me").status()).as("a outra foi encerrada").isEqualTo(401);
        assertThat(login(office.email(), TestOffices.PASSWORD).status()).isEqualTo(401);
        assertThat(login(office.email(), NEW_PASSWORD).status()).isEqualTo(200);
        assertThat(mailsTo(office.email(), "foi alterada")).hasSize(1);
        assertThat(anonymous().post("/api/auth/senha/alterar", Map.of("senhaAtual", "x", "senhaNova", NEW_PASSWORD)).status()).isEqualTo(401);
    }

    // ---------------------------------------------------------------------------------- confirmar e-mail

    @Test
    void theSignUpMailConfirmsTheAddressOnceAndResendingIsLimited() {
        Office office = TestOffices.newUnverifiedOffice(port);
        List<EmailMessage> sent = mailsTo(office.email(), "Confirme o seu e-mail");
        assertThat(sent).hasSize(1);
        assertThat(sent.getFirst().textBody()).contains("3 dias").contains("/verificar-email/");
        assertThat(sent.getFirst().htmlBody()).contains(">Confirmar meu e-mail</a>", "/verificar-email/");

        // reenviar logo depois do cadastro: limitado a um por minuto
        ApiClient.Response tooSoon = office.api().post("/api/auth/email/reenviar", null);
        assertThat(tooSoon.status()).isEqualTo(429);
        clock.advance(Duration.ofSeconds(61));
        assertThat(office.api().post("/api/auth/email/reenviar", null).status()).isEqualTo(204);
        List<EmailMessage> after = mailsTo(office.email(), "Confirme o seu e-mail");
        assertThat(after).hasSize(2);
        String oldToken = tokenIn(sent.getFirst(), "/verificar-email/");
        String token = tokenIn(after.getLast(), "/verificar-email/");
        assertThat(anonymous().post("/api/auth/email/verificar/" + oldToken, null).status()).as("o link anterior morreu").isEqualTo(404);

        assertThat(anonymous().post("/api/auth/email/verificar/" + token, null).status()).isEqualTo(204);
        assertThat(office.api().get("/api/auth/me").body().path("usuario").path("emailVerificado").asBoolean()).isTrue();
        assertThat(anonymous().post("/api/auth/email/verificar/" + token, null).status()).as("uso unico").isEqualTo(404);
        int count = mailsTo(office.email(), "Confirme o seu e-mail").size();
        assertThat(office.api().post("/api/auth/email/reenviar", null).status()).isEqualTo(204);
        assertThat(mailsTo(office.email(), "Confirme o seu e-mail")).as("ja confirmado: nada a reenviar").hasSize(count);
    }

    @Test
    void theVerificationLinkExpiresAfterThreeDays() {
        Office office = TestOffices.newUnverifiedOffice(port);
        String token = tokenIn(mailsTo(office.email(), "Confirme o seu e-mail").getFirst(), "/verificar-email/");
        clock.advance(Duration.ofDays(3).plusMinutes(1));
        assertThat(anonymous().post("/api/auth/email/verificar/" + token, null).status()).isEqualTo(404);
    }

    @Test
    void anInvitedUserHasAlreadyProvedTheEmailByAcceptingTheInvite() {
        Office office = TestOffices.newOffice(port);
        String guest = "convidado-" + UUID.randomUUID() + "@teste.com";
        ApiClient.Response invite = office.api().post("/api/usuarios/convites", Map.of("email", guest, "papel", "COLAB"));
        String link = invite.text("link");
        ApiClient guestClient = anonymous();
        ApiClient.Response accepted = guestClient.post("/api/convites/" + link.substring(link.lastIndexOf('/') + 1) + "/aceitar",
                Map.of("nome", "Caio", "senha", TestOffices.PASSWORD));
        assertThat(accepted.status()).isEqualTo(201);
        assertThat(accepted.body().path("usuario").path("emailVerificado").asBoolean()).isTrue();
    }

    // ------------------------------------------------------------------------------------------ sessoes

    @Test
    void theSessionListShowsEachDeviceMarksTheCurrentOneAndNeverTheRealSessionId() {
        Office office = TestOffices.newOffice(port);
        ApiClient phone = anonymous().withUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1");
        assertThat(phone.post("/api/auth/login", Map.of("email", office.email(), "senha", TestOffices.PASSWORD)).status()).isEqualTo(200);

        ApiClient.Response list = phone.get("/api/auth/sessoes");
        assertThat(list.status()).isEqualTo(200);
        assertThat(list.body().size()).isEqualTo(2);
        var first = list.body().get(0);
        assertThat(first.path("atual").asBoolean()).as("a atual vem primeiro").isTrue();
        assertThat(first.path("dispositivo").asString("")).isEqualTo("Safari em iOS");
        assertThat(list.body().get(1).path("atual").asBoolean()).isFalse();
        assertThat(first.path("ip").asString("")).isNotBlank();
        assertThat(first.path("id").asString("")).hasSize(24);
        String sessionCookie = phone.cookie("SESSION");
        assertThat(list.raw()).doesNotContain(sessionCookie == null ? "SEM-COOKIE" : sessionCookie);
    }

    @Test
    void endingOtherSessionsOneByOneOrAllAtOnce() {
        Office office = TestOffices.newOffice(port);
        ApiClient second = anonymous();
        ApiClient third = anonymous();
        second.post("/api/auth/login", Map.of("email", office.email(), "senha", TestOffices.PASSWORD));
        third.post("/api/auth/login", Map.of("email", office.email(), "senha", TestOffices.PASSWORD));

        var sessions = office.api().get("/api/auth/sessoes").body();
        assertThat(sessions.size()).isEqualTo(3);
        String currentHandle = sessions.valueStream().filter(s -> s.path("atual").asBoolean()).findFirst().orElseThrow().path("id").asString("");
        String otherHandle = sessions.valueStream().filter(s -> !s.path("atual").asBoolean()).findFirst().orElseThrow().path("id").asString("");

        assertThat(office.api().delete("/api/auth/sessoes/" + currentHandle).status()).as("a atual sai por /logout").isEqualTo(404);
        assertThat(office.api().delete("/api/auth/sessoes/" + "0".repeat(24)).status()).isEqualTo(404);
        assertThat(office.api().delete("/api/auth/sessoes/" + otherHandle).status()).isEqualTo(204);
        assertThat(office.api().get("/api/auth/sessoes").body().size()).isEqualTo(2);

        ApiClient.Response all = office.api().post("/api/auth/sessoes/encerrar-outras", null);
        assertThat(all.body().path("encerradas").asInt()).isEqualTo(1);
        assertThat(office.api().get("/api/auth/sessoes").body().size()).isEqualTo(1);
        assertThat(office.api().get("/api/auth/me").status()).isEqualTo(200);
        assertThat(second.get("/api/auth/me").status() == 401 || third.get("/api/auth/me").status() == 401).isTrue();
    }

    @Test
    void oneUserCannotListOrEndTheSessionsOfAnother() {
        Office a = TestOffices.newOffice(port);
        Office b = TestOffices.newOffice(port);
        String handleOfA = a.api().get("/api/auth/sessoes").body().get(0).path("id").asString("");

        assertThat(b.api().delete("/api/auth/sessoes/" + handleOfA).status()).isEqualTo(404);
        assertThat(b.api().get("/api/auth/sessoes").raw()).doesNotContain(handleOfA);
        assertThat(a.api().get("/api/auth/me").status()).isEqualTo(200);
        assertThat(anonymous().get("/api/auth/sessoes").status()).isEqualTo(401);
        assertThat(anonymous().post("/api/auth/sessoes/encerrar-outras", null).status()).isEqualTo(401);
    }

    // -------------------------------------------------------------------------------- perfil e troca de e-mail

    @Test
    void theProfileShowsTheNameAndEmailStateAndTheNameCanBeChangedWithoutLoggingOutAgain() {
        Office office = TestOffices.newOffice(port);
        ApiClient.Response profile = office.api().get("/api/conta/perfil");
        assertThat(profile.status()).isEqualTo(200);
        assertThat(profile.text("email")).isEqualTo(office.email());
        assertThat(profile.body().path("emailVerificado").asBoolean()).isTrue();
        assertThat(profile.text("papel")).isEqualTo("ADMIN");

        ApiClient.Response renamed = office.api().put("/api/conta/perfil", Map.of("nome", "  Ana da Silva  "));
        assertThat(renamed.status()).isEqualTo(200);
        assertThat(renamed.text("nome")).isEqualTo("Ana da Silva");
        assertThat(office.api().get("/api/auth/me").body().path("usuario").path("nome").asString("")).isEqualTo("Ana da Silva");
        assertThat(office.api().put("/api/conta/perfil", Map.of("nome", "   ")).status()).isEqualTo(400);
        assertThat(anonymous().get("/api/conta/perfil").status()).isEqualTo(401);
    }

    @Test
    void changingTheEmailNeedsThePasswordAndOnlyHappensWhenTheNewAddressOpensTheLink() {
        Office office = TestOffices.newOffice(port);
        Office other = TestOffices.newOffice(port);
        String fresh = "novo-" + UUID.randomUUID() + "@teste.com";

        assertThat(office.api().post("/api/conta/email", Map.of("novoEmail", fresh, "senha", "errada-errada-1")).status()).isEqualTo(401);
        assertThat(office.api().post("/api/conta/email", Map.of("novoEmail", office.email(), "senha", TestOffices.PASSWORD)).status()).isEqualTo(409);
        ApiClient.Response taken = office.api().post("/api/conta/email", Map.of("novoEmail", other.email(), "senha", TestOffices.PASSWORD));
        assertThat(taken.status()).isEqualTo(409);
        assertThat(taken.text("code")).isEqualTo("EMAIL_JA_CADASTRADO");

        assertThat(office.api().post("/api/conta/email", Map.of("novoEmail", fresh, "senha", TestOffices.PASSWORD)).status()).isEqualTo(202);
        assertThat(office.api().get("/api/conta/perfil").text("email")).as("nada muda antes do link").isEqualTo(office.email());
        EmailMessage toNew = mailsTo(fresh, "novo e-mail").getFirst();
        assertThat(toNew.textBody()).contains("/confirmar-novo-email/").contains("3 dias");
        assertThat(toNew.htmlBody()).contains(">Confirmar o novo e-mail</a>", "/confirmar-novo-email/");
        EmailMessage notice = mailsTo(office.email(), "trocar o e-mail").getFirst();
        assertThat(notice.textBody()).contains("n***@teste.com").doesNotContain(fresh);
        assertThat(notice.htmlBody()).contains("n***@teste.com", ">Redefinir a senha</a>").doesNotContain(fresh);
        assertThat(office.api().post("/api/conta/email", Map.of("novoEmail", "outro-" + UUID.randomUUID() + "@teste.com", "senha", TestOffices.PASSWORD))
                .status()).as("um pedido por minuto").isEqualTo(429);

        String token = tokenIn(toNew, "/confirmar-novo-email/");
        ApiClient stillLoggedIn = office.api();
        assertThat(anonymous().post("/api/auth/email/trocar/" + token, null).status()).isEqualTo(204);

        assertThat(stillLoggedIn.get("/api/auth/me").status()).as("todas as sessoes caem").isEqualTo(401);
        assertThat(login(office.email(), TestOffices.PASSWORD).status()).as("o e-mail antigo nao entra mais").isEqualTo(401);
        ApiClient.Response login = login(fresh, TestOffices.PASSWORD);
        assertThat(login.status()).isEqualTo(200);
        assertThat(login.body().path("usuario").path("emailVerificado").asBoolean()).isTrue();
        assertThat(anonymous().post("/api/auth/email/trocar/" + token, null).status()).as("uso unico").isEqualTo(404);
        assertThat(mailsTo(office.email(), "foi alterado")).hasSize(1);
    }

    @Test
    void anEmailTakenWhileTheChangeLinkWaitedMakesTheLinkFailWithoutChangingAnything() {
        Office office = TestOffices.newOffice(port);
        String wanted = "disputado-" + UUID.randomUUID() + "@teste.com";
        assertThat(office.api().post("/api/conta/email", Map.of("novoEmail", wanted, "senha", TestOffices.PASSWORD)).status()).isEqualTo(202);
        String token = tokenIn(mailsTo(wanted, "novo e-mail").getFirst(), "/confirmar-novo-email/");
        // outro escritorio se cadastra com esse endereco antes de o link ser aberto
        ApiClient squatter = anonymous();
        assertThat(squatter.post("/api/auth/register", Map.of("nomeEscritorio", "Outro", "nome", "Outro", "email", wanted,
                "senha", TestOffices.PASSWORD)).status()).isEqualTo(201);

        assertThat(anonymous().post("/api/auth/email/trocar/" + token, null).status()).isEqualTo(409);
        assertThat(office.api().get("/api/conta/perfil").text("email")).isEqualTo(office.email());
    }

    @Test
    void deviceDescriptionsAreShortAndReadable() {
        assertThat(SessionService.describeDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36"))
                .isEqualTo("Chrome em Windows");
        assertThat(SessionService.describeDevice("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120.0 Safari/537.36 Edg/120.0"))
                .isEqualTo("Edge em Windows");
        assertThat(SessionService.describeDevice("Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0")).isEqualTo("Firefox em Linux");
        assertThat(SessionService.describeDevice("Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36"))
                .isEqualTo("Chrome em Android");
        assertThat(SessionService.describeDevice(null)).isEqualTo("Dispositivo desconhecido");
        assertThat(SessionService.describeDevice("curl/8.0")).isEqualTo("Navegador");
    }
}
