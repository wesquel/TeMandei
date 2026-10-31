package br.com.temandei.billing.internal;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import br.com.temandei.billing.PaymentGateway.EventTypes;

import org.junit.jupiter.api.Test;

/** As regras de estado da assinatura sem banco: o resultado nao depende da ordem em que os eventos chegam. */
class SubscriptionRulesTest {

    private static final Instant T0 = Instant.parse("2026-10-19T12:00:00Z");

    private record Event(String type, Instant at) {
    }

    /** Estado da assinatura, atualizado do mesmo jeito que o processador do webhook faz. */
    private static final class Sub {
        String status = SubscriptionRules.TRIAL;
        Instant stateAt = T0;
        String stateEvent;

        void apply(Event event) {
            SubscriptionRules.Decision decision = SubscriptionRules.decide(status, stateAt, stateEvent, event.type(), event.at());
            if (decision.updatesClock()) {
                status = decision.newStatus() == null ? status : decision.newStatus();
                stateAt = event.at();
                stateEvent = event.type();
            }
        }
    }

    private static String finalStatus(List<Event> events) {
        Sub sub = new Sub();
        events.forEach(sub::apply);
        return sub.status;
    }

    private static void permutations(List<Event> rest, List<Event> chosen, List<List<Event>> out) {
        if (rest.isEmpty()) {
            out.add(new ArrayList<>(chosen));
            return;
        }
        for (int i = 0; i < rest.size(); i++) {
            List<Event> next = new ArrayList<>(rest);
            Event picked = next.remove(i);
            chosen.add(picked);
            permutations(next, chosen, out);
            chosen.removeLast();
        }
    }

    @Test
    void anyArrivalOrderOfTheSameEventsEndsInTheStateOfTheLatestOne() {
        List<Event> events = List.of(
                new Event(EventTypes.PAYMENT_CONFIRMED, T0.plusSeconds(100)),
                new Event(EventTypes.PAYMENT_OVERDUE, T0.plusSeconds(200)),
                new Event(EventTypes.PAYMENT_CONFIRMED, T0.plusSeconds(300)),
                new Event(EventTypes.PAYMENT_OVERDUE, T0.plusSeconds(400)),
                new Event(EventTypes.INVOICE_AUTHORIZED, T0.plusSeconds(150)),
                new Event(EventTypes.PAYMENT_RECEIVED, T0.plusSeconds(500)));
        List<List<Event>> all = new ArrayList<>();
        permutations(events, new ArrayList<>(), all);
        assertThat(all).hasSize(720);

        // o ultimo evento de estado, no tempo, e o recebimento (500): ativa
        assertThat(all).allSatisfy(order -> assertThat(finalStatus(order)).isEqualTo(SubscriptionRules.ACTIVE));
    }

    @Test
    void anExpiredTrialOnlyMakesATrialLateNeverAPaidOrAlreadyLateSubscription() {
        Instant at = T0.plusSeconds(100);
        assertThat(SubscriptionRules.decide(SubscriptionRules.TRIAL, T0, null, SubscriptionRules.TRIAL_EXPIRED, at).newStatus())
                .isEqualTo(SubscriptionRules.LATE);
        assertThat(SubscriptionRules.decide(SubscriptionRules.ACTIVE, T0, EventTypes.PAYMENT_CONFIRMED, SubscriptionRules.TRIAL_EXPIRED, at).changes()).isFalse();
        assertThat(SubscriptionRules.decide(SubscriptionRules.LATE, T0, EventTypes.PAYMENT_OVERDUE, SubscriptionRules.TRIAL_EXPIRED, at).changes()).isFalse();
        assertThat(SubscriptionRules.decide(SubscriptionRules.CANCELED, T0, null, SubscriptionRules.TRIAL_EXPIRED, at).changes()).isFalse();
    }

