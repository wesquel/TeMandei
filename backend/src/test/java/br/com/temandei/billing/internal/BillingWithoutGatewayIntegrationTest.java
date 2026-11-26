package br.com.temandei.billing.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import org.junit.jupiter.api.Test;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

/** Ambiente sem chave do Asaas (o padrao dos testes e do desenvolvimento sem o arquivo de segredos): so o teste gratis. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class BillingWithoutGatewayIntegrationTest extends PostgresTestBase {

    @LocalServerPort
    int port;

    @Test
    void withoutAnAsaasKeyTheTrialWorksAndSubscribingSaysPaymentIsUnavailable() {
        Office office = TestOffices.newOffice(port);
        assertThat(office.api().post("/api/auth/login", Map.of("email", office.email(), "senha", TestOffices.PASSWORD)).status()).isEqualTo(200);

        var view = office.api().get("/api/assinatura");
        assertThat(view.status()).isEqualTo(200);
        assertThat(view.text("status")).isEqualTo("TRIAL");
        assertThat(view.body().path("pagamentoDisponivel").asBoolean(true)).isFalse();

        assertThat(office.api().put("/api/assinatura/dados-de-cobranca", Map.of("documento", "11.222.333/0001-81")).status()).isEqualTo(200);
        var subscribe = office.api().post("/api/assinatura/assinar", Map.of("plano", "ESSENCIAL"));
        assertThat(subscribe.status()).isEqualTo(503);
        assertThat(subscribe.text("code")).isEqualTo("PAGAMENTO_INDISPONIVEL");
        assertThat(office.api().get("/api/assinatura").text("status")).isEqualTo("TRIAL");
    }

    @Test
    void thePlansArePublicAndComeFromTheTableInOrder() {
        var plans = new br.com.temandei.support.ApiClient(port).get("/api/public/planos");

        assertThat(plans.status()).isEqualTo(200);
        assertThat(plans.body().size()).isGreaterThanOrEqualTo(3);
        assertThat(plans.body().get(0).path("codigo").asString("")).isEqualTo("ESSENCIAL");
        assertThat(plans.body().get(0).path("precoCentavos").asInt()).isEqualTo(4900);
        assertThat(plans.body().get(0).path("clientesAtivos").asInt()).isEqualTo(50);
        assertThat(plans.body().get(0).path("armazenamentoMb").isNull() || plans.body().get(0).path("armazenamentoMb").isMissingNode())
                .as("os planos nao limitam armazenamento (ADR 0040)").isTrue();
        assertThat(plans.body().get(1).path("precoCentavos").asInt()).isGreaterThan(plans.body().get(0).path("precoCentavos").asInt());
    }

    @Test
    void theWebhookIsRefusedWhenNoTokenIsConfigured() {
        var response = new br.com.temandei.support.ApiClient(port).postRaw("/api/webhooks/gateway",
                "{\"id\":\"e\",\"event\":\"PAYMENT_RECEIVED\",\"dateCreated\":\"2026-10-19 12:00:00\"}", Map.of("asaas-access-token", "qualquer-coisa"));

        assertThat(response.status()).isEqualTo(401);
    }
}
