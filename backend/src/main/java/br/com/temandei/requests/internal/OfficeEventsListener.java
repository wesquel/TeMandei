package br.com.temandei.requests.internal;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.UUID;

import br.com.temandei.identity.OfficeEvents;
import br.com.temandei.identity.OfficeUsers;
import br.com.temandei.shared.tenant.EscritorioId;

import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Reage ao que acontece nas configuracoes do escritorio (modulo de identidade), ja no contexto dele. */
@Component
class OfficeEventsListener {

    private final RetentionStore retention;
    private final ReminderStore reminders;
    private final OfficeUsers officeUsers;
    private final java.time.Clock clock;
    private final TransactionTemplate tx;

    OfficeEventsListener(RetentionStore retention, ReminderStore reminders, OfficeUsers officeUsers, java.time.Clock clock,
                         PlatformTransactionManager txManager) {
        this.retention = retention;
        this.reminders = reminders;
        this.officeUsers = officeUsers;
        this.clock = clock;
        this.tx = new TransactionTemplate(txManager);
    }

    /** Mudou a retencao: recalcula a data de exclusao dos arquivos de todas as solicitacoes (e o aviso de 7 dias recomeca). */
    @EventListener
    void on(OfficeEvents.RetentionChanged event) {
        tx.executeWithoutResult(status -> retention.applyRetentionToAll(event.officeId()));
    }

    /** Pediram o cancelamento: os administradores recebem na hora o aviso dos 30 dias para exportar. */
    @EventListener
    void on(OfficeEvents.CancellationRequested event) {
        UUID office = event.officeId();
        tx.executeWithoutResult(status -> {
            LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
            for (OfficeUsers.UserContact admin : officeUsers.admins(EscritorioId.of(office))) {
                reminders.insertShipment(office, null, null, "AVISO_CANCELAMENTO", null, admin.id(), admin.email(), today, "PENDENTE");
            }
        });
    }
}
