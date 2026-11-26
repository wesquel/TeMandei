package br.com.temandei.billing.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.UUID;

import br.com.temandei.support.ApiClient;
import br.com.temandei.support.PostgresTestBase;
import br.com.temandei.support.TestOffices;
import br.com.temandei.support.TestOffices.Office;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;

import tools.jackson.databind.JsonNode;

/**
 * ADR 0040: por padrao os planos NAO limitam usuarios nem armazenamento (so clientes ativos). O interruptor
 * {@code temandei.billing.limit-users-and-storage} desligado e o estado normal; os testes dos limites ligam o interruptor por conta propria.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class UnlimitedUsersAndStorageIntegrationTest extends PostgresTestBase {

    @LocalServerPort
    int port;

    private static boolean absent(JsonNode node) {
        return node.isMissingNode() || node.isNull();
    }

    @Test
    void anOfficeCanInviteMorePeopleThanTheOldPlanLimitAndNothingBlocksIt() {
        Office office = TestOffices.newOffice(port);

        // o plano Essencial tinha 2 usuarios (contando convites): aqui o terceiro, o quarto e o quinto convites tambem passam
        for (int i = 0; i < 5; i++) {
            ApiClient.Response invite = office.api().post("/api/usuarios/convites",
                    Map.of("email", "colega-" + UUID.randomUUID() + "@teste.com", "papel", "COLAB"));
            assertThat(invite.status()).as("convite " + (i + 1) + ": " + invite.raw()).isEqualTo(201);
        }
    }

    @Test
    void theSubscriptionScreenShowsOnlyTheClientLimitAndThePlansCarryNoUserOrStorageNumbers() {
        Office office = TestOffices.newOffice(port);

        ApiClient.Response subscription = office.api().get("/api/assinatura");

        assertThat(subscription.status()).isEqualTo(200);
        JsonNode usage = subscription.body().path("uso");
        assertThat(usage.path("clientes").path("limite").asInt()).as("o limite de clientes ativos continua").isGreaterThan(0);
        assertThat(absent(usage.path("usuarios"))).as("sem medidor de usuarios").isTrue();
        assertThat(absent(usage.path("armazenamento"))).as("sem medidor de armazenamento").isTrue();
        assertThat(absent(subscription.body().path("plano").path("usuarios"))).isTrue();
        assertThat(absent(subscription.body().path("plano").path("armazenamentoMb"))).isTrue();
        subscription.body().path("planos").forEach(plan -> {
            assertThat(plan.path("clientesAtivos").asInt()).as(plan.path("codigo").asString()).isGreaterThan(0);
            assertThat(absent(plan.path("usuarios"))).isTrue();
            assertThat(absent(plan.path("armazenamentoMb"))).isTrue();
        });
    }

    @Test
    void thePublicPlansKeepThePriceAndTheClientLimitWithoutUserOrStorageNumbers() {
        ApiClient.Response plans = new ApiClient(port).get("/api/public/planos");

        assertThat(plans.status()).isEqualTo(200);
        assertThat(plans.body().get(0).path("precoCentavos").asInt()).isEqualTo(4900);
        assertThat(plans.body().get(0).path("clientesAtivos").asInt()).isEqualTo(50);
        plans.body().forEach(plan -> {
            assertThat(absent(plan.path("usuarios"))).isTrue();
            assertThat(absent(plan.path("armazenamentoMb"))).isTrue();
        });
    }
}
