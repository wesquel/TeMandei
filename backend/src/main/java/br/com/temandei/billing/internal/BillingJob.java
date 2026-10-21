package br.com.temandei.billing.internal;

import java.time.Duration;

import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Os jobs da cobranca (uma instancia por vez, ShedLock): processar os webhooks recebidos, reconciliar com o gateway, criar no gateway
 * as assinaturas que ficaram sem id e, so no simulador, entregar sozinho a fila do gateway de mentira.
 */
@Component
@ConditionalOnProperty(name = "temandei.scheduler.enabled", havingValue = "true", matchIfMissing = true)
class BillingJob {

    private static final Duration STALE = Duration.ofMinutes(10);

    private final GatewayProcessor processor;
    private final SubscriptionService subscriptions;
    private final ObjectProvider<FakeGatewayControl> fake;
    private final String webhookUrl;
    private final boolean autoDeliver;

    BillingJob(GatewayProcessor processor, SubscriptionService subscriptions, ObjectProvider<FakeGatewayControl> fake,
               @Value("${temandei.billing.fake.webhook-url:http://localhost:8080/api/webhooks/gateway}") String webhookUrl,
               @Value("${temandei.billing.fake.auto-deliver:false}") boolean autoDeliver) {
        this.processor = processor;
        this.subscriptions = subscriptions;
        this.fake = fake;
        this.webhookUrl = webhookUrl;
        this.autoDeliver = autoDeliver;
    }

    @Scheduled(fixedDelayString = "${temandei.billing.poll-interval:PT10S}", initialDelayString = "PT20S")
    @SchedulerLock(name = "temandei-billing-events", lockAtMostFor = "PT5M", lockAtLeastFor = "PT2S")
    void processEvents() {
        if (autoDeliver) {
            fake.ifAvailable(control -> control.deliverPending(webhookUrl));
        }
        processor.processPending();
    }

    @Scheduled(fixedDelayString = "${temandei.billing.reconcile-interval:PT5M}", initialDelayString = "PT1M")
    @SchedulerLock(name = "temandei-billing-reconcile", lockAtMostFor = "PT10M", lockAtLeastFor = "PT10S")
    void reconcile() {
        subscriptions.ensureGateways();
        processor.reconcile(STALE);
    }
}
