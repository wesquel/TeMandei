package br.com.temandei.notifications.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import br.com.temandei.notifications.EmailFeedback;

import tools.jackson.databind.json.JsonMapper;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;

/**
 * O retorno de e-mail do jeito que o SNS entrega: usuario e senha no endereco (Authorization: Basic), o envelope do SNS e a mensagem
 * de confirmacao da assinatura, que so pode abrir enderecos do proprio SNS.
 */
class EmailFeedbackControllerTest {

    private static final String SECRET = "segredo-de-teste-1234567890";
    private static final String SNS_URL = "https://sns.sa-east-1.amazonaws.com/?Action=ConfirmSubscription&Token=abc";
    private static final String COMPLAINT = """
            {"notificationType":"Complaint","complaint":{"complainedRecipients":[{"emailAddress":"Ana@Teste.com"}],\
            "complaintFeedbackType":"abuse"},"mail":{"messageId":"msg-1"}}""";

    private final JsonMapper json = JsonMapper.builder().build();
    private final List<Object> events = new ArrayList<>();
    private final List<URI> confirmed = new ArrayList<>();

    private EmailFeedbackController controller(String secret, SnsSubscriptionConfirmer confirmer) {
        return new EmailFeedbackController(json, events::add, confirmer, secret);
    }

    private EmailFeedbackController controller() {
        return controller(SECRET, confirmed::add);
    }

    private static String basic(String user, String password) {
        return "Basic " + Base64.getEncoder().encodeToString((user + ":" + password).getBytes(StandardCharsets.UTF_8));
    }

    private String envelope(String message) {
        return json.writeValueAsString(Map.of("Type", "Notification", "MessageId", "id-1", "Message", message));
    }

    private String confirmation(String subscribeUrl) {
        return json.writeValueAsString(Map.of("Type", "SubscriptionConfirmation", "SubscribeURL", subscribeUrl));
    }

    @Test
    void withoutASecretTheRouteDoesNotExist() {
        assertThat(controller("", confirmed::add).receive(SECRET, null, null, COMPLAINT).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(events).isEmpty();
    }

    @Test
    void wrongOrMissingCredentialsAreRefused() {
        EmailFeedbackController c = controller();
        assertThat(c.receive(null, null, null, COMPLAINT).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(c.receive("errado", null, null, COMPLAINT).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(c.receive(null, basic("sns", "errado"), null, COMPLAINT).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(c.receive(null, "Basic nao-e-base64!!", null, COMPLAINT).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(c.receive(null, "Basic " + Base64.getEncoder().encodeToString("sem-dois-pontos".getBytes(StandardCharsets.UTF_8)), null,
                COMPLAINT).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(c.receive(null, "Bearer " + SECRET, null, COMPLAINT).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(events).isEmpty();
    }

    @Test
    void theRefusalChallengesWithBasicSoSnsSendsTheCredentialsFromTheAddress() {
        assertThat(controller().receive(null, null, "SubscriptionConfirmation", confirmation(SNS_URL)).getHeaders().getFirst("WWW-Authenticate"))
                .startsWith("Basic realm=");
        assertThat(confirmed).isEmpty();
    }

    @Test
    void theSecretInTheHeaderStillWorks() {
        assertThat(controller().receive(SECRET, null, null, COMPLAINT).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(events).singleElement().isInstanceOfSatisfying(EmailFeedback.class, f -> {
            assertThat(f.kind()).isEqualTo(EmailFeedback.Kind.COMPLAINT);
            assertThat(f.addresses()).containsExactly("ana@teste.com");
        });
    }

    @Test
    void theSecretAsTheBasicPasswordWorksWhateverTheUserIs() {
        assertThat(controller().receive(null, basic("sns", SECRET), "Notification", envelope(COMPLAINT)).getStatusCode())
                .isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(events).singleElement().isInstanceOfSatisfying(EmailFeedback.class,
                f -> assertThat(f.providerMessageId()).isEqualTo("msg-1"));
    }

    @Test
    void aSubscriptionConfirmationOpensTheSnsLinkAndPublishesNothing() {
        assertThat(controller().receive(null, basic("sns", SECRET), "SubscriptionConfirmation", confirmation(SNS_URL)).getStatusCode())
                .isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(confirmed).containsExactly(URI.create(SNS_URL));
        assertThat(events).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "http://sns.sa-east-1.amazonaws.com/?Token=abc",
            "https://evil.example.com/?Token=abc",
            "https://sns.sa-east-1.amazonaws.com.evil.com/?Token=abc",
            "https://usuario:senha@sns.sa-east-1.amazonaws.com/?Token=abc",
            "https://sns.sa-east-1.amazonaws.com:8443/?Token=abc",
            "https://169.254.169.254/latest/meta-data/",
            "",
            "isto nao e um endereco"})
    void aSubscriptionConfirmationOnlyOpensHttpsAddressesOfSns(String address) {
        assertThat(controller().receive(null, basic("sns", SECRET), "SubscriptionConfirmation", confirmation(address)).getStatusCode())
                .isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(confirmed).isEmpty();
    }

    @Test
    void aConfirmationWithoutTheLinkFieldIsRefused() {
        assertThat(controller().receive(null, basic("sns", SECRET), "SubscriptionConfirmation", "{\"Type\":\"SubscriptionConfirmation\"}")
                .getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(confirmed).isEmpty();
    }

    @Test
    void whenSnsDoesNotConfirmTheAnswerIsNotSuccessSoSnsTriesAgain() {
        EmailFeedbackController c = controller(SECRET, url -> {
            throw new IllegalStateException("fora do ar");
        });
        assertThat(c.receive(null, basic("sns", SECRET), "SubscriptionConfirmation", confirmation(SNS_URL)).getStatusCode())
                .isEqualTo(HttpStatus.BAD_GATEWAY);
    }

    @Test
    void anUnsubscribeConfirmationIsIgnored() {
        assertThat(controller().receive(null, basic("sns", SECRET), "UnsubscribeConfirmation", confirmation(SNS_URL)).getStatusCode())
                .isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(confirmed).isEmpty();
        assertThat(events).isEmpty();
    }

    @Test
    void aBodyThatIsNotJsonIsABadRequest() {
        assertThat(controller().receive(SECRET, null, "Notification", "isto nao e json {").getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(events).isEmpty();
    }
}
