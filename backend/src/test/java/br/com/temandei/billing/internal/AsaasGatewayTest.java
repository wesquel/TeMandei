package br.com.temandei.billing.internal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.billing.GatewayException;
import br.com.temandei.billing.GatewayException.Kind;
import br.com.temandei.billing.InvalidWebhookException;
import br.com.temandei.billing.InvalidWebhookException.Reason;
import br.com.temandei.billing.PaymentGateway;
import br.com.temandei.billing.PaymentGateway.NewCustomer;
import br.com.temandei.billing.PaymentGateway.NewSubscription;
import br.com.temandei.billing.PaymentGateway.SubscriptionState;
import br.com.temandei.support.AsaasStub;

import tools.jackson.databind.json.JsonMapper;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** O adaptador do Asaas sozinho (sem Spring nem banco), conversando com o {@link AsaasStub} pela rede. */
class AsaasGatewayTest {

    private static final AsaasStub ASAAS = AsaasStub.instance();
    private static final JsonMapper JSON = JsonMapper.builder().build();

    private final AsaasGateway gateway = new AsaasGateway(JSON, AsaasStub.API_KEY, ASAAS.baseUrl(), AsaasStub.WEBHOOK_TOKEN);

    @BeforeEach
    void clean() {
        ASAAS.clearFailures();
    }

    private String subscription(String reference) {
        String customer = gateway.findOrCreateCustomer(new NewCustomer("Escritório " + reference, "a@b.com", "11222333000181", reference));
        return gateway.createSubscription(new NewSubscription(customer, "TeMandei - plano Essencial", 4900, LocalDate.parse("2026-11-02"), reference));
    }

    // ------------------------------------------------------------------------------ estado

    private static AsaasGateway.PaymentInfo charge(String status, String dueDate) {
        return new AsaasGateway.PaymentInfo(status, dueDate);
    }

    @Test
    void stateComesFromThePaymentsNotFromTheSubscriptionStatusAlone() {
        assertThat(AsaasGateway.stateOf(true, "ACTIVE", List.of(charge("RECEIVED", "2026-11-01")))).isEqualTo(SubscriptionState.CANCELED);
        assertThat(AsaasGateway.stateOf(false, "ACTIVE", List.of(charge("RECEIVED", "2026-11-01"), charge("OVERDUE", "2026-12-01"))))
                .as("fatura vencida vence tudo").isEqualTo(SubscriptionState.PAST_DUE);
        assertThat(AsaasGateway.stateOf(false, "ACTIVE", List.of(charge("RECEIVED", "2026-11-01"), charge("PENDING", "2026-12-01"))))
                .isEqualTo(SubscriptionState.ACTIVE);
        assertThat(AsaasGateway.stateOf(false, "ACTIVE", List.of(charge("CONFIRMED", "2026-11-01")))).isEqualTo(SubscriptionState.ACTIVE);
        assertThat(AsaasGateway.stateOf(false, "ACTIVE", List.of(charge("RECEIVED_IN_CASH", "2026-11-01")))).isEqualTo(SubscriptionState.ACTIVE);
        assertThat(AsaasGateway.stateOf(false, "ACTIVE", List.of(charge("PENDING", "2026-11-01")))).as("so a fatura do teste, ainda em aberto")
                .isEqualTo(SubscriptionState.TRIAL);
        assertThat(AsaasGateway.stateOf(false, "ACTIVE", List.of())).isEqualTo(SubscriptionState.TRIAL);
        // inativa ou expirada nao cancela (cancelar inicia a exclusao do escritorio): fica so leitura
        assertThat(AsaasGateway.stateOf(false, "INACTIVE", List.of(charge("RECEIVED", "2026-11-01")))).isEqualTo(SubscriptionState.PAST_DUE);
        assertThat(AsaasGateway.stateOf(false, "EXPIRED", List.of())).isEqualTo(SubscriptionState.PAST_DUE);
    }

    @Test
    void aRefundOrChargebackOfTheLatestDecidedChargeSuspendsAndALaterPaymentReactivates() {
        for (String reversed : List.of("REFUNDED", "REFUND_REQUESTED", "REFUND_IN_PROGRESS", "CHARGEBACK_REQUESTED", "CHARGEBACK_DISPUTE",
                "AWAITING_CHARGEBACK_REVERSAL")) {
            assertThat(AsaasGateway.stateOf(false, "ACTIVE", List.of(charge(reversed, "2026-11-01")))).as(reversed).isEqualTo(SubscriptionState.PAST_DUE);
        }
        // o estorno de uma cobranca antiga nao derruba quem pagou a seguinte
        assertThat(AsaasGateway.stateOf(false, "ACTIVE", List.of(charge("REFUNDED", "2026-11-01"), charge("RECEIVED", "2026-12-01"))))
                .isEqualTo(SubscriptionState.ACTIVE);
        // ...e o estorno da mais recente derruba, mesmo com uma paga antes
        assertThat(AsaasGateway.stateOf(false, "ACTIVE", List.of(charge("RECEIVED", "2026-11-01"), charge("REFUNDED", "2026-12-01"))))
                .isEqualTo(SubscriptionState.PAST_DUE);
        // chargeback revertido a favor da gente: a cobranca volta a "recebida" e a conta reativa
        assertThat(AsaasGateway.stateOf(false, "ACTIVE", List.of(charge("RECEIVED", "2026-11-01")))).isEqualTo(SubscriptionState.ACTIVE);
        // com o estorno da unica cobranca e outra so pendente, continua suspensa (nao volta ao "teste")
        assertThat(AsaasGateway.stateOf(false, "ACTIVE", List.of(charge("REFUNDED", "2026-11-01"), charge("PENDING", "2026-12-01"))))
                .isEqualTo(SubscriptionState.PAST_DUE);
    }