    @Test
    void moneyComingBackSuspendsAPaidOrTrialSubscriptionButAPartialRefundOnlyIsRecorded() {
        Instant at = T0.plusSeconds(100);
        for (String type : List.of(EventTypes.PAYMENT_REFUNDED, EventTypes.PAYMENT_CHARGEBACK_REQUESTED, EventTypes.PAYMENT_RECEIVED_IN_CASH_UNDONE)) {
            assertThat(SubscriptionRules.decide(SubscriptionRules.ACTIVE, T0, EventTypes.PAYMENT_CONFIRMED, type, at).newStatus()).as(type)
                    .isEqualTo(SubscriptionRules.LATE);
            assertThat(SubscriptionRules.decide(SubscriptionRules.TRIAL, T0, null, type, at).newStatus()).as(type + " no teste").isEqualTo(SubscriptionRules.LATE);
            assertThat(SubscriptionRules.decide(SubscriptionRules.CANCELED, T0, null, type, at).changes()).as(type + " cancelada").isFalse();
        }
        SubscriptionRules.Decision partial = SubscriptionRules.decide(SubscriptionRules.ACTIVE, T0, EventTypes.PAYMENT_CONFIRMED,
                EventTypes.PAYMENT_PARTIALLY_REFUNDED, at);
        assertThat(partial.changes()).isFalse();
        assertThat(partial.result()).isEqualTo("ESTORNO_PARCIAL");
    }

    @Test
    void aRefundAndALaterPaymentEndActiveInAnyArrivalOrder() {
        List<Event> events = List.of(
                new Event(EventTypes.PAYMENT_CONFIRMED, T0.plusSeconds(100)),
                new Event(EventTypes.PAYMENT_REFUNDED, T0.plusSeconds(200)),
                new Event(EventTypes.PAYMENT_CHARGEBACK_REQUESTED, T0.plusSeconds(250)),
                new Event(EventTypes.PAYMENT_RECEIVED, T0.plusSeconds(300)));
        List<List<Event>> all = new ArrayList<>();
        permutations(events, new ArrayList<>(), all);
        assertThat(all).allSatisfy(order -> assertThat(finalStatus(order)).isEqualTo(SubscriptionRules.ACTIVE));

        // e sem o pagamento depois, o ultimo evento (o estorno) deixa suspensa
        List<List<Event>> refundLast = new ArrayList<>();
        permutations(events.subList(0, 3), new ArrayList<>(), refundLast);
        assertThat(refundLast).allSatisfy(order -> assertThat(finalStatus(order)).isEqualTo(SubscriptionRules.LATE));
    }

    @Test
    void theLatestEventWinsWhetherItIsPaymentOrOverdue() {
        List<Event> events = List.of(
                new Event(EventTypes.PAYMENT_CONFIRMED, T0.plusSeconds(100)),
                new Event(EventTypes.PAYMENT_CONFIRMED, T0.plusSeconds(300)),
                new Event(EventTypes.PAYMENT_OVERDUE, T0.plusSeconds(400)));
        List<List<Event>> all = new ArrayList<>();
        permutations(events, new ArrayList<>(), all);
        assertThat(all).allSatisfy(order -> assertThat(finalStatus(order)).isEqualTo(SubscriptionRules.LATE));
    }

    @Test
    void overdueArrivingBeforeAnEarlierConfirmationDoesNotMakeTheSubscriptionLate() {
        // chegou primeiro o atraso (instante 200) e depois a confirmacao de antes (instante 100): continua em atraso;
        // chegou a confirmacao de depois (300): volta a ativa
        Sub sub = new Sub();
        sub.apply(new Event(EventTypes.PAYMENT_OVERDUE, T0.plusSeconds(200)));
        assertThat(sub.status).isEqualTo(SubscriptionRules.LATE);
        sub.apply(new Event(EventTypes.PAYMENT_CONFIRMED, T0.plusSeconds(100)));
        assertThat(sub.status).isEqualTo(SubscriptionRules.LATE);
        sub.apply(new Event(EventTypes.PAYMENT_CONFIRMED, T0.plusSeconds(300)));
        assertThat(sub.status).isEqualTo(SubscriptionRules.ACTIVE);
    }

