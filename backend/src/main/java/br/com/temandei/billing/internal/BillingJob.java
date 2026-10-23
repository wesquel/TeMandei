package br.com.temandei.billing.internal;

import java.time.Duration;

import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Os jobs da cobranca (uma instancia por vez, ShedLock): processar os webhooks recebidos, encerrar os testes gratis que acabaram sem
 * assinatura e reconciliar com o Asaas (perguntar o estado das assinaturas, para corrigir o que um webhook perdido deixou).
 */
@Component
@ConditionalOnProperty(name = "temandei.scheduler.enabled", havingValue = "true", matchIfMissing = true)
class BillingJob {

    private final GatewayProcessor processor;
    private final Duration staleAfter;

    BillingJob(GatewayProcessor processor, @Value("${temandei.billing.reconcile-stale-after:PT15M}") Duration staleAfter) {
        this.processor = processor;
        this.staleAfter = staleAfter;
    }

    @Scheduled(fixedDelayString = "${temandei.billing.poll-interval:PT10S}", initialDelayString = "PT20S")
    @SchedulerLock(name = "temandei-billing-events", lockAtMostFor = "PT5M", lockAtLeastFor = "PT2S")
    void processEvents() {
        processor.processPending();
    }

    @Scheduled(fixedDelayString = "${temandei.billing.reconcile-interval:PT5M}", initialDelayString = "PT1M")
    @SchedulerLock(name = "temandei-billing-reconcile", lockAtMostFor = "PT10M", lockAtLeastFor = "PT10S")
    void reconcile() {
        processor.expireTrials();
        processor.reconcile(staleAfter);
    }
}