    @Test
    void fetchSubscriptionReadsTheStateAndTheNextDueDate() {
        String id = subscription("estado-" + UUID.randomUUID());
        assertThat(gateway.fetchSubscription(id).state()).isEqualTo(SubscriptionState.TRIAL);
        assertThat(gateway.fetchSubscription(id).nextDueDate()).isEqualTo(Instant.parse("2026-11-02T03:00:00Z"));

        ASAAS.markOverdue(id);
        assertThat(gateway.fetchSubscription(id).state()).isEqualTo(SubscriptionState.PAST_DUE);
        ASAAS.pay(id);
        assertThat(gateway.fetchSubscription(id).state()).isEqualTo(SubscriptionState.ACTIVE);

        gateway.cancelSubscription(id);
        assertThat(gateway.fetchSubscription(id).state()).isEqualTo(SubscriptionState.CANCELED);
    }

    @Test
    void anUnknownSubscriptionIsCanceledAndCancellingItTwiceIsHarmless() {
        assertThat(gateway.fetchSubscription("sub_que_nao_existe").state()).isEqualTo(SubscriptionState.CANCELED);
        gateway.cancelSubscription("sub_que_nao_existe");
    }

    // ------------------------------------------------------------------------------ cliente e fatura

    @Test
    void theCustomerIsFoundByTheOfficeReferenceInsteadOfBeingDuplicated() {
        String reference = "oficio-" + UUID.randomUUID();
        String first = gateway.findOrCreateCustomer(new NewCustomer("Escritório A", "a@b.com", "11222333000181", reference));
        String second = gateway.findOrCreateCustomer(new NewCustomer("Escritório A", "a@b.com", "11222333000181", reference));

        assertThat(second).isEqualTo(first);
        assertThat(ASAAS.customersOf(reference)).hasSize(1);
    }

    @Test
    void theInvoiceIsTheOverdueOneBeforeThePendingOne() {
        String id = subscription("fatura-" + UUID.randomUUID());
        assertThat(gateway.openInvoiceUrl(id)).get().asString().startsWith("https://sandbox.asaas.com/i/");

        ASAAS.markOverdue(id);
        String overdue = gateway.openInvoiceUrl(id).orElseThrow();
        assertThat(overdue).startsWith("https://sandbox.asaas.com/i/");

        ASAAS.pay(id);
        assertThat(gateway.openInvoiceUrl(id)).isEmpty();
    }

    @Test
    void everyCallCarriesTheKeyAndAUserAgentAndNeverTheDataOfACard() {
        String reference = "cabecalhos-" + UUID.randomUUID();
        subscription(reference);

        assertThat(ASAAS.requests("POST", "/customers").stream().filter(r -> r.body().contains(reference))).isNotEmpty()
                .allSatisfy(r -> assertThat(r.body()).doesNotContain("creditCard").doesNotContain("cardNumber"));
        // o stub devolve 401 sem a chave e 400 sem User-Agent; chegar aqui prova que os dois foram enviados
    }

    // ------------------------------------------------------------------------------ erros

    @Test
    void errorsAreSeparatedIntoRejectedAndUnavailable() {
        ASAAS.fail("POST", "/customers", 400, "{\"errors\":[{\"code\":\"invalid_object\",\"description\":\"CPF/CNPJ inválido.\"}]}", 1);
        assertThatThrownBy(() -> gateway.findOrCreateCustomer(new NewCustomer("A", "a@b.com", "11222333000181", "r-" + UUID.randomUUID())))
                .isInstanceOfSatisfying(GatewayException.class, e -> {
                    assertThat(e.kind()).isEqualTo(Kind.REJECTED);
                    assertThat(e.getMessage()).isEqualTo("CPF/CNPJ inválido.");
                });

        for (int status : new int[] {429, 500, 503}) {
            ASAAS.fail("GET", "/subscriptions/", status, "{}", 1);
            assertThatThrownBy(() -> gateway.fetchSubscription("sub_x")).isInstanceOfSatisfying(GatewayException.class,
                    e -> assertThat(e.kind()).isEqualTo(Kind.UNAVAILABLE));
        }

        ASAAS.fail("GET", "/subscriptions/", 401, "{\"errors\":[{\"description\":\"chave invalida\"}]}", 1);
        assertThatThrownBy(() -> gateway.fetchSubscription("sub_x")).isInstanceOfSatisfying(GatewayException.class, e -> {
            assertThat(e.kind()).isEqualTo(Kind.UNAVAILABLE);
            assertThat(e.getMessage()).doesNotContain("aact");
        });
    }

