package br.com.temandei.billing.internal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import br.com.temandei.billing.PaymentGateway;
import br.com.temandei.billing.PaymentGateway.EventTypes;
import br.com.temandei.billing.PaymentGateway.GatewayEvent;
import br.com.temandei.billing.PaymentGateway.SubscriptionSnapshot;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * O caminho do webhook, do jeito que o gateway real exige:
 * <ol>
 *   <li><b>receber</b>: conferir a assinatura, gravar o evento (idempotente pelo id) e responder 200 na hora;</li>
 *   <li><b>processar</b>, depois e fora da requisicao: um evento por transacao, em ordem de ocorrencia, aplicando
 *       {@link SubscriptionRules} (que independe da ordem de chegada);</li>
 *   <li><b>reconciliar</b>: de tempos em tempos, perguntar ao gateway o estado das assinaturas e corrigir o que os webhooks
 *       perderam (fila pausada, entrega que falhou).</li>
 * </ol>
 */
@Service
class GatewayProcessor {

    private static final Logger LOG = LoggerFactory.getLogger(GatewayProcessor.class);
    private static final int MAX_ATTEMPTS = 5;
    private static final int MAX_PER_PASS = 200;
    private static final Duration NEXT_CHARGE = Duration.ofDays(30);
    /** Depois do fim do teste, um dia de folga antes de a conta virar so leitura (o gateway real tambem so avisa o atraso no dia seguinte). */
    private static final Duration GRACE_AFTER_TRIAL = Duration.ofDays(1);
    /** Um evento que precisou esperar (assinatura ainda nao registrada) so e tentado de novo depois disto. */
    private static final Duration RETRY_AFTER = Duration.ofSeconds(30);

    private final GatewayStore store;
    private final PaymentGateway gateway;
    private final SubscriptionEffects effects;
    private final Clock clock;

    GatewayProcessor(GatewayStore store, PaymentGateway gateway, SubscriptionEffects effects, Clock clock) {
        this.store = store;
        this.gateway = gateway;
        this.effects = effects;
        this.clock = clock;
    }

    // ------------------------------------------------------------------------------------ receber

    /** Valida e grava. Lanca {@code InvalidWebhookException} se a assinatura nao confere. Repetir o mesmo evento e inofensivo. */
    void receive(String body, Map<String, String> headers) {
        GatewayEvent event = gateway.parseWebhook(body, headers);
        store.record(event.eventId(), event.type(), event.subscriptionId(), event.occurredAt(), body);
    }

    // ---------------------------------------------------------------------------------- processar

    /** Processa a fila de eventos recebidos. Devolve quantos foram tratados nesta passada. */
    int processPending() {
        int handled = 0;
        for (int i = 0; i < MAX_PER_PASS; i++) {
            AtomicReference<String> current = new AtomicReference<>();
            AtomicReference<SubscriptionEffects.Change> change = new AtomicReference<>();
            Boolean any;
            try {
                any = store.db().inTransaction(() -> {
                    List<GatewayStore.Inbox> batch = store.lockPending(1, clock.instant().minus(RETRY_AFTER));
                    if (batch.isEmpty()) {
                        return false;
                    }
                    current.set(batch.get(0).eventId());
                    change.set(handle(batch.get(0)));
                    return true;
                });
            } catch (RuntimeException e) {
                if (current.get() == null) {
                    throw e;
                }
                LOG.error("Falha ao processar o evento {}", current.get(), e);
                store.db().inTransaction(() -> {
                    store.finishEvent(current.get(), "ERRO", e.getClass().getSimpleName(), clock.instant());
                    return null;
                });
                handled++;
                continue;
            }
            if (!Boolean.TRUE.equals(any)) {
                break;
            }
            handled++;
            if (change.get() != null) {
                effects.afterChange(change.get());
            }
        }
        return handled;
    }

    private SubscriptionEffects.Change handle(GatewayStore.Inbox in) {
        Instant now = clock.instant();
        BillingStore.Sub sub = in.assinaturaGateway() == null ? null : store.findByGateway(in.assinaturaGateway()).orElse(null);
        if (sub == null) {
            // o gateway pode avisar antes de a aplicacao gravar o id da assinatura: tenta de novo algumas vezes
            boolean giveUp = in.assinaturaGateway() == null || in.tentativas() + 1 >= MAX_ATTEMPTS;
            store.finishEvent(in.eventId(), giveUp ? "IGNORADO" : "RECEBIDO", "ASSINATURA_DESCONHECIDA", now);
            return null;
        }
        SubscriptionRules.Decision decision = SubscriptionRules.decide(sub.status(), sub.estadoOcorridoEm(), sub.estadoEvento(),
                in.tipo(), in.ocorridoEm());
        store.apply(sub, decision, in.tipo(), in.ocorridoEm(), now);
        if (decision.changes() && SubscriptionRules.ACTIVE.equals(decision.newStatus())) {
            store.setNextDue(sub.id(), in.ocorridoEm().plus(NEXT_CHARGE));
        }
        store.finishEvent(in.eventId(), decision.result().startsWith("IGNORADO") ? "IGNORADO" : "PROCESSADO", null, now);
        if (SubscriptionRules.REVERSALS.contains(in.tipo()) || EventTypes.PAYMENT_PARTIALLY_REFUNDED.equals(in.tipo())) {
            // dinheiro que volta merece ser notado no log (o historico da assinatura e o aviso aos administradores tambem registram)
            LOG.warn("Assinatura {}: {} ({}).", sub.id(), in.tipo(), decision.result());
        }
        return decision.changes() ? new SubscriptionEffects.Change(sub, sub.status(), decision.newStatus(), in.tipo()) : null;
    }

