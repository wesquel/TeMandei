package br.com.temandei.requests.internal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.util.List;

import br.com.temandei.requests.internal.StateMachines.Actor;
import br.com.temandei.requests.internal.StateMachines.ItemState;
import br.com.temandei.requests.internal.StateMachines.ItemStatus;
import br.com.temandei.requests.internal.StateMachines.RequestStatus;
import br.com.temandei.shared.web.ApiException;

import org.junit.jupiter.api.Test;

/** As tabelas de transicao do item e da solicitacao, sem banco: tudo que nao esta permitido e recusado. */
class StateMachinesTest {

    private static ItemState item(ItemStatus status, boolean required) {
        return new ItemState(status, required);
    }

    @Test
    void theClientCanSendRemoveAndMarkNotApplicableButNeverTouchAnAcceptedItem() {
        assertThat(StateMachines.allowed(ItemStatus.PENDENTE, ItemStatus.ENVIADO, Actor.CLIENTE)).isTrue();
        assertThat(StateMachines.allowed(ItemStatus.ENVIADO, ItemStatus.PENDENTE, Actor.CLIENTE)).isTrue();
        assertThat(StateMachines.allowed(ItemStatus.PENDENTE, ItemStatus.NAO_SE_APLICA, Actor.CLIENTE)).isTrue();
        assertThat(StateMachines.allowed(ItemStatus.CORRECAO_PEDIDA, ItemStatus.ENVIADO, Actor.CLIENTE)).isTrue();
        assertThat(StateMachines.allowed(ItemStatus.NAO_SE_APLICA, ItemStatus.ENVIADO, Actor.CLIENTE)).isTrue();

        for (ItemStatus other : ItemStatus.values()) {
            if (other != ItemStatus.ACEITO) {
                assertThat(StateMachines.allowed(ItemStatus.ACEITO, other, Actor.CLIENTE)).as("aceito -> " + other).isFalse();
            }
        }
        assertThat(StateMachines.allowed(ItemStatus.ENVIADO, ItemStatus.ACEITO, Actor.CLIENTE)).as("cliente nao aceita").isFalse();
        assertThat(StateMachines.allowed(ItemStatus.ENVIADO, ItemStatus.CORRECAO_PEDIDA, Actor.CLIENTE)).isFalse();
    }

    @Test
    void theOfficeAcceptsOrRequestsCorrectionOnlyOnWhatWasSent() {
        assertThat(StateMachines.allowed(ItemStatus.ENVIADO, ItemStatus.ACEITO, Actor.ESCRITORIO)).isTrue();
        assertThat(StateMachines.allowed(ItemStatus.ENVIADO, ItemStatus.CORRECAO_PEDIDA, Actor.ESCRITORIO)).isTrue();
        assertThat(StateMachines.allowed(ItemStatus.NAO_SE_APLICA, ItemStatus.ACEITO, Actor.ESCRITORIO)).isTrue();
        assertThat(StateMachines.allowed(ItemStatus.NAO_SE_APLICA, ItemStatus.CORRECAO_PEDIDA, Actor.ESCRITORIO)).isTrue();
        assertThat(StateMachines.allowed(ItemStatus.ACEITO, ItemStatus.ENVIADO, Actor.ESCRITORIO)).as("desfazer aceite").isTrue();

        assertThat(StateMachines.allowed(ItemStatus.PENDENTE, ItemStatus.ACEITO, Actor.ESCRITORIO)).as("nada foi enviado").isFalse();
        assertThat(StateMachines.allowed(ItemStatus.PENDENTE, ItemStatus.CORRECAO_PEDIDA, Actor.ESCRITORIO)).isFalse();
        assertThat(StateMachines.allowed(ItemStatus.CORRECAO_PEDIDA, ItemStatus.ENVIADO, Actor.ESCRITORIO))
                .as("so o cliente reenvia").isFalse();
    }

    @Test
    void anIllegalMoveBecomesAConflictWithAStableCode() {
        assertThatThrownBy(() -> StateMachines.requireItemMove(ItemStatus.ACEITO, ItemStatus.PENDENTE, Actor.CLIENTE))
                .isInstanceOf(ApiException.class).hasMessageContaining("já aceitou")
                .extracting(e -> ((ApiException) e).code()).isEqualTo("TRANSICAO_INVALIDA");
        StateMachines.requireItemMove(ItemStatus.ENVIADO, ItemStatus.ENVIADO, Actor.CLIENTE); // ficar igual nao e movimento
    }

    @Test
    void theRequestStatusIsDerivedFromTheItems() {
        assertThat(StateMachines.derive(List.of(item(ItemStatus.PENDENTE, true), item(ItemStatus.PENDENTE, false))))
                .isEqualTo(RequestStatus.ABERTA);
        assertThat(StateMachines.derive(List.of(item(ItemStatus.ENVIADO, true), item(ItemStatus.PENDENTE, true))))
                .isEqualTo(RequestStatus.PARCIAL);
        assertThat(StateMachines.derive(List.of(item(ItemStatus.ENVIADO, true), item(ItemStatus.PENDENTE, false))))
                .as("o opcional pendente nao impede de completar").isEqualTo(RequestStatus.COMPLETA);
        assertThat(StateMachines.derive(List.of(item(ItemStatus.ACEITO, true), item(ItemStatus.NAO_SE_APLICA, true))))
                .isEqualTo(RequestStatus.COMPLETA);
        assertThat(StateMachines.derive(List.of(item(ItemStatus.ACEITO, true), item(ItemStatus.CORRECAO_PEDIDA, true))))
                .as("pedir correcao reabre o andamento").isEqualTo(RequestStatus.PARCIAL);
    }

