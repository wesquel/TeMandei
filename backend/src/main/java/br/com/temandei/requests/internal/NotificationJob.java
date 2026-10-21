package br.com.temandei.requests.internal;

import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Dispara o {@link NotificationEngine} em intervalos curtos; so uma instancia por vez (ShedLock). */
@Component
@ConditionalOnProperty(name = "temandei.scheduler.enabled", havingValue = "true", matchIfMissing = true)
class NotificationJob {

    private final NotificationEngine engine;

    NotificationJob(NotificationEngine engine) {
        this.engine = engine;
    }

    @Scheduled(fixedDelayString = "${temandei.scheduler.poll-interval:PT30S}",
            initialDelayString = "${temandei.scheduler.initial-delay:PT15S}")
    @SchedulerLock(name = "temandei-notifications", lockAtMostFor = "PT10M", lockAtLeastFor = "PT5S")
    void run() {
        engine.runOnce();
    }
}