    // -------------------------------------------------------------------------------- reconciliar

    /**
     * Confere com o gateway as assinaturas vivas que nao sao verificadas ha mais de {@code staleAfter} e que nao tem evento
     * esperando na fila (esses o processamento normal resolve). Se o estado do gateway e outro, corrige como um evento
     * sintetico "RECONCILIACAO" ocorrido agora.
     */
    int reconcile(Duration staleAfter) {
        Instant now = clock.instant();
        int fixed = 0;
        for (BillingStore.Sub sub : store.dueForReconciliation(now.minus(staleAfter), 100)) {
            try {
                if (reconcileOne(sub, now)) {
                    fixed++;
                }
            } catch (RuntimeException e) {
                LOG.warn("Reconciliacao da assinatura {} falhou: {}", sub.id(), e.getClass().getSimpleName());
            }
        }
        return fixed;
    }

    /** Confere agora a assinatura deste escritorio (o "ja paguei" da tela). Falhas do gateway sobem para quem chamou. */
    void syncOffice(UUID office) {
        store.findByOffice(office).filter(s -> s.gatewayId() != null && !SubscriptionRules.CANCELED.equals(s.status()))
                .ifPresent(s -> reconcileOne(s, clock.instant()));
    }

    /** Pergunta o estado ao gateway e corrige o nosso. Devolve verdadeiro se o estado mudou. */
    private boolean reconcileOne(BillingStore.Sub sub, Instant now) {
        SubscriptionSnapshot snapshot = gateway.fetchSubscription(sub.gatewayId());
        String target = SubscriptionRules.fromGateway(snapshot.state());
        AtomicReference<SubscriptionEffects.Change> change = new AtomicReference<>();
        store.db().inTransaction(() -> {
            BillingStore.Sub fresh = store.findByOffice(sub.escritorioId()).orElse(sub);
            if (!target.equals(fresh.status()) && !SubscriptionRules.TRIAL.equals(target)) {
                String syntheticType = switch (target) {
                    case SubscriptionRules.ACTIVE -> EventTypes.PAYMENT_CONFIRMED;
                    case SubscriptionRules.LATE -> EventTypes.PAYMENT_OVERDUE;
                    default -> EventTypes.SUBSCRIPTION_DELETED;
                };
                SubscriptionRules.Decision decision = SubscriptionRules.decide(fresh.status(), fresh.estadoOcorridoEm(),
                        fresh.estadoEvento(), syntheticType, now);
                store.apply(fresh, new SubscriptionRules.Decision(decision.newStatus(), "RECONCILIADO_" + decision.result(), decision.advances()),
                        "RECONCILIACAO", now, now);
                if (decision.changes()) {
                    change.set(new SubscriptionEffects.Change(fresh, fresh.status(), decision.newStatus(), "RECONCILIACAO"));
                }
            }
            if (snapshot.nextDueDate() != null) {
                store.setNextDue(fresh.id(), snapshot.nextDueDate());
            }
            store.markSynced(fresh.id(), now);
            return null;
        });
        if (change.get() != null) {
            effects.afterChange(change.get());
            return true;
        }
        return false;
    }

    // ---------------------------------------------------------------------------- teste sem assinatura

    /**
     * Quem nunca assinou nao recebe cobranca do gateway, entao ninguem o avisaria de que o teste acabou: passado um dia do fim, a conta
     * vira so leitura (atrasada) por um evento local {@code TRIAL_EXPIRADO}. Devolve quantos escritorios mudaram.
     */
    int expireTrials() {
        Instant now = clock.instant();
        int expired = 0;
        for (BillingStore.Sub sub : store.expiredTrialsWithoutGateway(now.minus(GRACE_AFTER_TRIAL), 100)) {
            try {
                AtomicReference<SubscriptionEffects.Change> change = new AtomicReference<>();
                store.db().inTransaction(() -> {
                    BillingStore.Sub fresh = store.findByOffice(sub.escritorioId()).orElse(sub);
                    Instant endedAt = sub.trialAte().plus(GRACE_AFTER_TRIAL);
                    SubscriptionRules.Decision decision = SubscriptionRules.decide(fresh.status(), fresh.estadoOcorridoEm(),
                            fresh.estadoEvento(), SubscriptionRules.TRIAL_EXPIRED, endedAt);
                    store.apply(fresh, decision, SubscriptionRules.TRIAL_EXPIRED, endedAt, now);
                    if (decision.changes()) {
                        change.set(new SubscriptionEffects.Change(fresh, fresh.status(), decision.newStatus(), SubscriptionRules.TRIAL_EXPIRED));
                    }
                    return null;
                });
                if (change.get() != null) {
                    expired++;
                    effects.afterChange(change.get());
                }
            } catch (RuntimeException e) {
                LOG.warn("Nao foi possivel encerrar o teste da assinatura {}: {}", sub.id(), e.getClass().getSimpleName());
            }
        }
        return expired;
    }
}