    @Test
    void confirmationWinsATieWithOverdueAtTheSameInstantInAnyOrder() {
        Instant same = T0.plusSeconds(100);
        Sub a = new Sub();
        a.apply(new Event(EventTypes.PAYMENT_OVERDUE, same));
        a.apply(new Event(EventTypes.PAYMENT_CONFIRMED, same));
        Sub b = new Sub();
        b.apply(new Event(EventTypes.PAYMENT_CONFIRMED, same));
        b.apply(new Event(EventTypes.PAYMENT_OVERDUE, same));
        assertThat(a.status).isEqualTo(SubscriptionRules.ACTIVE);
        assertThat(b.status).isEqualTo(SubscriptionRules.ACTIVE);
    }

    @Test
    void cancellationIsFinalNoMatterWhenItArrives() {
        List<Event> events = List.of(
                new Event(EventTypes.PAYMENT_CONFIRMED, T0.plusSeconds(100)),
                new Event(EventTypes.SUBSCRIPTION_DELETED, T0.plusSeconds(200)),
                new Event(EventTypes.PAYMENT_CONFIRMED, T0.plusSeconds(300)),
                new Event(EventTypes.PAYMENT_OVERDUE, T0.plusSeconds(50)));
        List<List<Event>> all = new ArrayList<>();
        permutations(events, new ArrayList<>(), all);
        assertThat(all).allSatisfy(order -> assertThat(finalStatus(order)).isEqualTo(SubscriptionRules.CANCELED));
    }

    @Test
    void invoiceEventsAndUnknownEventsNeverChangeTheState() {
        Sub sub = new Sub();
        sub.apply(new Event(EventTypes.INVOICE_AUTHORIZED, T0.plusSeconds(10)));
        sub.apply(new Event(EventTypes.INVOICE_ERROR, T0.plusSeconds(20)));
        sub.apply(new Event("PAYMENT_ALGO_NOVO", T0.plusSeconds(30)));
        assertThat(sub.status).isEqualTo(SubscriptionRules.TRIAL);
        assertThat(SubscriptionRules.decide("TRIAL", T0, null, EventTypes.INVOICE_AUTHORIZED, T0).result()).isEqualTo("NOTA_EMITIDA");
        assertThat(SubscriptionRules.decide("TRIAL", T0, null, EventTypes.INVOICE_ERROR, T0).result()).isEqualTo("ERRO_NOTA");
        assertThat(SubscriptionRules.decide("TRIAL", T0, null, "PAYMENT_ALGO_NOVO", T0).result()).isEqualTo("IGNORADO_TIPO_DESCONHECIDO");
    }

    @Test
    void onlyTrialAndActiveSubscriptionsCanCreateThingsAndLimitsHaveTenPercentTolerance() {
        assertThat(SubscriptionRules.writable(SubscriptionRules.TRIAL)).isTrue();
        assertThat(SubscriptionRules.writable(SubscriptionRules.ACTIVE)).isTrue();
        assertThat(SubscriptionRules.writable(SubscriptionRules.LATE)).isFalse();
        assertThat(SubscriptionRules.writable(SubscriptionRules.CANCELED)).isFalse();
        assertThat(UsageService.hardLimit(150)).isEqualTo(165);
        assertThat(UsageService.hardLimit(50)).isEqualTo(55);
        assertThat(UsageService.hardLimit(2)).as("limite pequeno nao ganha tolerancia").isEqualTo(2);
        assertThat(SubscriptionService.meter(112, 150).nivel()).isEqualTo("OK");
        assertThat(SubscriptionService.meter(120, 150).nivel()).isEqualTo("AVISO");
        assertThat(SubscriptionService.meter(150, 150).nivel()).isEqualTo("NO_LIMITE");
        assertThat(SubscriptionService.meter(166, 150).nivel()).isEqualTo("ACIMA");
        assertThat(SubscriptionService.meter(112, 150).percentual()).isEqualTo(74);
    }
}