    @Test
    void aServerThatIsNotThereIsUnavailable() {
        AsaasGateway offline = new AsaasGateway(JSON, AsaasStub.API_KEY, "http://127.0.0.1:1/v3", AsaasStub.WEBHOOK_TOKEN);

        assertThatThrownBy(() -> offline.fetchSubscription("sub_x")).isInstanceOfSatisfying(GatewayException.class,
                e -> assertThat(e.kind()).isEqualTo(Kind.UNAVAILABLE));
    }

    @Test
    void withoutAKeyNothingTalksToAsaas() {
        AsaasGateway none = new AsaasGateway(JSON, "", ASAAS.baseUrl(), "");
        int before = ASAAS.requests().size();

        assertThat(none.configured()).isFalse();
        assertThatThrownBy(() -> none.fetchSubscription("sub_x")).isInstanceOfSatisfying(GatewayException.class,
                e -> assertThat(e.kind()).isEqualTo(Kind.NOT_CONFIGURED));
        assertThat(ASAAS.requests()).hasSize(before);
        assertThatThrownBy(() -> none.parseWebhook("{}", Map.of())).isInstanceOfSatisfying(InvalidWebhookException.class,
                e -> assertThat(e.reason()).isEqualTo(Reason.BAD_SIGNATURE));
    }

    @Test
    void theKeyAndTheAddressMustBelongToTheSameEnvironment() {
        AsaasGateway.checkEnvironment("$aact_hmlg_abc", AsaasGateway.SANDBOX_URL);
        AsaasGateway.checkEnvironment("$aact_prod_abc", "https://api.asaas.com/v3");
        AsaasGateway.checkEnvironment("$aact_hmlg_abc", "http://127.0.0.1:9999/v3");
        assertThatThrownBy(() -> AsaasGateway.checkEnvironment("$aact_prod_abc", AsaasGateway.SANDBOX_URL)).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> AsaasGateway.checkEnvironment("$aact_hmlg_abc", "https://api.asaas.com/v3")).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> AsaasGateway.checkEnvironment("chave-qualquer", AsaasGateway.SANDBOX_URL)).isInstanceOf(IllegalStateException.class);
    }

    // ------------------------------------------------------------------------------ webhook

    @Test
    void theWebhookIsReadFromTheAsaasFormatInBrasiliaTime() {
        PaymentGateway.GatewayEvent payment = gateway.parseWebhook(
                ASAAS.paymentWebhook("evt_1", "PAYMENT_RECEIVED", "sub_abc", Instant.parse("2026-10-19T15:00:00Z")),
                Map.of("Asaas-Access-Token", AsaasStub.WEBHOOK_TOKEN));
        assertThat(payment.eventId()).isEqualTo("evt_1");
        assertThat(payment.type()).isEqualTo("PAYMENT_RECEIVED");
        assertThat(payment.subscriptionId()).isEqualTo("sub_abc");
        assertThat(payment.occurredAt()).isEqualTo(Instant.parse("2026-10-19T15:00:00Z"));

        PaymentGateway.GatewayEvent deleted = gateway.parseWebhook(
                ASAAS.subscriptionWebhook("evt_2", "SUBSCRIPTION_DELETED", "sub_abc", Instant.parse("2026-10-19T15:00:00Z")),
                Map.of("asaas-access-token", AsaasStub.WEBHOOK_TOKEN));
        assertThat(deleted.subscriptionId()).isEqualTo("sub_abc");

        assertThat(AsaasGateway.parseTime("2026-10-19 12:00:00")).isEqualTo(Instant.parse("2026-10-19T15:00:00Z"));
        assertThat(AsaasGateway.parseTime("2026-10-19T15:00:00Z")).isEqualTo(Instant.parse("2026-10-19T15:00:00Z"));
    }

    @Test
    void aWebhookWithoutTheRightTokenIsRefusedEvenIfItsBodyIsValid() {
        String body = ASAAS.paymentWebhook("evt_3", "PAYMENT_RECEIVED", "sub_abc", Instant.parse("2026-10-19T15:00:00Z"));

        for (Map<String, String> headers : List.<Map<String, String>>of(Map.of(), Map.of("asaas-access-token", ""),
                Map.of("asaas-access-token", "outro"), Map.of("access_token", AsaasStub.WEBHOOK_TOKEN))) {
            assertThatThrownBy(() -> gateway.parseWebhook(body, headers)).isInstanceOfSatisfying(InvalidWebhookException.class,
                    e -> assertThat(e.reason()).isEqualTo(Reason.BAD_SIGNATURE));
        }
        // um token curto demais nunca vale (mesmo igual ao configurado)
        AsaasGateway weak = new AsaasGateway(JSON, AsaasStub.API_KEY, ASAAS.baseUrl(), "curto");
        assertThatThrownBy(() -> weak.parseWebhook(body, Map.of("asaas-access-token", "curto"))).isInstanceOf(InvalidWebhookException.class);
    }
}
