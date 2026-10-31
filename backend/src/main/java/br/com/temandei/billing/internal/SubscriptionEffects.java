package br.com.temandei.billing.internal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.Map;

import br.com.temandei.identity.OfficeEvents;
import br.com.temandei.identity.OfficeUsers;
import br.com.temandei.notifications.EmailSender;
import br.com.temandei.notifications.EmailSender.EmailMessage;
import br.com.temandei.shared.config.PublicUrls;
import br.com.temandei.shared.tenant.EscritorioId;
import br.com.temandei.shared.tenant.TenantContext;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.MessageSource;
import org.springframework.stereotype.Component;

/**
 * O que acontece FORA da transacao do gateway quando o estado de uma assinatura muda: avisar os administradores e, no
 * cancelamento, iniciar os 30 dias para exportar (a mesma regra do cancelamento pedido pelo escritorio, ADR 0023). Roda depois do
 * commit; uma falha aqui e registrada e nunca desfaz o novo estado.
 */
@Component
class SubscriptionEffects {

    static final Duration CANCELLATION_GRACE = Duration.ofDays(30);
    private static final Logger LOG = LoggerFactory.getLogger(SubscriptionEffects.class);
    private static final Locale PT_BR = Locale.forLanguageTag("pt-BR");

    private final GatewayStore store;
    private final OfficeUsers officeUsers;
    private final EmailSender emailSender;
    private final MessageSource messages;
    private final PublicUrls urls;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    SubscriptionEffects(GatewayStore store, OfficeUsers officeUsers, EmailSender emailSender, MessageSource messages, PublicUrls urls,
                        ApplicationEventPublisher events, Clock clock) {
        this.store = store;
        this.officeUsers = officeUsers;
        this.emailSender = emailSender;
        this.messages = messages;
        this.urls = urls;
        this.events = events;
        this.clock = clock;
    }

    /** Uma mudanca de estado ja gravada. */
    record Change(BillingStore.Sub sub, String from, String to, String cause) {
    }

    void afterChange(Change change) {
        try {
            TenantContext.runAs(EscritorioId.of(change.sub().escritorioId()), () -> run(change));
        } catch (RuntimeException e) {
            LOG.error("Falha ao tratar a mudanca da assinatura {} ({} -> {})", change.sub().id(), change.from(), change.to(), e);
        }
    }

    private void run(Change change) {
        EscritorioId office = EscritorioId.of(change.sub().escritorioId());
        String link = urls.officeUrl().replaceAll("/$", "") + "/assinatura";
        switch (change.to()) {
            // o teste que acabou sem pagamento tem texto proprio: nao e "atraso" de quem nunca chegou a assinar
            case SubscriptionRules.LATE -> mailAdmins(office, SubscriptionRules.TRIAL.equals(change.from()) ? "billing.trialfim"
                    : SubscriptionRules.REVERSALS.contains(change.cause()) ? "billing.estorno" : "billing.atraso", link);
            case SubscriptionRules.ACTIVE -> {
                if (SubscriptionRules.LATE.equals(change.from())) {
                    mailAdmins(office, "billing.retorno", link);
                }
            }
            case SubscriptionRules.CANCELED -> {
                Instant now = clock.instant();
                if (store.startOfficeCancellation(office.value(), now, now.plus(CANCELLATION_GRACE))) {
                    events.publishEvent(new OfficeEvents.CancellationRequested(office.value()));
                }
                mailAdmins(office, "billing.cancelada", link);
            }
            default -> { }
        }
    }

    private void mailAdmins(EscritorioId office, String key, String link) {
        String officeName = store.customerOf(office.value()).map(c -> c[0]).orElse("");
        for (OfficeUsers.UserContact admin : officeUsers.admins(office)) {
            emailSender.send(new EmailMessage(admin.email(), messages.getMessage(key + ".assunto", null, PT_BR),
                    messages.getMessage(key + ".corpo", new Object[] {admin.nome(), officeName, link}, PT_BR), null, Map.of()));
        }
    }
}
