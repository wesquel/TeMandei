package br.com.temandei.requests.internal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import br.com.temandei.files.FileStorage;
import br.com.temandei.identity.OfficeUsers;
import br.com.temandei.shared.tenant.EscritorioId;
import br.com.temandei.shared.tenant.TenantContext;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Ciclo de vida dos arquivos. Por escritorio: apaga os arquivos vencidos (do armazenamento e marca no banco, preservando nome,
 * tamanho e hash para o protocolo), avisa os administradores 7 dias antes e limpa envios que nunca terminaram. Para escritorios
 * cancelados, avisa 7 dias antes da exclusao e, vencidos os 30 dias, apaga tudo (arquivos do armazenamento e linhas do banco,
 * inclusive a trilha de eventos, pela funcao {@code excluir_escritorio_definitivo}).
 * <p>
 * Ordem que nao perde dado nem deixa lixo: o armazenamento e apagado primeiro e o banco depois. Se cair no meio, a passada
 * seguinte repete (apagar um objeto que nao existe mais e permitido) e o arquivo continua listado ate ser marcado.
 */
@Service
class RetentionService {

    private static final Logger LOG = LoggerFactory.getLogger(RetentionService.class);
    private static final int BATCH = 20;
    private static final Duration ABANDONED_AFTER = Duration.ofDays(1);

    private final RetentionStore store;
    private final ReminderStore reminders;
    private final RequestSupport support;
    private final OfficeUsers officeUsers;
    private final FileStorage storage;
    private final TransactionTemplate tx;
    private final Clock clock;

    RetentionService(RetentionStore store, ReminderStore reminders, RequestSupport support, OfficeUsers officeUsers,
                     FileStorage storage, PlatformTransactionManager txManager, Clock clock) {
        this.store = store;
        this.reminders = reminders;
        this.support = support;
        this.officeUsers = officeUsers;
        this.storage = storage;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
    }

    boolean isCancelled(UUID office) {
        return Boolean.TRUE.equals(tx.execute(status -> store.cancellation(office).isPresent()));
    }

    /** Uma passada de retencao para um escritorio (dentro do contexto dele). */
    void run(UUID office) {
        cleanAbandonedUploads(office);
        warnBeforeDeletion(office);
        deleteExpired(office);
        warnBeforePurge(office);
    }

    private void cleanAbandonedUploads(UUID office) {
        tx.executeWithoutResult(status -> {
            Instant now = clock.instant();
            for (RetentionStore.Stored upload : store.staleUploads(office, now.minus(ABANDONED_AFTER), BATCH)) {
                storage.delete(upload.chave());
                store.markUploadAbandoned(office, upload.id(), now);
            }
        });
    }

    private void warnBeforeDeletion(UUID office) {
        tx.executeWithoutResult(status -> {
            Instant now = clock.instant();
            List<OfficeUsers.UserContact> admins = officeUsers.admins(EscritorioId.of(office));
            for (RetentionStore.Due due : store.dueForWarning(office, now)) {
                for (OfficeUsers.UserContact admin : admins) {
                    reminders.insertShipment(office, due.id(), null, "AVISO_RETENCAO", null, admin.id(), admin.email(), null, "PENDENTE");
                }
                store.markWarned(office, due.id(), now);
                support.event(office, due.id(), "AVISO_RETENCAO_ENVIADO", "SISTEMA", null,
                        Map.of("apagarEm", due.apagarEm().toString()));
            }
        });
    }

    private void deleteExpired(UUID office) {
        for (int batch = 0; batch < 50; batch++) {
            Integer handled = tx.execute(status -> {
                Instant now = clock.instant();
                List<RetentionStore.Due> due = store.lockDueForDeletion(office, now, BATCH);
                for (RetentionStore.Due request : due) {
                    List<RetentionStore.Stored> files = store.storedFiles(office, request.id());
                    for (RetentionStore.Stored file : files) {
                        storage.delete(file.chave());
                    }
                    store.markFilesDeleted(office, request.id(), now);
                    support.event(office, request.id(), "ARQUIVOS_APAGADOS", "SISTEMA", null,
                            Map.of("quantidade", files.size(), "motivo", "RETENCAO"));
                }
                return due.size();
            });
            if (handled == null || handled < BATCH) {
                return;
            }
        }
    }

    /** Escritorio cancelado: a 7 dias da exclusao, lembra os administradores. */
    private void warnBeforePurge(UUID office) {
        tx.executeWithoutResult(status -> {
            Instant now = clock.instant();
            RetentionStore.Cancellation cancellation = store.cancellation(office).orElse(null);
            if (cancellation == null || cancellation.avisoExclusaoEm() != null
                    || cancellation.exclusaoEm().isAfter(now.plus(Duration.ofDays(7)))) {
                return;
            }
            for (OfficeUsers.UserContact admin : officeUsers.admins(EscritorioId.of(office))) {
                reminders.insertShipment(office, null, null, "AVISO_CANCELAMENTO", null, admin.id(), admin.email(),
                        LocalDate.ofInstant(now, java.time.ZoneOffset.UTC), "PENDENTE");
            }
            store.markDeletionWarned(office, now);
        });
    }

    /** Apaga de vez os escritorios cancelados cujo prazo acabou. Roda fora do contexto de qualquer escritorio. */
    void purgeDue() {
        Instant now = clock.instant();
        for (UUID office : store.officesToPurge(now)) {
            try {
                for (String key : store.storageKeysOf(office)) {
                    storage.delete(key);
                }
                store.purge(office);
                LOG.info("Escritorio {} excluido definitivamente (cancelamento vencido)", office);
            } catch (RuntimeException e) {
                LOG.error("Falha ao excluir o escritorio {}", office, e);
            }
        }
    }

    /** Roda o bloco como o escritorio indicado. */
    void inOffice(UUID office, Runnable action) {
        TenantContext.runAs(EscritorioId.of(office), action);
    }
}