    @Test
    void aCorrectionOnAnOptionalItemKeepsTheRequestFromBeingComplete() {
        List<ItemState> items = List.of(item(ItemStatus.ACEITO, true), item(ItemStatus.CORRECAO_PEDIDA, false));

        assertThat(StateMachines.derive(items)).as("o cliente precisa ver que falta corrigir").isEqualTo(RequestStatus.PARCIAL);
        assertThat(StateMachines.derive(List.of(item(ItemStatus.ACEITO, true), item(ItemStatus.ENVIADO, false))))
                .as("corrigido, volta a completa").isEqualTo(RequestStatus.COMPLETA);
        assertThat(StateMachines.canConclude(StateMachines.derive(items), items)).isFalse();
    }

    @Test
    void aRequestWithOnlyOptionalItemsNeedsSomeProgressToBeComplete() {
        assertThat(StateMachines.derive(List.of(item(ItemStatus.PENDENTE, false)))).isEqualTo(RequestStatus.ABERTA);
        assertThat(StateMachines.derive(List.of(item(ItemStatus.ENVIADO, false)))).isEqualTo(RequestStatus.COMPLETA);
    }

    @Test
    void theOfficeCanOnlyConcludeACompleteRequestWithEveryRequiredItemAccepted() {
        List<ItemState> reviewed = List.of(item(ItemStatus.ACEITO, true), item(ItemStatus.NAO_SE_APLICA, true),
                item(ItemStatus.PENDENTE, false));
        List<ItemState> unreviewed = List.of(item(ItemStatus.ACEITO, true), item(ItemStatus.ENVIADO, true));

        assertThat(StateMachines.canConclude(RequestStatus.COMPLETA, reviewed)).isTrue();
        assertThat(StateMachines.canConclude(RequestStatus.COMPLETA, unreviewed)).isFalse();
        assertThat(StateMachines.canConclude(RequestStatus.PARCIAL, reviewed)).isFalse();
        assertThat(StateMachines.canConclude(RequestStatus.CONCLUIDA, reviewed)).isFalse();
    }

    @Test
    void lateIsDerivedFromTheDeadlineAndOnlyForRequestsStillInProgress() {
        LocalDate today = LocalDate.of(2026, 10, 16);

        assertThat(StateMachines.late(RequestStatus.ABERTA, today.minusDays(1), today)).isTrue();
        assertThat(StateMachines.late(RequestStatus.PARCIAL, today.minusDays(5), today)).isTrue();
        assertThat(StateMachines.late(RequestStatus.PARCIAL, today, today)).as("vence hoje nao e atrasada").isFalse();
        assertThat(StateMachines.late(RequestStatus.COMPLETA, today.minusDays(5), today)).isFalse();
        assertThat(StateMachines.late(RequestStatus.CONCLUIDA, today.minusDays(5), today)).isFalse();
    }

    @Test
    void stalledIsLateForAtLeastTheConfiguredNumberOfDaysAndNothingElse() {
        LocalDate today = LocalDate.of(2026, 10, 31);

        assertThat(StateMachines.stalled(RequestStatus.ABERTA, today.minusDays(30), today, 30)).as("no dia exato").isTrue();
        assertThat(StateMachines.stalled(RequestStatus.PARCIAL, today.minusDays(100), today, 30)).isTrue();
        assertThat(StateMachines.stalled(RequestStatus.ABERTA, today.minusDays(29), today, 30)).as("um dia antes").isFalse();
        assertThat(StateMachines.stalled(RequestStatus.ABERTA, today.minusDays(7), today, 7)).as("o minimo permitido").isTrue();
        assertThat(StateMachines.stalled(RequestStatus.ABERTA, today, today, 7)).isFalse();
        assertThat(StateMachines.stalled(RequestStatus.COMPLETA, today.minusDays(100), today, 30)).as("completa espera revisao").isFalse();
        assertThat(StateMachines.stalled(RequestStatus.CONCLUIDA, today.minusDays(100), today, 30)).isFalse();
        assertThat(StateMachines.stalled(RequestStatus.ENCERRADA, today.minusDays(100), today, 30)).as("encerrada nao e parada").isFalse();
    }

    @Test
    void closedMeansConcludedOrClosedWithoutConclusionAndNeverLate() {
        LocalDate today = LocalDate.of(2026, 10, 31);

        assertThat(StateMachines.closed(RequestStatus.CONCLUIDA)).isTrue();
        assertThat(StateMachines.closed(RequestStatus.ENCERRADA)).isTrue();
        assertThat(List.of(RequestStatus.ABERTA, RequestStatus.PARCIAL, RequestStatus.COMPLETA))
                .noneMatch(StateMachines::closed);
        assertThat(StateMachines.late(RequestStatus.ENCERRADA, today.minusDays(5), today)).isFalse();
        // o status nunca e calculado para encerrada: so o escritorio encerra
        for (ItemStatus any : ItemStatus.values()) {
            assertThat(StateMachines.derive(List.of(item(any, true)))).isNotEqualTo(RequestStatus.ENCERRADA);
        }
        assertThat(StateMachines.canConclude(RequestStatus.ENCERRADA, List.of(item(ItemStatus.ACEITO, true)))).isFalse();
    }
}
